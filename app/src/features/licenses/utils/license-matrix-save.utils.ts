import type { License, LicenseWritable } from '@/api-client';
import type { MatrixEdit } from '../store/license-matrix-buffer-store';
import { getCommercialFieldsToCopy } from './license-commercial.utils';
import {
  cellOfGrants,
  type MatrixCatalogue,
} from './license-matrix-grants.utils';
import { sameMatrixValue } from './license-matrix-edit.utils';
import {
  type Group,
  isDraft,
  type Member,
  planGroup,
  stateOf,
} from './license-matrix-save-plan.utils';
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
  MatrixPlanContext,
  MatrixPlannedChange,
  MatrixPlanSource,
  MatrixVersionState,
} from './license-matrix-save.types';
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
 * family: the second published column that asks for one waits for the next.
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

  for (const touch of touches) {
    const source = fresh.get(touch.sourceSlug);
    if (!source) continue;
    const draft = touch.draftSlug ? fresh.get(touch.draftSlug) : undefined;
    const member: Member = {
      draft: isDraft(draft) ? draft : undefined,
      source,
      touch,
    };
    const alone = `column:${touch.sourceSlug}`;
    const edited = touch.edits.length > 0;
    const state = stateOf(source.license);
    if (source.gone || state === 'ARCHIVED') {
      add(
        alone,
        member,
        edited ? { block: source.gone ? 'gone' : 'archived' } : {},
      );
    } else if (state === 'DRAFT') {
      add(`version:${touch.sourceSlug}`, member);
    } else if (!edited) {
      add(alone, member);
    } else {
      member.choice = resolveChoice(touch.sourceSlug, member.draft, choices);
      const key =
        member.choice.kind === 'continue'
          ? `version:${member.choice.draftSlug}`
          : `new:${touch.familyKey}`;
      const started = key.startsWith('new:') ? groups.get(key) : undefined;
      if (started) {
        add(alone, member, {
          block: 'secondNewDraft',
          startedFrom: started.members[0]?.source.license,
        });
      } else {
        add(key, member);
      }
    }
  }
  return [...groups].map(([key, group]) =>
    planGroup(key, group, fresh, context),
  );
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
