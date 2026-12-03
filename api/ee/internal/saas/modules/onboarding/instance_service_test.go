package onboarding

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The slug the fleet creates the instance under, and the slug onboarding
// renames it to. Both are literals here rather than derived values: the whole
// service is about moving from one to the other, so neither may be computed by
// the test the same way the code computes it.
const (
	placeholderSlug = "pending-acme-placeholder"
	derivedSlug     = "8f1d1a3e-2c4b-4f6a-8d9e-0b1c2d3e4f50"
)

// trackedInstanceJSON is one instance as kaiten's Core API returns it, with
// every field the PUT body replaces populated with a distinct value. The rename
// has to give all of them back byte for byte, so a zero value anywhere here
// would hide the field that got cleared.
const trackedInstanceJSON = `{
  "id": "` + testInstanceID + `",
  "slug": "` + placeholderSlug + `",
  "name": "Acme",
  "description": "Acme's production instance",
  "customerId": "cust-42",
  "customerSlug": "acme",
  "licenseId": "lic-7",
  "licenseSlug": "trial",
  "deploymentZoneId": "zone-eu-1",
  "deploymentZoneSlug": "kaiten",
  "startLicenseDate": "2026-08-01T00:00:00Z",
  "endLicenseDate": "2027-08-01T00:00:00Z",
  "status": "HEALTHY",
  "lifecycleStage": "ACTIVE",
  "metadata": {"owner": "owner@acme.test", "demo": true, "organizationId": "org_2abcXYZ"},
  "createdBy": {"id": "usr-1", "name": "Owner"},
  "updatedBy": {"id": "usr-1", "name": "Owner"}
}`

// renamedBody is the PUT body the rename must send: the fetched instance
// verbatim, minus the fields the body does not publish, plus the one field it
// exists to change.
const renamedBody = `{
  "name": "Acme",
  "description": "Acme's production instance",
  "customerId": "cust-42",
  "licenseId": "lic-7",
  "deploymentZoneId": "zone-eu-1",
  "startLicenseDate": "2026-08-01T00:00:00Z",
  "endLicenseDate": "2027-08-01T00:00:00Z",
  "metadata": {"owner": "owner@acme.test", "demo": true, "organizationId": "org_2abcXYZ"},
  "slug": "` + derivedSlug + `"
}`

// tokenFile writes a credential to a temp file and returns its path, the way
// the bootstrap Job writes one into a mounted Secret.
func tokenFile(t *testing.T, token string) string {
	t.Helper()

	path := filepath.Join(t.TempDir(), "service-token")
	require.NoError(t, os.WriteFile(path, []byte(token), 0o600))

	return path
}

// coreStub is kaiten's Core API reduced to the two operations this service
// performs: GET /instances/{slug} and PUT /instances/{slug}.
//
// It holds instances BY SLUG rather than replaying canned responses in order,
// because the get-first dance is a function of exactly that state — which slug
// currently resolves, and to which instance — and a stub that answered by
// sequence could not tell a converged redelivery from a first delivery.
//
// Every request is recorded: the methods, the paths and the body are runtime
// contracts that sdk-go hand-builds, so none of the three would fail at compile
// time here either.
type coreStub struct {
	// bySlug is Core's state: the raw JSON each slug answers with. A slug
	// absent from the map is a 404, which is what both lookups branch on.
	bySlug map[string]string

	// getStatus overrides the answer for one slug with a failure status, for
	// the refusals that are not "no such instance".
	getStatus map[string]int

	// putStatus is the answer to the rename. Zero means 204 No Content, which
	// is what kaiten actually returns.
	putStatus int

	// listStatus overrides GET /instances with a failure status. Unset, the
	// list is every distinct instance in bySlug, in one page -- the same state
	// the by-slug lookups answer from, so the two can never disagree.
	listStatus int

	requests []recordedRequest
}

type recordedRequest struct {
	method string
	path   string
	auth   string
	body   string
}

