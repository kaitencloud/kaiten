import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Feature } from '@/api-client';
import {
  getFeatureQueryKey,
  listFeatureHistoryInfiniteQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import {
  handleGetFeature,
  handleUpdateFeature,
} from '@/api-client/msw.gen';
import {
  refusal,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import {
  chips,
  choose,
  descriptionField,
  nameField,
  NOW,
  renderDialog,
  replace,
  sendButton,
  serveApi,
  slugField,
  STORED,
  tagsField,
  yearField,
} from './feature-form-test-support';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

// Only the date is the test's: the periods a target starts from follow it. It is set once for the
// file and kept to its end: the form library records the instant it last broadcast the state of a
// form, and a date put back between two tests makes it wait for the difference.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterAll(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

const update = () => sendButton('Update Feature');

/** The Feature the API holds, which a test replaces to play a change made in another tab. */
const holding = (feature: Feature = STORED) => {
  const stored = { current: feature };
  const served = serveApi({ stored });

  return { ...served, stored };
};

const asSent = (body: unknown) => JSON.parse(JSON.stringify(body));

describe('the dialog that changes a Feature', () => {
  it('opens on the Feature: its name, its slug locked, its description, its tags and its target', () => {
    holding();
    renderDialog({ feature: STORED });

    expect(
      screen.getByRole('dialog', { name: 'Edit Feature' }),
    ).toBeInTheDocument();
    expect(nameField()).toHaveValue('Dark mode');
    expect(slugField()).toHaveValue('dark-mode');
    expect(slugField()).toBeDisabled();
    expect(
      screen.getByText('The slug identifies the feature and cannot be changed.'),
    ).toBeVisible();
    expect(descriptionField()).toHaveValue('Dim the console.');
    expect(chips()).toEqual(['appearance', 'ui']);
    expect(
      screen.getByRole('combobox', { name: 'Target stage' }),
    ).toHaveTextContent('Generally available');
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveTextContent(
      'Quarter',
    );
    expect(yearField()).toHaveValue('2027');
    expect(screen.getByRole('combobox', { name: 'Quarter' })).toHaveTextContent(
      'Q1',
    );
  });

  it('does not ask for a stage: it changes by a change of stage', () => {
    holding();
    renderDialog({ feature: STORED });

    expect(screen.queryByRole('combobox', { name: 'Stage' })).toBeNull();
    expect(screen.queryByText(/can never be deleted, only archived/)).toBeNull();
  });

  it('opens on a Feature with nothing optional with no tag, no description and no target', () => {
    const bare = buildFeature({ name: 'Scheduled reports', slug: 'scheduled-reports' });
    holding(bare);
    renderDialog({ feature: bare });

    expect(descriptionField()).toHaveValue('');
    expect(chips()).toEqual([]);
    expect(
      screen.getByRole('combobox', { name: 'Target stage' }),
    ).toHaveTextContent('No target');
    expect(screen.queryByLabelText('Year')).toBeNull();
  });

  it('has nothing to send until something is changed', () => {
    holding();
    renderDialog({ feature: STORED });

    expect(update()).toBeDisabled();
  });

  it('does not let the slug follow the name', async () => {
    const user = userEvent.setup();
    holding();
    renderDialog({ feature: STORED });

    await user.type(nameField(), ' (night)');

    expect(slugField()).toHaveValue('dark-mode');
  });
});

describe('what an edit sends', () => {
  it('is the Feature as the API holds it with the name changed: the untouched target and tags are in the body, and there is no stage', async () => {
    const user = userEvent.setup();
    const { updated } = holding();
    const onSuccess = vi.fn();
    renderDialog({ feature: STORED, onSuccess });

    await replace(user, nameField(), 'Night mode');
    await user.click(update());

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(updated).toEqual([
      {
        description: 'Dim the console.',
        name: 'Night mode',
        slug: 'dark-mode',
        tags: ['appearance', 'ui'],
        target: { period: '2027-Q1', stage: 'GA' },
      },
    ]);
    expect('stage' in (updated[0] as object)).toBe(false);
    expect(toast.success).toHaveBeenCalledWith('Feature updated successfully');
  });

  it('is the answer the API gave, which the route goes on with', async () => {
    const user = userEvent.setup();
    holding();
    const onSuccess = vi.fn();
    renderDialog({ feature: STORED, onSuccess });

    await replace(user, nameField(), 'Night mode');
    await user.click(update());

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onSuccess.mock.calls[0]?.[0]).toMatchObject({
      name: 'Night mode',
      slug: 'dark-mode',
    });
  });

  it('is the Feature as it stands when what was changed was put back', async () => {
    const user = userEvent.setup();
    const { updated } = holding();
    renderDialog({ feature: STORED });

    await user.type(nameField(), 'x');
    await user.type(nameField(), '{Backspace}');
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    // Nothing differs from what is stored, so the API writes nothing and records nothing.
    expect(updated[0]).toEqual({
      description: 'Dim the console.',
      name: 'Dark mode',
      slug: 'dark-mode',
      tags: ['appearance', 'ui'],
      target: { period: '2027-Q1', stage: 'GA' },
    });
  });

  it('has no target once the person chose none', async () => {
    const user = userEvent.setup();
    const { updated } = holding();
    renderDialog({ feature: STORED });

    await choose(user, 'Target stage', 'No target');
    expect(screen.queryByLabelText('Year')).toBeNull();
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    expect(asSent(updated[0])).toEqual({
      description: 'Dim the console.',
      name: 'Dark mode',
      slug: 'dark-mode',
      tags: ['appearance', 'ui'],
    });
    expect('target' in (updated[0] as object)).toBe(false);
  });

  it('has the target that was moved: its stage and its period', async () => {
    const user = userEvent.setup();
    const { updated } = holding();
    renderDialog({ feature: STORED });

    await choose(user, 'Target stage', 'Beta');
    await choose(user, 'Unit', 'Month');
    await replace(user, yearField(), '2028');
    await choose(user, 'Month', 'June');
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]?.target).toEqual({ period: '2028-06', stage: 'BETA' });
    expect(updated[0]?.name).toBe('Dark mode');
  });

  it('has a target for a Feature that had none, in the quarter proposed', async () => {
    const user = userEvent.setup();
    const bare = buildFeature({ name: 'Scheduled reports', slug: 'scheduled-reports' });
    const { updated } = holding(bare);
    renderDialog({ feature: bare });

    await choose(user, 'Target stage', 'Alpha');
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]?.target).toEqual({ period: '2026-Q3', stage: 'ALPHA' });
  });

  it('has no description once it was emptied, and not an empty one', async () => {
    const user = userEvent.setup();
    const { updated } = holding();
    renderDialog({ feature: STORED });

    await user.clear(descriptionField());
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    expect('description' in asSent(updated[0])).toBe(false);
    expect(asSent(updated[0]).name).toBe('Dark mode');
  });

  it('has the tags that were added and the ones that were kept, in the order the server stores them', async () => {
    const user = userEvent.setup();
    const { updated } = holding();
    renderDialog({ feature: STORED });

    await user.click(screen.getByRole('button', { name: 'Remove appearance' }));
    await user.type(tagsField(), 'theme,');
    await user.type(tagsField(), 'brand{Enter}');
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]?.tags).toEqual(['brand', 'theme', 'ui']);
  });

  it('has no tag once they were all taken back, and an empty list is what says so', async () => {
    const user = userEvent.setup();
    const { updated } = holding();
    renderDialog({ feature: STORED });

    await user.click(screen.getByRole('button', { name: 'Remove appearance' }));
    await user.click(screen.getByRole('button', { name: 'Remove ui' }));
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]?.tags).toEqual([]);
  });

  it('keeps, in what the person did not touch, what another tab changed since the form opened', async () => {
    const user = userEvent.setup();
    const { stored, updated } = holding();
    renderDialog({ feature: STORED });

    // Another tab renames the Feature, adds a tag and moves its target.
    stored.current = {
      ...STORED,
      name: 'Dark mode (renamed)',
      tags: ['appearance', 'theme', 'ui'],
      target: { period: '2027-Q3', stage: 'GA' },
    };
    await replace(user, descriptionField(), 'Dim the whole console.');
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]).toEqual({
      description: 'Dim the whole console.',
      name: 'Dark mode (renamed)',
      slug: 'dark-mode',
      tags: ['appearance', 'theme', 'ui'],
      target: { period: '2027-Q3', stage: 'GA' },
    });
  });

  it('lets the form win on what both changed', async () => {
    const user = userEvent.setup();
    const { stored, updated } = holding();
    renderDialog({ feature: STORED });

    stored.current = { ...STORED, name: 'Dark mode (renamed elsewhere)' };
    await replace(user, nameField(), 'Night mode');
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]?.name).toBe('Night mode');
  });

  it('replaces the tags another tab changed when the form changed them too: a member changed on both sides is the form\'s', async () => {
    const user = userEvent.setup();
    const { stored, updated } = holding();
    renderDialog({ feature: STORED });

    stored.current = { ...STORED, tags: ['appearance', 'theme', 'ui'] };
    await user.type(tagsField(), 'mine{Enter}');
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]?.tags).toEqual(['appearance', 'mine', 'ui']);
  });

  it('leaves a target this console cannot read as it is, whatever else is changed', async () => {
    const user = userEvent.setup();
    // A period spelled as a later version of the contract might: the form shows no target.
    const unreadable: Feature = {
      ...STORED,
      target: { period: '2027-03-01', stage: 'GA' },
    };
    const { updated } = holding(unreadable);
    renderDialog({ feature: unreadable });

    expect(
      screen.getByRole('combobox', { name: 'Target stage' }),
    ).toHaveTextContent('No target');
    await replace(user, nameField(), 'Night mode');
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]?.target).toEqual({ period: '2027-03-01', stage: 'GA' });
  });

  it('trims the name and refuses a name of blanks', async () => {
    const user = userEvent.setup();
    const { updated } = holding();
    renderDialog({ feature: STORED });

    await replace(user, nameField(), '   ');
    await user.tab();
    expect(await screen.findByText('Enter a name.')).toBeVisible();
    expect(update()).toBeDisabled();

    await replace(user, nameField(), '  Night mode ');
    await user.click(update());

    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]?.name).toBe('Night mode');
  });
});

