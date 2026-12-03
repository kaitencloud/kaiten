# SaaS handlers in Cloud

This is the SaaS code that runs inside the Cloud `kaiten-api`, not a deprecated copy of it. It was imported from `kaitencloud/saas-api@4c3141d9fb43702b5a1afaaf91e0b640ec9305d5`. Keep the original routes, provider identities, and database history. The Community edition does not build these packages.

Core owns process lifecycle and Dapr ingestion. The Cloud runtime supplies the SaaS consumer to Core's dispatcher, reuses Core authorization and demo ports for the same fleet, and opens the existing dedicated SaaS database. Ports are in-process interfaces for same-deployment operations; external provider requests and calls from a fleet to its separate control plane still use the network.

Keep `kaiten-api --serve-retained-saas` as the explicit split rollback command while existing deployments need it. Only that entrypoint constructs the split authorization and demo HTTP adapters and starts a separate Dapr callback. Neither serving mode runs schema migrations.
