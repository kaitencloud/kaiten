package instances

import (
	"context"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	outboxdb "github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox/db"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/modules/audittrail/auditretention"
	auditdb "github.com/kaitencloud/kaiten/api/internal/modules/audittrail/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/audittrail/listforinstance"
	entitlementcatalogue "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/aihistory"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/billableusage"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/createinstance"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/createintegrations"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/deleteentitlementresource"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/deleteinstance"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/deleteintegrations"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/exportorganizationusagereports"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/exportusagereports"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/getaudittrails"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/getentitlementresourceusage"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/getentitlementsusagemetrics"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/getentitlementusagemetrics"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/getinstance"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/getinstances"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/getintegrations"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/listaiinferences"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/listaireservations"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/listentitlementresources"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/listorganizationaiinferences"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/listusagereports"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/patchinstance"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/refundaiinference"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/reportentitlementusagemetric"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/updateinstance"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/updateintegrations"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/usageledger"
	"github.com/kaitencloud/kaiten/api/internal/modules/metadatafields/validator"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
)

type UseCases struct {
	AIInferences                 listaiinferences.UseCase
	AIReservations               listaireservations.UseCase
	AIOrganizationInferences     *listorganizationaiinferences.UseCase
	CreateIntegration            *createintegrations.UseCase
	CreateInstance               *createinstance.UseCase
	DeleteIntegration            *deleteintegrations.UseCase
	DeleteInstance               *deleteinstance.UseCase
	GetInstance                  *getinstance.UseCase
	GetIntegration               *getintegrations.UseCase
	GetInstances                 *getinstances.UseCase
	PatchInstance                *patchinstance.UseCase
	UpdateInstance               *updateinstance.UseCase
	UpdateIntegration            *updateintegrations.UseCase
	ReportEntitlementUsageMetric *reportentitlementusagemetric.UseCase
	RefundAIInference            *refundaiinference.UseCase
	GetEntitlementUsageMetrics   *getentitlementusagemetrics.UseCase
	GetEntitlementsUsageMetrics  *getentitlementsusagemetrics.UseCase
	GetAuditTrails               *getaudittrails.UseCase

	// The resources of an entitlement that counts per resource: one counter each,
	// reported through ReportEntitlementUsageMetric, which runs both routes.
	GetEntitlementResourceUsage *getentitlementresourceusage.UseCase
	ListEntitlementResources    *listentitlementresources.UseCase
	DeleteEntitlementResource   *deleteentitlementresource.UseCase

	ListUsageReports               *listusagereports.UseCase
	ExportUsageReports             *exportusagereports.UseCase
	ExportOrganizationUsageReports *exportorganizationusagereports.UseCase

	// UsageLedger keeps the usage journal's partitions and retention. Nil without
	// a pool.
	UsageLedger *usageledger.Maintenance

	// BillableUsage is the usage journal as the billing module reads it.
	BillableUsage *billableusage.Source
}

