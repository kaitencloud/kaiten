import type { License } from '@/api-client';
import type {
  MatrixCatalogue,
  MatrixGrantMap,
  MatrixGrantOp,
} from './license-matrix-grants.utils';
import type { MatrixNoteEdit } from '../store/license-matrix-buffer-notes';
import type { MatrixEdit } from '../store/license-matrix-buffer-store';
import type { MatrixEditValue } from './license-matrix-edit.utils';
import type {
  MatrixNote,
  MatrixNoteEntry,
  MatrixNoteMap,
} from './license-matrix-notes.utils';

/** The shapes of the matrix's save: what it reads, what it is asked, and what it plans. */

/** A version as the save reads it just before writing; `gone` when it was deleted since the matrix read it. */
export type MatrixVersionState = {
  gone?: boolean;
  grants: MatrixGrantMap;
  license: License;
  /** The notes of its cells: their text and their "to decide" mark. */
  notes: MatrixNoteMap;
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

/**
 * One cell as the review lists it: what the version written holds, and what
 * it gets, "to decide" where a mark removes its grant.
 */
export type MatrixPlannedChange = {
  after: MatrixEditValue | { kind: 'toDecide' };
  before: MatrixEditValue;
  entitlementSlug: string;
};

/** One cell's note as the review lists it: what the version written holds, and what it gets. */
export type MatrixPlannedNoteChange = {
  after: MatrixNote;
  before: MatrixNote;
  entitlementSlug: string;
};

/**
 * What saving writes of the notes of one version: one request, after the
 * grants, listing only the cells whose note changes.
 */
export type MatrixNotePlan = {
  /** The cells edited whose note changes, from what the version (or a new draft's base) holds. */
  changes: MatrixPlannedNoteChange[];
  /** For a new draft: the notes it takes from its base that no cell changed, by entitlement slug. */
  copied: string[];
  /** What the version written holds now: nothing for a new draft. */
  current: MatrixNoteMap;
  entries: MatrixNoteEntry[];
  /**
   * The note edits of the buffer the plan writes, as the save read them: they
   * go once it is known where, each only while its cell still holds it.
   */
  moved: MatrixNoteEdit[];
  target: MatrixNoteMap;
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
  /**
   * The grant edits of the buffer the plan writes, as the save read them: once
   * the version written is known they go, each only while its cell still
   * holds it, so an edit made while the save runs is never lost.
   */
  edits: MatrixEdit[];
  /** What the version written holds now: nothing for a new draft. */
  current: MatrixGrantMap;
  /** The family's draft, while it is one: a published column may continue it. */
  draft: License | undefined;
  familyKey: string;
  /** Drafts the buffer keeps as unfinished that are no longer drafts: forgotten. */
  forget: string[];
  /**
   * Only the text of notes, written in place on a published or archived
   * version: it changes nothing an instance sees. No grant is written.
   */
  inPlace?: boolean;
  /** For `meteredByPrice`: the entitlements the base's prices meter that the draft drops. */
  metered: string[];
  notes: MatrixNotePlan;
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
