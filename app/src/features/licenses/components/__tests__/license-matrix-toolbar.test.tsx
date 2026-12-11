import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { LicenseMatrixToolbar } from '../matrix/license-matrix-toolbar';

vi.mock('react-i18next', () => ({
  // Keys come back verbatim, followed by the values they are given.
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));

const EXPORT = 'Pages.Licenses.Matrix.Toolbar.export';
const EXPORT_SAVED = 'Pages.Licenses.Matrix.Toolbar.exportSaved';

function renderToolbar(exportsSaved: boolean, actions?: ReactNode) {
  const onExport = vi.fn();
  render(
    <LicenseMatrixToolbar
      columnCount={2}
      diff
      exportsSaved={exportsSaved}
      families={[]}
      onDiffChange={vi.fn()}
      onExport={onExport}
      onQueryChange={vi.fn()}
      onToggleFamily={vi.fn()}
      q=""
      rowCount={3}
      shownFamilies={new Set()}
      actions={actions}
    />,
  );
  return onExport;
}

describe('LicenseMatrixToolbar', () => {
  it('says nothing more of the export while no edit is pending', () => {
    renderToolbar(false);

    expect(screen.getByRole('button', { name: EXPORT })).not.toHaveAttribute(
      'aria-describedby',
    );
    expect(screen.queryByText(EXPORT_SAVED)).toBeNull();
  });

  it('says the export writes the saved values while edits are pending', async () => {
    const onExport = renderToolbar(true);
    const button = screen.getByRole('button', { name: EXPORT });

    expect(screen.getByText(EXPORT_SAVED)).toBeVisible();
    // The line describes the button: a screen reader hears it with the name,
    // which stays the same.
    expect(button).toHaveAccessibleDescription(EXPORT_SAVED);
    await userEvent.click(button);
    expect(onExport).toHaveBeenCalledOnce();
  });

  it('draws the actions of the page at the right end, after the export', () => {
    renderToolbar(false, <button type="button">the actions</button>);

    const buttons = screen.getAllByRole('button').map((button) => button.textContent);
    expect(buttons.at(-1)).toBe('the actions');
    expect(buttons.at(-2)).toBe(EXPORT);
  });

  it('draws no actions when the page gives none', () => {
    renderToolbar(false);

    expect(screen.queryByText('the actions')).toBeNull();
  });
});
