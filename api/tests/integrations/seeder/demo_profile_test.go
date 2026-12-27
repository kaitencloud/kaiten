package seeder_test

import (
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	outboxdb "github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox/db"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/modules/audittrail/subscriber"
	customertargetingfacts "github.com/kaitencloud/kaiten/api/internal/modules/customers/targetingfacts"
	"github.com/kaitencloud/kaiten/api/internal/modules/dashboard/getsummary"
	deploymentzoneevents "github.com/kaitencloud/kaiten/api/internal/modules/deploymentzones/events"
	instanceevents "github.com/kaitencloud/kaiten/api/internal/modules/instances/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/entitlementnotes"
	licenseevents "github.com/kaitencloud/kaiten/api/internal/modules/licenses/events"
	licensesdb "github.com/kaitencloud/kaiten/api/internal/modules/licenses/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/prices"
	"github.com/kaitencloud/kaiten/api/internal/modules/notifications/feed"
	notificationsdb "github.com/kaitencloud/kaiten/api/internal/modules/notifications/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	"github.com/kaitencloud/kaiten/api/internal/platform/platformidentity"
	"github.com/kaitencloud/kaiten/api/internal/seeder"
	demoprofile "github.com/kaitencloud/kaiten/api/internal/seeder/profiles/demo"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/debezium"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
	"github.com/kaitencloud/kaiten/api/tests"
)

