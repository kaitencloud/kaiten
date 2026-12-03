import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

// Compose config needs only the client, never a daemon, credentials or .env.
function render(extra = {}, files = []) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME,
    KAITEN_PORT: '6060', KAITEN_APP_URL: 'http://localhost:3000',
    KAITEN_DEV_JWT_SECRET: 'synthetic-fixture', KAITEN_DATABASE_USER: 'fixture',
    KAITEN_DATABASE_PASSWORD: 'fixture', KAITEN_DATABASE: 'fixture', ...extra };
  return JSON.parse(execFileSync('docker', ['compose', '--env-file', '/dev/null', '--profile', '*', ...files, 'config', '--format', 'json'],
    { env, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] }));
}

test('synthetic Compose render preserves ordering, escaping and loopback-only ports', () => {
  const { services } = render();
  // Compose's canonical JSON preserves $$ for subsequent interpolation.
  assert.match(services['api-ready'].command.at(-1), /\[ "\$\$i" -ge 30 \]/);
  assert.match(services['api-ready'].command.at(-1), /wget -T 1/);
  assert(services['api-ready'].command.at(-1).includes('http://envoy/api/readyz'));
  const envoy = readFileSync(new URL('../docker/envoy/kaiten.yaml.tmpl', import.meta.url), 'utf8');
  const probeRoute = envoy.match(/- match: \{ path: "\/api\/readyz" \}[\s\S]*?(?=\n +# ----|\n +- match:)/)?.[0] ?? '';
  assert(probeRoute.includes('route: { cluster: api }'));
  assert.match(probeRoute, /envoy\.filters\.http\.jwt_authn:[\s\S]+?disabled: true/);
  assert.match(probeRoute, /envoy\.filters\.http\.ext_authz\.pat:[\s\S]+?disabled: true/);
  assert.match(services.db.healthcheck.test[1], /pg_isready -h 127\.0\.0\.1/);
  assert.match(services.rabbitmq.healthcheck.test[1], /test -r.*erlang\.cookie && exec su-exec rabbitmq rabbitmq-diagnostics -q check_port_connectivity/);
  assert.equal(services['api-ready'].depends_on.api.condition, 'service_started');
  assert.equal(services.api.depends_on.bootstrap.condition, 'service_completed_successfully');
  assert.equal(services.api.depends_on.tokens.required, false);
  const sidecar = services['api-dapr-sidecar'];
  assert.equal(sidecar.network_mode, undefined);
  assert.equal(sidecar.ports, undefined);
  assert.equal(sidecar.command[sidecar.command.indexOf('--app-channel-address') + 1], 'api');
  for (const service of Object.values(services)) for (const port of service.ports ?? []) assert.equal(port.host_ip, '127.0.0.1');
  assert.equal(services.api.image, 'kaiten-local-api:community');
  assert.equal(services.migrate.image, 'kaiten-local-admin-tools:community');
  assert.equal(services.api.build.args.KAITEN_BUILD_EDITION, 'community');
  assert.deepEqual(services['seed-accounts'].command, ['--profile', 'dev']);
  assert.deepEqual(services.tokens.command, ['tokens', '--context', 'oss', '--out', '/credentials/tokens.json']);
  assert.equal(services.api.environment.SAAS_API_DATABASE_CONNECTION_STRING, '');
  assert.equal(services.api.environment.KAITEN_BILLING_STRIPE_SEND_AFTER_FINALIZE, 'false');
  assert.equal(services.api.environment.SAAS_API_SVIX_ENVIRONMENT_KEY_DIR, '');
  assert.equal(services.api.environment.SAAS_API_WEBHOOKS_SVIX_SIGNING_SECRET_PATH, '');
  assert.equal(services['migrate-saas'].environment.SAAS_API_DATABASE_CONNECTION_STRING, '');
  assert.equal(services.bootstrap.image, services.migrate.image);
  assert.deepEqual(services.bootstrap.build, services.migrate.build);
  assert.equal(services.migrate.build.target, 'shell');
  assert.deepEqual(services.migrate.entrypoint, ['/usr/local/bin/kaiten-admin-tools']);
  assert.deepEqual(services.migrate.command, ['migrate', 'core', 'up']);
  assert.equal(services.bootstrap.depends_on.migrate.condition, 'service_completed_successfully');
  assert.equal(services.migrate.depends_on.db.condition, 'service_healthy');
  assert.equal(services.api.depends_on.migrate.condition, 'service_completed_successfully');
  assert.equal(services.debezium.depends_on.migrate.condition, 'service_completed_successfully');
  assert.equal(services.debezium.depends_on.bootstrap.condition, 'service_completed_successfully');
  assert.equal(services.debezium.depends_on.rabbitmq.condition, 'service_healthy');
  const appID = sidecar.command[sidecar.command.indexOf('--app-id') + 1];
  const defs = JSON.parse(readFileSync(new URL('../docker/rabbitmq/rabbitmq-defs.json', import.meta.url), 'utf8'));
  assert.equal(defs.queues.length, 2);
  for (const topic of ['kaiten.events', 'kaiten.events.dlq']) {
    const queue = defs.queues.find(({ name }) => name === `${appID}-${topic}`);
    assert.equal(queue.durable, true);
    assert.equal(queue.auto_delete, false);
    assert.equal(queue.arguments['x-queue-type'], 'classic');
    assert.equal(defs.bindings.find(({ source }) => source === topic).destination, queue.name);
    assert.equal(defs.exchanges.find(({ name }) => name === topic).type, 'fanout');
  }
});

test('Cloud uses the same API and admin roles with a required SaaS migration and separate DSNs', (t) => {
  const { services } = render({
    KAITEN_BUILD_EDITION: 'cloud',
    KAITEN_LOCAL_ACCOUNTS_PROFILE: 'saas',
    KAITEN_LOCAL_TOKEN_CONTEXT: 'saas',
    KAITEN_APP_URL: 'http://localhost:3181',
    KAITEN_LOCAL_SAAS_MIGRATION_DSN: 'postgres://migration:fixture@db:5432/saas',
    KAITEN_LOCAL_SAAS_RUNTIME_DSN: 'postgres://runtime:fixture@db:5432/saas',
  });
  const { api, bootstrap, migrate, 'migrate-saas': saas } = services;
  assert.equal(api.image, 'kaiten-local-api:cloud');
  assert.deepEqual(services['seed-accounts'].command, ['--profile', 'saas']);
  assert.deepEqual(services.tokens.command, ['tokens', '--context', 'saas', '--out', '/credentials/tokens.json']);
  assert.equal(services.envoy.environment.KAITEN_APP_URL, 'http://localhost:3181');
  assert.equal(api.build.args.KAITEN_BUILD_EDITION, 'cloud');
  assert.equal(migrate.image, 'kaiten-local-admin-tools:cloud');
  assert.equal(migrate.build.args.KAITEN_BUILD_EDITION, 'cloud');
  assert.deepEqual(saas.build, migrate.build);
  assert.deepEqual(saas.depends_on.migrate, { condition: 'service_completed_successfully', required: true });
  assert.deepEqual(api.depends_on['migrate-saas'], { condition: 'service_completed_successfully', required: true });
  assert.equal(saas.environment.KAITEN_DATABASE_CONNECTION_STRING, undefined);
  assert.equal(migrate.environment.SAAS_API_DATABASE_CONNECTION_STRING, undefined);
  assert.equal(bootstrap.environment.SAAS_API_DATABASE_CONNECTION_STRING, undefined);
  assert.equal(saas.environment.SAAS_API_DATABASE_CONNECTION_STRING, 'postgres://migration:fixture@db:5432/saas');
  assert.equal(api.environment.SAAS_API_DATABASE_CONNECTION_STRING, 'postgres://runtime:fixture@db:5432/saas');
  for (const tag of ['api', 'envoy', 'api-dapr-sidecar', 'db']) assert(tag in services);
  assert.deepEqual(Object.keys(services).sort(), Object.keys(render().services).sort());

  const dir = mkdtempSync(join(tmpdir(), 'kaiten-compose-migrate-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  writeFileSync(join(dir, 'kaiten-admin-tools'), '#!/bin/sh\nprintf "%s\\n" "$*"\nexit "${MIGRATE_STATUS:-0}"\n', { mode: 0o700 });
  const invoke = (edition, status) => spawnSync('/bin/sh', ['-ec', saas.command.at(-1).replaceAll('$$', '$')], {
    env: { PATH: dir, KAITEN_BUILD_EDITION: edition, MIGRATE_STATUS: status }, encoding: 'utf8', timeout: 5000,
  });
  const ce = invoke('community', '31');
  assert.equal(ce.status, 0);
  assert.equal(ce.stdout, '');
  const failed = invoke('cloud', '31');
  assert.equal(failed.status, 31, 'a failed migration must not be turned into success');
  assert.equal(failed.stdout, 'migrate saas up\n');
  const typo = invoke('enterprise', '0');
  assert.equal(typo.status, 1);
  assert.match(typo.stderr, /expected KAITEN_BUILD_EDITION/);
});

test('isolated edition helper refuses a remote context or a foreign Compose project', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kaiten-edition-fixture-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  writeFileSync(join(dir, 'docker'), [
    '#!/bin/sh',
    'case "$*" in',
    '  "context inspect local "*) printf "%s\n" "$TEST_SOCKET" ;;',
    '  "--context local ps -aq "*) printf "foreign-id\n" ;;',
    '  "--context local inspect "*) printf "/other/checkout\n" ;;',
    '  *) echo "unexpected Docker operation" >&2; exit 90 ;;',
    'esac',
  ].join('\n') + '\n', { mode: 0o700 });
  const run = (socket) => spawnSync('sh', ['scripts/local-edition.sh', 'oss', 'up'], {
    env: { PATH: dir + ':' + process.env.PATH, KAITEN_LOCAL_DOCKER_CONTEXT: 'local', TEST_SOCKET: socket },
    encoding: 'utf8', timeout: 5000,
  });
  const remote = run('tcp://fixture.invalid:2376');
  assert.equal(remote.status, 2);
  assert.match(remote.stderr, /local Docker Unix-socket context/);
  const foreign = run('unix:///tmp/kaiten-docker-fixture.sock');
  assert.equal(foreign.status, 1);
  assert.match(foreign.stderr, /Another checkout owns kaiten-dev-oss/);
});

test('the debug overlay selects the same Cloud module without changing the gateway', () => {
  const { services } = render({ KAITEN_BUILD_EDITION: 'cloud' }, ['-f', 'compose.yml', '-f', 'compose.debug.yml']);
  assert.equal(services.api.image, 'kaiten-local-api-debug:cloud');
  assert.equal(services.api.build.args.KAITEN_BUILD_EDITION, 'cloud');
  assert.equal(services.api.build.target, 'debug');
  assert(services.envoy);
});

test('destructive reset explicitly migrates and rotates before normal startup', () => {
  const task = readFileSync(new URL('../Taskfile.yml', import.meta.url), 'utf8');
  const section = task.slice(task.indexOf('  reset:'), task.indexOf('  restart:'));
  assert(section.indexOf('one-shots migrate --no-http') < section.indexOf('bootstrap rotate'));
  assert(section.indexOf('bootstrap rotate') < section.indexOf('task: quickstart'));
  assert(section.includes('--no-deps --no-build --pull never'));
});
