import { describe, expect, it } from 'vite-plus/test';
import {
  findMatrixConflicts,
  matrixConflictKey,
} from '../license-matrix-conflicts.utils';
import {
  applyMatrixEdits,
  diffMatrixGrants,
  grantBody,
  grantMapOf,
} from '../license-matrix-grants.utils';
import {
  matrixDraftBody,
  planMatrixColumn,
  planMatrixSave,
  restatedEdits,
  touchedColumns,
  versionsToRead,
} from '../license-matrix-save.utils';
import {
  catalogue,
  edit,
  falseGrant,
  grant,
  included,
  license,
  limit,
  notIncluded,
  version,
} from './license-matrix-save.fixtures';

const context = {
  aiAvailable: true,
  catalogue,
  choice: { kind: 'new' } as const,
};

const pro = version('pro', '1', 'PUBLISHED', [
  grant('seats', limit(50, 20)),
  grant('sso', included),
  grant('branding', { kind: 'config', value: { theme: 'dark' } }),
]);

describe('planMatrixColumn: a published column', () => {
  it('makes a new draft with the grants of its base and the edits applied, and copies its prices', () => {
    const plan = planMatrixColumn(
      {
        edits: [
          edit('pro', 'seats', limit(50, 20), limit(80)),
          edit('pro', 'sso', included, notIncluded),
        ],
        familyKey: 'pro',
        source: pro,
      },
      context,
    );

    expect(plan.create).toBe(true);
    expect(plan.targetSlug).toBeUndefined();
    expect(plan.copyFrom).toBe('pro');
    expect(plan.blocked).toBeUndefined();
    // The draft starts empty: every grant of the target is added, the
    // excluded one is not.
    expect(plan.ops.map((op) => [op.kind, op.entitlementSlug])).toEqual([
      ['add', 'seats'],
      ['add', 'branding'],
    ]);
    expect(plan.ops[0]?.kind === 'add' && grantBody(plan.ops[0].grant)).toEqual(
      {
        entitlementSlug: 'seats',
        limitCapExceededOveragePercent: 0,
        value: { type: 'number', value: 80 },
      },
    );
    // The review lists each value of the base and what it becomes.
    expect(plan.changes).toEqual([
      { after: limit(80), before: limit(50, 20), entitlementSlug: 'seats' },
      { after: notIncluded, before: included, entitlementSlug: 'sso' },
    ]);
  });

  it('states the draft, with the family, name, type and terms of its base', () => {
    expect(matrixDraftBody(license('pro', '1', 'PUBLISHED'))).toEqual(
      expect.objectContaining({
        familyId: 'family-pro',
        isDefault: false,
        lifecycleState: 'DRAFT',
        name: 'Pro',
        pricingType: 'PAID',
        trialPeriodDays: 14,
        type: 'PAID',
      }),
    );
  });

  it('continues the family draft when asked, sending only the differences', () => {
    const draft = version('pro-v2', '2', 'DRAFT', [
      grant('seats', limit(60)),
      grant('sso', included),
    ]);
    const plan = planMatrixColumn(
      {
        draft,
        edits: [
          edit('pro', 'seats', limit(50, 20), limit(80)),
          edit('pro', 'branding', notIncluded, {
            kind: 'config',
            value: { theme: 'light' },
          }),
          edit('pro', 'sso', included, notIncluded),
        ],
        familyKey: 'pro',
        source: pro,
      },
      { ...context, choice: { draftSlug: 'pro-v2', kind: 'continue' } },
    );

    expect(plan.create).toBe(false);
    expect(plan.targetSlug).toBe('pro-v2');
    expect(plan.copyFrom).toBeUndefined();
    expect(plan.ops.map((op) => [op.kind, op.entitlementSlug])).toEqual([
      ['update', 'seats'],
      ['add', 'branding'],
      ['remove', 'sso'],
    ]);
    // "Before" is what the draft holds, which is what changes.
    expect(plan.changes[0]).toEqual({
      after: limit(80),
      before: limit(60),
      entitlementSlug: 'seats',
    });
  });

  it('starts another draft when asked, even where the family has one', () => {
    const draft = version('pro-v2', '2', 'DRAFT', []);
    const plan = planMatrixColumn(
      {
        draft,
        edits: [edit('pro', 'seats', limit(50, 20), limit(80))],
        familyKey: 'pro',
        source: pro,
      },
      context,
    );

    expect(plan.create).toBe(true);
  });

  it('refuses to continue a draft that was published meanwhile', () => {
    const plan = planMatrixColumn(
      {
        draft: version('pro-v2', '2', 'PUBLISHED', []),
        edits: [edit('pro', 'seats', limit(50, 20), limit(80))],
        familyKey: 'pro',
        source: pro,
      },
      { ...context, choice: { draftSlug: 'pro-v2', kind: 'continue' } },
    );

    expect(plan.blocked).toBe('notADraft');
    expect(plan.ops).toEqual([]);
  });

  it('makes no draft of a version that grants AI credits while they are off', () => {
    const withCredits = version('pro', '1', 'PUBLISHED', [
      grant('credits', limit(1000)),
    ]);
    const plan = planMatrixColumn(
      {
        edits: [edit('pro', 'sso', notIncluded, included)],
        familyKey: 'pro',
        source: withCredits,
      },
      { ...context, aiAvailable: false },
    );

    expect(plan.blocked).toBe('aiUnavailable');
  });
});

