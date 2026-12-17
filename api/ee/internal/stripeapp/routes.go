package stripeapp

import (
	"bytes"
	"encoding/json"
	"net/http"

	"github.com/gofiber/fiber/v3"

	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// maxField bounds the code and the state a request carries: Stripe's codes
// and Kaiten's states are a few dozen characters.
const maxField = 512

// Register adds the two operations to Core's tenant group, /api, after its
// authentication (server.Dependencies.RegisterTenantRoutes). Each resolves
// its caller, and the facade checks the scope of a connector settings write.
// They are Cloud edition routes: out of the public OpenAPI, as every EE
// route is.
func (c *Connector) Register(router fiber.Router) {
	router.Post("/connectors/:connectorName/oauth/authorization", c.handleAuthorize)
	router.Post("/connectors/:connectorName/oauth/exchange", c.handleExchange)
}

type authorizeBody struct {
	Livemode *bool `json:"livemode"`
}

type exchangeBody struct {
	Code  string `json:"code"`
	State string `json:"state"`
}

func (c *Connector) handleAuthorize(ctx fiber.Ctx) error {
	cl, err := caller.Organization(ctx.Context())
	if err != nil {
		return err
	}
	var body authorizeBody
	if decode(ctx.Body(), &body) != nil || body.Livemode == nil {
		return kaitenerrors.Validation(opAuthorize+".InvalidPayload", "the body is {\"livemode\": true or false}")
	}
	out, err := c.Authorize(ctx.Context(), cl, ctx.Params("connectorName"), *body.Livemode)
	if err != nil {
		return err
	}
	ctx.Set(fiber.HeaderCacheControl, "no-store")
	return ctx.Status(http.StatusCreated).JSON(out)
}

func (c *Connector) handleExchange(ctx fiber.Ctx) error {
	cl, err := caller.Organization(ctx.Context())
	if err != nil {
		return err
	}
	var body exchangeBody
	if decode(ctx.Body(), &body) != nil || body.Code == "" || body.State == "" || len(body.Code) > maxField || len(body.State) > maxField {
		return kaitenerrors.Validation(opExchange+".InvalidPayload", "the body is {\"code\": …, \"state\": …}, as Stripe's redirect carried them")
	}
	state, err := c.Exchange(ctx.Context(), cl, ctx.Params("connectorName"), body.Code, body.State)
	if err != nil {
		return err
	}
	ctx.Set(fiber.HeaderCacheControl, "no-store")
	return ctx.Status(http.StatusOK).JSON(state)
}

// decode reads a JSON body strictly: an unknown member is refused.
func decode(raw []byte, into any) error {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	return decoder.Decode(into)
}
