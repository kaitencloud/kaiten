import { z } from 'zod';
import type {
  Entitlement,
  License,
  LicenseEntitlement,
  LicenseEntitlementNoteChanges,
  LicenseEntitlementWritable,
  LicenseFamilyView,
  LicenseFamilyUpdate,
  LicensePriceChanges,
  LicenseWritable,
  NewLicensePrice,
  Price,
  InvoicePreviewScenario,
} from '@/api-client';
import { zEntitlement, zLicense } from '@/api-client/zod.gen';
import type { GraphQLVariables } from '../contracts/mock-http';
import { parseContract } from '../contracts/openapi-contract';
import { ErrorInjector } from './error-injector';
import {
  DEFAULT_FAMILY_SETTINGS,
  type FamilySettings,
  listLicenseFamilyViews,
} from './license-families';
import type { PreviewWorld } from './license-invoice-preview';
import {
  type ArmedProblem,
  LicensePricing,
  type PricingProblemOperation,
  type PricingSeed,
  type SerializedPricing,
} from './license-pricing';
import {
  LicenseNoteBook,
  type SeedEntitlementNote,
  type SerializedEntitlementNotes,
} from './license-entitlement-notes';
import {
  licenseAddonGrantsAnswer,
  type LicenseAddonGrantsSeed,
} from './license-addon-grants';
import { LicenseProblem } from './license-problem';
export { LicenseProblem } from './license-problem';

export type LicenseTransition = 'publish' | 'archive' | 'unarchive';
type LicenseErrorOp = 'create' | 'update' | LicenseTransition;
/** What the model of the catalogue arms to fail with a problem document, besides pricing's. */
type LicenseProblemOperation = 'updateLicense' | 'updateLicenseFamily';
type LifecycleState = NonNullable<License['lifecycleState']>;
// The generated read type marks server-owned fields readonly; the model is the
// server here, so it keeps its rows writable.
type LicenseRecord = { -readonly [K in keyof License]: License[K] };

const clone = <T>(value: T): T => structuredClone(value);

const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

// The one state each transition leaves, and how the API words a version in
// another one (kaiten api/internal/modules/licenses/*license/handler.go).
const TRANSITIONS: Record<
  LicenseTransition,
  {
    code: string;
    from: LifecycleState;
    to: LifecycleState;
    wrongState: (slug: string, current: LifecycleState) => string;
  }
> = {
  publish: {
    code: 'PublishLicense.NotADraft',
    from: 'DRAFT',
    to: 'PUBLISHED',
    wrongState: (slug, current) =>
      current === 'ARCHIVED'
        ? `License "${slug}" is archived; unarchive it to put it back on sale`
        : `License "${slug}" is already published`,
  },
  archive: {
    code: 'ArchiveLicense.NotPublished',
    from: 'PUBLISHED',
    to: 'ARCHIVED',
    wrongState: (slug, current) =>
      current === 'DRAFT'
        ? `License "${slug}" is a draft and was never on sale; delete it instead`
        : `License "${slug}" is already archived`,
  },
  unarchive: {
    code: 'UnarchiveLicense.NotArchived',
    from: 'ARCHIVED',
    to: 'PUBLISHED',
    wrongState: (slug, current) =>
      current === 'DRAFT'
        ? `License "${slug}" is a draft; publish it instead`
        : `License "${slug}" is not archived`,
  },
};

export type LicenseAppModelSeed = PricingSeed & {
  /**
   * AI usage is off for the organization, as the API's policy decides: AI
   * credit entitlements, their grants and their notes are hidden from every
   * read, a write of notes naming one is refused, and so is the publication of
   * a version that marks one to decide (403 `AIUsage.Disabled`). On by
   * default; the console reads its own capability from the `aiCapability`
   * slot, which a spec turns off with it.
   */
  aiDisabled?: boolean;
  /** What add-ons grant on the families, read by the matrix where billing is on; none by default. */
  addonGrants?: LicenseAddonGrantsSeed;
  /** The entitlement catalogue the detail page and the version form read. */
  entitlements?: Entitlement[];
  /**
   * How many license families the organisation may have, where its plan
   * limits them: a create that opens one more is refused. A new version of a
   * family never counts.
   */
  familyLimit?: number;
  licenses?: License[];
  /** The families listed in the public catalog, by id; the others are private. */
  publicFamilyIds?: string[];
  /** The settings of the families that changed them, by id; the others have the API's defaults. */
  familySettings?: Record<string, Partial<FamilySettings>>;
  /** The notes of the versions' cells, by version slug. */
  notes?: Record<string, SeedEntitlementNote[]>;
};

