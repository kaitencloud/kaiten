import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { UnlinkLinkDialog } from '..';

// The confirmation that ends a link, while its request is out. What it says of a refusal and where
// the focus goes are read through the cards of the three pages that hold it.

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

const TEXTS = {
  confirm: 'Unlink',
  description: 'The link ends.',
  title: 'Unlink Checkout gate?',
  unlinked: 'Unlinked from Checkout gate',
};

const NOT_LINKED = {
  code: 'UnlinkFeatureFromFlag.NotLinked',
  detail: 'Feature flag "checkout-gate" is not linked',
  status: 404,
};

function renderDialog() {
  let refuse: (error: unknown) => void = () => undefined;
  let accept: () => void = () => undefined;
  const unlink = vi.fn(
    () =>
      new Promise<void>((resolve, reject) => {
        accept = resolve;
        refuse = reject;
      }),
  );
  const onClose = vi.fn();
  const view = renderWithClient(
    <UnlinkLinkDialog
      focusAfterUnlink={() => null}
      onClose={onClose}
      texts={TEXTS}
      unlink={unlink}
    />,
  );

  return {
    ...view,
    accept: () => act(async () => accept()),
    onClose,
    refuse: (error: unknown) => act(async () => refuse(error)),
    unlink,
  };
}

const confirm = () => screen.getByRole('button', { name: 'Unlink' });
const cancel = () => screen.getByRole('button', { name: 'Cancel' });

describe('the confirmation that unlinks, while its request is out', () => {
  it('is closed neither by Cancel nor by Escape, and keeps the focus on the button pressed', async () => {
    const user = userEvent.setup();
    const { accept, onClose, unlink } = renderDialog();

    await user.click(confirm());

    expect(confirm()).toHaveAttribute('aria-disabled', 'true');
    expect(confirm()).toHaveFocus();
    expect(cancel()).toBeDisabled();
    await user.keyboard('{Escape}');
    await user.click(cancel());
    await user.click(confirm());
    expect(onClose).not.toHaveBeenCalled();
    expect(unlink).toHaveBeenCalledTimes(1);

    await accept();

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith(TEXTS.unlinked);
  });

  it('shows the refusal that comes, and can be closed then', async () => {
    const user = userEvent.setup();
    const { onClose, refuse } = renderDialog();
    await user.click(confirm());
    await user.keyboard('{Escape}');

    await refuse(NOT_LINKED);

    expect(
      await screen.findByText('This flag is no longer linked to this feature.'),
    ).toBeVisible();
    expect(toast.error).not.toHaveBeenCalled();
    expect(cancel()).toBeEnabled();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('tells by a toast of a refusal that comes once the page has taken it away', async () => {
    const user = userEvent.setup();
    const { refuse, rerender } = renderDialog();
    await user.click(confirm());

    rerender(<></>);
    await refuse(NOT_LINKED);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'This flag is no longer linked to this feature.',
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });
});
