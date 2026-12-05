import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import { handleListReleases } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import {
  releaseField,
  renderStageDialog,
  saveButton,
  serveStageApi,
  stageChoice,
} from './feature-stage-test-support';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

useBillingTexts();

beforeEach(() => {
  vi.clearAllMocks();
});

const NEEDS_SCOPE =
  'Naming a release needs the read:releases scope, which your session does not hold.';

// Gives the Releases only once the test lets go of them.
function holdReleases() {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    handleListReleases(async () => {
      await held;

      return HttpResponse.json({
        hasMore: false,
        items: [{ id: 'r1', slug: 'release-1-4-0', version: 'v1.4.0' }],
      });
    }),
  );

  return release;
}

describe('the Release field, for a session that may not list Releases', () => {
  it('says in its place that naming a Release needs the scope, and offers none', async () => {
    serveStageApi();
    renderStageDialog({ scopes: ['read:features', 'write:features'] });

    expect(await screen.findByText(NEEDS_SCOPE)).toBeVisible();
    expect(screen.getByText('Release')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Release / })).toBeNull();
  });

  it('asks for no Release at all', async () => {
    const served = serveStageApi();
    renderStageDialog({ scopes: ['read:features', 'write:features'] });
    await screen.findByText(NEEDS_SCOPE);

    // Let any request a render has started reach the server before looking.
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(served.releaseReads.count).toBe(0);
  });

  it('can still change the stage, with no Release', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    renderStageDialog({ scopes: ['read:features', 'write:features'] });
    await screen.findByText(NEEDS_SCOPE);

    await user.click(stageChoice('Alpha'));
    await user.click(saveButton());

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]?.body).toEqual({ stage: 'ALPHA' });
  });

  it('says it in French, in the words of the console', async () => {
    await testI18n.changeLanguage('fr');
    try {
      serveStageApi();
      renderStageDialog({ scopes: ['read:features', 'write:features'] });

      expect(
        await screen.findByText(
          'Nommer une release demande le scope read:releases, que votre session n’a pas.',
        ),
      ).toBeVisible();
    } finally {
      await testI18n.changeLanguage('en');
    }
  });
});

describe('the Release field, for a session that may list them', () => {
  it.each([
    ['read:releases', ['write:features', 'read:releases']],
    ['read:*', ['write:features', 'read:*']],
    ['a token that says nothing of its scopes', undefined],
  ])(
    'reads the Releases once, for a session that holds %s',
    async (_name, scopes) => {
      const served = serveStageApi();
      renderStageDialog({ scopes });

      expect(await releaseField()).toBeVisible();
      expect(served.releaseReads.count).toBe(1);
      expect(screen.queryByText(NEEDS_SCOPE)).toBeNull();
    },
  );

  it('offers the Releases that have a slug, in the order the API lists them, and not one that has none', async () => {
    const user = userEvent.setup();
    serveStageApi();
    renderStageDialog();

    await user.click(await releaseField());

    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'v1.4.0',
      'v1.3.0',
    ]);
    expect(screen.queryByRole('option', { name: 'v2.0.0-draft' })).toBeNull();
  });

  it('searches the Releases by their version', async () => {
    const user = userEvent.setup();
    serveStageApi();
    renderStageDialog();

    await user.click(await releaseField());
    await user.type(
      await screen.findByPlaceholderText('Search a release'),
      '1.3',
    );

    await waitFor(() =>
      expect(
        screen.getAllByRole('option').map((option) => option.textContent),
      ).toEqual(['v1.3.0']),
    );
  });

  it('names the Release it holds, and offers to take it back to None only once one is picked', async () => {
    const user = userEvent.setup();
    serveStageApi();
    renderStageDialog();

    await user.click(await releaseField());
    const option = await screen.findByRole('option', { name: 'v1.4.0' });
    expect(screen.queryByRole('option', { name: 'None' })).toBeNull();
    await user.click(option);

    await user.click(await releaseField('v1.4.0'));

    expect(await screen.findByRole('option', { name: 'None' })).toBeVisible();
  });

  it('describes what a Release is for', async () => {
    serveStageApi();
    renderStageDialog();

    await releaseField();

    expect(
      screen.getByText('The release this change came with, if you know it.'),
    ).toBeVisible();
  });
});

describe('the Release field while the Releases are on their way', () => {
  it('says so in its place, and leaves the rest of the form to be filled in and sent', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    const release = holdReleases();
    renderStageDialog();

    expect(await screen.findByText('Loading the releases…')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading the releases…',
    );
    await user.click(stageChoice('Alpha'));
    expect(saveButton()).toBeEnabled();
    await user.click(saveButton());

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]?.body).toEqual({ stage: 'ALPHA' });
    release();
  });

  it('is replaced by the field once they are there', async () => {
    serveStageApi();
    const release = holdReleases();
    renderStageDialog();
    await screen.findByText('Loading the releases…');

    release();

    expect(await releaseField()).toBeVisible();
    expect(screen.queryByText('Loading the releases…')).toBeNull();
  });
});

describe('the Release field when the Releases cannot be read', () => {
  it('says so in its place, with a Retry, and lets the stage be changed without one', async () => {
    const user = userEvent.setup();
    const served = serveStageApi();
    server.use(handleListReleases(() => refusal(503, { detail: 'down' })));
    renderStageDialog();

    expect(
      await screen.findByText(
        'The releases could not be read. You can change the stage without naming one.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();

    await user.click(stageChoice('Alpha'));
    await user.click(saveButton());

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]?.body).toEqual({ stage: 'ALPHA' });
  });

  it('asks again on Retry, and offers the Releases once they are read', async () => {
    const user = userEvent.setup();
    let reads = 0;
    serveStageApi();
    server.use(
      handleListReleases(() => {
        reads += 1;

        return reads === 1
          ? refusal(503, { detail: 'down' })
          : HttpResponse.json({
              hasMore: false,
              items: [{ id: 'r1', slug: 'release-1-4-0', version: 'v1.4.0' }],
            });
      }),
    );
    renderStageDialog();

    await user.click(await screen.findByRole('button', { name: 'Retry' }));

    expect(await releaseField()).toBeVisible();
    expect(reads).toBe(2);
    expect(screen.queryByText(/The releases could not be read/)).toBeNull();
  });
});

describe('the Release field when there is no Release to name', () => {
  it('says so, for an organization with none', async () => {
    serveStageApi({ releases: [] });
    renderStageDialog();

    expect(
      await screen.findByText('There is no release to name yet.'),
    ).toBeVisible();
  });

  it('says so too when none of its Releases has a slug', async () => {
    serveStageApi({ releases: [{ id: 'draft', version: 'v2.0.0-draft' }] });
    renderStageDialog();

    expect(
      await screen.findByText('There is no release to name yet.'),
    ).toBeVisible();
    expect(
      within(screen.getByTestId('stage-release')).queryByRole('button', {
        name: /Release/,
      }),
    ).toBeNull();
  });
});
