import { describe, expect, it } from 'vite-plus/test';
import type { MatrixEditValue } from '../../utils/license-matrix-edit.utils';
import {
  createLicenseMatrixBufferStore,
  type SetMatrixEditInput,
  selectMatrixEdit,
  selectMatrixEditCount,
  selectMatrixEditedVersionCount,
  selectMatrixEdits,
} from '../license-matrix-buffer-store';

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

  it('moves the edits of a published version onto the draft a save made from it', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setEdit(seatsOnPro(eighty));

    actions.moveToDraft('pro', 'pro-v2');

    expect(selectMatrixEdit(store.state, 'pro', 'seats')).toBeUndefined();
    expect(selectMatrixEdit(store.state, 'pro-v2', 'seats')).toEqual({
      after: eighty,
      before: fifty,
      destination: 'version',
      entitlementSlug: 'seats',
      familyKey: 'family-pro',
      versionSlug: 'pro-v2',
    });
  });

  it('moves nothing from a version without edits, or onto itself', () => {
    const { actions, store } = createLicenseMatrixBufferStore();
    actions.setEdit(seatsOnPro(eighty));
    const before = store.state.edits;

    actions.moveToDraft('starter', 'starter-v2');
    actions.moveToDraft('pro', 'pro');

    expect(store.state.edits).toBe(before);
  });

  it('gives each mounted matrix its own buffer', () => {
    const first = createLicenseMatrixBufferStore();
    const second = createLicenseMatrixBufferStore();

    first.actions.setEdit(seatsOnPro(eighty));

    expect(selectMatrixEditCount(second.store.state)).toBe(0);
  });
});