func (s *coreStub) server(t *testing.T) *httptest.Server {
	t.Helper()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)

		s.requests = append(s.requests, recordedRequest{
			method: r.Method,
			path:   r.URL.Path,
			auth:   r.Header.Get("Authorization"),
			body:   string(body),
		})

		slug := path.Base(r.URL.Path)

		if r.Method == http.MethodPut {
			s.writeStatus(t, w, s.putStatus, http.StatusNoContent)
			return
		}

		if slug == "instances" {
			if s.listStatus != 0 {
				s.writeStatus(t, w, s.listStatus, s.listStatus)
				return
			}

			items := []json.RawMessage{}
			seen := map[string]bool{}
			for _, raw := range s.bySlug {
				if !seen[raw] {
					seen[raw] = true
					items = append(items, json.RawMessage(raw))
				}
			}
			page, err := json.Marshal(map[string]any{"items": items, "hasMore": false})
			require.NoError(t, err)

			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(page)
			return
		}

		if status, overridden := s.getStatus[slug]; overridden {
			s.writeStatus(t, w, status, status)
			return
		}

		instance, found := s.bySlug[slug]
		if !found {
			s.writeStatus(t, w, http.StatusNotFound, http.StatusNotFound)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(instance))
	}))
	t.Cleanup(srv.Close)

	return srv
}

// writeStatus answers status (or fallback when status is unset) with an RFC 9457
// problem body. The body is always valid JSON because sdk-go's generated parser
// unmarshals any json-typed error response before the SDK ever builds its
// *sdk.Error, so an unparseable body would fail the call for the wrong reason.
func (s *coreStub) writeStatus(t *testing.T, w http.ResponseWriter, status, fallback int) {
	t.Helper()

	if status == 0 {
		status = fallback
	}

	problem, err := json.Marshal(map[string]any{"title": http.StatusText(status), "detail": "from the stub"})
	require.NoError(t, err)

	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	_, _ = w.Write(problem)
}

// gets returns the recorded lookups, puts the recorded writes. Split because
// almost every assertion below is about one or the other: how many reads it took
// and, above all, whether a write happened at all.
func (s *coreStub) gets() []recordedRequest {
	return s.filter(http.MethodGet)
}

func (s *coreStub) puts() []recordedRequest {
	return s.filter(http.MethodPut)
}

func (s *coreStub) filter(method string) []recordedRequest {
	var matching []recordedRequest
	for _, request := range s.requests {
		if request.method == method {
			matching = append(matching, request)
		}
	}

	return matching
}

func trackedInstance() instance {
	return instance{ID: testInstanceID, Slug: placeholderSlug, Name: "Acme"}
}

// The happy path: the derived slug resolves to nothing, the payload's slug
// resolves to this instance, and the write is that instance given back verbatim
// with one field changed.
func TestRenameInstanceConvergesTheInstanceOntoItsDerivedSlug(t *testing.T) {
	stub := &coreStub{bySlug: map[string]string{placeholderSlug: trackedInstanceJSON}}
	srv := stub.server(t)

	service := newInstanceService(srv.URL+"/api", tokenFile(t, "ksh_onboarding"))

	require.NoError(t, service.renameInstance(t.Context(), trackedInstance(), derivedSlug))

	// Two reads, in this order: is it already there, and is the thing under the
	// payload's slug really the instance being onboarded.
	gets := stub.gets()
	require.Len(t, gets, 2)
	assert.Equal(t, "/api/instances/"+derivedSlug, gets[0].path)
	assert.Equal(t, "/api/instances/"+placeholderSlug, gets[1].path)

	puts := stub.puts()
	require.Len(t, puts, 1)
	// Addressed by the slug being changed -- the endpoint has no other key --
	// and carrying every field the full replace would otherwise clear.
	assert.Equal(t, "/api/instances/"+placeholderSlug, puts[0].path)
	assert.Equal(t, "Bearer ksh_onboarding", puts[0].auth)
	assert.JSONEq(t, renamedBody, puts[0].body)
}

