import Papa from 'papaparse';
import { describe, expect, it } from 'vite-plus/test';
import type { Entitlement, License, LicenseFamilyView } from '@/api-client';
import type { MatrixVersionGrants } from '../../queries/license-matrix-query-options';
import {
  licensesPageSearchSchema,
  readMatrixSearch,
} from '../../schemas/license-matrix-search.schema';
import type { LicenseWithInstances } from '../../types';
import {
  buildMatrixColumns,
  buildMatrixFamilies,
  defaultMatrixVersion,
  type MatrixColumn,
} from '../license-matrix-columns.utils';
import {
  isIncluded,
  matrixCellKey,
  matrixCellValue,
  type MatrixCellValue,
} from '../license-matrix-cells.utils';
import { buildMatrixCsv } from '../license-matrix-csv.utils';
import {
  buildMatrixRowGroups,
  cellOf,
  indexMatrixGrants,
  keepDifferences,
  type MatrixCellContext,
  type MatrixRow,
  readMatrixCell,
} from '../license-matrix-rows.utils';
import { indexMatrixNotes } from '../license-matrix-notes.utils';

const version = (
  family: string,
  number: number,
  lifecycleState: License['lifecycleState'] = 'PUBLISHED',
): LicenseWithInstances =>
  ({
    familyId: `id-${family}`,
    id: `${family}-v${number}`,
    isDefault: false,
    lifecycleState,
    name: family[0]!.toUpperCase() + family.slice(1),
    nbInstances: number,
    slug: `${family}-v${number}`,
    type: 'PAID',
    version: String(number),
  }) as LicenseWithInstances;

const family = (slug: string, current?: LicenseWithInstances) =>
  ({ currentVersion: current, id: `id-${slug}`, slug }) as LicenseFamilyView;

const entitlement = (
  slug: string,
  patch: Partial<Entitlement> = {},
): Entitlement =>
  ({
    displayOrder: 0,
    entitlementGroups: [],
    name: slug[0]!.toUpperCase() + slug.slice(1),
    slug,
    type: 'NUMBER',
    ...patch,
  }) as Entitlement;

const grant = (
  slug: string,
  value: Record<string, unknown>,
  overage?: number,
) => ({
  entitlementSlug: slug,
  limitCapExceededOveragePercent: overage ?? null,
  unlimited: value.value === -1,
  value,
});

/** What the cells read from: the versions as loaded, with their notes when `withNotes`. */
const contextOf = (
  versions: MatrixVersionGrants[],
  withNotes = true,
): MatrixCellContext => ({
  aiAvailable: true,
  catalogue: new Map(),
  grants: indexMatrixGrants(versions),
  notes: withNotes ? indexMatrixNotes(versions) : new Map(),
});

/** The saved cells of a context, as "differences only" reads them. */
const savedCells =
  (context: MatrixCellContext) => (row: MatrixRow, versionSlug: string) =>
    readMatrixCell(context, row, versionSlug);

const search = (raw: Record<string, unknown> = {}) =>
  readMatrixSearch(licensesPageSearchSchema.parse(raw));

// Starter: v1 published (served), v2 published, v3 draft. Legacy: archived only.
// Growth: nothing published, two drafts.
const LICENSES = [
  version('starter', 1),
  version('starter', 2),
  version('starter', 3, 'DRAFT'),
  version('legacy', 1, 'ARCHIVED'),
  version('growth', 1, 'DRAFT'),
  version('growth', 2, 'DRAFT'),
];
const FAMILIES = [
  family('starter', LICENSES[0]),
  family('legacy'),
  family('growth'),
];
const families = buildMatrixFamilies(LICENSES, FAMILIES);
const keys = (columns: ReturnType<typeof buildMatrixColumns>) =>
  columns.map((column) => column.license.slug);

describe('the columns of the matrix', () => {
  it('opens each family on the version it serves, else its newest draft, hiding the archived ones', () => {
    expect(families.map((item) => item.name)).toEqual(['Growth', 'Legacy', 'Starter']);
    expect(keys(buildMatrixColumns(families, search()))).toEqual(['growth-v2', 'starter-v1']);
    expect(defaultMatrixVersion(families[1]!)?.slug).toBe('legacy-v1');
  });

  it('says a column shows an older version when the family has a draft', () => {
    const [growth, starter] = buildMatrixColumns(families, search());
    expect(growth?.draft).toBeUndefined();
    expect(starter?.draft?.slug).toBe('starter-v3');
  });

  it('follows the link: the families shown, a version picked, a family with every version', () => {
    const columns = buildMatrixColumns(
      families,
      search({ all: 'starter', families: 'legacy,starter', versions: 'legacy:legacy-v1' }),
    );
    expect(keys(columns)).toEqual(['legacy-v1', 'starter-v1', 'starter-v2', 'starter-v3']);
    expect(columns.filter((column) => column.expanded)).toHaveLength(3);
  });

  it('ignores a picked version that is not the family’s, and drops what does not read', () => {
    expect(keys(buildMatrixColumns(families, search({ versions: 'starter:growth-v1' })))).toEqual([
      'growth-v2',
      'starter-v1',
    ]);
    expect(licensesPageSearchSchema.parse({ diff: 'yes', families: 'a,,b', view: 'grid' })).toEqual({});
  });
});

