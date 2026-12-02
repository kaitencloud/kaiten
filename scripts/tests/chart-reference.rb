# frozen_string_literal: true

require 'yaml'

# Read the actual packaged Kubernetes objects, not a fixture standing in for a
# chart dependency. Compare cross-release and cross-phase invariants.
def docs(dir, stage)
  result = File.read(File.join(dir, "#{stage}.yaml")).split(/^---[ \t]*$/).map do |yaml|
    YAML.safe_load(yaml, aliases: false)
  end.compact
  keys = result.map { |d| [d.fetch('kind'), d.dig('metadata', 'namespace'), d.dig('metadata', 'name')] }
  raise "duplicate objects in #{stage}" unless keys.uniq == keys

  result
end

def one(docs, kind, name)
  docs.find { |d| d['kind'] == kind && d.dig('metadata', 'name') == name } || raise("missing #{kind}/#{name}")
end

def absent(docs, *kinds)
  raise "unexpected #{kinds.join('/')}" if docs.any? { |d| kinds.include?(d['kind']) }
end

def check(ok, message)
  raise message unless ok
end

# Check the rendered custom resources against the packaged public CRD shapes.
# This is deliberately structural, not a replacement for admission/CEL tests.
def assert_shape(value, schema, at)
  return if schema['x-kubernetes-preserve-unknown-fields']

  case schema['type']
  when 'object'
    check(value.is_a?(Hash), "#{at}: expected object")
    props = schema.fetch('properties', {})
    check((schema.fetch('required', []) - value.keys).empty?, "#{at}: missing required property")
    value.each do |key, child|
      child_schema = props[key] || schema['additionalProperties']
      if child_schema.is_a?(Hash)
        assert_shape(child, child_schema, "#{at}.#{key}")
      elsif child_schema != true
        raise "#{at}: unexpected property #{key}"
      end
    end
  when 'array'
    check(value.is_a?(Array), "#{at}: expected array")
    value.each { |item| assert_shape(item, schema.fetch('items'), "#{at}[]") }
  when 'string' then check(value.is_a?(String), "#{at}: expected string")
  when 'integer' then check(value.is_a?(Integer), "#{at}: expected integer")
  when 'boolean' then check([true, false].include?(value), "#{at}: expected boolean")
  end
  check(schema['enum'].include?(value), "#{at}: value outside enum") if schema.key?('enum')
end

stages = %w[control-planes rabbitmq-controllers broker foundation cdc reuse platform]
control, operators, broker, foundation, cdc, reuse, platform = stages.map { |stage| docs(ARGV.fetch(0), stage) }
# No controller/CR can rely on both CRD establishment and admission readiness
# in one Helm operation. Staged upgrades add resources without pruning parents.
state_name = 'kaiten-infra-reference-state'
[control, operators, broker, foundation, cdc].each_cons(2) do |before, after|
  old_state = one(before, 'ConfigMap', state_name)
  new_state = one(after, 'ConfigMap', state_name)
  check(old_state.dig('data', 'layout') == new_state.dig('data', 'layout'), 'reference changed ownership between phases')
  check(((before - [old_state]) - after).empty?, 'phase transition removed or modified an earlier resource')
end
check(one(foundation, 'ConfigMap', state_name).dig('data', 'cdcIdentity').empty?, 'foundation unexpectedly recorded CDC')
check(!one(cdc, 'ConfigMap', state_name).dig('data', 'cdcIdentity').empty?, 'CDC identity was not recorded')
absent(control, 'RabbitmqCluster', 'Issuer', 'Certificate', 'Configuration')
%w[cert-manager cert-manager-webhook cert-manager-cainjector debezium-operator].each do |name|
  one(control, 'Deployment', name)
end
deb = one(control, 'Deployment', 'debezium-operator').dig('spec', 'template', 'spec', 'containers', 0)
watch_env = deb.fetch('env').find { |entry| entry['name'] == 'QUARKUS_OPERATOR_SDK_CONTROLLERS_DEBEZIUMSERVER_NAMESPACES' }
check(watch_env.fetch('value') == 'kaiten', 'Debezium operator does not watch only the release namespace')
check(control.none? { |d| d['kind'] == 'ClusterRoleBinding' && d.dig('roleRef', 'name') == 'debeziumserver-cluster-role' }, 'Debezium operator has global workload/Secret credentials')
check(control.any? { |d| d['kind'] == 'RoleBinding' && d.dig('metadata', 'namespace') == 'kaiten' && d.dig('roleRef', 'name') == 'debeziumserver-cluster-role' }, 'Debezium operator lacks namespace permissions')
%w[certificates.cert-manager.io components.dapr.io configurations.dapr.io debeziumservers.debezium.io].each do |name|
  crd = one(control, 'CustomResourceDefinition', name)
  check(crd.dig('metadata', 'annotations', 'helm.sh/resource-policy') == 'keep', "#{name} not retained")