// The preserved fields, named one at a time. JSONEq above already covers them,
// but it fails as a single opaque diff: this is the test that says WHICH field
// a full replace dropped, and metadata is first because losing it costs the
// tenant its owner invitation and its sandbox status.
func TestRenameInstancePreservesEveryFieldTheFullReplaceWouldClear(t *testing.T) {
	stub := &coreStub{bySlug: map[string]string{placeholderSlug: trackedInstanceJSON}}
	srv := stub.server(t)

	service := newInstanceService(srv.URL+"/api", tokenFile(t, "ksh_onboarding"))

	require.NoError(t, service.renameInstance(t.Context(), trackedInstance(), derivedSlug))

	puts := stub.puts()
	require.Len(t, puts, 1)

	var sent map[string]any
	require.NoError(t, json.Unmarshal([]byte(puts[0].body), &sent))

	metadata, ok := sent["metadata"].(map[string]any)
	require.True(t, ok, "metadata must survive the rename: onboarding's own next step reads owner off it, and the demo gate reads demo")
	assert.Equal(t, "owner@acme.test", metadata["owner"])
	assert.Equal(t, true, metadata["demo"])

	assert.Equal(t, "Acme", sent["name"])
	assert.Equal(t, "Acme's production instance", sent["description"])
	assert.Equal(t, "cust-42", sent["customerId"])
	assert.Equal(t, "lic-7", sent["licenseId"])
	assert.Equal(t, "zone-eu-1", sent["deploymentZoneId"])
	assert.Equal(t, "2026-08-01T00:00:00Z", sent["startLicenseDate"])
	assert.Equal(t, "2027-08-01T00:00:00Z", sent["endLicenseDate"])

	// The deployment facts ride in metadata now, and `platform` must not be sent
	// at all: kaiten merged the two blobs and its request bodies refuse unknown
	// properties, so a rename still carrying one answers 422 rather than having
	// the field ignored. That is what stopped every onboarding at the rename.
	assert.Equal(t, "org_2abcXYZ", metadata["organizationId"])
	assert.NotContains(t, sent, "platform")

	assert.Equal(t, derivedSlug, sent["slug"], "the slug is the one field this write exists to change")
}

// The redelivery, at this level: the derived slug already answers with this very
// instance, so there is nothing left to do and — because the endpoint is a full
// replace rather than an upsert — nothing that may be written anyway.
func TestRenameInstanceSkipsTheWriteWhenAlreadyConverged(t *testing.T) {
	converged := `{"id":"` + testInstanceID + `","slug":"` + derivedSlug + `","name":"Acme","metadata":{"owner":"owner@acme.test"}}`

	stub := &coreStub{bySlug: map[string]string{derivedSlug: converged}}
	srv := stub.server(t)

	service := newInstanceService(srv.URL+"/api", tokenFile(t, "ksh_onboarding"))

	require.NoError(t, service.renameInstance(t.Context(), trackedInstance(), derivedSlug))

	gets := stub.gets()
	require.Len(t, gets, 1, "the first lookup answers the whole question, so the payload's slug is never looked up")
	assert.Equal(t, "/api/instances/"+derivedSlug, gets[0].path)
	assert.Empty(t, stub.puts(), "an already-converged instance must not be rewritten: the write is a full replace, so re-sending it can only lose fields")
}

// The metering slug is the name every metered write in a tenant is attributed
// to. An instance holding it that is not this one is another customer's, and
// overwriting it would silently re-point their usage.
func TestRenameInstanceRefusesAForeignInstanceUnderTheDerivedSlug(t *testing.T) {
	foreign := `{"id":"other-instance","slug":"` + derivedSlug + `","name":"Someone Else"}`

	stub := &coreStub{bySlug: map[string]string{
		derivedSlug:     foreign,
		placeholderSlug: trackedInstanceJSON,
	}}
	srv := stub.server(t)

	service := newInstanceService(srv.URL+"/api", tokenFile(t, "ksh_onboarding"))

	err := service.renameInstance(t.Context(), trackedInstance(), derivedSlug)

	require.ErrorIs(t, err, ErrForeignInstance)
	// Both ids, because either one could be the mistake and neither is
	// recoverable from the other.
	assert.Contains(t, err.Error(), "other-instance")
	assert.Contains(t, err.Error(), testInstanceID)
	assert.Empty(t, stub.puts())
	assert.Len(t, stub.gets(), 1, "a foreign holder is decided on the first lookup; there is nothing the second could add")
}

