import type { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import type { Feature } from '@/api-client';
import { listFeaturesQueryKey } from '@/api-client/@tanstack/react-query.gen';
import {
  handleDeleteFeature,
  handleGetFeature,
  handleListFeatures,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { FeatureDetailPage } from '../detail/feature-detail-page';
import { FeaturesPageContent } from '../list/features-page-content';
import {
  navigate,
  renderScreen,
  serveFeature,
} from './feature-catalog-test-support';
import {
  GA_WITHOUT_CARRIER,
  serveStageApi,
  stageNamed,
} from './feature-stage-test-support';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();
useTimeZone('UTC');

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  navigate.mockReset();
});

const WRITER = ['read:features', 'write:features'];
const READER = ['read:features'];

// A Feature that never left Planned, which can be deleted.
const SAVED_VIEWS = buildFeature({ name: 'Saved views', slug: 'saved-views' });
// One that left Planned: it is history, and is archived.
const DARK_MODE = buildFeature({
  name: 'Dark mode',
  slug: 'dark-mode',
  stage: 'BETA',
});
// One that came back to Planned: it is still not deletable, which only the API says.
const BACK_TO_PLANNED = buildFeature({
  deletable: false,
  name: 'Back to planned',
  slug: 'back-to-planned',
  stage: 'PLANNED',
});
const ARCHIVED = buildFeature({
  name: 'Slack digest',
  slug: 'slack-digest',
  stage: 'ARCHIVED',
});
const AT_GA = buildFeature({
  name: 'Audit log',
  slug: 'audit-log',
  stage: 'GA',
});

const LEFT_PLANNED_REASON =
  'This feature has already left Planned once: it can only be archived.';
const ARCHIVED_REASON =
  'An archived feature stays as history and cannot be deleted.';

async function renderPage(feature: Feature, scopes?: string[]) {
  serveFeature(feature, []);
  renderScreen(<FeatureDetailPage featureSlug={feature.slug} onSearchChange={vi.fn()} search={{}} />, scopes);
  await screen.findByRole('heading', { level: 1, name: feature.name });
  await screen.findByRole('region', { name: feature.name });
  const header = screen.getByRole('heading', { level: 1 }).closest('section');

  return header as HTMLElement;
}

// What a header offers to do to the Feature, by what each control says.
function controlsOf(scope: HTMLElement) {
  return {
    archive: within(scope).queryByRole('button', { name: 'Archive' }) !== null,
    changeStage:
      within(scope).queryByRole('button', { name: 'Change stage' }) !== null,
    delete: within(scope).queryByRole('button', { name: 'Delete' }) !== null,
    // The name is edited in place, from the title.
    rename:
      within(scope).queryByRole('button', { description: 'Edit name' }) !==
      null,
  };
}

describe('the header of the page of a Feature, for a session that may write', () => {
  it.each([
    [
      'one that never left Planned',
      SAVED_VIEWS,
      { archive: false, delete: true },
    ],
    ['one that left Planned', DARK_MODE, { archive: true, delete: false }],
    [
      'one that came back to Planned, which the API still says cannot be deleted',
      BACK_TO_PLANNED,
      { archive: true, delete: false },
    ],
    ['one created at GA', AT_GA, { archive: true, delete: false }],
    ['one that is archived', ARCHIVED, { archive: false, delete: false }],
  ])(
    'offers to change the stage, to rename, and to %s',
    async (_name, feature, offered) => {
      const header = await renderPage(feature, WRITER);

      expect(controlsOf(header)).toEqual({
        changeStage: true,
        rename: true,
        ...offered,
      });
    },
  );

  it.each([SAVED_VIEWS, DARK_MODE, BACK_TO_PLANNED, AT_GA])(
    'offers exactly one way out of a Feature that is not archived, Delete or Archive: $name',
    async (feature) => {
      const header = await renderPage(feature, WRITER);
      const { archive, delete: remove } = controlsOf(header);

      expect([archive, remove].filter(Boolean)).toHaveLength(1);
    },
  );

  it('draws the controls in the order a person reaches for them: the stage, then the way out', async () => {
    const header = await renderPage(DARK_MODE, WRITER);

    expect(
      [...header.querySelectorAll('button, a')]
        // The title is a button that renames the Feature, not a control of the actions.
        .filter((control) => control.closest('h1') === null)
        .map((control) => control.textContent),
    ).toEqual(['Change stage', 'Archive']);
  });

  it('offers them to a session whose token says nothing of its scopes: the API then has the last word', async () => {
    const header = await renderPage(SAVED_VIEWS);

    expect(controlsOf(header)).toEqual({
      archive: false,
      changeStage: true,
      delete: true,
      rename: true,
    });
  });

  it('words them in French', async () => {
    await testI18n.changeLanguage('fr');
    try {
      const header = await renderPage(DARK_MODE, WRITER);

      expect(
        within(header).getByRole('button', { name: 'Changer d’étape' }),
      ).toBeVisible();
      expect(
        within(header).getByRole('button', { name: 'Archiver' }),
      ).toBeVisible();
    } finally {
      await testI18n.changeLanguage('en');
    }
  });
});

