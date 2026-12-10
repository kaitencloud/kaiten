{{/* Render-time validation, in one place, reported all at once.

Two jobs, and they are different jobs. validateRequired names the values this
release cannot be installed without -- site data (a database, a DNS name, an
AWS account) that no chart could default. validateProducers catches the other
failure, the one F5 of the deployment audit is about: a chart whose values are
each individually plausible and jointly describe a Deployment that cannot
start, because something it mounts is produced by something switched off.

Both fail the render. That is the point: the alternative to failing here is
discovering the same condition as a pod in CreateContainerConfigError, or as a
process exiting non-zero minutes into an install, which is the most expensive
place to learn it. `helm template` is the cheapest. */}}

{{/* Values with no possible default, collected into one message rather than
failed one at a time.

One at a time is what `required` gives you, and on a fresh install that means
nine renders to learn nine facts -- each one a separate trip through the
chart. They are all knowable at once, so they are reported at once. */}}
{{- define "saas-api.validateRequired" -}}
{{- $missing := list }}

{{- if not .Values.kaitenAPIURL }}
{{- $missing = append $missing "kaitenAPIURL — kaiten's Envoy-fronted API base URL (e.g. https://api.kaiten.example/api). Never kaiten's bare Service address: the client forwards a per-caller JWT that only Envoy is positioned to have validated." }}
{{- end }}

{{- if and (not .Values.externalSecrets.enabled) (not .Values.existingSecret) }}
{{- $missing = append $missing "a source for SAAS_API_DATABASE_CONNECTION_STRING — either externalSecrets.enabled=true (this chart creates the Secret from your store) or existingSecret=<name of a Secret you created, holding that key>. The process exits non-zero without it." }}
{{- end }}

{{- /* The bootstrap clerk ExternalSecret borrows this store ref, and only
renders when the Job it feeds does. */}}
{{- if or .Values.externalSecrets.enabled (and .Values.bootstrap.enabled .Values.bootstrap.clerk.externalSecret.enabled) }}
{{- if not .Values.externalSecrets.secretStoreRef.name }}
{{- $missing = append $missing "externalSecrets.secretStoreRef.name — the ClusterSecretStore/SecretStore the ExternalSecrets in this release read through." }}
{{- end }}
{{- end }}

{{- if and .Values.externalSecrets.enabled (not .Values.externalSecrets.path) }}
{{- $missing = append $missing "externalSecrets.path — the store path holding the keys listed under externalSecrets.keys." }}
{{- end }}

{{- if .Values.bootstrap.enabled }}
{{- if not .Values.kaitenPlatformAPIURL }}
{{- $missing = append $missing "kaitenPlatformAPIURL — kaiten's Platform API base URL, a second listener on its own port (e.g. http://kaiten-api:3001/api). Required by bootstrap.enabled=true: the Job mints its working credential there, because the Core listener refuses a platform credential outright." }}
{{- end }}
{{- if not .Values.bootstrap.svix.awsRegion }}
{{- $missing = append $missing "bootstrap.svix.awsRegion — required by bootstrap.enabled=true." }}
{{- end }}
{{- if not .Values.bootstrap.svix.rootReaderRoleARN }}
{{- $missing = append $missing "bootstrap.svix.rootReaderRoleARN — the IAM role this Job's IRSA identity assumes to read the Svix root token. Required by bootstrap.enabled=true." }}
{{- end }}
{{- if not .Values.bootstrap.svix.rootSecretID }}
{{- $missing = append $missing "bootstrap.svix.rootSecretID — the Secrets Manager secret holding the Svix root token. Required by bootstrap.enabled=true." }}
{{- end }}
{{- if not .Values.bootstrap.svix.environmentName }}
{{- $missing = append $missing "bootstrap.svix.environmentName — required by bootstrap.enabled=true." }}
{{- end }}
{{- if and .Values.bootstrap.clerk.externalSecret.enabled (not .Values.bootstrap.clerk.externalSecret.remoteKey) }}
{{- $missing = append $missing "bootstrap.clerk.externalSecret.remoteKey — the store path holding the vendor's OWN Clerk application secret key. That key is what lets the bootstrap Job find or create the vendor's Clerk organization, and it is mounted into that Job and nowhere else." }}
{{- end }}
{{- end }}

