{{- define "kaiten.managed.appBindings" -}}
{{- $p := .Release.Name -}}
settings:
  bootstrap: {enabled: false}
  externalSecrets: {enabled: false}
  zoneTokenPush: {enabled: false}
{{- if eq .Values.cloud.unifiedSaaS.profile "vendor" }}
  dogfooding: {enabled: true, tokenSecretName: {{ $p }}-issued-tokens, tokenSecretKey: saas-api}
  svixApiKey: {existingSecret: {{ $p }}-svix, key: svix_api_key}
  onboarding: {tokenSecretName: {{ $p }}-issued-tokens, tokenSecretKey: saas-api-onboarding}
  kaitenPlatformAPIURL: {{ printf "http://%s:%v/api" (include "kaiten.apiFullname" .) .Values.api.service.platformPort | quote }}
vendor:
  onboardingSigning: {name: {{ $p }}-svix, key: onboarding_svix_signing_secret}
  webhookSigning: {name: {{ $p }}-signing, key: webhooksSigningSecret}
  clerkWebhookSigning: {name: {{ $p }}-signing, key: clerkWebhookSigningSecret}
  clerkDeletion: {name: {{ $p }}-platform-credential, key: platform-token}
  clerkApplications: {{ $p }}-clerk-applications
  svixEnvironments: {{ $p }}-svix-environments
{{- else }}
  dogfooding: {enabled: true, tokenSecretName: {{ $p }}-fleet-runtime, tokenSecretKey: zone-token}
  svixApiKey: {existingSecret: {{ $p }}-fleet-runtime, key: svix_api_key}
  onboarding: {enabled: false}
vendor: {}
{{- end }}
{{- end }}

{{- define "kaiten.managed.externalSecret" -}}
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: {{ .name }}
  namespace: {{ .root.Release.Namespace }}
  {{- if .hook }}
  annotations:
    helm.sh/hook: pre-install,pre-upgrade
    helm.sh/hook-weight: "-10"
    helm.sh/hook-delete-policy: before-hook-creation,hook-succeeded
  {{- end }}
spec:
  secretStoreRef:
    {{- toYaml .root.Values.cloud.managed.storeRef | nindent 4 }}
  target:
    name: {{ .name }}
    creationPolicy: Owner
    deletionPolicy: Retain
  data:
    {{- range $name, $ref := .keys }}
    - secretKey: {{ $name | quote }}
      remoteRef: {{- toYaml (pick $ref "key" "property") | nindent 8 }}
    {{- end }}
{{- end }}
