import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vite-plus/test';
import type { MatrixDraftCopy } from '../../store';
import {
  matrixDiscardDescription,
  partlyWrittenDrafts,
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
/** An unfinished draft that still has grants and notes to write. */
const lacking = (base: string, draft: string) => ({
  base,
  draft,
  grants: true,
  notes: true,
});

describe('unfinishedDrafts', () => {
  const held = new Map([['seats', {}]]) as never;

  it('names each draft a save left unfinished and the version it copies from', () => {
    expect(
      unfinishedDrafts(
        {
          copies: new Map([
            ['pro-v2', copy('pro')],
            ['starter-v5', copy('starter')],
          ]),
          edits: new Map(),
          notes: new Map(),
        },
        nameOf,
      ),
    ).toEqual([
      { base: 'Pro v1', draft: 'Pro v2', grants: false, notes: false },
      { base: 'Starter v4', draft: 'Starter v5', grants: false, notes: false },
    ]);
  });

  it('says which still has grants to write, copied or edited, and which notes', () => {
    const copying: MatrixDraftCopy = {
      ...copy('starter'),
      unmarked: new Map([['sso', {}]]) as never,
    };
    expect(
      unfinishedDrafts(
        {
          copies: new Map([
            ['pro-v2', copy('pro')],
            ['starter-v5', copying],
          ]),
          edits: new Map([['pro-v2', held]]),
          notes: new Map([['pro-v2', held]]),
        },
        nameOf,
      ),
    ).toEqual([
      { base: 'Pro v1', draft: 'Pro v2', grants: true, notes: true },
      { base: 'Starter v4', draft: 'Starter v5', grants: true, notes: false },
    ]);
  });
});

describe('partlyWrittenDrafts', () => {
  const held = new Map([['seats', {}]]) as never;

  it('names a draft a save wrote part of while it still has a change, and not an unfinished one', () => {
    expect(
      partlyWrittenDrafts(
        {
          copies: new Map([['starter-v5', copy('starter')]]),
          edits: new Map([
            ['pro-v2', held],
            ['starter-v5', held],
          ]),
          notes: new Map(),
          partlyWritten: new Set(['pro-v2', 'starter-v5']),
        },
        nameOf,
      ),
    ).toEqual(['Pro v2']);
  });

  it('counts a note left to write, and leaves out a draft with nothing left', () => {
    expect(
      partlyWrittenDrafts(
        {
          copies: new Map(),
          edits: new Map(),
          notes: new Map([['pro-v2', held]]),
          partlyWritten: new Set(['pro-v2', 'starter-v5']),
        },
        nameOf,
      ),
    ).toEqual(['Pro v2']);
  });
});

describe('matrixDiscardDescription', () => {
  it('says nothing was sent when only edits are pending', () => {
    expect(matrixDiscardDescription(t, 'en', 3, [], everything)).toBe(
      `${KEY}.description`,
    );
  });

  it('names a draft a save wrote part of the changes on, not "nothing was sent"', () => {
    const text = matrixDiscardDescription(t, 'en', 1, [], everything, [
      'Pro v2',
      'Starter v5',
    ]);

    expect(text).toBe(
      `${KEY}.edits ${KEY}.partial ${JSON.stringify({
        count: 2,
        drafts: 'Pro v2 and Starter v5',
      })}`,
    );
    expect(text).not.toContain(`${KEY}.description`);
  });

  it('says the partly written drafts before the unfinished ones', () => {
    const text = matrixDiscardDescription(
      t,
      'en',
      1,
      [lacking('Starter v4', 'Starter v5')],
      everything,
      ['Pro v2'],
    );

    expect(text.startsWith(`${KEY}.edits ${KEY}.partial `)).toBe(true);
    expect(text).toContain(` ${KEY}.unfinished `);
  });

  it('names an unfinished draft and what it will lack, not "nothing was sent"', () => {
    const text = matrixDiscardDescription(
      t,
      'en',
      0,
      [lacking('Pro v1', 'Pro v2')],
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
      [lacking('Pro v1', 'Pro v2')],
      { prices: false, rules: false },
    );

    expect(text).toContain(
      `"lacks":"${KEY}.Lacks.grants and ${KEY}.Lacks.notes"`,
    );
  });

  it('leaves out the grants and notes a save already wrote on the draft', () => {
    // Pro v2 got every grant and its notes, then the copy of the prices failed.
    const text = matrixDiscardDescription(
      t,
      'en',
      0,
      [{ base: 'Pro v1', draft: 'Pro v2', grants: false, notes: false }],
      everything,
    );

    expect(text).toContain(
      `"lacks":"${KEY}.Lacks.prices and ${KEY}.Lacks.rules"`,
    );
    expect(text).not.toContain(`${KEY}.Lacks.grants`);
    expect(text).not.toContain(`${KEY}.Lacks.notes`);
  });

  it('says a draft with nothing left the buffer knows of apart, and each group of drafts with what it lacks', () => {
    const text = matrixDiscardDescription(
      t,
      'en',
      0,
      [
        { base: 'Pro v1', draft: 'Pro v2', grants: false, notes: false },
        { base: 'Starter v4', draft: 'Starter v5', grants: false, notes: true },
      ],
      { prices: false, rules: false },
    );

    expect(text).toBe(
      `${KEY}.unfinishedComplete ${JSON.stringify({
        bases: 'Pro v1',
        count: 1,
        drafts: 'Pro v2',
        lacks: '',
      })} ${KEY}.unfinished ${JSON.stringify({
        bases: 'Starter v4',
        count: 1,
        drafts: 'Starter v5',
        lacks: `${KEY}.Lacks.notes`,
      })}`,
    );
  });

  it('says both when edits and unfinished drafts are pending, every draft and base named once', () => {
    const text = matrixDiscardDescription(
      t,
      'en',
      2,
      [
        lacking('Pro v1', 'Pro v2'),
        lacking('Starter v4', 'Starter v5'),
      ],
      everything,
    );

    expect(text.startsWith(`${KEY}.edits ${KEY}.unfinished `)).toBe(true);
    expect(text).toContain('"bases":"Pro v1 and Starter v4"');
    expect(text).toContain('"count":2');
    expect(text).toContain('"drafts":"Pro v2 and Starter v5"');
  });
});