{{- /* ── ingress ─────────────────────────────────────────────────────────
The routes this service puts on kaiten's shared Gateway. Every blank below is a
route that renders and then does not work, and every one of them fails at
REQUEST time rather than install time -- a Gateway API backendRef to a Service
that does not exist is a status condition, an HTTPRoute on the wrong hostname is
a 404, and an extAuth policy pointing at a missing Service is a 403 with
failOpen: false. That whole class is why these are refused here. */}}
{{- if .Values.ingress.enabled }}
{{- $ing := .Values.ingress }}
{{- if not $ing.host }}
{{- $missing = append $missing "ingress.host — the hostname these HTTPRoutes answer on. It must be the SAME host kaiten's own chart uses (its ingress.host): both services answer paths under one host, which is the only reason these routes exist here rather than there. A different value is an HTTPRoute nothing ever matches." }}
{{- end }}
{{- if not $ing.gatewayName }}
{{- $missing = append $missing "ingress.gatewayName — the shared Gateway these routes attach to. Not created by this chart; it belongs to whoever runs the ingress, and kaiten's chart attaches to the same one." }}
{{- end }}
{{- if not $ing.gatewayNamespace }}
{{- $missing = append $missing "ingress.gatewayNamespace — the namespace that Gateway lives in. HTTPRoutes are namespace-scoped and this parentRef crosses namespaces, so it cannot be defaulted to this release's own." }}
{{- end }}
{{- if eq (len (default (list) $ing.paths)) 0 }}
{{- $missing = append $missing "ingress.paths — the paths under kaiten's /api that this service owns (default: /api/webhooks, /api/demo). Empty renders routes that match nothing, so every one of those paths keeps falling through to kaiten's own api and answers 404." }}
{{- end }}
{{- if and $ing.middlewares.jwt.enabled (not $ing.middlewares.jwt.jwksUrl) }}
{{- $missing = append $missing "ingress.middlewares.jwt.jwksUrl — the Clerk JWKS endpoint, required by ingress.middlewares.jwt.enabled=true. The same URL kaiten's api.middlewares.jwt.jwksUrl uses: one Clerk application, two independently rotatable SecurityPolicy objects." }}
{{- end }}
{{- /* The one name in this chart that names another release's object, needed by
the generic /webhooks route whose backend is kaiten's api rather than this
service. */}}
{{- if include "saas-api.webhooksRouteEnabled" . }}
{{- if not $ing.kaitenApi.service.name }}
{{- $missing = append $missing "ingress.kaitenApi.service.name — the name of KAITEN's api Service in this namespace (e.g. kaiten-api). No default, deliberately: kaiten's copy of these routes derived it from a release name, and a wrong value installed cleanly and then answered 500 on /webhooks. Required by svixSigning.webhooks.enabled=true, whose /webhooks route has kaiten's api as its BACKEND — this service only supplies the Svix check in front of it." }}
{{- end }}
{{- end }}
{{- end }}

{{- if $missing }}
{{- fail (printf "\n\nsaas-api: %d value(s) this release cannot be installed without.\nThey are site data — a database, a DNS name, an AWS account — so the chart has no default to fall back on.\n\n  - %s\n\nSee charts/saas-api/README.md, and charts/saas-api/ci/ for complete example value sets.\n" (len $missing) (join "\n\n  - " $missing)) }}
{{- end }}
{{- end }}

