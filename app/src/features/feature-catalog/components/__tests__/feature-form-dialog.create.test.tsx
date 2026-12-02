import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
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
import { handleCreateFeature } from '@/api-client/msw.gen';
import {
  refusal,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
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

const create = () => sendButton('Create Feature');

describe('the dialog that creates a Feature', () => {
  it('opens empty, at Planned, with no target, and cannot be sent before a name is typed', () => {
    serveApi();
    renderDialog();

    expect(
      screen.getByRole('dialog', { name: 'New Feature' }),
    ).toBeInTheDocument();
    expect(nameField()).toHaveValue('');
    expect(slugField()).toHaveValue('');
    expect(descriptionField()).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Stage' })).toHaveTextContent(
      'Planned',
    );
    expect(chips()).toEqual([]);
    expect(
      screen.getByRole('combobox', { name: 'Target stage' }),
    ).toHaveTextContent('No target');
    expect(screen.queryByLabelText('Year')).toBeNull();
    expect(create()).toBeDisabled();
  });

  it('says what a Feature created at a stage other than Planned will never be', () => {
    serveApi();
    renderDialog();

    expect(
      screen.getByText(
        'A feature created at a stage other than Planned can never be deleted, only archived.',
      ),
    ).toBeVisible();
  });

  it('sends what was typed: the name, the slug that followed it, the description, the stage, the tags and the target', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    const onSuccess = vi.fn();
    const { onOpenChange } = renderDialog({ onSuccess });

    await user.type(nameField(), 'Dark mode');
    await user.type(descriptionField(), 'Dim the console.');
    await choose(user, 'Stage', 'Alpha');
    await user.type(tagsField(), 'UI{Enter}appearance,');
    await choose(user, 'Target stage', 'Generally available');
    await replace(user, yearField(), '2027');
    await choose(user, 'Quarter', 'Q2');
    await user.click(create());

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(served.created).toEqual([
      {
        description: 'Dim the console.',
        name: 'Dark mode',
        slug: 'dark-mode',
        stage: 'ALPHA',
        tags: ['appearance', 'ui'],
        target: { period: '2027-Q2', stage: 'GA' },
      },
    ]);
    // The Feature the API answered is what the route goes to; the dialog closes only if it is told to.
    expect(onSuccess.mock.calls[0]?.[0]).toMatchObject({ slug: 'dark-mode' });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Feature created successfully');
  });

  it('sends a Feature with nothing but a name: Planned, no tag, no target and no description', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    renderDialog();

    await user.type(nameField(), 'Scheduled reports');
    await user.click(create());

    await waitFor(() => expect(served.created).toHaveLength(1));
    expect(served.created[0]).toEqual({
      name: 'Scheduled reports',
      slug: 'scheduled-reports',
      stage: 'PLANNED',
      tags: [],
    });
    expect('target' in (served.created[0] as object)).toBe(false);
    expect('description' in (served.created[0] as object)).toBe(false);
  });

  it('closes when it is given no way to go on after the creation', async () => {
    const user = userEvent.setup();
    serveApi();
    const { onOpenChange } = renderDialog();

    await user.type(nameField(), 'Scheduled reports');
    await user.click(create());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('proposes the quarter of the year that holds today when a stage is aimed at, and sends it as it is', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await choose(user, 'Target stage', 'Beta');

    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveTextContent(
      'Quarter',
    );
    expect(yearField()).toHaveValue('2026');
    expect(screen.getByRole('combobox', { name: 'Quarter' })).toHaveTextContent(
      'Q3',
    );

    await user.click(create());

    await waitFor(() => expect(served.created).toHaveLength(1));
    expect(served.created[0]?.target).toEqual({ period: '2026-Q3', stage: 'BETA' });
  });

  it.each([
    ['Year', undefined, '2027', '2027'],
    ['Half-year', 'H2', '2028', '2028-H2'],
    ['Quarter', 'Q4', '2027', '2027-Q4'],
    ['Month', 'March', '2027', '2027-03'],
  ] as const)('sends the period of a target in a unit of %s', async (unit, index, year, period) => {
    const user = userEvent.setup();
    const served = serveApi();
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await choose(user, 'Target stage', 'Generally available');
    await choose(user, 'Unit', unit);
    await replace(user, yearField(), year);
    if (index) {
      await choose(user, unit, index);
    } else {
      // A year has nothing after it.
      expect(screen.queryByRole('combobox', { name: /^(Half-year|Quarter|Month)$/ })).toBeNull();
    }
    await user.click(create());

    await waitFor(() => expect(served.created).toHaveLength(1));
    expect(served.created[0]?.target).toEqual({ period, stage: 'GA' });
  });

  it('moves the second select to the period that holds today when the unit changes, so that it never holds a quarter of a half', async () => {
    const user = userEvent.setup();
    serveApi();
    renderDialog();

    await choose(user, 'Target stage', 'Beta');
    await choose(user, 'Quarter', 'Q1');
    await choose(user, 'Unit', 'Half-year');

    expect(screen.getByRole('combobox', { name: 'Half-year' })).toHaveTextContent('H2');

    await choose(user, 'Unit', 'Month');

    expect(screen.getByRole('combobox', { name: 'Month' })).toHaveTextContent('August');
  });

  it('sends no target after the person chose one and took it back', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await choose(user, 'Target stage', 'Beta');
    await choose(user, 'Target stage', 'No target');
    expect(screen.queryByLabelText('Year')).toBeNull();
    await user.click(create());

    await waitFor(() => expect(served.created).toHaveLength(1));
    expect('target' in (served.created[0] as object)).toBe(false);
  });

  it('refuses a year that is not four digits, on the year, and sends nothing', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await choose(user, 'Target stage', 'Beta');
    await replace(user, yearField(), '27');
    await user.tab();

    expect(
      await screen.findByText('Enter a year with four digits, such as 2027.'),
    ).toBeVisible();
    expect(create()).toBeDisabled();
    expect(served.created).toEqual([]);
  });

  it('offers the tags of the Features that exist, which a tag typed is not limited to', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await user.click(tagsField());
    await user.click(await screen.findByRole('option', { name: 'security' }));
    await user.type(tagsField(), 'brand-new{Enter}');
    await user.click(create());

    await waitFor(() => expect(served.created).toHaveLength(1));
    expect(served.created[0]?.tags).toEqual(['brand-new', 'security']);
  });

  it('does not lose a tag that was typed and not entered when it is sent', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await user.type(tagsField(), 'beta');
    await user.click(create());

    await waitFor(() => expect(served.created).toHaveLength(1));
    expect(served.created[0]?.tags).toEqual(['beta']);
  });
});

