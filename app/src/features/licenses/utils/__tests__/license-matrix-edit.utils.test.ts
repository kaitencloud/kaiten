import { describe, expect, it } from 'vite-plus/test';
import {
  configEditorError,
  configEditorValues,
  matrixEditDestination,
  matrixEditorKind,
  matrixEditRefusal,
  type NumberEditorValues,
  numberEditorErrors,
  numberEditorValues,
  parseConfigEditor,
  parseNumberEditor,
  sameMatrixValue,
  toggleBooleanValue,
} from '../license-matrix-edit.utils';

const ERRORS = 'Pages.Licenses.Matrix.Editor.Errors';

const number = { type: 'NUMBER', usageSource: 'CALCULATED_USAGE' } as const;
const aiCredits = {
  type: 'NUMBER_AI_CREDIT',
  usageSource: 'CALCULATED_USAGE',
} as const;
const combined = { type: 'NUMBER', usageSource: 'COMBINED_USAGE' } as const;

const mayEverything = {
  aiAvailable: true,
  mayCreateVersion: true,
  mayUpdate: true,
};

describe('matrixEditDestination', () => {
  it('sends an edit of a published column to a new draft, of a draft to that draft', () => {
    expect(matrixEditDestination('PUBLISHED')).toBe('newDraft');
    // A version written before the lifecycle existed reads as published.
    expect(matrixEditDestination(undefined)).toBe('newDraft');
    expect(matrixEditDestination('DRAFT')).toBe('version');
  });

  it('has no destination for an archived version', () => {
    expect(matrixEditDestination('ARCHIVED')).toBeUndefined();
  });
});

describe('matrixEditRefusal', () => {
  it('lets a session that may update edit a draft and a published version', () => {
    for (const lifecycleState of ['DRAFT', 'PUBLISHED'] as const) {
      expect(
        matrixEditRefusal({
          ...mayEverything,
          entitlement: number,
          lifecycleState,
        }),
      ).toBeUndefined();
    }
  });

  it('refuses a combined entitlement, whatever else', () => {
    expect(
      matrixEditRefusal({
        ...mayEverything,
        entitlement: combined,
        lifecycleState: 'DRAFT',
      }),
    ).toBe('combined');
  });

  it('refuses an archived version', () => {
    expect(
      matrixEditRefusal({
        ...mayEverything,
        entitlement: number,
        lifecycleState: 'ARCHIVED',
      }),
    ).toBe('archived');
  });

  it('refuses a session without license.update', () => {
    expect(
      matrixEditRefusal({
        ...mayEverything,
        entitlement: number,
        lifecycleState: 'DRAFT',
        mayUpdate: false,
      }),
    ).toBe('noPermission');
  });

  it('refuses a published column to a session that may not make a new version', () => {
    const input = {
      ...mayEverything,
      entitlement: number,
      mayCreateVersion: false,
    };

    expect(
      matrixEditRefusal({ ...input, lifecycleState: 'PUBLISHED' }),
    ).toBe('noPermission');
    expect(matrixEditRefusal({ ...input, lifecycleState: 'DRAFT' })).toBe(
      undefined,
    );
  });

  it('refuses an AI credit grant while AI credits are off, and only that', () => {
    const input = {
      ...mayEverything,
      aiAvailable: false,
      lifecycleState: 'DRAFT' as const,
    };

    expect(matrixEditRefusal({ ...input, entitlement: aiCredits })).toBe(
      'aiUnavailable',
    );
    expect(matrixEditRefusal({ ...input, entitlement: number })).toBe(
      undefined,
    );
  });
});

describe('matrixEditorKind', () => {
  it('opens one editor per type, AI credits on the number editor', () => {
    expect(matrixEditorKind('BOOLEAN')).toBe('boolean');
    expect(matrixEditorKind('CONFIG')).toBe('config');
    expect(matrixEditorKind('NUMBER')).toBe('number');
    expect(matrixEditorKind('NUMBER_AI_CREDIT')).toBe('number');
  });
});

describe('toggleBooleanValue and sameMatrixValue', () => {
  it('turns included into not included and back', () => {
    expect(toggleBooleanValue({ kind: 'included' })).toEqual({
      kind: 'notIncluded',
    });
    expect(toggleBooleanValue({ kind: 'notIncluded' })).toEqual({
      kind: 'included',
    });
  });

  it('compares two values as the matrix reads them', () => {
    expect(
      sameMatrixValue(
        { kind: 'config', value: { a: 1, b: 2 } },
        { kind: 'config', value: { b: 2, a: 1 } },
      ),
    ).toBe(true);
    expect(
      sameMatrixValue(
        { kind: 'limit', limit: 5, overagePercent: 0, perResource: false },
        { kind: 'limit', limit: 5, overagePercent: 10, perResource: false },
      ),
    ).toBe(false);
  });
});