{{/* Nothing may mount a Secret that nothing in this release produces.

Every pairing below is one this chart knows about: consumer A reads Secret S,
and the only thing here that writes S is producer B. If A is on and B is off,
the render stops. The escape is not another flag -- it is pointing the
consumer at a different Secret, which is how you say "I made this one myself".

Which is also the limit of what is checked. Every pairing below names its
Secret in a value, so there is always a way to say "not yours to produce". The
mounts whose Secret name this chart derives from the release name --
<release>-svix-signing, <release>-clerk-applications, <release>-clerk-delete,
<release>-bootstrap-clerk -- are deliberately NOT guarded: an operator not
running ESO can create those under exactly those names, and a guard with no
escape would refuse a working install. The stock values leave the consumers of
three of those four off, so the default set has no dangling mount either way;
the full producer/consumer table is in README.md. */}}
{{- define "saas-api.validateProducers" -}}
{{- $issued := .Values.bootstrap.issuedTokenSecretName }}

{{- /* Not a producer pairing, but the same class of mistake: a flag whose
false value cannot work. config.Validate() requires
SAAS_API_DOGFOODING_TOKEN_FILE unconditionally, so dogfooding.enabled=false
renders a Deployment whose process exits non-zero on every start. Kept as a
flag rather than deleted, so a values file that sets it true keeps meaning
what it says -- but false is refused here rather than discovered as a
CrashLoopBackOff. */}}
{{- if and (not .Values.dogfooding.enabled) (include "saas-api.svixApiKeySecret" . | fromYaml) }}
{{- fail "\n\nsaas-api: dogfooding.enabled=false on a deployment that serves webhooks (SVIX_API_KEY is wired) is not a configuration this process can run.\nEvery webhooks route reads the caller's licence on the control plane with that credential, and the process refuses to start without one rather than serve webhooks to organizations whose licence it cannot read.\n\nFix it one of two ways:\n  - dogfooding.enabled=true, with dogfooding.tokenSecretName naming the credential (on a fleet, its zone token) and dogfooding.apiUrl naming the vendor deployment's API; or\n  - leave SVIX_API_KEY unwired (no svixApiKey.existingSecret, bootstrap.enabled=false), if this deployment serves no webhooks.\n" }}
{{- end }}

{{- if and (not .Values.dogfooding.enabled) .Values.demo.enabled }}
{{- fail "\n\nsaas-api: dogfooding.enabled=false with demo.enabled=true is not a configuration this process can run.\nThe demo module evaluates the demo-sandbox flag, and the flag checker refuses to start without a credential — so the pod would start, find no path for one it must have, and exit non-zero, forever.\n\nFix it one of two ways:\n  - demo.enabled=false, if this deployment serves no demo sandbox. The credential goes with it, which is the point: nothing else reads it.\n  - dogfooding.tokenSecretName=<a Secret you created>, if what you want is a credential this chart does not produce.\n" }}
{{- end }}

{{- if and (not .Values.dogfooding.enabled) .Values.betaFeatures.enabled }}
{{- fail "\n\nsaas-api: dogfooding.enabled=false with betaFeatures.enabled=true is not a configuration this process can run.\nPUT /api/beta-features reads the flag and writes the organization's KbK instance with the dogfooding credential, and the process refuses to start without one.\n\nSet dogfooding.enabled=true, or betaFeatures.enabled=false.\n" }}
{{- end }}

{{- if and (not .Values.dogfooding.enabled) .Values.planBilling.enabled }}
{{- fail "\n\nsaas-api: dogfooding.enabled=false with planBilling.enabled=true is not a configuration this process can run.\nPOST /api/plan/session evaluates the plan-billing flag and mints the KbK customer session with the dogfooding credential, and the process refuses to start without one.\n\nSet dogfooding.enabled=true with this fleet's zone credential, or planBilling.enabled=false.\n" }}
{{- end }}