// TestDemoProfileSeedsTheSushiShopBaseline runs the real `demo` profile
// against a real Postgres and checks the invariants the source dataset
// (kaiten-sushi-shop.seed.json) exists to guarantee: the full entity count,
// the "license attaches to the instance, not the customer" story, the
// periodic usage window, and the events the audit trail is recorded from.
func TestDemoProfileSeedsTheSushiShopBaseline(t *testing.T) {
	ctx := context.Background()
	testDB, err := tests.NewTestDatabase()
	require.NoError(t, err)
	t.Cleanup(testDB.TearDown)

	sc := seeder.NewSeederContext(testDB.DbPool, nil)
	sc.PlatformFlags = enabledSeedPlatformFlags{}
	require.NoError(t, demoprofile.NewProfile().Seed(ctx, sc))

	var orgID string
	require.NoError(t, testDB.DbPool.QueryRow(ctx, `
		SELECT id FROM organization WHERE external_id = 'seed-kaiten-sushi-shop'
	`).Scan(&orgID))

	// Nine catalogue entitlements and the AI credit pool.
	require.Equal(t, 10, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM entitlement WHERE organization_id = $1`, orgID))
	require.Equal(t, 1, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM model WHERE organization_id = $1`, orgID))
	require.Equal(t, 18, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM ai_inference WHERE organization_id = $1 AND status='COMMITTED'`, orgID))
	var invalidCharges int
	require.NoError(t, testDB.DbPool.QueryRow(ctx, `SELECT count(*) FROM ai_inference WHERE organization_id=$1 AND abs((value_after-value_before)-credits_charged::float8)>0.0000005`, orgID).Scan(&invalidCharges))
	require.Zero(t, invalidCharges)
	require.Equal(t, 2, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM entitlement_group WHERE organization_id = $1`, orgID))
	// Six license rows across three families: one product with a single
	// version, one revised once, one with a full history. The families are what
	// the catalogue addresses; the rows are their versions.
	require.Equal(t, 6, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM "license" WHERE organization_id = $1`, orgID))
	require.Equal(t, 3, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM "license_family" WHERE organization_id = $1`, orgID))
	require.Equal(t, 4, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM customer WHERE organization_id = $1`, orgID))
	require.Equal(t, 6, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM instance WHERE organization_id = $1`, orgID))
	require.Equal(t, 3, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM deployment_zone WHERE organization_id = $1`, orgID))
	require.Equal(t, 2, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM release WHERE organization_id = $1`, orgID))
	require.Equal(t, 7, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM component WHERE organization_id = $1`, orgID))
	require.Equal(t, 14, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM feature_flags WHERE organization_id = $1`, orgID))
	require.Equal(t, 5, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM deployment d JOIN deployment_zone z ON z.id = d.deployment_zone_id WHERE z.organization_id = $1`, orgID))
	// The seed writes no audit entries of its own: the trail is what the use
	// cases publish, recorded by the event pipeline, which this test does not
	// run. A hundred and eighty-seven events is the trail a running stack ends
	// up with: a hundred and eighteen for the catalogue, fleet and flags (nine
	// entitlements, and the two new grantable ones assigned to the six
	// versions; fourteen flags), thirty-six for the billing catalogue (twelve
	// license prices; two add-ons with four prices, two grants, three
	// compatibilities and one listing; six vouchers, each created and
	// published), three for what an instance holds on top of its License (an
	// add-on, a redemption, an exception), and thirty for the AI
	// model/pool/grants/rules and eighteen reports. The License matrix's notes
	// add none: a note publishes no event, and neither does a usage snapshot,
	// per resource or not.
	require.Zero(t, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM audit_trail WHERE organization_id = $1`, orgID))
	require.Equal(t, 187, countRows(t, ctx, testDB, `SELECT COUNT(*) FROM outbox_events WHERE organization_id = $1`, orgID))

	// The billing catalogue the documentation's captures show: how each version is
	// sold and its number of prices, every family listed with Standard and
	// Premium falling back to Starter, the two add-ons, and the vouchers,
	// published.
	require.Equal(t, []string{
		"premium CUSTOM 2", "premium-v2 CUSTOM 3", "premium-v3 CUSTOM 0",
		"standard PAID 3", "standard-v2 PAID 3", "starter FREE 1",
	}, stringColumn(t, ctx, testDB, `
		SELECT l.slug || ' ' || l.pricing_type::text || ' ' || (SELECT COUNT(*) FROM license_price p WHERE p.license_id = l.id)
		FROM "license" l
		WHERE l.organization_id = $1
		ORDER BY l.slug
	`, orgID))
	require.Equal(t, []string{"premium public starter", "standard public starter", "starter public -"}, stringColumn(t, ctx, testDB, `
		SELECT f.slug || CASE WHEN f.is_public THEN ' public ' ELSE ' private ' END || COALESCE(fallback.slug, '-')
		FROM license_family f
		       LEFT JOIN license_family fallback ON fallback.id = f.fallback_license_family_id
		WHERE f.organization_id = $1
		ORDER BY f.slug
	`, orgID))
	// Monthly orders are sold per order, so each overage price bills per order,
	// read back the way the price endpoints answer it.
	for _, slug := range []string{"premium", "premium-v2", "standard", "standard-v2"} {
		var licenseID uuid.UUID
		require.NoError(t, testDB.DbPool.QueryRow(ctx, `
			SELECT id FROM "license" WHERE organization_id = $1 AND slug = $2
		`, orgID, slug).Scan(&licenseID))
		overage, err := prices.List(ctx, licensesdb.New(testDB.DbPool), uuid.MustParse(orgID), licenseID, "", prices.ModelOverage)
		require.NoError(t, err)
		require.Len(t, overage, 1, slug)
		require.Equal(t, &prices.PriceMeter{
			EntitlementSlug: "monthly-orders", SaleUnitFactor: "1", SaleUnitSingular: ptr.To("order"), SaleUnitPlural: ptr.To("orders"),
			UserFacing: true,
		}, overage[0].Metered, slug)
	}
	require.Equal(t, []string{"extra-delivery-drivers public", "priority-support private"}, stringColumn(t, ctx, testDB, `
		SELECT a.slug || CASE WHEN f.is_public THEN ' public' ELSE ' private' END
		FROM addon a
		       JOIN addon_family f ON f.id = a.family_id
		WHERE a.organization_id = $1
		ORDER BY a.slug
	`, orgID))
	require.Equal(t, []string{
		"COURIER-PILOT ENTITLEMENT_BOOST 10 ACTIVE", "NEW-LOCATION COMPOSITE 100 ACTIVE", "PEAK-SEASON ENTITLEMENT_BOOST 25 ACTIVE", "SUMMER-FESTIVAL PRICE - ACTIVE",
		"TRACKING-PILOT FLAG_GRANT - ACTIVE", "WELCOME20 PRICE 200 ACTIVE",
	}, stringColumn(t, ctx, testDB, `
		SELECT code || ' ' || voucher_type::text || ' ' || COALESCE(max_redemptions::text, '-') || ' ' || status::text
		FROM voucher
		WHERE organization_id = $1
		ORDER BY code
	`, orgID))

	// Members are the shared TMNT identities, not a bespoke set -- this is
	// what makes the org reachable through the local dev token switcher.
	for _, externalID := range []string{"user_splinter", "user_leo", "user_donnie", "user_raph", "user_april"} {
		require.Equal(t, 1, countRows(t, ctx, testDB, `
			SELECT COUNT(*)
			FROM "user" u
			JOIN user_on_organization uoo ON uoo.user_id = u.id
			WHERE uoo.organization_id = $1 AND u.external_id = $2
		`, orgID, externalID), externalID)
	}

	// The dataset's central point: license attaches to the instance, not
	// the customer. Sakura Tokyo's two instances must resolve two
	// different licenses.
	require.Equal(t, 2, countRows(t, ctx, testDB, `
		SELECT COUNT(DISTINCT i.license_id)
		FROM instance i
		JOIN customer c ON c.id = i.customer_id
		WHERE c.organization_id = $1 AND c.slug = 'sakura-tokyo'
	`, orgID))

	// monthly-orders and monthly-reservations reset MONTH/CALENDAR, so their
	// usage rows need a non-null period_start; the other (lifetime)
	// entitlements need a null one.
	for _, slug := range []string{"monthly-orders", "monthly-reservations"} {
		require.Equal(t, 6, countRows(t, ctx, testDB, `
			SELECT COUNT(*)
			FROM entitlement_usage eu
			JOIN entitlement e ON e.id = eu.entitlement_id
			WHERE eu.organization_id = $1 AND e.slug = $2 AND eu.period_start IS NOT NULL
		`, orgID, slug), slug)
	}
	require.Zero(t, countRows(t, ctx, testDB, `
		SELECT COUNT(*)
		FROM entitlement_usage eu
		JOIN entitlement e ON e.id = eu.entitlement_id
		WHERE eu.organization_id = $1 AND e.slug NOT IN ('monthly-orders','monthly-reservations','ai-credits') AND eu.period_start IS NOT NULL
	`, orgID))
	// The entitlement says so too. Its rows were once dated to the month while
	// the entitlement itself was created without a reset period, which made
	// "monthly" orders a lifetime counter: a row is dated to a window exactly
	// when its entitlement has one.
	require.Equal(t, []string{
		"ai-credits MONTH CALENDAR", "monthly-activity MONTH CALENDAR", "monthly-orders MONTH CALENDAR", "monthly-reservations MONTH CALENDAR",
	}, stringColumn(t, ctx, testDB, `
		SELECT slug || ' ' || reset_period::text || ' ' || reset_anchor::text
		FROM entitlement
		WHERE organization_id = $1 AND reset_period IS NOT NULL
		ORDER BY slug
	`, orgID))
	require.Zero(t, countRows(t, ctx, testDB, `
		SELECT COUNT(*)
		FROM entitlement_usage eu
		JOIN entitlement e ON e.id = eu.entitlement_id
		WHERE eu.organization_id = $1 AND (eu.period_start IS NULL) <> (e.reset_period IS NULL)
	`, orgID))

	// Every entitlement is presented to customers: user-facing, in its own
	// display order, with an icon, and the NUMBER ones with their unit labels.
	require.Equal(t, []string{
		"1 menu-items lucide:utensils menu item/menu items",
		"2 monthly-orders lucide:shopping-cart order/orders",
		"3 delivery-drivers lucide:bike driver/drivers",
		"4 locations lucide:map-pin location/locations",
		"5 delivery-tracking lucide:navigation -",
		"6 support-tier lucide:life-buoy -",
		"7 monthly-reservations lucide:calendar-check reservation/reservations",
		"8 monthly-activity lucide:activity order/orders",
		"9 tables-per-location lucide:armchair table/tables",
	}, stringColumn(t, ctx, testDB, `
		SELECT display_order || ' ' || slug || ' ' || icon || ' ' || COALESCE(unit_singular || '/' || unit_plural, '-')
		FROM entitlement
		WHERE organization_id = $1 AND user_facing
		ORDER BY display_order
	`, orgID))

	// The releases carry fixed slugs rather than the version plus six random
	// characters a slugless create gets.
	require.Equal(t, []string{"2026.7.0 r-2026-7-0 noted", "2026.8.0 r-2026-8-0"}, stringColumn(t, ctx, testDB, `
		SELECT version || ' ' || slug || CASE WHEN COALESCE(release_note, '') <> '' THEN ' noted' ELSE '' END
		FROM release WHERE organization_id = $1 ORDER BY version
	`, orgID))

	// 2026.8.0 upgrades three of July's four components and keeps Kitchen
	// Display. It once shipped both versions of each component it upgraded;
	// it ships four, one version of each, every new version the successor of
	// the one it replaces.
	require.Equal(t, 4, countRows(t, ctx, testDB, `
		SELECT COUNT(*)
		FROM component_release cr
		       JOIN release r ON r.id = cr.release_id
		WHERE r.organization_id = $1 AND r.version = '2026.8.0'
	`, orgID))
	require.Zero(t, countRows(t, ctx, testDB, `
		SELECT COUNT(*)
		FROM (SELECT 1
		      FROM component_release cr
		             JOIN component c ON c.id = cr.component_id
		      WHERE cr.organization_id = $1
		      GROUP BY cr.release_id, c.name
		      HAVING COUNT(*) > 1) AS shipped_twice
	`, orgID), "no release ships two versions of one component")
	require.Equal(t, []string{
		"api-2026-8-0 follows api-2026-7-0",
		"delivery-service-1-0-0 follows delivery-service-0-9-0",
		"web-app-2026-8-0 follows web-app-2026-7-0",
	}, stringColumn(t, ctx, testDB, `
		SELECT c.slug || ' follows ' || prev.slug
		FROM component c
		       JOIN component prev ON prev.id = c.previous_component_id
		WHERE c.organization_id = $1
		ORDER BY c.slug
	`, orgID))

	// Every seeded counter comes with the usage_ledger row that explains it:
	// snapshot counters have report_seq 1; AI counters have three real commits.
	// The final row is in the counter's own window and ends at its value.
	require.Zero(t, countRows(t, ctx, testDB, `
		SELECT COUNT(*)
		FROM entitlement_usage eu
		JOIN entitlement e ON e.id = eu.entitlement_id AND e.organization_id = eu.organization_id
		LEFT JOIN usage_ledger ul
		  ON ul.instance_id = eu.instance_id AND ul.entitlement_id = eu.entitlement_id
		 AND ul.report_seq = eu.report_seq
		 AND ul.window_start IS NOT DISTINCT FROM eu.period_start
		 AND ul.value_after = (eu.value->>'value')::numeric
		WHERE eu.organization_id = $1 AND e.limit_scope = 'INSTANCE'
		  AND (eu.report_seq <> CASE WHEN e.type = 'NUMBER_AI_CREDIT' THEN 3 ELSE 1 END OR ul.report_seq IS NULL)
	`, orgID), "a seeded counter has no matching journal row")

	// The combined entitlement and the per-resource one, as the API stores
	// them: Monthly Activity sums orders and half the reservations and has
	// no grant and no counter of its own, and Tables per Location counts per
	// resource and is no source.
	require.Equal(t, []string{"monthly-activity COMBINED_USAGE INSTANCE", "tables-per-location CALCULATED_USAGE RESOURCE"}, stringColumn(t, ctx, testDB, `
		SELECT slug || ' ' || usage_source::text || ' ' || limit_scope::text
		FROM entitlement
		WHERE organization_id = $1 AND (usage_source <> 'CALCULATED_USAGE' OR limit_scope <> 'INSTANCE')
		ORDER BY slug
	`, orgID))
	require.Equal(t, []string{"monthly-orders 1", "monthly-reservations 0.5"}, stringColumn(t, ctx, testDB, `
		SELECT s.slug || ' ' || trim_scale(es.weight)::text
		FROM entitlement_source es
		       JOIN entitlement c ON c.id = es.combined_entitlement_id
		       JOIN entitlement s ON s.id = es.source_entitlement_id
		WHERE es.organization_id = $1 AND c.slug = 'monthly-activity'
		ORDER BY s.slug
	`, orgID))
	require.Zero(t, countRows(t, ctx, testDB, `
		SELECT (SELECT COUNT(*) FROM license_entitlement le JOIN entitlement e ON e.id = le.entitlement_id
		        WHERE le.organization_id = $1 AND e.slug = 'monthly-activity')
		     + (SELECT COUNT(*) FROM entitlement_usage eu JOIN entitlement e ON e.id = eu.entitlement_id
		        WHERE eu.organization_id = $1 AND e.slug = 'monthly-activity')
	`, orgID), "a combined entitlement has no grant and no counter")
	// Every version grants the two new grantable ones.
	require.Equal(t, 6, countRows(t, ctx, testDB, `
		SELECT COUNT(*) FROM license_entitlement le JOIN entitlement e ON e.id = le.entitlement_id
		WHERE le.organization_id = $1 AND e.slug = 'monthly-reservations'
	`, orgID))
	require.Equal(t, 6, countRows(t, ctx, testDB, `
		SELECT COUNT(*) FROM license_entitlement le JOIN entitlement e ON e.id = le.entitlement_id
		WHERE le.organization_id = $1 AND e.slug = 'tables-per-location'
	`, orgID))

	// One table counter per location, each journalled under its key, and the
	// pair's row is the highest of them, at the count of reports it took:
	// what the entitlement's own usage reads. Sakura Tokyo's Shibuya flagship
	// sits at Premium's 120.
	require.Equal(t, []string{
		"demo-restaurant-prod downtown 38", "demo-restaurant-prod riverside 22",
		"kappa-kyoto-prod arashiyama 24", "kappa-kyoto-prod gion 56",
		"ninja-osaka-delivery umeda 18", "ninja-osaka-prod namba 14",
		"sakura-tokyo-demo shibuya 8",
		"sakura-tokyo-prod ginza 46", "sakura-tokyo-prod shibuya 120", "sakura-tokyo-prod shinjuku 32",
	}, stringColumn(t, ctx, testDB, `
		SELECT i.slug || ' ' || ru.resource_key || ' ' || (ru.value->>'value')
		FROM entitlement_resource_usage ru
		       JOIN instance i ON i.id = ru.instance_id
		       JOIN entitlement e ON e.id = ru.entitlement_id
		       JOIN usage_ledger ul
		         ON ul.instance_id = ru.instance_id AND ul.entitlement_id = ru.entitlement_id
		        AND ul.resource_key = ru.resource_key AND ul.value_after = (ru.value->>'value')::numeric
		WHERE ru.organization_id = $1 AND e.slug = 'tables-per-location'
		ORDER BY i.slug, ru.resource_key
	`, orgID))
	require.Equal(t, []string{
		"demo-restaurant-prod 38 2", "kappa-kyoto-prod 56 2", "ninja-osaka-delivery 18 1",
		"ninja-osaka-prod 14 1", "sakura-tokyo-demo 8 1", "sakura-tokyo-prod 120 3",
	}, stringColumn(t, ctx, testDB, `
		SELECT i.slug || ' ' || (eu.value->>'value') || ' ' || eu.report_seq
		FROM entitlement_usage eu
		       JOIN instance i ON i.id = eu.instance_id
		       JOIN entitlement e ON e.id = eu.entitlement_id
		WHERE eu.organization_id = $1 AND e.slug = 'tables-per-location'
		ORDER BY i.slug
	`, orgID))
	// seedAI commits three synthetic calls for each of the six instances. Each
	// call goes through the shared writer, so all eighteen need journal entries.
	require.Equal(t, 18, countRows(t, ctx, testDB, `
		SELECT COUNT(*) FROM usage_ledger ul
		JOIN entitlement e ON e.id = ul.entitlement_id AND e.organization_id = ul.organization_id
		WHERE ul.organization_id = $1 AND e.type = 'NUMBER_AI_CREDIT'
	`, orgID))

	// Sakura Dedicated stays on the July release -- the "pending upgrade"
	// zone the deployment journal exists to show.
	require.Equal(t, 1, countRows(t, ctx, testDB, `
		SELECT COUNT(*)
		FROM deployment d
		JOIN deployment_zone z ON z.id = d.deployment_zone_id
		WHERE z.organization_id = $1 AND z.slug = 'sakura-dedicated'
	`, orgID))

	// Premium is the family the resolution rule exists for: v1 withdrawn, v2 on
	// sale and the family's default, v3 being prepared. A console opening this
	// organization sees all three states without anyone having to stage them.
	require.Equal(t, 1, countRows(t, ctx, testDB, `
		SELECT COUNT(*) FROM "license"
		WHERE organization_id = $1 AND name = 'Premium' AND lifecycle_state = 'ARCHIVED'
	`, orgID))
	require.Equal(t, 1, countRows(t, ctx, testDB, `
		SELECT COUNT(*) FROM "license"
		WHERE organization_id = $1 AND name = 'Premium' AND lifecycle_state = 'DRAFT'
	`, orgID))

	// And the family resolves to v2 -- not v3, which is newer, and not v1.
	//
	// Asked through the query the API itself resolves with, rather than through a
	// copy of its ORDER BY. Spelling the rule out here again would make this test
	// pass on the strength of its own duplicate: change the real ordering and
	// this would go on asserting the old behaviour, green, while every caller got
	// something else.
	orgUUID, err := uuid.Parse(orgID)
	require.NoError(t, err)

	premium := resolveFamily(t, ctx, testDB, orgUUID, "premium")
	require.Equal(t, int32(2), premium.Version)
	require.True(t, premium.IsDefault, "v2 is the version the vendor put forward; v3 is a draft, which nothing serves")

	// Standard is the family where the default decides: v2 is published and
	// newer, and the family still resolves to v1, its default. Its one instance
	// is pinned there accordingly.
	standard := resolveFamily(t, ctx, testDB, orgUUID, "standard")
	require.Equal(t, int32(1), standard.Version)
	require.True(t, standard.IsDefault)
	require.Equal(t, 1, countRows(t, ctx, testDB, `
		SELECT COUNT(*) FROM "license"
		WHERE organization_id = $1 AND slug = 'standard-v2' AND lifecycle_state = 'PUBLISHED' AND NOT is_default
	`, orgID), "v2 is on sale, so only the default keeps v1 served")
	require.Equal(t, 1, countRows(t, ctx, testDB, `
		SELECT COUNT(*)
		FROM instance i
		       JOIN "license" l ON l.id = i.license_id
		WHERE i.organization_id = $1 AND i.slug = 'demo-restaurant-prod' AND l.slug = 'standard'
	`, orgID))

	// The catalogue's addresses are the same on every seed: each family under
	// its own slug, which its first version shares, and later versions under
	// {slug}-v{n}.
	require.Equal(t, []string{"premium", "standard", "starter"}, stringColumn(t, ctx, testDB, `
		SELECT slug FROM license_family WHERE organization_id = $1 ORDER BY slug
	`, orgID))
	require.Equal(t, []string{"premium", "premium-v2", "premium-v3", "standard", "standard-v2", "starter"}, stringColumn(t, ctx, testDB, `
		SELECT slug FROM "license" WHERE organization_id = $1 ORDER BY slug
	`, orgID))

	// A revision changes what the product grants, not only its description.
	require.Equal(t, "false", grantedValue(t, ctx, testDB, orgID, "standard", "delivery-tracking"))
	require.Equal(t, "true", grantedValue(t, ctx, testDB, orgID, "standard-v2", "delivery-tracking"))
	require.Equal(t, "5", grantedValue(t, ctx, testDB, orgID, "premium", "delivery-drivers"))
	require.Equal(t, "10", grantedValue(t, ctx, testDB, orgID, "premium-v2", "delivery-drivers"))
	require.Equal(t, "50", grantedValue(t, ctx, testDB, orgID, "premium-v2", "menu-items"))
	require.Equal(t, "100", grantedValue(t, ctx, testDB, orgID, "premium-v3", "menu-items"))

	// The License matrix's notes: four texts, three of them on published
	// versions, and one cell to decide on Premium's draft, beside no grant.
	// A version with a cell to decide cannot be published, and v3 ends the
	// seed a draft.
	require.Equal(t, []string{
		"premium-v2 delivery-drivers text",
		"premium-v3 delivery-drivers to decide",
		"premium-v3 menu-items text",
		"standard delivery-tracking text",
		"starter locations text",
	}, stringColumn(t, ctx, testDB, `
		SELECT l.slug || ' ' || e.slug || CASE WHEN n.to_decide THEN ' to decide' ELSE ' text' END
		FROM license_entitlement_note n
		       JOIN "license" l ON l.id = n.license_id
		       JOIN entitlement e ON e.id = n.entitlement_id
		WHERE n.organization_id = $1 AND n.note <> ''
		ORDER BY l.slug, e.slug
	`, orgID))
	require.Zero(t, countRows(t, ctx, testDB, `
		SELECT COUNT(*)
		FROM license_entitlement_note n
		       JOIN license_entitlement le ON le.license_id = n.license_id AND le.entitlement_id = n.entitlement_id
		WHERE n.organization_id = $1 AND n.to_decide
	`, orgID), "a cell to decide has no grant")
	require.Equal(t, "DRAFT", stringColumn(t, ctx, testDB, `
		SELECT lifecycle_state::text FROM "license" WHERE organization_id = $1 AND slug = 'premium-v3'
	`, orgID)[0])
	publication := entitlementnotes.RefuseCellsToDecide(ctx, licensesdb.New(testDB.DbPool), orgUUID, "premium-v3")
	require.Equal(t, entitlementnotes.CellsToDecideCode, apierrors.GetCode(publication), "premium-v3 cannot be published")

	// Instances sit where a catalogue with history puts them (S3). Two are not
	// on the version their family serves: Kappa Kyoto stayed on Premium v1,
	// withdrawn after it was bought -- an instance keeps an archived version, it
	// just cannot be given one (D1) -- and Ninja Osaka's pilot runs Standard v2
	// while Standard still puts v1 forward. Every other instance is on its
	// family's current version, and none is on a draft.
	require.Equal(t, map[string]string{
		"kappa-kyoto-prod":     "premium",
		"ninja-osaka-delivery": "standard-v2",
	}, instancesOffTheirFamilysVersion(t, ctx, testDB, orgUUID))
	require.Equal(t, []string{"kappa-kyoto-prod"}, stringColumn(t, ctx, testDB, `
		SELECT i.slug
		FROM instance i
		       JOIN "license" l ON l.id = i.license_id
		WHERE i.organization_id = $1 AND l.lifecycle_state <> 'PUBLISHED'
	`, orgID))
	require.Equal(t, "ARCHIVED", stringColumn(t, ctx, testDB, `
		SELECT lifecycle_state::text FROM "license" WHERE organization_id = $1 AND slug = 'premium'
	`, orgID)[0])

	// Both Premium customers are Premium to a flag rule, whichever version they
	// are on: the facts carry the family, and the demo's rules read it (F1).
	facts := customertargetingfacts.New(testDB.DbPool, aiusage.Policy{Flags: enabledSeedPlatformFlags{}})
	for customerSlug, versionSlug := range map[string]string{
		"sakura-tokyo": "premium-v2",
		"kappa-kyoto":  "premium",
	} {
		rows, err := facts.GetTargetingFactsByCustomerSlug(ctx, orgUUID, customerSlug)
		require.NoError(t, err)
		require.NotEmpty(t, rows, customerSlug)
		require.Equal(t, versionSlug, rows[0].LicenseSlug, customerSlug)
		require.Equal(t, "premium", rows[0].LicenseFamilySlug, customerSlug)
	}
	require.Equal(t, []string{"courier-tips"}, stringColumn(t, ctx, testDB, `
		SELECT slug FROM feature_flags
		WHERE organization_id = $1 AND targeting_rules::text LIKE '%license.slug%'
	`, orgID), "the demo's rules target products, not versions, but for the one the console is to point out")

	// Premium v1 got to ARCHIVED the way a vendor's version does: created on
	// sale, then withdrawn through archive-license, which recorded it.
	// create-license refuses to create a version archived, so a seed that tried
	// would not have got this far -- but the event is what shows the transition
	// actually ran, rather than the state being written some other way.
	require.Equal(t, 1, countRows(t, ctx, testDB, `
		SELECT COUNT(*)
		FROM outbox_events
		WHERE organization_id = $1
		  AND event_name = 'LICENSE_ARCHIVED'
		  AND data->>'name' = 'Premium'
		  AND data->>'version' = '1'
	`, orgID))
	require.Zero(t, countRows(t, ctx, testDB, `
		SELECT COUNT(*)
		FROM outbox_events
		WHERE organization_id = $1
		  AND event_name = 'LICENSE_CREATED'
		  AND data->>'lifecycleState' = 'ARCHIVED'
	`, orgID), "no version is created archived")

	// A zone's type is its environment class, and all three are production
	// zones. Being dedicated to one customer is not an environment: it is the
	// `dedicated` metadata field, which every zone sets and Sakura's alone holds.
	require.Equal(t, []string{"production"}, stringColumn(t, ctx, testDB, `
		SELECT DISTINCT type FROM deployment_zone WHERE organization_id = $1
	`, orgID))
	require.Equal(t, 3, countRows(t, ctx, testDB, `
		SELECT COUNT(*) FROM deployment_zone
		WHERE organization_id = $1 AND jsonb_typeof(metadata->'dedicated') = 'boolean'
	`, orgID))
	require.Equal(t, []string{"sakura-dedicated"}, stringColumn(t, ctx, testDB, `
		SELECT slug FROM deployment_zone
		WHERE organization_id = $1 AND (metadata->>'dedicated')::boolean
	`, orgID))

	// The beta run on order-forecast: three instance metadata fields, and
	// the three instances enrolled in it, each in its own state. No other
	// instance carries a beta list.
	require.Equal(t, []string{"betaAccess", "betaOptIn", "betaOptOut"}, stringColumn(t, ctx, testDB, `
		SELECT key FROM metadata_field
		WHERE organization_id = $1 AND resource_type = 'INSTANCE' AND key LIKE 'beta%'
		ORDER BY key
	`, orgID))
	require.Equal(t, []string{
		`demo-restaurant-prod {"betaAccess": ["order-forecast"], "betaOptOut": ["order-forecast"]}`,
		`ninja-osaka-prod {"betaOptIn": ["order-forecast"]}`,
		`sakura-tokyo-prod {"betaAccess": ["order-forecast"]}`,
	}, stringColumn(t, ctx, testDB, `
		SELECT slug || ' ' || (metadata - 'environment')::text FROM instance
		WHERE organization_id = $1 AND metadata - 'environment' <> '{}'::jsonb
		ORDER BY slug
	`, orgID))

	// What the console's pages read beside the catalogue: where each instance
	// stands in its License term, in days, and commercially, as the seed left
	// it. The expired term did not stop the instance being created or its usage
	// written, and the console looks no further ahead than 180 days.
	require.Equal(t, []string{
		"demo-restaurant-prod HEALTHY Onboarding later",
		"kappa-kyoto-prod HEALTHY AT_RISK -5",
		"ninja-osaka-delivery DEGRADED TRIAL 120",
		"ninja-osaka-prod HEALTHY ACTIVE later",
		"sakura-tokyo-demo MAINTENANCE - 30",
		"sakura-tokyo-prod HEALTHY ACTIVE later",
	}, stringColumn(t, ctx, testDB, `
		SELECT slug || ' ' || status::text || ' ' || COALESCE(lifecycle_stage, '-') || ' ' ||
		       CASE WHEN end_license_date > (now() AT TIME ZONE 'UTC') + interval '180 days' THEN 'later'
		            ELSE round(extract(epoch FROM end_license_date - (now() AT TIME ZONE 'UTC')) / 86400)::text END
		FROM instance WHERE organization_id = $1 ORDER BY slug
	`, orgID))
	require.Equal(t, []string{
		"demo-restaurant.example billing@demo-restaurant.example", "kappa-kyoto.example accounts@kappa-kyoto.example",
		"ninja-osaka.example admin@ninja-osaka.example", "sakura-tokyo.example finance@sakura-tokyo.example",
	}, stringColumn(t, ctx, testDB, `
		SELECT domain || ' ' || billing_email FROM customer WHERE organization_id = $1 ORDER BY slug
	`, orgID))

	// What instances hold on top of their License, and what it makes of their
	// limits: Ninja Osaka's pilot has Standard's five drivers, a pack of five
	// and the voucher's two, and five dishes more than Standard's ten. Every
	// other instance is entitled to what its License grants, which the
	// documentation's examples count on.
	require.Equal(t, []string{"extra-delivery-drivers ninja-osaka-delivery 1"}, stringColumn(t, ctx, testDB, `
		SELECT a.slug || ' ' || i.slug || ' ' || ia.quantity
		FROM instance_addon ia JOIN addon a ON a.id = ia.addon_id JOIN instance i ON i.id = ia.instance_id
		WHERE ia.organization_id = $1 AND ia.removed_at IS NULL
	`, orgID))
	require.Equal(t, []string{"COURIER-PILOT ninja-osaka-delivery ACTIVE"}, stringColumn(t, ctx, testDB, `
		SELECT v.code || ' ' || i.slug || ' ' || iv.status::text
		FROM instance_voucher iv JOIN voucher v ON v.id = iv.voucher_id JOIN instance i ON i.id = iv.instance_id
		WHERE iv.organization_id = $1 ORDER BY v.code
	`, orgID))
	require.Equal(t, []string{
		"ninja-osaka-delivery delivery-drivers 12", "ninja-osaka-delivery menu-items 15",
	}, stringColumn(t, ctx, testDB, `
		SELECT i.slug || ' ' || iee.entitlement_slug || ' ' || (iee.value->>'value')
		FROM instance_effective_entitlement iee JOIN instance i ON i.id = iee.instance_id
		WHERE iee.organization_id = $1 AND iee.entitlement_type = 'NUMBER'
		  AND iee.value->>'value' <> iee.license_value->>'value'
		ORDER BY i.slug, iee.entitlement_slug
	`, orgID))

	// The monthly counters the examples quote are the dataset's figures whatever
	// the day of the month. The one that follows the day is short of its limit.
	require.Equal(t, []string{
		"demo-restaurant-prod monthly-orders 41", "demo-restaurant-prod monthly-reservations 96",
		"kappa-kyoto-prod monthly-orders 412", "kappa-kyoto-prod monthly-reservations 654",
		"ninja-osaka-delivery monthly-orders 26", "ninja-osaka-delivery monthly-reservations under 300",
		"ninja-osaka-prod monthly-orders 18", "ninja-osaka-prod monthly-reservations 46",
		"sakura-tokyo-demo monthly-orders 7", "sakura-tokyo-demo monthly-reservations 12",
		"sakura-tokyo-prod monthly-orders 730", "sakura-tokyo-prod monthly-reservations 1180",
	}, stringColumn(t, ctx, testDB, `
		SELECT i.slug || ' ' || e.slug || ' ' ||
		       CASE WHEN i.slug = 'ninja-osaka-delivery' AND e.slug = 'monthly-reservations' AND (eu.value->>'value')::numeric BETWEEN 1 AND 299
		            THEN 'under 300' ELSE eu.value->>'value' END
		FROM entitlement_usage eu
		       JOIN instance i ON i.id = eu.instance_id
		       JOIN entitlement e ON e.id = eu.entitlement_id
		WHERE eu.organization_id = $1 AND e.slug IN ('monthly-orders', 'monthly-reservations')
		ORDER BY i.slug, e.slug
	`, orgID))

	// The dashboard's own reading of all of it.
	summary := dashboardSummary(t, ctx, testDB, orgUUID)
	standings := map[string]string{}
	for _, instance := range summary.UsageReports.ByInstance {
		standings[instance.InstanceSlug] = instance.Standing
	}
	require.Equal(t, map[string]string{
		"sakura-tokyo-prod": "watch", "sakura-tokyo-demo": "atLimit", "ninja-osaka-prod": "atLimit",
		"ninja-osaka-delivery": "healthy", "demo-restaurant-prod": "healthy", "kappa-kyoto-prod": "watch",
	}, standings)

	// Four administrators and a Viewer.
	require.Equal(t, []string{
		"user_april viewer", "user_donnie administrator", "user_leo administrator", "user_raph administrator", "user_splinter administrator",
	}, stringColumn(t, ctx, testDB, `
		SELECT u.external_id || ' ' || array_to_string(a.roles, ',')
		FROM user_organization_authorization a JOIN "user" u ON u.id = a.user_id
		WHERE a.organization_id = $1 ORDER BY u.external_id
	`, orgID))

	// Locally the owner the seed resolves is Splinter, the dataset's primary
	// user: Splinter creates Ops Team, and Ops Team everything else.
	var splinterID uuid.UUID
	require.NoError(t, testDB.DbPool.QueryRow(ctx, `
		SELECT id FROM "user" WHERE external_id = 'user_splinter'
	`).Scan(&splinterID))
	requireSeededByOpsTeam(t, ctx, testDB, orgUUID, splinterID)
}

