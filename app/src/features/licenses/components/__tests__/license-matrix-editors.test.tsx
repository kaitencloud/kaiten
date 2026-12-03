import { act, render, screen, waitFor } from '@testing-library/react';
import { EditorView } from '@uiw/react-codemirror';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { Entitlement } from '@/api-client';
import { ThemeProvider } from '@/components/theme-provider';
import {
  createLicenseMatrixBufferStore,
  selectMatrixEdit,
  selectMatrixEditCount,
  selectMatrixNoteEdit,
} from '../../store';
import type { MatrixEditValue } from '../../utils/license-matrix-edit.utils';
import {
  combinedCellAt,
  indexMatrixCatalogue,
  type MatrixCellContext,
} from '../../utils/license-matrix-rows.utils';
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
    i18n: { resolvedLanguage: 'en' },
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));

const ERRORS = 'Pages.Licenses.Matrix.Editor.Errors';
const softFifty: MatrixEditValue = {
  kind: 'limit',
  limit: 50,
  overagePercent: 20,
  perResource: false,
};

const NO_NOTE = { note: '', toDecide: false };

function renderNumberEditor(
  value: MatrixEditValue = softFifty,
  note = NO_NOTE,
) {
  const onApply = vi.fn();
  render(
    <LicenseMatrixNumberEditor
      canDecide
      name="Seats"
      note={note}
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
      note: NO_NOTE,
      value: { kind: 'limit', limit: 80, overagePercent: 0, perResource: false },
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
      note: NO_NOTE,
      value: { kind: 'unlimited', perResource: false },
    });
  });

  it('marks a cell to decide, which is no grant, with its note', async () => {
    const user = userEvent.setup();
    const onApply = renderNumberEditor();

    await user.click(
      screen.getByRole('button', { name: 'Pages.Licenses.Matrix.Cell.toDecide' }),
    );
    await user.type(
      screen.getByRole('textbox', { name: /Editor.note/ }),
      '  Ask sales  ',
    );
    expect(
      screen.getByText(/Editor.noteCounter \{"count":9,"max":500\}/),
    ).toBeInTheDocument();
    await user.click(apply());

    expect(onApply).toHaveBeenCalledWith({
      note: { note: '  Ask sales  ', toDecide: true },
      value: { kind: 'notIncluded' },
    });
  });

  it('opens a cell to decide on that choice, and refuses a note over 500 characters', async () => {
    const user = userEvent.setup();
    const onApply = renderNumberEditor(
      { kind: 'notIncluded' },
      { note: '', toDecide: true },
    );
    expect(
      screen.getByRole('button', { name: 'Pages.Licenses.Matrix.Cell.toDecide' }),
    ).toHaveAttribute('aria-pressed', 'true');

    const note = screen.getByRole('textbox', { name: /Editor.note/ });
    await user.click(note);
    await user.paste('é'.repeat(501));
    await user.tab();

    expect(
      await screen.findByText(new RegExp(`${ERRORS}.noteTooLong`)),
    ).toBeInTheDocument();
    // The counter stays below the refusal: by how much the note is too long.
    expect(
      screen.getByText(/Editor.noteCounter \{"count":501,"max":500\}/),
    ).toBeInTheDocument();
    await waitFor(() => expect(apply()).toBeDisabled());
    expect(onApply).not.toHaveBeenCalled();
  });

  it('offers no "to decide" where the cell may not be marked', () => {
    render(
      <LicenseMatrixNumberEditor
        canDecide={false}
        name="Seats"
        note={NO_NOTE}
        onApply={vi.fn()}
        onCancel={vi.fn()}
        perResource={false}
        value={softFifty}
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'Pages.Licenses.Matrix.Cell.toDecide' }),
    ).toBeNull();
  });
});

