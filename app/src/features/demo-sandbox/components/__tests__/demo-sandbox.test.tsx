import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { refusal, renderWithClient } from '@/test-fixtures/billing-test-support';
import type { DemoStatus } from '../../types';
import { DemoBanner } from '../demo-banner';
import { DemoSettingsCard } from '../demo-settings-card';

const toast = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
// The banner's only use of the router is a link to Settings.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...props }: { to: string; children?: React.ReactNode }) => (
    <a href={to} {...props}>{children}</a>
  ),
}));

const CARD = 'Pages.Settings.Demo';
const BANNER = 'Features.DemoSandbox.Banner';

const EMPTY: DemoStatus = { is_demo: true, seeded: false, seeding: false, resettable: false };
const SEEDED: DemoStatus = { ...EMPTY, seeded: true, resettable: true };
const SEED_FAILED: DemoStatus = {
  ...EMPTY,
  resettable: true,
  failure: { operation: 'seed', reason: 'limit_reached' },
};

/** The service: the status it answers, and the runs it was asked to start. */
function serve(status: DemoStatus) {
  const service = { status, started: [] as string[], statusReads: 0 };
  server.use(
    http.get('*/demo/status', () => {
      service.statusReads += 1;
      return HttpResponse.json(service.status);
    }),
    http.post('*/demo/seed', () => {
      service.started.push('seed');
      service.status = { ...EMPTY, seeding: true, operation: 'seed' };
      return HttpResponse.json({ status: 'seeding' }, { status: 202 });
    }),
    http.post('*/demo/reset', () => {
      service.started.push('reset');
      service.status = { ...EMPTY, resettable: true, seeding: true, operation: 'reset' };
      return HttpResponse.json({ status: 'resetting' }, { status: 202 });
    }),
  );
  return service;
}

const button = (name: string) => screen.queryByRole('button', { name });

beforeEach(() => {
  for (const show of Object.values(toast)) show.mockReset();
});

