import {
  InstanceEntitlementExceptions,
  type ExceptionModelSeed,
} from './instance-entitlement-exceptions';
import { z } from 'zod';
import type {
  InstanceWritable,
  Customer,
  DeploymentZone,
  Entitlement,
  EntitlementUsage,
  Instance,
  License,
  LicenseEntitlement,
  LicenseFamilyView,
  PatchInstanceBody,
} from '@/api-client';
import type {
  GetCustomersWithInstancesQuery,
  GetInstancesWithRelationsQuery,
  MetadataFieldsQuery,
} from '@/api-client/graphql/graphql';
import {
  zInstanceWritable,
  zCustomer,
  zDeploymentZone,
  zInstance,
  zLicense,
  zLicenseEntitlement,
  zPatchInstanceBody,
} from '@/api-client/zod.gen';
import { parseContract } from '../contracts/openapi-contract';
import { zServedEntitlementUsage } from '../contracts/served-entitlement-usage';
import type { AddonContribution } from './billing-instance-addons';
import type { BoostContribution } from './billing-vouchers';
import { BillingProblem } from './billing-problem';
import {
  identityProvenance,
  composeEffectiveNumber,
} from './effective-entitlement';
import { ErrorInjector } from './error-injector';
import {
  type InstanceEntitlementResourcesSeed,
  InstanceEntitlementResources,
  type PairLookup,
  type ResourceHost,
  type SerializedInstanceEntitlementResources,
} from './instance-entitlement-resources';
import {
  InstanceUsageHistory,
  type InstanceUsageHistorySeed,
  type SerializedInstanceUsageHistory,
} from './instance-usage-history';
import { withCombinedUsage } from './instance-combined-usage';
import { listLicenseFamilyViews } from './license-families';

type CustomerListEntry =
  GetCustomersWithInstancesQuery['customers']['items'][number];
type CustomerListInstance = CustomerListEntry['instances'][number];
type InstanceListRow =
  GetInstancesWithRelationsQuery['instances']['items'][number];
type MetadataFieldRow = MetadataFieldsQuery['metadataFields']['items'][number];

type InstanceErrorOp = 'create' | 'update' | 'delete';

const DEFAULT_ACTOR = {
  id: 'user-e2e',
  name: 'E2E Tester',
} as const;

/**
 * What the subscription of an instance leaves in the way of changing it or
 * deleting it: its status while it lives or has just ended, and the invoices
 * that are not settled yet.
 */
export type InstanceBillingBlock = {
  status: 'ACTIVE' | 'CANCELED' | 'INCOMPLETE' | 'PAST_DUE' | 'TRIAL';
  unpaidInvoiceIds: string[];
};

export type InstanceAppModelSeed = InstanceUsageHistorySeed &
  InstanceEntitlementResourcesSeed & {
    /** The instances the billing refuses to change or delete, by slug. */
    billingBlocks?: Record<string, InstanceBillingBlock>;
    customers?: Customer[];
    // Zones the instance list and detail page offer as deploy / migrate targets.
    deploymentZones?: DeploymentZone[];
    // Active MetadataField declarations for INSTANCE. They drive the typed
    // metadata card on the detail page and the metadata step of the form.
    metadataFields?: MetadataFieldRow[];
    entitlementExceptions?: ExceptionModelSeed;
    entitlementUsagesByInstance?: Record<string, EntitlementUsage[]>;
    instances?: Instance[];
    licenseEntitlements?: LicenseEntitlement[];
    licenses?: License[];
  };

export type SerializedInstanceAppModel = Required<
  Omit<
    InstanceAppModelSeed,
    keyof InstanceUsageHistorySeed | keyof InstanceEntitlementResourcesSeed
  >
> & {
  clock: number;
  pendingErrors: Array<[InstanceErrorOp, number]>;
  /** The counters of the entitlements that count per resource; a state stored before they existed has none. */
  resources?: SerializedInstanceEntitlementResources;
  sequence: number;
  /** The usage history; a state stored before it existed has none. */
  usageHistory?: SerializedInstanceUsageHistory;
};