export type SerializedLicenseAppModel = {
  /** AI usage off for the organization; a state stored before it was modelled has it on. */
  aiDisabled?: boolean;
  addonGrants?: LicenseAddonGrantsSeed;
  armedProblems?: Array<[LicenseProblemOperation, ArmedProblem]>;
  clock: number;
  entitlements: Entitlement[];
  /** The organisation's allowance of families; a state stored before it existed has none. */
  familyLimit?: number;
  licenses: License[];
  /** The notes of the versions' cells; a state stored before they existed has none. */
  notes?: SerializedEntitlementNotes;
  pendingErrors: Array<[LicenseErrorOp, number]>;
  pricing: SerializedPricing;
  /** The settings of the families that changed them; a state stored before they could be has none. */
  familySettings?: Record<string, FamilySettings>;
  /** The families listed in the public catalog; a state stored before they could be has none. */
  publicFamilyIds?: string[];
  sequence: number;
};

// Every version carries the commercial fields in a response, as the API
// writes them; a seed that leaves them out reads as the API's defaults.
const withCommercialDefaults = (license: License): License => ({
  ...license,
  pricingType: license.pricingType ?? 'CUSTOM',
  requiresPaymentMethod: license.requiresPaymentMethod ?? false,
  // Present, and null when empty (§13.3, V31-03).
  selfServeCtaUrl: license.selfServeCtaUrl ?? null,
  trialPeriodDays: license.trialPeriodDays ?? null,
});

/** The longest trial the API takes: the API's own bound, not the console's. */
const MAX_TRIAL_PERIOD_DAYS = 365;
const SELF_SERVE_CTA_URL = /^https?:\/\/\S+$/;
const MAX_SELF_SERVE_CTA_URL = 2048;

// A trial outside 0..365 is refused by the schema of the request, which names
// it in `errors` under the code of the operation. The API validates that schema
// before it runs anything else, a lookup included, so this check comes first in
// both writes: a request that also breaks a rule of the use case is refused for
// the trial.
function checkTrialBounds(
  operation: 'CreateLicense' | 'UpdateLicense',
  body: Pick<LicenseWritable, 'trialPeriodDays'>,
) {
  const trial = body.trialPeriodDays;
  if (trial != null && (trial < 0 || trial > MAX_TRIAL_PERIOD_DAYS)) {
    throw new LicenseProblem(
      422,
      `${operation}.InvalidTrialDays`,
      'validation failed',
      [
        {
          location: 'body.trialPeriodDays',
          message:
            trial < 0
              ? 'expected number >= 0'
              : `expected number <= ${MAX_TRIAL_PERIOD_DAYS}`,
          value: trial,
        },
      ],
    );
  }
}

// The rest of the commercial fields are validated by the use case, as the API
// does: a trial is from one to 365 days (zero clears it on an update, so a
// create that sends 0 passes the schema and is refused here, with no `errors`),
// the CTA an http(s) URL of at most 2048 characters.
function checkCommercialFields(
  operation: 'CreateLicense' | 'UpdateLicense',
  body: Pick<LicenseWritable, 'selfServeCtaUrl' | 'trialPeriodDays'>,
) {
  const trial = body.trialPeriodDays;
  if (operation === 'CreateLicense' && trial != null && trial < 1) {
    throw new LicenseProblem(
      422,
      `${operation}.InvalidTrialDays`,
      `trialPeriodDays is between 1 and ${MAX_TRIAL_PERIOD_DAYS}`,
    );
  }
  const url = body.selfServeCtaUrl;
  if (
    url != null &&
    url !== '' &&
    (!SELF_SERVE_CTA_URL.test(url) || url.length > MAX_SELF_SERVE_CTA_URL)
  ) {
    throw new LicenseProblem(
      422,
      `${operation}.InvalidSelfServeCtaUrl`,
      'selfServeCtaUrl must be an http(s) URL of at most 2048 characters',
    );
  }
}