describe('LicenseMatrixConfigEditor', () => {
  // The JSON field is CodeMirror, whose editable area jsdom cannot type into:
  // its text is replaced through the editor itself, as typing would.
  function write(text: HTMLElement, next: string) {
    const view = EditorView.findFromDOM(text);
    if (!view) throw new Error('No editor around the textbox');
    act(() => {
      view.dispatch({
        changes: { from: 0, insert: next, to: view.state.doc.length },
      });
    });
  }

  async function renderConfigEditor() {
    const onApply = vi.fn();
    render(
      <ThemeProvider>
        <LicenseMatrixConfigEditor
          canDecide
          name="Branding"
          note={NO_NOTE}
          onApply={onApply}
          onCancel={vi.fn()}
          value={{ kind: 'config', value: { theme: 'dark' } }}
        />
      </ThemeProvider>,
    );
    // The JSON field is fetched when it is first drawn.
    const text = await screen.findByRole('textbox', {
      name: /Pages.Licenses.Matrix.Editor.config/,
    });
    return { onApply, text };
  }

  it('applies the JSON object typed in it', async () => {
    const user = userEvent.setup();
    const { onApply, text } = await renderConfigEditor();
    expect(EditorView.findFromDOM(text)?.state.doc.toString()).toBe(
      '{\n  "theme": "dark"\n}',
    );

    write(text, '{"theme": "light"}');
    await user.click(apply());

    expect(onApply).toHaveBeenCalledWith({
      note: NO_NOTE,
      value: { kind: 'config', value: { theme: 'light' } },
    });
  });

  it('refuses text that is not a JSON object, under the field', async () => {
    const user = userEvent.setup();
    const { onApply, text } = await renderConfigEditor();

    write(text, '{"theme": ');
    expect(
      await screen.findByText(new RegExp(`${ERRORS}.configInvalidJson`)),
    ).toHaveAttribute('data-slot', 'form-message');

    write(text, '[1]');
    expect(
      await screen.findByText(new RegExp(`${ERRORS}.configNotObject`)),
    ).toHaveAttribute('data-slot', 'form-message');
    await waitFor(() => expect(apply()).toBeDisabled());
    await user.click(apply());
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
    loadedNote = NO_NOTE,
  ) {
    const buffer = createLicenseMatrixBufferStore();
    const editing: LicenseMatrixEditing = {
      ...buffer,
      aiAvailable: true,
      locked: false,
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
          loadedNote={loadedNote}
          versionSlug="starter"
        />
      </LicenseMatrixEditingProvider>,
    );
    return buffer;
  }

  it('includes a BOOLEAN in one click, for a new draft of a published version, and marks it', async () => {
    const user = userEvent.setup();
    const { store } = renderCell();
    const toggle = () =>
      screen.getByRole('button', { name: /Pages.Licenses.Matrix.Cell/ });

    await user.click(toggle());

    expect(selectMatrixEdit(store.state, 'starter', 'sso')).toMatchObject({
      after: { kind: 'included' },
      before: { kind: 'notIncluded' },
      destination: 'newDraft',
    });
    expect(toggle()).toHaveAccessibleName(
      /Pages.Licenses.Matrix.Cell.changedNewDraft/,
    );

    // A second click puts it back: nothing is left to save.
    await user.click(toggle());
    expect(selectMatrixEdit(store.state, 'starter', 'sso')).toBeUndefined();
  });

  it('marks a BOOLEAN to decide from the button beside it, and reads it so', async () => {
    const user = userEvent.setup();
    const { store } = renderCell({}, 'DRAFT', {
      note: 'Ask sales',
      toDecide: false,
    });
    const toggle = () =>
      screen.getByRole('button', { name: /Pages.Licenses.Matrix.Cell/ });
    // The note is in the cell's name, and its tooltip.
    expect(toggle()).toHaveAccessibleName(/Cell.note \{"note":"Ask sales"\}/);

    await user.click(
      screen.getByRole('button', { name: /Pages.Licenses.Matrix.Editor.openNote/ }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Pages.Licenses.Matrix.Cell.toDecide' }),
    );
    await user.click(apply());

    expect(selectMatrixNoteEdit(store.state, 'starter', 'sso')).toMatchObject({
      after: { note: 'Ask sales', toDecide: true },
      before: { note: 'Ask sales', toDecide: false },
    });
    expect(toggle()).toHaveAccessibleName(/Cell.changed .*Cell.toDecide/);

    // One click includes it, which clears the mark: a grant decides the cell.
    await user.click(toggle());
    expect(selectMatrixNoteEdit(store.state, 'starter', 'sso')).toBeUndefined();
    expect(selectMatrixEdit(store.state, 'starter', 'sso')?.after).toEqual({
      kind: 'included',
    });
  });

  it('offers no editor to a session that may not update', () => {
    renderCell({ mayUpdate: false });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers no editor, nor the note’s, while a save runs', () => {
    renderCell({ locked: true }, 'DRAFT');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers the note alone on an archived version', async () => {
    const user = userEvent.setup();
    const { store } = renderCell({}, 'ARCHIVED');

    await user.click(screen.getByRole('button'));
    expect(
      screen.queryByRole('button', { name: 'Pages.Licenses.Matrix.Cell.toDecide' }),
    ).toBeNull();
    await user.type(
      screen.getByRole('textbox', { name: /Editor.note/ }),
      'Kept for the record',
    );
    await user.click(apply());

    expect(selectMatrixEdit(store.state, 'starter', 'sso')).toBeUndefined();
    expect(selectMatrixNoteEdit(store.state, 'starter', 'sso')?.after).toEqual({
      note: 'Kept for the record',
      toDecide: false,
    });
  });

  it('shows a combined entitlement’s total, follows an unsaved edit of its source with a mark of its own, and is no edit itself', () => {
    const seats = { id: 'ent-seats', name: 'Seats', slug: 'seats', type: 'NUMBER' } as Entitlement;
    const capacity = {
      id: 'ent-capacity',
      name: 'Capacity',
      slug: 'capacity',
      sources: [{ entitlementSlug: 'seats', weight: '1.5' }],
      type: 'NUMBER',
      unitPlural: 'units',
      usageSource: 'COMBINED_USAGE',
    } as Entitlement;
    const context: MatrixCellContext = {
      aiAvailable: true,
      catalogue: indexMatrixCatalogue([seats, capacity]),
      grants: new Map([
        [
          'starter',
          new Map([
            [
              'seats',
              {
                entitlementSlug: 'seats',
                limitCapExceededOveragePercent: 0,
                unlimited: false,
                value: { type: 'number', value: 10 },
              },
            ],
          ]),
        ],
      ]),
      notes: new Map(),
    };
    const buffer = createLicenseMatrixBufferStore();
    render(
      <LicenseMatrixEditingProvider
        value={{
          ...buffer,
          aiAvailable: true,
          locked: false,
          mayCreateVersion: true,
          mayUpdate: true,
        }}
      >
        <LicenseMatrixEditableCell
          addons={undefined}
          entitlement={capacity}
          familyKey="family-starter"
          lifecycleState="PUBLISHED"
          loaded={combinedCellAt(context, capacity, 'starter')}
          loadedNote={NO_NOTE}
          readCombined={(unsaved) => combinedCellAt(context, capacity, 'starter', unsaved)}
          versionSlug="starter"
        />
      </LicenseMatrixEditingProvider>,
    );
    const cell = screen.getByRole('button');
    expect(cell).toHaveAccessibleName(
      'Pages.Licenses.Matrix.Cell.computed {"parts":"Pages.Licenses.Entitlements.Computed.part {\\"grant\\":\\"10\\",\\"name\\":\\"Seats\\",\\"weight\\":\\"1.5\\"}","total":"15 units"}',
    );
    expect(cell.querySelector('[data-slot="follows-unsaved-mark"]')).toBeNull();

    act(() =>
      buffer.actions.setEdit({
        destination: 'newDraft',
        entitlementSlug: 'seats',
        familyKey: 'family-starter',
        loaded: { kind: 'limit', limit: 10, overagePercent: 0, perResource: false },
        value: { kind: 'limit', limit: 7, overagePercent: 0, perResource: false },
        versionSlug: 'starter',
      }),
    );
    // It says it reads an unsaved change, and what is saved, in its name and
    // its tooltip.
    expect(cell).toHaveAccessibleName(
      /"total":"10.5 units"}.* Pages\.Licenses\.Matrix\.Cell\.followsUnsaved \{"saved":"15 units"\}$/,
    );
    expect(cell.querySelector('[title]')).toHaveAttribute(
      'title',
      expect.stringContaining('Cell.followsUnsaved {"saved":"15 units"}'),
    );
    // A mark of its own; its cell holds no edit: not the edit's mark, not counted.
    expect(cell.querySelector('[data-slot="follows-unsaved-mark"]')).not.toBeNull();
    expect(selectMatrixEdit(buffer.store.state, 'starter', 'capacity')).toBeUndefined();
    expect(cell.querySelector('[data-slot="unsaved-mark"]')).toBeNull();
    expect(selectMatrixEditCount(buffer.store.state)).toBe(1);

    // Seats set back to its saved 10: the total is as saved, and unmarked.
    act(() => buffer.actions.revertCell('starter', 'seats'));
    expect(cell).not.toHaveAccessibleName(/followsUnsaved/);
    expect(cell.querySelector('[data-slot="follows-unsaved-mark"]')).toBeNull();
  });
});