const clone = <T>(value: T): T => structuredClone(value);

/** The keys of a PATCH merged into the metadata of an instance; a `null` takes its key away. */
const mergeMetadata = (
  current: Record<string, unknown>,
  patch: Record<string, unknown>,
) =>
  Object.fromEntries(
    Object.entries({ ...current, ...patch }).filter(
      ([, value]) => value !== null,
    ),
  );

const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const toGraphqlLicenseType = (value: License['type']) => value;

export class InstanceAppModel {
  private billingBlocks: Record<string, InstanceBillingBlock>;
  private clock = Date.parse('2026-03-01T08:00:00.000Z');
  private customers: Customer[];
  private deploymentZones: DeploymentZone[];
  private metadataFields: MetadataFieldRow[];
  private entitlementUsagesByInstance: Record<string, EntitlementUsage[]>;
  private instances: Instance[];
  private licenseEntitlements: LicenseEntitlement[];
  private licenses: License[];
  private sequence: number;
  /** The journal of the entitlements of the instances, and what the organization keeps of it. */
  usageHistory: InstanceUsageHistory;
  /** The counters of the entitlements that count per resource, and the four routes below them. */
  resources: InstanceEntitlementResources;
  entitlementExceptions: InstanceEntitlementExceptions;
  private readonly errors = new ErrorInjector<InstanceErrorOp>();
  private entitlementCatalogue?: () => Entitlement[];
  // What the resources ask of the instances: the journal, and where a pair stands. Read when
  // asked, since the journal of a model restored from a stored state is another object.
  private readonly resourceHost: ResourceHost = {
    journal: () => this.usageHistory,
    lookup: (instanceSlug, entitlementSlug) =>
      this.lookupPair(instanceSlug, entitlementSlug),
  };

  /**
   * Arm the next call to `op` to fail with the given HTTP status. One-shot.
   */
  setNextError(op: InstanceErrorOp, status: number) {
    this.errors.setNextError(op, status);
  }

  static fromSerialized(state: SerializedInstanceAppModel) {
    const model = new InstanceAppModel({
      billingBlocks: state.billingBlocks,
      customers: state.customers,
      deploymentZones: state.deploymentZones,
      metadataFields: state.metadataFields,
      entitlementExceptions: state.entitlementExceptions,
      entitlementUsagesByInstance: state.entitlementUsagesByInstance,
      instances: state.instances,
      licenseEntitlements: state.licenseEntitlements,
      licenses: state.licenses,
    });
    model.clock = state.clock;
    model.sequence = state.sequence;
    model.errors.restore(state.pendingErrors);
    if (state.usageHistory) {
      model.usageHistory = InstanceUsageHistory.fromSerialized(
        state.usageHistory,
      );
    }
    if (state.resources) {
      model.resources = InstanceEntitlementResources.fromSerialized(
        state.resources,
        model.resourceHost,
      );
    }
    return model;
  }

  serializeForMsw(): SerializedInstanceAppModel {
    return {
      billingBlocks: clone(this.billingBlocks),
      clock: this.clock,
      customers: clone(this.customers),
      deploymentZones: clone(this.deploymentZones),
      metadataFields: clone(this.metadataFields),
      entitlementExceptions: this.entitlementExceptions.serialize(),
      entitlementUsagesByInstance: clone(this.entitlementUsagesByInstance),
      instances: clone(this.instances),
      licenseEntitlements: clone(this.licenseEntitlements),
      licenses: clone(this.licenses),
      pendingErrors: this.errors.snapshot(),
      resources: this.resources.serialize(),
      sequence: this.sequence,
      usageHistory: this.usageHistory.serialize(),
    };
  }