/**
 * The license catalogue as the Core API keeps it: versions grouped by
 * familyId, numbered per family, and moved between lifecycle states only
 * through publish, archive and unarchive -- with the same refusals. What a
 * version sells (its grants and its prices) is kept with it, and refused as the
 * API refuses: a billed version is frozen, and the prices of a published
 * version are immutable.
 */
export class LicenseAppModel {
  private clock = Date.parse('2026-03-01T08:00:00.000Z');
  private aiDisabled: boolean;
  private addonGrants: LicenseAddonGrantsSeed;
  private entitlements: Entitlement[];
  private familyLimit: number | undefined;
  private licenses: LicenseRecord[];
  private pricing: LicensePricing;
  private notes: LicenseNoteBook;
  private familySettings: Map<string, FamilySettings>;
  private publicFamilyIds: Set<string>;
  private sequence: number;
  private readonly armed = new Map<LicenseProblemOperation, ArmedProblem>();
  private readonly errors = new ErrorInjector<LicenseErrorOp>();

  static fromSerialized(state: SerializedLicenseAppModel) {
    const model = new LicenseAppModel({
      addonGrants: state.addonGrants,
      aiDisabled: state.aiDisabled,
      entitlements: state.entitlements,
      familyLimit: state.familyLimit,
      licenses: state.licenses,
      familySettings: state.familySettings,
      publicFamilyIds: state.publicFamilyIds,
    });
    model.clock = state.clock;
    model.sequence = state.sequence;
    model.errors.restore(state.pendingErrors);
    for (const [operation, problem] of state.armedProblems ?? []) {
      model.armed.set(operation, problem);
    }
    model.pricing = LicensePricing.fromSerialized(
      model.pricingHost(),
      state.pricing,
    );
    model.notes = new LicenseNoteBook(model.noteHost(), state.notes ?? {});
    return model;
  }

  serializeForMsw(): SerializedLicenseAppModel {
    return {
      addonGrants: clone(this.addonGrants),
      aiDisabled: this.aiDisabled,
      armedProblems: [...this.armed.entries()],
      clock: this.clock,
      entitlements: clone(this.entitlements),
      familyLimit: this.familyLimit,
      licenses: clone(this.licenses),
      notes: this.notes.serialize(),
      pendingErrors: this.errors.snapshot(),
      familySettings: Object.fromEntries(this.familySettings),
      pricing: this.pricing.serialize(),
      publicFamilyIds: [...this.publicFamilyIds],
      sequence: this.sequence,
    };
  }

  constructor(seed: LicenseAppModelSeed = {}) {
    this.entitlements = parseContract(
      z.array(zEntitlement),
      seed.entitlements ?? [],
      'LicenseAppModel seed.entitlements',
    );
    this.licenses = parseContract(
      z.array(zLicense),
      (seed.licenses ?? []).map(withCommercialDefaults),
      'LicenseAppModel seed.licenses',
    );
    this.sequence = this.licenses.length + 1;
    this.aiDisabled = seed.aiDisabled ?? false;
    this.addonGrants = clone(seed.addonGrants ?? {});
    this.familyLimit = seed.familyLimit;
    this.publicFamilyIds = new Set(seed.publicFamilyIds ?? []);
    this.familySettings = new Map(
      Object.entries(seed.familySettings ?? {}).map(([familyId, settings]) => [
        familyId,
        { ...DEFAULT_FAMILY_SETTINGS, ...settings },
      ]),
    );
    this.pricing = new LicensePricing(this.pricingHost(), {
      billedVersions: seed.billedVersions,
      grants: seed.grants,
      prices: seed.prices,
    });
    this.notes = new LicenseNoteBook(this.noteHost(), seed.notes);

    const timestamps = this.licenses.flatMap((license) => [
      Date.parse(license.createdAt),
      Date.parse(license.updatedAt),
    ]);
    if (timestamps.length > 0) {
      this.clock = Math.max(this.clock, ...timestamps);
    }
  }

  private pricingHost() {
    return {
      entitlements: () => this.entitlements,
      findLicense: (slug: string) => this.find(slug),
      nextTimestamp: () => this.nextTimestamp(),
      now: () => new Date(this.clock),
    };
  }

