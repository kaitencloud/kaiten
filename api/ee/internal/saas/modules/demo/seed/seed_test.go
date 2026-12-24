package seed

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/kaitenclient"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
)

// fakeKaiten is a minimal stand-in for kaiten's public REST API, just
// enough of it for Seed/Reset's orchestration to exercise: it doesn't
// validate request bodies against the real OpenAPI schema (sdk-go's own
// tests cover that), it only tracks which endpoints were hit, in what
// order, and echoes back enough of each request (its "slug", when the
// request body has one) to let the next call in the sequence use it -- the
// same thing a real Kaiten instance's responses would let happen, just
// without the real business logic behind them.
//
// Service accounts are the exception: they keep state, because Seed's whole
// behaviour around them -- create, or take over what an earlier Seed left
// behind -- depends on what exists already.
type fakeKaiten struct {
	t        *testing.T
	calls    []string
	bearers  []string         // the Authorization header of each call, by index into calls
	bodies   []map[string]any // the JSON body of each call, by index into calls; nil without one
	lastBody []byte           // the body of the request being served, read before its handler runs
	fail     map[string]int   // "METHOD path" -> status code to fail that call with
	lost     map[string]bool  // creations that are made and answered with a 500

	accounts map[string]bool        // service account slugs that exist
	tokens   map[string][]fakeToken // service account slug -> its tokens, oldest first

	// Licenses keep state too: a family's later versions take a slug derived
	// from it, and the family endpoint answers which version it resolves to.
	families map[string][]fakeLicense // family slug -> its versions, oldest first

	// Billing: what GET /billing/capabilities answers -- nil is a kaiten older
	// than billing, which has no such route -- and whether DELETE
	// /vouchers/{id} is missing, as before kaiten 26.10.8.
	capabilities    map[string]any
	noVoucherDelete bool

	// What the plain create and delete endpoints hold, by path: a slug is
	// taken once, and what does not exist answers 404 to a delete.
	plain map[string]bool

	// What a Reset has to get past keeps state: the entitlements and flags a
	// grant holds, the prices that meter a license's grant, the add-ons'
	// grants, and the vouchers.
	entitlements map[string]bool         // entitlement slugs that exist
	flags        map[string]bool         // feature flag slugs that exist
	prices       map[string][]fakePrice  // license slug -> its prices
	addons       map[string][]string     // add-on slug -> the entitlements it grants
	vouchers     map[string]*fakeVoucher // voucher id -> voucher
	fields       []*fakeField            // metadata fields, archived ones included
	lastID       int
}

type fakeField struct {
	ID           string
	ResourceType string
	Key          string
	Archived     bool
}

func (field *fakeField) json() map[string]any {
	body := map[string]any{"id": field.ID, "resourceType": field.ResourceType, "key": field.Key}
	if field.Archived {
		body["archivedAt"] = "2026-11-23T00:00:00Z"
	}
	return body
}

// activeField is the field declaring key for resourceType, nil without one.
func (f *fakeKaiten) activeField(resourceType, key string) *fakeField {
	for _, field := range f.fields {
		if field.ResourceType == resourceType && field.Key == key && !field.Archived {
			return field
		}
	}
	return nil
}

type fakeLicense struct {
	Slug      string
	State     string
	IsDefault bool
}

type fakePrice struct {
	ID      string
	Metered string // the entitlement it meters, "" for a flat fee
	Status  string
}

type fakeVoucher struct {
	Code         string
	Status       string
	Redeemed     bool
	Entitlements []string // what its grants name
	Flags        []string // what its flag grants name
}

type fakeToken struct {
	Name    string
	Slug    string
	Secret  string
	Scopes  []string
	Revoked bool
}

func newFakeKaiten(t *testing.T) *fakeKaiten {
	return &fakeKaiten{
		t: t, fail: map[string]int{}, lost: map[string]bool{}, plain: map[string]bool{}, accounts: map[string]bool{}, tokens: map[string][]fakeToken{},
		families: map[string][]fakeLicense{}, entitlements: map[string]bool{}, flags: map[string]bool{},
		prices: map[string][]fakePrice{}, addons: map[string][]string{}, vouchers: map[string]*fakeVoucher{},
	}
}

// billingOn makes the fake a kaiten that sells, as GET /billing/capabilities
// answers it for an organization billing is on for.
func (f *fakeKaiten) billingOn() { f.capabilities = map[string]any{"enabled": true} }

func (f *fakeKaiten) newID(kind string) string {
	f.lastID++
	return fmt.Sprintf("%s-%d", kind, f.lastID)
}

// holds reports whether a voucher's or an add-on's grant names the
// entitlement, which kaiten then refuses to delete.
func (f *fakeKaiten) holds(entitlement string) bool {
	for _, v := range f.vouchers {
		if slices.Contains(v.Entitlements, entitlement) {
			return true
		}
	}
	for _, grants := range f.addons {
		if slices.Contains(grants, entitlement) {
			return true
		}
	}
	return false
}

// voucherByCode is the voucher holding code, as the code is unique.
func (f *fakeKaiten) voucherByCode(code string) (string, *fakeVoucher) {
	for id, v := range f.vouchers {
		if v.Code == code {
			return id, v
		}
	}
	return "", nil
}

func voucherJSON(id string, v *fakeVoucher) map[string]any {
	return map[string]any{"id": id, "code": v.Code, "status": v.Status}
}

// resolve is the version a family serves: its default, otherwise its
// highest-numbered published version.
func (f *fakeKaiten) resolve(family string) (fakeLicense, bool) {
	var served fakeLicense
	found := false
	for _, version := range f.families[family] {
		if version.State != "PUBLISHED" {
			continue
		}
		if version.IsDefault {
			return version, true
		}
		served, found = version, true
	}
	return served, found
}

// active returns the service account's tokens that are not revoked.
func (f *fakeKaiten) active(account string) []fakeToken {
	var active []fakeToken
	for _, token := range f.tokens[account] {
		if !token.Revoked {
			active = append(active, token)
		}
	}
	return active
}

