import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw/http';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { configureApiClient } from '@/lib/api/configure-api-client';
import en from '@/lib/i18n/locales/en';
import type { ApiWebhook } from '../../../types';
import { WEBHOOK_EVENTS } from '../../../utils/webhook-event-catalogue';
import { WebhookFormPage } from '../webhook-form-page';

const { navigateMock, toastErrorMock, toastSuccessMock } = vi.hoisted(() => ({
  navigateMock: vi.fn(),
  toastErrorMock: vi.fn(),
  toastSuccessMock: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
}));

vi.mock('sonner', () => ({
  toast: { error: toastErrorMock, success: toastSuccessMock },
}));

const CUSTOMER_CREATED = WEBHOOK_EVENTS.CUSTOMER_CREATED.type;
const CUSTOMER_UPDATED = WEBHOOK_EVENTS.CUSTOMER_UPDATED.type;
const MODEL_CREATED = WEBHOOK_EVENTS.MODEL_CREATED.type;
const FEATURE_FLAG_EVALUATED = WEBHOOK_EVENTS.FEATURE_FLAG_EVALUATED.type;
const UNKNOWN = 'com.kaiten.future.v1.created';

// Every change of the form draws the picker again: a test that fills and sends
// the form can take several seconds on a loaded runner.
const FORM_TEST_TIMEOUT_MS = 30_000;

const stored: ApiWebhook = {
  id: 'ep_customers',
  url: 'https://api.example.com/hooks/customers',
  eventTypes: [CUSTOMER_UPDATED, CUSTOMER_CREATED],
  signingSecret: 'whsec_test',
};

type Recorded = { method: string; body?: unknown };

/** Serves the webhooks API and records each write, in order. */
function serveWebhooks({
  webhook = stored,
  refuseCreate = false,
}: { webhook?: ApiWebhook; refuseCreate?: boolean } = {}) {
  const writes: Recorded[] = [];

  server.use(
    http.post('*/webhooks', async ({ request }) => {
      const body = (await request.json()) as ApiWebhook;
      writes.push({ method: 'POST', body });
      return refuseCreate
        ? HttpResponse.json(
            {
              status: 422,
              title: 'Unprocessable Entity',
              code: 'Svix.ValidationError',
              detail: 'The URL cannot receive events.',
            },
            { status: 422 },
          )
        : HttpResponse.json({ ...body, id: 'ep_new' }, { status: 201 });
    }),
    http.get('*/webhooks/:webhookId', () => HttpResponse.json(webhook)),
    http.put('*/webhooks/:webhookId', async ({ params, request }) => {
      const body = (await request.json()) as ApiWebhook;
      writes.push({ method: 'PUT', body });
      return HttpResponse.json({ ...body, id: params.webhookId });
    }),
  );

  return writes;
}

beforeAll(() => {
  configureApiClient();
  i18n.addResourceBundle('en', 'translation', en, true, true);
});

beforeEach(() => {
  navigateMock.mockReset();
  navigateMock.mockResolvedValue(undefined);
});

afterEach(() => {
  toastErrorMock.mockReset();
  toastSuccessMock.mockReset();
});

function renderPage(webhook?: ApiWebhook) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <WebhookFormPage webhook={webhook} />
    </QueryClientProvider>,
  );
}

const urlInput = () => screen.getByRole('textbox', { name: 'Webhook URL' });
// Pasted, not typed, where the test is about what the URL is and not about typing it: a URL typed
// key by key validates the whole form again for each key.
const pasteUrl = async (user: ReturnType<typeof userEvent.setup>, url: string) => {
  await user.click(urlInput());
  await user.paste(url);
};
const createButton = () => screen.getByRole('button', { name: 'Create Webhook' });
const saveButton = () => screen.getByRole('button', { name: 'Save' });

async function tickCustomerCreated(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /^Customers\b/ }));
  await user.click(screen.getByRole('checkbox', { name: 'Customer created' }));
}

