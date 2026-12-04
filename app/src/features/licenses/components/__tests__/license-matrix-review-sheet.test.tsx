import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { LicenseMatrixReview } from '../../hooks/use-license-matrix-review';
import type { MatrixSaveSnapshot } from '../../hooks/use-license-matrix-save';
import {
  planMatrixSave,
  touchedColumns,
} from '../../utils/license-matrix-save.utils';
import {
  catalogue,
  edit,
  grant,
  included,
  limit,
  notIncluded,
  version,
} from '../../utils/__tests__/license-matrix-save.fixtures';
import { LicenseMatrixReviewSheet } from '../matrix/license-matrix-review-sheet';

vi.mock('react-i18next', () => ({
  // Keys come back verbatim, followed by the values they are given.
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));

const REVIEW = 'Pages.Licenses.Matrix.Review';
const pro = version('pro', '1', 'PUBLISHED', [grant('seats', limit(50))]);
const proDraft = version('pro-v2', '2', 'DRAFT', [grant('seats', limit(60))]);

function snapshotOf(
  edits: Parameters<typeof touchedColumns>[0],
  draftSlug: string | undefined,
  fresh: MatrixSaveSnapshot['fresh'],
  conflicts: MatrixSaveSnapshot['conflicts'] = [],
): MatrixSaveSnapshot {
  return {
    conflicts,
    fresh,
    touches: touchedColumns(edits, new Map(), () => draftSlug),
  };
}

function renderSheet(snapshot: MatrixSaveSnapshot | 'reading') {
  const review: LicenseMatrixReview = {
    choices: new Map(),
    choose: vi.fn(),
    close: vi.fn(),
    confirm: vi.fn(async () => undefined),
    load: vi.fn(async () => undefined),
    open: vi.fn(),
    plans:
      snapshot === 'reading'
        ? []
        : planMatrixSave(snapshot.touches, snapshot.fresh, new Map(), {
            aiAvailable: true,
            catalogue,
          }),
    reload: vi.fn(async () => undefined),
    saving: false,
    state:
      snapshot === 'reading'
        ? { status: 'reading' }
        : { snapshot, status: 'ready' },
  };
  render(
    <LicenseMatrixReviewSheet
      nameOf={(slug) => `name:${slug}`}
      nextVersion={() => '3'}
      review={review}
    />,
  );
  return review;
}

const saveButton = () => screen.getByRole('button', { name: `${REVIEW}.save` });

describe('LicenseMatrixReviewSheet', () => {
  it('says it reads the licences again, and offers no save meanwhile', () => {
    renderSheet('reading');

    expect(screen.getByRole('status')).toHaveTextContent(`${REVIEW}.reading`);
    expect(saveButton()).toBeDisabled();
  });

  it('lists a published column licence by licence: where its changes go and each value before and after', async () => {
    const review = renderSheet(
      snapshotOf(
        [edit('pro', 'seats', limit(50), limit(80))],
        undefined,
        new Map([['pro', pro]]),
      ),
    );

    const section = screen.getByRole('region', { name: 'Pro' });
    expect(section).toHaveTextContent(
      `${REVIEW}.routeNew {"from":"1","to":"3"}`,
    );
    expect(section).toHaveTextContent(`${REVIEW}.noteNew {"from":"1"}`);
    const change = within(section).getByRole('listitem');
    expect(change).toHaveTextContent('name:seats');
    expect(change).toHaveTextContent(`${REVIEW}.change {"after":"80","before":"50"}`);

    await userEvent.click(saveButton());
    expect(review.confirm).toHaveBeenCalled();
  });

  it('asks whether to continue the family draft or start another', async () => {
    const review = renderSheet(
      snapshotOf(
        [edit('pro', 'seats', limit(50), limit(80))],
        'pro-v2',
        new Map([
          ['pro', pro],
          ['pro-v2', proDraft],
        ]),
      ),
    );

    const section = screen.getByRole('region', { name: 'Pro' });
    // Continuing is what it starts with: "before" is what the draft holds.
    expect(section).toHaveTextContent(
      `${REVIEW}.routeNew {"from":"1","to":"2"}`,
    );
    expect(within(section).getByRole('listitem')).toHaveTextContent(
      `${REVIEW}.change {"after":"80","before":"60"}`,
    );

    await userEvent.click(
      within(section).getByRole('button', {
        name: `${REVIEW}.choiceNew {"number":"1"}`,
      }),
    );
    expect(review.choose).toHaveBeenCalledWith('pro', { kind: 'new' });
  });

  it('lists the cells saved since the matrix read them, and offers to overwrite or reload', async () => {
    const changed = edit('pro', 'seats', limit(50), limit(80));
    const review = renderSheet(
      snapshotOf([changed], undefined, new Map([['pro', pro]]), [
        { edit: changed, now: limit(70) },
      ]),
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(`${REVIEW}.Conflicts.title`);
    expect(alert).toHaveTextContent('"name":"name:seats"');
    expect(alert).toHaveTextContent('"now":"70"');
    expect(
      screen.getByRole('button', { name: `${REVIEW}.overwrite` }),
    ).toBeEnabled();

    await userEvent.click(
      within(alert).getByRole('button', { name: `${REVIEW}.Conflicts.reload` }),
    );
    expect(review.reload).toHaveBeenCalled();
  });

  it('says why an archived column is not saved, and offers no save when nothing can be', () => {
    renderSheet(
      snapshotOf(
        [edit('legacy', 'sso', notIncluded, included)],
        undefined,
        new Map([['legacy', version('legacy', '1', 'ARCHIVED', [])]]),
      ),
    );

    expect(screen.getByRole('note')).toHaveTextContent(
      `${REVIEW}.Blocked.archived`,
    );
    expect(saveButton()).toBeDisabled();
  });
});