// The same refusal one step later: the payload's slug is a claimable name too,
// and the payload is as old as the delivery that carried it.
func TestRenameInstanceRefusesAForeignInstanceUnderThePayloadSlug(t *testing.T) {
	foreign := `{"id":"other-instance","slug":"` + placeholderSlug + `","name":"Someone Else"}`

	stub := &coreStub{bySlug: map[string]string{placeholderSlug: foreign}}
	srv := stub.server(t)

	service := newInstanceService(srv.URL+"/api", tokenFile(t, "ksh_onboarding"))

	err := service.renameInstance(t.Context(), trackedInstance(), derivedSlug)

	require.ErrorIs(t, err, ErrForeignInstance)
	assert.Contains(t, err.Error(), "other-instance")
	assert.Contains(t, err.Error(), testInstanceID)
	assert.Empty(t, stub.puts())
}

// Neither slug resolves, so this module has lost the instance: it was renamed
// out from under the delivery. Every retry of a fixed payload fails the same
// way, so the message names the reconcile that would be the way out.
func TestRenameInstanceFailsWhenNeitherSlugResolves(t *testing.T) {
	stub := &coreStub{bySlug: map[string]string{}}
	srv := stub.server(t)

	service := newInstanceService(srv.URL+"/api", tokenFile(t, "ksh_onboarding"))

	err := service.renameInstance(t.Context(), trackedInstance(), derivedSlug)

	require.Error(t, err)
	assert.Contains(t, err.Error(), "answers to neither")
	assert.Contains(t, err.Error(), "reconcile")
	assert.Len(t, stub.gets(), 2)
	assert.Empty(t, stub.puts())
}

// A 409 on the write is another instance having taken the derived slug between
// the lookup and the write. Nothing this process can resolve: the derived slug
// is a function of the Clerk organization id, so there is no second value to
// try.
func TestRenameInstanceFailsOnASlugConflict(t *testing.T) {
	stub := &coreStub{
		bySlug:    map[string]string{placeholderSlug: trackedInstanceJSON},
		putStatus: http.StatusConflict,
	}
	srv := stub.server(t)

	service := newInstanceService(srv.URL+"/api", tokenFile(t, "ksh_onboarding"))

	err := service.renameInstance(t.Context(), trackedInstance(), derivedSlug)

	require.ErrorIs(t, err, ErrForeignInstance)
	assert.Contains(t, err.Error(), "slug collision")
	assert.Len(t, stub.puts(), 1)
}

// Every other refusal on the write fails the call too, so the handler answers
// 5xx and Svix retries.
func TestRenameInstanceFailsOnEveryOtherWriteRefusal(t *testing.T) {
	for _, status := range []int{http.StatusNotFound, http.StatusUnauthorized, http.StatusUnprocessableEntity, http.StatusInternalServerError} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			stub := &coreStub{
				bySlug:    map[string]string{placeholderSlug: trackedInstanceJSON},
				putStatus: status,
			}
			srv := stub.server(t)

			service := newInstanceService(srv.URL+"/api", tokenFile(t, "ksh_onboarding"))

			err := service.renameInstance(t.Context(), trackedInstance(), derivedSlug)

			require.Error(t, err)
			assert.Contains(t, err.Error(), "rename instance")
		})
	}
}

// A refused credential or an unreachable Core is not "no such instance". Reading
// one as the other would send the run into a write keyed on a slug whose current
// holder it never managed to see.
func TestRenameInstancePropagatesLookupFailuresThatAreNotNotFound(t *testing.T) {
	for _, status := range []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusUnprocessableEntity, http.StatusInternalServerError} {
		t.Run("derived slug "+http.StatusText(status), func(t *testing.T) {
			stub := &coreStub{
				bySlug:    map[string]string{placeholderSlug: trackedInstanceJSON},
				getStatus: map[string]int{derivedSlug: status},
			}
			srv := stub.server(t)

			service := newInstanceService(srv.URL+"/api", tokenFile(t, "ksh_onboarding"))

			err := service.renameInstance(t.Context(), trackedInstance(), derivedSlug)

			require.Error(t, err)
			assert.Contains(t, err.Error(), "look up instance by its derived slug")
			assert.Empty(t, stub.puts())
		})

		t.Run("payload slug "+http.StatusText(status), func(t *testing.T) {
			stub := &coreStub{
				bySlug:    map[string]string{},
				getStatus: map[string]int{placeholderSlug: status},
			}
			srv := stub.server(t)

			service := newInstanceService(srv.URL+"/api", tokenFile(t, "ksh_onboarding"))

			err := service.renameInstance(t.Context(), trackedInstance(), derivedSlug)

			require.Error(t, err)
			assert.Contains(t, err.Error(), "look up instance by the slug")
			assert.NotContains(t, err.Error(), "answers to neither",
				"only a 404 means the instance is gone; anything else is a failure to ask")
			assert.Empty(t, stub.puts())
		})
	}
}