describe('WebhookFormPage, create', () => {
  it(
    'sends the URL trimmed and the events in catalogue order, then goes back to the list',
    async () => {
      const user = userEvent.setup();
      const writes = serveWebhooks();
      renderPage();

      expect(screen.getByRole('heading', { name: 'New Webhook' })).toBeVisible();
      expect(createButton()).toBeDisabled();

      await pasteUrl(user, '  https://hooks.example.com/kaiten  ');
      expect(createButton()).toBeDisabled();
      await user.click(screen.getByRole('button', { name: /^Models\b/ }));
      await user.click(screen.getByRole('checkbox', { name: 'Model created' }));
      await tickCustomerCreated(user);
      await user.click(createButton());

      await waitFor(() => {
        expect(navigateMock).toHaveBeenCalledWith({ to: '/integrations/webhooks' });
      });
      expect(writes).toEqual([
        {
          method: 'POST',
          body: {
            eventTypes: [MODEL_CREATED, CUSTOMER_CREATED],
            url: 'https://hooks.example.com/kaiten',
          },
        },
      ]);
      expect(toastSuccessMock).toHaveBeenCalledWith('Webhook created');
    },
    FORM_TEST_TIMEOUT_MS,
  );

  it('keeps the browser from sending the form itself', () => {
    serveWebhooks();
    const { container } = renderPage();
    const form = container.querySelector('form')!;
    const submit = createEvent.submit(form);

    fireEvent(form, submit);

    expect(submit.defaultPrevented).toBe(true);
  });

  it(
    "keeps what was typed when the API refuses, and shows the API's words",
    async () => {
      const user = userEvent.setup();
      serveWebhooks({ refuseCreate: true });
      renderPage();

      await pasteUrl(user, 'https://hooks.example.com/kaiten');
      await tickCustomerCreated(user);
      await user.click(createButton());

      await waitFor(() => {
        expect(toastErrorMock).toHaveBeenCalledWith(
          expect.stringContaining('The URL cannot receive events.'),
        );
      });
      expect(navigateMock).not.toHaveBeenCalled();
      expect(toastSuccessMock).not.toHaveBeenCalled();
      expect(urlInput()).toHaveValue('https://hooks.example.com/kaiten');
      expect(screen.getByText('1 event selected')).toBeVisible();
    },
    FORM_TEST_TIMEOUT_MS,
  );

  it('refuses a URL that is not http or https', async () => {
    const user = userEvent.setup();
    serveWebhooks();
    renderPage();

    await pasteUrl(user, 'ftp://files.example.com');
    await user.tab();

    expect(await screen.findByText('Enter a valid http or https URL.')).toBeVisible();
  });

  it.each([
    ['https://hooks.slack.com/services/T000/B000/XXXX', 'Slack'],
    ['https://chat.googleapis.com/v1/spaces/AAAA/messages?key=k', 'Google Chat'],
  ])('says that %s receives chat messages', async (url, service) => {
    const user = userEvent.setup();
    serveWebhooks();
    renderPage();

    await pasteUrl(user, url);

    expect(await screen.findByText('Sent as chat messages')).toBeVisible();
    expect(
      screen.getByText(new RegExp(`This is a ${service} incoming webhook`)),
    ).toBeVisible();

    await user.clear(urlInput());
    await waitFor(() => {
      expect(screen.queryByText('Sent as chat messages')).toBeNull();
    });
  });

  it('says nothing for a Slack workflow URL', async () => {
    const user = userEvent.setup();
    serveWebhooks();
    renderPage();

    await pasteUrl(user, 'https://hooks.slack.com/workflows/T000/A000/1/XXXX');

    expect(screen.queryByText('Sent as chat messages')).toBeNull();
  });
});

