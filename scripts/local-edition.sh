#!/bin/sh
# Two isolated local targets using the same checkout and Compose definition.
set -eu
if [ "$#" -ne 2 ]; then
    echo 'usage: sh scripts/local-edition.sh oss|saas prepare|up|app|status|stop|config' >&2
    exit 2
fi
cd -P "$(dirname "$0")/.."
case "$1" in
    oss) edition=community; offset=0 ;;
    saas)
        [ -f api/ee/go.mod ] && [ -f docker/config/local-saas-db.sql ] || {
            echo 'SaaS development requires a checkout with the Cloud sources' >&2; exit 2;
        }
        edition=cloud; offset=1
        ;;
    *) echo 'expected oss or saas' >&2; exit 2 ;;
esac
case "$2" in
    prepare|up|app|status|stop|config) ;;
    *) echo 'expected prepare, up, app, status, stop, or config' >&2; exit 2 ;;
esac
project="kaiten-dev-$1"
context=${KAITEN_LOCAL_DOCKER_CONTEXT:-default}
unset DOCKER_HOST DOCKER_CONTEXT
if [ "$2" != app ]; then
    endpoint=$(docker context inspect "$context" --format '{{.Endpoints.docker.Host}}')
    case "$endpoint" in
        unix:///*) ;;
        *) echo 'Choose a local Docker Unix-socket context' >&2; exit 2 ;;
    esac
fi

# Never consume .env or host DSNs/provider settings in these synthetic stacks.
unset COMPOSE_PROFILES COMPOSE_FILE COMPOSE_ENV_FILES ENVOY_CONFIG VAULT_FAKE_FILE_PATH
unset OTEL_EXPORTER_OTLP_ENDPOINT OTEL_EXPORTER_OTLP_AUTHORIZATION
unset SAAS_API_SVIX_ENVIRONMENT_KEY_DIR SAAS_API_WEBHOOKS_SVIX_SIGNING_SECRET_PATH
export KAITEN_BILLING_STRIPE_SEND_AFTER_FINALIZE=false
export KAITEN_BUILD_EDITION="$edition" KAITEN_LOCAL_IMAGE_PREFIX=kaiten-dev
export KAITEN_CONTAINER_PREFIX="$project" KAITEN_DEV_DIR="$PWD/dev/$1"
KAITEN_DEV_UID=$(id -u); KAITEN_DEV_GID=$(id -g)
export KAITEN_DEV_UID KAITEN_DEV_GID
export KAITEN_DATABASE_USER=kaiten KAITEN_DATABASE_PASSWORD=kaiten KAITEN_DATABASE=kaiten
export KAITEN_DEV_JWT_SECRET="synthetic-local-$project-no-public-use"
export KAITEN_APP_PORT="$((3180 + offset))" KAITEN_PORT="$((6180 + offset))"
export KAITEN_PLATFORM_PORT="$((6280 + offset))" KAITEN_DATABASE_PORT="$((5580 + offset))"
export ENVOY_ADMIN_PORT="$((28180 + offset))" JAEGER_UI_PORT="$((16880 + offset))"
export JAEGER_OTLP_GRPC_PORT="$((4380 + offset))" JAEGER_OTLP_HTTP_PORT="$((4480 + offset))"
export RABBITMQ_AMQP_PORT="$((5680 + offset))" RABBITMQ_MANAGEMENT_PORT="$((15880 + offset))"
# Cookies are scoped by host, not port. Use different loopback hostnames so
# signing into one edition cannot overwrite the other's SSE session cookie.
host=127.0.0.1
export KAITEN_LOCAL_ACCOUNTS_PROFILE=dev KAITEN_LOCAL_TOKEN_CONTEXT=oss
export KAITEN_LOCAL_SAAS_MIGRATION_DSN='' KAITEN_LOCAL_SAAS_RUNTIME_DSN='' KAITEN_EE_DEMO_STATUS_ENABLED=false
if [ "$edition" = cloud ]; then
    host=localhost
    export KAITEN_LOCAL_ACCOUNTS_PROFILE=saas KAITEN_LOCAL_TOKEN_CONTEXT=saas
    export KAITEN_LOCAL_SAAS_MIGRATION_DSN='postgres://kaiten_dev_saas_owner:local-owner@db:5432/kaiten_dev_saas?sslmode=disable'
    export KAITEN_LOCAL_SAAS_RUNTIME_DSN='postgres://kaiten_dev_saas_reader:local-reader@db:5432/kaiten_dev_saas?sslmode=disable'
    export KAITEN_EE_DEMO_STATUS_ENABLED=true
fi
export KAITEN_APP_URL="http://$host:$KAITEN_APP_PORT"

compose() {
    docker --context "$context" compose --env-file /dev/null --project-name "$project" \
        -f compose.yml --profile accounts "$@"
}
# Never operate against a same-named Compose project owned by another checkout.
verify_project() {
    ids=$(docker --context "$context" ps -aq --filter "label=com.docker.compose.project=$project")
    for id in $ids; do
        dir=$(docker --context "$context" inspect --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id")
        [ "$dir" = "$PWD" ] || { echo "Another checkout owns $project" >&2; exit 1; }
    done
}
# Never follow a preexisting symlink into another environment's credentials.
verify_credentials() {
    for path in "$PWD/dev" "$KAITEN_DEV_DIR" "$KAITEN_DEV_DIR"/*; do
        [ ! -L "$path" ] || { echo "Symlink is not allowed in $KAITEN_DEV_DIR" >&2; exit 1; }
    done
}
case "$2" in
    prepare)
        verify_project
        compose pull --ignore-buildable
        compose build api migrate seed-accounts
        ;;
    up)
        verify_project
        verify_credentials
        (umask 077; mkdir -p "$KAITEN_DEV_DIR")
        if [ "$edition" = cloud ]; then
            compose up -d --no-build --pull never --wait --wait-timeout 90 db
            db_id=$(compose ps -q db)
            db_mount=$(docker --context "$context" inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Type}}{{end}}{{end}}' "$db_id")
            [ "$db_mount" = volume ] || { echo 'Expected a Docker data volume, not a host database bind' >&2; exit 1; }
            compose exec -T db psql -X -q -v ON_ERROR_STOP=1 -U kaiten -d postgres \
                < docker/config/local-saas-db.sql
        fi
        compose up -d --no-build --pull never
        compose wait api-ready
        ready="http://$host:$KAITEN_PORT/api/readyz"
        curl --noproxy '*' --fail --silent --show-error --max-time 5 "$ready" >/dev/null
        printf 'API: %s\n' "$ready"
        ;;
    app)
        verify_credentials
        if [ "$edition" = community ]; then edition=ce; fi
        exec node app/scripts/local-dev.mjs --mode real --edition "$edition" --credentials "$KAITEN_DEV_DIR" \
            --port "$KAITEN_APP_PORT" --api-url "http://$host:$KAITEN_PORT/api"
        ;;
    status) verify_project; compose ps --all ;;
    stop) verify_project; compose stop ;;
    config) compose config ;;
esac
