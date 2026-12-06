import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { TargetingRuleIssue, Variant } from '@/api-client';
import {
  handleGetTargetingContext,
  handleLintTargetingRule,
} from '@/api-client/msw.gen';
import type { Targeting } from '../../types';
import { TargetingFormDialog } from '../targeting-form-dialog';

const FORM = 'Features.Targeting.BasicForm';

const variants: Variant[] = [
  { name: 'on', description: 'Enabled', value: true },
  { name: 'off', description: 'Disabled', value: false },
];

const existing: Targeting = {
  type: 'basic',
  name: 'Big accounts',
  rule: '__kaiten.entitlements.seats.remaining > 0',
  variant: 'on',
};

/** What the lint was asked about, in order. */
let linted: string[];
/** What the lint answers: the issues of a rule, as the server words them. */
let issuesOf: (rule: string) => TargetingRuleIssue[];

beforeEach(() => {
  linted = [];
  issuesOf = () => [];
  server.use(
    handleGetTargetingContext({ body: { roots: [] } }),
    handleLintTargetingRule(async ({ request }) => {
      const { rule } = (await request.json()) as { rule: string };
      linted.push(rule);

      return HttpResponse.json({ issues: issuesOf(rule) });
    }),
  );
});

function renderEditDialog(targeting: Targeting = existing) {
  const onSubmit = vi.fn();
  const onOpenChange = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <TargetingFormDialog
        mode="edit"
        onOpenChange={onOpenChange}
        onSubmit={onSubmit}
        open
        targeting={targeting}
        variants={variants}
      />
    </QueryClientProvider>,
  );

  return { onOpenChange, onSubmit };
}

/** Renames the rule, the one change that leaves its CEL as it was. */
async function rename(user: ReturnType<typeof userEvent.setup>, name: string) {
  const field = await screen.findByLabelText(new RegExp(`^${FORM}.name`));
  await user.clear(field);
  await user.type(field, name);
}

const save = () => screen.getByRole('button', { name: 'Common.save' });

describe('saving a rule the server lint accepts', () => {
  it('hands the edited rule over and closes the dialog', async () => {
    const user = userEvent.setup();
    const { onOpenChange, onSubmit } = renderEditDialog();

    await rename(user, 'Accounts with seats left');
    await waitFor(() => expect(save()).toBeEnabled());
    await user.click(save());

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      ...existing,
      name: 'Accounts with seats left',
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    // The rule is checked as the save is made, not only as it is typed.
    expect(linted).toContain(existing.rule);
  });

  it('keeps Save disabled until something changed', async () => {
    renderEditDialog();

    await screen.findByLabelText(new RegExp(`^${FORM}.name`));

    expect(save()).toBeDisabled();
  });
});

describe('saving a rule the server lint refuses', () => {
  const issue: TargetingRuleIssue = {
    column: 14,
    line: 1,
    message: 'unknown entitlement "seatz"',
  };

  it('does not hand it over, does not close the dialog, and shows the lint\'s words', async () => {
    issuesOf = () => [issue];
    const user = userEvent.setup();
    const { onOpenChange, onSubmit } = renderEditDialog({
      ...existing,
      rule: '__kaiten.entitlements.seatz.remaining > 0',
    });

    await rename(user, 'Renamed');
    await waitFor(() => expect(save()).toBeEnabled());
    await user.click(save());

    // The count of issues stands where the verdict does, and opens the list.
    await user.click(
      await screen.findByRole('button', { name: 'Functionals.CelEditor.issueCount' }),
    );
    expect(await screen.findByText(issue.message)).toBeVisible();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(save()).toBeDisabled();
  });
});

describe('saving a rule when the lint cannot be reached', () => {
  // Deliberate for now: the server checks the rule again when the flag is
  // written, so "could not check" does not block the save.
  it('hands it over all the same', async () => {
    server.use(handleLintTargetingRule(() => HttpResponse.error()));
    const user = userEvent.setup();
    const { onSubmit } = renderEditDialog();

    await rename(user, 'Renamed');
    await waitFor(() => expect(save()).toBeEnabled());
    await user.click(save());

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  });
});

describe('creating a rule', () => {
  it('asks for what the type needs before Save can be pressed', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TargetingFormDialog
          onOpenChange={vi.fn()}
          onSubmit={onSubmit}
          open
          variants={variants}
        />
      </QueryClientProvider>,
    );

    await user.type(await screen.findByLabelText(new RegExp(`^${FORM}.name`)), 'Beta');

    // A name alone is not a rule: there is no CEL and no variant yet.
    expect(save()).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
