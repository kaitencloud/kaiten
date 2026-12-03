# Generate only allowlisted chart values. Site input is not a Helm overlay.
def dns_label: test("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$");
def host: length <= 253 and contains(".") and (split(".") | all(.[]; dns_label)) and test("[a-z]$");
def jwks: capture("^https://(?<domain>[^/:]+)[/][.]well-known/jwks[.]json$") | .domain | host;
def uuid: test("^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$") and . != "00000000-0000-0000-0000-000000000000";
def site:
  keys == ["clerkPublishableKey", "gatewayName", "gatewayNamespace", "host", "jwksUrl", "listener"] and
  (.clerkPublishableKey | test("^pk_test_[A-Za-z0-9_-]{8,256}$")) and
  (.gatewayName | dns_label) and (.gatewayNamespace | dns_label) and
  (.listener | dns_label) and (.host | host) and ([.jwksUrl | jwks] == [true]);

# Validate and render one document in the same read.
if length == 1 and (.[0] | type == "object") then .[0] else error("expected one site object") end |
# The operator attests both sites are NPD-only. Do not reuse a listener,
# browser issuer or hostname; a longest-prefix/shared gateway can steal traffic.
if $role != "kbk" and $role != "fleet" then error("invalid role")
elif (keys != ["flagSourceOrgId", "fleet", "kbk"]) or
  (try (.kbk | site) catch false | not) or (try (.fleet | site) catch false | not) or
  (try (.flagSourceOrgId | uuid) catch false | not) or
  (.kbk.host == .fleet.host) or (.kbk.jwksUrl == .fleet.jwksUrl) or
  (.kbk.clerkPublishableKey == .fleet.clerkPublishableKey) or
  ([.kbk.gatewayNamespace,.kbk.gatewayName,.kbk.listener] == [.fleet.gatewayNamespace,.fleet.gatewayName,.fleet.listener])
then error("invalid or shared NPD site bindings")
else
  . as $sites | .[$role] as $site |
  {
    ingress: {
      enabled: true, host: $site.host, gatewayName: $site.gatewayName,
      gatewayNamespace: $site.gatewayNamespace, listenerName: $site.listener
    },
    api: {
      middlewares: {jwt: {enabled: true, jwksUrl: $site.jwksUrl}},
      env: {KAITEN_PLATFORM_FLAGS_ORGANIZATION_ID: $sites.flagSourceOrgId}
    },
    app: {configMap: {VITE_API_URL: ("https://" + $site.host + "/api"), VITE_CLERK_PUBLISHABLE_KEY: $site.clerkPublishableKey}}
  } |
  if $role == "fleet" then
    # This is the existing narrow Core platform-flag read source. Billing and
    # metering remain off. The token is an existing NPD Secret, not a value.
    .api.env.KAITEN_METERED_API_URL = ("https://" + $sites.kbk.host + "/api") |
    .api.env.KAITEN_METERED_TOKEN_FILE = "/var/run/kaiten-npd-kbk/token" |
    .api.extraVolumes = [{name:"npd-kbk-flags", secret:{secretName:"kaiten-merge-kbk-flags", items:[{key:"token",path:"token"}]}}] |
    .api.extraVolumeMounts = [{name:"npd-kbk-flags",mountPath:"/var/run/kaiten-npd-kbk",readOnly:true}]
  else . end
end
