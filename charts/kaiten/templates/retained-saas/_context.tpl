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
{{- $_ := set $settings "unifiedImage" .Values.cloud.images.api -}}
{{- $_ := set $settings "unifiedAdminImage" .Values.cloud.images.adminTools -}}
{{- $vendor := dict -}}
{{- if and $unified (eq .Values.cloud.unifiedSaaS.profile "vendor") -}}
{{- $vendor = .Values.cloud.unifiedSaaS.vendorSecrets -}}
{{- end -}}
{{- toYaml (dict "UnifiedListener" $unified "VendorSecrets" $vendor "Values" $settings "Release" .Release "Chart" (dict "Name" .Chart.Name "Version" .Chart.Version "AppVersion" .Chart.AppVersion)) -}}
{{- end -}}
