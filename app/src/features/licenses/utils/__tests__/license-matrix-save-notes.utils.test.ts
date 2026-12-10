import { describe, expect, it } from 'vite-plus/test';
import type { MatrixEdit, MatrixNoteEdit } from '../../store';
import { findNoteConflicts } from '../license-matrix-conflicts.utils';
import {
  diffNoteEntries,
  type MatrixNote,
  normalizeNote,
} from '../license-matrix-notes.utils';
import {
  type MatrixColumnPlan,
  type MatrixVersionState,
  planMatrixSave,
  restatedNoteEdits,
  touchedColumns,
} from '../license-matrix-save.utils';
import {
  catalogue,
  edit,
  falseGrant,
  grant,
  included,
  limit,
  notIncluded,
  version,
} from './license-matrix-save.fixtures';

const note = (text: string, toDecide = false): MatrixNote => ({
  note: text,
  toDecide,
});

const noteEdit = (
  versionSlug: string,
  entitlementSlug: string,
  before: MatrixNote,
  after: MatrixNote,
): MatrixNoteEdit => ({
  after,
  before,
  entitlementSlug,
  familyKey: 'pro',
  versionSlug,
});

const withNotes = (
  state: MatrixVersionState,
  notes: Record<string, MatrixNote>,
): MatrixVersionState => ({ ...state, notes: new Map(Object.entries(notes)) });

const pro = withNotes(
  version('pro', '1', 'PUBLISHED', [
    grant('seats', limit(50)),
    grant('sso', included),
  ]),
  { seats: note('Per seat, yearly') },
);
const proDraft = version('pro-v2', '2', 'DRAFT', [grant('seats', limit(50))]);

/** The plans of a save, from the buffer's edits and the versions just read. */
function plan(
  edits: MatrixEdit[],
  notes: MatrixNoteEdit[],
  fresh: MatrixVersionState[],
  draftSlug?: string,
): MatrixColumnPlan[] {
  return planMatrixSave(
    touchedColumns(edits, new Map(), () => draftSlug, notes),
    new Map(fresh.map((state) => [state.license.slug ?? '', state])),
    new Map(),
    { aiAvailable: true, catalogue },
  );
}

