import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import {
  archivedWithGrantedInstances,
  stageWarnings,
} from '../../../../../e2e/app/_support/model/feature-catalog-rules';
import {
  GA_WITHOUT_CARRIER,
  renderStageDialog,
  saveButton,
  serveStageApi,
  stageChoice,
} from './feature-stage-test-support';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

async function archive() {
  const user = userEvent.setup();
  await user.click(stageChoice('Archived'));
  await user.click(saveButton());
}

const warningTexts = async () =>
  within(await screen.findByRole('region', { name: 'Warnings' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

describe('the dialog that changes a stage, when the Feature is archived while Instances are granted what it is linked to', () => {
  it('tells the number of Instances in the console’s words, not the API’s', async () => {
    serveStageApi({ warnings: [archivedWithGrantedInstances(3)] });
    renderStageDialog();

    await archive();

    expect(await warningTexts()).toEqual([
      '3 instances are still granted an entitlement this feature is linked to.',
    ]);
    expect(screen.queryByText(/Feature is linked to/)).toBeNull();
  });

  it('says one Instance in the singular', async () => {
    serveStageApi({ warnings: [archivedWithGrantedInstances(1)] });
    renderStageDialog();

    await archive();

    expect(await warningTexts()).toEqual([
      '1 instance is still granted an entitlement this feature is linked to.',
    ]);
  });

  it('says it without a number when the warning comes with none', async () => {
    serveStageApi({
      warnings: [
        {
          code: 'ARCHIVED_WITH_GRANTED_INSTANCES',
          message: 'The API’s own sentence.',
        },
      ],
    });
    renderStageDialog();

    await archive();

    expect(await warningTexts()).toEqual([
      'Instances are still granted an entitlement this feature is linked to.',
    ]);
  });

  it('says it without a number when the number is not one that counts', async () => {
    serveStageApi({
      warnings: [
        {
          code: 'ARCHIVED_WITH_GRANTED_INSTANCES',
          instanceCount: 0,
          message: 'The API’s own sentence.',
        },
      ],
    });
    renderStageDialog();

    await archive();

    expect(await warningTexts()).toEqual([
      'Instances are still granted an entitlement this feature is linked to.',
    ]);
  });

  it('gives the fact and no advice, and keeps the change: the dialog says the Feature is archived', async () => {
    serveStageApi({ warnings: [archivedWithGrantedInstances(3)] });
    const { onOpenChange } = renderStageDialog();

    await archive();

    expect(
      await screen.findByRole('heading', { name: 'Stage changed to Archived' }),
    ).toBeVisible();
    expect(await warningTexts()).toHaveLength(1);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('lists it beside a warning of another code, each in its own words', async () => {
    serveStageApi({
      warnings: [
        GA_WITHOUT_CARRIER,
        archivedWithGrantedInstances(2),
        { code: 'FUTURE_CODE', message: 'The API noticed something else.' },
      ],
    });
    renderStageDialog();

    await archive();

    expect(await warningTexts()).toEqual([
      'Nothing records where this feature is carried: no release is linked to it, and no change of its stage names the release it came with.',
      '2 instances are still granted an entitlement this feature is linked to.',
      'The API noticed something else.',
    ]);
  });

  it('shows none on a move to another stage, though Instances are granted what the Feature is linked to', async () => {
    const user = userEvent.setup();
    serveStageApi({ warnings: stageWarnings('DEPRECATED', false, false, 3) });
    const { onOpenChange } = renderStageDialog();

    await user.click(stageChoice('Deprecated'));
    await user.click(saveButton());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(screen.queryByRole('region', { name: 'Warnings' })).toBeNull();
    expect(screen.queryByText(/still granted/)).toBeNull();
    expect(toast.success).toHaveBeenCalledWith('Stage changed to Deprecated');
  });

  it('is told in French, with the plural forms of that language', async () => {
    await testI18n.changeLanguage('fr');
    try {
      const user = userEvent.setup();
      serveStageApi({ warnings: [archivedWithGrantedInstances(1)] });
      renderStageDialog();

      await user.click(stageChoice('Archivée'));
      await user.click(screen.getByRole('button', { name: 'Changer d’étape' }));

      const warnings = await screen.findByRole('region', {
        name: 'Avertissements',
      });
      expect(within(warnings).getByRole('listitem')).toHaveTextContent(
        'Un droit auquel cette fonctionnalité est liée est encore accordé à 1 instance.',
      );
    } finally {
      await testI18n.changeLanguage('en');
    }
  });
});