  constructor(seed: InstanceAppModelSeed = {}) {
    this.billingBlocks = clone(seed.billingBlocks ?? {});
    this.usageHistory = new InstanceUsageHistory({
      retentionStart: seed.retentionStart,
      usageReports: seed.usageReports,
    });
    this.resources = new InstanceEntitlementResources(
      {
        maxResources: seed.maxResources,
        perResource: seed.perResource,
        resources: seed.resources,
      },
      this.resourceHost,
    );
    this.customers = parseContract(
      z.array(zCustomer),
      seed.customers ?? [],
      'InstanceAppModel seed.customers',
    );
    this.deploymentZones = parseContract(
      z.array(zDeploymentZone),
      seed.deploymentZones ?? [],
      'InstanceAppModel seed.deploymentZones',
    );
    // Not contract-parsed: the shape is the GraphQL projection, which has no
    // generated zod schema of its own.
    this.metadataFields = clone(seed.metadataFields ?? []);
    this.entitlementUsagesByInstance = parseContract(
      z.record(z.string(), z.array(zServedEntitlementUsage)),
      seed.entitlementUsagesByInstance ?? {},
      'InstanceAppModel seed.entitlementUsagesByInstance',
    );
    this.instances = parseContract(
      z.array(zInstance),
      seed.instances ?? [],
      'InstanceAppModel seed.instances',
    );
    this.licenseEntitlements = parseContract(
      z.array(zLicenseEntitlement),
      seed.licenseEntitlements ?? [],
      'InstanceAppModel seed.licenseEntitlements',
    );
    this.licenses = parseContract(
      z.array(zLicense),
      seed.licenses ?? [],
      'InstanceAppModel seed.licenses',
    );
    this.entitlementExceptions = new InstanceEntitlementExceptions(
      seed.entitlementExceptions ?? {
        catalogue: this.licenseEntitlements.flatMap((grant) =>
          grant.entitlementSlug
            ? [
                {
                  id: grant.entitlementSlug,
                  slug: grant.entitlementSlug,
                  type:
                    grant.value.type === 'boolean'
                      ? ('BOOLEAN' as const)
                      : grant.value.type === 'object'
                        ? ('CONFIG' as const)
                        : ('NUMBER' as const),
                },
              ]
            : [],
        ),
      },
    );
    this.sequence = this.instances.length + 1;

    const timestamps = this.instances.flatMap((instance) => [
      Date.parse(instance.createdAt),
      Date.parse(instance.updatedAt),
    ]);
    const latestTimestamp =
      timestamps.length > 0 ? Math.max(...timestamps) : null;

    if (latestTimestamp != null && Number.isFinite(latestTimestamp)) {
      this.clock = latestTimestamp;
    }
  }

  listCustomers() {
    return clone(this.customers);
  }

  getCustomer(customerSlug: string) {
    return clone(this.findCustomerBySlug(customerSlug));
  }

  listLicenses() {
    return clone(this.licenses);
  }

  /** GET /license-families, which the license catalogue reads beside them. */
  listLicenseFamilies(): LicenseFamilyView[] {
    return listLicenseFamilyViews(this.licenses);
  }

  listDeploymentZones() {
    return clone(this.deploymentZones);
  }

  getMetadataFields(): MetadataFieldsQuery {
    return {
      metadataFields: {
        hasMore: false,
        nextCursor: null,
        items: clone(this.metadataFields),
      },
    };
  }

  getLicense(licenseSlug: string) {
    return clone(this.findLicenseBySlug(licenseSlug));
  }

  getCustomersWithInstances(): GetCustomersWithInstancesQuery {
    return {
      customers: {
        hasMore: false,
        nextCursor: null,
        items: this.customers.map((customer) => ({
          createdAt: customer.createdAt,
          domain: customer.domain ?? null,
          externalCustomerId: customer.externalCustomerId ?? null,
          integrations: customer.integrations ?? {},
          instances: this.instancesForCustomer(customer.slug ?? ''),
          name: customer.name,
          slug: customer.slug ?? '',
          updatedAt: customer.updatedAt,
        })),
      },
    };
  }

  getLicenseEntitlements(licenseSlug: string) {
    return clone(
      this.licenseEntitlements.filter(
        (entitlement) => entitlement.licenseSlug === licenseSlug,
      ),
    );
  }