// slugFromBody extracts the request's own "slug" field, falling back to
// "name" (licenses/components carry a name but Seed always supplies an
// explicit slug too, so this is a defensive fallback, not the common case).
func slugFromBody(r *http.Request) string {
	var body struct {
		Slug *string `json:"slug"`
		Name *string `json:"name"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	switch {
	case body.Slug != nil:
		return *body.Slug
	case body.Name != nil:
		return *body.Name
	default:
		return ""
	}
}

func (f *fakeKaiten) server() *httptest.Server {
	mux := http.NewServeMux()

	// Plain "create" endpoints: record "POST {path} {slug}", echo back an id
	// and the same slug, 201 Created.
	create := func(path string) {
		mux.HandleFunc("POST "+path, func(w http.ResponseWriter, r *http.Request) {
			slug := slugFromBody(r)
			call := "POST " + path + " " + slug
			f.record(r, call)
			if f.shouldFail(w, call) {
				return
			}
			if f.plain[path+"/"+slug] {
				f.writeProblem(w, http.StatusConflict, "Create.SlugConflict")
				return
			}
			f.plain[path+"/"+slug] = true
			if f.lost[call] {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			f.writeJSON(w, http.StatusCreated, map[string]any{"id": "id-" + slug, "slug": slug, "name": slug})
		})
	}
	// Plain "delete by slug" endpoints: 204 No Content.
	del := func(pattern string) {
		mux.HandleFunc("DELETE "+pattern, func(w http.ResponseWriter, r *http.Request) {
			call := "DELETE " + r.URL.Path
			f.record(r, call)
			if f.shouldFail(w, call) {
				return
			}
			if !f.plain[r.URL.Path] {
				f.writeProblem(w, http.StatusNotFound, "Delete.NotFound")
				return
			}
			delete(f.plain, r.URL.Path)
			w.WriteHeader(http.StatusNoContent)
		})
	}

	create("/entitlement-groups")
	del("/entitlement-groups/{slug}")

	// Entitlements and flags exist or not, as Reset may keep one and the next
	// Seed take it over: a taken slug answers kaiten's 409, a held one cannot
	// be deleted.
	mux.HandleFunc("POST /entitlements", func(w http.ResponseWriter, r *http.Request) {
		slug := slugFromBody(r)
		call := "POST /entitlements " + slug
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		if f.entitlements[slug] {
			f.writeProblem(w, http.StatusConflict, "CreateEntitlement.SlugConflict")
			return
		}
		f.entitlements[slug] = true
		f.writeJSON(w, http.StatusCreated, map[string]any{"id": "id-" + slug, "slug": slug, "name": slug})
	})
	mux.HandleFunc("PUT /entitlements/{slug}", func(w http.ResponseWriter, r *http.Request) {
		f.record(r, "PUT /entitlements/"+r.PathValue("slug"))
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("DELETE /entitlements/{slug}", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		call := "DELETE /entitlements/" + slug
		f.record(r, call)
		switch {
		case f.shouldFail(w, call):
		case !f.entitlements[slug]:
			f.writeProblem(w, http.StatusNotFound, "DeleteEntitlement.NotFound")
		case f.holds(slug):
			f.writeProblem(w, http.StatusConflict, "DeleteEntitlement.InUseConflict")
		default:
			delete(f.entitlements, slug)
			w.WriteHeader(http.StatusNoContent)
		}
	})

	// A new family's first version takes the slug it is created with; a later
	// version names its family and takes {family}-v{n}, as in kaiten.
	mux.HandleFunc("POST /licenses", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Slug           string `json:"slug"`
			FamilySlug     string `json:"familySlug"`
			IsDefault      bool   `json:"isDefault"`
			LifecycleState string `json:"lifecycleState"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		family, slug := body.Slug, body.Slug
		if body.FamilySlug != "" {
			family = body.FamilySlug
			slug = fmt.Sprintf("%s-v%d", family, len(f.families[family])+1)
		}
		call := "POST /licenses " + slug
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		for _, version := range f.families[family] {
			if version.Slug == slug {
				f.writeProblem(w, http.StatusConflict, "CreateLicense.SlugConflict")
				return
			}
		}
		state := body.LifecycleState
		if state == "" {
			state = "PUBLISHED"
		}
		f.families[family] = append(f.families[family], fakeLicense{Slug: slug, State: state, IsDefault: body.IsDefault})
		f.writeJSON(w, http.StatusCreated, map[string]any{"id": "id-" + slug, "slug": slug, "name": slug})
	})
	mux.HandleFunc("POST /licenses/{slug}/archive", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		call := "POST /licenses/" + slug + "/archive"
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		for family, versions := range f.families {
			for i, version := range versions {
				if version.Slug == slug {
					f.families[family][i].State = "ARCHIVED"
				}
			}
		}
		f.writeJSON(w, http.StatusOK, map[string]any{"id": "id-" + slug, "slug": slug, "lifecycleState": "ARCHIVED"})
	})
	mux.HandleFunc("GET /license-families/{slug}", func(w http.ResponseWriter, r *http.Request) {
		family := r.PathValue("slug")
		f.record(r, "GET /license-families/"+family)
		body := map[string]any{"slug": family, "versionCount": len(f.families[family])}
		if served, ok := f.resolve(family); ok {
			body["currentVersion"] = map[string]any{"id": "id-" + served.Slug, "slug": served.Slug, "name": served.Slug}
		}
		f.writeJSON(w, http.StatusOK, body)
	})
	mux.HandleFunc("DELETE /licenses/{slug}", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		call := "DELETE /licenses/" + slug
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		found := false
		for family, versions := range f.families {
			for i, version := range versions {
				if version.Slug == slug {
					f.families[family] = append(versions[:i:i], versions[i+1:]...)
					found = true
					break
				}
			}
		}
		if !found {
			f.writeProblem(w, http.StatusNotFound, "DeleteLicense.NotFound")
			return
		}
		delete(f.prices, slug)
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("POST /licenses/{slug}/entitlements", func(w http.ResponseWriter, r *http.Request) {
		call := "POST /licenses/" + r.PathValue("slug") + "/entitlements"
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	// A grant an active price meters cannot be removed, as in kaiten.
	mux.HandleFunc("DELETE /licenses/{slug}/entitlements/{entSlug}", func(w http.ResponseWriter, r *http.Request) {
		slug, entitlement := r.PathValue("slug"), r.PathValue("entSlug")
		call := "DELETE /licenses/" + slug + "/entitlements/" + entitlement
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		for _, price := range f.prices[slug] {
			if price.Metered == entitlement && price.Status == "ACTIVE" {
				f.writeProblem(w, http.StatusConflict, "DeleteLicenseEntitlement.MeteredByPrice")
				return
			}
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("POST /licenses/{slug}/prices", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		call := "POST /licenses/" + slug + "/prices"
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		var body struct {
			MeteredEntitlementSlug string `json:"meteredEntitlementSlug"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		price := fakePrice{ID: f.newID("price"), Metered: body.MeteredEntitlementSlug, Status: "ACTIVE"}
		f.prices[slug] = append(f.prices[slug], price)
		f.writeJSON(w, http.StatusCreated, map[string]any{"id": price.ID, "status": price.Status})
	})
	mux.HandleFunc("GET /licenses/{slug}/prices", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		f.record(r, "GET /licenses/"+slug+"/prices")
		items := []map[string]any{}
		for _, price := range f.prices[slug] {
			item := map[string]any{"id": price.ID, "status": price.Status, "metered": nil}
			if price.Metered != "" {
				item["metered"] = map[string]any{"entitlementSlug": price.Metered}
			}
			items = append(items, item)
		}
		f.writeJSON(w, http.StatusOK, items)
	})
	mux.HandleFunc("POST /licenses/{slug}/prices/{id}/deprecate", func(w http.ResponseWriter, r *http.Request) {
		slug, id := r.PathValue("slug"), r.PathValue("id")
		f.record(r, "POST /licenses/"+slug+"/prices/"+id+"/deprecate")
		for i, price := range f.prices[slug] {
			if price.ID == id {
				f.prices[slug][i].Status = "DEPRECATED"
			}
		}
		f.writeJSON(w, http.StatusOK, map[string]any{"id": id, "status": "DEPRECATED"})
	})
	mux.HandleFunc("PATCH /license-families/{slug}", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		call := "PATCH /license-families/" + slug
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		f.writeJSON(w, http.StatusOK, map[string]any{"slug": slug})
	})

	create("/components")
	del("/components/{slug}")

	create("/releases")
	del("/releases/{slug}")

	// A key is unique among a resource type's active fields, as in kaiten: an
	// archived field frees it, so a Seed after a Reset declares it afresh.
	mux.HandleFunc("POST /metadata-fields", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ResourceType string `json:"resourceType"`
			Key          string `json:"key"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		call := "POST /metadata-fields " + body.Key
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		if f.activeField(body.ResourceType, body.Key) != nil {
			f.writeProblem(w, http.StatusConflict, "CreateMetadataField.KeyConflict")
			return
		}
		field := &fakeField{ID: f.newID("field-" + body.Key), ResourceType: body.ResourceType, Key: body.Key}
		f.fields = append(f.fields, field)
		f.writeJSON(w, http.StatusCreated, field.json())
	})
	mux.HandleFunc("GET /metadata-fields", func(w http.ResponseWriter, r *http.Request) {
		f.record(r, "GET /metadata-fields")
		items := []map[string]any{}
		for _, field := range f.fields {
			if field.ResourceType == r.URL.Query().Get("resourceType") {
				items = append(items, field.json())
			}
		}
		f.writeJSON(w, http.StatusOK, map[string]any{"items": items, "hasMore": false})
	})
	mux.HandleFunc("PATCH /metadata-fields/{id}", func(w http.ResponseWriter, r *http.Request) {
		f.record(r, "PATCH /metadata-fields/"+r.PathValue("id"))
		f.writeJSON(w, http.StatusOK, map[string]any{"id": r.PathValue("id")})
	})
	mux.HandleFunc("POST /metadata-fields/{id}/archive", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		call := "POST /metadata-fields/" + id + "/archive"
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		for _, field := range f.fields {
			if field.ID == id && !field.Archived {
				field.Archived = true
				f.writeJSON(w, http.StatusOK, field.json())
				return
			}
		}
		f.writeProblem(w, http.StatusNotFound, "ArchiveMetadataField.NotFound")
	})

	create("/deployment-zones")
	mux.HandleFunc("PUT /deployment-zones/{slug}", func(w http.ResponseWriter, r *http.Request) {
		call := "PUT /deployment-zones/" + r.PathValue("slug")
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	del("/deployment-zones/{slug}")

	create("/customers")
	del("/customers/{slug}")

	create("/instances")
	mux.HandleFunc("PATCH /instances/{slug}", func(w http.ResponseWriter, r *http.Request) {
		call := "PATCH /instances/" + r.PathValue("slug")
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	del("/instances/{slug}")
	mux.HandleFunc("POST /instances/{slug}/entitlements/{entSlug}/usage", func(w http.ResponseWriter, r *http.Request) {
		call := "POST /instances/" + r.PathValue("slug") + "/entitlements/" + r.PathValue("entSlug") + "/usage"
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		f.writeJSON(w, http.StatusOK, map[string]any{})
	})

	mux.HandleFunc("POST /feature-flags", func(w http.ResponseWriter, r *http.Request) {
		slug := slugFromBody(r)
		call := "POST /feature-flags " + slug
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		if f.flags[slug] {
			f.writeProblem(w, http.StatusConflict, "CreateFeatureFlag.SlugConflict")
			return
		}
		f.flags[slug] = true
		f.writeJSON(w, http.StatusCreated, map[string]any{"id": "id-" + slug, "slug": slug, "name": slug})
	})
	mux.HandleFunc("PUT /feature-flags/{slug}", func(w http.ResponseWriter, r *http.Request) {
		f.record(r, "PUT /feature-flags/"+r.PathValue("slug"))
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("DELETE /feature-flags/{slug}", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		call := "DELETE /feature-flags/" + slug
		f.record(r, call)
		held := false
		for _, v := range f.vouchers {
			held = held || slices.Contains(v.Flags, slug)
		}
		switch {
		case f.shouldFail(w, call):
		case !f.flags[slug]:
			f.writeProblem(w, http.StatusNotFound, "DeleteFeatureFlag.NotFound")
		case held:
			f.writeProblem(w, http.StatusConflict, "DeleteFeatureFlag.InUseConflict")
		default:
			delete(f.flags, slug)
			w.WriteHeader(http.StatusNoContent)
		}
	})

	mux.HandleFunc("GET /billing/capabilities", func(w http.ResponseWriter, r *http.Request) {
		f.record(r, "GET /billing/capabilities")
		if f.capabilities == nil {
			f.writeProblem(w, http.StatusNotFound, "NOT_FOUND")
			return
		}
		f.writeJSON(w, http.StatusOK, f.capabilities)
	})

	// An add-on that grants something cannot be deleted, as in kaiten.
	mux.HandleFunc("POST /addons", func(w http.ResponseWriter, r *http.Request) {
		slug := slugFromBody(r)
		call := "POST /addons " + slug
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		f.addons[slug] = []string{}
		f.writeJSON(w, http.StatusCreated, map[string]any{"id": "id-" + slug, "slug": slug, "familySlug": slug})
	})
	mux.HandleFunc("POST /addons/{slug}/prices", func(w http.ResponseWriter, r *http.Request) {
		f.record(r, "POST /addons/"+r.PathValue("slug")+"/prices")
		f.writeJSON(w, http.StatusCreated, map[string]any{"id": f.newID("price"), "status": "ACTIVE"})
	})
	mux.HandleFunc("POST /addons/{slug}/entitlements", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		call := "POST /addons/" + slug + "/entitlements"
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		var body struct {
			EntitlementSlug string `json:"entitlementSlug"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		f.addons[slug] = append(f.addons[slug], body.EntitlementSlug)
		f.writeJSON(w, http.StatusCreated, map[string]any{"entitlementSlug": body.EntitlementSlug})
	})
	mux.HandleFunc("GET /addons/{slug}/entitlements", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		f.record(r, "GET /addons/"+slug+"/entitlements")
		grants, ok := f.addons[slug]
		if !ok {
			f.writeProblem(w, http.StatusNotFound, "ListAddonEntitlements.NotFound")
			return
		}
		items := []map[string]any{}
		for _, grant := range grants {
			items = append(items, map[string]any{"entitlementSlug": grant})
		}
		f.writeJSON(w, http.StatusOK, items)
	})
	mux.HandleFunc("DELETE /addons/{slug}/entitlements/{entSlug}", func(w http.ResponseWriter, r *http.Request) {
		slug, entitlement := r.PathValue("slug"), r.PathValue("entSlug")
		f.record(r, "DELETE /addons/"+slug+"/entitlements/"+entitlement)
		if grants, ok := f.addons[slug]; ok {
			f.addons[slug] = slices.DeleteFunc(grants, func(grant string) bool { return grant == entitlement })
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("PUT /addons/{slug}/compatible-license-families/{family}", func(w http.ResponseWriter, r *http.Request) {
		f.record(r, "PUT /addons/"+r.PathValue("slug")+"/compatible-license-families/"+r.PathValue("family"))
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("PATCH /addon-families/{slug}", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		f.record(r, "PATCH /addon-families/"+slug)
		f.writeJSON(w, http.StatusOK, map[string]any{"slug": slug, "isPublic": true})
	})
	mux.HandleFunc("DELETE /addons/{slug}", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		f.record(r, "DELETE /addons/"+slug)
		grants, ok := f.addons[slug]
		switch {
		case !ok:
			f.writeProblem(w, http.StatusNotFound, "DeleteAddon.NotFound")
		case len(grants) > 0:
			f.writeProblem(w, http.StatusConflict, "DeleteAddon.InUseConflict")
		default:
			delete(f.addons, slug)
			w.WriteHeader(http.StatusNoContent)
		}
	})

	// A code is unique, a redeemed voucher cannot be deleted, and before
	// kaiten 26.10.8 none can: the route is missing, so its path answers 405.
	mux.HandleFunc("POST /vouchers", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Code   string `json:"code"`
			Grants []struct {
				EntitlementSlug string `json:"entitlementSlug"`
			} `json:"grants"`
			FlagGrants []struct {
				FlagSlug string `json:"flagSlug"`
			} `json:"flagGrants"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		call := "POST /vouchers " + body.Code
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		if _, taken := f.voucherByCode(body.Code); taken != nil {
			f.writeProblem(w, http.StatusConflict, "CreateVoucher.CodeConflict")
			return
		}
		voucher := &fakeVoucher{Code: body.Code, Status: "DRAFT"}
		for _, grant := range body.Grants {
			voucher.Entitlements = append(voucher.Entitlements, grant.EntitlementSlug)
		}
		for _, grant := range body.FlagGrants {
			voucher.Flags = append(voucher.Flags, grant.FlagSlug)
		}
		id := f.newID("voucher")
		f.vouchers[id] = voucher
		f.writeJSON(w, http.StatusCreated, voucherJSON(id, voucher))
	})
	mux.HandleFunc("POST /vouchers/lookup", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Code string `json:"code"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		f.record(r, "POST /vouchers/lookup "+body.Code)
		id, voucher := f.voucherByCode(body.Code)
		if voucher == nil {
			f.writeProblem(w, http.StatusNotFound, "LookupVoucher.NotFound")
			return
		}
		f.writeJSON(w, http.StatusOK, voucherJSON(id, voucher))
	})
	mux.HandleFunc("POST /vouchers/{id}/publish", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		f.record(r, "POST /vouchers/"+id+"/publish")
		f.vouchers[id].Status = "ACTIVE"
		f.writeJSON(w, http.StatusOK, voucherJSON(id, f.vouchers[id]))
	})
	mux.HandleFunc("POST /vouchers/{id}/archive", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		f.record(r, "POST /vouchers/"+id+"/archive")
		voucher := f.vouchers[id]
		switch {
		case voucher == nil:
			f.writeProblem(w, http.StatusNotFound, "ArchiveVoucher.NotFound")
		case voucher.Status == "ARCHIVED":
			f.writeProblem(w, http.StatusConflict, "ArchiveVoucher.AlreadyArchived")
		default:
			voucher.Status = "ARCHIVED"
			f.writeJSON(w, http.StatusOK, voucherJSON(id, voucher))
		}
	})
	mux.HandleFunc("DELETE /vouchers/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		f.record(r, "DELETE /vouchers/"+id)
		switch {
		case f.noVoucherDelete:
			f.writeProblem(w, http.StatusMethodNotAllowed, "UNKNOWN")
		case f.vouchers[id] == nil:
			f.writeProblem(w, http.StatusNotFound, "DeleteVoucher.NotFound")
		case f.vouchers[id].Redeemed:
			f.writeProblem(w, http.StatusConflict, "DeleteVoucher.Redeemed")
		default:
			delete(f.vouchers, id)
			w.WriteHeader(http.StatusNoContent)
		}
	})

	// A taken slug answers what kaiten answers: a 409 whose code says it is
	// the slug, which is what tells it apart from any other conflict.
	mux.HandleFunc("POST /service-accounts", func(w http.ResponseWriter, r *http.Request) {
		slug := slugFromBody(r)
		call := "POST /service-accounts " + slug
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		if f.accounts[slug] {
			f.writeProblem(w, http.StatusConflict, "CreateServiceAccount.SlugConflict")
			return
		}
		f.accounts[slug] = true
		f.writeJSON(w, http.StatusCreated, fakeAccount(slug))
	})
	mux.HandleFunc("GET /service-accounts/{slug}", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		f.record(r, "GET /service-accounts/"+slug)
		if !f.accounts[slug] {
			f.writeProblem(w, http.StatusNotFound, "ServiceAccount.NotFound")
			return
		}
		f.writeJSON(w, http.StatusOK, fakeAccount(slug))
	})
	mux.HandleFunc("GET /service-accounts/{slug}/tokens", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		f.record(r, "GET /service-accounts/"+slug+"/tokens")
		items := make([]map[string]any, 0, len(f.tokens[slug]))
		for _, token := range f.tokens[slug] {
			item := map[string]any{"name": token.Name, "slug": token.Slug, "scopes": token.Scopes}
			if token.Revoked {
				item["revokedAt"] = "2026-10-01T00:00:00Z"
			}
			items = append(items, item)
		}
		f.writeJSON(w, http.StatusOK, map[string]any{"items": items, "hasMore": false})
	})
	// A token's name is unique among its account's active tokens, as in kaiten.
	mux.HandleFunc("POST /service-accounts/{slug}/tokens", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		call := "POST /service-accounts/" + slug + "/tokens"
		f.record(r, call)
		if f.shouldFail(w, call) {
			return
		}
		var body struct {
			Name   string   `json:"name"`
			Scopes []string `json:"scopes"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		for _, token := range f.active(slug) {
			if token.Name == body.Name {
				f.writeProblem(w, http.StatusConflict, "CreateToken.NameConflict")
				return
			}
		}
		n := len(f.tokens[slug]) + 1
		token := fakeToken{
			Name:   body.Name,
			Slug:   fmt.Sprintf("%s-%d", body.Name, n),
			Secret: fmt.Sprintf("ksh_%s_%d", slug, n),
			Scopes: body.Scopes,
		}
		f.tokens[slug] = append(f.tokens[slug], token)
		f.writeJSON(w, http.StatusCreated, map[string]any{
			"id": "id-" + token.Slug, "name": token.Name, "slug": token.Slug, "token": token.Secret, "scopes": token.Scopes,
		})
	})
	mux.HandleFunc("DELETE /service-accounts/{slug}/tokens/{tokenSlug}", func(w http.ResponseWriter, r *http.Request) {
		slug, tokenSlug := r.PathValue("slug"), r.PathValue("tokenSlug")
		f.record(r, "DELETE /service-accounts/"+slug+"/tokens/"+tokenSlug)
		for i, token := range f.tokens[slug] {
			if token.Slug == tokenSlug {
				f.tokens[slug][i].Revoked = true
			}
		}
		w.WriteHeader(http.StatusNoContent)
	})

	// The lists, archived objects included, as kaiten answers them.
	for _, path := range []string{
		"/instances", "/customers", "/vouchers", "/addons", "/licenses", "/entitlements",
		"/entitlement-groups", "/deployment-zones", "/releases", "/components", "/feature-flags",
	} {
		mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
			call := "GET " + path
			f.record(r, call)
			if f.shouldFail(w, call) {
				return
			}
			items := []map[string]any{}
			for _, held := range f.existing() {
				if ref, ok := strings.CutPrefix(held, path+"/"); ok {
					items = append(items, map[string]any{"id": ref, "slug": ref})
				}
			}
			f.writeJSON(w, http.StatusOK, map[string]any{"items": items, "hasMore": false})
		})
	}

	// Every body is read before its handler runs, and put back for it, so
	// record can keep a copy whatever the handler decodes.
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.lastBody = nil
		if r.Body != nil {
			f.lastBody, _ = io.ReadAll(r.Body)
			r.Body = io.NopCloser(bytes.NewReader(f.lastBody))
		}
		mux.ServeHTTP(w, r)
	}))
}

func (f *fakeKaiten) record(r *http.Request, call string) {
	f.t.Helper()
	f.calls = append(f.calls, call)
	f.bearers = append(f.bearers, r.Header.Get("Authorization"))

	var body map[string]any
	if len(f.lastBody) > 0 {
		_ = json.Unmarshal(f.lastBody, &body)
	}
	f.bodies = append(f.bodies, body)
}

// body returns the JSON body of the only recorded call named call.
func (f *fakeKaiten) body(call string) map[string]any {
	f.t.Helper()
	var found map[string]any
	n := 0
	for i, c := range f.calls {
		if c == call {
			found, n = f.bodies[i], n+1
		}
	}
	require.Equalf(f.t, 1, n, "expected exactly one call %q", call)
	return found
}

// count returns how many recorded calls are named call.
func (f *fakeKaiten) count(call string) int {
	n := 0
	for _, c := range f.calls {
		if c == call {
			n++
		}
	}
	return n
}

// bodiesOf returns the JSON bodies of the recorded calls named call, in order.
func (f *fakeKaiten) bodiesOf(call string) []map[string]any {
	var bodies []map[string]any
	for i, c := range f.calls {
		if c == call {
			bodies = append(bodies, f.bodies[i])
		}
	}
	return bodies
}

// callsWith returns the recorded calls that contain part, in order.
func (f *fakeKaiten) callsWith(part string) []string {
	var calls []string
	for _, c := range f.calls {
		if strings.Contains(c, part) {
			calls = append(calls, c)
		}
	}
	return calls
}

func (f *fakeKaiten) shouldFail(w http.ResponseWriter, call string) bool {
	status, ok := f.fail[call]
	if !ok {
		return false
	}
	w.WriteHeader(status)
	return true
}

func (f *fakeKaiten) writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func (f *fakeKaiten) writeProblem(w http.ResponseWriter, status int, code string) {
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"status": status, "title": http.StatusText(status), "code": code})
}

func fakeAccount(slug string) map[string]any {
	return map[string]any{"id": "id-" + slug, "slug": slug, "name": slug, "externalId": "ksa_" + slug}
}

// callerBearer is the Authorization header the caller's own token produces.
const callerBearer = "Bearer caller-token"

// newSDKClient builds the client the way the server does, so a call is
// authenticated by whichever principal its context carries.
func newSDKClient(t *testing.T, serverURL string) Core {
	t.Helper()
	client, err := kaitenclient.New(serverURL)
	if err != nil {
		t.Fatalf("kaitenclient.New() error = %v", err)
	}
	return NewSDKCore(client)
}

// callerContext carries the principal of the person who clicked Seed or Reset.
func callerContext() context.Context {
	return principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		Token:                  "caller-token",
		ExternalOrganizationID: "org_demo",
		Subject:                "user_demo",
	})
}

