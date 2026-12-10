import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Badge } from '@/components/ui/badge';
import { DetailCard } from '@/functionals/detail-card';
import { InlineDateRange } from '../inline-date-range';
import { InlineEditPopover } from '../inline-edit-popover';
import { InlineSelect } from '../inline-select';
import { InlineText } from '../inline-text';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const meta = {
  title: 'Functionals/InlineEdit',
  component: InlineEditPopover,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta<typeof InlineEditPopover>;

export default meta;
type Story = StoryObj<typeof meta>;

const CUSTOMERS = [
  { id: 'acme', name: 'Acme Corp' },
  { id: 'beta', name: 'Beta Industries' },
  { id: 'gamma', name: 'Gamma Labs' },
];
const STAGES = ['TRIAL', 'ACTIVE', 'AT_RISK', 'CHURNED'] as const;

// The story's own "API": a save that answers after a moment.
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 400));

function renderCustomer(id: string | null | undefined) {
  return CUSTOMERS.find((customer) => customer.id === id)?.name ?? '—';
}

function renderStage(stage: string | null | undefined) {
  return stage ? <Badge variant="secondary">{stage}</Badge> : '—';
}

function renderPeriod({ from, to }: { from: Date; to: Date }) {
  return `${from.toISOString().slice(0, 10)} → ${to.toISOString().slice(0, 10)}`;
}

function renderPlanLink(id: string | null | undefined) {
  return (
    <a
      href="#plan"
      className={cn(
        buttonVariants({ size: 'sm', variant: 'link' }),
        'h-auto px-0 font-medium',
      )}
    >
      {renderCustomer(id)}
    </a>
  );
}

function renderName(name: string) {
  return name;
}

function renderDescription(description: string) {
  return (
    <span className="font-normal text-muted-foreground">
      {description || 'Add a description'}
    </span>
  );
}

function EditableDetailsCard({ disabled = false }: { disabled?: boolean }) {
  const [name, setName] = useState('Acme Production');
  const [description, setDescription] = useState(
    'Primary production environment',
  );
  const [customer, setCustomer] = useState<string | null | undefined>('acme');
  const [stage, setStage] = useState<string | null | undefined>('ACTIVE');
  const [period, setPeriod] = useState({
    from: new Date('2026-03-01T00:00:00Z'),
    to: new Date('2027-03-01T00:00:00Z'),
  });

  return (
    <div className="max-w-md">
      <DetailCard>
        <DetailCard.Header>
          <DetailCard.Title>Instance details</DetailCard.Title>
        </DetailCard.Header>
        <DetailCard.Content>
          <DetailCard.Rows>
            <DetailCard.Row
              label="Name"
              value={
                <InlineText
                  disabled={disabled}
                  label="Edit name"
                  fieldLabel="Name"
                  value={name}
                  renderValue={renderName}
                  validate={(value) =>
                    value.length < 3 ? 'Use at least 3 characters.' : null
                  }
                  onSave={async (next) => {
                    await later();
                    setName(next);
                  }}
                />
              }
            />
            <DetailCard.Row
              align="start"
              label="Description"
              value={
                <InlineText
                  multiline
                  disabled={disabled}
                  label="Edit description"
                  fieldLabel="Description"
                  value={description}
                  renderValue={renderDescription}
                  onSave={async (next) => {
                    await later();
                    setDescription(next);
                  }}
                />
              }
            />
            <DetailCard.Row
              label="Customer"
              value={
                <InlineSelect
                  disabled={disabled}
                  label="Change customer"
                  fieldLabel="Customer"
                  searchPlaceholder="Search a customer"
                  value={customer}
                  options={CUSTOMERS}
                  getOptionValue={(option) => option.id}
                  getOptionLabel={(option) => option.name}
                  renderValue={renderCustomer}
                  onSave={async (next) => {
                    await later();
                    setCustomer(next);
                  }}
                />
              }
            />
            <DetailCard.Row
              label="Lifecycle stage"
              value={
                <InlineSelect
                  disabled={disabled}
                  label="Change lifecycle stage"
                  fieldLabel="Lifecycle stage"
                  value={stage}
                  options={STAGES}
                  getOptionValue={(option) => option}
                  getOptionLabel={(option) => option}
                  renderOption={renderStage}
                  renderValue={renderStage}
                  onSave={async (next) => {
                    await later();
                    setStage(next);
                  }}
                />
              }
            />
          </DetailCard.Rows>
          <DetailCard.Divider />
          <div className="group/detail-row space-y-1">
            <p className="text-xs text-muted-foreground">License period</p>
            <InlineDateRange
              disabled={disabled}
              align="start"
              iconPosition="end"
              showExtendShortcuts
              label="Change license period"
              fieldLabel="License period"
              startLabel="Start"
              endLabel="End"
              className="text-sm"
              value={period}
              renderValue={renderPeriod}
              onSave={async (next) => {
                await later();
                setPeriod(next);
              }}
            />
          </div>
        </DetailCard.Content>
      </DetailCard>
    </div>
  );
}

/** Every editor in the rows of a detail card: the card reads as it does read-only. */
export const InADetailCard: Story = {
  args: {} as never,
  render: () => <EditableDetailsCard />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);

    await userEvent.click(
      canvas.getByRole('button', {
        name: 'Acme Corp',
        description: 'Change customer',
      }),
    );
    await userEvent.click(
      await page.findByRole('option', { name: 'Beta Industries' }),
    );

    await waitFor(() =>
      expect(
        canvas.getByRole('button', {
          name: 'Beta Industries',
          description: 'Change customer',
        }),
      ).not.toHaveAttribute('aria-busy'),
    );
  },
};

/** A session that may not edit: the same card, as plain text. */
export const ReadOnly: Story = {
  args: {} as never,
  render: () => <EditableDetailsCard disabled />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText('Acme Corp')).toBeVisible();
    await expect(canvas.queryAllByRole('button')).toHaveLength(0);
  },
};

/** The value stays a link; the pencil beside it changes it. */
export const IconTrigger: Story = {
  args: {} as never,
  render: function IconTriggerStory() {
    const [plan, setPlan] = useState<string | null | undefined>('acme');

    return (
      <div className="max-w-md">
        <DetailCard>
          <DetailCard.Content>
            <DetailCard.Row
              label="Plan"
              value={
                <InlineSelect
                  variant="icon"
                  label="Change plan"
                  fieldLabel="Plan"
                  hint="The instance gets the entitlements of the new plan at once."
                  value={plan}
                  options={CUSTOMERS}
                  getOptionValue={(option) => option.id}
                  getOptionLabel={(option) => option.name}
                  renderValue={renderPlanLink}
                  onSave={async (next) => {
                    await later();
                    setPlan(next);
                  }}
                />
              }
            />
          </DetailCard.Content>
        </DetailCard>
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByRole('link', { name: 'Acme Corp' })).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Change plan' }),
    ).toBeInTheDocument();
  },
};