describe('planMatrixColumn: a draft or an archived column', () => {
  it('writes a draft column in place, only what differs: add, update and remove', () => {
    const draft = version('pro-v2', '2', 'DRAFT', [
      grant('seats', limit(60)),
      grant('sso', included),
    ]);
    const plan = planMatrixColumn(
      {
        copyFrom: 'pro',
        edits: [
          edit('pro-v2', 'seats', limit(60), { kind: 'unlimited', perResource: false }),
          edit('pro-v2', 'sso', included, notIncluded),
          edit('pro-v2', 'branding', notIncluded, { kind: 'config', value: {} }),
        ],
        familyKey: 'pro',
        source: draft,
      },
      context,
    );

    expect(plan.create).toBe(false);
    expect(plan.targetSlug).toBe('pro-v2');
    // A draft that still waits for the prices of its base gets them.
    expect(plan.copyFrom).toBe('pro');
    expect(plan.ops.map((op) => [op.kind, op.entitlementSlug])).toEqual([
      ['update', 'seats'],
      ['add', 'branding'],
      ['remove', 'sso'],
    ]);
  });

  it('sends nothing for an edit the version already reads', () => {
    const draft = version('pro-v2', '2', 'DRAFT', [grant('seats', limit(80))]);
    const plan = planMatrixColumn(
      {
        edits: [edit('pro-v2', 'seats', limit(60), limit(80))],
        familyKey: 'pro',
        source: draft,
      },
      context,
    );

    expect(plan.ops).toEqual([]);
    expect(plan.changes).toEqual([]);
  });

  it('writes nothing on an archived version', () => {
    const plan = planMatrixColumn(
      {
        edits: [edit('legacy', 'seats', limit(3), limit(5))],
        familyKey: 'legacy',
        source: version('legacy', '1', 'ARCHIVED', [grant('seats', limit(3))]),
      },
      context,
    );

    expect(plan.blocked).toBe('archived');
    expect(plan.ops).toEqual([]);
  });
});

describe('applyMatrixEdits and diffMatrixGrants', () => {
  it('leaves a BOOLEAN at false alone: it already reads not included', () => {
    const start = grantMapOf([falseGrant('sso')]);
    const target = applyMatrixEdits(
      start,
      [{ after: notIncluded, entitlementSlug: 'sso' }],
      catalogue,
    );

    expect(diffMatrixGrants(start, target)).toEqual([]);
  });

  it('removes the grant of a BOOLEAN excluded, and never writes false', () => {
    const start = grantMapOf([grant('sso', included)]);
    const target = applyMatrixEdits(
      start,
      [{ after: notIncluded, entitlementSlug: 'sso' }],
      catalogue,
    );

    expect(diffMatrixGrants(start, target)).toEqual([
      { entitlementSlug: 'sso', kind: 'remove' },
    ]);
  });

  it('copies a BOOLEAN at false to a new draft as it is', () => {
    const plan = planMatrixColumn(
      {
        edits: [edit('pro', 'seats', notIncluded, limit(5))],
        familyKey: 'pro',
        source: version('pro', '1', 'PUBLISHED', [falseGrant('sso')]),
      },
      context,
    );

    expect(plan.ops.map((op) => op.entitlementSlug)).toEqual(['sso', 'seats']);
  });
});

describe('restatedEdits', () => {
  it('turns what is left to write on the new draft into edits of it', () => {
    const plan = planMatrixColumn(
      {
        edits: [edit('pro', 'seats', limit(50, 20), limit(80))],
        familyKey: 'pro',
        source: pro,
      },
      context,
    );

    const restated = restatedEdits(plan, 'pro-v2', catalogue);

    expect(restated.map((item) => item.entitlementSlug)).toEqual([
      'seats',
      'sso',
      'branding',
    ]);
    expect(restated[0]).toEqual({
      after: limit(80),
      before: notIncluded,
      destination: 'version',
      entitlementSlug: 'seats',
      familyKey: 'pro',
      versionSlug: 'pro-v2',
    });
  });
});

describe('touchedColumns and planMatrixSave', () => {
  it('reads every version touched, the family draft and a draft waiting for its prices', () => {
    const touches = touchedColumns(
      [edit('pro', 'seats', limit(50, 20), limit(80))],
      new Map([['starter-v3', 'starter']]),
      () => 'pro-v2',
    );

    expect(touches).toEqual([
      expect.objectContaining({ draftSlug: 'pro-v2', sourceSlug: 'pro' }),
      expect.objectContaining({ copyFrom: 'starter', sourceSlug: 'starter-v3' }),
    ]);
    expect(versionsToRead(touches)).toEqual(['pro', 'pro-v2', 'starter-v3']);
  });

  it('continues the family draft unless the person chose another', () => {
    const touches = touchedColumns(
      [edit('pro', 'seats', limit(50, 20), limit(80))],
      new Map(),
      () => 'pro-v2',
    );
    const fresh = new Map([
      ['pro', pro],
      ['pro-v2', version('pro-v2', '2', 'DRAFT', [])],
    ]);
    const plan = (choices: Map<string, { kind: 'new' }>) =>
      planMatrixSave(touches, fresh, choices, {
        aiAvailable: true,
        catalogue,
      })[0];

    expect(plan(new Map())?.targetSlug).toBe('pro-v2');
    expect(plan(new Map([['pro', { kind: 'new' }]]))?.create).toBe(true);
  });
});

describe('findMatrixConflicts', () => {
  it('lists every cell whose saved value is no longer the one loaded', () => {
    const edits = [
      edit('pro', 'seats', limit(50, 20), limit(80)),
      edit('pro', 'sso', included, notIncluded),
    ];
    const fresh = new Map([
      ['pro', grantMapOf([grant('seats', limit(70)), grant('sso', included)])],
    ]);

    const conflicts = findMatrixConflicts(edits, fresh, catalogue);

    expect(conflicts).toEqual([{ edit: edits[0], now: limit(70) }]);
    expect(matrixConflictKey(conflicts[0]!)).toBe('pro:seats:limit:70:0');
  });
});