// The four refusals that never reach the network. Each of them would otherwise
// be a call whose only possible outcome is a failure: an empty slug is a rename
// to nothing, a payload without a slug is a rename with no address, and a
// missing credential is a call that can only 401.
func TestRenameInstanceRefusesIncompleteInput(t *testing.T) {
	tests := []struct {
		name    string
		service *instanceService
		inst    instance
		slug    string
		wants   string
	}{
		{
			name:    "no instance id",
			service: newInstanceService("http://kaiten.invalid/api", tokenFile(t, "ksh_onboarding")),
			inst:    instance{ID: "  ", Slug: placeholderSlug},
			slug:    derivedSlug,
			wants:   "no id",
		},
		{
			name:    "empty derived slug",
			service: newInstanceService("http://kaiten.invalid/api", tokenFile(t, "ksh_onboarding")),
			inst:    trackedInstance(),
			slug:    "   ",
			wants:   "empty slug",
		},
		{
			name:    "no slug in the payload",
			service: newInstanceService("http://kaiten.invalid/api", tokenFile(t, "ksh_onboarding")),
			inst:    instance{ID: testInstanceID, Slug: "  "},
			slug:    derivedSlug,
			wants:   "carries no slug in the webhook payload",
		},
		{
			name:    "no credential configured",
			service: newInstanceService("http://kaiten.invalid/api", "  "),
			inst:    trackedInstance(),
			slug:    derivedSlug,
			wants:   "SAAS_API_ONBOARDING_KBK_TOKEN_FILE",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			err := test.service.renameInstance(t.Context(), test.inst, test.slug)

			require.Error(t, err)
			assert.Contains(t, err.Error(), test.wants)
		})
	}
}

// The credential is re-read per call, not captured at construction: it is a
// child of the platform credential, so rotating the parent cascade-revokes it
// and kbk-bootstrap mints a replacement into the same file.
func TestRenameInstanceRereadsTheCredential(t *testing.T) {
	converged := `{"id":"` + testInstanceID + `","slug":"` + derivedSlug + `","name":"Acme"}`

	stub := &coreStub{bySlug: map[string]string{derivedSlug: converged}}
	srv := stub.server(t)

	path := tokenFile(t, "ksh_first")
	service := newInstanceService(srv.URL+"/api", path)

	require.NoError(t, service.renameInstance(t.Context(), trackedInstance(), derivedSlug))
	require.NoError(t, os.WriteFile(path, []byte("ksh_rotated"), 0o600))
	require.NoError(t, service.renameInstance(t.Context(), trackedInstance(), derivedSlug))

	gets := stub.gets()
	require.Len(t, gets, 2)
	assert.Equal(t, "Bearer ksh_first", gets[0].auth)
	assert.Equal(t, "Bearer ksh_rotated", gets[1].auth)
}

func TestRenameInstanceFailsOnAMissingCredentialFile(t *testing.T) {
	service := newInstanceService("http://kaiten.invalid/api", filepath.Join(t.TempDir(), "absent"))

	err := service.renameInstance(t.Context(), trackedInstance(), derivedSlug)

	require.Error(t, err)
	assert.Contains(t, err.Error(), "read kbk credential")
}

// ── instanceStillExists ─────────────────────────────────────────────────────

// renamedInstanceJSON is the tracked instance after an earlier delivery moved
// it onto its derived slug: same id, and the payload's slug no longer answers.
var renamedInstanceJSON = strings.Replace(trackedInstanceJSON,
	`"slug": "`+placeholderSlug+`"`, `"slug": "`+derivedSlug+`"`, 1)

