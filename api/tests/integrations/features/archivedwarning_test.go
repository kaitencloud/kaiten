package features_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage/aitest"
	"github.com/kaitencloud/kaiten/api/tests"
)

// archive moves a Feature to ARCHIVED and returns the answer.
func archive(t *testing.T, slug string) schema.FeatureStageChangeResult {
	t.Helper()
	return moveTo(t, slug, schema.FeatureStageChange{Stage: schema.Archived})
}

// requireGrantedWarning requires the answer's one warning to be the second one,
// counting instances, and the Feature to be archived all the same.
func requireGrantedWarning(t *testing.T, result schema.FeatureStageChangeResult, instances int) {
	t.Helper()
	require.Equal(t, schema.Archived, result.Feature.Stage, "a warning never refuses the move")
	require.Len(t, result.Warnings, 1)
	warning := result.Warnings[0]
	require.Equal(t, schema.WarningArchivedWithGrantedInstances, warning.Code)
	require.NotNil(t, warning.InstanceCount)
	require.Equal(t, instances, *warning.InstanceCount)
	require.NotEmpty(t, warning.Message)
	require.Contains(t, warning.Message, "Instance")
	require.NotContains(t, warning.Message, "should", "it states the fact and gives no advice")
}

// requireNoWarning requires a move to ARCHIVED to have answered no warning.
func requireNoWarning(t *testing.T, result schema.FeatureStageChangeResult) {
	t.Helper()
	require.Equal(t, schema.Archived, result.Feature.Stage)
	require.NotNil(t, result.Warnings)
	require.Empty(t, result.Warnings)
}

// requireRecordedNowhere requires nothing a warning is made of to be stored
// or announced: not in the history, not in the Feature's event.
func requireRecordedNowhere(t *testing.T, slug string, mark outboxMark) {
	t.Helper()
	added := featureEventsSince(t, mark)
	require.NotEmpty(t, added)
	for _, event := range added {
		for _, word := range []string{schema.WarningArchivedWithGrantedInstances, schema.WarningArchivedWithCarryingZones, "instanceCount", "zoneCount", "warnings"} {
			require.NotContains(t, string(event.Data), word, "the event of %s", event.EventName)
		}
	}
	raw := string(answer(t, call(t, http.MethodGet, "/features/"+slug+"/history?limit=200", nil), http.StatusOK))
	for _, word := range []string{schema.WarningArchivedWithGrantedInstances, schema.WarningArchivedWithCarryingZones, "instanceCount", "zoneCount", "warning"} {
		require.NotContains(t, raw, word, "the history of %s", slug)
	}
}

// aLinkedFeature declares a Feature and links it to the entitlements, which it
// creates as the kind says.
func aLinkedFeature(t *testing.T, feature string, entitlements map[string]entitlementKind) {
	t.Helper()
	newFeature(t, minimal(feature))
	for slug, kind := range entitlements {
		newEntitlementOn(t, testDb.DefaultData.OrganizationID, slug, kind)
		linkEntitlement(t, feature, slug)
	}
}