// TestDemoProfileReseedsAnOrganizationAsOpsTeam reseeds an existing
// organization the way `seeder --organization-ids` does, twice. Its one person
// is a member the seed must not write as: the owner it resolves is the Kaiten
// platform identity, a member of every organization, which creates Ops Team,
// and Ops Team creates the rest. The second run shows the cleanup removes the
// two service accounts together, one having created the other.
func TestDemoProfileReseedsAnOrganizationAsOpsTeam(t *testing.T) {
	ctx := context.Background()
	testDB, err := tests.NewTestDatabase()
	require.NoError(t, err)
	t.Cleanup(testDB.TearDown)

	orgID := uuid.New()
	createOrganizationWithMembership(t, ctx, testDB, orgID, "Existing Restaurant Group", testDB.DefaultData.UserID)

	for range 2 {
		require.NoError(t, seeder.Run(ctx, testDB.DbPool, []seeder.Profile{demoprofile.NewProfile()}, seeder.RunOptions{
			OrganizationIDs: []uuid.UUID{orgID},
		}))
	}

	var platformID uuid.UUID
	require.NoError(t, testDB.DbPool.QueryRow(ctx, `
		SELECT id FROM "user" WHERE external_id = $1
	`, platformidentity.ExternalID).Scan(&platformID))
	requireSeededByOpsTeam(t, ctx, testDB, orgID, platformID)
	require.Equal(t, []string{"ops-team", "sdk"}, stringColumn(t, ctx, testDB, `
		SELECT slug FROM "user" WHERE organization_id = $1 AND type = 'machine' ORDER BY slug
	`, orgID))
}

