import { describe, expect, it } from 'vite-plus/test';
import {
  findCopyConflicts,
  findMatrixConflicts,
  matrixConflictKey,
} from '../license-matrix-conflicts.utils';
import {
  applyMatrixEdits,
  diffMatrixGrants,
  grantBody,
  grantMapOf,
} from '../license-matrix-grants.utils';
import type { MatrixDraftCopy, MatrixEdit } from '../../store';
import {
  type MatrixDraftChoice,
  type MatrixVersionState,
  matrixDraftBody,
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

type Column = {
  copy?: MatrixDraftCopy;
  /** The family's draft, as just read. */
  draft?: MatrixVersionState;
  edits: MatrixEdit[];
  familyKey: string;
  source: MatrixVersionState;
};

/** The plan of one column, as the save makes it from the versions just read. */
function planColumn(
  { copy, draft, edits, familyKey, source }: Column,
  options: {
    aiAvailable?: boolean;
    choice?: MatrixDraftChoice;
    meteredBy?: Map<string, string[]>;
  } = {},
) {
  const sourceSlug = source.license.slug ?? '';
  const fresh = new Map([[sourceSlug, source]]);
  if (draft) fresh.set(draft.license.slug ?? '', draft);
  const plans = planMatrixSave(
    [
      {
        copy,
        draftSlug: draft?.license.slug,
        edits,
        familyKey,
        notes: [],
        sourceSlug,
      },
    ],
    fresh,
    new Map(options.choice ? [[sourceSlug, options.choice]] : []),
    {
      aiAvailable: options.aiAvailable ?? true,
      catalogue,
      meteredBy: options.meteredBy,
    },
  );
  expect(plans).toHaveLength(1);
  return plans[0]!;
}

const pro = version('pro', '1', 'PUBLISHED', [
  grant('seats', limit(50, 20)),
  grant('sso', included),
  grant('branding', { kind: 'config', value: { theme: 'dark' } }),
]);

describe('planMatrixColumn: a published column', () => {
  it('makes a new draft with the grants of its base and the edits applied, and copies its prices', () => {
    const plan = planColumn(
      {
        edits: [
          edit('pro', 'seats', limit(50, 20), limit(80)),
          edit('pro', 'sso', included, notIncluded),
        ],
        familyKey: 'pro',
        source: pro,
      },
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

  it('continues the family draft by default, sending only the differences', () => {
    const draft = version('pro-v2', '2', 'DRAFT', [
      grant('seats', limit(60)),
      grant('sso', included),
    ]);
    const plan = planColumn(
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
    );

    expect(plan.create).toBe(false);
    expect(plan.targetSlug).toBe('pro-v2');
    expect(plan.sources[0]?.choice).toEqual({
      draftSlug: 'pro-v2',
      kind: 'continue',
    });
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
    const plan = planColumn(
      {
        draft,
        edits: [edit('pro', 'seats', limit(50, 20), limit(80))],
        familyKey: 'pro',
        source: pro,
      },
      { choice: { kind: 'new' } },
    );

    expect(plan.create).toBe(true);
    // The draft is still offered, to switch back.
    expect(plan.draft?.slug).toBe('pro-v2');
  });

  it('starts another draft when the draft was published or deleted meanwhile, and no longer offers it', () => {
    for (const draft of [
      version('pro-v2', '2', 'PUBLISHED', []),
      { ...version('pro-v2', '2', 'DRAFT', []), gone: true },
    ]) {
      const plan = planColumn(
        {
          draft,
          edits: [edit('pro', 'seats', limit(50, 20), limit(80))],
          familyKey: 'pro',
          source: pro,
        },
        { choice: { draftSlug: 'pro-v2', kind: 'continue' } },
      );

      expect(plan.blocked).toBeUndefined();
      expect(plan.create).toBe(true);
      expect(plan.draft).toBeUndefined();
      expect(plan.sources[0]?.choice).toEqual({ kind: 'new' });
    }
  });

  it('makes no draft for edits that change nothing', () => {
    const plan = planColumn({
      edits: [edit('pro', 'seats', limit(40), limit(50, 20))],
      familyKey: 'pro',
      source: pro,
    });

    expect(plan.create).toBe(false);
    expect(plan.ops).toEqual([]);
    expect(plan.changes).toEqual([]);
    expect(plan.targetSlug).toBeUndefined();
  });

  it('makes no draft whose copied prices would meter an entitlement it drops', () => {
    const plan = planColumn(
      {
        edits: [edit('pro', 'seats', limit(50, 20), notIncluded)],
        familyKey: 'pro',
        source: pro,
      },
      { meteredBy: new Map([['pro', ['seats', 'sso']]]) },
    );

    expect(plan.blocked).toBe('meteredByPrice');
    expect(plan.metered).toEqual(['seats']);
  });

  it('makes no draft of a version that grants AI credits while they are off', () => {
    const withCredits = version('pro', '1', 'PUBLISHED', [
      grant('credits', limit(1000)),
    ]);
    const plan = planColumn(
      {
        edits: [edit('pro', 'sso', notIncluded, included)],
        familyKey: 'pro',
        source: withCredits,
      },
      { aiAvailable: false },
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
    const plan = planColumn(
      {
        copy: { baseSlug: 'pro', familyKey: 'pro', unmarked: draft.grants },
        edits: [
          edit('pro-v2', 'seats', limit(60), { kind: 'unlimited', perResource: false }),
          edit('pro-v2', 'sso', included, notIncluded),
          edit('pro-v2', 'branding', notIncluded, { kind: 'config', value: {} }),
        ],
        familyKey: 'pro',
        source: draft,
      },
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
    const plan = planColumn(
      {
        edits: [edit('pro-v2', 'seats', limit(60), limit(80))],
        familyKey: 'pro',
        source: draft,
      },
    );

    expect(plan.ops).toEqual([]);
    expect(plan.changes).toEqual([]);
  });

  it('writes nothing on an archived version', () => {
    const plan = planColumn(
      {
        edits: [edit('legacy', 'seats', limit(3), limit(5))],
        familyKey: 'legacy',
        source: version('legacy', '1', 'ARCHIVED', [grant('seats', limit(3))]),
      },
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
    const plan = planColumn(
      {
        edits: [edit('pro', 'seats', notIncluded, limit(5))],
        familyKey: 'pro',
        source: version('pro', '1', 'PUBLISHED', [falseGrant('sso')]),
      },
    );

    expect(plan.ops.map((op) => op.entitlementSlug)).toEqual(['sso', 'seats']);
  });
});

describe('restatedEdits', () => {
  it('turns what is left to write on the new draft into edits of it', () => {
    const plan = planColumn(
      {
        edits: [edit('pro', 'seats', limit(50, 20), limit(80))],
        familyKey: 'pro',
        source: pro,
      },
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
      new Map([
        [
          'starter-v3',
          { baseSlug: 'starter', familyKey: 'starter', unmarked: new Map() },
        ],
      ]),
      () => 'pro-v2',
    );

    expect(touches).toEqual([
      expect.objectContaining({ draftSlug: 'pro-v2', sourceSlug: 'pro' }),
      expect.objectContaining({
        familyKey: 'starter',
        sourceSlug: 'starter-v3',
      }),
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

describe('planMatrixSave: several columns', () => {
  const draft = version('pro-v2', '2', 'DRAFT', [
    grant('seats', limit(60)),
    grant('sso', included),
  ]);
  const fresh = new Map([
    ['pro', pro],
    ['pro-v2', draft],
  ]);

  it('writes a published column that continues the draft and the draft column in one plan, the draft’s own edits last', () => {
    const touches = touchedColumns(
      [
        edit('pro', 'seats', limit(50, 20), limit(80)),
        edit('pro', 'branding', notIncluded, { kind: 'config', value: {} }),
        edit('pro-v2', 'seats', limit(60), limit(90)),
        edit('pro-v2', 'sso', included, notIncluded),
      ],
      new Map(),
      () => 'pro-v2',
    );

    const plans = planMatrixSave(touches, fresh, new Map(), {
      aiAvailable: true,
      catalogue,
    });

    expect(plans).toHaveLength(1);
    const [plan] = plans;
    expect(plan?.targetSlug).toBe('pro-v2');
    expect(plan?.sources.map((source) => source.slug)).toEqual([
      'pro',
      'pro-v2',
    ]);
    expect(plan?.ops.map((op) => [op.kind, op.entitlementSlug])).toEqual([
      ['update', 'seats'],
      ['add', 'branding'],
      ['remove', 'sso'],
    ]);
    // One line per cell, with the value the draft column wins.
    expect(plan?.changes.find((c) => c.entitlementSlug === 'seats')).toEqual({
      after: limit(90),
      before: limit(60),
      entitlementSlug: 'seats',
    });
  });

  it('starts one draft of a family per save: a second published column asking for one waits', () => {
    const v3 = version('pro-v3', '3', 'PUBLISHED', [grant('seats', limit(70))]);
    const touches = touchedColumns(
      [
        edit('pro', 'seats', limit(50, 20), limit(80)),
        edit('pro-v3', 'seats', limit(70), limit(90)),
      ],
      new Map(),
      () => undefined,
    );

    const plans = planMatrixSave(
      touches,
      new Map([
        ['pro', pro],
        ['pro-v3', v3],
      ]),
      new Map(),
      { aiAvailable: true, catalogue },
    );

    expect(plans.map((plan) => [plan.sourceSlug, plan.create, plan.blocked])).toEqual([
      ['pro', true, undefined],
      ['pro-v3', false, 'secondNewDraft'],
    ]);
    expect(plans[1]?.startedFrom?.version).toBe('1');
  });

  it('gives the family’s new draft to a later column when the first one’s is blocked or changes nothing', () => {
    const v3 = version('pro-v3', '3', 'PUBLISHED', [grant('seats', limit(70))]);
    const withCredits = version('pro', '1', 'PUBLISHED', [
      ...pro.grants.values(),
      grant('credits', limit(1000)),
    ]);
    const planFirst = (first: MatrixEdit) =>
      planMatrixSave(
        touchedColumns(
          [first, edit('pro-v3', 'seats', limit(70), limit(90))],
          new Map(),
          () => undefined,
        ),
        new Map([
          ['pro', withCredits],
          ['pro-v3', v3],
        ]),
        new Map(),
        { aiAvailable: false, catalogue },
      ).map((plan) => [plan.sourceSlug, plan.create, plan.blocked]);

    // A new draft of v1 would grant AI credits while they are off.
    expect(planFirst(edit('pro', 'sso', included, notIncluded))).toEqual([
      ['pro', true, 'aiUnavailable'],
      ['pro-v3', true, undefined],
    ]);
    // v1's edit reads what it already holds.
    expect(planFirst(edit('pro', 'seats', limit(40), limit(50, 20)))).toEqual([
      ['pro', false, undefined],
      ['pro-v3', true, undefined],
    ]);
  });

  it('blocks a column whose version was deleted since', () => {
    const touches = touchedColumns(
      [edit('pro-v2', 'seats', limit(60), limit(90))],
      new Map(),
      () => undefined,
    );

    const [plan] = planMatrixSave(
      touches,
      new Map([['pro-v2', { ...draft, gone: true }]]),
      new Map(),
      { aiAvailable: true, catalogue },
    );

    expect(plan?.blocked).toBe('gone');
    expect(plan?.ops).toEqual([]);
  });

  it('forgets an unfinished draft published since, and makes no draft of it', () => {
    const touches = touchedColumns(
      [],
      new Map([
        ['pro-v2', { baseSlug: 'pro', familyKey: 'pro', unmarked: draft.grants }],
      ]),
      () => undefined,
    );

    const [plan] = planMatrixSave(
      touches,
      new Map([['pro-v2', version('pro-v2', '2', 'PUBLISHED', [])]]),
      new Map(),
      { aiAvailable: true, catalogue },
    );

    expect(plan?.blocked).toBeUndefined();
    expect(plan?.create).toBe(false);
    expect(plan?.ops).toEqual([]);
    expect(plan?.forget).toEqual(['pro-v2']);
  });

  it('completes an unfinished draft with the grants no cell marks, a BOOLEAN at false and a grant the catalogue lost, and lists them', () => {
    const lost = { ...grant('seats', limit(5)), entitlementSlug: 'exports' };
    const unmarked = grantMapOf([falseGrant('sso'), lost]);
    const touches = touchedColumns(
      [],
      new Map([['pro-v2', { baseSlug: 'pro', familyKey: 'pro', unmarked }]]),
      () => undefined,
    );

    const [plan] = planMatrixSave(
      touches,
      new Map([
        ['pro-v2', version('pro-v2', '2', 'DRAFT', [grant('seats', limit(80))])],
      ]),
      new Map(),
      { aiAvailable: true, catalogue },
    );

    expect(plan?.ops.map((op) => [op.kind, op.entitlementSlug])).toEqual([
      ['add', 'sso'],
      ['add', 'exports'],
    ]);
    expect(plan?.copied).toEqual(['sso', 'exports']);
    expect(plan?.copyFrom).toBe('pro');
  });

  it('writes on an unfinished draft only what the buffer still holds: a cell put back is not written', () => {
    // The first save wrote nothing but meant seats at 80: that edit was
    // restated on the draft, then put back by the person.
    const touches = touchedColumns(
      [],
      new Map([
        ['pro-v2', { baseSlug: 'pro', familyKey: 'pro', unmarked: new Map() }],
      ]),
      () => undefined,
    );

    const [plan] = planMatrixSave(
      touches,
      new Map([['pro-v2', version('pro-v2', '2', 'DRAFT', [])]]),
      new Map(),
      { aiAvailable: true, catalogue },
    );

    expect(plan?.ops).toEqual([]);
    expect(plan?.changes).toEqual([]);
    expect(plan?.copied).toEqual([]);
    expect(plan?.copyFrom).toBe('pro');
  });

  it('lists a grant an unfinished draft was still to copy and someone saved otherwise since, and leaves one no cell shows', () => {
    const lost = { ...grant('seats', limit(5)), entitlementSlug: 'exports' };
    const copy = {
      baseSlug: 'pro',
      familyKey: 'pro',
      unmarked: grantMapOf([falseGrant('sso'), lost]),
    };
    const now = version('pro-v2', '2', 'DRAFT', [
      grant('sso', included),
      { ...lost, value: { type: 'number', value: 9 } },
    ]);

    const conflicts = findCopyConflicts(
      new Map([['pro-v2', copy]]),
      new Map([['pro-v2', now.grants]]),
      catalogue,
    );
    const [plan] = planMatrixSave(
      touchedColumns([], new Map([['pro-v2', copy]]), () => undefined),
      new Map([['pro-v2', now]]),
      new Map(),
      { aiAvailable: true, catalogue },
    );

    expect(conflicts).toEqual([
      {
        edit: {
          after: notIncluded,
          before: notIncluded,
          destination: 'version',
          entitlementSlug: 'sso',
          familyKey: 'pro',
          versionSlug: 'pro-v2',
        },
        now: included,
      },
    ]);
    // Overwritten once the person saw it; the grant no cell shows stays.
    expect(plan?.ops).toEqual([
      { entitlementSlug: 'sso', grant: falseGrant('sso'), kind: 'update' },
    ]);
    expect(plan?.copied).toEqual(['sso']);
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
