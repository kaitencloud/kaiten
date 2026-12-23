import type { Meta, StoryObj } from '@storybook/react-vite';
import { HttpResponse } from 'msw';
import { type ReactNode, useState } from 'react';
import { expect, screen, userEvent, waitFor, within } from 'storybook/test';
import type { Feature, FeatureWarning, Release } from '@/api-client';
import {
  handleChangeFeatureStage,
  handleListReleases,
} from '@/api-client/msw.gen';
import { onePage } from '@/test-fixtures/storybook-handlers';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import {
  archivedWithCarryingZones,
  archivedWithGrantedInstances,
  GA_WITHOUT_CARRIER,
} from '../../../../../e2e/app/_support/model/feature-catalog-rules';
import { FeatureStageDialog } from '../stage/feature-stage-dialog';
import { LIST_FEATURES } from './feature-story-data';

const SSO = LIST_FEATURES.find(
  ({ slug }) => slug === 'single-sign-on',
) as Feature;

// A Release as the list of them answers: what a change of stage reads is its slug and version.
const release = (version: string, slug?: string): Release => ({
  createdAt: '2026-03-12T09:00:00.000Z',
  createdBy: { id: 'user-ada', name: 'Ada Lovelace' },
  id: `release-${version}`,
  ...(slug === undefined ? {} : { slug }),
  version,
});

const RELEASES: Release[] = [
  release('v1.5.0-rc1', 'release-1-5-0-rc1'),
  release('v1.4.0', 'release-1-4-0'),
  release('v1.3.0', 'release-1-3-0'),
  // A Release with no slug cannot be named: the dialog does not offer it.
  release('v2.0.0-draft'),
];

// The API accepts any move, raises the warning of a move to GA with no Release, and the one of a
// move to ARCHIVED while Instances are granted an entitlement the Feature is linked to.
const changeStage = handleChangeFeatureStage(async ({ request }) => {
  const body = (await request.json()) as {
    releaseSlug?: string;
    stage: NonNullable<Feature['stage']>;
  };

  return HttpResponse.json({
    feature: { ...SSO, deletable: false, stage: body.stage },
    warnings: [
      ...(body.stage === 'GA' && !body.releaseSlug ? [GA_WITHOUT_CARRIER] : []),
      ...(body.stage === 'ARCHIVED' ? [archivedWithGrantedInstances(3)] : []),
    ],
  });
});