// requireSeededByOpsTeam checks that the demo seed ran as its Ops Team service
// account in orgID: ownerID created Ops Team and its token, holding the
// console's control-plane preset plus entitlements, feature flags, metadata
// fields, add-ons and vouchers, and Ops Team authored every other row.
//
// The author columns are discovered rather than listed, so a table that starts
// recording an author is covered without editing this. "user" and "token" are
// checked apart, being where ownerID's two rows live.
func requireSeededByOpsTeam(t *testing.T, ctx context.Context, testDB *tests.TestDatabase, orgID, ownerID uuid.UUID) {
	t.Helper()

	var opsTeamID, opsTeamCreatedBy uuid.UUID
	require.NoError(t, testDB.DbPool.QueryRow(ctx, `
		SELECT id, created_by_id FROM "user"
		WHERE organization_id = $1 AND type = 'machine' AND slug = 'ops-team' AND name = 'Ops Team'
	`, orgID).Scan(&opsTeamID, &opsTeamCreatedBy))
	require.Equal(t, ownerID, opsTeamCreatedBy, "the owner creates Ops Team")

	require.ElementsMatch(t, []string{
		"write:addons",
		"write:components",
		"write:customers",
		"write:deployment_zones",
		"write:entitlements",
		"write:feature_flags",
		"write:instances",
		"write:licenses",
		"write:metadata_fields",
		"write:organizations",
		"write:releases",
		"write:tokens",
		"write:vouchers",
	}, stringColumn(t, ctx, testDB, `
		SELECT unnest(scopes) FROM token WHERE service_account_id = $1 AND created_by = $2
	`, opsTeamID, ownerID))

	require.Zero(t, countRows(t, ctx, testDB, `
		SELECT COUNT(*) FROM "user"
		WHERE organization_id = $1 AND type = 'machine' AND id <> $2 AND created_by_id IS DISTINCT FROM $2
	`, orgID, opsTeamID), "every other service account is by Ops Team")
	require.Zero(t, countRows(t, ctx, testDB, `
		SELECT COUNT(*) FROM token
		WHERE organization_id = $1 AND service_account_id <> $2 AND created_by <> $2
	`, orgID, opsTeamID), "every other token is by Ops Team")

	authorColumns := stringColumn(t, ctx, testDB, `
		SELECT c.table_name || '.' || c.column_name
		FROM information_schema.columns c
		       JOIN information_schema.columns o
		         ON o.table_schema = c.table_schema AND o.table_name = c.table_name AND o.column_name = 'organization_id'
		WHERE c.table_schema = 'public'
		  AND c.column_name IN ('created_by_id', 'updated_by_id', 'created_by')
		  AND c.table_name NOT IN ('user', 'token')
		ORDER BY 1
	`)
	require.Contains(t, authorColumns, "deployment_zone.created_by_id")
	for _, authorColumn := range authorColumns {
		table, column, _ := strings.Cut(authorColumn, ".")
		require.Zero(t, countRows(t, ctx, testDB, `
			SELECT COUNT(*) FROM "`+table+`" WHERE organization_id = $1 AND "`+column+`" <> $2
		`, orgID, opsTeamID), "%s is by Ops Team", authorColumn)
	}
}