describe('WebhookFormPage, edit', () => {
  it(
    'opens with the webhook, keeps Save off until something really changed, and saves on a fresh read',
    async () => {
      const user = userEvent.setup();
      const writes = serveWebhooks({
        webhook: { ...stored, url: 'https://api.example.com/hooks/moved' },
      });
      renderPage(stored);

      expect(screen.getByRole('heading', { name: 'Edit Webhook' })).toBeVisible();
      expect(urlInput()).toHaveValue(stored.url);
      expect(screen.getByText('2 events selected')).toBeVisible();
      expect(saveButton()).toBeDisabled();

      // Unticked then ticked again: the stock dirty flag would stay on.
      await tickCustomerCreated(user);
      expect(saveButton()).toBeEnabled();
      await user.click(screen.getByRole('checkbox', { name: 'Customer created' }));
      expect(saveButton()).toBeDisabled();

      await user.click(screen.getByRole('button', { name: /^Models\b/ }));
      await user.click(screen.getByRole('checkbox', { name: 'Model created' }));
      await user.click(saveButton());

      await waitFor(() => {
        expect(navigateMock).toHaveBeenCalledWith({ to: '/integrations/webhooks' });
      });
      // The URL moved elsewhere meanwhile: the save keeps it, and adds the event.
      expect(writes).toEqual([
        {
          method: 'PUT',
          body: {
            eventTypes: [MODEL_CREATED, CUSTOMER_CREATED, CUSTOMER_UPDATED],
            url: 'https://api.example.com/hooks/moved',
          },
        },
      ]);
      expect(toastSuccessMock).toHaveBeenCalledWith('Webhook updated');
    },
    FORM_TEST_TIMEOUT_MS,
  );

  it(
    'keeps the events this console does not offer',
    async () => {
      const user = userEvent.setup();
      const webhook = {
        ...stored,
        eventTypes: [UNKNOWN, CUSTOMER_CREATED, FEATURE_FLAG_EVALUATED],
      };
      const writes = serveWebhooks({ webhook });
      renderPage(webhook);

      expect(screen.getByRole('button', { name: /^Other events\b/ })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      await user.clear(urlInput());
      await pasteUrl(user, 'https://api.example.com/hooks/new');
      await user.click(saveButton());

      await waitFor(() => {
        expect(writes).toHaveLength(1);
      });
      expect(writes[0]?.body).toEqual({
        eventTypes: [CUSTOMER_CREATED, FEATURE_FLAG_EVALUATED, UNKNOWN],
        url: 'https://api.example.com/hooks/new',
      });
    },
    FORM_TEST_TIMEOUT_MS,
  );
});

describe('WebhookFormPage, edit of a webhook without an event filter', () => {
  const filterless: ApiWebhook = { ...stored, eventTypes: null };
  const keepEveryEvent = () =>
    screen.getByRole('checkbox', { name: 'Keep receiving every event' });
  const narrowingNotice =
    'Saving limits this webhook to the events you choose. The console cannot make it receive every event again.';

  it(
    'keeps every event by default, without the picker, and saves the URL alone',
    async () => {
      const user = userEvent.setup();
      const writes = serveWebhooks({ webhook: filterless });
      renderPage(filterless);

      expect(keepEveryEvent()).toBeChecked();
      expect(keepEveryEvent()).toHaveAccessibleDescription(
        'This webhook has no event filter: it receives every event, including the event types added later.',
      );
      expect(screen.queryByRole('group', { name: 'Events' })).toBeNull();
      expect(screen.queryByText(narrowingNotice)).toBeNull();
      expect(screen.getByText('Every event')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
      expect(saveButton()).toBeDisabled();

      await user.type(urlInput(), '/v2');
      expect(saveButton()).toBeEnabled();
      await user.click(saveButton());

      await waitFor(() => {
        expect(navigateMock).toHaveBeenCalledWith({ to: '/integrations/webhooks' });
      });
      // An empty eventTypes is how saas-api is asked to keep no filter.
      expect(writes).toEqual([
        {
          method: 'PUT',
          body: { eventTypes: [], url: `${stored.url}/v2` },
        },
      ]);
    },
    FORM_TEST_TIMEOUT_MS,
  );

  it(
    'unticked, shows the picker, warns that the change is for good and needs an event',
    async () => {
      const user = userEvent.setup();
      const writes = serveWebhooks({ webhook: filterless });
      renderPage(filterless);
      // Mounted, empty, before the box is unticked: a live region mounted
      // with its text would not be announced.
      const card = keepEveryEvent().closest<HTMLElement>('[data-slot="card"]');
      const warning = within(card ?? document.body).getByRole('status');
      expect(warning).toBeEmptyDOMElement();

      await user.click(keepEveryEvent());

      expect(keepEveryEvent()).not.toBeChecked();
      expect(screen.getByRole('group', { name: 'Events' })).toBeVisible();
      expect(warning).toHaveTextContent(narrowingNotice);
      expect(screen.getByText(narrowingNotice)).toBeVisible();
      expect(screen.getByText('0 events selected')).toBeVisible();
      expect(saveButton()).toBeDisabled();

      await tickCustomerCreated(user);
      expect(saveButton()).toBeEnabled();
      await user.click(saveButton());

      await waitFor(() => {
        expect(writes).toHaveLength(1);
      });
      expect(writes[0]?.body).toEqual({
        eventTypes: [CUSTOMER_CREATED],
        url: stored.url,
      });
    },
    FORM_TEST_TIMEOUT_MS,
  );

  it(
    'has nothing to save once the box is ticked again, whatever was chosen meanwhile',
    async () => {
      const user = userEvent.setup();
      serveWebhooks({ webhook: filterless });
      renderPage(filterless);

      await user.click(keepEveryEvent());
      await tickCustomerCreated(user);
      expect(saveButton()).toBeEnabled();

      await user.click(keepEveryEvent());

      expect(screen.queryByRole('group', { name: 'Events' })).toBeNull();
      expect(screen.getByText('Every event')).toBeVisible();
      expect(saveButton()).toBeDisabled();
    },
    FORM_TEST_TIMEOUT_MS,
  );

  it('is operable from the keyboard', async () => {
    const user = userEvent.setup();
    serveWebhooks({ webhook: filterless });
    renderPage(filterless);

    keepEveryEvent().focus();
    await user.keyboard(' ');

    expect(keepEveryEvent()).not.toBeChecked();
    expect(screen.getByRole('group', { name: 'Events' })).toBeVisible();
  });
});
