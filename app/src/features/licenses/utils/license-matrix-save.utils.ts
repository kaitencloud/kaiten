import type { License, LicenseWritable } from '@/api-client';
import type { MatrixEdit } from '../store/license-matrix-buffer-store';
import { getCommercialFieldsToCopy } from './license-commercial.utils';
import {
  cellOfGrants,
  type MatrixCatalogue,
  type MatrixGrantMap,
} from './license-matrix-grants.utils';
import { sameMatrixValue } from './license-matrix-edit.utils';
import {
  type Group,
  isDraft,
  type Member,
  planGroup,
  stateOf,
} from './license-matrix-save-plan.utils';
import {
  marksOf,
  marksOnDraft,
  planInPlaceNotes,
} from './license-matrix-save-notes.utils';
import type { MatrixSaveTouch } from './license-matrix-save-touches.utils';
import type {
  MatrixColumnPlan,
  MatrixDraftChoice,
  MatrixPlanContext,
  MatrixVersionState,
} from './license-matrix-save.types';

export type {
  MatrixColumnBlock,
  MatrixColumnPlan,
  MatrixDraftChoice,
  MatrixNotePlan,
  MatrixPlanContext,
  MatrixPlannedChange,
  MatrixPlannedNoteChange,
  MatrixPlanSource,
  MatrixVersionState,
} from './license-matrix-save.types';
export { restatedNoteEdits } from './license-matrix-save-notes.utils';
export {
  type MatrixSaveTouch,
  touchedColumns,
  versionsToRead,
} from './license-matrix-save-touches.utils';

/**
 * The save of the matrix, as pure functions: from what the versions hold now
 * and the edits of the buffer, what to write. Each version written has a
 * target, its grants with the edits of every column that goes to it applied,
 * and the save sends only what separates the version from that target. Run
 * again after a failure, it finds the draft the first run made and completes
 * it.
 */

/**
 * Where the changes of a published column go: the family's draft unless the
 * person chose another, since a second draft of the same family is the
 * surprise. A draft deleted or published since is no longer offered.
 */
function resolveChoice(
  sourceSlug: string,
  draft: MatrixVersionState | undefined,
  choices: ReadonlyMap<string, MatrixDraftChoice>,
): MatrixDraftChoice {
  if (!draft || choices.get(sourceSlug)?.kind === 'new') return { kind: 'new' };
  return { draftSlug: draft.license.slug ?? '', kind: 'continue' };
}

/**
 * What saving writes, from the versions as they were just read: one plan per
 * version written. The matrix never writes on a published version: its edits
 * go to a new draft made from it, or to the family's draft. A draft column is
 * written in place, with the published columns that continue it; an archived
 * or deleted one is not written. One save starts at most one draft of a
 * family: once a column's plan creates one, a later published column that
 * asks for another waits for the next save. A column whose new draft is
 * blocked, or would change nothing, creates none and does not hold the next.
 *
 * The note texts of a published or archived column are a plan of their own,
 * written on that version in place, after the others; its marks go with its
 * values.
 */