describe('the notes of a save', () => {
  it('writes a note’s text on a published version in place, and makes no draft', () => {
    const plans = plan(
      [],
      [noteEdit('pro', 'sso', note(''), note('Ask sales'))],
      [pro],
    );

    expect(plans).toHaveLength(1);
    const [inPlace] = plans;
    expect(inPlace?.inPlace).toBe(true);
    expect(inPlace?.targetSlug).toBe('pro');
    expect(inPlace?.ops).toEqual([]);
    expect(inPlace?.notes.entries).toEqual([
      { entitlementSlug: 'sso', note: 'Ask sales', toDecide: false },
    ]);
  });

  it('makes a new draft for a mark alone, which takes its base’s notes, the mark and no grant', () => {
    const plans = plan(
      [edit('pro', 'sso', included, notIncluded)],
      [noteEdit('pro', 'sso', note(''), note('Which tier?', true))],
      [pro],
    );

    expect(plans).toHaveLength(1);
    const [draft] = plans;
    expect(draft?.create).toBe(true);
    expect(draft?.ops.map((op) => op.entitlementSlug)).toEqual(['seats']);
    expect(draft?.notes.entries).toEqual([
      { entitlementSlug: 'seats', note: 'Per seat, yearly', toDecide: false },
      { entitlementSlug: 'sso', note: 'Which tier?', toDecide: true },
    ]);
    expect(draft?.notes.copied).toEqual(['seats']);
    // The mark as the buffer holds it: what leaves the buffer once written.
    expect(draft?.notes.moved).toEqual([
      expect.objectContaining({
        after: note('Which tier?', true),
        entitlementSlug: 'sso',
        versionSlug: 'pro',
      }),
    ]);
  });

  it('makes no draft for a note’s text, but a draft made for a value takes it too', () => {
    const texts = [noteEdit('pro', 'seats', note('Per seat, yearly'), note('Per seat'))];
    expect(plan([], texts, [pro]).map((item) => item.inPlace)).toEqual([true]);

    const plans = plan([edit('pro', 'seats', limit(50), limit(80))], texts, [pro]);
    expect(plans.map((item) => [item.create, Boolean(item.inPlace)])).toEqual([
      [true, false],
      [false, true],
    ]);
    expect(plans[0]?.notes.entries).toEqual([
      { entitlementSlug: 'seats', note: 'Per seat', toDecide: false },
    ]);
    // The text stays the in-place plan's edit: the draft does not move it.
    expect(plans[0]?.notes.moved).toEqual([]);
  });

  it('sends a mark of a published column to the draft it continues, and its texts in place', () => {
    const plans = plan(
      [],
      [
        noteEdit('pro', 'sso', note(''), note('', true)),
        noteEdit('pro', 'seats', note('Per seat, yearly'), note('')),
      ],
      [pro, proDraft],
      'pro-v2',
    );

    const continued = plans.find((item) => item.targetSlug === 'pro-v2');
    expect(continued?.create).toBe(false);
    expect(continued?.notes.entries).toEqual([
      { entitlementSlug: 'sso', note: '', toDecide: true },
    ]);
    const inPlace = plans.find((item) => item.inPlace);
    expect(inPlace?.notes.entries).toEqual([
      { entitlementSlug: 'seats', note: '', toDecide: false },
    ]);
  });

  it('carries a mark of a published column onto the text of the draft it continues, and the column’s text only when it changed', () => {
    const draft = withNotes(proDraft, {
      exports: note('Ask sales'),
      sso: note('Draft wording'),
    });
    const plans = plan(
      [],
      [
        // A mark alone: the draft's text stays.
        noteEdit('pro', 'exports', note(''), note('', true)),
        // A mark with a text the person changed: that text goes with it.
        noteEdit('pro', 'sso', note(''), note('Which tier?', true)),
      ],
      [pro, draft],
      'pro-v2',
    );

    const continued = plans.find((item) => item.targetSlug === 'pro-v2');
    expect(continued?.notes.entries).toEqual([
      { entitlementSlug: 'exports', note: 'Ask sales', toDecide: true },
      { entitlementSlug: 'sso', note: 'Which tier?', toDecide: true },
    ]);
    expect(continued?.notes.changes).toEqual([
      {
        after: note('Ask sales', true),
        before: note('Ask sales'),
        entitlementSlug: 'exports',
      },
      {
        after: note('Which tier?', true),
        before: note('Draft wording'),
        entitlementSlug: 'sso',
      },
    ]);
    // What leaves the buffer once written is the edit as the person made it,
    // not as it lands on the draft's text.
    expect(continued?.notes.moved.map((edit) => edit.after)).toEqual([
      note('', true),
      note('Which tier?', true),
    ]);
    expect(plans.some((item) => item.inPlace)).toBe(false);
  });

  it('removes a grant a mark keeps, even a BOOLEAN at false, and clears a mark a value keeps', () => {
    const draft = withNotes(
      version('pro-v2', '2', 'DRAFT', [falseGrant('sso')]),
      { seats: note('Ask', true) },
    );
    const [planned] = plan(
      [edit('pro-v2', 'seats', notIncluded, limit(10))],
      [noteEdit('pro-v2', 'sso', note(''), note('', true))],
      [draft],
      'pro-v2',
    );

    expect(planned?.ops.map((op) => [op.kind, op.entitlementSlug])).toEqual([
      ['add', 'seats'],
      ['remove', 'sso'],
    ]);
    expect(planned?.notes.entries).toEqual([
      { entitlementSlug: 'seats', note: 'Ask', toDecide: false },
      { entitlementSlug: 'sso', note: '', toDecide: true },
    ]);
  });

  it('restates a plan’s notes on the version written, from what it holds', () => {
    const [draft] = plan(
      [],
      [noteEdit('pro', 'sso', note(''), note('', true))],
      [pro],
    );

    expect(restatedNoteEdits(draft!, 'pro-v2')).toEqual([
      noteEdit('pro-v2', 'seats', note(''), note('Per seat, yearly')),
      noteEdit('pro-v2', 'sso', note(''), note('', true)),
    ]);
  });

  it('holds the notes of a version deleted since with its other changes', () => {
    const gone: MatrixVersionState = { ...pro, gone: true, notes: new Map() };
    const plans = plan(
      [],
      [noteEdit('pro', 'sso', note(''), note('Ask'))],
      [gone],
    );

    expect(plans.map((item) => item.blocked)).toEqual(['gone']);
    expect(plans[0]?.notes.moved).toEqual([
      expect.objectContaining({ entitlementSlug: 'sso', versionSlug: 'pro' }),
    ]);
  });
});

describe('notes', () => {
  it('lists only the cells whose note changes, an empty entry for one that goes', () => {
    expect(
      diffNoteEntries(
        new Map([
          ['a', note('kept')],
          ['b', note('gone')],
        ]),
        new Map([
          ['a', note('kept')],
          ['c', note('', true)],
        ]),
      ),
    ).toEqual([
      { entitlementSlug: 'b', note: '', toDecide: false },
      { entitlementSlug: 'c', note: '', toDecide: true },
    ]);
    expect(normalizeNote(note('  spaced  '))).toEqual(note('spaced'));
  });

  it('finds a note saved otherwise since the matrix read it', () => {
    const edits = [noteEdit('pro', 'sso', note(''), note('Mine'))];

    expect(findNoteConflicts(edits, new Map([['pro', new Map()]]))).toEqual([]);
    expect(
      findNoteConflicts(edits, new Map([['pro', new Map([['sso', note('Theirs')]])]])),
    ).toEqual([{ edit: edits[0], now: note('Theirs') }]);
  });

  it('finds no conflict in a note the server already holds as the edit writes it', () => {
    // A grant a failed save wrote cleared the cell's mark, as the notes' write was to.
    const edits = [noteEdit('pro-v2', 'sso', note('Which tier?', true), note('Which tier?'))];

    expect(
      findNoteConflicts(edits, new Map([['pro-v2', new Map([['sso', note('Which tier?')]])]])),
    ).toEqual([]);
  });
});