  /**
   * The usage rows of an instance as the instances serve them: the rows its license, its
   * add-ons and its exceptions make, with what the counters of an entitlement that counts
   * per resource make of its `value` and its `resources` (see `InstanceEntitlementResources`).
   */
  getEntitlementsUsageMetrics(instanceSlug: string) {
    return this.resources.decorate(
      instanceSlug,
      this.effectiveUsages(instanceSlug),
    );
  }

  /** `GET /instances/{instanceSlug}/entitlements/{entitlementSlug}/usage`: one row of the list above. */
  getEntitlementUsageMetrics(instanceSlug: string, entitlementSlug: string) {
    const pair = this.lookupPair(instanceSlug, entitlementSlug);
    const operation = 'GetEntitlementUsageMetrics';
    if (pair.found === 'instance') {
      throw new BillingProblem(
        404,
        `${operation}.InstanceNotFound`,
        `Instance with slug "${instanceSlug}" not found`,
      );
    }
    const usage = this.getEntitlementsUsageMetrics(instanceSlug).find(
      (row) => row.entitlementSlug === entitlementSlug,
    );
    if (pair.found === 'entitlement' || !usage) {
      throw new BillingProblem(
        404,
        pair.found === 'entitlement'
          ? `${operation}.EntitlementNotFound`
          : `${operation}.EntitlementNotAssigned`,
        pair.found === 'entitlement'
          ? `Entitlement with slug "${entitlementSlug}" not found`
          : `Entitlement with slug "${entitlementSlug}" is not assigned to the license used by instance "${instanceSlug}"`,
      );
    }

    return usage;
  }

  /** The usage rows before the counters of the resources are read into them. */
  private effectiveUsages(instanceSlug: string): EntitlementUsage[] {
    const instance = this.findInstance(instanceSlug);
    const license = this.licenses.find(
      (item) => item.id === instance.licenseId,
    );
    const usages = this.entitlementExceptions.apply(
      instanceSlug,
      this.entitlementUsagesByInstance[instanceSlug] ?? [],
      Date.now(),
      { licenseId: instance.licenseId, licenseSlug: license?.slug ?? '' },
    );
    // The combined entitlements are the entitlements slot's: nothing is stored on them.
    return withCombinedUsage(usages, this.entitlementCatalogue?.() ?? []);
  }

  /** Where the combined entitlements of the instances are read, once the page serves them. */
  setEntitlementCatalogue(catalogue: () => Entitlement[]) {
    this.entitlementCatalogue = catalogue;
  }

  /**
   * Where a pair stands for the routes of the resources: the instance has to exist, and the
   * entitlement has to be one it uses, was granted, keeps counters or a journal of, counts
   * per resource, or sums others. The API resolves the slug in the catalogue and does not ask
   * for the grant (a resource outlives the license that granted its entitlement), so an
   * entitlement that counts per resource and that nothing grants is a pair with no usage: its
   * list is empty and its delete answers 204, and a combined entitlement none of whose sources
   * is granted is one too, which the routes refuse as they refuse one that has a row. Only a
   * slug the world does not know is a 404.
   */
  private lookupPair(
    instanceSlug: string,
    entitlementSlug: string,
  ): PairLookup {
    const instance = this.instances.find(
      (candidate) => candidate.slug === instanceSlug,
    );
    if (!instance) {
      return { found: 'instance' };
    }
    const usage = this.effectiveUsages(instanceSlug).find(
      (row) => row.entitlementSlug === entitlementSlug,
    );
    const combined = (this.entitlementCatalogue?.() ?? []).some(
      (entitlement) =>
        entitlement.slug === entitlementSlug &&
        entitlement.usageSource === 'COMBINED_USAGE',
    );
    if (
      !usage &&
      !combined &&
      !this.resources.holds(instanceSlug, entitlementSlug) &&
      !this.resources.isPerResource(entitlementSlug) &&
      !this.usageHistory.hasPair(instanceSlug, entitlementSlug)
    ) {
      return { found: 'entitlement' };
    }

    return { combined, found: 'ok', usage };
  }

  /** `POST .../resources/{resourceKey}/usage`: a usage report for one resource of an entitlement. */
  reportResourceUsage(
    ...args: Parameters<InstanceEntitlementResources['report']>
  ) {
    return this.resources.report(...args);
  }