export function planMatrixSave(
  touches: readonly MatrixSaveTouch[],
  fresh: ReadonlyMap<string, MatrixVersionState>,
  choices: ReadonlyMap<string, MatrixDraftChoice>,
  context: MatrixPlanContext,
): MatrixColumnPlan[] {
  const groups = new Map<string, Group>();
  const add = (
    key: string,
    member: Member,
    extra: Omit<Group, 'members'> = {},
  ) =>
    groups.set(key, {
      ...groups.get(key),
      ...extra,
      members: [...(groups.get(key)?.members ?? []), member],
    });

  const inPlace: MatrixColumnPlan[] = [];
  for (const touch of touches) {
    const source = fresh.get(touch.sourceSlug);
    if (!source) continue;
    const draft = touch.draftSlug ? fresh.get(touch.draftSlug) : undefined;
    const state = stateOf(source.license);
    const inDraft = !source.gone && state === 'DRAFT';
    const notes = inDraft || source.gone ? touch.notes : marksOf(touch.notes);
    const member: Member = {
      // `notes` may be restated on the family's draft (`marksOnDraft`); the
      // buffer holds them as they are here.
      carried: notes,
      draft: isDraft(draft) ? draft : undefined,
      notes,
      source,
      touch,
    };
    if (!inDraft) {
      const texts = planInPlaceNotes(source, touch.notes, touch.familyKey);
      if (texts) inPlace.push(texts);
    }
    const alone = `column:${touch.sourceSlug}`;
    const edited = touch.edits.length > 0 || member.notes.length > 0;
    if (source.gone || state === 'ARCHIVED') {
      if (edited || touch.copy) {
        add(
          alone,
          member,
          edited ? { block: source.gone ? 'gone' : 'archived' } : {},
        );
      }
    } else if (state === 'DRAFT') {
      add(`version:${touch.sourceSlug}`, member);
    } else if (!edited) {
      if (touch.copy) add(alone, member);
    } else {
      member.choice = resolveChoice(touch.sourceSlug, member.draft, choices);
      if (member.choice.kind === 'continue' && member.draft) {
        member.notes = marksOnDraft(member.notes, member.draft.notes);
      }
      // A new draft is one column's alone: whether it holds the family's one
      // new draft of this save is known once it is planned.
      add(
        member.choice.kind === 'continue'
          ? `version:${member.choice.draftSlug}`
          : `new:${touch.sourceSlug}`,
        member,
      );
    }
  }

  // The base of the draft each family already starts in this save.
  const started = new Map<string, License>();
  const plans = [...groups].map(([key, group]) => {
    if (!key.startsWith('new:')) return planGroup(key, group, fresh, context);
    const { source, touch } = group.members[0]!;
    const startedFrom = started.get(touch.familyKey);
    if (startedFrom) {
      return planGroup(
        `column:${touch.sourceSlug}`,
        { ...group, block: 'secondNewDraft', startedFrom },
        fresh,
        context,
      );
    }
    const plan = planGroup(key, group, fresh, context);
    if (plan.create && !plan.blocked) {
      started.set(touch.familyKey, source.license);
    }
    return plan;
  });
  return [...plans, ...inPlace];
}

/** What a plan writes on a cell of the version, as an edit of it; nothing when no cell marks it. */
function restatedEdit(
  plan: MatrixColumnPlan,
  op: MatrixColumnPlan['ops'][number],
  targetSlug: string,
  catalogue: MatrixCatalogue,
): MatrixEdit | undefined {
  const before = cellOfGrants(catalogue, plan.current, op.entitlementSlug);
  const after = cellOfGrants(catalogue, plan.target, op.entitlementSlug);
  if (!before || !after || before.kind === 'combined') return undefined;
  if (after.kind === 'combined' || sameMatrixValue(before, after)) {
    return undefined;
  }
  return {
    after,
    before,
    destination: 'version',
    entitlementSlug: op.entitlementSlug,
    familyKey: plan.familyKey,
    versionSlug: targetSlug,
  };
}

/**
 * The edits the buffer keeps for the version a column is written on, once it
 * is known: one per write still to send, from what the version holds now to
 * what it gets. Each write that goes through takes its own away, so after a
 * failure the buffer holds what is left, on the draft that was made, and the
 * next save completes that draft instead of making another. A grant no cell
 * marks (a `BOOLEAN` at `false` copied from the base reads like no grant) is
 * not an edit: `unmarkedGrants` keeps it.
 */
export function restatedEdits(
  plan: MatrixColumnPlan,
  targetSlug: string,
  catalogue: MatrixCatalogue,
): MatrixEdit[] {
  return plan.ops.flatMap((op) => {
    const edit = restatedEdit(plan, op, targetSlug, catalogue);
    return edit ? [edit] : [];
  });
}

/**
 * The grants a new draft is to get that no edit can stand for, which the
 * buffer keeps with the unfinished draft (`MatrixDraftCopy.unmarked`): every
 * other grant it is to get is restated as an edit of it.
 */
export function unmarkedGrants(
  plan: MatrixColumnPlan,
  catalogue: MatrixCatalogue,
): MatrixGrantMap {
  return new Map(
    plan.ops.flatMap((op) =>
      op.kind !== 'remove' && !restatedEdit(plan, op, '', catalogue)
        ? [[op.entitlementSlug, op.grant] as const]
        : [],
    ),
  );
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
