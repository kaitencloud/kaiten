import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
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
  noteField,
  releaseField,
  renderStageDialog,
  saveButton,
  serveStageApi,
  stageChoice,
  stageNamed,
} from './feature-stage-test-support';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

const STAGES = [
  'Planned',
  'Alpha',
  'Beta',
  'Generally available',
  'Deprecated',
  'Archived',
];

describe('the dialog that changes the stage of a Feature, as it opens', () => {
  it('offers the six stages in the order of the lifecycle, in a group named for the choice', async () => {
    serveStageApi();
    renderStageDialog();

    const group = screen.getByRole('group', { name: 'New stage' });
    const choices = within(group).getAllByRole('button');

    expect(choices).toHaveLength(6);
    STAGES.forEach((name, index) => {
      expect(choices[index]).toHaveAccessibleName(stageNamed(name));
    });
    await releaseField();
  });

  it('has none of them chosen, and cannot be sent', async () => {
    serveStageApi();
    renderStageDialog();

    for (const choice of within(
      screen.getByRole('group', { name: 'New stage' }),
    ).getAllByRole('button')) {
      expect(choice).toHaveAttribute('aria-pressed', 'false');
    }
    expect(saveButton()).toBeDisabled();
    await releaseField();
  });

  it('says it moves this Feature, and that any stage can follow any other', async () => {
    serveStageApi();
    renderStageDialog();

    expect(
      screen.getByRole('dialog', { name: 'Change stage' }),
    ).toHaveAccessibleDescription(
      'Moves Dark mode to another stage. Any stage can follow any other.',
    );
    await releaseField();
  });

  it('marks the stage the Feature is at as the current one, and does not let it be chosen', async () => {
    const user = userEvent.setup();
    serveStageApi();
    renderStageDialog();

    expect(stageChoice('Beta')).toHaveAttribute('aria-disabled', 'true');
    expect(stageChoice('Beta')).toHaveAccessibleName(/^Beta\s*Current stage$/);
    expect(stageChoice('Alpha')).not.toHaveAttribute('aria-disabled');

    await user.click(stageChoice('Beta'));

    expect(stageChoice('Beta')).toHaveAttribute('aria-pressed', 'false');
    expect(saveButton()).toBeDisabled();
    await releaseField();
  });

  it('puts the focus on the first stage that can be chosen, not on the first field', async () => {
    serveStageApi();
    renderStageDialog();

    await waitFor(() => expect(stageChoice('Planned')).toHaveFocus());
  });

  it('skips the current stage for the focus when it is the first', async () => {
    serveStageApi();
    renderStageDialog({
      feature: { ...DARK_MODE, deletable: false, stage: 'PLANNED' },
    });

    await waitFor(() => expect(stageChoice('Alpha')).toHaveFocus());
  });

  it('has the Release at None and the note empty', async () => {
    serveStageApi();
    renderStageDialog();

    expect(await releaseField('None')).toBeVisible();
    expect(noteField()).toHaveValue('');
  });
});

describe('choosing the stage', () => {
  it('chooses the stage that is pressed, and lets the form be sent', async () => {
    const user = userEvent.setup();
    serveStageApi();
    renderStageDialog();

    await user.click(stageChoice('Generally available'));

    expect(stageChoice('Generally available')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(stageChoice('Alpha')).toHaveAttribute('aria-pressed', 'false');
    expect(saveButton()).toBeEnabled();
    await releaseField();
  });

  it('takes the choice back when another is made', async () => {
    const user = userEvent.setup();
    serveStageApi();
    renderStageDialog();

    await user.click(stageChoice('Alpha'));
    await user.click(stageChoice('Deprecated'));

    expect(stageChoice('Alpha')).toHaveAttribute('aria-pressed', 'false');
    expect(stageChoice('Deprecated')).toHaveAttribute('aria-pressed', 'true');
    await releaseField();
  });

  it('is chosen from the keyboard: Tab to a stage, Space to choose it', async () => {
    const user = userEvent.setup();
    serveStageApi();
    renderStageDialog();
    await waitFor(() => expect(stageChoice('Planned')).toHaveFocus());

    await user.tab();
    await user.keyboard(' ');

    expect(stageChoice('Alpha')).toHaveFocus();
    expect(stageChoice('Alpha')).toHaveAttribute('aria-pressed', 'true');
    expect(saveButton()).toBeEnabled();
    await releaseField();
  });

  it('opens with Archived chosen when it is opened to archive, and can be sent as it stands', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog({ initialStage: 'ARCHIVED' });

    expect(stageChoice('Archived')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(stageChoice('Archived')).toHaveFocus());
    expect(saveButton()).toBeEnabled();

    await user.click(saveButton());

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]).toEqual({
      body: { stage: 'ARCHIVED' },
      slug: 'dark-mode',
    });
  });

  it('can still choose another stage when it was opened to archive', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog({ initialStage: 'ARCHIVED' });

    await user.click(stageChoice('Deprecated'));
    await user.click(saveButton());

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]?.body).toEqual({ stage: 'DEPRECATED' });
  });
});