describe('a tag that was typed and refused', () => {
  it('holds the form back: it is not a tag of the Feature, and nothing is sent until it is mended', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await user.type(tagsField(), 'night,Not valid');
    await user.tab();

    expect(await screen.findByTestId('feature-tag-refusal')).toHaveTextContent(
      '“not valid” is not a valid tag.',
    );
    expect(chips()).toEqual(['night']);
    expect(create()).toBeDisabled();
    expect(screen.getByText('Complete or correct the fields')).toBeVisible();

    await user.click(create());
    expect(served.created).toEqual([]);

    // Taking the text out lets the form go: what was entered is sent, and the refused text is not.
    await replace(user, tagsField(), '');
    // The list of suggestions opens on the empty text; Escape puts it away.
    await user.keyboard('{Escape}');
    await waitFor(() => expect(create()).toBeEnabled());
    await user.click(create());

    await waitFor(() => expect(served.created).toHaveLength(1));
    expect(served.created[0]?.tags).toEqual(['night']);
  });

  it('holds a pasted run of tags back from the first one that is refused, and the ones after it with it', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await user.click(tagsField());
    await user.paste('beta,Bad Tag,security,');
    await user.tab();

    expect(chips()).toEqual(['beta']);
    expect(tagsField()).toHaveValue('Bad Tag,security');
    expect(create()).toBeDisabled();
    expect(served.created).toEqual([]);
  });
});

describe('the slug of a Feature that is created', () => {
  it('follows the name while the name is typed, in the alphabet of a slug', async () => {
    const user = userEvent.setup();
    serveApi();
    renderDialog();

    await user.type(nameField(), 'Single Sign-On (SSO) & more');

    expect(slugField()).toHaveValue('single-sign-on-sso-more');
  });

  it('stops following the name once it is typed in', async () => {
    const user = userEvent.setup();
    serveApi();
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await replace(user, slugField(), 'night');
    await user.type(nameField(), ' and more');

    expect(slugField()).toHaveValue('night');
  });

  it('follows the name again once it is emptied', async () => {
    const user = userEvent.setup();
    serveApi();
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await replace(user, slugField(), 'night');
    await user.clear(slugField());
    await user.type(nameField(), '!');

    expect(slugField()).toHaveValue('dark-mode');
  });

  it('is not marked as refused while the name is being typed, though it is too short at the first letter', async () => {
    const user = userEvent.setup();
    serveApi();
    renderDialog();

    await user.type(nameField(), 'D');

    expect(slugField()).toHaveValue('d');
    expect(screen.queryByText('A slug has 2 to 100 characters.')).toBeNull();
  });

  it('is refused when it is "new", which would hide the Feature behind the page that creates one', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    renderDialog();

    await user.type(nameField(), 'New');
    await user.tab();
    await user.tab();

    expect(slugField()).toHaveValue('new');
    expect(
      await screen.findByText(
        '“new” is reserved: it is the address of the page that creates a feature.',
      ),
    ).toBeVisible();
    expect(create()).toBeDisabled();
    // Nothing is empty: the sentence beside the button does not say it is.
    expect(screen.getByText('Complete or correct the fields')).toBeVisible();
    expect(screen.queryByText('Fill in the required fields')).toBeNull();
    expect(served.created).toEqual([]);
  });

  it('says what the contract refuses about it: its length and its alphabet', async () => {
    const user = userEvent.setup();
    serveApi();
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await replace(user, slugField(), 'Dark Mode');
    await user.tab();
    expect(
      await screen.findByText(
        'Use lowercase letters, digits and hyphens, starting and ending with a letter or a digit.',
      ),
    ).toBeVisible();

    await replace(user, slugField(), 'x');
    expect(await screen.findByText('A slug has 2 to 100 characters.')).toBeVisible();
  });
});

