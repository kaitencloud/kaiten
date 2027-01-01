import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import { getFeatureQueryKey } from '@/api-client/@tanstack/react-query.gen';
import { handleChangeFeatureStage } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import {
  DARK_MODE,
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

const overlay = () =>
  document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');

// Serves a change that waits to be answered, and answers it with `warnings` when told to.
function serveSlowChange(warnings: (typeof GA_WITHOUT_CARRIER)[] = []) {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  serveStageApi();
  server.use(
    handleChangeFeatureStage(async () => {
      await answered;

      return HttpResponse.json({
        feature: { ...DARK_MODE, deletable: false, stage: 'GA' },
        warnings,
      });
    }),
  );

  return answer;
}

async function sendChange(user: ReturnType<typeof userEvent.setup>) {
  await user.click(stageChoice('Generally available'));
  await user.click(saveButton());
}

describe('the dialog of a change of stage while the request is out', () => {
  it('cannot be cancelled, and the Escape key, a click outside and its cross do not close it', async () => {
    const user = userEvent.setup();
    const answer = serveSlowChange();
    const { onOpenChange } = renderStageDialog();

    await sendChange(user);
    await waitFor(() => expect(saveButton()).toBeDisabled());

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await user.keyboard('{Escape}');
    await user.click(overlay() as HTMLElement);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Change stage' })).toBeVisible();

    await act(async () => answer());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('keeps the warning the answer brings, though the person tried to close it meanwhile', async () => {
    const user = userEvent.setup();
    const answer = serveSlowChange([GA_WITHOUT_CARRIER]);
    const { onOpenChange } = renderStageDialog();

    await sendChange(user);
    await waitFor(() => expect(saveButton()).toBeDisabled());
    await user.keyboard('{Escape}');
    await act(async () => answer());

    expect(
      await screen.findByRole('region', { name: 'Warnings' }),
    ).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('can be cancelled again once a refusal has come back', async () => {
    const user = userEvent.setup();
    serveStageApi();
    server.use(
      handleChangeFeatureStage(() =>
        refusal(422, {
          code: 'ChangeFeatureStage.InvalidNote',
          detail: 'a note is 1 to 500 characters, and not blank',
        }),
      ),
    );
    const { onOpenChange } = renderStageDialog();

    await sendChange(user);
    await screen.findByText('a note is 1 to 500 characters, and not blank');

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('the result of a change of stage that raised a warning', () => {
  async function showResult(user: ReturnType<typeof userEvent.setup>) {
    serveStageApi({ warnings: [GA_WITHOUT_CARRIER] });
    const view = renderStageDialog();
    await sendChange(user);
    await screen.findByRole('region', { name: 'Warnings' });

    return view;
  }

  it('is not closed by the Escape key or by a click outside, which would lose the warning', async () => {
    const user = userEvent.setup();
    const { onOpenChange } = await showResult(user);

    await user.keyboard('{Escape}');
    await user.click(overlay() as HTMLElement);

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('region', { name: 'Warnings' })).toBeVisible();
  });

  it('is closed by its button and by its cross', async () => {
    const user = userEvent.setup();
    const { onOpenChange } = await showResult(user);

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });
});

describe('the dialog of a change of stage, when a refusal has no field to be shown on', () => {
  it('shows the refusal of the stage under the choices, names the group by it and keeps the form', async () => {
    const user = userEvent.setup();
    serveStageApi();
    server.use(
      handleChangeFeatureStage(() =>
        refusal(422, {
          code: 'ChangeFeatureStage.InvalidStage',
          detail: 'validation failed',
          errors: [
            {
              location: 'body.stage',
              message: 'expected one of "PLANNED"',
              value: 'GA',
            },
          ],
        }),
      ),
    );
    const { onOpenChange } = renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(saveButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('expected one of "PLANNED"');
    expect(
      screen.getByRole('group', { name: 'New stage' }),
    ).toHaveAccessibleDescription('expected one of "PLANNED"');
    expect(toast.error).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    // Choosing another stage takes the refusal back.
    await user.click(stageChoice('Alpha'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(saveButton()).toBeEnabled();
  });
});

describe('the dialog of a change of stage, when the Feature is gone', () => {
  it('says it in a toast, reads what shows the Feature again and closes', async () => {
    const user = userEvent.setup();
    serveStageApi();
    server.use(
      handleChangeFeatureStage(() =>
        refusal(404, {
          code: 'ChangeFeatureStage.NotFound',
          detail: 'Feature "dark-mode" not found',
        }),
      ),
    );
    const { client, onOpenChange } = renderStageDialog();
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    await sendChange(user);

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(toast.error).toHaveBeenCalledWith('Feature "dark-mode" not found');
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: getFeatureQueryKey({ path: { featureSlug: 'dark-mode' } }),
    });
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('the toast of a Feature someone else moved, in French', () => {
  it('names the stage in the console’s words, not the API’s', async () => {
    await testI18n.changeLanguage('fr');
    try {
      const user = userEvent.setup();
      serveStageApi();
      server.use(
        handleChangeFeatureStage(() =>
          refusal(409, {
            code: 'ChangeFeatureStage.AlreadyInStage',
            detail: 'Feature "dark-mode" is already GA',
          }),
        ),
      );
      const { onOpenChange } = renderStageDialog();

      await user.click(screen.getByRole('button', { name: 'Disponible' }));
      await user.click(screen.getByRole('button', { name: 'Changer d’étape' }));

      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(toast.error).toHaveBeenCalledWith(
        'Cette fonctionnalité est déjà à l’étape Disponible.',
      );
    } finally {
      await testI18n.changeLanguage('en');
    }
  });
});