  private noteHost() {
    return {
      aiEnabled: () => !this.aiDisabled,
      entitlements: () => this.entitlements,
      findLicense: (slug: string, code: string) =>
        this.findOrRefuse(slug, code),
      hasGrant: (slug: string, entitlementSlug: string) =>
        this.pricing
          .listGrants(slug)
          .some((grant) => grant.entitlementSlug === entitlementSlug),
      nextTimestamp: () => this.nextTimestamp(),
    };
  }

  /** A version, or the 404 of the notes' operation `code` names for an unknown one. */
  private findOrRefuse(slug: string, code: string): LicenseRecord {
    const license = this.licenses.find((candidate) => candidate.slug === slug);
    if (!license) {
      throw new LicenseProblem(
        404,
        code,
        `License with slug "${slug}" not found`,
      );
    }
    return license;
  }

  /** The AI credit entitlements, which AI off hides from every read. */
  private hiddenByAi(): Set<string> {
    return this.aiDisabled
      ? new Set(
          this.entitlements
            .filter((item) => item.type === 'NUMBER_AI_CREDIT')
            .map((item) => item.slug ?? ''),
        )
      : new Set();
  }

  // The notes beside a version's grants: GET/PUT /licenses/{slug}/entitlement-notes.
  listNotes(slug: string) {
    return this.notes.list(slug);
  }

  updateNotes(slug: string, body: LicenseEntitlementNoteChanges) {
    return this.notes.update(slug, body);
  }

  /** Arm the next call to `op` to fail with the given HTTP status. One-shot. */
  setNextError(op: LicenseErrorOp, status: number) {
    this.errors.setNextError(op, status);
  }

  /** Arm the next call of an operation to fail with a problem document. One-shot. */
  setNextProblem(
    op: LicenseProblemOperation | PricingProblemOperation,
    problem: ArmedProblem,
  ) {
    if (op === 'updateLicense' || op === 'updateLicenseFamily') {
      this.armed.set(op, problem);

      return;
    }
    this.pricing.armProblem(op, problem);
  }

  private consumeProblem(op: LicenseProblemOperation) {
    const problem = this.armed.get(op);
    if (problem) {
      this.armed.delete(op);
      throw new LicenseProblem(problem.status, problem.code, problem.detail);
    }
  }

  /** Makes a version billed by a live subscription: its grants and prices are frozen. */
  markBilled(slug: string) {
    this.pricing.markBilled(slug);
  }

  // What a version sells: GET/POST/PUT/DELETE /licenses/{slug}/entitlements,
  // /prices and /invoice-preview.
  listGrants(slug: string): LicenseEntitlement[] {
    const hidden = this.hiddenByAi();
    return this.pricing
      .listGrants(slug)
      .filter((grant) => !hidden.has(grant.entitlementSlug ?? ''));
  }

  associateGrant(slug: string, body: LicenseEntitlementWritable) {
    this.pricing.associateGrant(slug, body);
    // A grant decides its cell: the API clears its mark in the same write.
    this.notes.clearMark(slug, body.entitlementSlug ?? '');
  }

  updateGrant(
    slug: string,
    entitlementSlug: string,
    body: LicenseEntitlementWritable,
  ) {
    this.pricing.updateGrant(slug, entitlementSlug, body);
  }

  deleteGrant(slug: string, entitlementSlug: string) {
    this.pricing.deleteGrant(slug, entitlementSlug);
  }

  listPrices(
    slug: string,
    filter?: { billingModel?: Price['billingModel']; status?: Price['status'] },
  ): Price[] {
    return this.pricing.listPrices(slug, filter);
  }

  getPrice(slug: string, id: string): Price {
    return this.pricing.getPrice(slug, id);
  }

  createPrice(slug: string, body: NewLicensePrice): Price {
    return this.pricing.createPrice(slug, body);
  }

  updatePrice(slug: string, id: string, patch: LicensePriceChanges): Price {
    return this.pricing.updatePrice(slug, id, patch);
  }

  deprecatePrice(slug: string, id: string): Price {
    return this.pricing.deprecatePrice(slug, id);
  }

  previewInvoice(slug: string, scenario: InvoicePreviewScenario) {
    return this.pricing.previewInvoice(slug, scenario);
  }

  /** Tells the preview where the add-ons, the instances and the vouchers it names are, when their slots are served too. */
  setPreviewWorld(world: PreviewWorld | undefined) {
    this.pricing.setPreviewWorld(world);
  }

