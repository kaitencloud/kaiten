import Papa from 'papaparse';
import { describe, expect, it } from 'vite-plus/test';
import type { Entitlement } from '@/api-client';
import type { MatrixVersionGrants } from '../../queries/license-matrix-query-options';
import { isIncluded, matrixCellKey, type MatrixCellValue } from '../license-matrix-cells.utils';
import type { MatrixColumn } from '../license-matrix-columns.utils';
import { savedTotalBehind, thresholdOfGrant } from '../license-matrix-combined.utils';
import { buildMatrixCsv } from '../license-matrix-csv.utils';
import type { MatrixNote } from '../license-matrix-notes.utils';
import { indexMatrixNotes } from '../license-matrix-notes.utils';
import {
  buildMatrixRowGroups,
  cellOf,
  indexMatrixCatalogue,
  indexMatrixGrants,
  type MatrixCellContext,
  matrixDifferences,
  type MatrixUnsavedCells,
  readMatrixCell,
  rowsWithUnsavedEdits,
} from '../license-matrix-rows.utils';

// What the matrix shows of a cell: the saved value with the unsaved edit on
// top, and for a combined entitlement the total its sources make, as the API
// computes it for a licence version (`usage.CombineLimits`).

const entitlement = (slug: string, patch: Partial<Entitlement> = {}): Entitlement =>
  ({
    displayOrder: 0,
    entitlementGroups: [],
    id: `entitlement-${slug}`,
    name: slug[0]!.toUpperCase() + slug.slice(1),
    slug,
    type: 'NUMBER',
    ...patch,
  }) as Entitlement;

const number = (slug: string, value: number, overage?: number) => ({
  entitlementSlug: slug,
  limitCapExceededOveragePercent: overage ?? (value === -1 ? -1 : 0),
  unlimited: value === -1,
  value: { type: 'number', value },
});

const SEATS = entitlement('seats', { displayOrder: 1 });
const STORAGE = entitlement('storage', { displayOrder: 2 });
const CREDITS = entitlement('credits', { displayOrder: 3, type: 'NUMBER_AI_CREDIT' });
const SSO = entitlement('sso', { displayOrder: 4, type: 'BOOLEAN' });
const CAPACITY = entitlement('capacity', {
  displayOrder: 5,
  sources: [
    { entitlementSlug: 'seats', weight: '0.6' },
    { entitlementSlug: 'storage', weight: '0.4' },
    { entitlementSlug: 'credits', weight: '1.5' },
  ],
  unitPlural: 'units',
  usageSource: 'COMBINED_USAGE',
});
const CATALOGUE = [SEATS, STORAGE, CREDITS, SSO, CAPACITY];
const ROWS = buildMatrixRowGroups(CATALOGUE, '').flatMap((group) => group.rows);
const row = (slug: string) => ROWS.find((item) => item.slug === slug)!;

const contextOf = (
  versions: Partial<MatrixVersionGrants>[],
  aiAvailable = true,
): MatrixCellContext => {
  const loaded = versions.map((version) => ({
    entitlementNotes: [],
    entitlements: [],
    ...version,
  })) as MatrixVersionGrants[];
  return {
    aiAvailable,
    catalogue: indexMatrixCatalogue(CATALOGUE),
    grants: indexMatrixGrants(loaded),
    notes: indexMatrixNotes(loaded),
  };
};

/** The buffer's edits, as `[version, entitlement, value]` and `[version, entitlement, note]`. */
const unsavedOf = (
  edits: [string, string, MatrixCellValue][],
  notes: [string, string, MatrixNote][] = [],
): MatrixUnsavedCells => {
  const index = <T>(items: [string, string, T][]) => {
    const byVersion = new Map<string, Map<string, { after: T }>>();
    for (const [version, slug, after] of items) {
      byVersion.set(version, (byVersion.get(version) ?? new Map()).set(slug, { after }));
    }
    return byVersion;
  };
  return { edits: index(edits), notes: index(notes) };
};

const total = (cell: MatrixCellValue) =>
  cell.kind === 'combined' ? (cell.sum ? cell.sum.limit : null) : cell.kind;

