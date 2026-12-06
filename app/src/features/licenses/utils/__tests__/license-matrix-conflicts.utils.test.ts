import { describe, expect, it } from 'vite-plus/test';
import type { MatrixNoteEdit } from '../../store/license-matrix-buffer-store';
import {
  findMatrixConflicts,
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

/** The plans the review shows, from the versions as it read them. */
function reviewed(
  versions: MatrixVersionState[],
  notes: MatrixNoteEdit[] = [],
  draftSlug: string | undefined = 'pro-v2',
) {
  const edits = [edit('pro', 'seats', limit(50), limit(80))];
  return {
    edits,
    plans: planMatrixSave(
      touchedColumns(edits, new Map(), () => draftSlug, notes),
      new Map(versions.map((item) => [item.license.slug ?? '', item])),
      new Map(),
      { aiAvailable: true, catalogue },
    ),
  };
}

const freshOf = (...versions: MatrixVersionState[]) =>
  new Map(versions.map((item) => [item.license.slug ?? '', item]));

const grantsOf = (...versions: MatrixVersionState[]) =>
  new Map(versions.map((item) => [item.license.slug ?? '', item.grants]));

describe('findPlanConflicts', () => {
  it('lists a cell of the continued draft someone saved between the review and the click', () => {
    const { edits, plans } = reviewed([pro, proDraft(60)]);
    expect(plans[0]?.changes).toEqual([
      { after: limit(80), before: limit(60), entitlementSlug: 'seats' },
    ]);

    const found = findPlanConflicts(plans, freshOf(pro, proDraft(70)), catalogue);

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

    expect(
      findPlanConflicts(plans, freshOf(pro, proDraft(60)), catalogue).conflicts,
    ).toEqual([]);
    expect(
      findPlanConflicts(plans, freshOf(pro, proDraft(80)), catalogue).conflicts,
    ).toEqual([]);
  });

  it('lists a note of the continued draft saved otherwise since the review', () => {
    const { plans } = reviewed([pro, proDraft(60)], [markOnPro]);

    const found = findPlanConflicts(
      plans,
      freshOf(pro, proDraft(60, { branding: note('Their wording') })),
      catalogue,
    );

    expect(found.noteConflicts).toEqual([
      {
        drops: [markOnPro],
        edit: expect.objectContaining({
          after: note('', true),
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

    const byPlan = findPlanConflicts(plans, freshOf(moved), catalogue).conflicts;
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

    expect(findPlanConflicts(plans, freshOf(pro, gone), catalogue)).toEqual({
      conflicts: [],
      noteConflicts: [],
    });
    expect(
      findPlanConflicts(
        plans.map((plan) => ({ ...plan, blocked: 'archived' as const })),
        freshOf(pro, proDraft(70)),
        catalogue,
      ).conflicts,
    ).toEqual([]);
  });
});