describe('the header of the page of a Feature, for a session that may only read it', () => {
  it.each([
    ['a Feature that can be deleted', SAVED_VIEWS],
    ['a Feature that cannot', DARK_MODE],
  ])('draws none of the controls of a write for %s', async (_name, feature) => {
    const header = await renderPage(feature, READER);

    expect(controlsOf(header)).toEqual({
      archive: false,
      changeStage: false,
      delete: false,
      rename: false,
    });
  });

  it('draws none for the write scope of another area', async () => {
    const header = await renderPage(DARK_MODE, [
      'read:features',
      'write:customers',
    ]);

    expect(controlsOf(header)).toEqual({
      archive: false,
      changeStage: false,
      delete: false,
      rename: false,
    });
  });
});

describe('the controls of the header that open the dialog of a change of stage', () => {
  it('opens it with no stage chosen from Change stage, and closes it on Cancel', async () => {
    const user = userEvent.setup();
    serveStageApi({ feature: DARK_MODE });
    const header = await renderPage(DARK_MODE, WRITER);

    await user.click(
      within(header).getByRole('button', { name: 'Change stage' }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Change stage' });
    expect(within(dialog).queryAllByRole('button', { pressed: true })).toEqual(
      [],
    );
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opens it with Archived chosen from Archive, which can be sent as it opens', async () => {
    const user = userEvent.setup();
    const served = serveStageApi({ feature: DARK_MODE });
    const header = await renderPage(DARK_MODE, WRITER);

    await user.click(within(header).getByRole('button', { name: 'Archive' }));

    const dialog = await screen.findByRole('dialog', { name: 'Change stage' });
    expect(
      within(dialog).getByRole('button', { name: 'Archived' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await user.click(
      within(dialog).getByRole('button', { name: 'Change stage' }),
    );

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]).toEqual({
      body: { stage: 'ARCHIVED' },
      slug: 'dark-mode',
    });
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Stage changed to Archived'),
    );
  });

  it('opens it for the Feature of the page, at the stage it is at, which cannot be chosen', async () => {
    const user = userEvent.setup();
    serveStageApi({ feature: DARK_MODE });
    const header = await renderPage(DARK_MODE, WRITER);

    await user.click(
      within(header).getByRole('button', { name: 'Change stage' }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Change stage' });
    expect(dialog).toHaveAccessibleDescription(/Moves Dark mode/);
    expect(
      within(dialog).getByRole('button', { name: stageNamed('Beta') }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows the page at its new stage once the move is made, offering to archive what it offered to delete', async () => {
    const user = userEvent.setup();
    serveStageApi({ feature: SAVED_VIEWS });
    const header = await renderPage(SAVED_VIEWS, WRITER);
    expect(controlsOf(header).delete).toBe(true);

    await user.click(
      within(header).getByRole('button', { name: 'Change stage' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Change stage' });
    await user.click(within(dialog).getByRole('button', { name: 'Alpha' }));
    await user.click(
      within(dialog).getByRole('button', { name: 'Change stage' }),
    );

    await waitFor(() => expect(controlsOf(header).archive).toBe(true));
    expect(controlsOf(header).delete).toBe(false);
    expect(
      within(header).getByText('Alpha', { selector: '[data-stage]' }),
    ).toBeVisible();
  });

  it('keeps the result and its warning on screen over a page that has moved on', async () => {
    const user = userEvent.setup();
    serveStageApi({ feature: DARK_MODE, warnings: [GA_WITHOUT_CARRIER] });
    const header = await renderPage(DARK_MODE, WRITER);

    await user.click(
      within(header).getByRole('button', { name: 'Change stage' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Change stage' });
    await user.click(
      within(dialog).getByRole('button', { name: 'Generally available' }),
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Change stage' }),
    );

    expect(
      await within(dialog).findByRole('heading', {
        name: 'Stage changed to Generally available',
      }),
    ).toBeVisible();
    // The page behind has the new stage already.
    await waitFor(() =>
      expect(
        within(header).getByText('Generally available', {
          selector: '[data-stage]',
        }),
      ).toBeInTheDocument(),
    );
    expect(within(dialog).getByRole('button', { name: 'Done' })).toBeVisible();
  });
});

describe('deleting a Feature from its page', () => {
  it('asks first, and says what goes with the Feature: its history, and that its slug becomes free', async () => {
    const user = userEvent.setup();
    const header = await renderPage(SAVED_VIEWS, WRITER);

    await user.click(within(header).getByRole('button', { name: 'Delete' }));

    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByRole('heading', { name: 'Delete Saved views?' }),
    ).toBeVisible();
    expect(
      within(dialog).getByText(
        'This feature never left Planned, so it can be deleted. Its history is deleted with it, and its slug becomes free for another feature. This cannot be undone.',
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    ).toBeVisible();
    expect(
      within(dialog).getByRole('button', { name: 'Delete' }),
    ).toBeVisible();
  });

  it('says the same in French, in the words of the console', async () => {
    await testI18n.changeLanguage('fr');
    try {
      const user = userEvent.setup();
      const header = await renderPage(SAVED_VIEWS, WRITER);

      await user.click(
        within(header).getByRole('button', { name: 'Supprimer' }),
      );

      const dialog = await screen.findByRole('alertdialog');
      expect(
        within(dialog).getByRole('heading', {
          name: 'Supprimer Saved views ?',
        }),
      ).toBeVisible();
      expect(
        within(dialog).getByText(
          'Cette fonctionnalité n’a jamais quitté l’étape Planifiée : elle peut donc être supprimée. Son historique est supprimé avec elle, et son slug redevient libre pour une autre fonctionnalité. Cette action est irréversible.',
        ),
      ).toBeVisible();
      expect(
        within(dialog).getByRole('button', { name: 'Annuler' }),
      ).toBeVisible();
    } finally {
      await testI18n.changeLanguage('en');
    }
  });

  it('sends nothing when it is cancelled', async () => {
    const user = userEvent.setup();
    const requests: string[] = [];
    server.use(
      handleDeleteFeature(({ params }) => {
        requests.push(String(params.featureSlug));

        return new HttpResponse(null, { status: 204 });
      }),
    );
    const header = await renderPage(SAVED_VIEWS, WRITER);

    await user.click(within(header).getByRole('button', { name: 'Delete' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Cancel',
      }),
    );

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(requests).toEqual([]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('deletes the Feature once confirmed, says so, and goes to the list', async () => {
    const user = userEvent.setup();
    const requests: string[] = [];
    server.use(
      handleDeleteFeature(({ params }) => {
        requests.push(String(params.featureSlug));

        return new HttpResponse(null, { status: 204 });
      }),
      handleListFeatures(() =>
        HttpResponse.json({ hasMore: false, items: [] }),
      ),
    );
    const header = await renderPage(SAVED_VIEWS, WRITER);

    await user.click(within(header).getByRole('button', { name: 'Delete' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Delete',
      }),
    );

    await waitFor(() => expect(requests).toEqual(['saved-views']));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Feature deleted successfully',
      ),
    );
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/catalog/features' }),
    );
  });

  it('turns the control into Archive when the API says the Feature left Planned meanwhile', async () => {
    const user = userEvent.setup();
    // The page reads the Feature as it is when it is read again: it has moved.
    const moved = { ...SAVED_VIEWS, deletable: false, stage: 'ALPHA' as const };
    const state = { current: SAVED_VIEWS };
    serveFeature(SAVED_VIEWS, []);
    server.use(
      handleGetFeature(() => HttpResponse.json(state.current)),
      handleDeleteFeature(() => {
        state.current = moved;

        return refusal(409, {
          code: 'DeleteFeature.LeftPlanned',
          detail:
            'Feature "saved-views" has left PLANNED: it is history and cannot be deleted; archive it instead by changing its stage to ARCHIVED',
        });
      }),
    );
    renderScreen(<FeatureDetailPage featureSlug="saved-views" onSearchChange={vi.fn()} search={{}} />, WRITER);
    const header = (await screen.findByRole('heading', { level: 1 })).closest(
      'section',
    ) as HTMLElement;

    await user.click(
      await within(header).findByRole('button', { name: 'Delete' }),
    );
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Delete',
      }),
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Feature "saved-views" has left PLANNED: it is history and cannot be deleted; archive it instead by changing its stage to ARCHIVED',
      ),
    );
    await waitFor(() => expect(controlsOf(header).archive).toBe(true));
    expect(controlsOf(header).delete).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('is inert while the delete is on its way', async () => {
    const user = userEvent.setup();
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      handleDeleteFeature(async () => {
        await answered;

        return new HttpResponse(null, { status: 204 });
      }),
      handleListFeatures(() =>
        HttpResponse.json({ hasMore: false, items: [] }),
      ),
    );
    const header = await renderPage(SAVED_VIEWS, WRITER);

    await user.click(within(header).getByRole('button', { name: 'Delete' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Delete',
      }),
    );

    await waitFor(() =>
      expect(
        within(header).getByRole('button', { name: 'Delete' }),
      ).toBeDisabled(),
    );
    answer();
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
  });
});

// The list: three rows, each at a different place in the lifecycle.
const ROWS: Feature[] = [SAVED_VIEWS, DARK_MODE, ARCHIVED];

async function renderList(scopes?: string[], features: Feature[] = ROWS) {
  const state = { client: undefined as QueryClient | undefined, features };
  server.use(
    handleListFeatures(() =>
      HttpResponse.json({ hasMore: false, items: state.features }),
    ),
  );
  state.client = renderScreen(<FeaturesPageContent />, scopes).client;
  await screen.findByRole('table');

  return state;
}

const rowOf = (name: string) =>
  screen.getByRole('row', { name: new RegExp(`^${name}`) });

// The reason a Feature cannot be deleted is the tooltip of the disabled button, shown from the
// element around it: a disabled button takes neither the pointer nor the focus.
async function reasonShownFor(button: HTMLElement) {
  await userEvent.hover(button.parentElement as HTMLElement);

  return screen.findAllByRole('tooltip');
}

describe('the actions of a row of the list, for a session that may write', () => {
  it('offer to change the stage of each Feature, and no edit: a Feature is edited on its page', async () => {
    await renderList(WRITER);

    for (const { name } of ROWS) {
      const row = rowOf(name);
      expect(
        within(row).getByRole('button', { name: `Change stage of ${name}` }),
      ).toBeVisible();
      expect(
        within(row).queryByRole('link', { name: `Edit ${name}` }),
      ).toBeNull();
    }
  });

  it('offer to delete a Feature that never left Planned', async () => {
    await renderList(WRITER);

    expect(
      within(rowOf('Saved views')).getByRole('button', {
        name: 'Delete Saved views',
      }),
    ).toBeEnabled();
  });

  it.each([
    ['one that left Planned', 'Dark mode', LEFT_PLANNED_REASON],
    ['one that is archived', 'Slack digest', ARCHIVED_REASON],
  ])(
    'say a Feature cannot be deleted, for %s, with a disabled delete that is named by the Feature and gives the reason',
    async (_name, feature, reason) => {
      await renderList(WRITER);

      // Named by the Feature, as the delete that is enabled is: a list of them is not a list of
      // the same sentence.
      const forbidden = within(rowOf(feature)).getByRole('button', {
        name: `Delete ${feature}`,
      });

      expect(forbidden).toBeDisabled();
      // The reason is the description of the button before any tooltip is shown: a screen reader
      // reads it with the name, and the tooltip is the same words for a pointer.
      expect(forbidden).toHaveAccessibleDescription(reason);
      expect(await reasonShownFor(forbidden)).toHaveLength(1);
      expect(screen.getByRole('tooltip')).toHaveTextContent(reason);
    },
  );

  it('do not tell an archived Feature to be archived', async () => {
    await renderList(WRITER);
    const row = rowOf('Slack digest');

    await reasonShownFor(
      within(row).getByRole('button', { name: 'Delete Slack digest' }),
    );

    expect(screen.getByRole('tooltip')).toHaveTextContent(ARCHIVED_REASON);
    expect(
      within(row).getByRole('button', { name: 'Delete Slack digest' }),
    ).toHaveAccessibleDescription(ARCHIVED_REASON);
    // The other rows say what they say: this one holds no word of leaving Planned.
    expect(within(row).queryByText(LEFT_PLANNED_REASON)).toBeNull();
  });

  it('say a Feature that came back to Planned cannot be deleted, since only the API knows it', async () => {
    await renderList(WRITER, [BACK_TO_PLANNED, SAVED_VIEWS]);

    const forbidden = within(rowOf('Back to planned')).getByRole('button', {
      name: 'Delete Back to planned',
    });
    expect(forbidden).toBeDisabled();
    // Planned beside the sentence: it left Planned once, and a Feature that did cannot be deleted.
    expect(
      within(rowOf('Back to planned')).getByText('Planned'),
    ).toHaveAttribute('data-stage', 'PLANNED');
    expect(forbidden).toHaveAccessibleDescription(LEFT_PLANNED_REASON);
    await reasonShownFor(forbidden);
    expect(screen.getByRole('tooltip')).toHaveTextContent(LEFT_PLANNED_REASON);
    expect(
      within(rowOf('Saved views')).getByRole('button', {
        name: 'Delete Saved views',
      }),
    ).toBeEnabled();
  });

  it('put the change of stage first, then the delete', async () => {
    await renderList(WRITER);

    expect(
      [...rowOf('Saved views').querySelectorAll('button, a')]
        .filter((control) => control.getAttribute('data-row-link') === null)
        .map((control) => control.getAttribute('aria-label')),
    ).toEqual([
      'Change stage of Saved views',
      'Delete Saved views',
    ]);
  });

  it('say the reason in French', async () => {
    await testI18n.changeLanguage('fr');
    try {
      await renderList(WRITER);

      const left = within(rowOf('Dark mode')).getByRole('button', {
        name: 'Supprimer Dark mode',
      });
      expect(left).toBeDisabled();
      expect(left).toHaveAccessibleDescription(
        'Cette fonctionnalité a déjà quitté une fois l’étape Planifiée : elle ne peut plus qu’être archivée.',
      );
      await reasonShownFor(left);
      expect(screen.getByRole('tooltip')).toHaveTextContent(
        'Cette fonctionnalité a déjà quitté une fois l’étape Planifiée : elle ne peut plus qu’être archivée.',
      );
      expect(
        within(rowOf('Slack digest')).getByRole('button', {
          name: 'Supprimer Slack digest',
        }),
      ).toBeDisabled();
      expect(
        within(rowOf('Saved views')).getByRole('button', {
          name: 'Changer l’étape de Saved views',
        }),
      ).toBeVisible();
      expect(
        within(rowOf('Saved views')).getByRole('button', {
          name: 'Supprimer Saved views',
        }),
      ).toBeVisible();
    } finally {
      await testI18n.changeLanguage('en');
    }
  });
});

describe('the actions of a row of the list, for a session that may only read', () => {
  it('draw none: no change of stage, no delete, no reason, and no column for them', async () => {
    await renderList(READER);

    expect(
      screen.queryByRole('button', { name: /^Change stage of / }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).toBeNull();
  });
});

describe('the dialog of a change of stage, opened from a row', () => {
  it('opens for the Feature of the row, over the list, with no address of its own', async () => {
    const user = userEvent.setup();
    serveStageApi({ feature: DARK_MODE });
    await renderList(WRITER);

    await user.click(
      within(rowOf('Dark mode')).getByRole('button', {
        name: 'Change stage of Dark mode',
      }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Change stage' });
    expect(dialog).toHaveAccessibleDescription(/Moves Dark mode/);
    expect(
      within(dialog).getByRole('button', { name: stageNamed('Beta') }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('moves the Feature of the row and leaves the list showing it at its new stage', async () => {
    const user = userEvent.setup();
    const served = serveStageApi({ feature: DARK_MODE });
    const state = await renderList(WRITER);
    // What the list reads once the move was made.
    server.use(
      handleListFeatures(() =>
        HttpResponse.json({
          hasMore: false,
          items: state.features.map((feature) =>
            feature.slug === 'dark-mode'
              ? { ...feature, stage: 'GA' as const }
              : feature,
          ),
        }),
      ),
    );

    await user.click(
      within(rowOf('Dark mode')).getByRole('button', {
        name: 'Change stage of Dark mode',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Change stage' });
    await user.click(
      within(dialog).getByRole('button', { name: 'Generally available' }),
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Change stage' }),
    );

    await waitFor(() => expect(served.changes).toHaveLength(1));
    expect(served.changes[0]).toEqual({
      body: { stage: 'GA' },
      slug: 'dark-mode',
    });
    await waitFor(() =>
      expect(
        within(rowOf('Dark mode')).getByText('Generally available', {
          selector: '[data-stage]',
        }),
      ).toBeVisible(),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the result on screen when the list no longer holds the row it was opened from', async () => {
    const user = userEvent.setup();
    serveStageApi({ feature: DARK_MODE, warnings: [GA_WITHOUT_CARRIER] });
    await renderList(WRITER);
    // The move takes the Feature out of what the list reads, as a filter on its old stage would.
    server.use(
      handleListFeatures(() =>
        HttpResponse.json({
          hasMore: false,
          items: ROWS.filter(({ slug }) => slug !== 'dark-mode'),
        }),
      ),
    );

    await user.click(
      within(rowOf('Dark mode')).getByRole('button', {
        name: 'Change stage of Dark mode',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Change stage' });
    await user.click(
      within(dialog).getByRole('button', { name: 'Generally available' }),
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Change stage' }),
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Stage changed to Generally available',
      }),
    ).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByRole('row', { name: /^Dark mode/ })).toBeNull(),
    );
    // The row is gone and the result is still there, with its warning and the way to leave it.
    expect(screen.getByRole('region', { name: 'Warnings' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('the dialog of a change of stage, once opened from a row', () => {
  it('reads the stage the Feature is at from the list, which moves when the list is read again', async () => {
    const user = userEvent.setup();
    serveStageApi({ feature: DARK_MODE });
    const state = await renderList(WRITER);

    await user.click(
      within(rowOf('Dark mode')).getByRole('button', {
        name: 'Change stage of Dark mode',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Change stage' });
    expect(
      within(dialog).getByRole('button', { name: stageNamed('Beta') }),
    ).toHaveAttribute('aria-disabled', 'true');

    // Someone else moved the Feature to Alpha, and the list reads it.
    state.features = ROWS.map((row) =>
      row.slug === 'dark-mode' ? { ...row, stage: 'ALPHA' as const } : row,
    );
    await act(async () => {
      await state.client?.invalidateQueries({
        queryKey: listFeaturesQueryKey(),
      });
    });

    await waitFor(() =>
      expect(
        within(dialog).getByRole('button', { name: stageNamed('Alpha') }),
      ).toHaveAttribute('aria-disabled', 'true'),
    );
    expect(
      within(dialog).getByRole('button', { name: stageNamed('Beta') }),
    ).not.toHaveAttribute('aria-disabled');
  });
});

describe('deleting a Feature from its row', () => {
  it('asks first, in the words of the page, and deletes the Feature of the row once confirmed', async () => {
    const user = userEvent.setup();
    const requests: string[] = [];
    server.use(
      handleDeleteFeature(({ params }) => {
        requests.push(String(params.featureSlug));

        return new HttpResponse(null, { status: 204 });
      }),
    );
    const state = await renderList(WRITER);
    server.use(
      handleListFeatures(() =>
        HttpResponse.json({
          hasMore: false,
          items: state.features.filter(({ slug }) => slug !== 'saved-views'),
        }),
      ),
    );

    await user.click(
      within(rowOf('Saved views')).getByRole('button', {
        name: 'Delete Saved views',
      }),
    );
    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByRole('heading', { name: 'Delete Saved views?' }),
    ).toBeVisible();
    expect(requests).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(requests).toEqual(['saved-views']));
    await waitFor(() =>
      expect(screen.queryByRole('row', { name: /^Saved views/ })).toBeNull(),
    );
    expect(toast.success).toHaveBeenCalledWith('Feature deleted successfully');
  });

  it('does not open the page of the Feature: a click in the dialog is not a click on the row', async () => {
    const user = userEvent.setup();
    await renderList(WRITER);

    await user.click(
      within(rowOf('Saved views')).getByRole('button', {
        name: 'Delete Saved views',
      }),
    );
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Cancel',
      }),
    );

    expect(navigate).not.toHaveBeenCalled();
  });
});