describe('a combined entitlement’s total in the matrix', () => {
  it('sums weight × threshold over the sources the version grants, in exact decimals', () => {
    const context = contextOf([
      { entitlements: [number('seats', 1000), number('storage', 1000)], slug: 'a' },
      { entitlements: [number('seats', 3)], slug: 'b' },
    ]);
    const a = cellOf(context, row('capacity'), 'a');

    expect(a).toEqual({
      kind: 'combined',
      sum: {
        limit: { limit: '1000', unlimited: false },
        parts: [
          { grant: 1000, name: 'Seats', slug: 'seats', weight: '0.6' },
          { grant: 1000, name: 'Storage', slug: 'storage', weight: '0.4' },
        ],
        unit: 'units',
      },
    });
    // 0.6 × 3 is 1.8, not 1.7999999999999998.
    expect(total(cellOf(context, row('capacity'), 'b'))).toEqual({ limit: '1.8', unlimited: false });
    expect(isIncluded(a)).toBe(true);
  });

  it('is unlimited as soon as a granted source is', () => {
    const context = contextOf([{ entitlements: [number('seats', 10), number('storage', -1)], slug: 'a' }]);

    expect(total(cellOf(context, row('capacity'), 'a'))).toEqual({ limit: '-1', unlimited: true });
  });

  it('reads not included where the version grants none of the sources', () => {
    const context = contextOf([{ entitlements: [], slug: 'a' }]);
    const cell = cellOf(context, row('capacity'), 'a');

    expect(cell).toEqual({ kind: 'combined', sum: null });
    expect(isIncluded(cell)).toBe(false);
  });

  it('counts a soft limit’s threshold, not its overage', () => {
    const context = contextOf([{ entitlements: [number('seats', 50, 20)], slug: 'a' }]);

    expect(total(cellOf(context, row('capacity'), 'a'))).toEqual({ limit: '30', unlimited: false });
  });

  it('sums an AI credit pool, and counts it as not granted while AI credits are off', () => {
    const versions = [{ entitlements: [number('seats', 10), number('credits', 100)], slug: 'a' }];

    expect(total(cellOf(contextOf(versions), row('capacity'), 'a'))).toEqual({ limit: '156', unlimited: false });
    expect(total(cellOf(contextOf(versions, false), row('capacity'), 'a'))).toEqual({ limit: '6', unlimited: false });
    // Hidden, an unlimited pool does not make the total unlimited either.
    const unlimitedPool = [{ entitlements: [number('credits', -1)], slug: 'a' }];
    expect(total(cellOf(contextOf(unlimitedPool, false), row('capacity'), 'a'))).toBeNull();
  });

  it('skips a grant that is no number, as the API does', () => {
    expect(thresholdOfGrant({ value: { type: 'boolean', value: true } })).toBeUndefined();
    expect(thresholdOfGrant({ value: { type: 'number', value: null } })).toBeUndefined();
    expect(thresholdOfGrant({ value: { type: 'number', value: 7 } })).toBe(7);
  });

  it('moves with an unsaved edit of a source in that version, and with a source to decide', () => {
    const context = contextOf([
      { entitlements: [number('seats', 10), number('storage', 10)], slug: 'a' },
      { entitlementNotes: [{ entitlementSlug: 'storage', note: '', toDecide: true }], entitlements: [number('seats', 10)], slug: 'b' },
    ]);
    const unsaved = unsavedOf([
      ['a', 'seats', { kind: 'limit', limit: 20, overagePercent: 0, perResource: false }],
      // An edit in another version leaves this one's total alone.
      ['b', 'seats', { kind: 'unlimited', perResource: false }],
    ]);

    expect(total(readMatrixCell(context, row('capacity'), 'a'))).toEqual({ limit: '10', unlimited: false });
    expect(total(readMatrixCell(context, row('capacity'), 'a', unsaved))).toEqual({ limit: '16', unlimited: false });
    expect(total(readMatrixCell(context, row('capacity'), 'b', unsaved))).toEqual({ limit: '-1', unlimited: true });
    // A source to decide, saved or marked in the buffer, has no grant.
    expect(total(readMatrixCell(context, row('capacity'), 'b'))).toEqual({ limit: '6', unlimited: false });
    const marked = unsavedOf([['a', 'storage', { kind: 'notIncluded' }]], [['a', 'storage', { note: '', toDecide: true }]]);
    expect(total(readMatrixCell(context, row('capacity'), 'a', marked))).toEqual({ limit: '6', unlimited: false });
  });
});