  listLicenses(): License[] {
    return clone(this.licenses);
  }

  getLicense(slug: string): License {
    return clone(this.find(slug));
  }

  /** GET /license-families: each family and the version it resolves to. */
  listLicenseFamilies(): LicenseFamilyView[] {
    return listLicenseFamilyViews(
      this.licenses,
      this.publicFamilyIds,
      this.familySettings,
    );
  }

  /**
   * PATCH /license-families/{familySlug}: changes the settings of the family that the
   * body names and keeps the others, as the API does: whether it is listed in the public
   * catalog, the FREE family it falls back to ("" takes it away), what a trial without a
   * payment method becomes, and the lead of the trial reminder. It refuses a value the
   * API refuses, with the same code.
   */
  updateLicenseFamily(
    familySlug: string,
    body: LicenseFamilyUpdate,
  ): LicenseFamilyView {
    this.consumeProblem('updateLicenseFamily');
    const behavior = body.trialEndWithoutPaymentMethod;
    if (
      behavior !== undefined &&
      behavior !== 'CANCEL' &&
      behavior !== 'CONVERT'
    ) {
      throw new LicenseProblem(
        422,
        'UpdateLicenseFamily.InvalidTrialEndBehavior',
        'trialEndWithoutPaymentMethod is CANCEL or CONVERT',
      );
    }
    const days = body.trialReminderDays;
    if (days != null && (!Number.isInteger(days) || days < 1 || days > 30)) {
      throw new LicenseProblem(
        422,
        'UpdateLicenseFamily.InvalidTrialReminderDays',
        'trialReminderDays is between 1 and 30',
      );
    }
    const families = this.listLicenseFamilies();
    const family = families.find((candidate) => candidate.slug === familySlug);
    if (!family) {
      throw new LicenseProblem(
        404,
        'UpdateLicenseFamily.NotFound',
        `license family "${familySlug}" not found`,
      );
    }
    const fallback = body.fallbackLicenseFamilySlug;
    if (fallback !== undefined && fallback !== '') {
      // The same answer for the family itself, a family that is not free and none
      // of the organization: the code is no existence oracle.
      const target = families.find((candidate) => candidate.slug === fallback);
      const versions = this.licenses.filter(
        (license) => (license.familyId ?? license.id) === target?.id,
      );
      if (
        !target ||
        target.id === family.id ||
        versions.length === 0 ||
        versions.some((license) => license.pricingType !== 'FREE')
      ) {
        throw new LicenseProblem(
          422,
          'UpdateLicenseFamily.InvalidFallback',
          'fallbackLicenseFamilySlug names another FREE family of the organization: every version of it priced FREE',
        );
      }
    }
    // An absent member keeps the stored value.
    const isPublic = body.isPublic ?? family.isPublic;
    if (isPublic) {
      this.publicFamilyIds.add(family.id);
    } else {
      this.publicFamilyIds.delete(family.id);
    }
    this.familySettings.set(family.id, {
      fallbackLicenseFamilySlug:
        fallback === undefined
          ? family.fallbackLicenseFamilySlug
          : fallback === ''
            ? null
            : fallback,
      trialEndWithoutPaymentMethod:
        behavior ?? family.trialEndWithoutPaymentMethod,
      trialReminderDays: days ?? family.trialReminderDays,
    });

    return (
      this.listLicenseFamilies().find(
        (candidate) => candidate.id === family.id,
      ) ?? family
    );
  }

  /** `LicenseMatrixAddonGrants`: what add-ons grant on a version's family. */
  listAddonGrants(variables: GraphQLVariables) {
    return licenseAddonGrantsAnswer(this.licenses, this.addonGrants, variables);
  }

  listEntitlements(): Entitlement[] {
    const hidden = this.hiddenByAi();
    return clone(
      this.entitlements.filter((item) => !hidden.has(item.slug ?? '')),
    );
  }