describe('the rows of the matrix', () => {
  const ENTITLEMENTS = [
    entitlement('seats', { displayOrder: 2, entitlementGroups: [{ id: '1', name: 'Quotas', slug: 'quotas' }] }),
    entitlement('api', {
      displayOrder: 1,
      entitlementGroups: [
        { id: '1', name: 'Quotas', slug: 'quotas' },
        { id: '2', name: 'Developer', slug: 'developer' },
      ],
    }),
    entitlement('sso', { type: 'BOOLEAN' }),
  ];

  it('groups by entitlement group sorted by name, repeats a row in each of its groups, and lists the ungrouped last', () => {
    const groups = buildMatrixRowGroups(ENTITLEMENTS, '');
    expect(groups.map((group) => [group.name, group.rows.map((row) => row.slug)])).toEqual([
      ['Developer', ['api']],
      ['Quotas', ['api', 'seats']],
      [undefined, ['sso']],
    ]);
    expect(groups[0]?.rows[0]?.groupCount).toBe(2);
  });

  it('searches the name and the slug', () => {
    expect(buildMatrixRowGroups(ENTITLEMENTS, 'SEA').flatMap((g) => g.rows.map((r) => r.slug))).toEqual(['seats']);
  });

  it('keeps only the rows that differ between the versions shown', () => {
    const context = contextOf([
      { entitlements: [grant('seats', { type: 'number', value: 5 }), grant('sso', { type: 'boolean', value: false })], slug: 'a' },
      { entitlements: [grant('seats', { type: 'number', value: 5 })], slug: 'b' },
    ] as MatrixVersionGrants[]);
    const groups = buildMatrixRowGroups(ENTITLEMENTS, '');

    // `sso` at false in one version and absent in the other reads "not included" in both.
    expect(keepDifferences(groups, ['a', 'b'], savedCells(context))).toEqual([]);
    const more = contextOf([
      { entitlements: [grant('seats', { type: 'number', value: 5 })], slug: 'a' },
      { entitlements: [grant('seats', { type: 'number', value: 5 }, 20)], slug: 'b' },
    ] as MatrixVersionGrants[]);
    expect(keepDifferences(groups, ['a', 'b'], savedCells(more)).map((g) => g.key)).toEqual(['quotas']);
  });

  it('reads a cell to decide as a value of its own, and a note’s text as no difference', () => {
    const versions = [
      {
        entitlementNotes: [
          { entitlementSlug: 'sso', note: '', toDecide: true },
          { entitlementSlug: 'seats', note: 'Ask sales', toDecide: false },
        ],
        entitlements: [grant('seats', { type: 'number', value: 5 })],
        slug: 'a',
      },
      { entitlementNotes: [], entitlements: [grant('seats', { type: 'number', value: 5 })], slug: 'b' },
    ] as MatrixVersionGrants[];
    const context = contextOf(versions);
    const groups = buildMatrixRowGroups(ENTITLEMENTS, '');

    expect(readMatrixCell(context, groups.at(-1)!.rows[0]!, 'a')).toEqual({ kind: 'toDecide' });
    expect(keepDifferences(groups, ['a', 'b'], savedCells(context)).flatMap((g) => g.rows.map((r) => r.slug))).toEqual([
      'sso',
    ]);
    // Without the notes, `sso` reads "not included" in both, and nothing differs.
    expect(keepDifferences(groups, ['a', 'b'], savedCells(contextOf(versions, false)))).toEqual([]);
    expect(isIncluded({ kind: 'toDecide' })).toBe(false);
  });
});

