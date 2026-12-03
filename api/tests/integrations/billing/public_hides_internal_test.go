package billing_test

import (
	"encoding/json"
	"io"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/addons/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/getpubliccatalog"
	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/sessions"
	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/validatesessionvoucher"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// meteredBy finds the metered price of a list by its sale unit factor.
func meteredBy(t *testing.T, list []getpubliccatalog.PublicPrice, factor string) getpubliccatalog.PublicPrice {
	t.Helper()
	for _, price := range list {
		if price.Metered != nil && price.Metered.SaleUnitFactor == factor {
			return price
		}
	}
	require.FailNow(t, "no metered price", factor)
	return getpubliccatalog.PublicPrice{}
}

// An entitlement that is not user facing is not named to the end customer: a
// metered price on one has no slug, on the catalogue and in a session, but
// keeps the sale unit and the label that make it readable.
func TestPublicPricesDoNotNameAnInternalEntitlement(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	// The sale unit factor tells the two apart: 10000 is the visible one, 20000 the hidden one.
	newEntitlement(t, "tokens", 10000, userFacing)
	newEntitlement(t, "internal-tokens", 20000)
	newEntitlement(t, "pack-tokens", 10000, userFacing)
	newEntitlement(t, "pack-internal", 20000)
	pro := newDefaultVersion(t, "Pro", "PAID")
	makePublic(t, pro.FamilySlug)
	base := createPrice(t, pro.Slug, defaultFlatFee("2900", "MONTHLY"))
	grant(t, pro.Slug, "tokens", 100, 10)
	grant(t, pro.Slug, "internal-tokens", 100, 10)
	for _, slug := range []string{"tokens", "internal-tokens"} {
		price := metered("OVERAGE", slug, "0.5")
		price["displayLabel"] = "Overage of " + slug[:3]
		createPrice(t, pro.Slug, price)
	}

	pack := newAddon(t, map[string]any{"name": "Token pack", "slug": "token-pack", "isDefault": true})
	addonGrant(t, pack.Slug, "pack-tokens", 100, "ADD")
	addonGrant(t, pack.Slug, "pack-internal", 100, "ADD")
	fits(t, pack.Slug, pro.FamilySlug)
	addonPrice(t, pack.Slug, defaultFlatFee("900", "MONTHLY"))
	for _, slug := range []string{"pack-tokens", "pack-internal"} {
		addonPrice(t, pack.Slug, metered("USAGE_BASED", slug, "50"))
	}
	commonfixture.AssertJSONResponse[catalogue.AddonFamily](t,
		call(t, "PATCH", "/api/addon-families/token-pack", map[string]any{"isPublic": true}), fiber.StatusOK)

	customer := newCustomer(t, "acme")
	instance := newInstance(t, "Acme prod", customer.ID, pro.ID)
	subscribe(t, instance.Slug, map[string]any{"basePriceId": base.ID})
	key := newPublishableKey(t, storefront)

	// checkPrices holds for every list of prices a public answer carries.
	checkPrices := func(t *testing.T, list []getpubliccatalog.PublicPrice, visibleSlug string) {
		t.Helper()
		hidden := meteredBy(t, list, "20000")
		require.Nil(t, hidden.Metered.EntitlementSlug, "an internal entitlement is not named")
		require.NotNil(t, hidden.Metered.SaleUnitPlural, "the sale unit stays")
		visible := meteredBy(t, list, "10000")
		require.NotNil(t, visible.Metered.EntitlementSlug)
		require.Equal(t, visibleSlug, *visible.Metered.EntitlementSlug, "a user facing entitlement keeps its slug")
	}

	t.Run("the catalogue", func(t *testing.T) {
		resp := publicGet(t, testServer, "/api/public/catalog", key.Key, storefront)
		catalog := commonfixture.AssertJSONResponse[getpubliccatalog.PublicCatalog](t, resp, fiber.StatusOK)
		require.Len(t, catalog.Plans, 1)
		checkPrices(t, catalog.Plans[0].Prices, "tokens")
		hidden := meteredBy(t, catalog.Plans[0].Prices, "20000")
		require.Equal(t, "Overage of int", *hidden.DisplayLabel, "the label stays")
		require.Len(t, catalog.AddOns, 1)
		checkPrices(t, catalog.AddOns[0].Prices, "pack-tokens")

		raw, err := json.Marshal(catalog)
		require.NoError(t, err)
		require.NotContains(t, string(raw), "internal-tokens", "the slug is nowhere in the answer")
		require.NotContains(t, string(raw), "pack-internal")
	})

	t.Run("a session", func(t *testing.T) {
		bound := mintSession(t, testServer, customer.Slug, instance.Slug)
		resp := sessionCall(t, testServer, "PUT", "/api/public/session/addons/"+pack.Slug, bound.Token, storefront, map[string]any{"quantity": 1})
		raw, err := io.ReadAll(resp.Body)
		require.NoError(t, err)
		require.Equal(t, fiber.StatusOK, resp.StatusCode, string(raw))
		require.NotContains(t, string(raw), "pack-internal")
		var held sessions.SessionAddon
		require.NoError(t, json.Unmarshal(raw, &held))
		checkPrices(t, held.Prices, "pack-tokens")

		portal := portalOf(t, bound.Token)
		require.Len(t, portal.AddOns, 1)
		checkPrices(t, portal.AddOns[0].Prices, "pack-tokens")
	})
}

// A voucher boost on an entitlement that is not user facing is left out of what
// a session is told; the voucher still applies to it in full.
func TestSessionVoucherBoostsOmitAnInternalEntitlement(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newEntitlement(t, "seats", 0, userFacing)
	newEntitlement(t, "internal-quota", 0)
	s := newSold(t, flatFee("2900", "MONTHLY"))
	grant(t, s.version.Slug, "seats", 10, 0)
	grant(t, s.version.Slug, "internal-quota", 10, 0)
	newPublishableKey(t, storefront)
	bound := mintSession(t, testServer, s.instance.CustomerSlug, s.instance.Slug)

	boost := newVoucher(t, map[string]any{
		"name": "Boost", "voucherType": "ENTITLEMENT_BOOST", "duration": "FOREVER",
		"grants": []map[string]any{
			{"entitlementSlug": "internal-quota", "modifierType": "MULTIPLY", "modifierValue": "3"},
			{"entitlementSlug": "seats", "modifierType": "ADD", "modifierValue": "5"},
		},
	})
	publish(t, boost)

	resp := sessionCall(t, testServer, "POST", sessionValidatePath, bound.Token, storefront, map[string]any{"code": *boost.Code})
	raw, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	require.Equal(t, fiber.StatusOK, resp.StatusCode, string(raw))
	require.NotContains(t, string(raw), "internal-quota")
	var validity validatesessionvoucher.SessionVoucherValidity
	require.NoError(t, json.Unmarshal(raw, &validity))
	require.True(t, validity.Valid)
	five := "5"
	require.Equal(t, []validatesessionvoucher.SessionBoost{{EntitlementSlug: "seats", ModifierType: "ADD", ModifierValue: &five}}, validity.Voucher.Boosts)

	redeem(t, s.instance.Slug, *boost.Code)
	seats, _, _ := effective(t, s.instance.ID, "seats")
	require.EqualValues(t, 15, seats, "the visible boost applies")
	internal, _, _ := effective(t, s.instance.ID, "internal-quota")
	require.EqualValues(t, 30, internal, "the hidden boost applies in full")
}