// TestDemoNotificationsOpenWhatTheyAreAbout reads the seeded audit trail through
// the notification feed, the way the bell does. The trail is what the seed's use
// cases published, recorded by the audit trail's own CDC consumer, so each
// notifiable event reads as a sentence and opens the object it is about -- the
// regression being demo rows that read "An instance was created" and opened a
// list.
func TestDemoNotificationsOpenWhatTheyAreAbout(t *testing.T) {
	ctx := context.Background()
	testDB, err := tests.NewTestDatabase()
	require.NoError(t, err)
	t.Cleanup(testDB.TearDown)

	sc := seeder.NewSeederContext(testDB.DbPool, nil)
	// This notification fixture explicitly includes synthetic AI assignments.
	sc.PlatformFlags = enabledSeedPlatformFlags{}
	require.NoError(t, demoprofile.NewProfile().Seed(ctx, sc))

	var orgID, userID uuid.UUID
	require.NoError(t, testDB.DbPool.QueryRow(ctx, `
		SELECT o.id, u.id
		FROM organization o
		JOIN user_on_organization uoo ON uoo.organization_id = o.id
		JOIN "user" u ON u.id = uoo.user_id
		WHERE o.external_id = 'seed-kaiten-sushi-shop' AND u.external_id = 'user_splinter'
	`).Scan(&orgID, &userID))

	recordAuditTrail(t, ctx, testDB, orgID)

	query := feed.Query{
		UserID:         userID,
		OrganizationID: orgID,
		Subscription: feed.Subscription{
			instanceevents.InstanceCreated.Name,
			instanceevents.InstanceEntitlementUsageReached.Name,
			deploymentzoneevents.ReleaseDeployed.Name,
			licenseevents.LicenseEntitlementAssigned.Name,
		},
		UnreadOnly: false,
		Limit:      feed.DefaultLimit,
	}

	// The seed exceeds one page. Follow cursors like the bell instead of
	// dropping older assignments when new demo events are added.
	opens := map[string][]string{}
	seenNotifications := map[uuid.UUID]bool{}
	pages := 0
	for {
		list, err := feed.List(ctx, notificationsdb.New(testDB.DbPool), query)
		require.NoError(t, err)
		pages++
		for _, notification := range list.Data {
			require.NotNil(t, notification.ActionURL, "%q links nowhere", notification.Title)
			require.False(t, seenNotifications[notification.ID], "notification ID repeated across pages")
			seenNotifications[notification.ID] = true
			opens[notification.Title] = append(opens[notification.Title], *notification.ActionURL)
		}
		if list.NextCursor == nil {
			break
		}
		require.NotEmpty(t, *list.NextCursor)
		require.NotEqual(t, query.Cursor, *list.NextCursor, "pagination must advance")
		query.Cursor = *list.NextCursor
	}
	require.Greater(t, pages, 1, "the demo must exercise notification pagination")

	// Each assignment opens its exact license version. Legacy entitlements are
	// assigned to every version; AI credits are assigned only to versions used
	// by demo instances. Titles repeat within a family, but notification IDs
	// and version-specific links must remain distinct.
	expectedLinks := map[string]string{
		"AI credits was assigned to Starter":                "/catalog/licenses/starter",
		"Sakura Tokyo Production was created":               "/customers/instances/sakura-tokyo-prod",
		"Sakura Tokyo Demo was created":                     "/customers/instances/sakura-tokyo-demo",
		"Ninja Osaka Production was created":                "/customers/instances/ninja-osaka-prod",
		"Ninja Osaka Delivery Pilot was created":            "/customers/instances/ninja-osaka-delivery",
		"Kappa Kyoto Production was created":                "/customers/instances/kappa-kyoto-prod",
		"Demo Restaurant Production was created":            "/customers/instances/demo-restaurant-prod",
		"Release 2026.7.0 was deployed to Sakura Dedicated": "/releases/deployment-zones/sakura-dedicated",
		"Release 2026.7.0 was deployed to Shared APAC":      "/releases/deployment-zones/shared-apac",
		"Release 2026.7.0 was deployed to Shared EU":        "/releases/deployment-zones/shared-eu",
		"Release 2026.8.0 was deployed to Shared APAC":      "/releases/deployment-zones/shared-apac",
		"Release 2026.8.0 was deployed to Shared EU":        "/releases/deployment-zones/shared-eu",
		"Delivery Drivers was assigned to Starter":          "/catalog/licenses/starter",
		"Delivery Tracking was assigned to Starter":         "/catalog/licenses/starter",
		"Locations was assigned to Starter":                 "/catalog/licenses/starter",
		"Menu Items was assigned to Starter":                "/catalog/licenses/starter",
		"Monthly Orders was assigned to Starter":            "/catalog/licenses/starter",
		"Support Tier was assigned to Starter":              "/catalog/licenses/starter",
	}
	expected := make(map[string][]string, len(expectedLinks))
	for title, link := range expectedLinks {
		expected[title] = []string{link}
	}
	// A combined entitlement is assigned to no version: Monthly Activity has
	// no notification of its own.
	for _, entitlement := range []string{"Monthly Reservations", "Tables per Location"} {
		expected[entitlement+" was assigned to Starter"] = []string{"/catalog/licenses/starter"}
	}
	for _, entitlement := range []string{"Delivery Drivers", "Delivery Tracking", "Locations", "Menu Items", "Monthly Orders", "Support Tier", "Monthly Reservations", "Tables per Location"} {
		expected[entitlement+" was assigned to Premium"] = []string{"/catalog/licenses/premium", "/catalog/licenses/premium-v2", "/catalog/licenses/premium-v3"}
		expected[entitlement+" was assigned to Standard"] = []string{"/catalog/licenses/standard", "/catalog/licenses/standard-v2"}
	}
	// Premium v3's drivers are its cell to decide, so v3 grants none.
	expected["Delivery Drivers was assigned to Premium"] = []string{"/catalog/licenses/premium", "/catalog/licenses/premium-v2"}
	expected["AI credits was assigned to Premium"] = []string{"/catalog/licenses/premium", "/catalog/licenses/premium-v2"}
	expected["AI credits was assigned to Standard"] = []string{"/catalog/licenses/standard", "/catalog/licenses/standard-v2"}
	for _, links := range opens {
		slices.Sort(links)
	}
	assert.Equal(t, expected, opens)
}