func TestSeed_CreatesTheFullDatasetAndReturnsItsSlugs(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	entities, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.NoError(t, err)

	assert.ElementsMatch(t, groupSlugs(), entities.EntitlementGroupSlugs)
	assert.Equal(t, fake.existing(), recorded(entities), "the public SDK cannot create every entitlement, and what it left out is not listed")
	assert.ElementsMatch(t, licenseSlugs(), entities.LicenseSlugs)
	assert.ElementsMatch(t, deploymentZoneSlugs(), entities.DeploymentZoneSlugs)
	assert.ElementsMatch(t, componentSlugs(), entities.ComponentSlugs)
	assert.ElementsMatch(t, releaseSlugs(), entities.ReleaseSlugs)
	assert.ElementsMatch(t, customerSlugs(), entities.CustomerSlugs)
	assert.ElementsMatch(t, instanceSlugs(), entities.InstanceSlugs)
	assert.ElementsMatch(t, featureFlagSlugs(), entities.FeatureFlagSlugs)
	assert.Equal(t, "sdk", entities.ServiceAccountSlug)
	assert.Len(t, entities.MetadataFieldIDs, len(metadataFieldDefs))

	// Dependency order matters even though the exact call count doesn't:
	// customers and licenses must exist before the first instance is
	// created, which must exist before any usage is reported against it.
	requireBefore(t, fake.calls, "POST /customers sakura-tokyo", "POST /instances sakura-tokyo-prod")
	requireBefore(t, fake.calls, "POST /licenses premium", "POST /instances sakura-tokyo-prod")
	requireBefore(t, fake.calls, "POST /instances sakura-tokyo-prod", "POST /instances/sakura-tokyo-prod/entitlements/menu-items/usage")
	requireBefore(t, fake.calls, "POST /entitlement-groups delivery", "POST /entitlements menu-items")
	requireBefore(t, fake.calls, "POST /components api-2026-7-0", "POST /releases r-2026-7-0")
	// Sakura Tokyo's demo instance resolves the Starter license, not
	// Premium -- the dataset's central point (license attaches to the
	// instance, not the customer).
	requireBefore(t, fake.calls, "POST /licenses starter", "POST /instances sakura-tokyo-demo")
}

func TestSeed_PropagatesErrorAndStopsAfterALicenseCreationFails(t *testing.T) {
	fake := newFakeKaiten(t)
	fake.fail["POST /licenses starter"] = http.StatusInternalServerError
	server := fake.server()
	t.Cleanup(server.Close)

	_, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.Error(t, err)
	assert.True(t, strings.Contains(err.Error(), "create license"), "error should mention license creation, got %v", err)
}