  /** `GET .../resources/{resourceKey}/usage`. */
  getEntitlementResourceUsage(
    ...args: Parameters<InstanceEntitlementResources['read']>
  ) {
    return this.resources.read(...args);
  }

  /** `GET .../resources`. */
  listEntitlementResources(
    ...args: Parameters<InstanceEntitlementResources['list']>
  ) {
    return this.resources.list(...args);
  }

  /** `DELETE .../resources/{resourceKey}`. */
  deleteEntitlementResource(
    ...args: Parameters<InstanceEntitlementResources['remove']>
  ) {
    this.resources.remove(...args);
  }

  /**
   * A refund of AI credits gives them back to the pool in the window open now:
   * the counter of the instance's usage falls by as much, and is not floored.
   */
  refundAiCredits(
    instanceSlug: string,
    entitlementSlug: string,
    credits: string,
  ) {
    for (const usage of this.entitlementUsagesByInstance[instanceSlug] ?? []) {
      if (
        usage.entitlementSlug === entitlementSlug &&
        usage.value.type === 'number'
      ) {
        usage.value = {
          type: 'number',
          value: Math.round((usage.value.value - Number(credits)) * 1e6) / 1e6,
        };
      }
    }
  }

  listEntitlementExceptions(instanceSlug: string, filter: 'active' | 'all') {
    this.findInstance(instanceSlug);
    return this.entitlementExceptions.list(instanceSlug, filter, Date.now());
  }
  createEntitlementException(
    instanceSlug: string,
    body: import('@/api-client').NewEntitlementException,
  ) {
    this.findInstance(instanceSlug);
    return this.entitlementExceptions.create(instanceSlug, body, Date.now());
  }
  revokeEntitlementException(instanceSlug: string, id: string) {
    this.findInstance(instanceSlug);
    this.entitlementExceptions.revoke(instanceSlug, id, Date.now());
  }

  /**
   * What the add-ons and the boosts an instance holds make of its entitlements, which
   * they change at once. The `limit` of an entitlement usage is the effective value of
   * the instance (the cap its counter is measured against), composed as the API composes
   * it from what its license grants, what each attachment grants per unit of quantity
   * and what each boost does (see `composeEffectiveNumber`), and the usage says why: its
   * `provenance`, and the effective overage percent. The counter (`value`) is the usage,
   * which an attachment does not touch. Only a number the license grants is recomposed:
   * it is the one the mocks have a base for.
   */
  applyAddonContributions(
    instanceSlug: string,
    contributions: readonly AddonContribution[],
    boosts: readonly BoostContribution[] = [],
  ) {
    const { licenseSlug } = this.findInstance(instanceSlug);
    for (const usage of this.entitlementUsagesByInstance[instanceSlug] ?? []) {
      const grant = this.licenseEntitlements.find(
        (candidate) =>
          candidate.licenseSlug === licenseSlug &&
          candidate.entitlementSlug === usage.entitlementSlug,
      );
      if (
        grant &&
        (grant.value.type === 'boolean' || grant.value.type === 'object')
      ) {
        const typed = boosts.filter(
          (boost) =>
            boost.entitlementSlug === usage.entitlementSlug &&
            boost.typedValue !== undefined,
        );
        const last = typed.at(-1)?.typedValue;
        usage.limit =
          last === undefined
            ? clone(grant.value)
            : typeof last === 'boolean'
              ? { type: 'boolean', value: last }
              : { type: 'object', value: clone(last) };
        usage.provenance = identityProvenance(grant);
        usage.provenance.boosts = typed.map((boost) => ({
          ...boost,
          modifierValue: null,
          value:
            typeof boost.typedValue === 'boolean'
              ? { type: 'boolean' as const, value: boost.typedValue }
              : {
                  type: 'object' as const,
                  value: boost.typedValue as Record<string, unknown>,
                },
          effectiveExpiresAt: boost.effectiveExpiresAt ?? null,
        }));
        continue;
      }
      if (grant?.value.type !== 'number' || grant.value.value === -1) {
        continue;
      }
      Object.assign(
        usage,
        composeEffectiveNumber(
          grant as typeof grant & { value: { type: 'number'; value: number } },
          contributions.filter(
            ({ entitlementSlug }) => entitlementSlug === usage.entitlementSlug,
          ),
          boosts.filter(
            ({ entitlementSlug }) => entitlementSlug === usage.entitlementSlug,
          ),
        ),
      );
    }
  }