// recordAuditTrail does what the event pipeline does on a running stack, which
// this test has no Debezium or sidecar to do: it hands every event the seed
// published for orgID to the audit trail's CDC consumer, in the order they were
// written. The rows are the consumer's own, not a copy of its logic.
func recordAuditTrail(t *testing.T, ctx context.Context, testDB *tests.TestDatabase, orgID uuid.UUID) {
	t.Helper()

	events, err := outboxdb.New(testDB.DbPool).ListOutboxEvents(ctx, orgID)
	require.NoError(t, err)
	require.NotEmpty(t, events, "the seed published nothing to record")

	consumer := subscriber.New(
		uow.NewUnitOfWork(testDB.DbPool),
		&currentuser.StaticUserProvider{OrganizationID: orgID},
		nil,
	)
	// ListOutboxEvents is newest first; the pipeline delivers oldest first.
	for _, event := range slices.Backward(events) {
		require.NoError(t, consumer.Consume(ctx, debezium.Event{
			ID:             event.ID.String(),
			OrganizationID: event.OrganizationID.String(),
			EventName:      event.EventName,
			EventType:      event.EventType,
			Data:           string(event.Data),
			Headers:        event.Headers,
			OccurredAt:     event.OccurredAt.Time,
		}), "recording %s", event.EventName)
	}
}