describe('DemoSettingsCard', () => {
  it('offers only the seed when there is nothing', async () => {
    const service = serve(EMPTY);
    renderWithClient(<DemoSettingsCard />);

    await userEvent.click(await screen.findByRole('button', { name: `${CARD}.seedButton` }));
    expect(await screen.findByText(`${CARD}.seedingProgress`)).toBeVisible();
    expect(button(`${CARD}.seedButton`)).toBeDisabled();
    expect(button(`${CARD}.resetButton`)).toBeNull();
    expect(service.started).toEqual(['seed']);
  });

  it('offers only the reset once seeded, says what it does, and shows it as a removal', async () => {
    const service = serve(SEEDED);
    renderWithClient(<DemoSettingsCard />);

    await userEvent.click(await screen.findByRole('button', { name: `${CARD}.resetButton` }));
    expect(button(`${CARD}.seedButton`)).toBeNull();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(`${CARD}.ResetDialog.description`);
    expect(service.started).toEqual([]);

    await userEvent.click(within(dialog).getByRole('button', { name: `${CARD}.ResetDialog.confirmButton` }));
    expect(await screen.findByText(`${CARD}.resettingProgress`)).toBeVisible();
    expect(screen.queryByText(`${CARD}.seedingProgress`)).toBeNull();
    expect(service.started).toEqual(['reset']);
  });

  it('says that the last seed failed and why, and offers both ways out', async () => {
    const service = serve(SEED_FAILED);
    renderWithClient(<DemoSettingsCard />);

    const failure = await screen.findByRole('status');
    expect(failure).toHaveTextContent(`${CARD}.Failure.seed`);
    expect(failure).toHaveTextContent('Features.DemoSandbox.FailureReasons.limit_reached');
    expect(failure).toHaveTextContent(`${CARD}.Failure.recovery`);
    expect(button(`${CARD}.resetButton`)).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: `${CARD}.seedAgainButton` }));
    expect(await screen.findByText(`${CARD}.seedingProgress`)).toBeVisible();
    expect(screen.queryByRole('status')).toBeNull();
    expect(service.started).toEqual(['seed']);
  });

  it('says that demo data was deleted and what it changed, and offers both ways out', async () => {
    const service = serve({ ...EMPTY, resettable: true, data_removed: true });
    renderWithClient(<DemoSettingsCard />);

    const notice = await screen.findByRole('status');
    expect(notice).toHaveTextContent(`${CARD}.DataRemoved.message`);
    expect(notice).toHaveTextContent(`${CARD}.DataRemoved.recovery`);
    expect(button(`${CARD}.resetButton`)).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: `${CARD}.seedAgainButton` }));
    expect(await screen.findByText(`${CARD}.seedingProgress`)).toBeVisible();
    expect(screen.queryByRole('status')).toBeNull();
    expect(service.started).toEqual(['seed']);
  });

  it('offers no reset after a seed that failed before creating anything', async () => {
    serve({ ...SEED_FAILED, resettable: false, failure: { operation: 'seed', reason: 'forbidden' } });
    renderWithClient(<DemoSettingsCard />);

    expect(await screen.findByRole('status')).not.toHaveTextContent('recovery');
    expect(button(`${CARD}.seedAgainButton`)).toBeEnabled();
    expect(button(`${CARD}.resetButton`)).toBeNull();
  });

  it('shows a reset that failed, and a reason it does not know as an unexpected error', async () => {
    serve({ ...SEED_FAILED, failure: { operation: 'reset', reason: 'constructor' } });
    renderWithClient(<DemoSettingsCard />);

    const failure = await screen.findByRole('status');
    expect(failure).toHaveTextContent(`${CARD}.Failure.reset`);
    expect(failure).toHaveTextContent('Features.DemoSandbox.FailureReasons.unknown');
  });

  it('reads the status of a service without the newer fields', async () => {
    serve({ is_demo: true, seeded: true, seeding: false });
    renderWithClient(<DemoSettingsCard />);

    expect(await screen.findByRole('button', { name: `${CARD}.resetButton` })).toBeEnabled();
    expect(button(`${CARD}.seedButton`)).toBeNull();
  });

  it.each([
    ['Demo.SeedAlreadyRunning', 409, 'info', 'alreadyRunning'],
    ['Demo.AlreadySeeded', 409, 'info', 'alreadySeeded'],
    ['Demo.SeedForbidden', 403, 'error', 'seedForbidden'],
    ['Demo.NotDemoInstance', 403, 'error', 'notSandbox'],
  ] as const)('says what %s means and reads the status again', async (code, status, tone, message) => {
    const service = serve(EMPTY);
    server.use(http.post('*/demo/seed', () => refusal(status, { code, detail: 'the API wording' })));
    renderWithClient(<DemoSettingsCard />);

    await userEvent.click(await screen.findByRole('button', { name: `${CARD}.seedButton` }));
    await waitFor(() => expect(toast[tone]).toHaveBeenCalledWith(`Features.DemoSandbox.Toasts.${message}`));
    await waitFor(() => expect(service.statusReads).toBe(2));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    ['Demo.ResetAlreadyRunning', 409, 'info', 'alreadyRunning'],
    ['Demo.NotSeeded', 409, 'info', 'nothingToReset'],
    ['Demo.ResetForbidden', 403, 'error', 'resetForbidden'],
  ] as const)('says what %s means', async (code, status, tone, message) => {
    serve(SEEDED);
    server.use(http.post('*/demo/reset', () => refusal(status, { code, detail: 'the API wording' })));
    renderWithClient(<DemoSettingsCard />);

    await userEvent.click(await screen.findByRole('button', { name: `${CARD}.resetButton` }));
    await userEvent.click(await screen.findByRole('button', { name: `${CARD}.ResetDialog.confirmButton` }));
    await waitFor(() => expect(toast[tone]).toHaveBeenCalledWith(`Features.DemoSandbox.Toasts.${message}`));
  });

  it('shows any other refusal in the words of the API', async () => {
    serve(EMPTY);
    server.use(http.post('*/demo/seed', () => refusal(500, { code: 'Demo.SeedUnavailable', detail: 'failed to start seed run' })));
    renderWithClient(<DemoSettingsCard />);

    await userEvent.click(await screen.findByRole('button', { name: `${CARD}.seedButton` }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('failed to start seed run'));
  });
});