{{- /* The vendor deployment's own saas-api key is never granted
write:customer_sessions (kbkprovisioning.SaaSAPITokenScopes): only the zone
credentials of the installations that sell plans are. Mounted here, every
session KbK is asked for answers 403 and the page 503s -- a render error is
the cheaper place to learn it. */}}
{{- if and .Values.planBilling.enabled .Values.dogfooding.enabled (eq .Values.dogfooding.tokenSecretName $issued) (eq .Values.dogfooding.tokenSecretKey "saas-api") }}
{{- fail "saas-api: Plan & usage needs a dogfooding credential with write:customer_sessions, not the bootstrap reporting credential." }}
{{- end }}

{{- if and .Values.dogfooding.enabled (eq .Values.dogfooding.tokenSecretName $issued) (not .Values.bootstrap.enabled) }}
{{- fail (printf "\n\nsaas-api: the Deployment mounts its dogfooding credential from the Secret %q, and bootstrap.enabled=false means nothing creates it.\nThe pod would stay in CreateContainerConfigError.\n\nFix it one of two ways:\n  - bootstrap.enabled=true, so the hook Job mints that credential before the Deployment applies; or\n  - dogfooding.tokenSecretName=<a Secret you created yourself>, which is how you tell this chart the credential is not its to produce.\n" $issued) }}
{{- end }}

{{- if and .Values.onboarding.enabled (eq .Values.onboarding.tokenSecretName $issued) (not .Values.bootstrap.enabled) }}
{{- fail (printf "\n\nsaas-api: onboarding.enabled=true mounts the Secret %q, and bootstrap.enabled=false means nothing creates it.\n\nFix it one of two ways:\n  - bootstrap.enabled=true; or\n  - onboarding.tokenSecretName=<a Secret you created yourself>.\n" $issued) }}
{{- end }}

{{- if and .Values.onboarding.enabled (not .Values.bootstrap.enabled) }}
{{- fail "\n\nsaas-api: onboarding.enabled=true, but bootstrap.enabled=false and the bootstrap Job is the only thing in this chart that produces SVIX_API_KEY.\nWithout that variable the onboarding module does not register at all, so INSTANCE_CREATED is delivered to a route that does not exist — a 404 the sender retries and nobody reads.\n\nSet bootstrap.enabled=true, or onboarding.enabled=false.\n" }}
{{- end }}

{{- if and .Values.zoneTokenPush.enabled (not .Values.bootstrap.enabled) }}
{{- fail (printf "\n\nsaas-api: zoneTokenPush.enabled=true pushes keys out of the Secret %q, and bootstrap.enabled=false means nothing writes them.\nEvery PushSecret would sit NotReady.\n" $issued) }}
{{- end }}

{{- /* `default (list)` because there are two ways to have no zones and only one
of them is an empty list. Commenting the entries out leaves the key present and
null, and `len` on a nil pointer is a template panic -- a Go stack trace where
the actionable message below belongs. */}}
{{- if and .Values.zoneTokenPush.enabled (eq (len (default (list) .Values.fleets)) 0) }}
{{- fail "\n\nsaas-api: zoneTokenPush.enabled=true with `fleets` empty renders no PushSecret at all, so every fleet's reporting credential stays in the cluster and never reaches the store its fleet reads from.\nDeclare the fleets this installation serves under `fleets`, or set zoneTokenPush.enabled=false.\n" }}
{{- end }}
{{- end }}

