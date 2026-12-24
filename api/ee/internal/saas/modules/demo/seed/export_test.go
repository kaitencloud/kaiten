package seed

import "testing"

// FakeOrganization is the organization behind fakeKaiten, for the tests of the
// module's routes, which cannot live in this package: the module imports it.
type FakeOrganization struct{ fake *fakeKaiten }

// NewFakeOrganization returns an empty organization and the port to it.
func NewFakeOrganization(t *testing.T) (*FakeOrganization, Core) {
	t.Helper()
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)
	return &FakeOrganization{fake: fake}, newSDKClient(t, server.URL)
}

// Refuse makes call answer status, until Accept.
func (o *FakeOrganization) Refuse(call string, status int) { o.fake.fail[call] = status }

func (o *FakeOrganization) Accept() { o.fake.fail = map[string]int{} }

// BillingOn turns billing on for the organization.
func (o *FakeOrganization) BillingOn() { o.fake.billingOn() }

// Delete deletes what Holds lists as path, by hand and not through the port.
func (o *FakeOrganization) Delete(path string) { delete(o.fake.plain, path) }

// Calls is every call made so far.
func (o *FakeOrganization) Calls() []string { return o.fake.calls }

// Holds lists what exists, but for the two service accounts.
func (o *FakeOrganization) Holds() []string { return o.fake.existing() }