// TestSeed_RunsAsOpsTeamOnceItExists pins who makes each call: the caller
// asks whether billing is on, creates Ops Team and mints its token, and Ops
// Team's token makes every call after that -- the SDK account included -- so
// nothing the seed creates is by the person who clicked Seed.
func TestSeed_RunsAsOpsTeamOnceItExists(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	_, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.NoError(t, err)

	require.Equal(t, []string{
		"GET /billing/capabilities", "POST /service-accounts ops-team", "POST /service-accounts/ops-team/tokens",
	}, fake.calls[:3])
	assert.Equal(t, []string{callerBearer, callerBearer, callerBearer}, fake.bearers[:3])

	opsTeam := fake.active("ops-team")
	require.Len(t, opsTeam, 1)
	for i, call := range fake.calls[3:] {
		assert.Equalf(t, "Bearer "+opsTeam[0].Secret, fake.bearers[i+3], "%s is made as Ops Team", call)
	}
	assert.Contains(t, fake.calls, "POST /service-accounts sdk")

	// The console's control-plane preset, and the three modules the dataset
	// also writes: without them the first entitlement group would be refused.
	assert.ElementsMatch(t, []string{
		"write:instances",
		"write:licenses",
		"write:customers",
		"write:deployment_zones",
		"write:releases",
		"write:components",
		"write:organizations",
		"write:tokens",
		"write:entitlements",
		"write:feature_flags",
		"write:metadata_fields",
	}, opsTeam[0].Scopes)
}

// TestSeed_TakesOverTheServiceAccountsAResetLeftBehind seeds an organization
// a second time, as after a Reset, which cannot delete service accounts. Seed
// takes both accounts over instead of failing on their slugs, and leaves each
// with one active token: the earlier one is revoked so a fresh one can have
// its name.
func TestSeed_TakesOverTheServiceAccountsAResetLeftBehind(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)
	client := newSDKClient(t, server.URL)

	entities, err := Seed(callerContext(), client)
	require.NoError(t, err)
	require.NoError(t, Reset(callerContext(), client, entities))
	fake.calls, fake.bearers, fake.bodies = nil, nil, nil

	_, err = Seed(callerContext(), client)
	require.NoError(t, err)

	for _, account := range []string{"ops-team", "sdk"} {
		require.Lenf(t, fake.tokens[account], 2, "%s has had two tokens", account)
		assert.Truef(t, fake.tokens[account][0].Revoked, "%s's first token is revoked", account)
		assert.Equalf(t, fake.tokens[account][1:], fake.active(account), "%s keeps only its fresh token", account)
	}

	// The second run is made as the fresh Ops Team token, from its first call
	// after the takeover.
	afterTakeover := indexOf(t, fake.calls, "POST /service-accounts/ops-team/tokens") + 1
	for i, call := range fake.calls[afterTakeover:] {
		assert.Equalf(t, "Bearer "+fake.active("ops-team")[0].Secret, fake.bearers[afterTakeover+i], "%s is made as Ops Team", call)
	}
}

// TestSeed_FailsWhenOpsTeamIsRefusedForAnyOtherReason keeps the takeover to a
// taken slug. Any other 409 -- an organization out of service accounts
// answers one -- stops the seed before it creates anything as the caller.
func TestSeed_FailsWhenOpsTeamIsRefusedForAnyOtherReason(t *testing.T) {
	fake := newFakeKaiten(t)
	fake.fail["POST /service-accounts ops-team"] = http.StatusConflict
	server := fake.server()
	t.Cleanup(server.Close)

	_, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.ErrorContains(t, err, `create service account "ops-team"`)
	assert.Equal(t, []string{"GET /billing/capabilities", "POST /service-accounts ops-team"}, fake.calls)
}

// TestDeploymentZonesAreProductionWithDedicatedAsMetadata keeps a zone's type
// to the environment classes the console labels -- `shared` and `dedicated`
// once sat there -- and every key a zone's metadata sets to a field the seed
// declares for deployment zones, since kaiten validates one against the other.
func TestDeploymentZonesAreProductionWithDedicatedAsMetadata(t *testing.T) {
	declared := make(map[string]bool)
	for _, field := range metadataFieldDefs {
		if field.ResourceType == deploymentZoneMetadataResourceType {
			declared[field.Key] = true
		}
	}

	var dedicated []string
	for _, zone := range deploymentZoneDefs {
		assert.Containsf(t, []string{"production", "staging", "development"}, zone.Type, "zone %q", zone.Slug)
		for key := range zone.metadata() {
			assert.Truef(t, declared[key], "zone %q sets undeclared metadata %q", zone.Slug, key)
		}
		if zone.Dedicated {
			dedicated = append(dedicated, zone.Slug)
		}
	}
	assert.Equal(t, []string{zoneSlugSakuraDedicated}, dedicated)
}

func TestReset_DeletesInstancesBeforeTheLicensesAndCustomersTheyReference(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	entities := Entities{
		EntitlementGroupSlugs: groupSlugs(),
		EntitlementSlugs:      entitlementSlugs(),
		LicenseSlugs:          licenseSlugs(),
		DeploymentZoneSlugs:   deploymentZoneSlugs(),
		ComponentSlugs:        componentSlugs(),
		ReleaseSlugs:          releaseSlugs(),
		MetadataFieldIDs:      []string{"id-environment"},
		CustomerSlugs:         customerSlugs(),
		InstanceSlugs:         instanceSlugs(),
		FeatureFlagSlugs:      featureFlagSlugs(),
		ServiceAccountSlug:    "sdk",
	}

	require.NoError(t, Reset(callerContext(), newSDKClient(t, server.URL), entities))

	requireBefore(t, fake.calls, "DELETE /instances/sakura-tokyo-prod", "DELETE /licenses/premium/entitlements/menu-items")
	requireBefore(t, fake.calls, "DELETE /licenses/premium/entitlements/menu-items", "DELETE /licenses/premium")
	requireBefore(t, fake.calls, "DELETE /licenses/premium-v3", "DELETE /licenses/premium-v2")
	requireBefore(t, fake.calls, "DELETE /licenses/premium-v2", "DELETE /licenses/premium")
	requireBefore(t, fake.calls, "DELETE /licenses/premium", "DELETE /entitlements/menu-items")
	requireBefore(t, fake.calls, "DELETE /entitlements/menu-items", "DELETE /entitlement-groups/delivery")
	requireBefore(t, fake.calls, "DELETE /instances/sakura-tokyo-prod", "DELETE /customers/sakura-tokyo")

	// Removing the demo is the caller's act, and is recorded as theirs.
	for i, call := range fake.calls {
		assert.Equalf(t, callerBearer, fake.bearers[i], "%s is made as the caller", call)
	}
}

// TestSeed_GivesEachLicenseFamilyItsVersions pins the catalogue's three shapes:
// later versions name their family and take its derived slug, the archived
// version is created published and withdrawn only once the instance pinned to
// it exists, and an instance that names no version gets what its family
// resolves to -- Premium's default v2, not its newer draft.
func TestSeed_GivesEachLicenseFamilyItsVersions(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	entities, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.NoError(t, err)

	assert.Equal(t, []string{"starter", "standard", "standard-v2", "premium", "premium-v2", "premium-v3"}, entities.LicenseSlugs)

	standardV2 := fake.body("POST /licenses standard-v2")
	assert.Equal(t, "standard", standardV2["familySlug"])
	assert.NotContains(t, standardV2, "slug")
	assert.Equal(t, "Standard v2", standardV2["versionName"])

	assert.Equal(t, "PUBLISHED", fake.body("POST /licenses premium")["lifecycleState"], "an archived version starts on sale")
	assert.Equal(t, "DRAFT", fake.body("POST /licenses premium-v3")["lifecycleState"])
	for slug, isDefault := range map[string]bool{
		"starter": true, "standard": true, "standard-v2": false,
		"premium": false, "premium-v2": true, "premium-v3": false,
	} {
		assert.Equalf(t, isDefault, fake.body("POST /licenses " + slug)["isDefault"], "%s isDefault", slug)
	}

	for instance, license := range map[string]string{
		"sakura-tokyo-prod":    "id-premium-v2",
		"sakura-tokyo-demo":    "id-starter",
		"ninja-osaka-prod":     "id-starter",
		"ninja-osaka-delivery": "id-standard-v2",
		"demo-restaurant-prod": "id-standard",
		"kappa-kyoto-prod":     "id-premium",
	} {
		assert.Equalf(t, license, fake.body("POST /instances " + instance)["licenseId"], "%s is pinned to", instance)
	}

	requireBefore(t, fake.calls, "POST /instances kappa-kyoto-prod", "POST /licenses/premium/archive")
	requireBefore(t, fake.calls, "POST /licenses/premium/archive", "POST /instances/sakura-tokyo-prod/entitlements/menu-items/usage")
	assert.Equal(t, 1, fake.count("POST /licenses/premium/archive"))
	requireBefore(t, fake.calls, "POST /instances ninja-osaka-prod", "POST /instances ninja-osaka-delivery")
}

// TestSeed_GrantsEveryVersionWithItsAllowance pins what each version grants:
// its family's grants with its own overrides on top, every numeric grant with
// the allowance its license gives -- Starter hard, Standard 10 %, Premium 20 %,
// unlimited locations -1 -- and the BOOLEAN and CONFIG ones with none.
func TestSeed_GrantsEveryVersionWithItsAllowance(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	_, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.NoError(t, err)

	grants := map[string]map[string]any{}
	total := 0
	for i, call := range fake.calls {
		license, ok := strings.CutPrefix(call, "POST /licenses/")
		if !ok || !strings.HasSuffix(license, "/entitlements") {
			continue
		}
		license = strings.TrimSuffix(license, "/entitlements")
		grants[license+" "+fake.bodies[i]["entitlementSlug"].(string)] = fake.bodies[i]
		total++
	}
	// Through this port: Tables per Location is left out, the SDK unable to
	// say it counts per resource (TestSeed_LeavesOutWhatThePublicSDKCannotExpress).
	assert.Equal(t, 41, total, "six versions, seven grants each, but Premium v3, which withholds its drivers")
	assert.NotContains(t, grants, "premium-v3 delivery-drivers", "Premium v3's drivers are its cell to decide")

	numeric := func(value float64) map[string]any { return map[string]any{"type": "number", "value": value} }
	for grant, want := range map[string]struct {
		value   map[string]any
		percent float64
	}{
		"starter menu-items":               {numeric(5), 0},
		"standard monthly-orders":          {numeric(100), 10},
		"standard-v2 delivery-drivers":     {numeric(5), 10},
		"premium delivery-drivers":         {numeric(5), 20},
		"premium-v2 delivery-drivers":      {numeric(10), 20},
		"premium-v3 menu-items":            {numeric(100), 20},
		"premium-v2 locations":             {numeric(-1), -1},
		"starter monthly-reservations":     {numeric(50), 0},
		"standard-v2 monthly-reservations": {numeric(300), 10},
		"premium-v3 monthly-reservations":  {numeric(3000), 20},
	} {
		require.Containsf(t, grants, grant, "grant %s", grant)
		assert.Equalf(t, want.value, grants[grant]["value"], "%s value", grant)
		assert.Equalf(t, want.percent, grants[grant]["limitCapExceededOveragePercent"], "%s allowance", grant)
	}

	assert.Equal(t, map[string]any{"type": "boolean", "value": false}, grants["standard delivery-tracking"]["value"], "Standard v1 overrides courier tracking")
	assert.Equal(t, map[string]any{"type": "boolean", "value": true}, grants["standard-v2 delivery-tracking"]["value"])
	for _, grant := range []string{"starter delivery-tracking", "premium-v2 support-tier"} {
		assert.NotContainsf(t, grants[grant], "limitCapExceededOveragePercent", "%s has no allowance", grant)
	}
}

