{{/* Record identity, not readiness. No credentials or connection strings. */}}
{{- define "kaiten-infra.referenceState" -}}
{{- $ref := .Values.reference -}}
{{- $cdc := .Values.debeziumServer -}}
{{- $layout := dict
    "controllers" $ref.controllers
    "brokerEnabled" .Values.rabbitmq.enabled
    "brokerHost" $ref.externalRabbitmqHost
    "postgresEnabled" $ref.postgres.enabled
    "appId" $ref.daprAppId -}}
{{- $cdcIdentity := "" -}}
{{- if $cdc.enabled -}}
{{- $cdcIdentity = dict
    "slot" $cdc.replication.slotName
    "publication" $cdc.replication.publicationName
    "topicPrefix" $cdc.replication.topicPrefix
    "snapshotMode" $cdc.snapshotMode
    "databaseSecret" $cdc.database.existingSecret
    "databasePort" (toString $cdc.database.port)
    "offsetFile" $cdc.offsetFileName
    "historyFile" $cdc.schemaHistoryFileName
    "storageType" $cdc.storage.type
    "storageClaim" $cdc.storage.existingClaim
    | toJson | sha256sum -}}
{{- end -}}
{{- dict "phase" $ref.phase "layout" ($layout | toJson | sha256sum) "cdcIdentity" $cdcIdentity | toJson -}}
{{- end -}}

{{- define "kaiten-infra.validateReferenceTransition" -}}
{{- $previous := .previous -}}
{{- $next := .next -}}
{{- if not (and $previous $previous.phase $previous.layout (hasKey $previous "cdcIdentity")) -}}
{{- fail "reference release state is missing or incomplete; refuse to upgrade or adopt a legacy release" -}}
{{- end -}}
{{- if ne $previous.layout $next.layout -}}
{{- fail "reference controller, database, broker and queue ownership are fixed at install; use a separately approved ownership change" -}}
{{- end -}}
{{- $following := dict "control-planes" "rabbitmq-controllers" "rabbitmq-controllers" "broker" "broker" "foundation" "foundation" "foundation" -}}
{{- if or (not (hasKey $following $previous.phase)) (not (has $next.phase (list $previous.phase (get $following $previous.phase)))) -}}
{{- fail (printf "reference phase cannot move from %s to %s: retry the same phase or advance one phase" $previous.phase $next.phase) -}}
{{- end -}}
{{- if and $next.cdcIdentity (ne $previous.phase "foundation") -}}
{{- fail "reference CDC activation requires a separately applied foundation phase" -}}
{{- end -}}
{{- if and $previous.cdcIdentity (ne $previous.cdcIdentity $next.cdcIdentity) -}}
{{- fail "reference CDC cannot be disabled or change database, slot, publication, or offset identity on an ordinary upgrade" -}}
{{- end -}}
{{- end -}}