describe('"differences only" on what the cells show now', () => {
  const kept = (
    context: MatrixCellContext,
    unsaved: MatrixUnsavedCells | undefined,
    versions: string[] = ['a', 'b'],
  ) =>
    matrixDifferences(buildMatrixRowGroups(CATALOGUE, ''), versions, context, unsaved).flatMap((group) =>
      group.rows.map((item) => item.slug),
    );

  const SAME = contextOf([
    { entitlements: [number('seats', 10)], slug: 'a' },
    { entitlements: [number('seats', 10)], slug: 'b' },
    { entitlements: [number('seats', 99)], slug: 'c' },
  ]);

  it('compares the unsaved edits with the saved values of the other columns', () => {
    expect(kept(SAME, undefined)).toEqual([]);
    // An unsaved inclusion of SSO in a differs from b, which grants none.
    const sso = unsavedOf([['a', 'sso', { kind: 'included' }]]);
    expect(kept(SAME, sso)).toEqual(['sso']);
  });

  it('keeps a row with an unsaved edit in a column shown, even when its cells read the same', () => {
    // Seats edited in a back to what b holds: equal, and still shown.
    const back = unsavedOf([['a', 'seats', { kind: 'limit', limit: 10, overagePercent: 0, perResource: false }]]);
    expect(kept(SAME, back)).toEqual(['seats']);
    // An unsaved note keeps its row too; a saved note's text alone is no difference.
    const note = unsavedOf([], [['b', 'sso', { note: 'Ask sales', toDecide: false }]]);
    expect(kept(SAME, note)).toEqual(['sso']);
    // An edit in a column not shown keeps nothing.
    expect(kept(SAME, unsavedOf([['c', 'sso', { kind: 'included' }]]))).toEqual([]);
  });

  it('counts a combined entitlement as a difference when its totals differ, with the edits of its sources', () => {
    // Saved, a and b make the same total; c makes another.
    expect(kept(SAME, undefined, ['a', 'c'])).toEqual(['seats', 'capacity']);
    // An edit of storage in b: its row stays (it is edited), and the totals now differ.
    const storage = unsavedOf([['b', 'storage', { kind: 'limit', limit: 5, overagePercent: 0, perResource: false }]]);
    expect(kept(SAME, storage)).toEqual(['storage', 'capacity']);
  });

  it('chooses the rows of the CSV from the saved values, as its cells are written', () => {
    // Seats in a set to 50, as b holds: shown, the totals of capacity meet and
    // seats stays for its edit. As saved, seats differs and so does capacity.
    const context = contextOf([
      { entitlements: [number('seats', 10)], slug: 'a' },
      { entitlements: [number('seats', 50)], slug: 'b' },
    ]);
    const fifty = unsavedOf([['a', 'seats', { kind: 'limit', limit: 50, overagePercent: 0, perResource: false }]]);
    expect(kept(context, fifty)).toEqual(['seats']);
    expect(kept(context, undefined)).toEqual(['seats', 'capacity']);
    // A row kept on screen only by its edit is no difference as saved.
    const back = unsavedOf([['a', 'seats', { kind: 'limit', limit: 10, overagePercent: 0, perResource: false }]]);
    expect(kept(SAME, back)).toEqual(['seats']);
    expect(kept(SAME, undefined)).toEqual([]);
  });

  it('gives the saved cell of a combined entitlement an unsaved edit of a source moved, its total or its parts, and of no other', () => {
    const context = contextOf([{ entitlements: [number('seats', 10)], slug: 'a' }]);
    const saved = readMatrixCell(context, row('capacity'), 'a');
    const seven = unsavedOf([['a', 'seats', { kind: 'limit', limit: 7, overagePercent: 0, perResource: false }]]);
    expect(savedTotalBehind(readMatrixCell(context, row('capacity'), 'a', seven), saved)).toBe(saved);
    // Back to what is saved: the same total, nothing behind it.
    const ten = unsavedOf([['a', 'seats', { kind: 'limit', limit: 10, overagePercent: 0, perResource: false }]]);
    expect(savedTotalBehind(readMatrixCell(context, row('capacity'), 'a', ten), saved)).toBeUndefined();
    // A source granted at 0 adds a part, not a total: its name lists an unsaved value.
    const storage = unsavedOf([['a', 'storage', { kind: 'limit', limit: 0, overagePercent: 0, perResource: false }]]);
    expect(savedTotalBehind(readMatrixCell(context, row('capacity'), 'a', storage), saved)).toBe(saved);
    // Parts that move and leave the total as saved (0.6 × 6 + 0.4 × 6 = 6): the same.
    const sameTotal = unsavedOf([
      ['a', 'seats', { kind: 'limit', limit: 6, overagePercent: 0, perResource: false }],
      ['a', 'storage', { kind: 'limit', limit: 6, overagePercent: 0, perResource: false }],
    ]);
    const shown = readMatrixCell(context, row('capacity'), 'a', sameTotal);
    expect(matrixCellKey(shown)).toBe(matrixCellKey(saved));
    expect(savedTotalBehind(shown, saved)).toBe(saved);
    // A cell that is no combined one has none.
    const seats = readMatrixCell(context, row('seats'), 'a', seven);
    expect(savedTotalBehind(seats, readMatrixCell(context, row('seats'), 'a'))).toBeUndefined();
  });

  it('writes the CSV from the saved values, whatever the buffer holds', () => {
    // Seats in a set to 50, as b holds: the grid shows Seats alone, for its
    // edit. As saved, Seats and Capacity differ: those are the rows written,
    // each cell as saved.
    const context = contextOf([
      { entitlements: [number('seats', 10)], slug: 'a' },
      { entitlements: [number('seats', 50)], slug: 'b' },
    ]);
    const fifty = unsavedOf([['a', 'seats', { kind: 'limit', limit: 50, overagePercent: 0, perResource: false }]]);
    const all = buildMatrixRowGroups(CATALOGUE, '');
    const view = {
      columns: ['a', 'b'].map(
        (slug) => ({ family: { name: slug.toUpperCase() }, license: { slug, version: '1' } }) as MatrixColumn,
      ),
      context,
      groups: matrixDifferences(all, ['a', 'b'], context, fifty),
      savedGroups: matrixDifferences(all, ['a', 'b'], context),
    };
    expect(view.groups.flatMap((group) => group.rows.map((item) => item.slug))).toEqual(['seats']);

    const csv = buildMatrixCsv(view, {
      cell: matrixCellKey,
      column: (column) => column.family.name,
      entitlement: 'Entitlement',
      group: 'Group',
      noGroup: 'None',
      note: () => 'Note',
      slug: 'Slug',
      toDecide: () => 'To decide',
      toDecideMark: 'yes',
    });
    const rows = (Papa.parse(csv).data as string[][]).slice(1);
    expect(rows.map((cells) => [cells[2], cells[3], cells[6]])).toEqual([
      ['seats', 'limit:10:0', 'limit:50:0'],
      ['capacity', 'combined:6', 'combined:30'],
    ]);
  });

  it('indexes the catalogue by slug, leaving out an entitlement with none', () => {
    const index = indexMatrixCatalogue([SEATS, { ...STORAGE, slug: undefined }]);
    expect([...index.keys()]).toEqual(['seats']);
    expect(index.get('seats')).toBe(SEATS);
  });

  it('lists the rows that hold an unsaved edit in the versions shown', () => {
    const unsaved = unsavedOf(
      [['a', 'seats', { kind: 'notIncluded' }], ['c', 'sso', { kind: 'included' }]],
      [['b', 'storage', { note: 'x', toDecide: false }]],
    );
    expect([...rowsWithUnsavedEdits(unsaved, ['a', 'b'])].sort()).toEqual(['seats', 'storage']);
  });
});