  /**
   * Adds a version to the family body.familyId names, numbered after the
   * family's highest and slugged after the family, or opens a new family.
   */
  createLicense(body: LicenseWritable): License {
    this.errors.consume('create');

    checkTrialBounds('CreateLicense', body);
    const lifecycleState = body.lifecycleState ?? 'PUBLISHED';
    // Checked ahead of the other rules, as in the API's use case: a version is
    // only archived by withdrawing it from sale.
    if (lifecycleState === 'ARCHIVED') {
      throw new LicenseProblem(
        422,
        'CreateLicense.LifecycleStateNotSettable',
        'a license is created DRAFT or PUBLISHED; it becomes ARCHIVED through archive-license, which withdraws a published version from sale',
      );
    }
    checkCommercialFields('CreateLicense', body);
    const isDefault = body.isDefault ?? false;
    if (isDefault && lifecycleState !== 'PUBLISHED') {
      throw new LicenseProblem(
        409,
        'CreateLicense.DefaultMustBePublished',
        "a license can only be the family's default while it is PUBLISHED",
      );
    }

    const family = body.familyId ? this.versionsOf(body.familyId) : [];
    if (body.familyId && family.length === 0) {
      throw new LicenseProblem(
        404,
        'CreateLicense.FamilyNotFound',
        `License family with id ${body.familyId} not found`,
      );
    }
    // Only a new family counts against the organisation's allowance, as in
    // the API's use case.
    const families = new Set(this.licenses.map((license) => license.familyId));
    if (
      !body.familyId &&
      this.familyLimit !== undefined &&
      families.size >= this.familyLimit
    ) {
      throw new LicenseProblem(
        409,
        'CreateLicense.EntitlementLimitReached',
        'License creation limit reached for this organization: the limit counts license families, not their versions',
      );
    }

    const version =
      family.length === 0
        ? 1
        : Math.max(...family.map((license) => Number(license.version))) + 1;
    const familyId = body.familyId ?? `family-${this.sequence}`;
    const slug =
      family[0] === undefined
        ? (body.slug ?? `${slugify(body.name)}-${this.sequence}`)
        : `${family[0].slug}-v${version}`;

    if (isDefault) {
      this.clearDefault(familyId);
    }

    const timestamp = this.nextTimestamp();
    const license = parseContract(
      zLicense,
      {
        createdAt: timestamp,
        description: body.description,
        familyId,
        id: `license-${this.sequence}`,
        isDefault,
        lifecycleState,
        name: body.name,
        pricingType: body.pricingType ?? 'CUSTOM',
        requiresPaymentMethod: body.requiresPaymentMethod ?? false,
        selfServeCtaUrl: body.selfServeCtaUrl || undefined,
        slug,
        trialPeriodDays: body.trialPeriodDays,
        type: body.type,
        updatedAt: timestamp,
        version: String(version),
        versionName: body.versionName || `Version - ${version}`,
      },
      'LicenseAppModel.createLicense result',
    );

    this.sequence += 1;
    this.licenses.push(license);
    return clone(license);
  }

  /** PUT: the fields an update may change. The state is only echoed. */
  updateLicense(slug: string, body: LicenseWritable): License {
    this.errors.consume('update');
    this.consumeProblem('updateLicense');
    checkTrialBounds('UpdateLicense', body);
    const license = this.find(slug);

    if (
      body.lifecycleState !== undefined &&
      body.lifecycleState !== license.lifecycleState
    ) {
      throw new LicenseProblem(
        422,
        'UpdateLicense.LifecycleStateNotSettable',
        `License "${slug}" is ${license.lifecycleState}; its lifecycle state changes through POST /licenses/${slug}/publish, /archive or /unarchive`,
      );
    }
    if (body.isDefault && license.lifecycleState !== 'PUBLISHED') {
      throw new LicenseProblem(
        409,
        'UpdateLicense.DefaultMustBePublished',
        `License "${slug}" is not PUBLISHED, and only a published version can be its family's default; publish or unarchive it first`,
      );
    }
    checkCommercialFields('UpdateLicense', body);
    // A FREE version bills nothing: asking for it while a price above 0 is held,
    // deprecated or not, is refused. Only a request that names FREE is checked.
    if (body.pricingType === 'FREE') {
      const billing = this.pricing.countPricesAboveZero(slug);
      if (billing > 0) {
        throw new LicenseProblem(
          422,
          'UpdateLicense.FreePriceNotZero',
          `License "${slug}" holds ${billing} price(s) above 0, so it cannot be FREE: deprecate them on a new version, or keep it PAID`,
        );
      }
    }
    if (body.isDefault) {
      this.clearDefault(license.familyId, slug);
    }

    Object.assign(license, {
      description: body.description,
      isDefault: body.isDefault ?? false,
      name: body.name,
      type: body.type,
      updatedAt: this.nextTimestamp(),
      versionName: body.versionName ?? license.versionName,
      // The four commercial fields keep what is stored when the update leaves
      // them out, so an older client never resets them. A trial of 0 and an
      // empty URL clear their field: the API's way to empty one.
      pricingType: body.pricingType ?? license.pricingType,
      requiresPaymentMethod:
        body.requiresPaymentMethod ?? license.requiresPaymentMethod,
      selfServeCtaUrl:
        body.selfServeCtaUrl == null
          ? license.selfServeCtaUrl
          : body.selfServeCtaUrl || null,
      trialPeriodDays:
        body.trialPeriodDays == null
          ? license.trialPeriodDays
          : body.trialPeriodDays || null,
    });
    return clone(license);
  }

