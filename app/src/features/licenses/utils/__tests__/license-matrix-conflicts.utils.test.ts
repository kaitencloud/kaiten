import { describe, expect, it } from 'vite-plus/test';
import type { MatrixNoteEdit } from '../../store/license-matrix-buffer-store';
import type { MatrixEdit } from '../../store/license-matrix-buffer-store';
import {
  findMatrixConflicts,
  findMovedColumns,
  findPlanConflicts,
  matrixConflictKey,
  uniqueConflicts,
} from '../license-matrix-conflicts.utils';
import type { MatrixNote } from '../license-matrix-notes.utils';
import {
  planMatrixSave,
  touchedColumns,
  type MatrixVersionState,
} from '../license-matrix-save.utils';
import {
  catalogue,
  edit,
  grant,
  limit,
  version,
} from './license-matrix-save.fixtures';

// The review shows what saving writes; the click reads again. Between the
// two, someone saves a cell of the version a plan writes on.

const pro = version('pro', '1', 'PUBLISHED', [grant('seats', limit(50))]);
const proDraft = (seats: number, notes: Record<string, MatrixNote> = {}) => ({
  ...version('pro-v2', '2', 'DRAFT', [grant('seats', limit(seats))]),
  notes: new Map(Object.entries(notes)),
});

const note = (text: string, toDecide = false): MatrixNote => ({
  note: text,
  toDecide,
});

const markOnPro: MatrixNoteEdit = {
  after: note('', true),
  before: note(''),
  entitlementSlug: 'branding',
  familyKey: 'pro',
  versionSlug: 'pro',
};

const freshOf = (...versions: MatrixVersionState[]) =>
  new Map(versions.map((item) => [item.license.slug ?? '', item]));

const grantsOf = (...versions: MatrixVersionState[]) =>
  new Map(versions.map((item) => [item.license.slug ?? '', item.grants]));

const seatsTo80 = [edit('pro', 'seats', limit(50), limit(80))];

/** The plans of a save from the versions as they are read: at the review, or at the click. */
function planOf(
  versions: MatrixVersionState[],
  notes: MatrixNoteEdit[] = [],
  draftSlug: string | undefined = 'pro-v2',
  edits: MatrixEdit[] = seatsTo80,
) {
  return planMatrixSave(
    touchedColumns(edits, new Map(), () => draftSlug, notes),
    freshOf(...versions),
    new Map(),
    { aiAvailable: true, catalogue },
  );
}

/** The plans the review shows, from the versions as it read them. */
function reviewed(
  versions: MatrixVersionState[],
  notes: MatrixNoteEdit[] = [],
  draftSlug: string | undefined = 'pro-v2',
) {
  return { edits: seatsTo80, plans: planOf(versions, notes, draftSlug) };
}

/** What the click finds, the versions read again and the plans built on them. */
function atClick(
  plans: ReturnType<typeof planOf>,
  versions: MatrixVersionState[],
  notes: MatrixNoteEdit[] = [],
  draftSlug: string | undefined = 'pro-v2',
) {
  return findPlanConflicts(
    plans,
    planOf(versions, notes, draftSlug),
    freshOf(...versions),
    catalogue,
  );
}

