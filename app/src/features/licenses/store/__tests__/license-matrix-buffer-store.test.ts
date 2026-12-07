import { describe, expect, it } from 'vite-plus/test';
import type { MatrixEditValue } from '../../utils/license-matrix-edit.utils';
import {
  createLicenseMatrixBufferStore,
  type SetMatrixEditInput,
} from '../license-matrix-buffer-store';
import {
  selectMatrixDraftContinued,
  selectMatrixEdit,
  selectMatrixEditCount,
  selectMatrixEditedVersionCount,
  selectMatrixEdits,
  selectMatrixNoteEdit,
  selectMatrixNoteEdits,
  selectMatrixPendingCopyCount,
  selectMatrixVersionUnsaved,
} from '../license-matrix-buffer-selectors';

const fifty: MatrixEditValue = {
  kind: 'limit',
  limit: 50,
  overagePercent: 0,
  perResource: false,
};
const eighty: MatrixEditValue = { ...fifty, limit: 80 };
const hundred: MatrixEditValue = { ...fifty, limit: 100 };

/** An edit of Seats in the published Pro v1, which goes to a new draft. */
const seatsOnPro = (
  value: MatrixEditValue,
  loaded: MatrixEditValue = fifty,
): SetMatrixEditInput => ({
  destination: 'newDraft',
  entitlementSlug: 'seats',
  familyKey: 'family-pro',
  loaded,
  value,
  versionSlug: 'pro',
});

const ssoOnStarterDraft: SetMatrixEditInput = {
  destination: 'version',
  entitlementSlug: 'sso',
  familyKey: 'family-starter',
  loaded: { kind: 'notIncluded' },
  value: { kind: 'included' },
  versionSlug: 'starter-v2',
};