describe('what the dialog sends', () => {
  it('sends the stage and nothing else when nothing else was given', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog();

    await user.click(stageChoice('Alpha'));
    await user.click(saveButton());

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]).toEqual({
      body: { stage: 'ALPHA' },
      slug: 'dark-mode',
    });
    expect(Object.keys(served.changes[0]?.body ?? {})).toEqual(['stage']);
  });

  it('sends the slug of the Release and the note, as the API takes them', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(await releaseField());
    await user.click(await screen.findByRole('option', { name: 'v1.3.0' }));
    await user.type(noteField(), 'Shipped with 1.3.0.');
    await user.click(saveButton());

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]).toEqual({
      body: {
        note: 'Shipped with 1.3.0.',
        releaseSlug: 'release-1-3-0',
        stage: 'GA',
      },
      slug: 'dark-mode',
    });
  });

  it('sends a Release without a note, and a note without a Release', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(await releaseField());
    await user.click(await screen.findByRole('option', { name: 'v1.4.0' }));
    await user.click(saveButton());
    await waitFor(() => expect(served.changes).toHaveLength(1));

    expect(served.changes[0]?.body).toEqual({
      releaseSlug: 'release-1-4-0',
      stage: 'GA',
    });
  });

  it('sends the note trimmed', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog();

    await user.click(stageChoice('Alpha'));
    await user.type(noteField(), '  Opened to the design partners.  ');
    await user.click(saveButton());

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]?.body).toEqual({
      note: 'Opened to the design partners.',
      stage: 'ALPHA',
    });
  });

  it('does not send a note of spaces and line breaks', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog();

    await user.click(stageChoice('Alpha'));
    await user.type(noteField(), '   {Enter}  ');
    await user.click(saveButton());

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]?.body).toEqual({ stage: 'ALPHA' });
    expect('note' in (served.changes[0]?.body ?? {})).toBe(false);
  });

  it('sends the Release that was picked and taken back as none', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(await releaseField());
    await user.click(await screen.findByRole('option', { name: 'v1.3.0' }));
    await user.click(await releaseField('v1.3.0'));
    await user.click(await screen.findByRole('option', { name: 'None' }));

    expect(await releaseField('None')).toBeVisible();
    await user.click(saveButton());
    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]?.body).toEqual({ stage: 'GA' });
  });

  it('takes a note of exactly 500 characters, the contract’s limit, and sends it whole', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog();

    await user.click(stageChoice('Alpha'));
    fireEvent.change(noteField(), { target: { value: 'n'.repeat(500) } });
    await user.click(saveButton());

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]?.body.note).toHaveLength(500);
  });

  it('refuses a note of 501 characters on the note, keeps the form from being sent and says why', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog();

    await user.click(stageChoice('Alpha'));
    fireEvent.change(noteField(), { target: { value: 'n'.repeat(501) } });

    expect(
      await screen.findByText('A note has at most 500 characters.'),
    ).toBeVisible();
    expect(noteField()).toHaveAttribute('aria-invalid', 'true');
    expect(saveButton()).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Complete or correct the fields',
    );
    expect(served.changes).toEqual([]);
  });

  it('counts the note as it is sent: 500 characters and blanks around them are 500', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog();

    await user.click(stageChoice('Alpha'));
    fireEvent.change(noteField(), {
      target: { value: `  ${'n'.repeat(500)}  ` },
    });
    await user.click(saveButton());

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]?.body.note).toBe('n'.repeat(500));
  });

  it('sends once however many times it is submitted before the API has answered', async () => {
    const user = userEvent.setup();
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const requests: unknown[] = [];
    serveStageApi();
    server.use(
      handleChangeFeatureStage(async ({ request }) => {
        requests.push(await request.json());
        await answered;

        return HttpResponse.json({
          feature: { ...DARK_MODE, stage: 'ALPHA' },
          warnings: [],
        });
      }),
    );
    const { onOpenChange } = renderStageDialog();

    await user.click(stageChoice('Alpha'));
    // The button is in the footer of the dialog, outside the form it names.
    const form = (saveButton() as HTMLButtonElement).form as HTMLFormElement;
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    await waitFor(() => expect(requests).toHaveLength(1));
    // The button is inert while the request is out.
    expect(saveButton()).toBeDisabled();
    answer();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(requests).toHaveLength(1);
  });
});