{{- /* A published path whose module is switched off routes traffic to a 404.
Gateway API resolves it by longest prefix, so the request reaches this service
and is refused here rather than falling through to kaiten's own /api -- which
looks like a broken deployment rather than a disabled feature. */}}
{{- define "saas-api.validateIngressPathsMatchModules" -}}
{{- if and .Values.ingress.enabled (not .Values.demo.enabled) }}
{{- range .Values.ingress.paths }}
{{- if hasPrefix "/api/demo" . }}
{{- fail (printf "\n\nsaas-api: ingress.paths publishes %q but demo.enabled=false.\nThe route would win the longest-prefix match and answer 404 from this service, which reads as a broken deployment rather than a disabled feature.\n\nRemove it from ingress.paths, or set demo.enabled=true.\n" .) }}
{{- end }}
{{- end }}
{{- end }}
{{- if and .Values.ingress.enabled (not .Values.planBilling.enabled) }}
{{- range .Values.ingress.paths }}
{{- if hasPrefix "/api/plan" . }}
{{- fail (printf "\n\nsaas-api: ingress.paths publishes %q but planBilling.enabled=false.\nThe route would win the longest-prefix match and answer 404 from this service, which reads as a broken deployment rather than a disabled feature.\n\nRemove it from ingress.paths, or set planBilling.enabled=true.\n" .) }}
{{- end }}
{{- end }}
{{- end }}
{{- if and .Values.ingress.enabled (not .Values.betaFeatures.enabled) }}
{{- range .Values.ingress.paths }}
{{- if hasPrefix "/api/beta-features" . }}
{{- fail (printf "\n\nsaas-api: ingress.paths publishes %q but betaFeatures.enabled=false.\nThe route would win the longest-prefix match and answer 404 from this service, which reads as a broken deployment rather than a disabled feature.\n\nRemove it from ingress.paths, or set betaFeatures.enabled=true.\n" .) }}
{{- end }}
{{- end }}
{{- end }}
{{- if and .Values.ingress.enabled .Values.betaFeatures.enabled (not (has "/api/beta-features" (default (list) .Values.ingress.paths))) }}
{{- fail "\n\nsaas-api: betaFeatures.enabled=true but ingress.paths does not publish /api/beta-features.\nPUT /api/beta-features/{flagSlug} would fall through to kaiten's own api and answer 404, so the console's beta settings never reach this service.\n\nAdd /api/beta-features to ingress.paths, or set betaFeatures.enabled=false.\n" }}
{{- end }}
{{- if and .Values.ingress.enabled .Values.planBilling.enabled (not (has "/api/plan" (default (list) .Values.ingress.paths))) }}
{{- fail "saas-api: Plan & usage requires the plan session route to be published." }}
{{- end }}
{{- end }}