// dashboardSummary is what the console's home reads for orgID, over 30 days.
func dashboardSummary(t *testing.T, ctx context.Context, testDB *tests.TestDatabase, orgID uuid.UUID) *getsummary.DashboardSummary {
	t.Helper()

	app, err := kaiten.New(kaiten.Options{DB: testDB.DbPool, UserProvider: &currentuser.StaticUserProvider{OrganizationID: orgID}})
	require.NoError(t, err)
	summary, err := app.Dashboard().GetSummary(ctx, caller.Static(uuid.Nil, orgID, scope.AllScopes()), getsummary.Range30Days)
	require.NoError(t, err)
	return summary
}

// resolveFamily returns the version the family slugged familySlug resolves to,
// through the query the family endpoints use.
func resolveFamily(t *testing.T, ctx context.Context, testDB *tests.TestDatabase, orgID uuid.UUID, familySlug string) licensesdb.License {
	t.Helper()

	var familyID uuid.UUID
	require.NoError(t, testDB.DbPool.QueryRow(ctx, `
		SELECT id FROM license_family WHERE organization_id = $1 AND slug = $2
	`, orgID, familySlug).Scan(&familyID))

	resolved, err := licensesdb.New(testDB.DbPool).GetCurrentLicenseVersionsByFamilyIDs(
		ctx, licensesdb.GetCurrentLicenseVersionsByFamilyIDsParams{
			OrganizationID: orgID,
			FamilyIds:      []uuid.UUID{familyID},
		},
	)
	require.NoError(t, err)
	require.Lenf(t, resolved, 1, "family %q resolves to exactly one version", familySlug)
	return resolved[0]
}

