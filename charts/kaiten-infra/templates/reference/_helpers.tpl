{{- define "kaiten-infra.referenceBundle" -}}
{{- $path := printf "upstream/%s.yaml" .name }}
{{- required (printf "missing %s: use the assembled kaiten-infra archive or run packaging/assemble.sh" $path) (.root.Files.Get $path) }}
{{- end -}}
{{- define "kaiten-infra.referenceBroker" -}}
{{- if .Values.rabbitmq.enabled -}}
{{- include "kaiten-infra.rabbitmqName" . -}}
{{- else -}}
{{- required "reference.externalRabbitmqHost is needed with rabbitmq.enabled=false" .Values.reference.externalRabbitmqHost -}}
{{- end -}}
{{- end -}}
{{- define "kaiten-infra.referencePostgresName" -}}
{{- printf "%s-postgres" .Release.Name -}}
{{- end -}}
{{- define "kaiten-infra.referencePostgresImage" -}}
docker.io/library/postgres:17.12-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7
{{- end -}}