// TestSeed_WritesTheLicenseMatrixNotesAfterTheGrants pins the notes the
// License matrix shows: written as Ops Team, version by version, once every
// grant exists -- a grant decides its cell, so the one cell to decide must be
// one no grant fills -- and with Premium v3 left a draft, since a version with a
// cell to decide cannot be published.
func TestSeed_WritesTheLicenseMatrixNotesAfterTheGrants(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	core := newSDKClient(t, server.URL)
	written := map[string][]CellNote{}
	core.UpdateLicenseEntitlementNotes = func(ctx context.Context, license string, notes []CellNote) error {
		p, _ := principal.FromContext(ctx)
		opsTeam := fake.active("ops-team")
		require.Len(t, opsTeam, 1)
		assert.Equal(t, opsTeam[0].Secret, p.Token, "notes are written as Ops Team")
		fake.calls = append(fake.calls, "NOTES "+license)
		written[license] = notes
		return nil
	}

	_, err := Seed(callerContext(), core)
	require.NoError(t, err)

	assert.Equal(t, map[string][]CellNote{
		"starter":    {{EntitlementSlug: "locations", Note: licenseDefs[0].Versions[0].Notes[0].Note}},
		"standard":   {{EntitlementSlug: "delivery-tracking", Note: licenseDefs[1].Versions[0].Notes[0].Note}},
		"premium-v2": {{EntitlementSlug: "delivery-drivers", Note: licenseDefs[2].Versions[1].Notes[0].Note}},
		"premium-v3": {
			{EntitlementSlug: "menu-items", Note: licenseDefs[2].Versions[2].Notes[0].Note},
			{EntitlementSlug: "delivery-drivers", Note: licenseDefs[2].Versions[2].Notes[1].Note, ToDecide: true},
		},
	}, written)
	for _, license := range []string{"starter", "standard", "premium-v2", "premium-v3"} {
		requireBefore(t, fake.calls, "POST /licenses/premium-v3/entitlements", "NOTES "+license)
	}
	assert.Empty(t, fake.callsWith("premium-v3/publish"), "Premium v3 stays a draft")
}

// TestSeed_WritesNoNoteThroughThePublicSDK keeps the SDK-backed port honest: no
// SDK maps the note operation, so that port has none, and the rest of the
// dataset is seeded without the notes rather than failing.
func TestSeed_WritesNoNoteThroughThePublicSDK(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	core := newSDKClient(t, server.URL)
	require.Nil(t, core.UpdateLicenseEntitlementNotes)
	_, err := Seed(callerContext(), core)
	require.NoError(t, err)
	assert.Empty(t, fake.callsWith("entitlement-notes"))
}

// TestLicenseNotesFollowTheMatrixRules checks the notes against the rules the
// API enforces, as the OSS profile's data test does, so a change that breaks
// one fails here rather than in a hosted seed: a note names a known
// entitlement once per version with a trimmed text within the bound, and "to
// decide" sits on a draft beside no grant -- the dataset's only one, on Premium
// v3. A version withholds a grant only as a draft no instance runs on.
func TestLicenseNotesFollowTheMatrixRules(t *testing.T) {
	known := map[string]bool{}
	for _, e := range entitlementDefs {
		known[e.Slug] = true
	}

	var toDecide []string
	texts, onPublished := 0, 0
	for _, l := range licenseDefs {
		for vi, version := range l.Versions {
			slug := l.versionSlug(vi)
			grants := versionGrants(l, vi)
			if len(version.Withholds) > 0 {
				assert.Equalf(t, sdk.LicenseLifecycleDraft, version.LifecycleState, "%s withholds a grant", slug)
				assert.Falsef(t, pinnedToVersion(l.Name, vi), "%s withholds a grant an instance runs on", slug)
			}
			seen := map[string]bool{}
			for _, note := range version.Notes {
				require.Truef(t, known[note.EntitlementSlug], "%s has a note on unknown entitlement %q", slug, note.EntitlementSlug)
				require.Falsef(t, seen[note.EntitlementSlug], "%s has two notes on %q", slug, note.EntitlementSlug)
				seen[note.EntitlementSlug] = true
				require.NotEmptyf(t, note.Note, "%s %s", slug, note.EntitlementSlug)
				require.Equalf(t, strings.TrimSpace(note.Note), note.Note, "%s %s is stored trimmed", slug, note.EntitlementSlug)
				require.LessOrEqualf(t, len([]rune(note.Note)), 500, "%s %s", slug, note.EntitlementSlug)

				if note.ToDecide {
					require.Equalf(t, sdk.LicenseLifecycleDraft, version.LifecycleState, "%s %s: only a draft has cells to decide", slug, note.EntitlementSlug)
					require.NotContainsf(t, grants, note.EntitlementSlug, "%s %s: a grant decides its cell", slug, note.EntitlementSlug)
					toDecide = append(toDecide, slug+" "+note.EntitlementSlug)
					continue
				}
				texts++
				if version.LifecycleState == sdk.LicenseLifecyclePublished {
					onPublished++
				}
			}
		}
	}
	assert.Equal(t, []string{"premium-v3 delivery-drivers"}, toDecide)
	assert.Equal(t, 4, texts)
	assert.Equal(t, 3, onPublished)
}

// shapedWrite is one write of the in-process port's shaped operations, as a
// test records it.
type shapedWrite struct {
	Slug  string
	Input sdk.EntitlementInput
	Shape EntitlementShape
}

// withInProcessShapes gives an SDK-backed port the operations only the
// in-process one has, recording each call among the fake's own -- "SHAPED
// {slug}" and "RESOURCE {instance}/{entitlement}/{key} {value}" -- with the
// bearer it was made with, so that order and author read as for any other.
func withInProcessShapes(t *testing.T, fake *fakeKaiten, core Core) (Core, *[]shapedWrite) {
	t.Helper()
	var shaped []shapedWrite
	note := func(ctx context.Context, call string) {
		p, _ := principal.FromContext(ctx)
		fake.calls = append(fake.calls, call)
		fake.bearers = append(fake.bearers, "Bearer "+p.Token)
		fake.bodies = append(fake.bodies, nil)
	}
	core.CreateShapedEntitlement = func(ctx context.Context, in sdk.EntitlementInput, shape EntitlementShape) error {
		note(ctx, "SHAPED "+*in.Slug)
		fake.entitlements[*in.Slug] = true
		shaped = append(shaped, shapedWrite{Slug: *in.Slug, Input: in, Shape: shape})
		return nil
	}
	core.UpdateShapedEntitlement = func(_ context.Context, slug string, _ sdk.EntitlementInput, _ EntitlementShape) error {
		t.Fatalf("nothing to take over: %s", slug)
		return nil
	}
	core.ReportResourceUsage = func(ctx context.Context, instance, entitlement, resource string, in sdk.UsageReportInput) error {
		assert.Equal(t, sdk.Append, in.Behavior)
		note(ctx, fmt.Sprintf("RESOURCE %s/%s/%s %v", instance, entitlement, resource, in.Value))
		return nil
	}
	return core, &shaped
}

// TestSeed_CreatesTheCombinedAndPerResourceEntitlementsInProcess pins what a
// port that reaches Core in process writes: Monthly Activity combined, summing
// orders and half the reservations, created after both; Tables per Location
// counting per resource, granted by every version, its usage replayed resource
// by resource once the instances exist; all as Ops Team. Nothing grants the
// combined one or reports on it.
func TestSeed_CreatesTheCombinedAndPerResourceEntitlementsInProcess(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)
	core, shaped := withInProcessShapes(t, fake, newSDKClient(t, server.URL))

	_, err := Seed(callerContext(), core)
	require.NoError(t, err)

	require.Len(t, *shaped, 2)
	activity, tables := (*shaped)[0], (*shaped)[1]
	assert.Equal(t, "monthly-activity", activity.Slug)
	assert.Equal(t, EntitlementShape{Sources: []EntitlementSource{
		{EntitlementSlug: "monthly-orders", Weight: "1"},
		{EntitlementSlug: "monthly-reservations", Weight: "0.5"},
	}}, activity.Shape)
	assert.Equal(t, aggregationSum, *activity.Input.AggregationMethod)
	assert.Equal(t, resetMonthly, *activity.Input.ResetPeriod)
	assert.Equal(t, resetCalendar, *activity.Input.ResetAnchor)
	assert.True(t, *activity.Input.UserFacing)
	assert.Nil(t, activity.Input.WarningThresholdPercent, "a combined entitlement has no warning threshold")
	assert.Equal(t, "tables-per-location", tables.Slug)
	assert.Equal(t, EntitlementShape{PerResource: true}, tables.Shape)
	assert.Equal(t, aggregationLatest, *tables.Input.AggregationMethod)
	assert.Nil(t, tables.Input.ResetPeriod, "a lifetime counter")
	assert.Zero(t, fake.count("POST /entitlements monthly-activity"), "never a plain NUMBER in its place")
	assert.Zero(t, fake.count("POST /entitlements tables-per-location"), "never a plain NUMBER in its place")
	requireBefore(t, fake.calls, "POST /entitlements monthly-orders", "SHAPED monthly-activity")
	requireBefore(t, fake.calls, "POST /entitlements monthly-reservations", "SHAPED monthly-activity")

	granted := map[string]int{}
	for i, call := range fake.calls {
		if strings.HasPrefix(call, "POST /licenses/") && strings.HasSuffix(call, "/entitlements") {
			granted[fake.bodies[i]["entitlementSlug"].(string)]++
		}
	}
	assert.Equal(t, 6, granted["tables-per-location"], "every version grants it")
	assert.Equal(t, 6, granted["monthly-reservations"], "every version grants it")
	assert.Zero(t, granted["monthly-activity"], "a combined entitlement is granted by no License")
	assert.Empty(t, fake.callsWith("monthly-activity/usage"), "nor reported on")

	opsTeam := fake.active("ops-team")
	require.Len(t, opsTeam, 1)
	reports := 0
	for _, c := range customerDefs {
		for _, inst := range c.Instances {
			for _, resource := range inst.ResourceUsageValues["tables-per-location"] {
				prefix := "RESOURCE " + inst.Slug + "/tables-per-location/" + resource.Key + " "
				calls := fake.callsWith(prefix)
				require.Lenf(t, calls, int(resource.EventCount), "%s reports", prefix)
				assert.Equalf(t, prefix+fmt.Sprint(resource.Value), calls[len(calls)-1], "%s ends at its value", prefix)
				requireBefore(t, fake.calls, "POST /instances "+inst.Slug, calls[0])
				reports += int(resource.EventCount)
			}
		}
	}
	assert.Equal(t, 34, reports)
	for i, call := range fake.calls {
		if strings.HasPrefix(call, "SHAPED ") || strings.HasPrefix(call, "RESOURCE ") {
			assert.Equalf(t, "Bearer "+opsTeam[0].Secret, fake.bearers[i], "%s is made as Ops Team", call)
		}
	}
}

// TestSeed_LeavesOutWhatThePublicSDKCannotExpress keeps the SDK-backed port
// honest: the pinned SDK can say neither a combined entitlement nor one that
// counts per resource, so that port creates neither -- no plain NUMBER in their
// place -- grants and reports nothing on them, and seeds the rest, Monthly
// Reservations included.
func TestSeed_LeavesOutWhatThePublicSDKCannotExpress(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	core := newSDKClient(t, server.URL)
	require.Nil(t, core.CreateShapedEntitlement)
	require.Nil(t, core.UpdateShapedEntitlement)
	require.Nil(t, core.ReportResourceUsage)
	_, err := Seed(callerContext(), core)
	require.NoError(t, err)

	assert.Empty(t, fake.callsWith("monthly-activity"))
	assert.Empty(t, fake.callsWith("tables-per-location"))
	for i, call := range fake.calls {
		if strings.HasSuffix(call, "/entitlements") && fake.bodies[i] != nil {
			assert.NotEqualf(t, "tables-per-location", fake.bodies[i]["entitlementSlug"], "%s grants what this port did not create", call)
		}
	}
	reservations := fake.body("POST /entitlements monthly-reservations")
	assert.Equal(t, "MONTH", reservations["resetPeriod"])
	assert.Equal(t, "CALENDAR", reservations["resetAnchor"])
	assert.Equal(t, "SUM", reservations["aggregationMethod"])
}