describe('what the API refuses a new Feature with', () => {
  async function fillAndSend(user: ReturnType<typeof userEvent.setup>) {
    await user.type(nameField(), 'Dark mode');
    await user.type(descriptionField(), 'Dim the console.');
    await user.type(tagsField(), 'ui{Enter}');
    await user.click(create());
  }

  /** Refuses the creation with a slug that is taken for as long as `taken.current` holds. */
  const takeTheSlug = (taken = { current: true }) => {
    server.use(
      handleCreateFeature(() =>
        taken.current
          ? refusal(409, {
              code: 'CreateFeature.SlugConflict',
              detail: 'a Feature with slug "dark-mode" already exists',
            })
          : undefined,
      ),
    );

    return taken;
  };

  it('shows a slug that is taken on the slug, in the console’s words, and keeps everything that was typed', async () => {
    const user = userEvent.setup();
    serveApi();
    takeTheSlug();
    const onSuccess = vi.fn();
    const { onOpenChange } = renderDialog({ onSuccess });

    await fillAndSend(user);

    const message = await screen.findByText(
      'Another feature already has this slug.',
    );
    // It is the message of the slug field and of no other.
    expect(slugField()).toHaveAttribute('aria-invalid', 'true');
    expect(slugField().getAttribute('aria-describedby')).toContain(message.id);
    expect(nameField()).not.toHaveAttribute('aria-invalid', 'true');
    // Nothing is lost, nothing is said in a toast, and the dialog stays.
    expect(nameField()).toHaveValue('Dark mode');
    expect(descriptionField()).toHaveValue('Dim the console.');
    expect(chips()).toEqual(['ui']);
    expect(toast.error).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('takes the refusal off the slug when the slug changes, and lets the form be sent again', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    const taken = takeTheSlug();
    renderDialog();

    await fillAndSend(user);
    await screen.findByText('Another feature already has this slug.');
    taken.current = false;

    await replace(user, slugField(), 'dark-mode-2');

    await waitFor(() =>
      expect(screen.queryByText('Another feature already has this slug.')).toBeNull(),
    );
    await user.click(create());

    await waitFor(() => expect(served.created).toHaveLength(1));
    expect(served.created[0]?.slug).toBe('dark-mode-2');
  });

  it('shows a 422 that locates its errors on the fields it names, and keeps the form as it was typed', async () => {
    const user = userEvent.setup();
    serveApi();
    server.use(
      handleCreateFeature(() =>
        refusal(422, {
          code: 'UNPROCESSABLE',
          detail: 'validation failed',
          errors: [
            { location: 'body.name', message: 'expected length <= 100', value: 'x' },
            { location: 'body.tags[0]', message: 'expected string to match pattern', value: 'UI' },
          ],
        }),
      ),
    );
    renderDialog();

    await fillAndSend(user);

    expect(await screen.findByText('expected length <= 100')).toBeVisible();
    expect(screen.getByText('expected string to match pattern')).toBeVisible();
    expect(nameField()).toHaveAttribute('aria-invalid', 'true');
    expect(nameField()).toHaveValue('Dark mode');
    expect(descriptionField()).toHaveValue('Dim the console.');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('shows the period of a target the API refused on the year', async () => {
    const user = userEvent.setup();
    serveApi();
    server.use(
      handleCreateFeature(() =>
        refusal(422, {
          code: 'UNPROCESSABLE',
          detail: 'validation failed',
          errors: [{ location: 'body.target.period', message: 'expected pattern', value: '2027' }],
        }),
      ),
    );
    renderDialog();

    await user.type(nameField(), 'Dark mode');
    await choose(user, 'Target stage', 'Beta');
    await user.click(create());

    expect(await screen.findByText('expected pattern')).toBeVisible();
    expect(yearField()).toHaveAttribute('aria-invalid', 'true');
  });

  it('says any other refusal in a toast, in the API’s words, and keeps the form', async () => {
    const user = userEvent.setup();
    serveApi();
    server.use(
      handleCreateFeature(() =>
        refusal(500, { code: 'Internal', detail: 'the database is unreachable' }),
      ),
    );
    const { onOpenChange } = renderDialog();

    await fillAndSend(user);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('the database is unreachable'),
    );
    expect(nameField()).toHaveValue('Dark mode');
    expect(screen.queryByTestId('feature-refusal')).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(create()).toBeEnabled();
  });

  it('says a refusal of the session in a toast too: the token lacked the scope', async () => {
    const user = userEvent.setup();
    serveApi();
    server.use(
      handleCreateFeature(() =>
        refusal(403, {
          code: 'Auth.MissingScope',
          detail: 'missing required scope: write:features',
        }),
      ),
    );
    renderDialog();

    await fillAndSend(user);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'missing required scope: write:features',
      ),
    );
  });
});

