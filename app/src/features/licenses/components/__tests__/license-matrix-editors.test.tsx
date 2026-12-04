import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ChangeEvent } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { Entitlement } from '@/api-client';
import { createLicenseMatrixBufferStore, selectMatrixEdit } from '../../store';
import type { MatrixEditValue } from '../../utils/license-matrix-edit.utils';
import { LicenseMatrixConfigEditor } from '../matrix/license-matrix-config-editor';
import { LicenseMatrixEditableCell } from '../matrix/license-matrix-editable-cell';
import {
  type LicenseMatrixEditing,
  LicenseMatrixEditingProvider,
} from '../matrix/license-matrix-editing-context';
import { LicenseMatrixNumberEditor } from '../matrix/license-matrix-number-editor';

vi.mock('react-i18next', () => ({
  // Keys come back verbatim, followed by the values they are given.
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));

// Monaco does not run in jsdom: a text area stands for it, named as the
// editor names it.
vi.mock('@/functionals/code-editor', () => ({
  CodeEditor: ({
    onChange,
    options,
    value,
  }: {
    onChange: (value: string) => void;
    options: { ariaLabel: string };
    value: string;
  }) => (
    <textarea
      aria-label={options.ariaLabel}
      onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
        onChange(event.target.value)
      }
      value={value}
    />
  ),
}));

const ERRORS = 'Pages.Licenses.Matrix.Editor.Errors';
const softFifty: MatrixEditValue = {
  kind: 'limit',
  limit: 50,
  overagePercent: 20,
  perResource: false,
};

function renderNumberEditor(value: MatrixEditValue = softFifty) {
  const onApply = vi.fn();
  render(
    <LicenseMatrixNumberEditor
      name="Seats"
      onApply={onApply}
      onCancel={vi.fn()}
      perResource={false}
      value={value}
    />,
  );
  return onApply;
}

const apply = () => screen.getByRole('button', { name: 'Common.apply' });

describe('LicenseMatrixNumberEditor', () => {
  it('opens on the cell, and applies a hard limit typed in it', async () => {
    const user = userEvent.setup();
    const onApply = renderNumberEditor();
    const limit = screen.getByRole('textbox', {
      name: /Pages.Licenses.Matrix.Editor.limit/,
    });
    expect(limit).toHaveValue('50');
    expect(
      screen.getByRole('textbox', { name: /Editor.overage/ }),
    ).toHaveValue('20');

    await user.clear(limit);
    await user.type(limit, '80');
    await user.click(
      screen.getByRole('button', { name: 'Pages.Licenses.Matrix.Editor.hard' }),
    );
    // A hard limit has no overage to set.
    expect(screen.queryByRole('textbox', { name: /Editor.overage/ })).toBe(
      null,
    );
    await user.click(apply());

    expect(onApply).toHaveBeenCalledWith({
      kind: 'limit',
      limit: 80,
      overagePercent: 0,
      perResource: false,
    });
  });

  it('refuses a limit that is not a whole number, and applies nothing', async () => {
    const user = userEvent.setup();
    const onApply = renderNumberEditor();
    const limit = screen.getByRole('textbox', {
      name: /Pages.Licenses.Matrix.Editor.limit/,
    });

    await user.clear(limit);
    await user.type(limit, '2.5');
    await user.tab();

    expect(
      await screen.findByText(new RegExp(`${ERRORS}.limitInvalid`)),
    ).toBeInTheDocument();
    expect(apply()).toBeDisabled();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('sets a cell to unlimited, or to not included', async () => {
    const user = userEvent.setup();
    const onApply = renderNumberEditor({ kind: 'notIncluded' });
    expect(
      screen.queryByRole('textbox', { name: /Editor.limit/ }),
    ).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Pages.Licenses.Matrix.Cell.unlimited' }),
    );
    await user.click(apply());

    expect(onApply).toHaveBeenCalledWith({
      kind: 'unlimited',
      perResource: false,
    });
  });
});

describe('LicenseMatrixConfigEditor', () => {
  function renderConfigEditor() {
    const onApply = vi.fn();
    render(
      <LicenseMatrixConfigEditor
        name="Branding"
        onApply={onApply}
        onCancel={vi.fn()}
        value={{ kind: 'config', value: { theme: 'dark' } }}
      />,
    );
    const text = screen.getByRole('textbox', {
      name: /Pages.Licenses.Matrix.Editor.config/,
    });
    return { onApply, text };
  }

  it('applies the JSON object typed in it', async () => {
    const user = userEvent.setup();
    const { onApply, text } = renderConfigEditor();
    expect(text).toHaveValue('{\n  "theme": "dark"\n}');

    await user.clear(text);
    await user.click(text);
    await user.paste('{"theme": "light"}');
    await user.click(apply());

    expect(onApply).toHaveBeenCalledWith({
      kind: 'config',
      value: { theme: 'light' },
    });
  });

  it('refuses text that is not a JSON object', async () => {
    const user = userEvent.setup();
    const { onApply, text } = renderConfigEditor();

    await user.clear(text);
    await user.click(text);
    await user.paste('{"theme": ');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      `${ERRORS}.configInvalidJson`,
    );

    await user.clear(text);
    await user.paste('[1]');
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        `${ERRORS}.configNotObject`,
      ),
    );
    expect(apply()).toBeDisabled();
    expect(onApply).not.toHaveBeenCalled();
  });
});

describe('LicenseMatrixEditableCell', () => {
  const sso = {
    id: 'ent-sso',
    name: 'SSO',
    slug: 'sso',
    type: 'BOOLEAN',
  } as Entitlement;

  function renderCell(
    rights: Partial<LicenseMatrixEditing> = {},
    lifecycleState: 'ARCHIVED' | 'DRAFT' | 'PUBLISHED' = 'PUBLISHED',
  ) {
    const buffer = createLicenseMatrixBufferStore();
    const editing: LicenseMatrixEditing = {
      ...buffer,
      aiAvailable: true,
      mayCreateVersion: true,
      mayUpdate: true,
      ...rights,
    };
    render(
      <LicenseMatrixEditingProvider value={editing}>
        <LicenseMatrixEditableCell
          addons={undefined}
          entitlement={sso}
          familyKey="family-starter"
          lifecycleState={lifecycleState}
          loaded={{ kind: 'notIncluded' }}
          versionSlug="starter"
        />
      </LicenseMatrixEditingProvider>,
    );
    return buffer;
  }

  it('includes a BOOLEAN in one click, for a new draft of a published version, and marks it', async () => {
    const user = userEvent.setup();
    const { store } = renderCell();

    await user.click(screen.getByRole('button'));

    expect(selectMatrixEdit(store.state, 'starter', 'sso')).toMatchObject({
      after: { kind: 'included' },
      before: { kind: 'notIncluded' },
      destination: 'newDraft',
    });
    expect(screen.getByRole('button')).toHaveAccessibleName(
      /Pages.Licenses.Matrix.Cell.changedNewDraft/,
    );

    // A second click puts it back: nothing is left to save.
    await user.click(screen.getByRole('button'));
    expect(selectMatrixEdit(store.state, 'starter', 'sso')).toBeUndefined();
  });

  it('offers no editor to a session that may not update', () => {
    renderCell({ mayUpdate: false });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers no editor on an archived version', () => {
    renderCell({}, 'ARCHIVED');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