describe('createLicenseMatrixBufferStore', () => {
  it('keeps an edit by version and entitlement, with what was loaded', () => {
    const { actions, store } = createLicenseMatrixBufferStore();

    actions.setEdit(seatsOnPro(eighty));

    expect(selectMatrixEdit(store.state, 'pro', 'seats')).toEqual({
      after: eighty,
      before: fifty,
      destination: 'newDraft',
      entitlementSlug: 'seats',
      familyKey: 'family-pro',
      versionSlug: 'pro',
    });
    expect(selectMatrixEdit(store.state, 'pro', 'sso')).toBeUndefined();
  });

  it('keeps the first loaded value when the cell is edited again after a new read', () => {
    const { actions, store } = createLicenseMatrixBufferStore();

    actions.setEdit(seatsOnPro(eighty));
    // The matrix was read again meanwhile, and the server says 60 now.
    actions.setEdit(seatsOnPro(hundred, { ...fifty, limit: 60 }));

    expect(selectMatrixEdit(store.state, 'pro', 'seats')).toMatchObject({
      after: hundred,
      before: fifty,
    });
  });

  it('drops an edit set back to what was loaded', () => {
    const { actions, store } = createLicenseMatrixBufferStore();

    actions.setEdit(seatsOnPro(eighty));
    actions.setEdit(seatsOnPro(fifty));

    expect(selectMatrixEditCount(store.state)).toBe(0);
    expect(store.state.edits.size).toBe(0);
  });

  it('reverts one cell and leaves the others', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setEdit(seatsOnPro(eighty));
    actions.setEdit(ssoOnStarterDraft);

    actions.revert('pro', 'seats');

    expect(selectMatrixEdit(store.state, 'pro', 'seats')).toBeUndefined();
    expect(selectMatrixEdit(store.state, 'starter-v2', 'sso')).toBeDefined();
    expect(selectMatrixEditedVersionCount(store.state)).toBe(1);
  });

  it('counts the cells and the versions changed, and lists every edit', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setEdit(seatsOnPro(eighty));
    actions.setEdit({
      ...seatsOnPro({ kind: 'included' }, { kind: 'notIncluded' }),
      entitlementSlug: 'sso',
    });
    actions.setEdit(ssoOnStarterDraft);

    expect(selectMatrixEditCount(store.state)).toBe(3);
    expect(selectMatrixEditedVersionCount(store.state)).toBe(2);
    expect(
      selectMatrixEdits(store.state).map(
        (edit) => `${edit.versionSlug}/${edit.entitlementSlug}`,
      ),
    ).toEqual(['pro/seats', 'pro/sso', 'starter-v2/sso']);
  });

  it('discards the edits of one version, or all of them', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setEdit(seatsOnPro(eighty));
    actions.setEdit(ssoOnStarterDraft);

    actions.discardVersion('pro');
    expect(selectMatrixEdits(store.state).map((edit) => edit.versionSlug)).toEqual(
      ['starter-v2'],
    );

    actions.discardAll();
    expect(selectMatrixEditCount(store.state)).toBe(0);
  });

  it('restates the edits a save carried on the version it writes on', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setEdit(seatsOnPro(eighty));
    const carried = selectMatrixEdits(store.state);
    const restated = {
      after: eighty,
      before: { kind: 'notIncluded' } as const,
      destination: 'version' as const,
      entitlementSlug: 'seats',
      familyKey: 'family-pro',
      versionSlug: 'pro-v2',
    };

    actions.restate(carried, 'pro-v2', [restated]);

    expect(selectMatrixEdit(store.state, 'pro', 'seats')).toBeUndefined();
    expect(selectMatrixEdit(store.state, 'pro-v2', 'seats')).toEqual(restated);

    // Written: its edit goes.
    actions.settleWrite('pro-v2', 'seats', restated);
    expect(selectMatrixEditCount(store.state)).toBe(0);
  });

  it('restates a version on itself, keeping only what is left to write', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setEdit(seatsOnPro(eighty));

    actions.restate(selectMatrixEdits(store.state), 'pro', []);

    expect(selectMatrixEditCount(store.state)).toBe(0);
  });

  it('restates edits on a version that has its own, and keeps the others', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setEdit(seatsOnPro(eighty));
    const carried = selectMatrixEdits(store.state);
    // The draft has edits of its own, which the save does not write here.
    actions.setEdit({ ...ssoOnStarterDraft, versionSlug: 'pro-v2' });
    const restated = {
      after: eighty,
      before: fifty,
      destination: 'version' as const,
      entitlementSlug: 'seats',
      familyKey: 'family-pro',
      versionSlug: 'pro-v2',
    };

    actions.restate(carried, 'pro-v2', [restated]);

    expect(selectMatrixEdit(store.state, 'pro', 'seats')).toBeUndefined();
    expect(selectMatrixEdit(store.state, 'pro-v2', 'seats')).toEqual(restated);
    expect(selectMatrixEdit(store.state, 'pro-v2', 'sso')).toBeDefined();
  });

  it('drops only the edits a save carried, as it read them: one set since stays', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setEdit(seatsOnPro(eighty));
    actions.setEdit({
      ...seatsOnPro({ kind: 'included' }, { kind: 'notIncluded' }),
      entitlementSlug: 'sso',
    });
    const carried = selectMatrixEdits(store.state);
    // While the save runs: Seats set again, and Branding set for the first time.
    actions.setEdit(seatsOnPro(hundred));
    actions.setEdit({
      ...seatsOnPro({ kind: 'included' }, { kind: 'notIncluded' }),
      entitlementSlug: 'branding',
    });

    actions.discardEdits(carried);

    expect(
      selectMatrixEdits(store.state).map((edit) => [
        edit.versionSlug,
        edit.entitlementSlug,
        edit.after,
      ]),
    ).toEqual([
      ['pro', 'seats', hundred],
      ['pro', 'branding', { kind: 'included' }],
    ]);
  });

  it('never restates over an edit made on the version written since the save read it', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setEdit(seatsOnPro(eighty));
    const carried = selectMatrixEdits(store.state);
    // Set on the draft itself while the save runs.
    actions.setEdit({
      ...seatsOnPro(hundred),
      destination: 'version',
      versionSlug: 'pro-v2',
    });
    const restated = {
      after: eighty,
      before: fifty,
      destination: 'version' as const,
      entitlementSlug: 'seats',
      familyKey: 'family-pro',
      versionSlug: 'pro-v2',
    };

    actions.restate(carried, 'pro-v2', [restated]);
    actions.settleWrite('pro-v2', 'seats', restated);

    expect(selectMatrixEdit(store.state, 'pro', 'seats')).toBeUndefined();
    expect(selectMatrixEdit(store.state, 'pro-v2', 'seats')?.after).toEqual(
      hundred,
    );
  });

  it('holds the family draft while a published version has a value or a mark that goes to it', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    const note = (toDecide: boolean) => ({
      entitlementSlug: 'sso',
      familyKey: 'family-pro',
      loaded: { note: '', toDecide: false },
      value: { note: 'Ask', toDecide },
      versionSlug: 'pro',
    });

    // A note's text is written on the published version itself.
    actions.setNote(note(false));
    expect(selectMatrixDraftContinued(store.state, ['pro'])).toBe(false);
    actions.setNote(note(true));
    expect(selectMatrixDraftContinued(store.state, ['pro'])).toBe(true);
    actions.discardAll();
    actions.setEdit(seatsOnPro(eighty));
    expect(selectMatrixDraftContinued(store.state, ['pro'])).toBe(true);
    expect(selectMatrixDraftContinued(store.state, ['starter'])).toBe(false);
  });

  it('remembers an unfinished draft until it is finished, and forgets it on Discard', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    const copy = { baseSlug: 'pro', familyKey: 'family-pro', unmarked: new Map() };

    actions.startCopy('pro-v2', copy);
    expect(selectMatrixPendingCopyCount(store.state)).toBe(1);
    expect(store.state.copies.get('pro-v2')).toBe(copy);
    expect(selectMatrixVersionUnsaved(store.state, 'pro-v2')).toBe(true);
    actions.finishCopy('pro-v2');
    expect(selectMatrixPendingCopyCount(store.state)).toBe(0);
    expect(selectMatrixVersionUnsaved(store.state, 'pro-v2')).toBe(false);

    actions.startCopy('pro-v2', copy);
    actions.discardAll();
    expect(selectMatrixPendingCopyCount(store.state)).toBe(0);
  });

  it('remembers a draft a save wrote part of until a save finishes it, and forgets it on Discard', () => {
    const { actions, store } = createLicenseMatrixBufferStore();

    actions.markPartlyWritten('pro-v2');
    actions.markPartlyWritten('pro-v2');
    expect([...store.state.partlyWritten]).toEqual(['pro-v2']);
    // Not a change of its own: it counts nothing and holds no Publish.
    expect(selectMatrixEditCount(store.state)).toBe(0);
    expect(selectMatrixVersionUnsaved(store.state, 'pro-v2')).toBe(false);
    actions.finishCopy('pro-v2');
    expect(store.state.partlyWritten.size).toBe(0);

    actions.markPartlyWritten('pro-v2');
    actions.discardAll();
    expect(store.state.partlyWritten.size).toBe(0);
  });

  it('drops a grant an unfinished draft was still to copy once its cell is set, put back or written', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    const grantOf = (entitlementSlug: string) => ({
      entitlementSlug,
      limitCapExceededOveragePercent: null,
      unlimited: false,
      value: { type: 'boolean', value: false },
    });
    actions.startCopy('pro-v2', {
      baseSlug: 'pro',
      familyKey: 'family-pro',
      unmarked: new Map(['sso', 'audit', 'export'].map((slug) => [slug, grantOf(slug)])),
    });

    actions.setEdit({ ...ssoOnStarterDraft, familyKey: 'family-pro', versionSlug: 'pro-v2' });
    actions.revert('pro-v2', 'audit');
    actions.settleWrite('pro-v2', 'export', undefined);

    expect([...(store.state.copies.get('pro-v2')?.unmarked.keys() ?? [])]).toEqual(
      [],
    );
    expect(selectMatrixEdit(store.state, 'pro-v2', 'sso')).toBeDefined();
  });

  it('gives each mounted matrix its own buffer', () => {
    const first = createLicenseMatrixBufferStore();
    const second = createLicenseMatrixBufferStore();

    first.actions.setEdit(seatsOnPro(eighty));

    expect(selectMatrixEditCount(second.store.state)).toBe(0);
  });
});

