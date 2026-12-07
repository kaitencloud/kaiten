import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { useCallback, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { LicenseMatrixView } from '../../hooks/use-license-matrix';
import type { LicenseMatrixBuffer } from '../../hooks/use-license-matrix-buffer';
import type { SetMatrixEditInput } from '../../store';
import type { MatrixColumn } from '../../utils/license-matrix-columns.utils';
import type { MatrixRowGroup } from '../../utils/license-matrix-rows.utils';
import { LicenseMatrix } from '../matrix/license-matrix';

// What an edit draws: the cell that reads it and the parts that count the
// buffer, never the matrix that holds the buffer nor its grid. The matrix's
// reads and the grid's rows are stood in for, and counted.

const renders = vi.hoisted(() => ({ groups: 0, matrix: 0 }));
const held = vi.hoisted(() => ({
  buffer: undefined as Pick<LicenseMatrixBuffer, 'actions'> | undefined,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en', resolvedLanguage: 'en' },
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));

vi.mock('@/domains/ai-credits', () => ({
  useAiAccess: () => ({ allows: () => false, available: false }),
}));

vi.mock('@/domains/billing', () => ({
  useBillingCapabilities: () => ({ isEnabled: false }),
  useCanPerform: () => true,
  useLicensesWithPrices: () => ({ data: [] }),
}));

// The guard's own state, without the router it watches.
vi.mock('@/hooks/use-dirty-guard', () => ({
  useDirtyGuard: () => {
    const [, setDirtyState] = useState(false);
    const setDirty = useCallback((value: boolean) => setDirtyState(value), []);
    return {
      asking: false,
      cancel: () => undefined,
      confirm: () => undefined,
      run: (action: () => void) => action(),
      setDirty,
    };
  },
}));

const COLUMN = {
  family: { key: 'pro', name: 'Pro', versions: [] },
  license: { id: 'license-pro', slug: 'pro', version: '1' },
} as unknown as MatrixColumn;
const GROUP = { key: 'quotas', rows: [] } as unknown as MatrixRowGroup;
const VIEW: LicenseMatrixView = {
  addonFailures: { families: [], retry: () => undefined },
  addons: undefined,
  columns: [COLUMN],
  context: { notes: new Map() } as unknown as LicenseMatrixView['context'],
  families: [COLUMN.family],
  groups: [GROUP],
  rowCount: 1,
  savedGroups: [GROUP],
};

vi.mock('../../hooks/use-license-matrix', () => ({
  useLicenseMatrix: (
    _search: unknown,
    buffer: Pick<LicenseMatrixBuffer, 'actions'>,
  ) => {
    renders.matrix += 1;
    held.buffer = buffer;
    return VIEW;
  },
}));

const SEARCH_ACTIONS = {
  closeNewLicense: () => undefined,
  openNewLicense: () => undefined,
  pickVersion: () => undefined,
  setDiff: () => undefined,
  setQuery: () => undefined,
  showNewFamily: () => undefined,
  showVersions: () => undefined,
  toggleAllVersions: () => undefined,
  toggleFamily: () => undefined,
};
vi.mock('../../hooks/use-license-matrix-search', () => ({
  useLicenseMatrixSearch: () => SEARCH_ACTIONS,
}));
vi.mock('../../hooks/use-license-matrix-save', () => ({
  useLicenseMatrixSave: () => ({ catalogue: new Map() }),
}));
vi.mock('../../hooks/use-license-matrix-review', () => ({
  useLicenseMatrixReview: () => ({ open: () => undefined, saving: false }),
}));

vi.mock('../matrix/license-matrix-group', () => ({
  LicenseMatrixGroup: () => {
    renders.groups += 1;
    return null;
  },
  matrixColumnKey: (column: MatrixColumn) => column.license.slug,
}));
vi.mock('../matrix/license-matrix-column-head', () => ({
  LicenseMatrixColumnHead: () => null,
}));
vi.mock('../matrix/license-matrix-review-sheet', () => ({
  LicenseMatrixReviewSheet: () => null,
}));
vi.mock('../matrix/license-matrix-addon-notice', () => ({
  LicenseMatrixAddonNotice: () => null,
}));
vi.mock('../matrix/license-matrix-toolbar', () => ({
  LicenseMatrixToolbar: ({ exportsSaved }: { exportsSaved: boolean }) =>
    exportsSaved ? <p>exports saved values</p> : null,
}));

const seatsOnPro = (limit: number): SetMatrixEditInput => ({
  destination: 'newDraft',
  entitlementSlug: 'seats',
  familyKey: 'pro',
  loaded: { kind: 'limit', limit: 50, overagePercent: 0, perResource: false },
  value: { kind: 'limit', limit, overagePercent: 0, perResource: false },
  versionSlug: 'pro',
});

function edit(input: SetMatrixEditInput) {
  act(() => held.buffer?.actions.setEdit(input));
}

describe('LicenseMatrix', () => {
  beforeEach(() => {
    renders.groups = 0;
    renders.matrix = 0;
  });

  it('draws the counts of an edit, and neither the matrix again after the first nor its grid', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LicenseMatrix search={{ view: 'matrix' }} />
      </QueryClientProvider>,
    );
    const drawn = { groups: renders.groups, matrix: renders.matrix };
    expect(drawn.groups).toBeGreaterThan(0);

    // The first edit draws the matrix for its guard (the buffer holds
    // something now, and the guard keeps that in its own state); the grid
    // stays.
    edit(seatsOnPro(80));
    expect(
      screen.getByText(/Pages.Licenses.Matrix.Changes.count \{"count":1\}/),
    ).toBeInTheDocument();
    expect(screen.getByText('exports saved values')).toBeInTheDocument();
    expect(renders.matrix).toBeLessThanOrEqual(drawn.matrix + 2);
    expect(renders.groups).toBe(drawn.groups);
    const afterFirst = renders.matrix;

    // Every edit after it draws the counts alone.
    edit({ ...seatsOnPro(90), entitlementSlug: 'exports' });
    edit(seatsOnPro(100));
    expect(
      screen.getByText(/Pages.Licenses.Matrix.Changes.count \{"count":2\}/),
    ).toBeInTheDocument();
    expect(renders.matrix).toBe(afterFirst);
    expect(renders.groups).toBe(drawn.groups);
  });
});