describe('sending the form of a new Feature', () => {
  it('sends once however many times it is submitted before the API has answered', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const requests: unknown[] = [];
    server.use(
      handleCreateFeature(async ({ request }) => {
        requests.push(await request.json());
        await answered;

        return HttpResponse.json(
          { id: 'feature-1', name: 'Dark mode', slug: 'dark-mode' } as Feature,
          { status: 201 },
        );
      }),
    );
    const onSuccess = vi.fn();
    renderDialog({ onSuccess });

    await user.type(nameField(), 'Dark mode');
    // The button is in the footer of the dialog, outside the form it names.
    const form = (create() as HTMLButtonElement).form as HTMLFormElement;
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    await waitFor(() => expect(requests).toHaveLength(1));
    // The button is inert while the request is out, and says it works.
    expect(create()).toBeDisabled();
    answer();
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(requests).toHaveLength(1);
    expect(served.created).toEqual([]);
  });

  it('can be sent again after a refusal', async () => {
    const user = userEvent.setup();
    serveApi();
    let attempts = 0;
    server.use(
      handleCreateFeature(async () => {
        attempts += 1;

        return attempts === 1
          ? refusal(503, { detail: 'try again' })
          : HttpResponse.json({ id: 'f', name: 'Dark mode', slug: 'dark-mode' } as Feature, {
              status: 201,
            });
      }),
    );
    const onSuccess = vi.fn();
    renderDialog({ onSuccess });

    await user.type(nameField(), 'Dark mode');
    await user.click(create());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('try again'));
    await user.click(create());

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(attempts).toBe(2);
  });

  it('refreshes the lists before it says it is done, so that the page it leads to is not drawn from what it replaced', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    const onSuccess = vi.fn(() => served.listReads.count);
    renderDialog({ onSuccess });
    await waitFor(() => expect(served.listReads.count).toBe(1));

    await user.type(nameField(), 'Dark mode');
    await user.click(create());

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    // The list the dialog reads for the tags it offers was read again by then.
    expect(onSuccess).toHaveReturnedWith(2);
  });
});

describe('a session that may not write a Feature', () => {
  it('is shown no dialog, is told so and leaves, when the address of the dialog is opened by hand', async () => {
    serveApi();
    const { onOpenChange } = renderDialog({ scopes: ['read:features'] });

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      "You don't have access to this action.",
      { id: 'restricted-action' },
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is shown the dialog when its scopes cover the write', async () => {
    serveApi();
    renderDialog({ scopes: ['read:features', 'write:features'] });

    expect(await screen.findByRole('dialog', { name: 'New Feature' })).toBeVisible();
  });
});

describe('leaving the dialog', () => {
  it('closes on Cancel, without sending anything', async () => {
    const user = userEvent.setup();
    const served = serveApi();
    const { onOpenChange } = renderDialog();

    await user.type(nameField(), 'Dark mode');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(served.created).toEqual([]);
  });

  it('closes on Escape from a field', async () => {
    const user = userEvent.setup();
    serveApi();
    const { onOpenChange } = renderDialog();

    await user.click(nameField());
    await user.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(within(document.body).queryAllByRole('alert')).toEqual([]);
  });

  it('closes the list of tags first on Escape, and the dialog on the next one, with what was typed kept', async () => {
    const user = userEvent.setup();
    serveApi();
    const { onOpenChange } = renderDialog();

    await user.click(tagsField());
    await user.keyboard('sec');
    expect(
      await screen.findByRole('option', { name: 'security' }),
    ).toBeVisible();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('option')).toBeNull());
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(tagsField()).toHaveValue('sec');

    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('closes on the first Escape when the list of tags is shut, and the tags are kept', async () => {
    const user = userEvent.setup();
    serveApi();
    const { onOpenChange } = renderDialog();

    await user.type(tagsField(), 'beta{Enter}security{Enter}');
    expect(screen.queryByRole('option')).toBeNull();
    await user.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(chips()).toEqual(['beta', 'security']);
  });
});
