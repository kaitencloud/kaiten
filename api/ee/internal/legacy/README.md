# Retained SaaS execution role

The source baseline for the serving implementation, the commands in
`api/ee/internal/commands/legacyadmin` and the retained Helm settings in
`charts/kaiten/templates/retained-saas` is
`kaitencloud/saas-api@4c3141d9fb43702b5a1afaaf91e0b640ec9305d5`.
The move preserves the handlers and their fixtures. Changes to the import
cover module paths and shared Core packages, process lifecycle, CLI ownership,
and Helm packaging. The experimental EE journal and authorization code are
not selected here.

Use the Cloud `kaiten-api --serve-retained-saas` role in place of the old
`saas-api` binary. It keeps the old listener, configuration, provider bindings,
a separate SaaS database pool, and the existing Core API for authorization and
commercial admission. It never opens the Core database. The ordinary Cloud
`kaiten-api` role does not need the SaaS database unless the optional demo
reader is enabled. Neither serving role runs migrations.

The retained role is part of the public Kaiten source tree, but is not built
into Community packages. The public chart and code require explicit deployment
settings; credentials and site inventories remain external. The existing
Apache-2.0 Community grant is unchanged.
