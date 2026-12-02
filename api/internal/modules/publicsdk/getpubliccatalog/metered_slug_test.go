package getpubliccatalog

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/prices"
)

func TestMeteredSlug(t *testing.T) {
	require.Nil(t, meteredSlug("internal-quota", false), "an entitlement that is not user facing is not named")
	require.Equal(t, "tokens", *meteredSlug("tokens", true))
}

// A session shows a licence price through PriceFrom: it keeps the sale unit of
// a price on a hidden entitlement and drops its slug.
func TestPriceFromHidesAnInternalMeteredEntitlement(t *testing.T) {
	singular := "10k tokens"
	meter := func(userFacing bool) prices.Price {
		return prices.Price{Metered: &prices.PriceMeter{
			EntitlementSlug: "tokens", SaleUnitFactor: "10000", SaleUnitSingular: &singular, UserFacing: userFacing,
		}}
	}

	hidden := PriceFrom(meter(false)).Metered
	require.Nil(t, hidden.EntitlementSlug)
	require.Equal(t, "10000", hidden.SaleUnitFactor)
	require.Equal(t, &singular, hidden.SaleUnitSingular)

	visible := PriceFrom(meter(true)).Metered
	require.Equal(t, "tokens", *visible.EntitlementSlug)
}
