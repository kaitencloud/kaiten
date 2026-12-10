import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { LicenseMatrixAddonNotice } from '../matrix/license-matrix-addon-notice';

vi.mock('react-i18next', () => ({
  // Keys come back verbatim, followed by the values they are given.
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));

describe('LicenseMatrixAddonNotice', () => {
  it('draws nothing while every add-on read answered', () => {
    const { container } = render(
      <LicenseMatrixAddonNotice families={[]} onRetry={() => undefined} />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('names the families whose add-on read failed, and reads them again', async () => {
    const onRetry = vi.fn();
    render(
      <LicenseMatrixAddonNotice
        families={['Pro', 'Starter']}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Pages.Licenses.Matrix.Addons.readFailed {"families":"Pro and Starter"}',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Pages.Licenses.Matrix.Addons.retry' }),
    );
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
