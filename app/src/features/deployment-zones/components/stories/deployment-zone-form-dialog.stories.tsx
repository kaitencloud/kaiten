import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { handleListDeploymentZones } from '@/api-client/msw.gen';
import { storyDeploymentZones } from '@/test-fixtures/storybook-fixtures';
import {
  metadataFieldsHandler,
  onePage,
} from '@/test-fixtures/storybook-handlers';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import {
  findVisibleByRole,
  findVisibleByText,
} from '@/test-fixtures/storybook-test-utils';
import { DeploymentZoneFormDialog } from '../deployment-zones/deployment-zone-form-dialog';

// --- Router Wrapper (needed for useRouteContext in form hook) ---

function FormWrapper() {
  return (
    <StorybookRouter>
      <div className="p-6">
        <DeploymentZoneFormDialog open onOpenChange={() => {}} />
      </div>
    </StorybookRouter>
  );
}

// --- Meta ---

const meta = {
  title: 'Features/Releases/DeploymentZoneFormDialog',
  component: DeploymentZoneFormDialog,
  parameters: {
    layout: 'fullscreen',
    msw: {
      handlers: [
        // The type field suggests the types the existing zones already use.
        handleListDeploymentZones(onePage(storyDeploymentZones)),
        // No metadata field declared: the dialog offers raw JSON for the
        // metadata instead of typed fields.
        metadataFieldsHandler(),
      ],
    },
  },
  tags: ['autodocs'],
} satisfies Meta<typeof DeploymentZoneFormDialog>;

export default meta;
type Story = StoryObj<typeof DeploymentZoneFormDialog>;

// --- Stories ---

export const Create: Story = {
  render: () => <FormWrapper />,
  parameters: {
    docs: {
      description: {
        story:
          'Create a new deployment zone with name, type, description and features fields.',
      },
    },
  },
  play: async () => {
    // Dialog renders in a portal under document.body.
    const dialog = await findVisibleByRole(document.body, 'dialog');
    const dialogScope = within(dialog);

    await expect(
      await findVisibleByText(dialog, 'Create Deployment Zone'),
    ).toBeVisible();

    const createButton = await dialogScope.findByRole('button', {
      name: 'Create',
    });
    const nameField = await dialogScope.findByLabelText('Name', {
      exact: true,
    });
    const descriptionField = await dialogScope.findByLabelText('Description', {
      exact: true,
    });

    await expect(createButton).toBeDisabled();

    await userEvent.type(nameField, 'Preview Cluster');
    await userEvent.type(descriptionField, 'Temporary validation environment');

    await expect(createButton).toBeEnabled();
  },
};

/**
 * JSON validation smoke: the features field surfaces a validation error
 * when fed malformed JSON.
 */
export const InteractiveJsonValidation: Story = {
  render: () => <FormWrapper />,
  parameters: {
    docs: {
      description: {
        story:
          'Interactive flow: typing malformed JSON into the features field surfaces "Invalid JSON format".',
      },
    },
  },
  play: async () => {
    const dialog = await findVisibleByRole(document.body, 'dialog');
    const dialogScope = within(dialog);
    // The typed-metadata work renamed the raw-JSON field's label from "Features" to
    // "Metadata". With no active schema declared, a new zone shows an empty
    // state that opens this raw-JSON textarea on demand.
    await userEvent.click(
      await dialogScope.findByRole('button', { name: 'Edit as JSON' }),
    );
    const metadata = await dialogScope.findByLabelText(/^Metadata/);

    metadata.focus();
    await userEvent.type(metadata, 'invalid json');

    await expect(
      await findVisibleByText(dialog, 'Invalid JSON format'),
    ).toBeVisible();
  },
};