func NewUseCases(svc services.Container) *UseCases {
	startAIMaintenance(svc)
	queries := db.New(svc.Pool)
	auditTrailPort := listforinstance.NewUseCase(auditdb.New(svc.Pool),
		auditretention.FromConfig(svc.EntitlementConfig, svc.Config.Retention))
	ledgerSettings := usageledger.SettingsFrom(svc.Config)
	retention := usageledger.NewRetention(svc.EntitlementConfig, svc.Config)
	useCases := &UseCases{
		BillableUsage:  billableusage.New(svc.Pool, svc.Uof, retention),
		AIInferences:   listaiinferences.UseCase{Reader: aihistory.Reader{AIPolicy: aiusage.Policy{Flags: svc.PlatformFlags}, User: svc.UserProvider, Queries: queries}},
		AIReservations: listaireservations.UseCase{Reader: aihistory.Reader{AIPolicy: aiusage.Policy{Flags: svc.PlatformFlags}, User: svc.UserProvider, Queries: queries}},
		AIOrganizationInferences: listorganizationaiinferences.NewUseCase(listorganizationaiinferences.Deps{
			AIPolicy:     aiusage.Policy{Flags: svc.PlatformFlags},
			UserProvider: svc.UserProvider,
			Queries:      queries,
		}),
		CreateIntegration: createintegrations.NewUseCase(createintegrations.Deps{
			UserProvider: svc.UserProvider,
			Queries:      queries,
		}),
		CreateInstance: createinstance.NewUseCase(createinstance.Deps{
			AIPolicy:             aiusage.Policy{Flags: svc.PlatformFlags},
			UserProvider:         svc.UserProvider,
			UsageReporter:        svc.UsageReporter,
			Uof:                  svc.Uof,
			MetadataFieldsLister: validator.NewLister(svc.Pool),
		}),
		DeleteIntegration: deleteintegrations.NewUseCase(deleteintegrations.Deps{
			UserProvider: svc.UserProvider,
			Queries:      queries,
		}),
		DeleteInstance: deleteinstance.NewUseCase(deleteinstance.Deps{
			UserProvider:  svc.UserProvider,
			Uof:           svc.Uof,
			UsageReporter: svc.UsageReporter,
		}),
		GetInstance: getinstance.NewUseCase(getinstance.Deps{
			UserProvider: svc.UserProvider,
			Queries:      queries,
		}),
		GetIntegration: getintegrations.NewUseCase(getintegrations.Deps{
			UserProvider: svc.UserProvider,
			Queries:      queries,
		}),
		GetInstances: getinstances.NewUseCase(getinstances.Deps{
			UserProvider: svc.UserProvider,
			Queries:      queries,
		}),
		// PATCH and PUT validate metadata inside their transaction, so their
		// lister follows it rather than taking a second connection: PATCH
		// holds the instance's row lock by then, and the writers queued
		// behind that lock each hold a connection of the pool.
		PatchInstance: patchinstance.NewUseCase(patchinstance.Deps{
			UserProvider:         svc.UserProvider,
			Uof:                  svc.Uof,
			MetadataFieldsLister: validator.NewLister(svc.Uof.Ambient()),
		}),
		UpdateInstance: updateinstance.NewUseCase(updateinstance.Deps{
			AIPolicy:             aiusage.Policy{Flags: svc.PlatformFlags},
			UserProvider:         svc.UserProvider,
			Uof:                  svc.Uof,
			MetadataFieldsLister: validator.NewLister(svc.Uof.Ambient()),
		}),
		UpdateIntegration: updateintegrations.NewUseCase(updateintegrations.Deps{
			UserProvider: svc.UserProvider,
			Queries:      queries,
		}),
		ReportEntitlementUsageMetric: reportentitlementusagemetric.NewUseCase(reportentitlementusagemetric.Deps{
			AIPolicy:            aiusage.Policy{Flags: svc.PlatformFlags},
			UserProvider:        svc.UserProvider,
			UsageReporter:       svc.UsageReporter,
			Uof:                 svc.Uof,
			MaxRolloverClosures: svc.Config.Usage.RolloverMaxClosures,
			IdempotencyWindow:   svc.Config.Usage.IdempotencyWindow,
			MaxResources:        svc.Config.Usage.MaxResources,
			ReservationTTL:      svc.Config.AIUsage.ReservationTTL,
			ReservationMaxTTL:   svc.Config.AIUsage.ReservationMaxTTL,
		}),
		GetEntitlementUsageMetrics: getentitlementusagemetrics.NewUseCase(getentitlementusagemetrics.Deps{
			AIPolicy:         aiusage.Policy{Flags: svc.PlatformFlags},
			UserProvider:     svc.UserProvider,
			Queries:          queries,
			UsageReporter:    svc.UsageReporter,
			OutboxRepository: outbox.NewOutboxRepository(outboxdb.New(svc.Pool)),
			Combined:         entitlementcatalogue.NewCombined(svc.Pool),
		}),
		GetEntitlementsUsageMetrics: getentitlementsusagemetrics.NewUseCase(getentitlementsusagemetrics.Deps{
			AIPolicy:      aiusage.Policy{Flags: svc.PlatformFlags},
			UserProvider:  svc.UserProvider,
			Queries:       queries,
			UsageReporter: svc.UsageReporter,
			Combined:      entitlementcatalogue.NewCombined(svc.Pool),
		}),
		GetEntitlementResourceUsage: getentitlementresourceusage.NewUseCase(getentitlementresourceusage.Deps{
			AIPolicy:         aiusage.Policy{Flags: svc.PlatformFlags},
			UserProvider:     svc.UserProvider,
			Queries:          queries,
			UsageReporter:    svc.UsageReporter,
			OutboxRepository: outbox.NewOutboxRepository(outboxdb.New(svc.Pool)),
		}),
		ListEntitlementResources: listentitlementresources.NewUseCase(listentitlementresources.Deps{
			AIPolicy:     aiusage.Policy{Flags: svc.PlatformFlags},
			UserProvider: svc.UserProvider,
			Queries:      queries,
		}),
		DeleteEntitlementResource: deleteentitlementresource.NewUseCase(deleteentitlementresource.Deps{
			AIPolicy:     aiusage.Policy{Flags: svc.PlatformFlags},
			UserProvider: svc.UserProvider,
			Uof:          svc.Uof,
		}),
		GetAuditTrails: getaudittrails.NewUseCase(getaudittrails.Deps{
			UserProvider:   svc.UserProvider,
			AuditTrailPort: auditTrailPort,
		}),
		ListUsageReports: listusagereports.NewUseCase(listusagereports.Deps{
			UserProvider: svc.UserProvider,
			DB:           svc.Pool,
			Retention:    retention,
		}),
		ExportUsageReports: exportusagereports.NewUseCase(exportusagereports.Deps{
			UserProvider: svc.UserProvider,
			DB:           svc.Pool,
			Retention:    retention,
		}),
		ExportOrganizationUsageReports: exportorganizationusagereports.NewUseCase(exportorganizationusagereports.Deps{
			UserProvider: svc.UserProvider,
			DB:           svc.Pool,
			Retention:    retention,
		}),
	}

	// A refund's counter movement is a report: it is handed the report use
	// case itself, the one writer of a counter.
	useCases.RefundAIInference = refundaiinference.NewUseCase(refundaiinference.Deps{
		AIPolicy:     aiusage.Policy{Flags: svc.PlatformFlags},
		UserProvider: svc.UserProvider,
		Uof:          svc.Uof,
		Reporter:     useCases.ReportEntitlementUsageMetric,
	})

	// Built with a pool so every replica can check partitions before it serves;
	// the daily pass only runs where background work does, like the other sweeps.
	if svc.Pool != nil {
		cfg := svc.Config.UsageLedger
		useCases.UsageLedger = usageledger.New(svc.Pool, svc.EntitlementConfig, usageledger.Config{
			ExternalPartitions: cfg.ExternalPartitions,
			Interval:           cfg.Maintenance.Interval,
			InitialDelay:       svc.Config.Retention.InitialDelay,
			PurgeBatchSize:     cfg.PurgeBatchSize,
			Settings:           ledgerSettings,
		})
		if svc.BackgroundWorkers {
			useCases.UsageLedger.Start(context.Background())
			svc.WorkerRegistry.OnStop(useCases.UsageLedger.Stop)
		}
	}
	return useCases
}