// otherInstanceJSON is a different instance that has since taken the payload's
// slug -- possible only after the tracked one was deleted.
var otherInstanceJSON = strings.Replace(trackedInstanceJSON,
	`"id": "`+testInstanceID+`"`, `"id": "someone-else-entirely"`, 1)

func listRequests(stub *coreStub) int {
	n := 0
	for _, request := range stub.gets() {
		if path.Base(request.path) == "instances" {
			n++
		}
	}

	return n
}

// Every first delivery takes this path: the payload's slug still answers with
// this instance, and nothing more is read.
func TestInstanceStillExistsAnswersFromThePayloadSlug(t *testing.T) {
	stub := &coreStub{bySlug: map[string]string{placeholderSlug: trackedInstanceJSON}}
	service := newInstanceService(stub.server(t).URL+"/api", tokenFile(t, "ksh_onboarding"))

	exists, err := service.instanceStillExists(t.Context(), trackedInstance())

	require.NoError(t, err)
	assert.True(t, exists)
	assert.Len(t, stub.gets(), 1)
	assert.Zero(t, listRequests(stub), "the list is the fallback, not the first read")
}

// A redelivery after a successful rename: the payload's slug is gone, the
// instance is not. Only the id connects the two.
func TestInstanceStillExistsFindsARenamedInstanceByID(t *testing.T) {
	stub := &coreStub{bySlug: map[string]string{derivedSlug: renamedInstanceJSON}}
	service := newInstanceService(stub.server(t).URL+"/api", tokenFile(t, "ksh_onboarding"))

	exists, err := service.instanceStillExists(t.Context(), trackedInstance())

	require.NoError(t, err)
	assert.True(t, exists, "a renamed instance is not a deleted one")
	assert.Equal(t, 1, listRequests(stub))
}

// The incident: no instance with this id under any slug.
func TestInstanceStillExistsReportsADeletedInstanceAsGone(t *testing.T) {
	stub := &coreStub{bySlug: map[string]string{"unrelated": otherInstanceJSON}}
	service := newInstanceService(stub.server(t).URL+"/api", tokenFile(t, "ksh_onboarding"))

	exists, err := service.instanceStillExists(t.Context(), trackedInstance())

	require.NoError(t, err)
	assert.False(t, exists)
}

// Deleted, and its slug since reused. The payload's slug answering is not proof
// of anything unless it answers with THIS id.
func TestInstanceStillExistsIsNotFooledByAReusedSlug(t *testing.T) {
	stub := &coreStub{bySlug: map[string]string{placeholderSlug: otherInstanceJSON}}
	service := newInstanceService(stub.server(t).URL+"/api", tokenFile(t, "ksh_onboarding"))

	exists, err := service.instanceStillExists(t.Context(), trackedInstance())

	require.NoError(t, err)
	assert.False(t, exists, "the slug belongs to someone else now; this instance is gone")
	assert.Equal(t, 1, listRequests(stub))
}

// The caller removes a tenant when this says false, so a failure to ask must
// never read as an answer.
func TestInstanceStillExistsFailsRatherThanGuessing(t *testing.T) {
	for name, stub := range map[string]*coreStub{
		"slug lookup refused": {bySlug: map[string]string{}, getStatus: map[string]int{placeholderSlug: http.StatusForbidden}},
		"list refused":        {bySlug: map[string]string{}, listStatus: http.StatusInternalServerError},
	} {
		t.Run(name, func(t *testing.T) {
			service := newInstanceService(stub.server(t).URL+"/api", tokenFile(t, "ksh_onboarding"))

			exists, err := service.instanceStillExists(t.Context(), trackedInstance())

			require.Error(t, err)
			assert.False(t, exists)
		})
	}
}

func TestInstanceStillExistsRefusesAnInstanceWithoutAnID(t *testing.T) {
	service := newInstanceService("http://core.invalid/api", tokenFile(t, "ksh_onboarding"))

	_, err := service.instanceStillExists(t.Context(), instance{Slug: placeholderSlug})

	require.Error(t, err)
}