// instancesOffTheirFamilysVersion maps every instance that is not on the
// version its family resolves to, to the slug of the version it is on. The
// resolution comes from the query the family endpoints use.
func instancesOffTheirFamilysVersion(t *testing.T, ctx context.Context, testDB *tests.TestDatabase, orgID uuid.UUID) map[string]string {
	t.Helper()

	type pin struct {
		instance  string
		license   string
		licenseID uuid.UUID
		familyID  uuid.UUID
	}
	rows, err := testDB.DbPool.Query(ctx, `
		SELECT i.slug, l.slug, l.id, l.family_id
		FROM instance i
		       JOIN "license" l ON l.id = i.license_id
		WHERE i.organization_id = $1
	`, orgID)
	require.NoError(t, err)
	pins, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (pin, error) {
		var p pin
		err := row.Scan(&p.instance, &p.license, &p.licenseID, &p.familyID)
		return p, err
	})
	require.NoError(t, err)

	familyIDs := make([]uuid.UUID, 0, len(pins))
	for _, p := range pins {
		familyIDs = append(familyIDs, p.familyID)
	}
	current, err := licensesdb.New(testDB.DbPool).GetCurrentLicenseVersionsByFamilyIDs(
		ctx, licensesdb.GetCurrentLicenseVersionsByFamilyIDsParams{
			OrganizationID: orgID,
			FamilyIds:      familyIDs,
		},
	)
	require.NoError(t, err)
	served := make(map[uuid.UUID]uuid.UUID, len(current))
	for _, version := range current {
		served[version.FamilyID] = version.ID
	}

	off := make(map[string]string)
	for _, p := range pins {
		if served[p.familyID] != p.licenseID {
			off[p.instance] = p.license
		}
	}
	return off
}

// grantedValue returns the value licenseSlug grants for entitlementSlug, as
// the text of its JSON value.
func grantedValue(t *testing.T, ctx context.Context, testDB *tests.TestDatabase, orgID, licenseSlug, entitlementSlug string) string {
	t.Helper()

	var value string
	require.NoError(t, testDB.DbPool.QueryRow(ctx, `
		SELECT le.value->>'value'
		FROM license_entitlement le
		       JOIN "license" l ON l.id = le.license_id
		       JOIN entitlement e ON e.id = le.entitlement_id
		WHERE l.organization_id = $1 AND l.slug = $2 AND e.slug = $3
	`, orgID, licenseSlug, entitlementSlug).Scan(&value), "%s grants %s", licenseSlug, entitlementSlug)
	return value
}

func stringColumn(t *testing.T, ctx context.Context, testDB *tests.TestDatabase, query string, args ...any) []string {
	t.Helper()

	rows, err := testDB.DbPool.Query(ctx, query, args...)
	require.NoError(t, err)
	values, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(t, err)
	return values
}

// Positive AI-inclusive fixtures opt in here, never through default seeding.
type enabledSeedPlatformFlags struct{}

func (enabledSeedPlatformFlags) BooleanValue(context.Context, uuid.UUID, string) (bool, error) {
	return true, nil
}
