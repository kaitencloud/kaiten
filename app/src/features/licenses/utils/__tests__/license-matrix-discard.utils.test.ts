import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vite-plus/test';
import type { MatrixDraftCopy } from '../../store';
import {
  matrixDiscardDescription,
  unfinishedDrafts,
} from '../license-matrix-discard.utils';

// Keys come back verbatim, followed by the values they are given.
const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as TFunction;

const KEY = 'Pages.Licenses.Matrix.Discard';
const copy = (baseSlug: string): MatrixDraftCopy => ({
  baseSlug,
  familyKey: baseSlug,
  unmarked: new Map(),
});
const names: Record<string, string> = {
  pro: 'Pro v1',
  'pro-v2': 'Pro v2',
  starter: 'Starter v4',
  'starter-v5': 'Starter v5',
};
const nameOf = (slug: string) => names[slug] ?? slug;
const everything = { prices: true, rules: true };

describe('unfinishedDrafts', () => {
  it('names each draft a save left unfinished and the version it copies from', () => {
    expect(
      unfinishedDrafts(
        new Map([
          ['pro-v2', copy('pro')],
          ['starter-v5', copy('starter')],
        ]),
        nameOf,
      ),
    ).toEqual([
      { base: 'Pro v1', draft: 'Pro v2' },
      { base: 'Starter v4', draft: 'Starter v5' },
    ]);
  });
});

describe('matrixDiscardDescription', () => {
  it('says nothing was sent when only edits are pending', () => {
    expect(matrixDiscardDescription(t, 'en', 3, [], everything)).toBe(
      `${KEY}.description`,
    );
  });

  it('names an unfinished draft and what it will lack, not "nothing was sent"', () => {
    const text = matrixDiscardDescription(
      t,
      'en',
      0,
      [{ base: 'Pro v1', draft: 'Pro v2' }],
      everything,
    );

    expect(text).toBe(
      `${KEY}.unfinished ${JSON.stringify({
        bases: 'Pro v1',
        count: 1,
        drafts: 'Pro v2',
        lacks: `${KEY}.Lacks.grants, ${KEY}.Lacks.notes, ${KEY}.Lacks.prices, and ${KEY}.Lacks.rules`,
      })}`,
    );
    expect(text).not.toContain(`${KEY}.description`);
  });

  it('leaves out the prices where billing is off and the rules where AI credits are', () => {
    const text = matrixDiscardDescription(
      t,
      'en',
      0,
      [{ base: 'Pro v1', draft: 'Pro v2' }],
      { prices: false, rules: false },
    );

    expect(text).toContain(
      `"lacks":"${KEY}.Lacks.grants and ${KEY}.Lacks.notes"`,
    );
  });

  it('says both when edits and unfinished drafts are pending, every draft and base named once', () => {
    const text = matrixDiscardDescription(
      t,
      'en',
      2,
      [
        { base: 'Pro v1', draft: 'Pro v2' },
        { base: 'Starter v4', draft: 'Starter v5' },
      ],
      everything,
    );

    expect(text.startsWith(`${KEY}.edits ${KEY}.unfinished `)).toBe(true);
    expect(text).toContain('"bases":"Pro v1 and Starter v4"');
    expect(text).toContain('"count":2');
    expect(text).toContain('"drafts":"Pro v2 and Starter v5"');
  });
});
