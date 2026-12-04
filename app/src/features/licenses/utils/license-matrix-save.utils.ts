import type { License, LicenseWritable } from '@/api-client';
import { isAiEntitlement } from '@/domains/ai-credits';
import type { MatrixEdit } from '../store/license-matrix-buffer-store';
import { getCommercialFieldsToCopy } from './license-commercial.utils';
import {
  applyMatrixEdits,
  cellOfGrants,
  diffMatrixGrants,
  type MatrixCatalogue,
  type MatrixGrantMap,
  type MatrixGrantOp,
} from './license-matrix-grants.utils';
import {
  type MatrixEditValue,
  sameMatrixValue,
} from './license-matrix-edit.utils';

/**
 * The save of the matrix, as pure functions: from what the versions hold now
 * and the edits of the buffer, what to write. Each touched column has a
 * target, the grants of its version with the edits applied, and the save
 * sends only what separates the version written from that target. Run again
 * after a failure, it finds the draft the first run made and completes it.
 */

/** A version as the save reads it just before writing. */
export type MatrixVersionState = { grants: MatrixGrantMap; license: License };

/** Where the edits of a published column go when its family has a draft. */
export type MatrixDraftChoice =
  | { kind: 'continue'; draftSlug: string }
  | { kind: 'new' };

/** Why a column cannot be saved: its edits stay in the buffer. */
export type MatrixColumnBlock = 'aiUnavailable' | 'archived' | 'notADraft';

export type MatrixSaveColumn = {
  /** The version's base when it still waits for the prices of it. */
  copyFrom?: string;
  /** The draft the person chose to continue, read as fresh as the source. */
  draft?: MatrixVersionState;
  /** The edits of one version, the one the column shows. */
  edits: readonly MatrixEdit[];
  familyKey: string;
  source: MatrixVersionState;
};

/** One cell as the review lists it: what the version written holds, and what it gets. */
export type MatrixPlannedChange = {
  after: MatrixEditValue;
  before: MatrixEditValue;
  entitlementSlug: string;
};

export type MatrixColumnPlan = {
  blocked?: MatrixColumnBlock;
  changes: MatrixPlannedChange[];
  /** The base whose active prices (and conversion rules) the draft takes. */
  copyFrom: string | undefined;
  /** A new draft is made from `source` before anything is written. */
  create: boolean;
  /** What the version written holds now: nothing for a new draft. */
  current: MatrixGrantMap;
  familyKey: string;
  ops: MatrixGrantOp[];
  source: License;
  sourceSlug: string;
  target: MatrixGrantMap;
  /** The version written, or nothing until the new draft exists. */
  targetSlug: string | undefined;
};

const EMPTY: MatrixGrantMap = new Map();

const stateOf = (license: License) => license.lifecycleState ?? 'PUBLISHED';

type PlanContext = {
  aiAvailable: boolean;
  catalogue: MatrixCatalogue;
  choice: MatrixDraftChoice;
};

function plannedChanges(
  edits: readonly MatrixEdit[],
  start: MatrixGrantMap,
  catalogue: MatrixCatalogue,
): MatrixPlannedChange[] {
  return edits.flatMap((edit) => {
    const before = cellOfGrants(catalogue, start, edit.entitlementSlug);
    if (!before || before.kind === 'combined') return [];
    if (sameMatrixValue(before, edit.after)) return [];
    return [
      { after: edit.after, before, entitlementSlug: edit.entitlementSlug },
    ];
  });
}

function writeOn(
  column: MatrixSaveColumn,
  version: MatrixVersionState,
  catalogue: MatrixCatalogue,
) {
  const target = applyMatrixEdits(version.grants, column.edits, catalogue);
  return {
    changes: plannedChanges(column.edits, version.grants, catalogue),
    current: version.grants,
    ops: diffMatrixGrants(version.grants, target),
    target,
    targetSlug: version.license.slug,
  };
}

const grantsAiCredit = (target: MatrixGrantMap, catalogue: MatrixCatalogue) =>
  [...target.keys()].some((slug) => {
    const type = catalogue.get(slug)?.type;
    return type !== undefined && isAiEntitlement(type);
  });

/**
 * What saving one column writes. The matrix never writes on a published
 * version: its edits go to a new draft made from it, or to the family's draft
 * when the person chose to continue it. A draft column is written in place,
 * and an archived one is not written.
 */
export function planMatrixColumn(
  column: MatrixSaveColumn,
  { aiAvailable, catalogue, choice }: PlanContext,
): MatrixColumnPlan {
  const { source } = column;
  const common = {
    familyKey: column.familyKey,
    source: source.license,
    sourceSlug: source.license.slug ?? '',
  };
  const none = {
    changes: plannedChanges(column.edits, source.grants, catalogue),
    copyFrom: undefined,
    create: false,
    current: source.grants,
    ops: [],
    target: source.grants,
    targetSlug: undefined,
  };

  const state = stateOf(source.license);
  if (state === 'ARCHIVED') return { ...common, ...none, blocked: 'archived' };
  if (state === 'DRAFT') {
    return {
      ...common,
      ...writeOn(column, source, catalogue),
      copyFrom: column.copyFrom,
      create: false,
    };
  }
  if (choice.kind === 'continue') {
    const { draft } = column;
    if (!draft || stateOf(draft.license) !== 'DRAFT') {
      return { ...common, ...none, blocked: 'notADraft' };
    }
    return {
      ...common,
      ...writeOn(column, draft, catalogue),
      copyFrom: undefined,
      create: false,
    };
  }

  const fromSource = writeOn(column, source, catalogue);
  const plan: MatrixColumnPlan = {
    ...common,
    changes: fromSource.changes,
    copyFrom: common.sourceSlug,
    create: true,
    current: EMPTY,
    // A new draft starts with nothing: it is given every grant of the target,
    // the ones copied from its base included.
    ops: diffMatrixGrants(EMPTY, fromSource.target),
    target: fromSource.target,
    targetSlug: undefined,
  };
  // The check of a copy of a version (`assertCopiableGrants`): an AI grant is
  // not written while AI credits are off.
  return !aiAvailable && grantsAiCredit(plan.target, catalogue)
    ? { ...plan, blocked: 'aiUnavailable' }
    : plan;
}

