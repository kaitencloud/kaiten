import type { License, LicenseWritable } from '@/api-client';
import type { LicenseMatrixBufferStoreActions } from '../store';
import type {
  MatrixCatalogue,
  MatrixGrantOp,
} from '../utils/license-matrix-grants.utils';
import type { MatrixNoteEntry } from '../utils/license-matrix-notes.utils';
import {
  type MatrixColumnPlan,
  matrixDraftBody,
  restatedEdits,
  restatedNoteEdits,
  unmarkedGrants,
} from '../utils/license-matrix-save.utils';

/** What the runner calls: the API, the copy of prices and rules, the buffer. */
export type MatrixSaveDeps = {
  actions: Pick<
    LicenseMatrixBufferStoreActions,
    | 'discardEdits'
    | 'discardNoteEdits'
    | 'finishCopy'
    | 'markPartlyWritten'
    | 'restate'
    | 'restateNotes'
    | 'settleWrite'
    | 'startCopy'
  >;
  catalogue: MatrixCatalogue;
  /**
   * Gives a draft what its base sells, from where a copy stopped: absent
   * where there is nothing to copy (billing off and no conversion rule). The
   * grants a draft is to hold are not this: the buffer keeps them, as edits
   * of the draft and, for those no cell marks, with the unfinished draft
   * (`startCopy`), until each is written.
   */
  copy?: {
    /** Checks, before the draft exists, that the base's prices can be copied. */
    check: (baseSlug: string) => Promise<void>;
    run: (baseSlug: string, draftSlug: string) => Promise<void>;
  };
  createLicense: (body: LicenseWritable) => Promise<License & { slug: string }>;
  /**
   * Whether a version is still a draft, read from the server just before the
   * save writes on it: the API takes a grant on a published version too.
   */
  isDraft: (licenseSlug: string) => Promise<boolean>;
  writeGrant: (licenseSlug: string, op: MatrixGrantOp) => Promise<void>;
  /** One write of a version's notes: each entry replaces its cell's. */
  writeNotes: (
    licenseSlug: string,
    entries: MatrixNoteEntry[],
  ) => Promise<void>;
};

export type MatrixSaveOutcome = {
  /** The published or archived versions whose note texts were written in place. */
  notesWritten?: string[];
  /** The versions written, each with the column's version its edits were made on. */
  written: Array<{ familyKey: string; slug: string; sourceSlug: string }>;
  /** What stopped the save, and the column it stopped on. */
  failure?: { error: unknown; plan: MatrixColumnPlan };
};

/**
 * The version a save was to continue is no longer a draft: published (or
 * archived) by someone else between the save's read and its first write.
 * Nothing is written on it, and the edits stay where they were.
 */
export class MatrixVersionNotDraftError extends Error {
  constructor(readonly version: string | undefined) {
    super(`License version ${version ?? ''} is no longer a draft`);
    this.name = 'MatrixVersionNotDraftError';
  }
}

/**
 * The note texts of a published or archived column, written on it in place:
 * nothing else of the column moves, its values and marks being another plan's.
 */
async function runInPlace(plan: MatrixColumnPlan, deps: MatrixSaveDeps) {
  const { entries, moved } = plan.notes;
  if (entries.length > 0) await deps.writeNotes(plan.sourceSlug, entries);
  deps.actions.discardNoteEdits(moved);
}

/**
 * Stops before anything is written on an existing version that is no longer
 * a draft. The check and the first write are two requests: this narrows the
 * race with a publication elsewhere, it does not close it.
 */
async function assertStillDraft(
  plan: MatrixColumnPlan,
  targetSlug: string,
  deps: MatrixSaveDeps,
) {
  if (await deps.isDraft(targetSlug)) return;
  const target =
    plan.sources.find((source) => source.slug === targetSlug)?.license ??
    plan.draft;
  throw new MatrixVersionNotDraftError(target?.version);
}

