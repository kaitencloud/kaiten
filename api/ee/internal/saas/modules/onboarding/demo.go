package onboarding

import sdk "github.com/kaitencloud/sdk-go"

// # A demo organization asked for by a customer
//
// A fleet creates the instance (modules/demo/demoactivation), beside the
// customer's own and under a placeholder slug, and its deployed event onboards
// it as it does any other: nothing here knows of the request but the metadata
// below. The keys are this package's because it reads them; the fleet writes
// them through DemoMetadata.
const (
	// demoMetadataKey marks an instance as a customer's throwaway sandbox: see
	// isSandbox. The control plane's demo-sandbox flag reads the same key.
	demoMetadataKey = "demo"

	// demoRequesterMetadataKey is a second address that is given access, beside
	// the owner's: the person who asked for the demo organization, signed in to
	// the same identity provider application with that address.
	demoRequesterMetadataKey = "demoRequestedBy"

	// demoActivatedFromMetadataKey is the id of the instance whose organization
	// asked for it. It is absent from a demo organization made by hand.
	demoActivatedFromMetadataKey = "demoActivatedFrom"
)

// DemoMetadata is the metadata of the demo instance that requester, a signed-in
// member of the organization from is the instance of, asks for. What from says
// of its owner is copied as it is: an address that is only ever invited stays
// one.
func DemoMetadata(from sdk.Instance, requester string) map[string]any {
	metadata := map[string]any{
		demoMetadataKey:              true,
		demoRequesterMetadataKey:     requester,
		demoActivatedFromMetadataKey: derefString(from.Id),
	}
	if from.Metadata != nil {
		for _, key := range []string{ownerMetadataKey, ownerInviteOnlyMetadataKey} {
			if value, ok := (*from.Metadata)[key]; ok {
				metadata[key] = value
			}
		}
	}
	return metadata
}

// IsDemo reports whether inst is a demo organization's, however it was made.
func IsDemo(inst sdk.Instance) bool { return isSandbox(instanceFromSDK(inst)) }

// IsActivatedDemo reports whether inst is the one of a demo organization that a
// customer asked for.
func IsActivatedDemo(inst sdk.Instance) bool {
	from, _ := instanceFromSDK(inst).Metadata[demoActivatedFromMetadataKey].(string)
	return from != "" && IsDemo(inst)
}

// DemoOrganizationName is the name onboarding gives the organization of a demo
// instance named name.
func DemoOrganizationName(name string) string {
	if hasDemoSuffix(name) {
		return name
	}
	return name + " Demo"
}