end
pg = one(control, 'StatefulSet', 'kaiten-infra-postgres')
check(pg.dig('spec', 'template', 'spec', 'containers', 0, 'image').include?('@sha256:'), 'PostgreSQL not pinned by digest')
init_sql = one(control, 'ConfigMap', 'kaiten-infra-postgres-init').dig('data', '01-kaiten.sh')
ready_command = pg.dig('spec', 'template', 'spec', 'containers', 0, 'readinessProbe', 'exec', 'command').last
check(!init_sql.include?('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES'), 'database gives DML before protecting the migration ledger')
check(init_sql.index('COMMIT;') < init_sql.index('touch "$PGDATA/.kaiten-roles-ready"'), 'PostgreSQL marks roles ready before commit')
check(ready_command.include?('test -f "$PGDATA/.kaiten-roles-ready" && exec pg_isready -h 127.0.0.1'), 'readiness accepts partial init or initdb temporary server')
%w[kaiten_runtime kaiten_migrate kaiten_cdc].each do |role|
  check(init_sql.include?("CREATE ROLE #{role} LOGIN NOSUPERUSER"), "missing #{role}")
end
absent(operators, 'RabbitmqCluster', 'Queue', 'Binding', 'User', 'DebeziumServer')
one(operators, 'Configuration', 'daprsystem')
%w[rabbitmq-cluster-operator messaging-topology-operator dapr-operator dapr-sidecar-injector dapr-sentry].each { |name| one(operators, 'Deployment', name) }
%w[cluster-operator messaging-topology].each do |name|
  webhook = one(operators, 'ValidatingWebhookConfiguration', "#{name}-validating-webhook-configuration")
  cert = one(operators, 'Certificate', "#{name}-serving-cert")
  check(webhook.dig('metadata', 'annotations', 'cert-manager.io/inject-ca-from') == "rabbitmq-system/#{name}-serving-cert", 'missing CA injection wiring')
  service = webhook.dig('webhooks', 0, 'clientConfig', 'service', 'name')
  check(cert.dig('spec', 'dnsNames').include?("#{service}.rabbitmq-system.svc"), 'wrong serving cert SAN')
end
one(broker, 'RabbitmqCluster', 'kaiten-infra-rabbitmq')
absent(broker, 'DebeziumServer', 'Queue', 'Binding', 'User', 'Component')
absent(foundation, 'Job', 'DebeziumServer', 'CronJob')
%w[kaiten.events kaiten.events.dlq].each do |topic|
  object_name = "kaiten-infra-#{topic}"
  exchange = one(foundation, 'Exchange', object_name)
  queue = one(foundation, 'Queue', object_name)
  binding = one(foundation, 'Binding', object_name)
  check(exchange.dig('spec', 'name') == topic && exchange.dig('spec', 'type') == 'fanout', 'wrong event exchange')
  check(queue.dig('spec', 'name') == "kaiten-api-#{topic}" && queue.dig('spec', 'type') == 'classic', 'wrong Dapr queue identity')
  check(binding.dig('spec', 'destination') == queue.dig('spec', 'name'), 'binding targets another queue')