  /**
   * DELETE /licenses/{slug}. A version that still grants something is refused,
   * as the API refuses it: a grant restricts the deletion of its version. The
   * prices of the version go with it, and the last version of a family takes the
   * family away, which the families read from the versions.
   */
  deleteLicense(slug: string): void {
    const index = this.licenses.findIndex((license) => license.slug === slug);
    if (index < 0) {
      throw new LicenseProblem(
        404,
        'DeleteLicense.NotFound',
        `License with slug "${slug}" not found`,
      );
    }
    if (this.pricing.hasGrants(slug)) {
      throw new LicenseProblem(
        409,
        'DeleteLicense.InUseConflict',
        `License with slug "${slug}" is still referenced by an instance or an entitlement and cannot be deleted`,
      );
    }
    this.licenses.splice(index, 1);
    this.pricing.forgetVersion(slug);
    this.notes.forget(slug);
  }

  /** POST /licenses/{slug}/publish, /archive or /unarchive. */
  transition(slug: string, op: LicenseTransition): License {
    this.errors.consume(op);
    const license = this.find(slug);
    const transition = TRANSITIONS[op];
    const current = license.lifecycleState ?? 'PUBLISHED';

    if (current !== transition.from) {
      throw new LicenseProblem(
        409,
        transition.code,
        transition.wrongState(slug, current),
      );
    }
    // While AI is off, a mark on an AI credit entitlement, which no read shows
    // and no write may clear, refuses the publication as AI does.
    if (op === 'publish' && this.aiDisabled && this.notes.hasAiMark(slug)) {
      throw new LicenseProblem(
        403,
        'AIUsage.Disabled',
        'AI usage is disabled for this organization',
      );
    }
    const toDecide =
      op === 'publish' && current === 'DRAFT' ? this.notes.toDecide(slug) : [];
    if (toDecide.length > 0) {
      throw new LicenseProblem(
        409,
        'PublishLicense.CellsToDecide',
        `License "${slug}" still has entitlements to decide: decide them, or clear their mark, before publishing it`,
        toDecide.map((value) => ({
          location: 'entitlement',
          message: 'this entitlement is still to decide',
          value,
        })),
      );
    }
    if (op === 'archive' && license.isDefault) {
      throw new LicenseProblem(
        409,
        'ArchiveLicense.DefaultMustBePublished',
        `License "${slug}" is its family's default, and a default must stay PUBLISHED; make another published version the default, or unset it, first`,
      );
    }

    license.lifecycleState = transition.to;
    license.updatedAt = this.nextTimestamp();
    return clone(license);
  }

  private find(slug: string): LicenseRecord {
    const license = this.licenses.find((candidate) => candidate.slug === slug);
    if (!license) {
      throw new Error(`License "${slug}" not found`);
    }
    return license;
  }

  /** The versions of a family, lowest version first. */
  private versionsOf(familyId: string): LicenseRecord[] {
    return this.licenses
      .filter((license) => license.familyId === familyId)
      .sort((left, right) => Number(left.version) - Number(right.version));
  }

  private clearDefault(familyId: string | undefined, keepSlug?: string) {
    for (const license of this.licenses) {
      if (
        license.familyId === familyId &&
        license.isDefault &&
        license.slug !== keepSlug
      ) {
        license.isDefault = false;
        license.updatedAt = this.nextTimestamp();
      }
    }
  }

  private nextTimestamp(): string {
    this.clock += 60_000;
    return new Date(this.clock).toISOString();
  }
}