  listInstances() {
    return clone(this.instances);
  }

  getInstancesWithRelations(): GetInstancesWithRelationsQuery {
    return {
      instances: {
        hasMore: false,
        nextCursor: null,
        items: this.instances.map((instance) =>
          this.toInstanceListRow(instance),
        ),
      },
    };
  }

  getInstance(instanceSlug: string) {
    return clone(this.findInstance(instanceSlug));
  }

  createInstance(body: InstanceWritable) {
    const input = parseContract(
      zInstanceWritable,
      body,
      'InstanceAppModel.createInstance body',
    );
    this.errors.consume('create');
    const customer = this.findCustomerById(input.customerId);
    const license = this.findLicense(input.licenseId);
    const timestamp = this.nextTimestamp();
    const instance: Instance = {
      createdAt: timestamp,
      createdBy: DEFAULT_ACTOR,
      customerId: customer.id,
      customerSlug: customer.slug ?? slugify(customer.name),
      deploymentZoneId: input.deploymentZoneId,
      description: input.description,
      endLicenseDate: input.endLicenseDate,
      id: `instance-${this.sequence}`,
      licenseId: license.id,
      licenseSlug: license.slug ?? slugify(license.name),
      metadata: clone(input.metadata ?? {}),
      name: input.name,
      slug: this.createUniqueSlug(input.slug ?? input.name),
      startLicenseDate: input.startLicenseDate,
      status: 'HEALTHY',
      updatedAt: timestamp,
      updatedBy: DEFAULT_ACTOR,
    };
    const result = parseContract(
      zInstance,
      instance,
      'InstanceAppModel.createInstance result',
    );

    this.sequence += 1;
    this.instances.unshift(result);

    return clone(result);
  }

  patchInstance(instanceSlug: string, body: PatchInstanceBody) {
    const input = parseContract(
      zPatchInstanceBody,
      body,
      'InstanceAppModel.patchInstance body',
    );
    this.errors.consume('update');
    const instanceIndex = this.instances.findIndex(
      (instance) => instance.slug === instanceSlug,
    );

    if (instanceIndex < 0) {
      throw new Error(`Instance "${instanceSlug}" not found`);
    }

    const currentInstance = this.instances[instanceIndex];

    const statusChanged =
      input.status !== undefined && input.status !== currentInstance.status;
    const lifecycleChanged =
      input.lifecycleStage !== undefined &&
      input.lifecycleStage !== currentInstance.lifecycleStage;
    // The keys sent are merged into the metadata, and `null` takes one away,
    // as the API does: the other keys are left as they are.
    const metadata = input.metadata
      ? mergeMetadata(currentInstance.metadata ?? {}, input.metadata)
      : undefined;

    if (!statusChanged && !lifecycleChanged && metadata === undefined) {
      return;
    }

    this.instances[instanceIndex] = {
      ...currentInstance,
      ...(statusChanged ? { status: input.status } : {}),
      ...(lifecycleChanged ? { lifecycleStage: input.lifecycleStage } : {}),
      ...(metadata === undefined ? {} : { metadata }),
      updatedAt: this.nextTimestamp(),
      updatedBy: DEFAULT_ACTOR,
    };
  }

