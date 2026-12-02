{{- define "kaiten.daprLoopbackConfig" -}}
{{- printf "%s-dapr-local" (include "kaiten.apiFullname" . | trunc 52 | trimSuffix "-") -}}
{{- end -}}

{{- define "kaiten.validateDaprLoopback" -}}
{{- $port := .Values.api.daprCallbackPort -}}
{{- $ann := .Values.api.podAnnotations | default dict -}}
{{- if .Values.api.daprCallbackSecret -}}
{{- fail "Dapr loopback callbacks and api.daprCallbackSecret are mutually exclusive" -}}
{{- end -}}
{{- range $key := list "enabled" "app-id" "app-port" "app-channel-address" "app-protocol" "app-ssl" "sidecar-listen-addresses" "unix-domain-socket-path" "config" "app-token-secret" "enable-app-health-check" "app-health-check-path" "disable-init-endpoints" "sidecar-image" "env" "env-from-secret" "enable-debug" -}}
{{- $annotation := printf "dapr.io/%s" $key -}}
{{- if hasKey $ann $annotation -}}
{{- fail (printf "Dapr loopback mode owns %s; remove it from api.podAnnotations" $annotation) -}}
{{- end -}}
{{- end -}}
{{- $appPorts := dict "api.daprCallbackPort" $port "api.service.port" .Values.api.service.port "api.service.platformPort" .Values.api.service.platformPort -}}
{{- if .Values.cloud.unifiedSaaS.enabled -}}
{{- $settings := (include "kaiten.retainedSaaS.values" . | fromYaml).Values -}}
{{- $_ := set $appPorts "SaaS service port" $settings.service.port -}}
{{- end -}}
{{- /* Dapr 1.18.3 injector defaults (3501 is the kubelet-facing health port). */ -}}
{{- $daprPorts := dict "Dapr HTTP" 3500 "Dapr public health" 3501 -}}
{{- range $key, $default := dict "grpc-port" 50001 "internal-grpc-port" 50002 "metrics-port" 9090 -}}
{{- $annotation := printf "dapr.io/%s" $key -}}
{{- $value := $default -}}
{{- if hasKey $ann $annotation -}}
{{- $value = get $ann $annotation -}}
{{- end -}}
{{- $_ := set $daprPorts $annotation $value -}}
{{- end -}}
{{- if eq (lower (toString (get $ann "dapr.io/enable-profiling"))) "true" -}}
{{- $_ := set $daprPorts "Dapr profiling" 7777 -}}
{{- end -}}
{{- $used := dict -}}
{{- range $name, $value := merge $appPorts $daprPorts -}}
{{- $text := toString $value -}}
{{- if or (not (regexMatch "^[1-9][0-9]{0,4}$" $text)) (gt (int $text) 65535) -}}
{{- fail (printf "%s must be a valid TCP port (1-65535) in Dapr loopback mode" $name) -}}
{{- end -}}
{{- if hasKey $used $text -}}
{{- fail (printf "Dapr loopback port conflict: %s and %s both use %s" $name (get $used $text) $text) -}}
{{- end -}}
{{- $_ := set $used $text $name -}}
{{- end -}}
{{- end -}}