describe('a cell of the matrix', () => {
  it('reads each type of grant', () => {
    const number = entitlement('seats');
    expect(matrixCellValue(number, undefined)).toEqual({ kind: 'notIncluded' });
    expect(matrixCellValue(number, grant('seats', { type: 'number', value: -1 }))).toEqual({ kind: 'unlimited', perResource: false });
    expect(matrixCellValue(number, grant('seats', { type: 'number', value: 50 }, 20))).toEqual({
      kind: 'limit',
      limit: 50,
      overagePercent: 20,
      perResource: false,
    });
    expect(matrixCellValue(number, grant('seats', { type: 'number', value: 50 }))).toMatchObject({ overagePercent: 0 });
    expect(matrixCellValue(entitlement('sso', { type: 'BOOLEAN' }), grant('sso', { type: 'boolean', value: true }))).toEqual({ kind: 'included' });
    expect(matrixCellValue(entitlement('cfg', { type: 'CONFIG' }), grant('cfg', { type: 'object', value: { b: 1, a: 2 } }))).toEqual({
      kind: 'config',
      value: { a: 2, b: 1 },
    });
  });

  it('marks a limit counted per resource, and leaves a combined entitlement’s total to its sources', () => {
    expect(matrixCellValue(entitlement('runs', { limitScope: 'RESOURCE' }), grant('runs', { type: 'number', value: 4 }))).toMatchObject({
      perResource: true,
    });
    // A grant alone never says what a combined entitlement comes to: no version grants it.
    const combined = matrixCellValue(entitlement('total', { usageSource: 'COMBINED_USAGE' }), undefined);
    expect(combined).toEqual({ kind: 'combined', sum: null });
    expect(isIncluded(combined)).toBe(false);
  });

  it('compares two configurations whatever the order of their keys', () => {
    const cfg = entitlement('cfg', { type: 'CONFIG' });
    expect(matrixCellKey(matrixCellValue(cfg, grant('cfg', { type: 'object', value: { a: 1, b: [2] } })))).toBe(
      matrixCellKey(matrixCellValue(cfg, grant('cfg', { type: 'object', value: { b: [2], a: 1 } }))),
    );
  });
});

describe('the CSV export', () => {
  it('writes the rows and the columns shown, each cell in words', () => {
    const columns = buildMatrixColumns(families, search({ families: 'starter' }));
    const context = contextOf([
      { entitlements: [grant('seats', { type: 'number', value: 5 })], slug: 'starter-v1' },
    ] as MatrixVersionGrants[]);
    const groups = buildMatrixRowGroups([entitlement('seats')], '');
    const labels = {
      cell: (cell: MatrixCellValue) => (cell.kind === 'limit' ? String(cell.limit) : cell.kind),
      column: (column: MatrixColumn) => `${column.family.name} v${column.license.version}`,
      entitlement: 'Entitlement',
      group: 'Group',
      noGroup: 'None',
      note: (column: MatrixColumn) => `${column.family.name} v${column.license.version} note`,
      slug: 'Slug',
      toDecide: (column: MatrixColumn) => `${column.family.name} v${column.license.version} to decide`,
      toDecideMark: 'yes',
    };
    const csv = buildMatrixCsv({ columns, context, savedGroups: groups }, labels);

    expect(Papa.parse(csv).data).toEqual([
      ['Group', 'Entitlement', 'Slug', 'Starter v1', 'Starter v1 note', 'Starter v1 to decide'],
      ['None', 'Seats', 'seats', '5', '', ''],
    ]);
    expect(cellOf(context, groups[0]!.rows[0]!, 'starter-v2')).toEqual({ kind: 'notIncluded' });
  });

  it('writes the note of each cell, and says which cells are to decide', () => {
    const columns = buildMatrixColumns(families, search({ families: 'starter' }));
    const versions = [
      {
        entitlementNotes: [{ entitlementSlug: 'seats', note: 'Ask, sales', toDecide: true }],
        entitlements: [],
        slug: 'starter-v1',
      },
    ] as MatrixVersionGrants[];
    const groups = buildMatrixRowGroups([entitlement('seats')], '');
    const csv = buildMatrixCsv(
      { columns, context: contextOf(versions), savedGroups: groups },
      {
        cell: (cell) => cell.kind,
        column: () => 'Starter v1',
        entitlement: 'Entitlement',
        group: 'Group',
        noGroup: 'None',
        note: () => 'Note',
        slug: 'Slug',
        toDecide: () => 'To decide',
        toDecideMark: 'yes',
      },
    );

    expect(Papa.parse(csv).data).toEqual([
      ['Group', 'Entitlement', 'Slug', 'Starter v1', 'Note', 'To decide'],
      ['None', 'Seats', 'seats', 'toDecide', 'Ask, sales', 'yes'],
    ]);
  });
});
