package kbkbootstrap

import (
	"encoding/json"
	"fmt"
	"strings"
)

// The Kaiten INSTALLATIONS that report usage to a KbK -- one slug each, declared
// per installation by the chart rather than compiled in here. See ParseZones.
//
// An installation is one Kubernetes namespace, one Clerk application, one DNS name,
// one reporting credential, and N organizations inside it. It is an ops-internal
// inventory: an installation comes into existence by being deployed, and nothing in
// the product ever creates one.
//
// # deploymentZones is a homonym, not a synonym
//
// Kaiten's API has a deploymentZones resource, and Configure creates one row there
// per entry below. That does not make the two the same concept, and reading it that
// way is how a release target ends up mistaken for an installation:
//
//   - The API resource is a CUSTOMER's release target -- somewhere a customer
//     deploys a release to. Customers create them over HTTP, by the dozen, and none
//     of them has a namespace, a Clerk application or a credential behind it.
//   - This list is the vendor's own installation inventory. It is recorded using
//     that resource, inside KbK's own organization, because a deployment zone is
//     what Core's feature-flag targeting resolves against (see productionZoneType
//     below) -- but the row is how an installation is represented, not what an
//     installation is.
//
// So a deploymentZones row anywhere else in the fleet says nothing about
// installations, and adding one over the API does not create one.
//
// The prod estate, as an illustration of the shape rather than as a list this
// package enforces -- each KbK now declares its own, and noprod's differs:
//
//	Installation       Namespace         Clerk app   Zone slug   Reports usage
//	Kaiten-by-Kaiten   kbk               own         --          no
//	Standalone prod    standalone-prod   own         kaiten      yes
//	Standalone demo    standalone-demo   own         demo        yes
//
// KbK's absence is the load-bearing part. KbK is the installation that RECEIVES
// the usage, and it runs with dogfooding off -- necessarily, because bootstrapping
// it performs metered creates that would require the headline quota in order to
// create the headline quota (see Configure). An installation with no reporting
// credential has nothing to identify itself with, so it has no zone, and giving it
// one would describe a fleet reporting to itself. ParseZones refuses the `kbk`
// slug for that reason, and that is the one rule about the set still enforced in
// Go, because it is the one that is true of every installation.
//
// The two prod fleets front the same product through the same code path. The
// difference is commercial -- demo is where a customer evaluates, kaiten is where a
// customer that has matured runs -- which is why both are production zones.
//
// WHAT IS NOT CHECKED HERE, AND WHY
//
// "Every declared fleet exists" and "every fleet that reports is declared" are both
// worth knowing and neither is a compile-time fact: an installation is a namespace
// in a cluster. This package used to assert them against a second copy of the list
// kept in zones_test.go, which could only ever catch a half-finished edit of two
// files in one commit -- it read as a check about the world and was a check about
// itself. The observable form of the first is a zone that has been declared and has
// never reported usage, which KbK can see directly because it is what receives the
// reports; that belongs in monitoring, not in a unit test.

// Zone is one reporting installation, as it is recorded in the vendor's own
// organization: a deploymentZones row standing for a namespace, a Clerk
// application, a DNS name and a credential that the row itself knows nothing
// about.
type Zone struct {
	Name        string
	Slug        string
	Type        string
	Description string

	// CustomerSessions says the installation's console serves Plan & usage
	// (saas-api's /api/plan/session), so its reporting credential -- which is
	// that saas-api's dogfooding credential -- also mints KbK customer sessions.
	// A kst_ reads a customer's plan, invoices and payment method and can cancel
	// its subscription, so an installation that serves no such page does not get
	// a credential that could.
	//
	// Declared with the rest of the fleet, as `customerSessions: true` on its
	// entry in the chart's `fleets`; absent is false.
	CustomerSessions bool
}

// productionZoneType is the zone type Core's feature-flag targeting matches on as
// __kaiten.deploymentZone.type. The field is free-form; production, staging and
// development are the three the console labels.
const productionZoneType = "production"

// KbKZoneSlug is the one slug that can never name a fleet. KbK is where the
// reporting path terminates: a zone for it would describe a fleet reporting to
// itself, and would mint a credential its own dogfooding switch is off for.
const KbKZoneSlug = "kbk"

// ParseZones reads the fleet inventory this installation serves.
//
// # IT IS CONFIGURATION, NOT A CONSTANT, AND THAT IS THE POINT
//
// This list used to be compiled in, fixed at `kaiten` and `demo`. One binary
// bootstraps every KbK, so every KbK got those two zones -- including noprod,
// which runs neither. Its tenant fleet had to borrow the `kaiten` zone's
// credential, and its own zone had to be created by hand, because the list had
// no room for it. Both were recorded as expedients; neither had a fix while the
// inventory was a constant.
//
// The chart is now the single place a fleet is declared. It renders one
// PushSecret per entry AND passes the same list here, so the two cannot disagree
// -- which is what the cross-check in chart_test.go existed to enforce between
// two copies, and what no longer needs enforcing between one.
//
// An empty inventory is valid and means what it says: an installation that
// receives usage from nobody. That is the correct state for a KbK before its
// first fleet exists, and refusing it would make the chicken-and-egg impossible.
func ParseZones(raw string) ([]Zone, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, nil
	}

	var zones []Zone
	if err := json.Unmarshal([]byte(trimmed), &zones); err != nil {
		return nil, fmt.Errorf("parse fleet inventory: %w", err)
	}

	seen := make(map[string]struct{}, len(zones))
	for i, zone := range zones {
		if zone.Slug == "" || zone.Name == "" || zone.Type == "" {
			return nil, fmt.Errorf("fleet %d: name, slug and type are all required", i)
		}
		// Checked here rather than left to Core, because the failure it prevents
		// is not a rejected create -- it is an accepted one. A `kbk` zone is a
		// well-formed row that quietly describes the receiver as one of its own
		// senders.
		if zone.Slug == KbKZoneSlug {
			return nil, fmt.Errorf("fleet %d: %q cannot be a deployment zone -- it is what fleets report TO", i, KbKZoneSlug)
		}
		if _, dup := seen[zone.Slug]; dup {
			return nil, fmt.Errorf("fleet %d: duplicate slug %q", i, zone.Slug)
		}
		seen[zone.Slug] = struct{}{}
	}

	return zones, nil
}