describe('findPlanConflicts', () => {
  it('lists a cell of the continued draft someone saved between the review and the click', () => {
    const { edits, plans } = reviewed([pro, proDraft(60)]);
    expect(plans[0]?.changes).toEqual([
      { after: limit(80), before: limit(60), entitlementSlug: 'seats' },
    ]);

    const found = atClick(plans, [pro, proDraft(70)]);

    expect(found.conflicts).toEqual([
      {
        drops: edits,
        edit: {
          after: limit(80),
          before: limit(60),
          destination: 'version',
          entitlementSlug: 'seats',
          familyKey: 'pro',
          versionSlug: 'pro-v2',
        },
        now: limit(70),
      },
    ]);
    // The published version did not move: the check of the edits finds nothing.
    expect(findMatrixConflicts(edits, grantsOf(pro), catalogue)).toEqual([]);
  });

  it('finds nothing when the draft holds what the review showed, or already what saving writes', () => {
    const { plans } = reviewed([pro, proDraft(60)]);

    expect(atClick(plans, [pro, proDraft(60)]).conflicts).toEqual([]);
    expect(atClick(plans, [pro, proDraft(80)]).conflicts).toEqual([]);
  });

  it('lists a note of the continued draft saved otherwise since the review', () => {
    const { plans } = reviewed([pro, proDraft(60)], [markOnPro]);

    const found = atClick(
      plans,
      [pro, proDraft(60, { branding: note('Their wording') })],
      [markOnPro],
    );

    expect(found.noteConflicts).toEqual([
      {
        drops: [markOnPro],
        // What the click writes: the mark, on their text.
        edit: expect.objectContaining({
          after: note('Their wording', true),
          before: note(''),
          entitlementSlug: 'branding',
          versionSlug: 'pro-v2',
        }),
        now: note('Their wording'),
      },
    ]);
  });

  it('compares a new draft with its base, the key the check of the edits gives it too', () => {
    const { edits, plans } = reviewed([pro], [], undefined);
    expect(plans[0]?.create).toBe(true);
    const moved = version('pro', '1', 'PUBLISHED', [grant('seats', limit(75))]);

    const byPlan = atClick(plans, [moved], [], undefined).conflicts;
    const byEdit = findMatrixConflicts(edits, grantsOf(moved), catalogue);

    expect(byPlan.map(matrixConflictKey)).toEqual(
      byEdit.map(matrixConflictKey),
    );
    expect(
      uniqueConflicts([...byEdit, ...byPlan], matrixConflictKey),
    ).toHaveLength(1);
  });

  it('skips a plan that is blocked, and a version deleted since', () => {
    const { plans } = reviewed([pro, proDraft(60)]);
    const gone = { ...proDraft(70), gone: true };

    expect(atClick(plans, [pro, gone])).toEqual({
      conflicts: [],
      noteConflicts: [],
    });
    const blocked = (list: typeof plans) =>
      list.map((plan) => ({ ...plan, blocked: 'archived' as const }));
    const fresh = [pro, proDraft(70)];
    expect(
      findPlanConflicts(
        blocked(plans),
        blocked(planOf(fresh)),
        freshOf(...fresh),
        catalogue,
      ).conflicts,
    ).toEqual([]);
  });

  it('lists a cell of the continued draft the review showed unchanged, and someone saved before the click', () => {
    // Pro v1 published at 10, its draft v2 at 50; v1 set to 50: v2 already
    // holds it, so the review lists no change, and saving writes nothing there.
    const proAt10 = version('pro', '1', 'PUBLISHED', [grant('seats', limit(10))]);
    const edits = [edit('pro', 'seats', limit(10), limit(50))];
    const plansOf = (draft: MatrixVersionState) =>
      planMatrixSave(
        touchedColumns(edits, new Map(), () => 'pro-v2', []),
        freshOf(proAt10, draft),
        new Map(),
        { aiAvailable: true, catalogue },
      );
    const review = plansOf(proDraft(50));
    expect(review[0]?.changes).toEqual([]);
    expect(review[0]?.ops).toEqual([]);

    // Another session sets v2 to 70: the click's plan would write 50 over it.
    const click = plansOf(proDraft(70));
    const found = findPlanConflicts(
      review,
      click,
      freshOf(proAt10, proDraft(70)),
      catalogue,
    );

    expect(found.conflicts).toEqual([
      {
        drops: edits,
        edit: {
          after: limit(50),
          before: limit(50),
          destination: 'version',
          entitlementSlug: 'seats',
          familyKey: 'pro',
          versionSlug: 'pro-v2',
        },
        now: limit(70),
      },
    ]);
    // Neither the edit, made on v1, nor the review's list sees it alone.
    expect(findMatrixConflicts(edits, grantsOf(proAt10), catalogue)).toEqual(
      [],
    );
  });

  it('lists a note the click writes on the continued draft that moved since the review, though the review listed none', () => {
    const marked = proDraft(60, { branding: note('', true) });
    // The mark is already on v2: the review lists no note change.
    const { plans } = reviewed([pro, marked], [markOnPro]);
    expect(plans[0]?.notes.changes).toEqual([]);

    const cleared = proDraft(60, { branding: note('Settled') });
    const found = atClick(plans, [pro, cleared], [markOnPro]);

    expect(found.noteConflicts).toEqual([
      {
        drops: [markOnPro],
        edit: expect.objectContaining({
          before: note('', true),
          entitlementSlug: 'branding',
          versionSlug: 'pro-v2',
        }),
        now: note('Settled'),
      },
    ]);
  });
});