/**
 * Brings one version to its target: the new draft first when there is one,
 * remembered as unfinished with the grants it is to get that no cell marks
 * (an existing version is read again first, and left alone if it is no
 * longer a draft), the edits of the plan's columns, and their notes, restated
 * on the version written, then each grant write, which drops its own edit (or
 * unmarked grant) once it went through, then one write of the notes, then
 * the copy of the base's prices and rules. Nothing is published.
 *
 * Only the edits the plan carried leave the buffer, each while its cell still
 * holds it as the save read it: one made while the save runs stays, on the
 * version it was made on, and the next save writes it.
 */
async function runColumn(
  plan: MatrixColumnPlan,
  deps: MatrixSaveDeps,
  onWritten: (slug: string) => void,
) {
  // A draft the buffer kept as unfinished, and that is no longer one, is not
  // finished by the matrix.
  for (const slug of plan.forget) deps.actions.finishCopy(slug);
  let targetSlug = plan.targetSlug;
  if (plan.create) {
    // What there is to copy is checked before anything is created, so that a
    // refusal leaves nothing behind.
    await deps.copy?.check(plan.sourceSlug);
    const draft = await deps.createLicense(matrixDraftBody(plan.source));
    targetSlug = draft.slug;
    deps.actions.startCopy(targetSlug, {
      baseSlug: plan.sourceSlug,
      familyKey: plan.familyKey,
      unmarked: unmarkedGrants(plan, deps.catalogue),
    });
  }
  if (!targetSlug) {
    // Nothing to write: the edits read what the version already holds.
    deps.actions.discardEdits(plan.edits);
    deps.actions.discardNoteEdits(plan.notes.moved);
    return;
  }
  if (!plan.create) await assertStillDraft(plan, targetSlug, deps);
  onWritten(targetSlug);

  const restated = restatedEdits(plan, targetSlug, deps.catalogue);
  deps.actions.restate(plan.edits, targetSlug, restated);
  // A new draft's notes, its base's included, are its edits from here on:
  // after a failure they are written there by the next save, not copied again.
  const notes = restatedNoteEdits(plan, targetSlug);
  deps.actions.restateNotes(plan.notes.moved, targetSlug, notes);
  // A draft that existed holds part of the changes from its first write on,
  // until the column is done: what discarding would leave there. A new draft
  // is remembered as unfinished already.
  const existing = plan.create ? undefined : targetSlug;
  const wrote = () => {
    if (existing) deps.actions.markPartlyWritten(existing);
  };
  for (const op of plan.ops) {
    await deps.writeGrant(targetSlug, op);
    wrote();
    deps.actions.settleWrite(
      targetSlug,
      op.entitlementSlug,
      restated.find((edit) => edit.entitlementSlug === op.entitlementSlug),
    );
  }
  // After the grants: a grant removed for a mark must be gone first, and a
  // grant made clears its cell's mark on the server anyway.
  if (plan.notes.entries.length > 0) {
    await deps.writeNotes(targetSlug, plan.notes.entries);
    wrote();
  }
  deps.actions.discardNoteEdits(notes);
  if (plan.copyFrom) {
    // The prices come after the grants: a price meters an entitlement the
    // version must grant.
    await deps.copy?.run(plan.copyFrom, targetSlug);
  }
  deps.actions.finishCopy(targetSlug);
}

/**
 * Runs a save, version after version, and stops at the first failure: what
 * was written stays, and what is left stays in the buffer, on the version it
 * is to be written on, with the other edits of that version. A blocked
 * column is left as it is, and so is every edit the plans did not carry.
 */
export async function runMatrixSave(
  plans: readonly MatrixColumnPlan[],
  deps: MatrixSaveDeps,
): Promise<MatrixSaveOutcome> {
  const written: MatrixSaveOutcome['written'] = [];
  const notesWritten: string[] = [];
  for (const plan of plans) {
    if (plan.blocked) continue;
    try {
      if (plan.inPlace) {
        await runInPlace(plan, deps);
        notesWritten.push(plan.sourceSlug);
        continue;
      }
      await runColumn(plan, deps, (slug) =>
        written.push({
          familyKey: plan.familyKey,
          slug,
          sourceSlug: plan.sourceSlug,
        }),
      );
    } catch (error) {
      return { failure: { error, plan }, notesWritten, written };
    }
  }
  return { notesWritten, written };
}