  updateInstance(instanceSlug: string, body: InstanceWritable) {
    const input = parseContract(
      zInstanceWritable,
      body,
      'InstanceAppModel.updateInstance body',
    );
    this.errors.consume('update');
    const instanceIndex = this.instances.findIndex(
      (instance) => instance.slug === instanceSlug,
    );

    if (instanceIndex < 0) {
      throw new Error(`Instance "${instanceSlug}" not found`);
    }

    const currentInstance = this.instances[instanceIndex];
    const customer = this.findCustomerById(input.customerId);
    const license = this.findLicense(input.licenseId);
    // A live subscription freezes the customer and the license of the instance.
    const block = this.billingBlocks[instanceSlug];
    if (
      block &&
      block.status !== 'CANCELED' &&
      (input.customerId !== currentInstance.customerId ||
        input.licenseId !== currentInstance.licenseId)
    ) {
      throw new BillingProblem(
        409,
        'UpdateInstance.BillingActive',
        `Instance "${instanceSlug}" has a live subscription: its customer and license cannot change until it is canceled`,
      );
    }
    const updatedInstance: Instance = {
      ...currentInstance,
      customerId: customer.id,
      customerSlug: customer.slug ?? slugify(customer.name),
      deploymentZoneId: input.deploymentZoneId,
      description: input.description,
      endLicenseDate: input.endLicenseDate,
      licenseId: license.id,
      licenseSlug: license.slug ?? slugify(license.name),
      metadata: clone(input.metadata ?? {}),
      name: input.name,
      startLicenseDate: input.startLicenseDate,
      updatedAt: this.nextTimestamp(),
      updatedBy: DEFAULT_ACTOR,
    };
    const result = parseContract(
      zInstance,
      updatedInstance,
      'InstanceAppModel.updateInstance result',
    );

    this.instances[instanceIndex] = result;

    return clone(result);
  }

  deleteInstance(instanceSlug: string) {
    this.errors.consume('delete');
    const instanceIndex = this.instances.findIndex(
      (instance) => instance.slug === instanceSlug,
    );

    if (instanceIndex < 0) {
      throw new Error(`Instance "${instanceSlug}" not found`);
    }

    // A subscription that lives, or an invoice not settled, keeps the instance.
    const block = this.billingBlocks[instanceSlug];
    if (
      block &&
      (block.status !== 'CANCELED' || block.unpaidInvoiceIds.length > 0)
    ) {
      throw new BillingProblem(
        409,
        'DeleteInstance.BillingActive',
        `Instance "${instanceSlug}" is billed: cancel its subscription and settle its invoices first`,
        {
          errors: [
            {
              location: 'instance',
              message:
                "the subscription's status and the invoices not settled yet",
              value: {
                status: block.status,
                unpaidInvoiceIds: block.unpaidInvoiceIds,
              },
            },
          ],
        },
      );
    }

    // Deleting an instance is a hard delete server-side, so the mock drops
    // the row rather than flagging it.
    this.instances.splice(instanceIndex, 1);
  }

  /**
   * Whether the journal of `entitlementSlug` of `instanceSlug` can be read: the
   * instance has to exist, and the entitlement has to be one it reports on.
   */
  private knowsUsagePair(
    instanceSlug: string,
    entitlementSlug: string,
  ): 'ok' | 'instance' | 'entitlement' {
    if (!this.instances.some((instance) => instance.slug === instanceSlug)) {
      return 'instance';
    }
    const known =
      (this.entitlementUsagesByInstance[instanceSlug] ?? []).some(
        (usage) => usage.entitlementSlug === entitlementSlug,
      ) || this.usageHistory.hasPair(instanceSlug, entitlementSlug);

    return known ? 'ok' : 'entitlement';
  }

  /** `GET /instances/{instanceSlug}/entitlements/{entitlementSlug}/usage/reports`. */
  listUsageReports(
    instanceSlug: string,
    entitlementSlug: string,
    query: Parameters<InstanceUsageHistory['listUsageReports']>[2],
  ) {
    return this.usageHistory.listUsageReports(
      instanceSlug,
      entitlementSlug,
      query,
      (instance, entitlement) => this.knowsUsagePair(instance, entitlement),
    );
  }