describe('what happens after an edit', () => {
  it('refreshes the page of the Feature, its history and the lists before it is done', async () => {
    const user = userEvent.setup();
    const served = holding();
    const onSuccess = vi.fn(() => served.listReads.count);
    const { client } = renderDialog({ feature: STORED, onSuccess });
    const page = getFeatureQueryKey({ path: { featureSlug: 'dark-mode' } });
    const history = listFeatureHistoryInfiniteQueryKey({
      path: { featureSlug: 'dark-mode' },
      query: { limit: 50 },
    });
    client.setQueryData(page, STORED);
    client.setQueryData(history, { pageParams: [undefined], pages: [] });
    await waitFor(() => expect(served.listReads.count).toBe(1));

    await replace(user, nameField(), 'Night mode');
    await user.click(update());

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    // The history may have a new entry (a change of target is one), and the page a new name.
    expect(client.getQueryState(history)?.isInvalidated).toBe(true);
    expect(client.getQueryState(page)?.isInvalidated).toBe(true);
    // The list the dialog reads for its tags was read again by the time it was told.
    expect(onSuccess).toHaveReturnedWith(2);
  });

  it('says it is done only once: one write, however many times the button is pressed', async () => {
    const user = userEvent.setup();
    const { updated } = holding();
    renderDialog({ feature: STORED });

    await replace(user, nameField(), 'Night mode');
    await user.dblClick(update());

    await waitFor(() => expect(updated.length).toBeGreaterThan(0));
    expect(updated).toHaveLength(1);
  });
});