describe('when the change was made', () => {
  it('closes and says so in a toast, with the name of the stage, when nothing was noticed', async () => {
    const user = userEvent.setup();
    serveStageApi();
    const { onOpenChange } = renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(saveButton());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(toast.success).toHaveBeenCalledWith(
      'Stage changed to Generally available',
    );
  });

  it('stays open with the result and the warning, in the console’s words, when something was noticed', async () => {
    const user = userEvent.setup();
    serveStageApi({ warnings: [GA_WITHOUT_CARRIER] });
    const { onOpenChange } = renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(saveButton());

    const heading = await screen.findByRole('heading', {
      name: 'Stage changed to Generally available',
    });
    const warnings = screen.getByRole('region', { name: 'Warnings' });
    expect(
      within(warnings).getByText(
        'Nothing records where this feature is carried: no change of its stage names the release it came with.',
      ),
    ).toBeVisible();
    // The console's sentence, not the API's.
    expect(screen.queryByText(GA_WITHOUT_CARRIER.message)).toBeNull();
    expect(heading).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows the form no more once it is done: only the result and a Done button', async () => {
    const user = userEvent.setup();
    serveStageApi({ warnings: [GA_WITHOUT_CARRIER] });
    renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(saveButton());
    await screen.findByRole('heading', {
      name: 'Stage changed to Generally available',
    });

    expect(screen.queryByRole('group', { name: 'New stage' })).toBeNull();
    expect(screen.queryByLabelText('Note')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change stage' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
  });

  it('takes the focus to the result, which the form that was sent took with it, and announces it', async () => {
    const user = userEvent.setup();
    serveStageApi({ warnings: [GA_WITHOUT_CARRIER] });
    renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(saveButton());

    const heading = await screen.findByRole('heading', {
      name: 'Stage changed to Generally available',
    });
    expect(heading).toHaveFocus();
    expect(screen.getByRole('status')).toContainElement(heading);
    expect(screen.getByRole('status')).toContainElement(
      screen.getByRole('region', { name: 'Warnings' }),
    );
  });

  it('closes on Done', async () => {
    const user = userEvent.setup();
    serveStageApi({ warnings: [GA_WITHOUT_CARRIER] });
    const { onOpenChange } = renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(saveButton());
    await user.click(await screen.findByRole('button', { name: 'Done' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('tells a warning the console has no text for in the sentence the API gave it', async () => {
    const user = userEvent.setup();
    serveStageApi({
      warnings: [
        {
          code: 'FUTURE_CODE',
          message:
            'Something the API noticed that the console has no text for.',
        },
      ],
    });
    renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(saveButton());

    expect(
      await screen.findByText(
        'Something the API noticed that the console has no text for.',
      ),
    ).toBeVisible();
    expect(screen.queryByText(/Nothing records where/)).toBeNull();
  });

  it('lists each warning, a known one and one it does not know', async () => {
    const user = userEvent.setup();
    serveStageApi({
      warnings: [
        GA_WITHOUT_CARRIER,
        { code: 'FUTURE_CODE', message: 'The API noticed something else.' },
      ],
    });
    renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(saveButton());

    const warnings = await screen.findByRole('region', { name: 'Warnings' });
    expect(
      within(warnings)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Nothing records where this feature is carried: no change of its stage names the release it came with.',
      'The API noticed something else.',
    ]);
  });

  it('tells the warning of an archived Feature by the sentence the API sent, with its count of Instances', async () => {
    const user = userEvent.setup();
    serveStageApi({
      warnings: [
        {
          code: 'ARCHIVED_WITH_GRANTED_INSTANCES',
          instanceCount: 3,
          message: '3 instances are still granted an entitlement this feature is linked to.',
        },
      ],
    });
    renderStageDialog();

    await user.click(stageChoice('Archived'));
    await user.click(saveButton());

    const warnings = await screen.findByRole('region', { name: 'Warnings' });
    expect(
      within(warnings)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['3 instances are still granted an entitlement this feature is linked to.']);
  });

  it('tells the stage that was moved to, whatever it is', async () => {
    const user = userEvent.setup();
    serveStageApi({ warnings: [GA_WITHOUT_CARRIER] });
    renderStageDialog({ feature: { ...DARK_MODE, deletable: false } });

    await user.click(stageChoice('Deprecated'));
    await user.click(saveButton());

    expect(
      await screen.findByRole('heading', {
        name: 'Stage changed to Deprecated',
      }),
    ).toBeVisible();
  });
});

describe('when the API refuses the change', () => {
  it('says in a toast, in the console’s words, that someone else moved the Feature, reads it again and closes', async () => {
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
    const { client, onOpenChange } = renderStageDialog();
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    await user.click(stageChoice('Generally available'));
    await user.click(saveButton());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(toast.error).toHaveBeenCalledWith(
      'This feature is already at the Generally available stage.',
    );
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: getFeatureQueryKey({ path: { featureSlug: 'dark-mode' } }),
    });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows a Release that is gone on the Release field, keeps what was typed and reads the Releases again', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    server.use(
      handleChangeFeatureStage(() =>
        refusal(404, {
          code: 'ChangeFeatureStage.ReleaseNotFound',
          detail: 'Release "release-1-3-0" not found',
        }),
      ),
    );
    const { onOpenChange } = renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(await releaseField());
    await user.click(await screen.findByRole('option', { name: 'v1.3.0' }));
    await user.type(noteField(), 'Shipped with 1.3.0.');
    await user.click(saveButton());

    expect(
      await screen.findByText(
        'This release no longer exists. Pick another one, or none.',
      ),
    ).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(noteField()).toHaveValue('Shipped with 1.3.0.');
    expect(stageChoice('Generally available')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await waitFor(() => expect(served.releaseReads.count).toBe(2));
  });

  it('puts the focus on the field a refusal is shown on, which scrolls it into view in a panel that scrolls', async () => {
    const user = userEvent.setup();
    serveStageApi();
    server.use(
      handleChangeFeatureStage(() =>
        refusal(404, {
          code: 'ChangeFeatureStage.ReleaseNotFound',
          detail: 'Release "release-1-3-0" not found',
        }),
      ),
    );
    renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(await releaseField());
    await user.click(await screen.findByRole('option', { name: 'v1.3.0' }));
    await user.click(saveButton());
    await screen.findByText(
      'This release no longer exists. Pick another one, or none.',
    );

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Release v1.3.0' }),
      ).toHaveFocus(),
    );
  });

  it('takes the refusal off the Release field once another Release is picked, and can be sent again', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    let attempts = 0;
    server.use(
      handleChangeFeatureStage(async ({ request }) => {
        attempts += 1;
        const body = await request.json();
        if (attempts === 1) {
          return refusal(404, {
            code: 'ChangeFeatureStage.ReleaseNotFound',
            detail: 'Release "release-1-3-0" not found',
          });
        }
        served.changes.push({ body: body as never, slug: 'dark-mode' });

        return HttpResponse.json({
          feature: { ...DARK_MODE, stage: 'GA' },
          warnings: [],
        });
      }),
    );
    const { onOpenChange } = renderStageDialog();

    await user.click(stageChoice('Generally available'));
    await user.click(await releaseField());
    await user.click(await screen.findByRole('option', { name: 'v1.3.0' }));
    await user.click(saveButton());
    await screen.findByText(
      'This release no longer exists. Pick another one, or none.',
    );

    await user.click(await releaseField('v1.3.0'));
    await user.click(await screen.findByRole('option', { name: 'v1.4.0' }));

    await waitFor(() =>
      expect(
        screen.queryByText(
          'This release no longer exists. Pick another one, or none.',
        ),
      ).toBeNull(),
    );
    await user.click(saveButton());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(served.changes[0]?.body).toEqual({
      releaseSlug: 'release-1-4-0',
      stage: 'GA',
    });
  });

  it('shows a note the API will not take on the note, in the API’s words, and keeps the form', async () => {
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

    await user.click(stageChoice('Alpha'));
    await user.type(noteField(), 'Why.');
    await user.click(saveButton());

    expect(
      await screen.findByText('a note is 1 to 500 characters, and not blank'),
    ).toBeVisible();
    expect(noteField()).toHaveAttribute('aria-invalid', 'true');
    expect(noteField()).toHaveValue('Why.');
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    // The focus goes to the note, which scrolls it into view in a panel that scrolls.
    await waitFor(() => expect(noteField()).toHaveFocus());
  });

  it('shows the error a 422 locates on the note on the note', async () => {
    const user = userEvent.setup();
    serveStageApi();
    server.use(
      handleChangeFeatureStage(() =>
        refusal(422, {
          code: 'ChangeFeatureStage.InvalidNote',
          detail: 'validation failed',
          errors: [
            {
              location: 'body.note',
              message: 'expected length <= 500',
              value: 'x',
            },
          ],
        }),
      ),
    );
    renderStageDialog();

    await user.click(stageChoice('Alpha'));
    await user.type(noteField(), 'x');
    await user.click(saveButton());

    expect(await screen.findByText('expected length <= 500')).toBeVisible();
    expect(noteField()).toHaveAttribute('aria-invalid', 'true');
  });

  it('takes the refusal of the note back when the note changes', async () => {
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
    renderStageDialog();

    await user.click(stageChoice('Alpha'));
    await user.type(noteField(), 'Why.');
    await user.click(saveButton());
    await screen.findByText('a note is 1 to 500 characters, and not blank');

    await user.type(noteField(), ' Because.');

    await waitFor(() =>
      expect(
        screen.queryByText('a note is 1 to 500 characters, and not blank'),
      ).toBeNull(),
    );
    expect(saveButton()).toBeEnabled();
  });

  it('says anything else in a toast, as the console’s forms do, keeps the form and can be sent again', async () => {
    const user = userEvent.setup();
    serveStageApi();
    let attempts = 0;
    server.use(
      handleChangeFeatureStage(() => {
        attempts += 1;

        return attempts === 1
          ? refusal(503, { detail: 'try again later' })
          : HttpResponse.json({
              feature: { ...DARK_MODE, stage: 'ALPHA' },
              warnings: [],
            });
      }),
    );
    const { onOpenChange } = renderStageDialog();

    await user.click(stageChoice('Alpha'));
    await user.click(saveButton());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('try again later'),
    );
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(stageChoice('Alpha')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(saveButton()).toBeEnabled());

    await user.click(saveButton());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(attempts).toBe(2);
  });

  it('says a refusal for a missing scope in a toast, in the API’s words', async () => {
    const user = userEvent.setup();
    serveStageApi();
    server.use(
      handleChangeFeatureStage(() =>
        refusal(403, {
          code: 'Auth.MissingScope',
          detail: 'missing required scope: write:features',
        }),
      ),
    );
    renderStageDialog();

    await user.click(stageChoice('Alpha'));
    await user.click(saveButton());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'missing required scope: write:features',
      ),
    );
  });
});

