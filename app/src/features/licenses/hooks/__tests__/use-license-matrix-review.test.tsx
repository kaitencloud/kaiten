import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { createLicenseMatrixBufferStore } from '../../store';
import {
  limit,
  notIncluded,
} from '../../utils/__tests__/license-matrix-save.fixtures';
import { useLicenseMatrixReview } from '../use-license-matrix-review';
import type {
  LicenseMatrixSave,
  MatrixSaveSnapshot,
} from '../use-license-matrix-save';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const unmarked = { note: '', toDecide: false };
const marked = { note: '', toDecide: true };

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  );
}

describe('useLicenseMatrixReview', () => {
  it('drops on Reload the mark that would remove a grant saved since on the continued draft', async () => {
    // Seats marked "to decide" on the published Pro v1, which continues the
    // draft v2. Another session granted Seats 70 on v2 since the review.
    const buffer = createLicenseMatrixBufferStore();
    buffer.actions.setNote({
      entitlementSlug: 'seats',
      familyKey: 'pro',
      loaded: unmarked,
      value: marked,
      versionSlug: 'pro',
    });
    const markEdit = buffer.store.state.notes.get('pro')?.get('seats');
    expect(markEdit).toBeDefined();
    const conflicted: MatrixSaveSnapshot = {
      conflicts: [
        {
          edit: {
            after: notIncluded,
            before: notIncluded,
            destination: 'version',
            entitlementSlug: 'seats',
            familyKey: 'pro',
            versionSlug: 'pro-v2',
          },
          marks: [markEdit!],
          now: limit(70),
        },
      ],
      fresh: new Map(),
      meteredBy: undefined,
      noteConflicts: [],
      touches: [],
    };
    const save = {
      plan: () => [],
      read: vi.fn(async () => conflicted),
    } as unknown as LicenseMatrixSave;

    const { result } = renderHook(() => useLicenseMatrixReview(save, buffer), {
      wrapper,
    });
    act(() => result.current.open());
    await waitFor(() => expect(result.current.state.status).toBe('ready'));

    await act(() => result.current.reload());

    // The mark goes, so the next save keeps their grant; nothing is left.
    expect(buffer.store.state.notes.size).toBe(0);
    expect(result.current.state.status).toBe('closed');
  });
});