  /** `GET /instances/{instanceSlug}/entitlements/{entitlementSlug}/usage/reports/export`. */
  exportUsageReports(
    instanceSlug: string,
    entitlementSlug: string,
    query: Parameters<InstanceUsageHistory['exportUsageReports']>[2],
  ) {
    return this.usageHistory.exportUsageReports(
      instanceSlug,
      entitlementSlug,
      query,
      (instance, entitlement) => this.knowsUsagePair(instance, entitlement),
    );
  }

  /** `GET /usage/reports/export`. */
  exportOrganizationUsageReports(
    query: Parameters<
      InstanceUsageHistory['exportOrganizationUsageReports']
    >[0],
  ) {
    return this.usageHistory.exportOrganizationUsageReports(query);
  }

  private toInstanceListRow(instance: Instance): InstanceListRow {
    const customer = this.findCustomerById(instance.customerId);
    const license = this.findLicense(instance.licenseId, instance.licenseSlug);

    return {
      createdAt: instance.createdAt,
      customer: {
        id: customer.id,
        name: customer.name,
        slug: customer.slug ?? slugify(customer.name),
      },
      customerId: customer.id,
      deploymentZoneId: instance.deploymentZoneId ?? null,
      integrations: instance.integrations ?? {},
      description: instance.description,
      endLicenseDate: instance.endLicenseDate,
      license: {
        id: license.id,
        lifecycleState: license.lifecycleState ?? 'PUBLISHED',
        name: license.name,
        type: toGraphqlLicenseType(license.type),
      },
      licenseId: license.id,
      metadata: clone(instance.metadata ?? {}),
      name: instance.name,
      slug: instance.slug ?? '',
      startLicenseDate: instance.startLicenseDate,
      status: instance.status ?? 'HEALTHY',
      lifecycleStage: instance.lifecycleStage ?? null,
    };
  }

  private createUniqueSlug(value: string) {
    const baseSlug = slugify(value) || `instance-${this.sequence}`;

    if (!this.instances.some((instance) => instance.slug === baseSlug)) {
      return baseSlug;
    }

    let suffix = 2;
    while (
      this.instances.some(
        (instance) => instance.slug === `${baseSlug}-${suffix}`,
      )
    ) {
      suffix += 1;
    }

    return `${baseSlug}-${suffix}`;
  }

  private findCustomerById(customerId: string) {
    const customer = this.customers.find(
      (customerEntry) => customerEntry.id === customerId,
    );

    if (!customer) {
      throw new Error(`Customer "${customerId}" not found`);
    }

    return customer;
  }

  private findCustomerBySlug(customerSlug: string) {
    const customer = this.customers.find(
      (customerEntry) => customerEntry.slug === customerSlug,
    );

    if (!customer) {
      throw new Error(`Customer "${customerSlug}" not found`);
    }

    return customer;
  }

  private findInstance(instanceSlug: string) {
    const instance = this.instances.find(
      (instanceEntry) => instanceEntry.slug === instanceSlug,
    );

    if (!instance) {
      throw new Error(`Instance "${instanceSlug}" not found`);
    }

    return instance;
  }

  private findLicense(licenseId: string, licenseSlug?: string) {
    const license = this.licenses.find(
      (licenseEntry) =>
        licenseEntry.id === licenseId || licenseEntry.slug === licenseSlug,
    );

    if (!license) {
      throw new Error(`License "${licenseId}" / "${licenseSlug}" not found`);
    }

    return license;
  }

  private findLicenseBySlug(licenseSlug: string) {
    const license = this.licenses.find(
      (licenseEntry) => licenseEntry.slug === licenseSlug,
    );

    if (!license) {
      throw new Error(`License "${licenseSlug}" not found`);
    }

    return license;
  }

  private instancesForCustomer(customerSlug: string): CustomerListInstance[] {
    return this.instances
      .filter((instance) => instance.customerSlug === customerSlug)
      .map((instance) => ({
        description: instance.description,
        license: {
          type: toGraphqlLicenseType(
            this.findLicense(instance.licenseId, instance.licenseSlug).type,
          ),
        },
        name: instance.name,
        slug: instance.slug ?? '',
      }));
  }

  private nextTimestamp() {
    this.clock += 60_000;
    return new Date(this.clock).toISOString();
  }
}
