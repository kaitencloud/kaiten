import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithClient } from '@/test-fixtures/billing-test-support';
import type { DemoActivation } from '../demo-activation.api';
import { DEMO_DOCS_URL, DemoActivationCard } from './demo-activation-card';

const toast = vi.hoisted(() => ({ error: vi.fn() }));
const api = vi.hoisted(() => ({
  getDemoActivation: vi.fn(),
  createDemoActivation: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('../demo-activation.api', () => api);

const TEXT = 'Cloud.DemoActivation';
const create = () => screen.queryByRole('button', { name: `${TEXT}.create` });

function serve(activation: DemoActivation) {
  api.getDemoActivation.mockResolvedValue(activation);
}

beforeEach(() => {
  toast.error.mockReset();
  api.getDemoActivation.mockReset();
  api.createDemoActivation.mockReset();
});

describe('DemoActivationCard', () => {
  it('offers to create the demo organization, then says that it is being created', async () => {
    serve({ state: 'none' });
    api.createDemoActivation.mockResolvedValue({
      state: 'creating',
      name: 'Acme Demo',
    });
    renderWithClient(<DemoActivationCard />);

    await userEvent.click(
      await screen.findByRole('button', { name: `${TEXT}.create` }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      `${TEXT}.creating`,
    );
    expect(create()).toBeNull();
    expect(api.createDemoActivation).toHaveBeenCalledTimes(1);
  });

  it('reads again while it is being created, until it is there', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      serve({ state: 'creating', name: 'Acme Demo' });
      renderWithClient(<DemoActivationCard />);
      await screen.findByRole('status');

      serve({ state: 'ready', name: 'Acme Demo' });
      await vi.advanceTimersByTimeAsync(5000);
      expect(await screen.findByText('Acme Demo')).toBeVisible();
      const reads = api.getDemoActivation.mock.calls.length;
      await vi.advanceTimersByTimeAsync(20_000);
      expect(api.getDemoActivation).toHaveBeenCalledTimes(reads);
    } finally {
      vi.useRealTimers();
    }
  });

  it('names the one there is, says how to open it, and links to its documentation', async () => {
    serve({ state: 'ready', name: 'Acme Demo' });
    renderWithClient(<DemoActivationCard />);

    expect(await screen.findByText('Acme Demo')).toBeVisible();
    expect(screen.getByText(`${TEXT}.open`)).toBeVisible();
    expect(
      screen.getByRole('link', { name: `${TEXT}.docs` }),
    ).toHaveAttribute('href', DEMO_DOCS_URL);
    expect(create()).toBeNull();
  });

  it('does not send to the switcher for one on another deployment', async () => {
    serve({ state: 'ready', name: 'Acme Demo', elsewhere: true });
    renderWithClient(<DemoActivationCard />);

    expect(await screen.findByText(`${TEXT}.openElsewhere`)).toBeVisible();
    expect(screen.queryByText(`${TEXT}.open`)).toBeNull();
  });

  it('says that it failed and offers it again', async () => {
    serve({ state: 'none' });
    api.createDemoActivation.mockRejectedValue(new Error('unreachable'));
    renderWithClient(<DemoActivationCard />);

    await userEvent.click(
      await screen.findByRole('button', { name: `${TEXT}.create` }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(`${TEXT}.failed`),
    );
    expect(create()).toBeEnabled();
  });

  it.each([
    ['a demo organization', () => serve({ state: 'unavailable' })],
    [
      'a deployment that does not offer it',
      () => api.getDemoActivation.mockRejectedValue(new Error('404')),
    ],
  ])('renders nothing in %s', async (_, answer) => {
    answer();
    const { container } = renderWithClient(<DemoActivationCard />);

    await waitFor(() => expect(api.getDemoActivation).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
  });
});
