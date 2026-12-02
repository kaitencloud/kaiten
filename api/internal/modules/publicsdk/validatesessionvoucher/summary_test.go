package validatesessionvoucher

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/vouchers/catalogue"
)

// A boost on an entitlement that is not user facing is not told to the end
// customer; the visible ones are, in order.
func TestSummaryListsOnlyUserFacingBoosts(t *testing.T) {
	three := "3"
	voucher := catalogue.Voucher{Name: "Boost", VoucherType: "ENTITLEMENT_BOOST", Duration: "FOREVER", Grants: []catalogue.Grant{
		{EntitlementSlug: "internal-quota", EntitlementUserFacing: false, ModifierType: "MULTIPLY", ModifierValue: &three},
		{EntitlementSlug: "seats", EntitlementUserFacing: true, ModifierType: "ADD", ModifierValue: &three},
	}}

	out := summary(voucher)
	require.Len(t, out.Boosts, 1)
	require.Equal(t, "seats", out.Boosts[0].EntitlementSlug)

	voucher.Grants = voucher.Grants[:1]
	require.Empty(t, summary(voucher).Boosts, "a voucher with only hidden boosts lists none, and stays valid")
}