describe('sending an edit once', () => {
  it('sends one write however many times the form is submitted before the API has answered', async () => {
    const user = userEvent.setup();
    holding();
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const requests: unknown[] = [];
    server.use(
      handleUpdateFeature(async ({ request }) => {
        requests.push(await request.json());
        await answered;

        return HttpResponse.json(STORED);
      }),
    );
    const onSuccess = vi.fn();
    renderDialog({ feature: STORED, onSuccess });

    await replace(user, nameField(), 'Night mode');
    // The button is in the footer of the dialog, outside the form it names.
    const form = (update() as HTMLButtonElement).form as HTMLFormElement;
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    await waitFor(() => expect(requests).toHaveLength(1));
    answer();
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(requests).toHaveLength(1);
  });
});

describe('what the API refuses an edit with', () => {
  it('says a slug that cannot be changed above the buttons, in the console’s words, and keeps the form', async () => {
    const user = userEvent.setup();
    holding();
    server.use(
      handleUpdateFeature(() =>
        refusal(422, {
          code: 'UpdateFeature.ImmutableSlug',
          detail: "a Feature's slug is immutable",
        }),
      ),
    );
    const onSuccess = vi.fn();
    renderDialog({ feature: STORED, onSuccess });

    await replace(user, nameField(), 'Night mode');
    await user.click(update());

    const alert = await screen.findByTestId('feature-refusal');
    expect(alert).toHaveTextContent('The feature was not saved');
    expect(alert).toHaveTextContent('The slug of a feature cannot be changed.');
    expect(toast.error).not.toHaveBeenCalled();
    expect(nameField()).toHaveValue('Night mode');
    expect(onSuccess).not.toHaveBeenCalled();
    // It does not block the form, which can be sent again.
    expect(update()).toBeEnabled();
  });

  it('says a stage that cannot be set above the buttons too', async () => {
    const user = userEvent.setup();
    holding();
    server.use(
      handleUpdateFeature(() =>
        refusal(422, {
          code: 'UpdateFeature.StageNotSettable',
          detail:
            'Feature "dark-mode" is BETA: its stage changes only through changeFeatureStage',
        }),
      ),
    );
    renderDialog({ feature: STORED });

    await replace(user, nameField(), 'Night mode');
    await user.click(update());

    expect(await screen.findByTestId('feature-refusal')).toHaveTextContent(
      'The stage of a feature changes only through a change of stage.',
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('takes the sentence away when the form is sent again', async () => {
    const user = userEvent.setup();
    holding();
    let refusing = true;
    server.use(
      handleUpdateFeature(() =>
        refusing
          ? refusal(422, {
              code: 'UpdateFeature.ImmutableSlug',
              detail: "a Feature's slug is immutable",
            })
          : undefined,
      ),
    );
    const onSuccess = vi.fn();
    renderDialog({ feature: STORED, onSuccess });

    await replace(user, nameField(), 'Night mode');
    await user.click(update());
    await screen.findByTestId('feature-refusal');
    refusing = false;
    await user.click(update());

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('feature-refusal')).toBeNull();
  });

  it('writes nothing for a Feature deleted while the form was open, and says so in a toast with the API’s words', async () => {
    const user = userEvent.setup();
    const { updated } = holding();
    server.use(
      handleGetFeature(() =>
        refusal(404, {
          code: 'GetFeature.NotFound',
          detail: 'Feature "dark-mode" not found',
        }),
      ),
    );
    const onSuccess = vi.fn();
    renderDialog({ feature: STORED, onSuccess });

    await replace(user, nameField(), 'Night mode');
    await user.click(update());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Feature "dark-mode" not found'),
    );
    expect(updated).toEqual([]);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(nameField()).toHaveValue('Night mode');
  });

  it('shows a 422 that locates its errors on the field it names', async () => {
    const user = userEvent.setup();
    holding();
    server.use(
      handleUpdateFeature(() =>
        refusal(422, {
          code: 'UNPROCESSABLE',
          detail: 'validation failed',
          errors: [
            { location: 'body.description', message: 'expected length <= 2000', value: 'x' },
          ],
        }),
      ),
    );
    renderDialog({ feature: STORED });

    await replace(user, descriptionField(), 'Dim the console, a little.');
    await user.click(update());

    expect(await screen.findByText('expected length <= 2000')).toBeVisible();
    expect(descriptionField()).toHaveAttribute('aria-invalid', 'true');
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('a session that may not write a Feature', () => {
  it('is shown no edit dialog, is told so, and leaves', async () => {
    holding();
    const { onOpenChange } = renderDialog({
      feature: STORED,
      scopes: ['read:features'],
    });

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toast.error).toHaveBeenCalledWith(
      "You don't have access to this action.",
      { id: 'restricted-action' },
    );
  });
});
