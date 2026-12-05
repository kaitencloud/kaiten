import type { Meta, StoryObj } from '@storybook/react-vite';
import { HttpResponse } from 'msw';
import { type ReactNode, useState } from 'react';
import { expect, screen, userEvent, waitFor, within } from 'storybook/test';
import type { Feature } from '@/api-client';
import {
  handleCreateFeature,
  handleListFeatures,
} from '@/api-client/msw.gen';
import { onePage } from '@/test-fixtures/storybook-handlers';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { FeatureFormDialog } from '../form/feature-form-dialog';
import { LIST_FEATURES } from './feature-story-data';

const meta = {
  title: 'Features/FeatureCatalog/FeatureForm',
  parameters: {
    layout: 'fullscreen',
    // The Features that exist are read for the tags the dialog offers.
    msw: { handlers: [handleListFeatures(onePage(LIST_FEATURES))] },
  },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

// The dialog is open for as long as it is not left, as a route holds it.
function DialogStory({ feature }: { feature?: Feature }): ReactNode {
  const [open, setOpen] = useState(true);

  return (
    <StorybookRouter>
      <div className="min-h-screen p-6">
        <FeatureFormDialog
          feature={feature}
          onOpenChange={setOpen}
          onSuccess={() => setOpen(false)}
          open={open}
        />
      </div>
    </StorybookRouter>
  );
}

const SSO = LIST_FEATURES.find(({ slug }) => slug === 'single-sign-on') as Feature;

const dialogOf = (title: string) => screen.findByRole('dialog', { name: title });

const choose = async (
  dialog: HTMLElement,
  select: string,
  option: string,
) => {
  await userEvent.click(within(dialog).getByRole('combobox', { name: select }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

// A new Feature: nothing typed, at Planned, with no target. It cannot be sent before it has a
// name, and the slug follows the name until the slug is typed in.
export const Create: Story = {
  render: () => <DialogStory />,
  play: async () => {
    const dialog = await dialogOf('New Feature');
    const send = within(dialog).getByRole('button', { name: 'Create Feature' });

    await expect(send).toBeDisabled();
    await expect(
      within(dialog).getByRole('combobox', { name: 'Stage' }),
    ).toHaveTextContent('Planned');
    await expect(
      within(dialog).getByRole('combobox', { name: 'Target stage' }),
    ).toHaveTextContent('No target');

    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Dark mode');

    await expect(within(dialog).getByLabelText(/^Slug/)).toHaveValue('dark-mode');
    await expect(send).toBeEnabled();
  },
};

// Tags typed and picked, and a target: once a stage is chosen the period shows, in a quarter
// by default, and a year has no second select.
export const CreateWithTagsAndTarget: Story = {
  render: () => <DialogStory />,
  play: async () => {
    const dialog = await dialogOf('New Feature');
    const tags = within(dialog).getByRole('combobox', { name: 'Tags' });

    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Smart search');
    await userEvent.type(tags, 'AI{Enter}');
    await userEvent.type(tags, 'sec');
    await userEvent.click(await screen.findByRole('option', { name: 'security' }));
    await expect(
      within(dialog).getByRole('button', { name: 'Remove ai' }),
    ).toBeVisible();
    await expect(
      within(dialog).getByRole('button', { name: 'Remove security' }),
    ).toBeVisible();

    await choose(dialog, 'Target stage', 'Generally available');

    await expect(within(dialog).getByRole('combobox', { name: 'Unit' })).toHaveTextContent(
      'Quarter',
    );
    await expect(within(dialog).getByLabelText('Year')).toHaveValue(
      String(new Date().getUTCFullYear()),
    );
    await expect(within(dialog).getByRole('combobox', { name: 'Quarter' })).toBeVisible();

    await choose(dialog, 'Unit', 'Year');

    await expect(within(dialog).queryByRole('combobox', { name: 'Quarter' })).toBeNull();
    // The lists of the selects are gone before the page is checked.
    await waitFor(() => expect(screen.queryAllByRole('listbox')).toHaveLength(0));
  },
};

// A Feature opened to be changed: the slug is locked, there is no stage to choose, and the
// target reads back as it was set, here a month of a year.
export const EditWithTarget: Story = {
  render: () => (
    <DialogStory
      feature={{ ...SSO, target: { period: '2027-03', stage: 'GA' } }}
    />
  ),
  play: async () => {
    const dialog = await dialogOf('Edit Feature');

    await expect(within(dialog).getByLabelText(/^Slug/)).toBeDisabled();
    await expect(within(dialog).getByLabelText(/^Slug/)).toHaveValue('single-sign-on');
    await expect(within(dialog).queryByRole('combobox', { name: 'Stage' })).toBeNull();
    await expect(
      within(dialog).getByRole('combobox', { name: 'Target stage' }),
    ).toHaveTextContent('Generally available');
    await expect(within(dialog).getByRole('combobox', { name: 'Unit' })).toHaveTextContent(
      'Month',
    );
    await expect(within(dialog).getByLabelText('Year')).toHaveValue('2027');
    await expect(within(dialog).getByRole('combobox', { name: 'Month' })).toHaveTextContent(
      'March',
    );
    await expect(
      within(dialog).getByRole('button', { name: 'Remove enterprise' }),
    ).toBeInTheDocument();
    await expect(
      within(dialog).getByRole('button', { name: 'Update Feature' }),
    ).toBeDisabled();
  },
};

// A slug that another Feature has is shown on the slug, in the console's words, and the form
// keeps what was typed.
export const SlugTaken: Story = {
  parameters: {
    msw: {
      handlers: [
        handleListFeatures(onePage(LIST_FEATURES)),
        handleCreateFeature(() =>
          HttpResponse.json(
            {
              code: 'CreateFeature.SlugConflict',
              detail: 'a Feature with slug "csv-export" already exists',
              status: 409,
            },
            { status: 409 },
          ),
        ),
      ],
    },
  },
  render: () => <DialogStory />,
  play: async () => {
    const dialog = await dialogOf('New Feature');

    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'CSV export');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create Feature' }));

    await expect(
      await within(dialog).findByText('Another feature already has this slug.'),
    ).toBeVisible();
    await expect(within(dialog).getByLabelText(/^Slug/)).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(within(dialog).getByLabelText(/^Name/)).toHaveValue('CSV export');
  },
};

// The slug "new" is the address of the page that creates a Feature: it would hide the Feature.
export const SlugReserved: Story = {
  render: () => <DialogStory />,
  play: async () => {
    const dialog = await dialogOf('New Feature');

    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'New');
    await userEvent.tab();
    await userEvent.tab();

    await expect(
      await within(dialog).findByText(
        '“new” is reserved: it is the address of the page that creates a feature.',
      ),
    ).toBeVisible();
    await expect(
      within(dialog).getByRole('button', { name: 'Create Feature' }),
    ).toBeDisabled();
  },
};
