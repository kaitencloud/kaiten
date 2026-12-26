package svix

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"sync/atomic"
	"testing"
	"time"

	apperrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	svixsdk "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/svix/svixtest"
)

const endpointsAppID = "app_endpoints"

// givenEndpoints is a Svix application holding count endpoints, ep_0000 the
// first it lists.
func givenEndpoints(t *testing.T, count int) (*svixtest.Server, []string) {
	t.Helper()

	fake := svixtest.New(t, endpointsAppID)
	ids := make([]string, 0, count)
	for i := range count {
		id := fmt.Sprintf("ep_%04d", i)
		fake.AddEndpoint(models.EndpointOut{Id: id, Url: "https://example.com/" + id})
		ids = append(ids, id)
	}
	return fake, ids
}

func endpointIDs(endpoints []models.EndpointOut) []string {
	ids := make([]string, 0, len(endpoints))
	for _, endpoint := range endpoints {
		ids = append(ids, endpoint.Id)
	}
	return ids
}

// Every endpoint comes back, once and in Svix's order, whatever the number of
// pages they take, and a page is asked for only when Svix said another follows:
// a page that holds exactly the rest costs no second request.
func TestListAllEndpoints(t *testing.T) {
	t.Parallel()

	pageSize := int(EndpointPageSize)
	tests := []struct {
		name          string
		endpoints     int
		wantIterators []string // the iterator each request carried, "" for none
	}{
		{name: "no endpoint", endpoints: 0, wantIterators: []string{""}},
		{name: "one endpoint", endpoints: 1, wantIterators: []string{""}},
		{name: "more than Svix lists by default, less than a page", endpoints: svixtest.PageSize + 1, wantIterators: []string{""}},
		{name: "one endpoint short of a page", endpoints: pageSize - 1, wantIterators: []string{""}},
		{name: "exactly one page", endpoints: pageSize, wantIterators: []string{""}},
		{name: "one endpoint more than a page", endpoints: pageSize + 1, wantIterators: []string{"", "ep_0249"}},
		{name: "exactly two pages", endpoints: 2 * pageSize, wantIterators: []string{"", "ep_0249"}},
		{name: "several pages", endpoints: 2*pageSize + 1, wantIterators: []string{"", "ep_0249", "ep_0499"}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			fake, ids := givenEndpoints(t, tt.endpoints)

			endpoints, err := ListAllEndpoints(context.Background(), fake.Client(), endpointsAppID)

			require.NoError(t, err)
			assert.Equal(t, ids, endpointIDs(endpoints))

			var iterators []string
			for _, request := range fake.Requests() {
				assert.Equal(t, "GET /endpoint", request.String())
				assert.Equal(t, strconv.FormatUint(EndpointPageSize, 10), request.Query.Get("limit"))
				iterators = append(iterators, request.Query.Get("iterator"))
			}
			assert.Equal(t, tt.wantIterators, iterators)
		})
	}
}

// The page size asked for is one Svix serves: a larger one is refused, and
// would fail every listing.
func TestEndpointPageSizeIsOneSvixServes(t *testing.T) {
	t.Parallel()

	assert.LessOrEqual(t, EndpointPageSize, uint64(svixtest.MaxPageSize))
}

// A failed page fails the listing, with the SDK's own error and without
// the endpoints already read: the caller must not take them for the whole
// list.
func TestListAllEndpoints_APageThatFails(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name         string
		served       int
		status       int
		wantRequests int
	}{
		{name: "the first page", served: 0, status: http.StatusNotFound, wantRequests: 1},
		{name: "the second page", served: 1, status: http.StatusInternalServerError, wantRequests: 2},
		{name: "the second page, Svix over its rate", served: 1, status: http.StatusTooManyRequests, wantRequests: 2},
		{name: "the third page", served: 2, status: http.StatusBadGateway, wantRequests: 3},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			fake, _ := givenEndpoints(t, 2*int(EndpointPageSize)+1)
			fake.ForceAfter("GET /endpoint", tt.served, tt.status, "")

			endpoints, err := ListAllEndpoints(context.Background(), fake.Client(), endpointsAppID)

			require.Error(t, err)
			assert.Nil(t, endpoints)
			assert.Equal(t, tt.status, Status(err))
			assert.Len(t, fake.Requests(), tt.wantRequests, "no page is asked for after the one that failed")
		})
	}
}

// endlessEndpoints is a Svix that answers every listing with one endpoint and
// says more follow, and counts the pages it served.
func endlessEndpoints(t *testing.T, withIterator bool) (*svixsdk.Svix, *atomic.Int64) {
	t.Helper()

	var served atomic.Int64
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		id := fmt.Sprintf("ep_%04d", served.Add(1))
		page := models.ListResponseEndpointOut{Data: []models.EndpointOut{{Id: id, Url: "https://example.com/" + id}}}
		if withIterator {
			page.Iterator = &id
		}
		w.Header().Set("Content-Type", "application/json")
		assert.NoError(t, json.NewEncoder(w).Encode(page))
	}))
	t.Cleanup(server.Close)

	serverURL, err := url.Parse(server.URL)
	require.NoError(t, err)
	client, err := svixsdk.New("testsk_fake", &svixsdk.SvixOptions{ServerUrl: serverURL, RetrySchedule: &[]time.Duration{}})
	require.NoError(t, err)
	return client, &served
}

// A listing that never says it is done is stopped after MaxEndpointPages
// pages, with an error rather than the endpoints read so far.
func TestListAllEndpoints_StopsAListingThatNeverEnds(t *testing.T) {
	t.Parallel()

	client, served := endlessEndpoints(t, true)

	endpoints, err := ListAllEndpoints(context.Background(), client, endpointsAppID)

	require.ErrorIs(t, err, ErrTooManyEndpoints)
	assert.Nil(t, endpoints)
	assert.EqualValues(t, MaxEndpointPages, served.Load())
	assert.False(t, IsNotFound(err), "the error must not read as a missing application")
	assert.True(t, apperrors.Is(MapError(err), apperrors.KindInternal))
}

// A page with no iterator leaves nothing to ask the next one with: the listing
// ends there, with what was read.
func TestListAllEndpoints_EndsOnAPageWithNoIterator(t *testing.T) {
	t.Parallel()

	client, served := endlessEndpoints(t, false)

	endpoints, err := ListAllEndpoints(context.Background(), client, endpointsAppID)

	require.NoError(t, err)
	assert.Equal(t, []string{"ep_0001"}, endpointIDs(endpoints))
	assert.EqualValues(t, 1, served.Load())
}