func TestArchivingWarnsOfInstancesGrantedALinkedEntitlement(t *testing.T) {
	zero, fifty, unlimited := 0, 50, -1

	t.Run("WhatALicenseGrantsCounts_WhenItLeavesSomethingToUse", func(t *testing.T) {
		for _, c := range []struct {
			name    string
			kind    entitlementKind
			value   anyBody
			overage *int
			granted bool
		}{
			{"ABooleanThatIsTrue", kindBoolean, boolean(true), nil, true},
			{"ABooleanThatIsFalse", kindBoolean, boolean(false), nil, false},
			{"ANumberAboveZero", kindNumber, number(10), nil, true},
			{"ANumberOfOne", kindNumber, number(1), &zero, true},
			{"AnUnlimitedNumber", kindNumber, number(-1), &unlimited, true},
			{"ANumberAtZeroWithNoOverageLeftByDefault", kindNumber, number(0), nil, false},
			{"ANumberAtZeroWithNoOverage", kindNumber, number(0), &zero, false},
			{"ANumberAtZeroWithAnOverage", kindNumber, number(0), &fifty, true},
			{"AConfig", kindConfig, settings(), nil, true},
			{"ANumberBetweenZeroAndOne", kindNumber, anyBody{"type": "number", "value": 0.25}, nil, true},
			{"ANumberBelowZeroThatIsNotTheUnlimitedOne", kindNumber, number(-2), nil, false},
			{"ANumberPerResource", kindPerResource, number(5), nil, true},
		} {
			t.Run(c.name, func(t *testing.T) {
				t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
				aLinkedFeature(t, "csv-export", map[string]entitlementKind{"quota": c.kind})
				licenseID, license := licenseIn(t, testServer, "PUBLISHED")
				grantedBy(t, testServer, license, "quota", c.value, c.overage)
				instanceOn(t, testServer, theCustomer(t, testServer), licenseID)
				mark := markOutbox(t)

				result := archive(t, "csv-export")

				if c.granted {
					requireGrantedWarning(t, result, 1)
				} else {
					requireNoWarning(t, result)
				}
				require.Equal(t, schema.Archived, getFeature(t, "csv-export").Stage)
				require.Equal(t, schema.Archived, history(t, "csv-export")[0].Stage.To, "the move is recorded")
				requireEvents(t, featureEventsSince(t, mark), events.FeatureStageChanged)
				requireRecordedNowhere(t, "csv-export", mark)
			})
		}
	})

	t.Run("AnInstanceIsCountedOnce_HoweverManyLinkedEntitlementsItIsGranted", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber, "sso": kindBoolean})
		// Two Instances and two linked entitlements: the first Instance is
		// granted both, the second one only, and a third is granted nothing
		// the Feature is linked to.
		newEntitlement(t, "unlinked")
		both, _, bothLicense := newGrantedInstance(t, map[string]anyBody{"seats": number(5), "sso": boolean(true)})
		one, _, oneLicense := newGrantedInstance(t, map[string]anyBody{"sso": boolean(true)})
		other, _, otherLicense := newGrantedInstance(t, map[string]anyBody{"unlinked": number(5)})
		require.NotEqual(t, bothLicense, oneLicense)
		require.NotEqual(t, oneLicense, otherLicense)
		require.NotEqual(t, both, one)
		require.NotEqual(t, one, other)

		requireGrantedWarning(t, archive(t, "csv-export"), 2)
	})

	t.Run("AnyLinkedEntitlementIsEnough_WhicheverItIs", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber, "sso": kindBoolean})
		// Each of the first two Instances can use one of the two, and has the
		// other with nothing left to use. The third can use neither.
		newGrantedInstance(t, map[string]anyBody{"seats": number(5), "sso": boolean(false)})
		newGrantedInstance(t, map[string]anyBody{"seats": number(0), "sso": boolean(true)})
		newGrantedInstance(t, map[string]anyBody{"seats": number(0), "sso": boolean(false)})

		requireGrantedWarning(t, archive(t, "csv-export"), 2)
	})

	t.Run("AnyLinkedEntitlementIsEnough_WithThreeLinksAsWithFour", func(t *testing.T) {
		// Up to three links the view is asked for one linked entitlement at a
		// time, beyond for all of them at once: both have to count alike. A
		// link whose entitlement is gone is still one of the links.
		usable := map[string]anyBody{"seats": number(5), "sso": boolean(true), "audit": boolean(true), "saml": boolean(true)}
		useless := map[string]anyBody{"seats": number(0), "sso": boolean(false), "audit": boolean(false), "saml": boolean(false)}
		three := map[string]entitlementKind{"seats": kindNumber, "sso": kindBoolean, "audit": kindBoolean}
		four := map[string]entitlementKind{"seats": kindNumber, "sso": kindBoolean, "audit": kindBoolean, "saml": kindBoolean}
		for _, c := range []struct {
			name   string
			linked map[string]entitlementKind
			gone   string
		}{
			{"ThreeLinks", three, ""},
			{"FourLinks", four, ""},
			{"FourLinksOneOfThemToAnEntitlementThatIsGone", four, "saml"},
		} {
			t.Run(c.name, func(t *testing.T) {
				t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
				aLinkedFeature(t, "csv-export", c.linked)
				newEntitlement(t, "unlinked")
				// One Instance for each linked entitlement, granted that one
				// alone, and one that can use two: each is counted once. One has
				// nothing left of any, and one is granted none of them.
				nothingLeft := map[string]anyBody{}
				counted := 1
				for slug := range c.linked {
					if slug != c.gone {
						newGrantedInstance(t, map[string]anyBody{slug: usable[slug]})
						nothingLeft[slug] = useless[slug]
						counted++
					}
				}
				newGrantedInstance(t, map[string]anyBody{"seats": number(5), "sso": boolean(true)})
				newGrantedInstance(t, nothingLeft)
				newGrantedInstance(t, map[string]anyBody{"unlinked": number(5)})
				if c.gone != "" {
					// Deleted as a row: the route would end its link first.
					_, err := testServer.Dependencies.DB.Exec(t.Context(), `DELETE FROM entitlement WHERE id = $1`, entitlementID(t, c.gone))
					require.NoError(t, err)
				}

				requireGrantedWarning(t, archive(t, "csv-export"), counted)
			})
		}
	})

	t.Run("InstancesOnOneLicenseAreJudgedOneByOne", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"sso": kindBoolean})
		licenseID, license := licenseIn(t, testServer, "PUBLISHED")
		grantedBy(t, testServer, license, "sso", boolean(true), nil)
		customer := theCustomer(t, testServer)
		instanceOn(t, testServer, customer, licenseID)
		instanceOn(t, testServer, customer, licenseID)
		_, without := instanceOn(t, testServer, customer, licenseID)
		grantedAnException(t, without, anyBody{"entitlementSlug": "sso", "kind": "SET", "value": false})

		requireGrantedWarning(t, archive(t, "csv-export"), 2)
	})

	t.Run("AICreditsCountAsANumber_WhileTheOrganizationCannotUseAI", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		// The routes offer AI credits while AI is on: the link and the grants
		// are made then. The Feature is archived through the suite's own
		// server, where AI is off.
		withAI := tests.NewTestServer(testDb, tests.TestServerOptions{PlatformFlags: aitest.Flags(true)})
		t.Cleanup(func() { require.NoError(t, withAI.Close()) })
		newFeature(t, minimal("csv-export"))
		newEntitlementOn(t, testDb.DefaultData.OrganizationID, "ai-credits", kindAICredit)
		require.Equal(t, http.StatusOK, callOn(t, withAI, http.MethodPut, entitlementLinkPath("csv-export", "ai-credits"), nil).StatusCode)
		for _, credits := range []int{1000, 0} {
			licenseID, license := licenseIn(t, withAI, "PUBLISHED")
			grantedBy(t, withAI, license, "ai-credits", number(credits), nil)
			instanceOn(t, withAI, theCustomer(t, withAI), licenseID)
		}

		requireGrantedWarning(t, archive(t, "csv-export"), 1)
	})

	t.Run("ABooleanOrANumberThatHoldsAnotherKindOfValueDoesNotCount", func(t *testing.T) {
		for _, c := range []struct {
			name    string
			kind    entitlementKind
			granted anyBody
			value   string
			overage *int
		}{
			{"ABooleanThatHoldsANumber", kindBoolean, boolean(true), `{"type": "number", "value": 1}`, &zero},
			{"ANumberThatHoldsABoolean", kindNumber, number(5), `{"type": "boolean", "value": true}`, nil},
		} {
			t.Run(c.name, func(t *testing.T) {
				t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
				aLinkedFeature(t, "csv-export", map[string]entitlementKind{"quota": c.kind})
				newGrantedInstance(t, map[string]anyBody{"quota": c.granted})
				// The routes refuse such a value, so it is written as a row.
				_, err := testServer.Dependencies.DB.Exec(t.Context(),
					`UPDATE license_entitlement SET value = $1::jsonb, limit_cap_exceeded_overage_percent = $2 WHERE entitlement_id = $3`,
					c.value, c.overage, entitlementID(t, "quota"))
				require.NoError(t, err)

				requireNoWarning(t, archive(t, "csv-export"))
			})
		}
	})

	t.Run("AConfigWithNoValueDoesNotCount", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"settings": kindConfig})
		id, _, _ := newGrantedInstance(t, nil)
		// An unlimited CONFIG means nothing and the route refuses it: written
		// as a row, it gives an effective entitlement with no value.
		_, err := testServer.Dependencies.DB.Exec(t.Context(),
			`INSERT INTO instance_entitlement_exception (organization_id, instance_id, entitlement_id, kind, starts_at, reason, created_by_id)
			 VALUES ($1, $2, $3, 'UNLIMITED', now() - interval '1 day', 'A test', $4)`,
			testDb.DefaultData.OrganizationID, id, entitlementID(t, "settings"), testDb.DefaultData.UserID)
		require.NoError(t, err)
		require.Equal(t, 1, effectiveRows(t, id, entitlementID(t, "settings")))

		requireNoWarning(t, archive(t, "csv-export"))
	})

	t.Run("TheLicenseAnInstanceIsOnIsNotRead_ArchivedOrDraft", func(t *testing.T) {
		for _, state := range []string{"ARCHIVED", "DRAFT"} {
			t.Run(state, func(t *testing.T) {
				t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
				aLinkedFeature(t, "csv-export", map[string]entitlementKind{"sso": kindBoolean})
				// An Instance is only put on a draft or a published version, so
				// the version is archived once the Instance is on it.
				licenseID, license := licenseIn(t, testServer, "DRAFT")
				grantedBy(t, testServer, license, "sso", boolean(true), nil)
				if state == "ARCHIVED" {
					require.Less(t, call(t, http.MethodPost, "/licenses/"+license+"/publish", nil).StatusCode, 300)
				}
				instanceOn(t, testServer, theCustomer(t, testServer), licenseID)
				if state == "ARCHIVED" {
					require.Less(t, call(t, http.MethodPost, "/licenses/"+license+"/archive", nil).StatusCode, 300)
				}

				requireGrantedWarning(t, archive(t, "csv-export"), 1)
			})
		}
	})

	t.Run("TheTermTheStatusAndTheUsageOfAnInstanceAreNotRead", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber})
		id, _, _ := newGrantedInstance(t, map[string]anyBody{"seats": number(5)})
		_, err := testServer.Dependencies.DB.Exec(t.Context(),
			`UPDATE instance SET start_license_date = now() - interval '3 days', end_license_date = now() - interval '2 days', status = 'INCIDENT' WHERE id = $1`, id)
		require.NoError(t, err)
		_, err = testServer.Dependencies.DB.Exec(t.Context(),
			`INSERT INTO entitlement_usage (entitlement_id, instance_id, value, organization_id)
			 SELECT e.id, $1, '{"type":"number","value":5,"event_count":3}'::jsonb, e.organization_id FROM entitlement e WHERE e.slug = 'seats' AND e.organization_id = $2`,
			id, testDb.DefaultData.OrganizationID)
		require.NoError(t, err)

		requireGrantedWarning(t, archive(t, "csv-export"), 1)
	})

	t.Run("AnAddOnAloneGrantsIt", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber})
		id, slug, licenseSlug := newGrantedInstance(t, nil)
		require.Zero(t, effectiveRows(t, id, entitlementID(t, "seats")), "the license grants nothing")
		requireNoWarning(t, moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Archived}))
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Planned})

		grantedAnAddon(t, slug, licenseSlug, "seats", 5)

		require.Equal(t, 1, effectiveRows(t, id, entitlementID(t, "seats")))
		requireGrantedWarning(t, archive(t, "csv-export"), 1)
	})

	t.Run("AnExceptionAloneGrantsIt", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"sso": kindBoolean})
		id, slug, _ := newGrantedInstance(t, nil)
		require.Zero(t, effectiveRows(t, id, entitlementID(t, "sso")))
		requireNoWarning(t, archive(t, "csv-export"))
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Planned})

		grantedAnException(t, slug, anyBody{"entitlementSlug": "sso", "kind": "SET", "value": true})

		requireGrantedWarning(t, archive(t, "csv-export"), 1)
	})

	t.Run("AnExceptionCanTakeTheGrantAway", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"sso": kindBoolean})
		_, slug, _ := newGrantedInstance(t, map[string]anyBody{"sso": boolean(true)})
		grantedAnException(t, slug, anyBody{"entitlementSlug": "sso", "kind": "SET", "value": false})

		requireNoWarning(t, archive(t, "csv-export"))
	})

	t.Run("AVoucherBoostAloneGivesNoRow_AndDoesNotCount", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber})
		id, _, _ := newGrantedInstance(t, nil)
		boostedAlone(t, id, entitlementID(t, "seats"))
		require.Zero(t, effectiveRows(t, id, entitlementID(t, "seats")), "a boost grants nothing by itself")

		requireNoWarning(t, archive(t, "csv-export"))
	})

	t.Run("AVoucherBoostOnAGrantedZeroLeavesSomethingToUse", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber})
		id, _, _ := newGrantedInstance(t, map[string]anyBody{"seats": number(0)})
		boostedAlone(t, id, entitlementID(t, "seats"))
		require.Equal(t, 1, effectiveRows(t, id, entitlementID(t, "seats")))

		requireGrantedWarning(t, archive(t, "csv-export"), 1)
	})

	t.Run("AnEndedLinkDoesNotCount", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber, "sso": kindBoolean})
		newGrantedInstance(t, map[string]anyBody{"seats": number(5)})
		unlinkEntitlement(t, "csv-export", "seats")

		requireNoWarning(t, archive(t, "csv-export"))
	})

	t.Run("ALinkMadeAgainAfterItEndedCounts", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber})
		newGrantedInstance(t, map[string]anyBody{"seats": number(5)})
		unlinkEntitlement(t, "csv-export", "seats")
		linkEntitlement(t, "csv-export", "seats")

		requireGrantedWarning(t, archive(t, "csv-export"), 1)
	})

	t.Run("ALinkWhoseEntitlementIsGoneCountsNothing_AndHidesNoOther", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber, "sso": kindBoolean})
		newGrantedInstance(t, map[string]anyBody{"sso": boolean(true)})
		newGrantedInstance(t, nil)
		// The route ends the links of an entitlement before it deletes it:
		// deleted as a row, the entitlement leaves a live link to nothing.
		_, err := testServer.Dependencies.DB.Exec(t.Context(), `DELETE FROM entitlement WHERE id = $1`, entitlementID(t, "seats"))
		require.NoError(t, err)
		require.Contains(t, entitlementLinkRows(t, testDb.DefaultData.OrganizationID), `"entitlement_id": null`)

		requireGrantedWarning(t, archive(t, "csv-export"), 1)
	})

	t.Run("AFeatureWithNoLinkedEntitlement_NeverWarns", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", nil)
		newEntitlement(t, "seats")
		newGrantedInstance(t, map[string]anyBody{"seats": number(5)})

		requireNoWarning(t, archive(t, "csv-export"))
	})

	t.Run("AnotherOrganizationsInstancesAreNeverCounted", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		neighbourID, neighbour := newNeighbourOrganization(t)
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber})
		newEntitlementOn(t, neighbourID, "seats", kindNumber)
		newFeatureOn(t, neighbour, minimal("csv-export"))
		require.Equal(t, http.StatusOK, callOn(t, neighbour, http.MethodPut, "/features/csv-export/entitlements/seats", nil).StatusCode)
		// Three Instances of theirs are granted an entitlement of the same
		// slug, which is not ours.
		for range 3 {
			licenseID, license := licenseIn(t, neighbour, "PUBLISHED")
			grantedBy(t, neighbour, license, "seats", number(5), nil)
			instanceOn(t, neighbour, theCustomer(t, neighbour), licenseID)
		}

		requireNoWarning(t, archive(t, "csv-export"))

		newGrantedInstance(t, map[string]anyBody{"seats": number(5)})
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Planned})
		requireGrantedWarning(t, archive(t, "csv-export"), 1)

		theirs := decodeMove(t, callOn(t, neighbour, http.MethodPost, "/features/csv-export/change-stage", schema.FeatureStageChange{Stage: schema.Archived}))
		requireGrantedWarning(t, theirs, 3)
	})

	t.Run("OnlyAMoveToArchivedAsksTheQuestion", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber})
		newGrantedInstance(t, map[string]anyBody{"seats": number(5)})

		for _, stage := range []schema.Stage{schema.Alpha, schema.Beta, schema.Deprecated, schema.Planned} {
			require.Empty(t, moveTo(t, "csv-export", schema.FeatureStageChange{Stage: stage}).Warnings, stage)
		}
		// A move to GA names no Release: its own warning, and only that one.
		toGA := moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.GA})
		require.Len(t, toGA.Warnings, 1)
		require.Equal(t, schema.WarningGAWithoutCarrier, toGA.Warnings[0].Code)
		require.Nil(t, toGA.Warnings[0].InstanceCount, "the first warning carries no count")
		raw := answer(t, call(t, http.MethodPost, "/features/csv-export/change-stage", schema.FeatureStageChange{Stage: schema.Deprecated}), http.StatusOK)
		require.NotContains(t, string(raw), "instanceCount")
		require.Equal(t, []any{}, members(t, raw)["warnings"])
	})

	t.Run("TheWarningIsAnsweredEachTimeAndRecordedNowhere", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber})
		newGrantedInstance(t, map[string]anyBody{"seats": number(5)})
		newGrantedInstance(t, map[string]anyBody{"seats": number(1)})
		mark := markOutbox(t)

		requireGrantedWarning(t, archive(t, "csv-export"), 2)
		requireRecordedNowhere(t, "csv-export", mark)
		require.Empty(t, moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Deprecated}).Warnings)
		requireGrantedWarning(t, archive(t, "csv-export"), 2)
		requireRecordedNowhere(t, "csv-export", mark)

		var stages int
		for _, entry := range history(t, "csv-export") {
			if entry.Kind == schema.KindStage {
				stages++
			}
		}
		require.Equal(t, 4, stages, "the opening entry and three moves, nothing for a warning")
		require.Len(t, history(t, "csv-export"), 5, "and the link's entry: no entry for a warning")
	})

	t.Run("ArchivingARefusedMove_AsksNothingAndWritesNothing", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber})
		newGrantedInstance(t, map[string]anyBody{"seats": number(5)})
		archive(t, "csv-export")
		mark := markOutbox(t)
		rows := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")

		requireProblem(t, call(t, http.MethodPost, "/features/csv-export/change-stage", schema.FeatureStageChange{Stage: schema.Archived}),
			http.StatusConflict, "ChangeFeatureStage.AlreadyInStage")
		requireProblem(t, call(t, http.MethodPost, "/features/no-such-feature/change-stage", schema.FeatureStageChange{Stage: schema.Archived}),
			http.StatusNotFound, "ChangeFeatureStage.NotFound")

		require.Equal(t, rows, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("TheWarningIsComputedAtTheMove", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber})
		_, slug, _ := newGrantedInstance(t, map[string]anyBody{"seats": number(5)})
		newGrantedInstance(t, map[string]anyBody{"seats": number(5)})

		requireGrantedWarning(t, archive(t, "csv-export"), 2)
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Planned})
		require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/instances/"+slug, nil).StatusCode)

		requireGrantedWarning(t, archive(t, "csv-export"), 1)
	})
}

// entitlementID is the id of an entitlement of the default organization.
func entitlementID(t *testing.T, slug string) (id uuid.UUID) {
	t.Helper()
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT id FROM entitlement WHERE organization_id = $1 AND slug = $2`, testDb.DefaultData.OrganizationID, slug).Scan(&id))
	return id
}

// decodeMove reads the answer of a change of stage.
func decodeMove(t *testing.T, response *http.Response) schema.FeatureStageChangeResult {
	t.Helper()
	return decode[schema.FeatureStageChangeResult](t, answer(t, response, http.StatusOK))
}
