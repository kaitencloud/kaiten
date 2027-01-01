import type { Meta, StoryObj } from '@storybook/react-vite';
import type { QueryClient } from '@tanstack/react-query';
import { delay, HttpResponse } from 'msw';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
  handleLinkFeatureToEntitlement,
  handleListFeatures,
} from '@/api-client/msw.gen';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import {
  CHECKOUT,
  LEGACY_IMPORTER,
  REPORT_EXPORTS,
  failedLinkedFeaturesHandlers,
} from '@/test-fixtures/linked-features-story-data';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { LinkToFeatureDialog } from '../link-to-feature-dialog';

const meta = {
  title: 'Features/Entitlements/LinkToFeatureDialog',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

// The list of Features answers the Features of the entitlement when it is narrowed by it, and the
// whole list otherwise.
const features = (
  linked: (typeof CHECKOUT)[] = [],
  all = [CHECKOUT, REPORT_EXPORTS, LEGACY_IMPORTER],
) =>
  handleListFeatures(({ request }) =>
    HttpResponse.json({
      hasMore: false,
      items: new URL(request.url).searchParams.has('entitlement') ? linked : all,
    }),
  );

const renderDialog = () => (
  <StorybookRouter
    initialEntries={['/catalog/entitlements/seats/link-feature']}
    seed={(client: QueryClient) => client.setQueryData(grantedScopesQueryKey, null)}
  >
    <LinkToFeatureDialog entitlementSlug="seats" onOpenChange={() => undefined} open />
  </StorybookRouter>
);

// The dialog fades in: what it holds is visible once it has.
const expectShown = (element: HTMLElement) =>
  waitFor(() => expect(element).toBeVisible());

const dialogOf = async (canvasElement: HTMLElement) =>
  within(
    await within(canvasElement.ownerDocument.body).findByRole('dialog', {
      name: 'Link to a feature',
    }),
  );

async function choose(canvasElement: HTMLElement, name: RegExp) {
  const dialog = await dialogOf(canvasElement);
  await userEvent.click(await dialog.findByRole('button', { name: /^Feature / }));
  await userEvent.click(
    await within(canvasElement.ownerDocument.body).findByRole('option', { name }),
  );

  return dialog;
}

export const Opening: Story = {
  parameters: {
    msw: {
      handlers: [
        handleListFeatures(async () => {
          await delay('infinite');

          return HttpResponse.json({ hasMore: false, items: [] });
        }),
      ],
    },
  },
  render: renderDialog,
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);

    await expectShown(dialog.getByRole('button', { name: 'Cancel' }));
  },
};

// A Feature chosen, by its name with its stage, among those the entitlement is not linked to.
export const Chosen: Story = {
  parameters: { msw: { handlers: [features([CHECKOUT])] } },
  render: renderDialog,
  play: async ({ canvasElement }) => {
    const dialog = await choose(canvasElement, /Report exports/);

    await expectShown(
      dialog.getByRole('button', { name: 'Feature Report exports · Generally available' }),
    );
    await expect(dialog.getByRole('button', { name: 'Link' })).toBeEnabled();
    await expect(dialog.queryByRole('combobox', { name: 'Role' })).toBeNull();
  },
};

export const Refused: Story = {
  parameters: {
    msw: {
      handlers: [
        features(),
        handleLinkFeatureToEntitlement(() =>
          HttpResponse.json(
            {
              code: 'LinkFeatureToEntitlement.NotFound',
              detail: 'Feature not found',
              status: 404,
            },
            { status: 404 },
          ),
        ),
      ],
    },
  },
  render: renderDialog,
  play: async ({ canvasElement }) => {
    const dialog = await choose(canvasElement, /Report exports/);
    await userEvent.click(dialog.getByRole('button', { name: 'Link' }));

    await expectShown(
      await dialog.findByText('The feature “Report exports” no longer exists.'),
    );
  },
};

export const NoFeatureToLink: Story = {
  parameters: { msw: { handlers: [features([CHECKOUT], [CHECKOUT])] } },
  render: renderDialog,
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);

    await expectShown(
      await dialog.findByText(
        'This entitlement is already linked to every feature that is not archived.',
      ),
    );
    await expect(dialog.queryByRole('button', { name: 'Link' })).toBeNull();
  },
};

export const ReadFailed: Story = {
  parameters: { msw: { handlers: failedLinkedFeaturesHandlers() } },
  render: renderDialog,
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);

    await expectShown(await dialog.findByText('Features are down.'));
    await expectShown(dialog.getByRole('button', { name: 'Retry' }));
  },
};
