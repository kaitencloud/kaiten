package account

import (
	"bytes"
	json "encoding/json/v2"
	"math/big"

	"github.com/google/uuid"
)

// These private wire types are specific to the proposed v1 endpoint. Neither a
// general billing SDK response nor a customer portal document is admissible.
type kbkBindingV1 struct {
	TenantID     kbkUUID `json:"tenantId"`
	VendorOrg    kbkUUID `json:"vendorOrg"`
	DeploymentID kbkUUID `json:"deploymentId"`
	Generation   kbkUUID `json:"generation"`
	InstanceID   kbkUUID `json:"instanceId"`
	CustomerID   kbkUUID `json:"customerId"`
}

func newKBKBindingV1(b BillingBinding) kbkBindingV1 {
	return kbkBindingV1{
		TenantID: kbkUUID(b.TenantID), VendorOrg: kbkUUID(b.VendorOrg), DeploymentID: kbkUUID(b.DeploymentID),
		Generation: kbkUUID(b.Generation), InstanceID: kbkUUID(b.InstanceID), CustomerID: kbkUUID(b.CustomerID),
	}
}

func (b kbkBindingV1) binding() BillingBinding {
	return BillingBinding{
		TenantID: uuid.UUID(b.TenantID), VendorOrg: uuid.UUID(b.VendorOrg), DeploymentID: uuid.UUID(b.DeploymentID),
		Generation: uuid.UUID(b.Generation), InstanceID: uuid.UUID(b.InstanceID), CustomerID: uuid.UUID(b.CustomerID),
	}
}

type kbkUUID uuid.UUID

func (id kbkUUID) MarshalText() ([]byte, error) { return uuid.UUID(id).MarshalText() }

func (id *kbkUUID) UnmarshalText(text []byte) error {
	parsed, err := uuid.ParseBytes(text)
	if err != nil || parsed == uuid.Nil || string(text) != parsed.String() {
		return errBillingUnverified
	}
	*id = kbkUUID(parsed)
	return nil
}

type kbkSnapshotV1 struct {
	Binding            kbkBindingV1        `json:"binding"`
	InstanceSlug       string              `json:"instanceSlug"`
	LicenseSlug        string              `json:"licenseSlug"`
	SubscriptionStatus kbkNullable[string] `json:"subscriptionStatus"`
	NumericUsage       []kbkNumericUsageV1 `json:"numericUsage"`
}

type kbkNumericUsageV1 struct {
	Slug  string                   `json:"slug"`
	Limit *kbkQuantity             `json:"limit"`
	Used  kbkNullable[kbkQuantity] `json:"used"`
}

// kbkNullable distinguishes a required explicit null from an omitted field.
type kbkNullable[T any] struct {
	present bool
	value   *T
}

func (n *kbkNullable[T]) UnmarshalJSON(b []byte) error {
	n.present = true
	return json.Unmarshal(b, &n.value)
}

type kbkQuantity float64

func (q *kbkQuantity) UnmarshalJSON(b []byte) error {
	if string(b) == "-1" {
		*q = -1
		return nil
	}
	// The v1 wire accepts small non-negative JSON decimals without exponents.
	// Check the exact bound before rounding to the Console's float64 domain.
	if len(b) == 0 || len(b) > 40 || b[0] < '0' || b[0] > '9' || bytes.ContainsAny(b, "eE") {
		return errBillingUnverified
	}
	n, ok := new(big.Rat).SetString(string(b))
	if !ok || n.Cmp(big.NewRat(maxQuantity, 1)) > 0 {
		return errBillingUnverified
	}
	value, _ := n.Float64()
	*q = kbkQuantity(value)
	return nil
}

func kbkQuantityPtr(q *kbkQuantity) *float64 {
	if q == nil {
		return nil
	}
	value := float64(*q)
	return &value
}

func (r kbkSnapshotV1) verifiedSnapshot(expected BillingBinding) (BillingSnapshot, bool) {
	binding := r.Binding.binding()
	if binding != expected || !r.SubscriptionStatus.present || r.NumericUsage == nil || len(r.NumericUsage) > maxMetrics {
		return BillingSnapshot{}, false
	}
	out := BillingSnapshot{Binding: binding, InstanceSlug: r.InstanceSlug, LicenseSlug: r.LicenseSlug,
		NumericUsage: make([]ObservedMetric, 0, len(r.NumericUsage))}
	if status := r.SubscriptionStatus.value; status != nil {
		if *status == "" {
			return BillingSnapshot{}, false
		}
		out.SubscriptionStatus = *status
	}
	for _, row := range r.NumericUsage {
		if !row.Used.present {
			return BillingSnapshot{}, false
		}
		out.NumericUsage = append(out.NumericUsage, ObservedMetric{
			Slug: row.Slug, Limit: kbkQuantityPtr(row.Limit), Used: kbkQuantityPtr(row.Used.value),
		})
	}
	// Reuse the existing display validation; no rights or payment capability
	// can be derived from passing these checks.
	if _, ok := project(binding.TenantID, BoundPlanUsage{
		TenantID: binding.TenantID, InstanceID: binding.InstanceID, CustomerID: binding.CustomerID,
		InstanceSlug: out.InstanceSlug, LicenseSlug: out.LicenseSlug,
		SubscriptionStatus: out.SubscriptionStatus, NumericUsage: out.NumericUsage,
	}); !ok {
		return BillingSnapshot{}, false
	}
	return out, true
}