describe('the number editor', () => {
  const limit = (values: Partial<NumberEditorValues>): NumberEditorValues => ({
    enforcement: 'hard',
    limit: '100',
    mode: 'limit',
    overagePercent: '',
    ...values,
  });

  it('opens on the value of the cell', () => {
    expect(numberEditorValues({ kind: 'notIncluded' })).toMatchObject({
      mode: 'notIncluded',
    });
    expect(
      numberEditorValues({ kind: 'unlimited', perResource: false }),
    ).toMatchObject({ mode: 'unlimited' });
    expect(
      numberEditorValues({
        kind: 'limit',
        limit: 50,
        overagePercent: 20,
        perResource: false,
      }),
    ).toEqual({
      enforcement: 'soft',
      limit: '50',
      mode: 'limit',
      overagePercent: '20',
    });
    expect(
      numberEditorValues({
        kind: 'limit',
        limit: 0,
        overagePercent: 0,
        perResource: false,
      }),
    ).toEqual({
      enforcement: 'hard',
      limit: '0',
      mode: 'limit',
      overagePercent: '',
    });
  });

  it('asks for a whole limit from 0', () => {
    expect(numberEditorErrors(limit({ limit: ' ' }))).toEqual({
      limit: `${ERRORS}.limitRequired`,
    });
    expect(numberEditorErrors(limit({ limit: '1.5' }))).toEqual({
      limit: `${ERRORS}.limitInvalid`,
    });
    // "Unlimited" is a mode of its own, not a limit.
    expect(numberEditorErrors(limit({ limit: 'unlimited' }))).toEqual({
      limit: `${ERRORS}.limitInvalid`,
    });
    expect(numberEditorErrors(limit({ limit: '-1' }))).toEqual({
      limit: `${ERRORS}.limitInvalid`,
    });
    expect(numberEditorErrors(limit({ limit: '0' }))).toEqual({});
  });

  it('asks a soft limit for a whole overage above 0', () => {
    expect(
      numberEditorErrors(limit({ enforcement: 'soft', overagePercent: '' })),
    ).toEqual({ overagePercent: `${ERRORS}.overageRequired` });
    expect(
      numberEditorErrors(limit({ enforcement: 'soft', overagePercent: '2.5' })),
    ).toEqual({ overagePercent: `${ERRORS}.overageInvalid` });
    expect(
      numberEditorErrors(limit({ enforcement: 'soft', overagePercent: '15%' })),
    ).toEqual({});
    // The API refuses an overage above 32767%.
    expect(
      numberEditorErrors(limit({ enforcement: 'soft', overagePercent: '40000' })),
    ).toEqual({ overagePercent: `${ERRORS}.overageInvalid` });
    expect(
      numberEditorErrors(limit({ enforcement: 'soft', overagePercent: '32767' })),
    ).toEqual({});
    // A hard limit ignores what the overage field held.
    expect(
      numberEditorErrors(limit({ enforcement: 'hard', overagePercent: 'x' })),
    ).toEqual({});
  });

  it('checks nothing but a limit', () => {
    expect(
      numberEditorErrors(limit({ limit: '', mode: 'unlimited' })),
    ).toEqual({});
  });

  it('builds the value it holds', () => {
    expect(parseNumberEditor(limit({ mode: 'notIncluded' }), false)).toEqual({
      kind: 'notIncluded',
    });
    expect(parseNumberEditor(limit({ mode: 'unlimited' }), true)).toEqual({
      kind: 'unlimited',
      perResource: true,
    });
    expect(
      parseNumberEditor(
        limit({ enforcement: 'soft', limit: '80', overagePercent: '10' }),
        false,
      ),
    ).toEqual({
      kind: 'limit',
      limit: 80,
      overagePercent: 10,
      perResource: false,
    });
    expect(
      parseNumberEditor(limit({ overagePercent: '10' }), false),
    ).toMatchObject({ overagePercent: 0 });
  });

  it('builds nothing while a field is wrong', () => {
    expect(parseNumberEditor(limit({ limit: 'abc' }), false)).toBeUndefined();
  });
});

describe('the configuration editor', () => {
  it('opens on the configuration, indented, or on an empty object', () => {
    expect(configEditorValues({ kind: 'config', value: { a: 1 } })).toEqual({
      mode: 'config',
      text: '{\n  "a": 1\n}',
    });
    expect(configEditorValues({ kind: 'notIncluded' })).toEqual({
      mode: 'notIncluded',
      text: '{}',
    });
  });

  it('refuses broken JSON and JSON that is not an object', () => {
    const config = (text: string) => ({ mode: 'config' as const, text });

    expect(configEditorError(config('{'))).toBe(`${ERRORS}.configInvalidJson`);
    expect(configEditorError(config('[1]'))).toBe(`${ERRORS}.configNotObject`);
    expect(configEditorError(config('3'))).toBe(`${ERRORS}.configNotObject`);
    expect(configEditorError(config('null'))).toBe(
      `${ERRORS}.configNotObject`,
    );
    expect(configEditorError(config('{"a": [1]}'))).toBeUndefined();
    // Not included reads no text.
    expect(configEditorError({ mode: 'notIncluded', text: '{' })).toBe(
      undefined,
    );
  });

  it('builds the value it holds, or nothing while the text is wrong', () => {
    expect(parseConfigEditor({ mode: 'config', text: '{"a": 1}' })).toEqual({
      kind: 'config',
      value: { a: 1 },
    });
    expect(parseConfigEditor({ mode: 'notIncluded', text: '' })).toEqual({
      kind: 'notIncluded',
    });
    expect(parseConfigEditor({ mode: 'config', text: '[' })).toBeUndefined();
  });
});
