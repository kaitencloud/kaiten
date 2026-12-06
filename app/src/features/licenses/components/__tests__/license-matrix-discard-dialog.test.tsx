import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { LicenseMatrixDiscardDialog } from '../matrix/license-matrix-discard-dialog';

vi.mock('react-i18next', () => ({
  // Keys come back verbatim, followed by the values they are given.
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));

vi.mock('@/domains/ai-credits', () => ({
  useAiAccess: () => ({ allows: () => false, available: false }),
}));

vi.mock('@/domains/billing', () => ({
  useBillingCapabilities: () => ({ isEnabled: true }),
}));

const KEY = 'Pages.Licenses.Matrix.Discard';

function renderDialog(
  count: number,
  drafts: Array<{
    base: string;
    draft: string;
    grants: boolean;
    notes: boolean;
  }>,
  partial?: string[],
) {
  render(
    <LicenseMatrixDiscardDialog
      count={count}
      drafts={drafts}
      onCancel={() => undefined}
      onConfirm={() => undefined}
      open
      partial={partial}
    />,
  );
  return screen.getByRole('alertdialog');
}

describe('LicenseMatrixDiscardDialog', () => {
  it('says nothing was sent when only edits are pending', () => {
    const dialog = renderDialog(2, []);

    expect(dialog).toHaveTextContent(`${KEY}.title {"count":2}`);
    expect(dialog).toHaveTextContent(`${KEY}.description`);
  });

  it('says which draft a save already wrote part of the changes on, not that nothing was sent', () => {
    const dialog = renderDialog(1, [], ['Pro v3']);

    expect(dialog).toHaveTextContent(`${KEY}.title {"count":1}`);
    expect(dialog).not.toHaveTextContent(`${KEY}.description`);
    expect(dialog).toHaveTextContent(
      `${KEY}.edits ${KEY}.partial {"count":1,"drafts":"Pro v3"}`,
    );
  });

  it('names the unfinished draft and what it lacks, with the prices billing copies and no rules while AI is off', () => {
    const dialog = renderDialog(1, [
      { base: 'Pro v1', draft: 'Pro v2', grants: true, notes: true },
    ]);

    expect(dialog).toHaveTextContent(`${KEY}.title {"count":2}`);
    expect(dialog).not.toHaveTextContent(`${KEY}.description`);
    expect(dialog).toHaveTextContent(`${KEY}.edits ${KEY}.unfinished`);
    expect(dialog).toHaveTextContent('"drafts":"Pro v2"');
    expect(dialog).toHaveTextContent(
      `"lacks":"${KEY}.Lacks.grants, ${KEY}.Lacks.notes, and ${KEY}.Lacks.prices"`,
    );
  });
});
