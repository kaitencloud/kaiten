import type { Meta, StoryObj } from '@storybook/react-vite';
import { Pencil, Trash2 } from 'lucide-react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { dataModelIcons } from '@/lib/data-model-icons';
import { Page } from '../page';
import { PageActionsMenu } from '../page-actions-menu';

const meta = {
  title: 'Functionals/Page/DetailPageHeader',
  component: Page.Header,
  parameters: {
    layout: 'padded',
  },
  tags: ['autodocs'],
} satisfies Meta<typeof Page.Header>;

export default meta;
type Story = StoryObj<typeof Page.Header>;

const InstanceIcon = dataModelIcons.instance;

export const Default: Story = {
  render: () => (
    <Page>
      <Page.Header>
        <Page.Leading>
          <Page.Icon>
            <InstanceIcon className="size-8 text-primary-subtle-foreground" />
          </Page.Icon>
          <Page.Heading>
            <Page.TitleRow>
              <Page.Title>Acme Corp - Production</Page.Title>
              <Badge variant="default">Active</Badge>
            </Page.TitleRow>
            <Page.Subtitle>Acme Corp · Enterprise Pro</Page.Subtitle>
          </Page.Heading>
        </Page.Leading>
        <Page.Actions>
          <Button variant="destructive" className="gap-2">
            <Trash2 className="size-4" />
            Delete
          </Button>
        </Page.Actions>
      </Page.Header>
      <Page.Divider />
    </Page>
  ),
};

// On a phone, the header's actions sit in a "⋯" menu (in the app, at the
// right of the top bar; here, without the shell, where it is put); from 768 px the buttons are back and the menu is gone. Delete
// asks first, in the menu's own confirmation.
export const ActionsInAMenuOnAPhone: Story = {
  globals: { viewport: { value: 'mobile2', isRotated: false } },
  render: () => (
    <Page>
      <Page.Header>
        <Page.Leading>
          <Page.Icon>
            <InstanceIcon className="size-8 text-primary-subtle-foreground" />
          </Page.Icon>
          <Page.Heading>
            <Page.TitleRow>
              <Page.Title>Acme Production</Page.Title>
              <Badge variant="default">Active</Badge>
              <PageActionsMenu
                actions={[
                  { id: 'edit', label: 'Edit', icon: Pencil, onSelect: () => {} },
                  {
                    id: 'delete',
                    label: 'Delete',
                    icon: Trash2,
                    destructive: true,
                    confirm: {
                      title: 'Delete this instance?',
                      description: 'This cannot be undone.',
                      cancelLabel: 'Cancel',
                      confirmLabel: 'Confirm',
                    },
                    onSelect: () => {},
                  },
                ]}
              />
            </Page.TitleRow>
            <Page.Subtitle>Acme Corp · Enterprise Pro</Page.Subtitle>
          </Page.Heading>
        </Page.Leading>
        <Page.Actions className="max-md:hidden">
          <Button variant="outline" className="gap-2">
            <Pencil className="size-4" />
            Edit
          </Button>
          <Button variant="destructive" className="gap-2">
            <Trash2 className="size-4" />
            Delete
          </Button>
        </Page.Actions>
      </Page.Header>
    </Page>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(document.body);

    await userEvent.click(canvas.getByRole('button', { name: 'Actions' }));
    const menu = within(await body.findByRole('menu'));
    await userEvent.click(menu.getByRole('menuitem', { name: 'Delete' }));

    const confirmation = await body.findByRole('alertdialog');
    await expect(confirmation).toHaveTextContent('Delete this instance?');
    await userEvent.click(
      within(confirmation).getByRole('button', { name: 'Cancel' }),
    );
    await waitFor(() => expect(body.queryByRole('alertdialog')).toBeNull());
  },
};
