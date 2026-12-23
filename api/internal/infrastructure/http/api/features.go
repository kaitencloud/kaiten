package api

import (
	"github.com/danielgtaylor/huma/v2"

	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/changefeaturestage"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/createfeature"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/deletefeature"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/getfeature"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/linkfeaturetoentitlement"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/linkfeaturetoflag"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/linkfeaturetorelease"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeaturehistory"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeaturelinkedentitlements"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeaturelinkedflags"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeaturelinkedreleases"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeatures"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/unlinkfeaturefromentitlement"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/unlinkfeaturefromflag"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/unlinkfeaturefromrelease"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/updatefeature"
)

// registerFeatures publishes the features module's operations and the webhook
// contracts its writes emit.
func registerFeatures(core huma.API, app kaiten.Features) {
	listfeatures.RegisterEndpoint(core, app)
	createfeature.RegisterEndpoint(core, app)
	getfeature.RegisterEndpoint(core, app)
	updatefeature.RegisterEndpoint(core, app)
	deletefeature.RegisterEndpoint(core, app)
	changefeaturestage.RegisterEndpoint(core, app)
	listfeaturehistory.RegisterEndpoint(core, app)
	linkfeaturetoflag.RegisterEndpoint(core, app)
	unlinkfeaturefromflag.RegisterEndpoint(core, app)
	listfeaturelinkedflags.RegisterEndpoint(core, app)
	linkfeaturetoentitlement.RegisterEndpoint(core, app)
	unlinkfeaturefromentitlement.RegisterEndpoint(core, app)
	listfeaturelinkedentitlements.RegisterEndpoint(core, app)
	linkfeaturetorelease.RegisterEndpoint(core, app)
	unlinkfeaturefromrelease.RegisterEndpoint(core, app)
	listfeaturelinkedreleases.RegisterEndpoint(core, app)
	catalogue.RegisterWebhooks(core)
}
