import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { ExportLineReportsButton } from '../export-line-reports-button';

const download = vi.hoisted(() => vi.fn<() => Promise<void>>());

vi.mock('../../../queries', () => ({ downloadLineReports: download }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

describe('the export of the reports of a line', () => {
  it('asks for one file for two presses in the same task, and for another once it came', async () => {
    let answer!: () => void;
    download.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ExportLineReportsButton invoiceId="inv-1" lineId="line-1" lineSeq={2} />
      </QueryClientProvider>,
    );
    const button = screen.getByRole('button');

    act(() => {
      button.click();
      button.click();
    });

    await waitFor(() => expect(button).toBeDisabled());
    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith('inv-1', 'line-1', 2);

    act(() => answer());
    await waitFor(() => expect(button).toBeEnabled());
    act(() => button.click());

    await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
  });
});
