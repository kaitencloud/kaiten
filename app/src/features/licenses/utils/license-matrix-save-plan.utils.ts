import type { License } from '@/api-client';
import { isAiEntitlement } from '@/domains/ai-credits';
import type {
  MatrixEdit,
  MatrixNoteEdit,
} from '../store/license-matrix-buffer-store';
import {
  applyMatrixEdits,
  cellOfGrants,
  copiedLeft,
  diffMatrixGrants,
  type MatrixCatalogue,
  type MatrixGrantMap,
} from './license-matrix-grants.utils';
import type { MatrixNoteMap } from './license-matrix-notes.utils';
import { sameMatrixValue } from './license-matrix-edit.utils';
import {
  copiedOnly,
  draftStartNotes,
  EMPTY_NOTE_PLAN,
  marksOf,
  planNotes,
  settleMarks,
} from './license-matrix-save-notes.utils';
import type { MatrixSaveTouch } from './license-matrix-save-touches.utils';
import type {
  MatrixColumnBlock,
  MatrixColumnPlan,
  MatrixDraftChoice,
  MatrixPlanContext,
  MatrixPlannedChange,
  MatrixVersionState,
} from './license-matrix-save.types';

/**
 * The plan of one version a save writes on, from the columns whose edits go
 * there: `planMatrixSave` (`license-matrix-save.utils.ts`) groups them.
 */

const EMPTY: MatrixGrantMap = new Map();
const EMPTY_NOTES: MatrixNoteMap = new Map();

export const stateOf = (license: License) =>
  license.lifecycleState ?? 'PUBLISHED';

export const isDraft = (
  version: MatrixVersionState | undefined,
): version is MatrixVersionState =>
  !!version && !version.gone && stateOf(version.license) === 'DRAFT';

/**
 * Each cell edited, from what the version written holds to what it gets, and
 * each grant it holds that a mark of `notes` removes, as "to decide".
 */
function plannedChanges(
  edits: readonly MatrixEdit[],
  current: MatrixGrantMap,
  { notes, target }: { notes: MatrixNoteMap; target: MatrixGrantMap },
  catalogue: MatrixCatalogue,
): MatrixPlannedChange[] {
  const removed = (slug: string) =>
    !!notes.get(slug)?.toDecide && current.has(slug) && !target.has(slug);
  const slugs = new Set(edits.map((edit) => edit.entitlementSlug));
  for (const slug of notes.keys()) if (removed(slug)) slugs.add(slug);
  return [...slugs].flatMap((entitlementSlug): MatrixPlannedChange[] => {
    const before = cellOfGrants(catalogue, current, entitlementSlug);
    const after = removed(entitlementSlug)
      ? ({ kind: 'toDecide' } as const)
      : cellOfGrants(catalogue, target, entitlementSlug);
    if (!before || !after) return [];
    if (after.kind === 'toDecide') {
      return before.kind === 'combined'
        ? []
        : [{ after, before, entitlementSlug }];
    }
    if (before.kind === 'combined' || after.kind === 'combined') return [];
    return sameMatrixValue(before, after)
      ? []
      : [{ after, before, entitlementSlug }];
  });
}

/** The edits of several columns, one after the other: the last one wins a cell. */
const applyInOrder = (
  start: MatrixGrantMap,
  layers: readonly (readonly MatrixEdit[])[],
  catalogue: MatrixCatalogue,
): MatrixGrantMap =>
  layers.reduce<MatrixGrantMap>(
    (grants, edits) => applyMatrixEdits(grants, edits, catalogue),
    start,
  );

/**
 * The checks of a copy of a version, for a draft made from a base: an AI
 * grant is not written while AI credits are off (`assertCopiableGrants`), and
 * a price copied must meter an entitlement the draft grants. They hold the
 * plan before anything is created, so a refusal leaves nothing behind.
 */
function withCopyChecks(
  plan: MatrixColumnPlan,
  { aiAvailable, catalogue, meteredBy }: MatrixPlanContext,
): MatrixColumnPlan {
  if (!plan.copyFrom || plan.blocked) return plan;
  const writesAi = plan.ops.some((op) => {
    const type = catalogue.get(op.entitlementSlug)?.type;
    return op.kind !== 'remove' && type !== undefined && isAiEntitlement(type);
  });
  if (!aiAvailable && writesAi) return { ...plan, blocked: 'aiUnavailable' };
  const metered = (meteredBy?.get(plan.copyFrom) ?? []).filter(
    (slug) => !plan.target.has(slug),
  );
  return metered.length > 0
    ? { ...plan, blocked: 'meteredByPrice', metered }
    : plan;
}

export type Member = {
  /** The note edits of `notes`, as the buffer holds them: what leaves it once written. */
  carried: MatrixNoteEdit[];
  choice?: MatrixDraftChoice;
  /** The family's draft, while it is one. */
  draft?: MatrixVersionState;
  /**
   * The note edits of the column that go where its values go: all of them in
   * a draft column, the marks in a published one (its texts are written in
   * place, `planInPlaceNotes`).
   */
  notes: MatrixNoteEdit[];
  source: MatrixVersionState;
  touch: MatrixSaveTouch;
};

export type Group = {
  block?: MatrixColumnBlock;
  members: Member[];
  startedFrom?: License;
};

type Common = Omit<
  MatrixColumnPlan,
  | 'changes'
  | 'copied'
  | 'copyFrom'
  | 'create'
  | 'current'
  | 'notes'
  | 'ops'
  | 'target'
  | 'targetSlug'
>;