end
component = one(foundation, 'Component', 'rabbitmq-pubsub')
publisher = one(foundation, 'User', 'kaiten-infra-publisher').dig('spec', 'importCredentialsSecret', 'name')
subscriber = one(foundation, 'User', 'kaiten-infra-subscriber').dig('spec', 'importCredentialsSecret', 'name')
check(publisher != subscriber, 'shared broker credential')
check(component.dig('spec', 'metadata').find { |m| m['name'] == 'username' }.dig('secretKeyRef', 'name') == subscriber, 'binding is not using subscriber credential')
job = one(cdc, 'Job', 'kaiten-infra-cdc-check')
check(job.dig('metadata', 'annotations', 'helm.sh/hook') == 'pre-upgrade', 'connector schema check is not a blocking upgrade gate')
init = job.dig('spec', 'template', 'spec', 'initContainers')
check(init.map { |i| i['name'] } == %w[core-schema identify-core-primary prepare-core-publication], 'schema not checked before configuring publication')
check(init.first['args'] == %w[migrate core version], 'gate is not using the read-only matched schema check')
check(init[1].dig('env', 0, 'valueFrom', 'secretKeyRef', 'name') == 'kaiten-runtime-db', 'primary identity not bound to the runtime credential')
prep_script = init.last.dig('args', 0)
check(prep_script.index("AS expected_identity") < prep_script.index('CREATE PUBLICATION'), 'publication preparation does not verify the same primary before writing')
check(prep_script.include?("tablename <> 'goose_db_version'"), 'publication gate grants runtime DML on the migration ledger')
check(prep_script.include?("= :'identity'"), 'publication transaction does not match the runtime primary')
verify = job.dig('spec', 'template', 'spec', 'containers', 0)
check(verify.dig('volumeMounts', 0, 'readOnly') == true && verify.dig('args', 0).include?("= :'identity'"), 'connector credential not bound to the same primary')
check(verify.dig('args', 0).include?('rowfilter IS NULL') && verify.dig('args', 0).include?('attnames @> ARRAY('), 'CDC gate can accept a filtered or partial outbox publication')
connector = one(cdc, 'DebeziumServer', 'kaiten-infra-debezium-server')
check(connector.dig('spec', 'runtime', 'environment', 'from').map { |ref| ref.dig('secretRef', 'name') } == ['kaiten-cdc-db', publisher], 'connector got a broader or wrong credential')
check(connector.dig('spec', 'source', 'config', 'publication.autocreate.mode') == 'disabled', 'connector must not create publication')
source = connector.dig('spec', 'source', 'config')
check(source['schema.include.list'] == 'public' && source['table.include.list'] == 'public.outbox_events' && source['skipped.operations'] == 'u,d,t', 'connector can exclude Core outbox inserts')
absent(reuse, 'CustomResourceDefinition', 'RabbitmqCluster', 'Exchange', 'Queue', 'Binding', 'User', 'StatefulSet', 'Deployment')
check(one(reuse, 'Job', 'kaiten-infra-cdc-check').dig('spec', 'template', 'spec', 'initContainers').map { |i| i.fetch('name') } == %w[core-schema identify-core-primary], 'reuse profile would mutate an external publication')
check(platform.none? { |d| d['apiVersion'].match?(/\A(dapr\.io|rabbitmq\.com|debezium\.io|gateway\.networking\.k8s\.io|gateway\.envoyproxy\.io)\//) }, 'Community platform package owns a provider-specific CR')
absent(platform, 'CustomResourceDefinition', 'Component', 'Resiliency', 'RabbitmqCluster', 'DebeziumServer', 'Job')
pod = one(platform, 'Deployment', 'kaiten-api').dig('spec', 'template')
check(component['scopes'] == [pod.dig('metadata', 'annotations', 'dapr.io/app-id')], 'platform app ID not in infra component scope')
check(pod.dig('metadata', 'annotations', 'dapr.io/app-token-secret') == 'kaiten-dapr-callback', 'missing Dapr callback authentication')
api_env = pod.dig('spec', 'containers', 0, 'env').to_h { |item| [item.fetch('name'), item] }
check(api_env.fetch('KAITEN_USAGE_LEDGER_EXTERNAL_PARTITIONS').fetch('value') == 'true', 'serving API may attempt partition DDL')
check(api_env.fetch('KAITEN_DATABASE_CONNECTION_STRING').dig('valueFrom', 'secretKeyRef', 'name') == 'kaiten-runtime-db', 'serving API has wrong role')
check(api_env.values.none? { |item| item.dig('valueFrom', 'secretKeyRef', 'name') == 'kaiten-migration-db' }, 'serving API can access migration Secret')
partitions = one(platform, 'CronJob', 'kaiten-usage-partitions').fetch('spec')
check(partitions['concurrencyPolicy'] == 'Forbid' && partitions['timeZone'] == 'Etc/UTC', 'partition scheduler is not serialized or UTC')
partition_pod = partitions.dig('jobTemplate', 'spec', 'template', 'spec')
check(partition_pod['automountServiceAccountToken'] == false, 'partition job mounts a Kubernetes token')
partition_job = partition_pod.fetch('containers').fetch(0)
check(partition_job['args'] == %w[usage-ledger ensure-partitions], 'partition job runs something other than partition preparation')
check(partition_job.fetch('env') == [{ 'name' => 'KAITEN_DATABASE_CONNECTION_STRING', 'valueFrom' => { 'secretKeyRef' => { 'name' => 'kaiten-migration-db', 'key' => 'KAITEN_DATABASE_CONNECTION_STRING' } } }], 'partition job does not use only the schema owner DSN')
crd_schemas = {}
cdc.select { |d| d['kind'] == 'CustomResourceDefinition' }.each do |d|
  spec = d.fetch('spec')
  spec.fetch('versions').select { |v| v['served'] }.each do |v|
    crd_schemas[["#{spec.fetch('group')}/#{v.fetch('name')}", spec.dig('names', 'kind')]] = v.dig('schema', 'openAPIV3Schema', 'properties', 'spec')
  end
end
[control, operators, broker, foundation, cdc, reuse, platform].each do |stage|
  check(stage.none? { |d| d['apiVersion'].match?(/external-secrets\.io|redhatcop\.redhat\.io|secrets\.hashicorp\.com/) }, 'unexpected secret vendor owner')
  stage.each do |d|
    next unless d['apiVersion'].match?(/\A(rabbitmq\.com|dapr\.io|cert-manager\.io|debezium\.io)\//)

    schema = crd_schemas.fetch([d['apiVersion'], d['kind']])
    assert_shape(d.fetch('spec'), schema, d.dig('metadata', 'name'))
  end
end
puts 'PASS: packaged reference phases, operator ownership/TLS, roles, transport binding, CDC gate, reuse and platform handoff'