/**
 * The edits the buffer keeps for the version a column is written on, once it
 * is known: one per write still to send, from what the version holds now to
 * what it gets. Each write that goes through takes its own away, so after a
 * failure the buffer holds what is left, on the draft that was made, and the
 * next save completes that draft instead of making another. A grant that
 * reads like no grant (a `BOOLEAN` at `false` copied from the base) cannot be
 * told apart from its absence there, and is not kept.
 */
export function restatedEdits(
  plan: MatrixColumnPlan,
  targetSlug: string,
  catalogue: MatrixCatalogue,
): MatrixEdit[] {
  return plan.ops.flatMap((op) => {
    const before = cellOfGrants(catalogue, plan.current, op.entitlementSlug);
    const after = cellOfGrants(catalogue, plan.target, op.entitlementSlug);
    if (!before || !after || before.kind === 'combined') return [];
    if (after.kind === 'combined' || sameMatrixValue(before, after)) return [];
    return [
      {
        after,
        before,
        destination: 'version' as const,
        entitlementSlug: op.entitlementSlug,
        familyKey: plan.familyKey,
        versionSlug: targetSlug,
      },
    ];
  });
}

/** What creates the new draft of a published version: its family, name, type and terms. */
export function matrixDraftBody(base: License): LicenseWritable {
  return {
    description: base.description,
    familyId: base.familyId,
    isDefault: false,
    // Stated: the API creates a published version when it is left out.
    lifecycleState: 'DRAFT',
    name: base.name,
    type: base.type,
    ...getCommercialFieldsToCopy(base),
  };
}

/** The edits of the buffer, version by version, in the order they were made. */
export function groupEditsByVersion(edits: readonly MatrixEdit[]) {
  const byVersion = new Map<string, MatrixEdit[]>();
  for (const edit of edits) {
    byVersion.set(edit.versionSlug, [
      ...(byVersion.get(edit.versionSlug) ?? []),
      edit,
    ]);
  }
  return byVersion;
}

/** One column a save touches: a version with edits, or a draft still waiting for its prices. */
export type MatrixSaveTouch = {
  copyFrom?: string;
  /** The family's draft, which a published column may continue. */
  draftSlug?: string;
  edits: MatrixEdit[];
  familyKey: string;
  sourceSlug: string;
};

/**
 * The columns a save touches, from the buffer: each version with edits, and
 * each draft a save made that still waits for the prices of its base.
 */
export function touchedColumns(
  edits: readonly MatrixEdit[],
  copies: ReadonlyMap<string, string>,
  draftOf: (familyKey: string) => string | undefined,
): MatrixSaveTouch[] {
  const touches = [...groupEditsByVersion(edits)].map(
    ([sourceSlug, cells]): MatrixSaveTouch => {
      const familyKey = cells[0]?.familyKey ?? '';
      const draftSlug = draftOf(familyKey);
      return {
        copyFrom: copies.get(sourceSlug),
        draftSlug: draftSlug === sourceSlug ? undefined : draftSlug,
        edits: cells,
        familyKey,
        sourceSlug,
      };
    },
  );
  for (const [draftSlug, baseSlug] of copies) {
    if (touches.some((touch) => touch.sourceSlug === draftSlug)) continue;
    touches.push({
      copyFrom: baseSlug,
      edits: [],
      familyKey: '',
      sourceSlug: draftSlug,
    });
  }
  return touches;
}

/** Every version a save reads again before it writes. */
export const versionsToRead = (touches: readonly MatrixSaveTouch[]) => [
  ...new Set(
    touches.flatMap((touch) =>
      touch.draftSlug
        ? [touch.sourceSlug, touch.draftSlug]
        : [touch.sourceSlug],
    ),
  ),
];

/**
 * The choice a published column starts with: continue the family's draft
 * when it has one, since a second draft of the same family is the surprise.
 */
export const defaultDraftChoice = (
  touch: MatrixSaveTouch,
): MatrixDraftChoice =>
  touch.draftSlug
    ? { draftSlug: touch.draftSlug, kind: 'continue' }
    : { kind: 'new' };

/** What saving writes, column by column, from the versions as they were just read. */
export function planMatrixSave(
  touches: readonly MatrixSaveTouch[],
  fresh: ReadonlyMap<string, MatrixVersionState>,
  choices: ReadonlyMap<string, MatrixDraftChoice>,
  context: Omit<PlanContext, 'choice'>,
): MatrixColumnPlan[] {
  return touches.flatMap((touch) => {
    const source = fresh.get(touch.sourceSlug);
    if (!source) return [];
    const choice = choices.get(touch.sourceSlug) ?? defaultDraftChoice(touch);
    const draft =
      choice.kind === 'continue' ? fresh.get(choice.draftSlug) : undefined;
    return [
      planMatrixColumn({ ...touch, draft, source }, { ...context, choice }),
    ];
  });
}
