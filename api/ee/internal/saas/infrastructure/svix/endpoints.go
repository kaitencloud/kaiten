package svix

import (
	"context"
	"errors"

	svixsdk "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"
)

// EndpointPageSize is how many endpoints ListAllEndpoints asks Svix for at a
// time: the most Svix lists in one answer. It refuses a larger limit with a
// 422, and lists 50 when none is sent.
const EndpointPageSize uint64 = 250

// MaxEndpointPages bounds ListAllEndpoints: ten thousand endpoints, far more
// than an organization configures. The bound is there so a listing that never
// says it is done cannot keep a request reading pages for ever.
const MaxEndpointPages = 40

// ErrTooManyEndpoints is what ListAllEndpoints returns when it has read
// MaxEndpointPages pages and Svix still has more. Its text holds no figure on
// purpose: IsNotFound and MapError classify by the text, and a count could
// read as a status.
var ErrTooManyEndpoints = errors.New("the svix application has more endpoints than one listing reads")

// ListAllEndpoints returns every endpoint of the application, in the order
// Svix lists them: newest first.
//
// Svix lists a page at a time and a single call returns the first page only,
// so reading one page shows an application with more endpoints as if it had
// no others. This reads pages until Svix says the listing is done.
//
// A failed call returns the SDK's error as it is, so the caller classifies it
// with Status, IsNotFound or MapError as it would the error of a single call.
// The endpoints read before the failure are not returned: part of the list is
// never passed off as all of it. The same holds for ErrTooManyEndpoints.
func ListAllEndpoints(ctx context.Context, client *svixsdk.Svix, appID string) ([]models.EndpointOut, error) {
	var (
		endpoints []models.EndpointOut
		iterator  *string
	)
	for range MaxEndpointPages {
		page, err := client.Endpoint.List(ctx, appID, &svixsdk.EndpointListOptions{
			Limit:    new(EndpointPageSize),
			Iterator: iterator,
		})
		if err != nil {
			return nil, err
		}
		endpoints = append(endpoints, page.Data...)
		// Done is what ends the listing: Svix returns an iterator with every
		// page that holds an endpoint, the last one included.
		if page.Done || page.Iterator == nil {
			return endpoints, nil
		}
		iterator = page.Iterator
	}
	return nil, ErrTooManyEndpoints
}