// TestCombinedAndPerResourceEntitlementsFollowTheAPIRules checks the dataset
// against the rules create-entitlement and the resource route keep, as the OSS
// profile's data tests do, so a change that breaks one fails here rather than
// in a hosted seed: the combined entitlement sums two or more summable NUMBER
// sources on its own window, none of them combined or per resource, and is
// granted and reported on nowhere; the per-resource one is metered by no price;
// every instance has one table counter per location, under a key the API
// takes, within what its License grants and one at the limit; and every
// instance that reports orders reports reservations within its allowance.
func TestCombinedAndPerResourceEntitlementsFollowTheAPIRules(t *testing.T) {
	bySlug := map[string]entitlementDef{}
	for _, e := range entitlementDefs {
		bySlug[e.Slug] = e
	}

	var combined, perResource []string
	for _, e := range entitlementDefs {
		if e.Shape.PerResource {
			perResource = append(perResource, e.Slug)
			assert.Equal(t, numberEntitlementType, e.Type, e.Slug)
			assert.Empty(t, e.Shape.Sources, "%s: a combined entitlement counts per instance", e.Slug)
			for _, l := range licenseDefs {
				for _, version := range l.Versions {
					for _, price := range version.Prices {
						assert.NotEqualf(t, e.Slug, deref(price.MeteredEntitlementSlug), "a price of %s meters %s", l.Name, e.Slug)
					}
				}
			}
		}
		if len(e.Shape.Sources) == 0 {
			continue
		}
		combined = append(combined, e.Slug)
		assert.Equal(t, numberEntitlementType, e.Type, e.Slug)
		assert.Equal(t, aggregationSum, *e.AggregationMethod, e.Slug)
		assert.GreaterOrEqual(t, len(e.Shape.Sources), 2, e.Slug)
		seen := map[string]bool{}
		for _, source := range e.Shape.Sources {
			assert.Falsef(t, seen[source.EntitlementSlug], "%s names %s twice", e.Slug, source.EntitlementSlug)
			seen[source.EntitlementSlug] = true
			assert.Regexp(t, `^[0-9]{1,8}(\.[0-9]{1,10})?$`, source.Weight)
			src, ok := bySlug[source.EntitlementSlug]
			require.Truef(t, ok, "%s sums unknown %s", e.Slug, source.EntitlementSlug)
			assert.Equalf(t, numberEntitlementType, src.Type, "%s sums %s", e.Slug, src.Slug)
			assert.Truef(t, src.Shape.Plain(), "%s sums %s, combined or per resource", e.Slug, src.Slug)
			assert.Containsf(t, []sdk.EntitlementAggregationMethod{aggregationSum, "COUNT"}, *src.AggregationMethod, "%s sums %s", e.Slug, src.Slug)
			assert.Equalf(t, e.ResetPeriod, src.ResetPeriod, "%s and %s are on two windows", e.Slug, src.Slug)
			assert.Equalf(t, e.ResetAnchor, src.ResetAnchor, "%s and %s are on two windows", e.Slug, src.Slug)
		}
		for _, l := range licenseDefs {
			for vi := range l.Versions {
				assert.NotContainsf(t, versionGrants(l, vi), e.Slug, "%s grants %s", l.versionSlug(vi), e.Slug)
			}
		}
		assert.NotContains(t, usageEntitlementOrder, e.Slug)
		assert.NotContains(t, resourceUsageEntitlementOrder, e.Slug)
	}
	assert.Equal(t, []string{"monthly-activity"}, combined)
	assert.Equal(t, []string{"tables-per-location"}, perResource)
	assert.Equal(t, perResource, resourceUsageEntitlementOrder)

	keyPattern := regexp.MustCompile(`^[a-z0-9-]{1,128}$`)
	atLimit := 0
	for _, c := range customerDefs {
		for _, inst := range c.Instances {
			grants := instanceGrants(t, inst)
			for entSlug := range inst.UsageValues {
				assert.Truef(t, bySlug[entSlug].Shape.Plain(), "%s reports %s on its own route", inst.Slug, entSlug)
			}
			_, orders := inst.UsageValues["monthly-orders"]
			reservations, hasReservations := inst.UsageValues["monthly-reservations"]
			assert.Equalf(t, orders, hasReservations, "%s reports orders without reservations, or the reverse", inst.Slug)
			if hasReservations {
				grant := grants["monthly-reservations"]
				assert.LessOrEqualf(t, float64(reservations.Value), *grant.Value.Number*(1+float64(*grant.OveragePercent)/100), "%s reservations", inst.Slug)
			}

			resources := inst.ResourceUsageValues["tables-per-location"]
			assert.Lenf(t, resources, int(inst.UsageValues["locations"].Value), "%s: one table counter per location", inst.Slug)
			limit := *grants["tables-per-location"].Value.Number
			keys := map[string]bool{}
			for _, resource := range resources {
				assert.Regexpf(t, keyPattern, resource.Key, "%s: resource key", inst.Slug)
				assert.Falsef(t, keys[resource.Key], "%s has two counters for %s", inst.Slug, resource.Key)
				keys[resource.Key] = true
				assert.Positive(t, resource.EventCount)
				assert.LessOrEqualf(t, float64(resource.Value), limit, "%s %s", inst.Slug, resource.Key)
				if float64(resource.Value) == limit {
					atLimit++
				}
			}
		}
	}
	assert.Positive(t, atLimit, "one resource sits at its limit")
}

// instanceGrants is what the version inst runs on grants: the one it names, or
// the one its family resolves to -- its default, else its highest published.
func instanceGrants(t *testing.T, inst instanceDef) map[string]grantDef {
	t.Helper()
	for _, l := range licenseDefs {
		if l.Name != inst.LicenseName {
			continue
		}
		if inst.LicenseVersion > 0 {
			return versionGrants(l, inst.LicenseVersion-1)
		}
		resolved := -1
		for vi, version := range l.Versions {
			if version.IsDefault {
				return versionGrants(l, vi)
			}
			if version.LifecycleState == sdk.LicenseLifecyclePublished {
				resolved = vi
			}
		}
		require.GreaterOrEqualf(t, resolved, 0, "license %q serves no version", l.Name)
		return versionGrants(l, resolved)
	}
	t.Fatalf("instance %q names unknown license %q", inst.Slug, inst.LicenseName)
	return nil
}

// TestReset_DeletesTheCombinedEntitlementBeforeItsSources keeps a reset from
// stopping on an entitlement a combined one still sums, which kaiten refuses
// to delete: entitlements go newest first.
func TestReset_DeletesTheCombinedEntitlementBeforeItsSources(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)
	core, _ := withInProcessShapes(t, fake, newSDKClient(t, server.URL))

	entities, err := Seed(callerContext(), core)
	require.NoError(t, err)
	fake.calls, fake.bearers, fake.bodies = nil, nil, nil

	require.NoError(t, Reset(callerContext(), core, entities))
	requireBefore(t, fake.calls, "DELETE /entitlements/monthly-activity", "DELETE /entitlements/monthly-reservations")
	requireBefore(t, fake.calls, "DELETE /entitlements/monthly-activity", "DELETE /entitlements/monthly-orders")
	assert.Empty(t, fake.entitlements)
}

// TestSeed_CountsMonthlyOrdersPerCalendarMonth pins the periodic entitlements:
// monthly orders, and monthly reservations on the same window.
func TestSeed_CountsMonthlyOrdersPerCalendarMonth(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	_, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.NoError(t, err)

	for _, slug := range []string{"monthly-orders", "monthly-reservations"} {
		monthly := fake.body("POST /entitlements " + slug)
		assert.Equal(t, "MONTH", monthly["resetPeriod"], slug)
		assert.Equal(t, "CALENDAR", monthly["resetAnchor"], slug)
	}
	for _, slug := range []string{"menu-items", "delivery-drivers", "locations"} {
		assert.NotContainsf(t, fake.body("POST /entitlements "+slug), "resetPeriod", "%s is a lifetime counter", slug)
	}
}

// TestSeed_ReplaysEachCounterReportByReport pins the usage history: as many
// appends per counter as the dataset counts, since the API counts every report
// it folds in and a set would restart that count at one.
func TestSeed_ReplaysEachCounterReportByReport(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	_, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.NoError(t, err)

	reports := 0
	for _, c := range customerDefs {
		for _, inst := range c.Instances {
			for entSlug, entry := range inst.UsageValues {
				call := "POST /instances/" + inst.Slug + "/entitlements/" + entSlug + "/usage"
				assert.Equalf(t, int(entry.EventCount), fake.count(call), "%s/%s reports", inst.Slug, entSlug)
				reports += int(entry.EventCount)
			}
		}
	}
	assert.Equal(t, 1340, reports, "1,296, and 44 for the reservations, reported in daily batches")

	for i, call := range fake.calls {
		if strings.HasSuffix(call, "/usage") {
			assert.Equalf(t, "append", fake.bodies[i]["behavior"], "%s", call)
		}
	}
}

func TestUsageReports_LandOnTheValueWithoutOvershooting(t *testing.T) {
	latest, err := usageReports(aggregationLatest, usageEntry{Value: 42, EventCount: 12})
	require.NoError(t, err)
	require.Len(t, latest, 12)
	assert.InDelta(t, 42.0, latest[11], 0)
	for i, reading := range latest {
		assert.LessOrEqualf(t, reading, 42.0, "reading %d", i)
		if i > 0 {
			assert.GreaterOrEqualf(t, reading, latest[i-1], "reading %d never goes back down", i)
		}
	}

	for _, entry := range []usageEntry{{Value: 730, EventCount: 730}, {Value: 10, EventCount: 4}} {
		increments, err := usageReports(aggregationSum, entry)
		require.NoError(t, err)
		require.Len(t, increments, int(entry.EventCount))
		total := 0.0
		for _, increment := range increments {
			assert.GreaterOrEqual(t, increment, 0.0)
			total += increment
		}
		assert.InDeltaf(t, float64(entry.Value), total, 0, "%+v adds up to its value", entry)
	}

	_, err = usageReports(aggregationSum, usageEntry{Value: 3})
	require.Error(t, err, "a value no report produced")
	_, err = usageReports(sdk.EntitlementAggregationMethod("AVERAGE"), usageEntry{Value: 3, EventCount: 3})
	require.Error(t, err)
}

// TestFeatureFlagsTargetLicenseFamilies keeps license targeting on the family:
// a version slug is premium-v2 once a family has versions, so a rule on
// __kaiten.license.slug == 'premium' would miss every customer on v2.
func TestFeatureFlagsTargetLicenseFamilies(t *testing.T) {
	for _, flag := range featureFlagDefs {
		raw, err := json.Marshal(flag.Targetings)
		require.NoError(t, err)
		assert.NotContainsf(t, string(raw), "__kaiten.license.slug", "flag %s", flag.Slug)
	}
}

// betaListSchemaJSON is the schema every beta list is declared with, as the
// seeded beta's definition writes it.
const betaListSchemaJSON = `{"type":"array","items":{"type":"string","enum":["order-forecast"]},"uniqueItems":true}`

