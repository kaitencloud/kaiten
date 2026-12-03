{{- define "saas-api.validateUnifiedVendor" -}}
{{- include "saas-api.validateIngressPathsMatchModules" . -}}
{{- if not (and .Values.ingress.enabled .Values.onboarding.enabled .Values.onboarding.checkoutZoneSlug .Values.onboarding.tokenSecretName .Values.onboarding.tokenSecretKey .Values.kaitenPlatformAPIURL .Values.clerk.deleteToken.enabled .Values.svixSigning.webhooks.enabled .Values.svixSigning.clerkWebhook.enabled) -}}
{{- fail "unified vendor requires its existing ingress, checkout/onboarding, Platform API and signed Clerk/Svix routes" -}}
{{- end -}}
{{- if ne (trimAll "/" .Values.kaitenAPIURL) (trimAll "/" .Values.dogfooding.apiUrl) -}}
{{- fail "unified vendor must use its own KbK control-plane API" -}}
{{- end -}}
{{- if not (and .VendorSecrets.clerkApplications .VendorSecrets.svixEnvironments .Values.clerk.applications .Values.svixEnvironments.environments) -}}
{{- fail "unified vendor requires existing Clerk application and Svix environment key maps" -}}
{{- end -}}
{{- $bindings := list (printf "%s/%s" .Values.dogfooding.tokenSecretName .Values.dogfooding.tokenSecretKey) (printf "%s/%s" .Values.onboarding.tokenSecretName .Values.onboarding.tokenSecretKey) -}}
{{- range $purpose := list "onboardingSigning" "webhookSigning" "clerkWebhookSigning" "clerkDeletion" -}}
{{- $ref := index $.VendorSecrets $purpose | default dict -}}
{{- if not (and $ref.name $ref.key) -}}
{{- fail (printf "unified vendor requires an existing Secret name and key for %s" $purpose) -}}
{{- end -}}
{{- $bindings = append $bindings (printf "%s/%s" $ref.name $ref.key) -}}
{{- end -}}
{{- if ne (len (uniq $bindings)) (len $bindings) -}}
{{- fail "unified vendor requires distinct scoped token and signing key references" -}}
{{- end -}}
{{- end -}}

{{- define "saas-api.vendorVolumeMounts" -}}
- name: saas-onboarding-token
  mountPath: {{ .Values.onboarding.mountPath | quote }}
  readOnly: true
- name: saas-signing
  mountPath: {{ .Values.svixSigning.mountPath | quote }}
  readOnly: true
- name: saas-clerk-deletion
  mountPath: {{ .Values.clerk.deleteToken.mountPath | quote }}
  readOnly: true
- name: saas-clerk-applications
  mountPath: {{ .Values.clerk.keyDir | quote }}
  readOnly: true
- name: saas-svix-environments
  mountPath: {{ .Values.svixEnvironments.keyDir | quote }}
  readOnly: true
{{- end -}}

{{- define "saas-api.vendorVolumes" -}}
- name: saas-onboarding-token
  secret:
    secretName: {{ .Values.onboarding.tokenSecretName | quote }}
    items:
      - key: {{ .Values.onboarding.tokenSecretKey | quote }}
        path: service-token
- name: saas-signing
  projected:
    sources:
      {{- range $file, $ref := dict "onboardingSigningSecret" .VendorSecrets.onboardingSigning "webhooksSigningSecret" .VendorSecrets.webhookSigning "clerkWebhookSigningSecret" .VendorSecrets.clerkWebhookSigning }}
      - secret:
          name: {{ $ref.name | quote }}
          items:
            - key: {{ $ref.key | quote }}
              path: {{ $file | quote }}
      {{- end }}
- name: saas-clerk-deletion
  secret:
    secretName: {{ .VendorSecrets.clerkDeletion.name | quote }}
    items:
      - key: {{ .VendorSecrets.clerkDeletion.key | quote }}
        path: token
- name: saas-clerk-applications
  secret:
    secretName: {{ .VendorSecrets.clerkApplications | quote }}
    items:
      {{- range .Values.clerk.applications }}
      - key: {{ required "unified vendor requires a Clerk application name" .name | quote }}
        path: {{ .name | quote }}
      {{- end }}
- name: saas-svix-environments
  secret:
    secretName: {{ .VendorSecrets.svixEnvironments | quote }}
    items:
      {{- range .Values.svixEnvironments.environments }}
      - key: {{ required "unified vendor requires a Svix environment name" .name | quote }}
        path: {{ .name | quote }}
      {{- end }}
{{- end -}}