{{/* Which kaiten this deployment evaluates feature flags against.

A flag is looked up by (slug, callerOrgID) and the flags are defined in KBK's
Dogfooding organization, so a lookup sent to any other kaiten cannot find one.
The credential is scoped to that same organization, so it authenticates against
kbk and nowhere else. URL and credential must therefore name the same kaiten,
and on every deployment except kbk that kaiten is not the local one.

Nothing about getting this wrong is loud. The lookup succeeds and finds nothing,
a not-found flag evaluates to its default, and the feature is silently off --
which is precisely the class of failure this file exists to convert into a
render error.

# What the condition below actually knows, and what it only infers

It cannot prove which installation is the control plane; no value states that.
What it has is a SIGNATURE: a deployment that publishes routes on a shared
Gateway (ingress.enabled) while provisioning nothing (bootstrap.enabled=false)
is serving somebody else's customers. That is a fleet, and a fleet's flags are
defined elsewhere.

Both clauses are deliberately scoped to that signature rather than to
bootstrap.enabled alone, so that ci/minimal-values.yaml -- an operator running
this chart with hand-made Secrets and no ingress at all -- is not told to name a
control plane it may well be. Being wrong in that direction costs a silent
default on a deployment with no published routes; being wrong in the other
direction fails a legitimate install at render time.

kaiten's chart makes the same judgement one layer down, refusing a fleet whose
metered.api_url is its own address. */}}
{{- define "saas-api.validateFlagSource" -}}
{{- $servesWebhooks := include "saas-api.svixApiKeySecret" . | fromYaml }}
{{- if and $servesWebhooks .Values.dogfooding.enabled .Values.ingress.enabled (not .Values.bootstrap.enabled) (not .Values.dogfooding.apiUrl) }}
{{- fail "\n\nsaas-api: a deployment that publishes routes but provisions nothing (ingress.enabled=true, bootstrap.enabled=false) — a fleet — serves webhooks, and dogfooding.apiUrl is unset.\nEvery webhooks route reads the caller's licence, and the licences live in the vendor deployment's Dogfooding organization: read from this deployment's own kaiten, the credential is refused and every webhooks request answers 503.\n\nSet dogfooding.apiUrl=<the vendor deployment's API>, e.g. https://control-plane.example.invalid/api — the only kaiten this credential authenticates against.\n" }}
{{- end }}
{{- if and .Values.planBilling.enabled .Values.dogfooding.enabled .Values.ingress.enabled (not .Values.bootstrap.enabled) (not .Values.dogfooding.apiUrl) }}
{{- fail "saas-api: Plan & usage on a fleet requires dogfooding.apiUrl for the control plane, not the local Core URL." }}
{{- end }}
{{- if and .Values.betaFeatures.enabled .Values.dogfooding.enabled .Values.ingress.enabled (not .Values.bootstrap.enabled) (not .Values.dogfooding.apiUrl) }}
{{- fail "\n\nsaas-api: betaFeatures.enabled=true on a deployment that publishes routes but provisions nothing (ingress.enabled=true, bootstrap.enabled=false) — a fleet — and dogfooding.apiUrl is unset.\nThe beta flags and the organizations' instances live in the vendor deployment's Dogfooding organization: asked of this deployment's own kaiten, no flag is found and every toggle is refused.\n\nSet dogfooding.apiUrl=<the vendor deployment's API>, e.g. https://control-plane.example.invalid/api.\n" }}
{{- end }}
{{- if and (or .Values.demo.enabled .Values.planBilling.enabled .Values.betaFeatures.enabled $servesWebhooks) .Values.dogfooding.enabled .Values.ingress.enabled (not .Values.bootstrap.enabled) }}
{{- if not .Values.dogfooding.apiUrl }}
{{- fail "\n\nsaas-api: demo.enabled=true on a deployment that publishes routes but provisions nothing (ingress.enabled=true, bootstrap.enabled=false) — a fleet — and dogfooding.apiUrl is unset.\nFlags would be evaluated against this deployment's own kaiten, where they are not defined: the lookup finds nothing, the flag reads as its default, and the feature is silently off.\n\nFix it one of two ways:\n  - dogfooding.apiUrl=<the vendor deployment's API>, e.g. https://control-plane.example.invalid/api — the kaiten whose Dogfooding organization defines the flags, and the only one this credential authenticates against; or\n  - demo.enabled=false, if this deployment serves no demo sandbox. The credential goes with it.\n" }}
{{- end }}
{{- if and .Values.ingress.host (contains .Values.ingress.host .Values.dogfooding.apiUrl) }}
{{- fail (printf "\n\nsaas-api: dogfooding.apiUrl points at %q, which is this deployment's own hostname, on a deployment that provisions nothing (bootstrap.enabled=false).\nThe flags and the licences are in the vendor deployment's Dogfooding organization, so a lookup sent here cannot find them: every flag reads as its default, and every webhooks request answers 503.\n\nSet dogfooding.apiUrl to the vendor deployment's API instead.\n" .Values.ingress.host) }}
{{- end }}
{{- end }}
{{- end }}

{{/* An exporter with nowhere to send. The SDK accepts it: spans batch toward an
endpoint that never resolves, so the process looks instrumented and the backend
stays empty -- the same silent shape as a flag evaluated against the wrong
installation. */}}
{{- define "saas-api.validateOtel" -}}
{{- if and .Values.otel.enabled (not .Values.otel.endpoint) }}
{{- fail "\n\nsaas-api: otel.enabled=true with otel.endpoint empty.\nSpans would be batched toward nowhere: the exporter builds, the process looks instrumented, and nothing ever arrives.\n\nSet otel.endpoint to the collector, as host:port with no scheme (e.g. otlp.example.invalid:4318).\nNote otel.metricsEndpoint is separate and does NOT default to it -- leave it empty and metrics are not exported at all.\n" }}
{{- end }}
{{- end }}