// TestSeed_DeclaresTheThreeBetaLists pins the three instance fields the
// seeded beta reads: their keys, labels and the one schema they share.
func TestSeed_DeclaresTheThreeBetaLists(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	_, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.NoError(t, err)

	for key, label := range map[string]string{
		"betaAccess": "Beta access",
		"betaOptIn":  "Beta opt-in",
		"betaOptOut": "Beta opt-out",
	} {
		body := fake.body("POST /metadata-fields " + key)
		assert.Equalf(t, "INSTANCE", body["resourceType"], "%s", key)
		assert.Equalf(t, label, body["label"], "%s", key)
		schema, err := json.Marshal(body["jsonSchema"])
		require.NoError(t, err)
		assert.JSONEqf(t, betaListSchemaJSON, string(schema), "%s", key)
	}
}

// TestSeed_EnrolsThreeInstancesInTheBeta pins the enrolments: each instance's
// metadata is its environment plus its beta lists, and no other instance
// carries any of the three keys. The fields are declared before the first
// instance carries one.
func TestSeed_EnrolsThreeInstancesInTheBeta(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	_, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.NoError(t, err)

	want := map[string]map[string]any{
		"sakura-tokyo-prod":    {"environment": "production", "betaAccess": []any{"order-forecast"}},
		"sakura-tokyo-demo":    {"environment": "demo"},
		"ninja-osaka-prod":     {"environment": "production", "betaOptIn": []any{"order-forecast"}},
		"ninja-osaka-delivery": {"environment": "staging"},
		"demo-restaurant-prod": {"environment": "demo", "betaAccess": []any{"order-forecast"}, "betaOptOut": []any{"order-forecast"}},
		"kappa-kyoto-prod":     {"environment": "production"},
	}
	require.ElementsMatch(t, instanceSlugs(), slices.Collect(maps.Keys(want)), "every instance is accounted for")
	for slug, metadata := range want {
		assert.Equalf(t, metadata, fake.body("POST /instances " + slug)["metadata"], "%s", slug)
	}

	for _, key := range []string{"betaAccess", "betaOptIn", "betaOptOut"} {
		requireBefore(t, fake.calls, "POST /metadata-fields "+key, "POST /instances sakura-tokyo-prod")
	}
}

// TestSeed_CreatesOrderForecastInPublicBeta pins the flag as the seeded beta
// defines it, its three rules in order -- the first that matches decides, so
// an opt-out wins over an invitation.
func TestSeed_CreatesOrderForecastInPublicBeta(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)

	_, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.NoError(t, err)

	body := fake.body("POST /feature-flags order-forecast")
	assert.Equal(t, "Order Forecast", body["name"])
	assert.Equal(t, "Forecasts tomorrow's orders from the last weeks.", body["description"])
	assert.Equal(t, "boolean", body["type"])
	assert.Equal(t, true, body["enabled"])
	assert.Equal(t, "order-forecast.evaluated", body["event_name"])
	assert.Equal(t, map[string]any{"stage": "public_beta"}, body["metadata"])
	assert.Equal(t, []any{
		map[string]any{"name": "on", "value": true, "description": "Order forecast is visible"},
		map[string]any{"name": "off", "value": false, "description": "Order forecast is hidden"},
	}, body["variants"])
	assert.Equal(t, map[string]any{"type": "basic", "value": "off"}, body["default_variant"])

	type rule struct{ Name, Variant, Rule string }
	var got []rule
	targetings, ok := body["targetings"].([]any)
	require.True(t, ok, "targetings is a list")
	for _, raw := range targetings {
		targeting, ok := raw.(map[string]any)
		require.True(t, ok)
		assert.Equal(t, "basic", targeting["type"])
		name, _ := targeting["name"].(string)
		variant, _ := targeting["variant"].(string)
		expr, _ := targeting["rule"].(string)
		got = append(got, rule{Name: name, Variant: variant, Rule: expr})
	}
	assert.Equal(t, []rule{
		{"Opted out", "off", "has(__kaiten.instance) && has(__kaiten.instance.metadata.betaOptOut) && 'order-forecast' in __kaiten.instance.metadata.betaOptOut"},
		{"Invited", "on", "has(__kaiten.instance) && has(__kaiten.instance.metadata.betaAccess) && 'order-forecast' in __kaiten.instance.metadata.betaAccess"},
		{"Opted in", "on", "has(__kaiten.instance) && has(__kaiten.instance.metadata.betaOptIn) && 'order-forecast' in __kaiten.instance.metadata.betaOptIn"},
	}, got)

	// The stage is order-forecast's own: the other flags keep an empty object.
	assert.Equal(t, map[string]any{}, fake.body("POST /feature-flags delivery-tracking-enabled")["metadata"])
}

// TestReset_LeavesNoTraceOfTheBeta resets a seeded organization: the flag is
// deleted, the three fields are archived, and the instances that carried the
// lists are deleted with them. Seeding again then declares the fields afresh
// and creates the flag again, with no conflict and nothing taken over.
func TestReset_LeavesNoTraceOfTheBeta(t *testing.T) {
	fake := newFakeKaiten(t)
	server := fake.server()
	t.Cleanup(server.Close)
	client := newSDKClient(t, server.URL)

	entities, err := Seed(callerContext(), client)
	require.NoError(t, err)
	require.NoError(t, Reset(callerContext(), client, entities))

	assert.False(t, fake.flags["order-forecast"], "order-forecast is deleted")
	for _, key := range []string{"environment", "betaAccess", "betaOptIn", "betaOptOut"} {
		assert.Nilf(t, fake.activeField("INSTANCE", key), "%s is archived", key)
	}
	for _, slug := range []string{"sakura-tokyo-prod", "ninja-osaka-prod", "demo-restaurant-prod"} {
		assert.Containsf(t, fake.calls, "DELETE /instances/"+slug, "%s and its metadata are deleted", slug)
	}

	fake.calls, fake.bearers, fake.bodies = nil, nil, nil
	again, err := Seed(callerContext(), client)
	require.NoError(t, err)
	assert.Equal(t, 1, fake.count("POST /feature-flags order-forecast"))
	assert.Empty(t, fake.callsWith("PUT /feature-flags/order-forecast"), "created afresh, not taken over")
	assert.Empty(t, fake.callsWith("PATCH /metadata-fields/"), "every field is declared afresh")
	require.Len(t, again.MetadataFieldIDs, len(metadataFieldDefs))
	for _, id := range again.MetadataFieldIDs {
		assert.NotContainsf(t, entities.MetadataFieldIDs, id, "%s is a new field, not an archived one", id)
	}

	// And reset again: nothing of either run is left active.
	require.NoError(t, Reset(callerContext(), client, again))
	for _, field := range fake.fields {
		assert.Truef(t, field.Archived, "%s (%s) is archived", field.Key, field.ID)
	}
	assert.False(t, fake.flags["order-forecast"])
}

// TestSeed_TakesOverABetaListAlreadyDeclared seeds an organization that has
// declared betaAccess itself: the seed takes the field over with its own
// label and schema instead of failing on the key, and Reset archives it with
// the rest.
func TestSeed_TakesOverABetaListAlreadyDeclared(t *testing.T) {
	fake := newFakeKaiten(t)
	existing := &fakeField{ID: "field-mine", ResourceType: "INSTANCE", Key: "betaAccess"}
	fake.fields = append(fake.fields, existing)
	server := fake.server()
	t.Cleanup(server.Close)
	client := newSDKClient(t, server.URL)

	entities, err := Seed(callerContext(), client)
	require.NoError(t, err)

	update := fake.body("PATCH /metadata-fields/field-mine")
	assert.Equal(t, "Beta access", update["label"])
	schema, err := json.Marshal(update["jsonSchema"])
	require.NoError(t, err)
	assert.JSONEq(t, betaListSchemaJSON, string(schema))
	assert.Contains(t, entities.MetadataFieldIDs, "field-mine")
	requireBefore(t, fake.calls, "PATCH /metadata-fields/field-mine", "POST /instances sakura-tokyo-prod")

	require.NoError(t, Reset(callerContext(), client, entities))
	assert.True(t, existing.Archived)
}

// TestSeed_WritesNoBillingCatalogueWithoutBilling is the guard's off side: a
// kaiten older than billing, and one with billing off, are seeded as before the
// catalogue existed, and Ops Team's token names no module they might not know.
func TestSeed_WritesNoBillingCatalogueWithoutBilling(t *testing.T) {
	for name, capabilities := range map[string]map[string]any{
		"kaiten older than billing": nil,
		"billing off":               {"enabled": false, "disabledReason": "DEPLOYMENT_DISABLED"},
	} {
		t.Run(name, func(t *testing.T) {
			fake := newFakeKaiten(t)
			fake.capabilities = capabilities
			server := fake.server()
			t.Cleanup(server.Close)

			entities, err := Seed(callerContext(), newSDKClient(t, server.URL))
			require.NoError(t, err)

			for _, part := range []string{"/prices", "/addon", "/vouchers", "PATCH /license-families"} {
				assert.Emptyf(t, fake.callsWith(part), "no %s call", part)
			}
			for _, slug := range licenseSlugs() {
				body := fake.body("POST /licenses " + slug)
				assert.NotContainsf(t, body, "pricingType", "%s is created as before", slug)
				assert.NotContainsf(t, body, "selfServeCtaUrl", "%s is created as before", slug)
			}
			assert.NotContains(t, fake.body("POST /entitlements monthly-orders"), "saleUnitSingular")

			opsTeam := fake.active("ops-team")
			require.Len(t, opsTeam, 1)
			assert.ElementsMatch(t, opsTeamAccount.Token.Scopes, opsTeam[0].Scopes)

			assert.Empty(t, entities.FallbackFamilySlugs)
			assert.Empty(t, entities.AddonSlugs)
			assert.Empty(t, entities.VoucherIDs)
		})
	}
}