describe('findPlanConflicts, a mark on the continued draft', () => {
  const markSeatsOnPro: MatrixNoteEdit = {
    after: note('', true),
    before: note(''),
    entitlementSlug: 'seats',
    familyKey: 'pro',
    versionSlug: 'pro',
  };
  const draftWithout = {
    ...version('pro-v2', '2', 'DRAFT', []),
    notes: new Map<string, MatrixNote>(),
  };

  it('lists a grant someone saved where the mark goes, with the mark for Reload to drop', () => {
    // v2 grants no Seats: the review lists the mark only.
    const review = planOf([pro, draftWithout], [markSeatsOnPro], 'pro-v2', []);
    expect(review[0]?.ops).toEqual([]);

    // Another session grants Seats 70 on v2: saving would remove it.
    const click = planOf([pro, proDraft(70)], [markSeatsOnPro], 'pro-v2', []);
    expect(click[0]?.ops).toEqual([
      { entitlementSlug: 'seats', kind: 'remove' },
    ]);
    const found = findPlanConflicts(
      review,
      click,
      freshOf(pro, proDraft(70)),
      catalogue,
    );

    expect(found.conflicts).toEqual([
      {
        edit: expect.objectContaining({
          entitlementSlug: 'seats',
          versionSlug: 'pro-v2',
        }),
        marks: [markSeatsOnPro],
        now: limit(70),
      },
    ]);
    expect(found.conflicts[0]?.drops).toBeUndefined();
  });

  it('lists the grant a mark removes from the continued draft, as to decide', () => {
    const plans = planOf([pro, proDraft(60)], [markSeatsOnPro], 'pro-v2', []);

    expect(plans[0]?.ops).toEqual([
      { entitlementSlug: 'seats', kind: 'remove' },
    ]);
    expect(plans[0]?.changes).toEqual([
      { after: { kind: 'toDecide' }, before: limit(60), entitlementSlug: 'seats' },
    ]);
  });

  it('names no mark when a value wins the cell', () => {
    const { plans } = reviewed([pro, proDraft(60)]);

    const found = atClick(plans, [pro, proDraft(70)]);

    expect(found.conflicts[0]?.marks).toBeUndefined();
  });
});

describe('findMovedColumns', () => {
  it('finds a published column whose continued draft was published since the review', () => {
    const { plans } = reviewed([pro, proDraft(60)]);
    const published = version('pro-v2', '2', 'PUBLISHED', [
      grant('seats', limit(60)),
    ]);

    const click = planOf([pro, published]);
    expect(click[0]?.create).toBe(true);

    expect(findMovedColumns(plans, click)).toEqual(['pro']);
  });

  it('finds the same when that draft was deleted since', () => {
    const { plans } = reviewed([pro, proDraft(60)]);

    expect(
      findMovedColumns(plans, planOf([pro, { ...proDraft(60), gone: true }])),
    ).toEqual(['pro']);
  });

  it('finds nothing when every column goes where the review showed', () => {
    const { plans } = reviewed([pro, proDraft(60)]);

    expect(findMovedColumns(plans, planOf([pro, proDraft(70)]))).toEqual([]);
    expect(findMovedColumns(plans, plans)).toEqual([]);
  });
});