/**
 * The draft a group writes on: its columns' edits applied in order, on what
 * it holds. On a draft a save left unfinished, what is left of the grants it
 * copied and no cell marks comes first (`copiedLeft`); everything else it
 * still lacks is an edit of the buffer, so a cell put back is not written.
 */
function planOnVersion(
  common: Common,
  members: readonly Member[],
  on: MatrixVersionState,
  context: MatrixPlanContext,
): MatrixColumnPlan {
  const slug = on.license.slug ?? '';
  const edits = members.map((member) => member.touch.edits);
  const copy = members.find((member) => member.touch.sourceSlug === slug)?.touch
    .copy;
  const { left } = copy
    ? copiedLeft(copy.unmarked, on.grants, context.catalogue)
    : { left: EMPTY };
  const layers = members.map((member) => ({
    edits: member.touch.edits,
    notes: member.notes,
  }));
  const settled = settleMarks(
    applyInOrder(new Map([...on.grants, ...left]), edits, context.catalogue),
    planNotes({
      current: on.notes,
      layers: layers.map((layer) => layer.notes),
      moved: members.flatMap((member) => member.carried),
      reviewed: on.notes,
      start: on.notes,
    }),
    layers,
    on.notes,
  );
  const target = settled.grants;
  return withCopyChecks(
    {
      ...common,
      changes: plannedChanges(
        edits.flat(),
        on.grants,
        { notes: settled.notes.target, target },
        context.catalogue,
      ),
      // What it writes as copied: listed, since no edit stands for it.
      copied: [...left].flatMap(([entitlementSlug, grant]) =>
        target.get(entitlementSlug) === grant ? [entitlementSlug] : [],
      ),
      copyFrom: copy?.baseSlug,
      create: false,
      current: on.grants,
      notes: settled.notes,
      ops: diffMatrixGrants(on.grants, target),
      target,
      targetSlug: slug,
    },
    context,
  );
}

/**
 * A new draft of a published column: it starts with nothing and is given
 * every grant of the target, the ones copied from its base included. A column
 * whose edits change nothing makes no draft.
 */
function planNewDraft(
  common: Common,
  member: Member,
  context: MatrixPlanContext,
): MatrixColumnPlan {
  const { source } = member;
  const { edits, notes } = member.touch;
  const settled = settleMarks(
    applyInOrder(source.grants, [edits], context.catalogue),
    // It takes its base's notes, with the column's own on top: their texts
    // are written in place on the base too.
    planNotes({
      current: EMPTY_NOTES,
      layers: [notes],
      moved: member.carried,
      reviewed: source.notes,
      start: draftStartNotes(source),
    }),
    [{ edits, notes }],
    source.notes,
  );
  const target = settled.grants;
  const changes = plannedChanges(
    edits,
    source.grants,
    { notes: settled.notes.target, target },
    context.catalogue,
  );
  // A mark alone makes the draft too: only a draft has cells to decide.
  if (changes.length === 0 && marksOf(notes).length === 0) {
    return {
      ...common,
      changes,
      copied: [],
      copyFrom: undefined,
      create: false,
      current: source.grants,
      notes: EMPTY_NOTE_PLAN,
      ops: [],
      target,
      targetSlug: undefined,
    };
  }
  return withCopyChecks(
    {
      ...common,
      changes,
      copied: [],
      copyFrom: common.sourceSlug,
      create: true,
      current: EMPTY,
      notes: {
        ...settled.notes,
        copied: copiedOnly(settled.notes, source.notes),
      },
      ops: diffMatrixGrants(EMPTY, target),
      target,
      targetSlug: undefined,
    },
    context,
  );
}

export function planGroup(
  key: string,
  group: Group,
  fresh: ReadonlyMap<string, MatrixVersionState>,
  context: MatrixPlanContext,
): MatrixColumnPlan {
  // The published columns first, the draft's own edits last: they win a cell.
  const members = [...group.members].sort(
    (a, b) => Number(isDraft(a.source)) - Number(isDraft(b.source)),
  );
  const first = members[0]!;
  const common: Common = {
    blocked: group.block,
    draft: first.draft?.license,
    edits: members.flatMap((member) => member.touch.edits),
    familyKey: first.touch.familyKey,
    forget: members
      .filter((member) => member.touch.copy && !isDraft(member.source))
      .map((member) => member.touch.sourceSlug),
    metered: [],
    source: first.source.license,
    sourceSlug: first.touch.sourceSlug,
    sources: members.map((member) => ({
      choice: member.choice,
      license: member.source.license,
      slug: member.touch.sourceSlug,
    })),
    startedFrom: group.startedFrom,
  };
  const on = fresh.get(key.slice('version:'.length));
  if (key.startsWith('version:') && isDraft(on)) {
    return planOnVersion(common, members, on, context);
  }
  if (key.startsWith('new:')) {
    return planNewDraft(common, first, context);
  }
  // A column alone: blocked, or a draft left unfinished that is no longer one.
  const target = applyInOrder(
    first.source.grants,
    [first.touch.edits],
    context.catalogue,
  );
  return {
    ...common,
    changes: plannedChanges(
      first.touch.edits,
      first.source.grants,
      { notes: EMPTY_NOTES, target },
      context.catalogue,
    ),
    copied: [],
    copyFrom: undefined,
    create: false,
    current: first.source.grants,
    // Listed, not written: the column is blocked, or has nothing to write.
    notes: planNotes({
      current: first.source.notes,
      layers: [first.notes],
      moved: first.carried,
      reviewed: first.source.notes,
      start: first.source.notes,
    }),
    ops: [],
    target: first.source.grants,
    targetSlug: undefined,
  };
}