describe('the notes of the buffer', () => {
  const noNote = { note: '', toDecide: false };
  const seatsNote = (note: string, toDecide = false) => ({
    entitlementSlug: 'seats',
    familyKey: 'family-pro',
    loaded: noNote,
    value: { note, toDecide },
    versionSlug: 'pro',
  });

  it('keeps a note beside the grant edit of its cell, counted once with it', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setNote(seatsNote('  Ask sales  '));

    expect(selectMatrixNoteEdit(store.state, 'pro', 'seats')).toMatchObject({
      after: { note: 'Ask sales', toDecide: false },
      before: noNote,
    });
    expect(selectMatrixEditCount(store.state)).toBe(1);
    expect(selectMatrixVersionUnsaved(store.state, 'pro')).toBe(true);

    actions.setEdit(seatsOnPro(eighty));
    actions.setNote({ ...seatsNote('Other'), versionSlug: 'starter-v2' });
    expect(selectMatrixEditCount(store.state)).toBe(2);
    expect(selectMatrixEditedVersionCount(store.state)).toBe(2);
  });

  it('drops a note set back to what was loaded, and undoes a cell as a whole', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setNote(seatsNote('Ask'));
    actions.setNote(seatsNote(' '));
    expect(selectMatrixNoteEdits(store.state)).toEqual([]);

    actions.setNote(seatsNote('', true));
    actions.setEdit(seatsOnPro(eighty));
    // A grant written leaves the note to its own write.
    actions.revert('pro', 'seats');
    expect(selectMatrixNoteEdit(store.state, 'pro', 'seats')).toBeDefined();
    actions.revertCell('pro', 'seats');
    expect(selectMatrixEditCount(store.state)).toBe(0);
  });

  it('restates notes on the version a save writes, and drops them once written', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setNote(seatsNote('', true));
    const restated = {
      after: { note: '', toDecide: true },
      before: noNote,
      entitlementSlug: 'seats',
      familyKey: 'family-pro',
      versionSlug: 'pro-v2',
    };

    actions.restateNotes(selectMatrixNoteEdits(store.state), 'pro-v2', [
      restated,
    ]);
    expect(selectMatrixNoteEdits(store.state)).toEqual([restated]);

    actions.discardNoteEdits([restated]);
    expect(selectMatrixEditCount(store.state)).toBe(0);
    actions.setNote(seatsNote('Again'));
    actions.discardAll();
    expect(selectMatrixNoteEdits(store.state)).toEqual([]);
  });

  it('keeps a note set while the save runs, on its version, and never restates over it', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setNote(seatsNote('', true));
    const moved = selectMatrixNoteEdits(store.state);
    // The person writes another note on the same cell, and one on the draft.
    actions.setNote(seatsNote('Ask sales', true));
    actions.setNote({ ...seatsNote('Mine'), versionSlug: 'pro-v2' });
    const restated = {
      after: { note: '', toDecide: true },
      before: noNote,
      entitlementSlug: 'seats',
      familyKey: 'family-pro',
      versionSlug: 'pro-v2',
    };

    actions.restateNotes(moved, 'pro-v2', [restated]);
    actions.discardNoteEdits([restated]);

    expect(
      selectMatrixNoteEdits(store.state).map((edit) => [
        edit.versionSlug,
        edit.after.note,
      ]),
    ).toEqual([
      ['pro', 'Ask sales'],
      ['pro-v2', 'Mine'],
    ]);
  });
});