// TestSeed_WritesTheBillingCatalogueWhenBillingIsOn pins the catalogue the OSS
// profile sells the dataset with, as the API receives it, and when each part
// is written: prices after the grants they meter and before Premium v1 is
// withdrawn, vouchers after the flag one of them grants.
func TestSeed_WritesTheBillingCatalogueWhenBillingIsOn(t *testing.T) {
	fake := newFakeKaiten(t)
	fake.billingOn()
	server := fake.server()
	t.Cleanup(server.Close)

	seededAt := time.Now()
	entities, err := Seed(callerContext(), newSDKClient(t, server.URL))
	require.NoError(t, err)

	opsTeam := fake.active("ops-team")
	require.Len(t, opsTeam, 1)
	assert.ElementsMatch(t, append(slices.Clone(opsTeamAccount.Token.Scopes), "write:addons", "write:vouchers"), opsTeam[0].Scopes)

	for slug, pricing := range map[string]string{
		"starter": "FREE", "standard": "PAID", "standard-v2": "PAID", "premium": "CUSTOM", "premium-v2": "CUSTOM", "premium-v3": "CUSTOM",
	} {
		body := fake.body("POST /licenses " + slug)
		assert.Equalf(t, pricing, body["pricingType"], "%s pricing type", slug)
		if pricing == "CUSTOM" {
			assert.Equalf(t, "https://kaiten-sushi.example/contact-sales", body["selfServeCtaUrl"], "%s call to action", slug)
		} else {
			assert.NotContainsf(t, body, "selfServeCtaUrl", "%s call to action", slug)
		}
	}
	monthlyOrders := fake.body("POST /entitlements monthly-orders")
	assert.Equal(t, []any{"order", "orders", 1.0}, []any{monthlyOrders["saleUnitSingular"], monthlyOrders["saleUnitPlural"], monthlyOrders["saleUnitFactor"]})

	prices := 0
	for slug, amounts := range map[string][]string{
		"starter": {"0"}, "standard": {"4900", "49000", "50"}, "standard-v2": {"4900", "49000", "50"},
		"premium": {"24000", "15"}, "premium-v2": {"290000", "29000", "15"}, "premium-v3": nil,
	} {
		var got []string
		for _, body := range fake.bodiesOf("POST /licenses/" + slug + "/prices") {
			got = append(got, body["unitAmountDecimal"].(string))
		}
		assert.Equalf(t, amounts, got, "%s prices, in euro cents", slug)
		prices += len(got)
	}
	assert.Equal(t, 12, prices)
	assert.Equal(t, map[string]any{
		"billingModel": "OVERAGE", "billingTiming": "ARREARS", "currency": "EUR", "unitAmountDecimal": "50",
		"meteredEntitlementSlug": "monthly-orders", "displayLabel": "Orders above the allowance", "displayOrder": 3.0,
	}, fake.bodiesOf("POST /licenses/standard/prices")[2])
	requireBefore(t, fake.calls, "POST /licenses/premium-v3/entitlements", "POST /licenses/starter/prices")
	requireBefore(t, fake.calls, "POST /licenses/premium/prices", "POST /licenses/premium/archive")

	assert.Equal(t, map[string]any{"isPublic": true}, fake.body("PATCH /license-families/starter"))
	for _, slug := range []string{"standard", "premium"} {
		assert.Equalf(t, map[string]any{"isPublic": true, "fallbackLicenseFamilySlug": "starter"}, fake.body("PATCH /license-families/"+slug), "%s settings", slug)
	}

	assert.Equal(t, []string{"POST /addons extra-delivery-drivers", "POST /addons priority-support"}, fake.callsWith("POST /addons "))
	assert.Equal(t, map[string]any{
		"billingModel": "FLAT_FEE", "billingTiming": "ADVANCE", "billingPeriod": "MONTHLY", "currency": "EUR",
		"unitAmountDecimal": "1900", "displayLabel": "Extra delivery drivers, monthly", "displayOrder": 1.0, "isDefault": true,
	}, fake.bodiesOf("POST /addons/extra-delivery-drivers/prices")[0])
	assert.Equal(t, 2, fake.count("POST /addons/priority-support/prices"))
	assert.Equal(t, map[string][]string{"extra-delivery-drivers": {"delivery-drivers"}, "priority-support": {"support-tier"}}, fake.addons)
	assert.Equal(t, []string{
		"PUT /addons/extra-delivery-drivers/compatible-license-families/standard",
		"PUT /addons/extra-delivery-drivers/compatible-license-families/premium",
		"PUT /addons/priority-support/compatible-license-families/premium",
	}, fake.callsWith("/compatible-license-families/"))
	assert.Equal(t, []string{"PATCH /addon-families/extra-delivery-drivers"}, fake.callsWith("PATCH /addon-families/"))

	assert.Equal(t, []string{
		"POST /vouchers WELCOME20", "POST /vouchers PEAK-SEASON", "POST /vouchers TRACKING-PILOT",
		"POST /vouchers NEW-LOCATION", "POST /vouchers SUMMER-FESTIVAL",
	}, fake.callsWith("POST /vouchers "))
	require.Len(t, entities.VoucherIDs, 5)
	for _, id := range entities.VoucherIDs {
		assert.Equalf(t, "ACTIVE", fake.vouchers[id].Status, "%s is published", fake.vouchers[id].Code)
	}
	peakSeason := fake.body("POST /vouchers PEAK-SEASON")
	assert.Equal(t, []any{"id-premium", "id-premium-v2"}, peakSeason["applicableLicenseIds"])
	assert.Equal(t, []any{map[string]any{"entitlementSlug": "monthly-orders", "modifierType": "ADD", "modifierValue": "200"}}, peakSeason["grants"])
	assert.Equal(t, []any{map[string]any{"flagSlug": "delivery-tracking-enabled", "variant": "on"}}, fake.body("POST /vouchers TRACKING-PILOT")["flagGrants"])
	assert.Equal(t, []any{}, fake.body("POST /vouchers SUMMER-FESTIVAL")["applicableLicenseIds"])
	expiresAt, err := time.Parse(time.RFC3339, fake.body("POST /vouchers SUMMER-FESTIVAL")["expiresAt"].(string))
	require.NoError(t, err)
	assert.WithinDuration(t, seededAt.Add(-7*24*time.Hour-time.Second), expiresAt, time.Minute, "a week before the seed, as before the dataset's today")
	requireBefore(t, fake.calls, "POST /feature-flags delivery-tracking-enabled", "POST /vouchers TRACKING-PILOT")

	assert.Equal(t, []string{"standard", "premium"}, entities.FallbackFamilySlugs)
	assert.Equal(t, []string{"extra-delivery-drivers", "priority-support"}, entities.AddonSlugs)
}

// TestReset_RemovesTheBillingCatalogueBeforeWhatItHolds resets a sandbox seeded
// with billing on a kaiten that deletes vouchers: everything goes, the
// catalogue before what it holds, and neither a second Reset nor the next Seed
// meets anything left over.
func TestReset_RemovesTheBillingCatalogueBeforeWhatItHolds(t *testing.T) {
	fake := newFakeKaiten(t)
	fake.billingOn()
	server := fake.server()
	t.Cleanup(server.Close)
	client := newSDKClient(t, server.URL)

	entities, err := Seed(callerContext(), client)
	require.NoError(t, err)
	peakSeason, _ := fake.voucherByCode("PEAK-SEASON")
	fake.calls, fake.bearers, fake.bodies = nil, nil, nil

	require.NoError(t, Reset(callerContext(), client, entities))

	assert.Empty(t, fake.vouchers)
	assert.Empty(t, fake.addons)
	assert.Empty(t, fake.entitlements)
	assert.Empty(t, fake.flags)
	requireBefore(t, fake.calls, "DELETE /vouchers/"+peakSeason, "DELETE /entitlements/monthly-orders")
	requireBefore(t, fake.calls, "DELETE /addons/extra-delivery-drivers/entitlements/delivery-drivers", "DELETE /addons/extra-delivery-drivers")
	requireBefore(t, fake.calls, "DELETE /addons/extra-delivery-drivers", "DELETE /entitlements/delivery-drivers")
	assert.Equal(t, map[string]any{"fallbackLicenseFamilySlug": ""}, fake.body("PATCH /license-families/standard"))
	requireBefore(t, fake.calls, "PATCH /license-families/premium", "DELETE /licenses/starter")
	// Each overage price is deprecated, so the grant it meters can go.
	assert.Len(t, fake.callsWith("/deprecate"), 4)
	assert.Equal(t, 2, fake.count("DELETE /licenses/standard/entitlements/monthly-orders"), "refused while metered, then removed")
	for i, call := range fake.calls {
		assert.Equalf(t, callerBearer, fake.bearers[i], "%s is made as the caller", call)
	}

	require.NoError(t, Reset(callerContext(), client, entities), "a second Reset goes past what is gone")

	fake.calls, fake.bearers, fake.bodies = nil, nil, nil
	_, err = Seed(callerContext(), client)
	require.NoError(t, err)
	assert.Empty(t, fake.callsWith("PUT /entitlements/"), "nothing to take over")
	assert.Empty(t, fake.callsWith("PUT /feature-flags/"), "nothing to take over")
	assert.Empty(t, fake.callsWith("/vouchers/lookup"))
	assert.Len(t, fake.callsWith("/publish"), 5)
}

// TestReset_KeepsWhatAnArchivedVoucherHolds covers the vouchers Reset cannot
// delete -- one redeemed once, every one on a kaiten before 26.10.8 -- and so
// archives. Each keeps its code, and its grants keep the entitlements and the
// flag they name: Reset leaves those, a second Reset too, and the next Seed
// takes them over, the voucher as it is, without failing.
func TestReset_KeepsWhatAnArchivedVoucherHolds(t *testing.T) {
	allCodes := []string{"WELCOME20", "PEAK-SEASON", "TRACKING-PILOT", "NEW-LOCATION", "SUMMER-FESTIVAL"}
	for name, tc := range map[string]struct {
		noVoucherDelete bool
		redeemed        []string
		archived        []string
		entitlements    []string
		flags           []string
	}{
		"a voucher redeemed once": {
			redeemed: []string{"PEAK-SEASON"}, archived: []string{"PEAK-SEASON"},
			entitlements: []string{"monthly-orders"},
		},
		"a kaiten before 26.10.8": {
			noVoucherDelete: true, archived: allCodes,
			entitlements: []string{"monthly-orders", "delivery-drivers"}, flags: []string{"delivery-tracking-enabled"},
		},
	} {
		t.Run(name, func(t *testing.T) {
			fake := newFakeKaiten(t)
			fake.billingOn()
			fake.noVoucherDelete = tc.noVoucherDelete
			server := fake.server()
			t.Cleanup(server.Close)
			client := newSDKClient(t, server.URL)

			entities, err := Seed(callerContext(), client)
			require.NoError(t, err)
			for _, code := range tc.redeemed {
				_, voucher := fake.voucherByCode(code)
				voucher.Redeemed = true
			}

			require.NoError(t, Reset(callerContext(), client, entities))
			var archived []string
			for _, voucher := range fake.vouchers {
				assert.Equalf(t, "ARCHIVED", voucher.Status, "%s", voucher.Code)
				archived = append(archived, voucher.Code)
			}
			assert.ElementsMatch(t, tc.archived, archived)
			assert.ElementsMatch(t, tc.entitlements, slices.Collect(maps.Keys(fake.entitlements)))
			assert.ElementsMatch(t, tc.flags, slices.Collect(maps.Keys(fake.flags)))
			require.NoError(t, Reset(callerContext(), client, entities), "a second Reset archives nothing twice")

			fake.calls, fake.bearers, fake.bodies = nil, nil, nil
			next, err := Seed(callerContext(), client)
			require.NoError(t, err)
			for _, slug := range tc.entitlements {
				assert.Equalf(t, 1, fake.count("PUT /entitlements/"+slug), "%s is taken over", slug)
			}
			for _, slug := range tc.flags {
				assert.Equalf(t, 1, fake.count("PUT /feature-flags/"+slug), "%s is taken over", slug)
			}
			require.Len(t, next.VoucherIDs, 5)
			for _, code := range tc.archived {
				id, voucher := fake.voucherByCode(code)
				assert.Equalf(t, "ARCHIVED", voucher.Status, "%s is kept as it is", code)
				assert.Containsf(t, next.VoucherIDs, id, "%s is the next Reset's to try again", code)
				assert.Zerof(t, fake.count("POST /vouchers/"+id+"/publish"), "%s is not published again", code)
			}
			assert.Len(t, fake.callsWith("/publish"), len(allCodes)-len(tc.archived))
		})
	}
}

// indexOf returns the index of the last occurrence of call in got.
func indexOf(t *testing.T, got []string, call string) int {
	t.Helper()

	idx := -1
	for i, c := range got {
		if c == call {
			idx = i
		}
	}
	require.GreaterOrEqualf(t, idx, 0, "expected call %q, got %v", call, got)
	return idx
}

// requireBefore fails the test unless both calls appear in got, with before
// appearing at an earlier index than after.
func requireBefore(t *testing.T, got []string, before, after string) {
	t.Helper()

	beforeIdx, afterIdx := -1, -1
	for i, call := range got {
		if call == before {
			beforeIdx = i
		}
		if call == after {
			afterIdx = i
		}
	}
	require.GreaterOrEqualf(t, beforeIdx, 0, "expected call %q, got %v", before, got)
	require.GreaterOrEqualf(t, afterIdx, 0, "expected call %q, got %v", after, got)
	require.Lessf(t, beforeIdx, afterIdx, "expected %q before %q, got %v", before, after, got)
}