describe('in French', () => {
  it('words the dialog, the current stage, the toast and the result in the language of the console', async () => {
    await testI18n.changeLanguage('fr');
    try {
      const user = userEvent.setup();
      serveStageApi({ warnings: [GA_WITHOUT_CARRIER] });
      renderStageDialog();

      expect(
        screen.getByRole('dialog', { name: 'Changer d’étape' }),
      ).toBeVisible();
      const group = screen.getByRole('group', { name: 'Nouvelle étape' });
      expect(
        within(group).getByRole('button', { name: stageNamed('Bêta') }),
      ).toHaveAccessibleName(/^Bêta\s*Étape actuelle$/);

      expect(
        await screen.findByRole('button', { name: 'Release Aucune' }),
      ).toBeVisible();

      await user.click(
        within(group).getByRole('button', { name: 'Disponible' }),
      );
      await user.click(screen.getByRole('button', { name: 'Changer d’étape' }));

      expect(
        await screen.findByRole('heading', {
          name: 'Étape changée : Disponible',
        }),
      ).toBeVisible();
      expect(
        within(
          screen.getByRole('region', { name: 'Avertissements' }),
        ).getByText(/Rien n’indique où cette fonctionnalité est livrée/),
      ).toBeVisible();
      expect(screen.getByRole('button', { name: 'Terminé' })).toBeVisible();
    } finally {
      await testI18n.changeLanguage('en');
    }
  });
});
