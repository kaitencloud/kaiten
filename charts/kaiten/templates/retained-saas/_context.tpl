{{- define "kaiten.retainedSaaS.values" -}}
{{- $defaults := .Files.Get "files/retained-saas/values.yaml" | fromYaml -}}
{{- if not $defaults -}}
{{- fail "the retained SaaS templates require the Cloud chart source" -}}
{{- end -}}
{{- $settings := mergeOverwrite $defaults (deepCopy .Values.cloud.retainedSaaS.settings) -}}
{{- $_ := set $settings "unifiedImage" .Values.cloud.images.api -}}
{{- $_ := set $settings "unifiedAdminImage" .Values.cloud.images.adminTools -}}
{{- toYaml (dict "Values" $settings "Release" .Release "Chart" (dict "Name" .Chart.Name "Version" .Chart.Version "AppVersion" .Chart.AppVersion)) -}}
{{- end -}}
