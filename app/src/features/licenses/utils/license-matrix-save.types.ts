import type { License } from '@/api-client';
import type {
  MatrixCatalogue,
  MatrixGrantMap,
  MatrixGrantOp,
} from './license-matrix-grants.utils';
import type { MatrixEditValue } from './license-matrix-edit.utils';

/** The shapes of the matrix's save: what it reads, what it is asked, and what it plans. */

/** A version as the save reads it just before writing; `gone` when it was deleted since the matrix read it. */
export type MatrixVersionState = {
  gone?: boolean;
  grants: MatrixGrantMap;
  license: License;
};

/** Where the edits of a published column go when its family has a draft. */
export type MatrixDraftChoice =
  | { kind: 'continue'; draftSlug: string }
  | { kind: 'new' };

/**
 * Why a column cannot be saved: its edits stay in the buffer.
 *
 * - `archived`: the version is archived.
 * - `gone`: the version was deleted since the matrix read it.
 * - `aiUnavailable`: a new draft would grant AI credits while they are off.
 * - `meteredByPrice`: a price the draft copies meters an entitlement it would not grant.
 * - `secondNewDraft`: the save already starts a draft of the family.
 */
export type MatrixColumnBlock =
  | 'aiUnavailable'
  | 'archived'
  | 'gone'
  | 'meteredByPrice'
  | 'secondNewDraft';

/** One column whose edits a plan writes. */
export type MatrixPlanSource = {
  /** For a published column: where its changes go. */
  choice?: MatrixDraftChoice;
  license: License;
  slug: string;
};

/** One cell as the review lists it: what the version written holds, and what it gets. */
export type MatrixPlannedChange = {
  after: MatrixEditValue;
  before: MatrixEditValue;
  entitlementSlug: string;
};

/**
 * What saving writes on one version. Every column whose edits go to the same
 * version is in one plan, so two plans never write on the same version: a
 * draft column, and each published column that continues it.
 */
export type MatrixColumnPlan = {
  blocked?: MatrixColumnBlock;
  changes: MatrixPlannedChange[];
  /**
   * On a draft a save left unfinished: the grants it writes as they were
   * copied from its base, which no cell marks (a `BOOLEAN` at `false`, an
   * entitlement the catalogue lost or a combined one), by entitlement slug.
   */
  copied: string[];
  /** The base whose active prices (and conversion rules) the draft takes. */
  copyFrom: string | undefined;
  /** A new draft is made from `source` before anything is written. */
  create: boolean;
  /** What the version written holds now: nothing for a new draft. */
  current: MatrixGrantMap;
  /** The family's draft, while it is one: a published column may continue it. */
  draft: License | undefined;
  familyKey: string;
  /** Drafts the buffer keeps as unfinished that are no longer drafts: forgotten. */
  forget: string[];
  /** For `meteredByPrice`: the entitlements the base's prices meter that the draft drops. */
  metered: string[];
  ops: MatrixGrantOp[];
  /** The first of `sources`: for a new draft, its base. */
  source: License;
  sourceSlug: string;
  /** The columns whose edits it writes: published ones first, the draft's own last. */
  sources: MatrixPlanSource[];
  /** For `secondNewDraft`: the base of the draft the save already starts. */
  startedFrom?: License;
  target: MatrixGrantMap;
  /** The version written, or nothing until the new draft exists. */
  targetSlug: string | undefined;
};

export type MatrixPlanContext = {
  aiAvailable: boolean;
  catalogue: MatrixCatalogue;
  /** The entitlements the copiable prices of each base meter, where billing is on. */
  meteredBy?: ReadonlyMap<string, readonly string[]>;
};