describe('DemoBanner', () => {
  it('offers the seed when there is nothing', async () => {
    serve(EMPTY);
    renderWithClient(<DemoBanner />);

    await userEvent.click(await screen.findByRole('button', { name: `${BANNER}.seedButton` }));
    expect(await screen.findByText(`${BANNER}.seedingProgress`)).toBeVisible();
  });

  it('seeds without a click at the first opening of a demo that was asked for, once', async () => {
    const service = serve({ ...EMPTY, seed_on_open: true });
    const { rerender } = renderWithClient(<DemoBanner />);

    expect(await screen.findByText(`${BANNER}.seedingProgress`)).toBeVisible();
    await waitFor(() => expect(service.statusReads).toBe(2));
    rerender(<DemoBanner />);
    expect(service.started).toEqual(['seed']);
  });

  it('does not seed by itself again after a failure', async () => {
    const service = serve(SEED_FAILED);
    renderWithClient(<DemoBanner />);

    expect(await screen.findByText(`${BANNER}.seedFailed`)).toBeVisible();
    expect(service.started).toEqual([]);
  });

  it('says why the person who opens it cannot seed, and does not insist', async () => {
    const service = serve({ ...EMPTY, seed_on_open: true });
    let asked = 0;
    server.use(
      http.post('*/demo/seed', () => {
        asked += 1;
        return refusal(403, { code: 'Demo.SeedForbidden', detail: 'the API wording' });
      }),
    );
    renderWithClient(<DemoBanner />);

    expect(await screen.findByText('Features.DemoSandbox.Toasts.seedForbidden')).toBeVisible();
    await waitFor(() => expect(service.statusReads).toBe(2));
    expect(asked).toBe(1);
  });

  it('names a reset in progress for what it is', async () => {
    serve({ ...EMPTY, resettable: true, seeding: true, operation: 'reset' });
    renderWithClient(<DemoBanner />);

    expect(await screen.findByText(`${BANNER}.resettingProgress`)).toBeVisible();
    expect(screen.queryByText(`${BANNER}.seedingProgress`)).toBeNull();
  });

  it('says that the last run failed and sends to Settings, with no seed button', async () => {
    serve(SEED_FAILED);
    renderWithClient(<DemoBanner />);

    expect(await screen.findByText(`${BANNER}.seedFailed`)).toBeVisible();
    expect(screen.getByRole('link', { name: `${BANNER}.manageLink` })).toHaveAttribute('href', '/settings');
    expect(button(`${BANNER}.seedButton`)).toBeNull();
  });

  it('says that demo data was deleted and sends to Settings', async () => {
    serve({ ...EMPTY, resettable: true, data_removed: true });
    renderWithClient(<DemoBanner />);

    expect(await screen.findByText(`${BANNER}.dataRemoved`)).toBeVisible();
    expect(screen.getByRole('link', { name: `${BANNER}.manageLink` })).toHaveAttribute('href', '/settings');
    expect(button(`${BANNER}.seedButton`)).toBeNull();
  });

  it('renders nothing for an organization that is not a sandbox', async () => {
    const service = serve({ is_demo: false, seeded: false, seeding: false });
    const { container } = renderWithClient(<DemoBanner />);

    await waitFor(() => expect(service.statusReads).toBe(1));
    expect(container).toBeEmptyDOMElement();
  });
});
