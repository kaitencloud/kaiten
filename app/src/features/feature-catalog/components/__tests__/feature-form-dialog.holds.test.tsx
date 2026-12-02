import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleCreateFeature, handleUpdateFeature } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import {
  nameField,
  renderDialog,
  replace,
  sendButton,
  serveApi,
  STORED,
} from './feature-form-test-support';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

const overlay = () =>
  document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');

const CREATED = buildFeature({ name: 'Smart search', slug: 'smart-search' });

// Serves a write that waits to be answered, and answers it when told to.
function serveSlowWrite() {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  serveApi();
  server.use(
    handleCreateFeature(async () => {
      await answered;

      return HttpResponse.json(CREATED, { status: 201 });
    }),
    handleUpdateFeature(async () => {
      await answered;

      return HttpResponse.json({ ...STORED, name: 'Dark mode for teams' });
    }),
  );

  return answer;
}

type User = ReturnType<typeof userEvent.setup>;

async function sendCreation(user: User) {
  await user.type(nameField(), 'Smart search');
  await user.click(sendButton('Create Feature'));
}

async function sendUpdate(user: User) {
  await replace(user, nameField(), 'Dark mode for teams');
  await user.click(sendButton('Update Feature'));
}

async function tryEveryWayOut(user: User) {
  await user.keyboard('{Escape}');
  await user.click(overlay() as HTMLElement);
  await user.click(screen.getByRole('button', { name: 'Close' }));
}

describe('the dialog that creates a Feature while the request is out', () => {
  it('cannot be cancelled, and the Escape key, a click outside and its cross do not close it', async () => {
    const user = userEvent.setup();
    const answer = serveSlowWrite();
    const onOpenChange = vi.fn();
    const onSuccess = vi.fn();
    renderDialog({ onOpenChange, onSuccess });

    await sendCreation(user);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled(),
    );
    await tryEveryWayOut(user);

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'New Feature' })).toBeVisible();

    // Nothing was called off: the answer leads where a creation leads.
    await act(async () => answer());
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onSuccess.mock.calls[0]?.[0]).toMatchObject({ slug: 'smart-search' });
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('can be cancelled again once a refusal has come back', async () => {
    const user = userEvent.setup();
    serveApi();
    server.use(
      handleCreateFeature(() =>
        refusal(409, {
          code: 'CreateFeature.SlugConflict',
          detail: 'Another Feature has this slug',
        }),
      ),
    );
    const onOpenChange = vi.fn();
    renderDialog({ onOpenChange });

    await sendCreation(user);
    await screen.findByText('Another feature already has this slug.');

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('is cancelled by its button, by Escape and by its cross while nothing is out', async () => {
    const user = userEvent.setup();
    serveApi();
    const onOpenChange = vi.fn();
    renderDialog({ onOpenChange });

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(onOpenChange.mock.calls).toEqual([[false], [false], [false]]);
  });
});

describe('the dialog that changes a Feature while the request is out', () => {
  it('cannot be cancelled, and the Escape key, a click outside and its cross do not close it', async () => {
    const user = userEvent.setup();
    const answer = serveSlowWrite();
    const onOpenChange = vi.fn();
    const onSuccess = vi.fn();
    renderDialog({ feature: STORED, onOpenChange, onSuccess });

    await sendUpdate(user);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled(),
    );
    await tryEveryWayOut(user);

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Edit Feature' })).toBeVisible();

    await act(async () => answer());
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
