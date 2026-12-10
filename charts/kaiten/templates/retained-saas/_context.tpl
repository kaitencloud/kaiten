{{- define "kaiten.saasCredentialContext" -}}
{{- $credentials := .Values.cloud.unifiedSaaS.credentialResources -}}
{{- if $credentials.namePrefix -}}
{{- if not (and .Values.cloud.enabled .Values.cloud.unifiedSaaS.enabled (eq .Values.cloud.unifiedSaaS.profile "vendor")) -}}
{{- fail "cloud.unifiedSaaS.credentialResources requires the unified Cloud vendor profile" -}}
{{- end -}}
{{- $context := include "kaiten.retainedSaaS.values" . | fromYaml -}}
{{- /* Use the old name for credential resources only, not for routes or workloads. */ -}}
{{- $_ := set $context "UnifiedListener" false -}}
{{- $_ := set $context.Release "Name" $credentials.namePrefix -}}
{{- $_ := mergeOverwrite $context.Values (deepCopy $credentials.settings) -}}
{{- $_ := set $context "KeepCredentials" $credentials.retain -}}
{{- toYaml $context -}}
{{- else if .Values.cloud.retainedSaaS.enabled -}}
{{- include "kaiten.retainedSaaS.values" . -}}
{{- end -}}
{{- end -}}

{{- define "saas-api.credentialMetadata" -}}
labels:
  {{- include "saas-api.labels" . | nindent 2 }}
{{- if .KeepCredentials }}
annotations:
  helm.sh/resource-policy: keep
{{- end }}
{{- end -}}

{{- define "kaiten.retainedSaaS.values" -}}
{{- $defaults := .Files.Get "files/retained-saas/values.yaml" | fromYaml -}}
{{- if not $defaults -}}
{{- fail "the retained SaaS templates require the Cloud chart source" -}}
{{- end -}}
{{- $unified := .Values.cloud.unifiedSaaS.enabled -}}
{{- $overrides := .Values.cloud.retainedSaaS.settings -}}
{{- if $unified -}}
{{- $overrides = .Values.cloud.unifiedSaaS.settings -}}
{{- end -}}
{{- $settings := mergeOverwrite $defaults (deepCopy $overrides) -}}
{{- $_ := set $settings "unifiedImage" (include "kaiten.cloudImage" (list . "api")) -}}
{{- $_ := set $settings "unifiedAdminImage" (include "kaiten.cloudImage" (list . "adminTools")) -}}
{{- $vendor := dict -}}
{{- if and $unified (eq .Values.cloud.unifiedSaaS.profile "vendor") -}}
{{- $vendor = .Values.cloud.unifiedSaaS.vendorSecrets -}}
{{- end -}}
{{- if and $unified .Values.cloud.managed.enabled -}}
{{- $bindings := include "kaiten.managed.appBindings" . | fromYaml -}}
{{- $vendor = $bindings.vendor -}}
{{- $settings = mergeOverwrite $settings $bindings.settings -}}
{{- end -}}
{{- toYaml (dict "UnifiedListener" $unified "VendorSecrets" $vendor "Values" $settings "Release" .Release "Chart" (dict "Name" .Chart.Name "Version" .Chart.Version "AppVersion" .Chart.AppVersion)) -}}
{{- end -}}