const meta = {
  title: 'Features/FeatureCatalog/ChangeOfStage',
  parameters: {
    layout: 'fullscreen',
    msw: { handlers: [handleListReleases(onePage(RELEASES)), changeStage] },
  },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

// The dialog is open for as long as it is not left, as the control that opens it holds it.
function DialogStory({
  feature = SSO,
  initialStage,
}: {
  feature?: Feature;
  initialStage?: Feature['stage'];
}): ReactNode {
  const [open, setOpen] = useState(true);

  return (
    <StorybookRouter>
      <div className="min-h-screen p-6">
        <FeatureStageDialog
          feature={feature}
          initialStage={initialStage}
          onOpenChange={setOpen}
          open={open}
        />
      </div>
    </StorybookRouter>
  );
}

const dialog = () => screen.findByRole('dialog', { name: 'Change stage' });

// The dialog fades in: an element of it is visible once the animation has begun to show it.
const seen = (element: HTMLElement) =>
  waitFor(() => expect(element).toBeVisible());

// A choice is named by all it shows: its stage first, and for the stage the Feature is at the
// words that say so after it. No lowercase letter follows the stage.
const choice = (root: HTMLElement, stage: string) =>
  within(root).getByRole('button', {
    name: new RegExp(`^${stage}(?!\\p{Ll})`, 'u'),
  });

// Nothing chosen: the six stages, the one the Feature is at marked and not to be chosen, the
// Release at None once the Releases are read, and a form that cannot be sent yet.
export const AtOpening: Story = {
  render: () => <DialogStory />,
  play: async () => {
    const root = await dialog();
    const group = within(root).getByRole('group', { name: 'New stage' });

    await expect(within(group).getAllByRole('button')).toHaveLength(6);
    for (const button of within(group).getAllByRole('button')) {
      await expect(button).toHaveAttribute('aria-pressed', 'false');
    }
    await expect(choice(root, 'Beta')).toHaveAttribute('aria-disabled', 'true');
    await expect(
      within(root).getByRole('button', { name: 'Change stage' }),
    ).toBeDisabled();
    await seen(
      await within(root).findByRole('button', { name: 'Release None' }),
    );
  },
};

// A stage chosen, a Release picked from the list and a note typed: the form can be sent.
export const WithAChoice: Story = {
  render: () => <DialogStory />,
  play: async () => {
    const root = await dialog();

    await userEvent.click(choice(root, 'Generally available'));
    await userEvent.click(
      await within(root).findByRole('button', { name: 'Release None' }),
    );
    const option = await screen.findByRole('option', { name: 'v1.4.0' });
    // The list is on screen: a Release with no slug, which cannot be named, is not in it.
    await expect(
      screen.queryByRole('option', { name: 'v2.0.0-draft' }),
    ).toBeNull();
    await userEvent.click(option);
    await userEvent.type(
      within(root).getByLabelText('Note'),
      'Shipped with 1.4.0.',
    );

    await expect(choice(root, 'Generally available')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await seen(within(root).getByRole('button', { name: 'Release v1.4.0' }));
    await expect(
      within(root).getByRole('button', { name: 'Change stage' }),
    ).toBeEnabled();
    // The list of the Releases is gone before the page is checked.
    await waitFor(() =>
      expect(screen.queryAllByRole('listbox')).toHaveLength(0),
    );
  },
};

// Opened to archive: Archived is chosen already, and the form can be sent as it stands.
export const OpenedByArchive: Story = {
  render: () => <DialogStory initialStage="ARCHIVED" />,
  play: async () => {
    const root = await dialog();

    await expect(choice(root, 'Archived')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(
      within(root).getByRole('button', { name: 'Change stage' }),
    ).toBeEnabled();
    await seen(
      await within(root).findByRole('button', { name: 'Release None' }),
    );
  },
};

// A move to GA that names no Release: the API says it, once, with the answer. The dialog shows
// what was done and the warning, and stays until it is done with.
export const ResultWithAWarning: Story = {
  render: () => <DialogStory />,
  play: async () => {
    const root = await dialog();

    await userEvent.click(choice(root, 'Generally available'));
    await userEvent.click(
      within(root).getByRole('button', { name: 'Change stage' }),
    );

    const heading = await within(root).findByRole('heading', {
      name: 'Stage changed to Generally available',
    });
    await expect(heading).toHaveFocus();
    await seen(
      within(within(root).getByRole('region', { name: 'Warnings' })).getByText(
        'Nothing records where this feature is carried: no release is linked to it, and no change of its stage names the release it came with.',
      ),
    );
    await seen(within(root).getByRole('button', { name: 'Done' }));
    await expect(
      within(root).queryByRole('group', { name: 'New stage' }),
    ).toBeNull();
  },
};

// An archive while three Instances are granted what the Feature is linked to: the API says it, with
// the number. The dialog tells the fact in the console's words, and the change stands.
export const ResultWithAnArchiveWarning: Story = {
  render: () => <DialogStory initialStage="ARCHIVED" />,
  play: async () => {
    const root = await dialog();

    await userEvent.click(
      await within(root).findByRole('button', { name: 'Change stage' }),
    );

    await within(root).findByRole('heading', {
      name: 'Stage changed to Archived',
    });
    await seen(
      within(within(root).getByRole('region', { name: 'Warnings' })).getByText(
        '3 instances are still granted an entitlement this feature is linked to.',
      ),
    );
  },
};

const ZONES = [
  { name: 'EU production', slug: 'eu-production' },
  { name: 'US production', slug: 'us-production' },
];

// A name longer than a line, with no place to break it.
const LONG_ZONE = { name: 'production'.repeat(20), slug: 'long' };

// An archive that answers the warnings given, whatever is asked.
const archiveAnswering = (warnings: FeatureWarning[]) => ({
  msw: {
    handlers: [
      handleListReleases(onePage(RELEASES)),
      handleChangeFeatureStage(() =>
        HttpResponse.json({
          feature: { ...SSO, deletable: false, stage: 'ARCHIVED' },
          warnings,
        }),
      ),
    ],
  },
});

// Sends the archive the dialog opened with, and answers the warnings it then shows.
const archivedWarnings = async () => {
  const root = await dialog();
  await userEvent.click(
    await within(root).findByRole('button', { name: 'Change stage' }),
  );

  return within(root).findByRole('region', { name: 'Warnings' });
};

// An archive while deployment zones run a Release linked to the Feature, for a session that may
// read them: the zones are named, after the warning about the Instances.
export const ResultWithCarryingZones: Story = {
  parameters: archiveAnswering([
    archivedWithGrantedInstances(3),
    archivedWithCarryingZones(ZONES, true),
  ]),
  render: () => <DialogStory initialStage="ARCHIVED" />,
  play: async () => {
    const warnings = await archivedWarnings();
    const [instances, zones] = within(warnings).getAllByRole('listitem');

    await expect(instances).toHaveTextContent('3 instances are still granted');
    await expect(zones).toHaveTextContent(
      '2 deployment zones currently run a release linked to this feature: EU production and US production.',
    );
    await seen(zones as HTMLElement);
  },
};

// The same for a session that may not read deployment zones: the answer counts them and names none.
export const ResultWithCarryingZonesCounted: Story = {
  parameters: archiveAnswering([archivedWithCarryingZones(ZONES, false)]),
  render: () => <DialogStory initialStage="ARCHIVED" />,
  play: async () => {
    const warnings = await archivedWarnings();

    await seen(
      within(warnings).getByText(
        '2 deployment zones currently run a release linked to this feature.',
      ),
    );
  },
};

// A name with no place to break a line wraps inside the warning, which nothing makes wider.
export const ResultWithALongZoneName: Story = {
  parameters: archiveAnswering([archivedWithCarryingZones([LONG_ZONE], true)]),
  render: () => <DialogStory initialStage="ARCHIVED" />,
  play: async () => {
    const warnings = await archivedWarnings();
    const item = within(warnings).getByRole('listitem');

    await seen(item);
    await expect(item).toHaveTextContent(LONG_ZONE.name);
    await expect(item.scrollWidth).toBeLessThanOrEqual(item.clientWidth);
  },
};

// A move to another stage raises no warning: the dialog closes and shows none.
export const MoveWithNoWarning: Story = {
  render: () => <DialogStory />,
  play: async () => {
    const root = await dialog();

    await userEvent.click(choice(root, 'Alpha'));
    await userEvent.click(
      within(root).getByRole('button', { name: 'Change stage' }),
    );

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Change stage' })).toBeNull(),
    );
    await expect(screen.queryByRole('region', { name: 'Warnings' })).toBeNull();
  },
};

// A Release that was deleted after the list of them was read: the API refuses it, and the field
// says so, in the console's words, with what was typed kept.
export const ReleaseRefused: Story = {
  parameters: {
    msw: {
      handlers: [
        handleListReleases(onePage(RELEASES)),
        handleChangeFeatureStage(() =>
          HttpResponse.json(
            {
              code: 'ChangeFeatureStage.ReleaseNotFound',
              detail: 'Release "release-1-4-0" not found',
              status: 404,
            },
            { status: 404 },
          ),
        ),
      ],
    },
  },
  render: () => <DialogStory />,
  play: async () => {
    const root = await dialog();

    await userEvent.click(choice(root, 'Generally available'));
    await userEvent.click(
      await within(root).findByRole('button', { name: 'Release None' }),
    );
    await userEvent.click(
      await screen.findByRole('option', { name: 'v1.4.0' }),
    );
    await userEvent.type(within(root).getByLabelText('Note'), 'Shipped.');
    await userEvent.click(
      within(root).getByRole('button', { name: 'Change stage' }),
    );

    await seen(
      await within(root).findByText(
        'This release no longer exists. Pick another one, or none.',
      ),
    );
    await expect(within(root).getByLabelText('Note')).toHaveValue('Shipped.');
    await waitFor(() =>
      expect(screen.queryAllByRole('listbox')).toHaveLength(0),
    );
  },
};

// The Releases cannot be read: the field says so in its place, with a way to ask again, and the
// stage can be changed without naming one.
export const ReleasesNotRead: Story = {
  parameters: {
    msw: {
      handlers: [
        handleListReleases(() =>
          HttpResponse.json(
            { code: 'UNAVAILABLE', detail: 'down', status: 503 },
            { status: 503 },
          ),
        ),
        changeStage,
      ],
    },
  },
  render: () => <DialogStory />,
  play: async () => {
    const root = await dialog();

    await seen(
      await within(root).findByText(
        'The releases could not be read. You can change the stage without naming one.',
      ),
    );
    await seen(within(root).getByRole('button', { name: 'Retry' }));
    await userEvent.click(choice(root, 'Alpha'));
    await expect(
      within(root).getByRole('button', { name: 'Change stage' }),
    ).toBeEnabled();
  },
};
