import type { TFunction } from 'i18next';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { MatrixColumnPlan } from '../../utils/license-matrix-save.utils';
import { MatrixVersionNotDraftError } from '../license-matrix-save-runner';
import { announceMatrixSave } from '../use-license-matrix-save';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

// Keys come back verbatim, followed by the values they are given.
const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as TFunction;

const written = (slug: string) => ({
  familyKey: 'family-pro',
  slug,
  sourceSlug: 'pro',
});

describe('announceMatrixSave', () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
  });

  it('says on how many drafts a save wrote', () => {
    expect(
      announceMatrixSave({ written: [written('pro-v2'), written('starter-v3')] }, t),
    ).toEqual({ kind: 'saved' });
    expect(toast.success).toHaveBeenCalledWith(
      'Pages.Licenses.Matrix.Save.saved {"count":2}',
    );
  });

  it('says nothing of a save that wrote nothing, as its edits changed nothing', () => {
    expect(announceMatrixSave({ written: [] }, t)).toEqual({ kind: 'saved' });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says where a save stopped, and not that it saved', () => {
    const plan = { source: { name: 'Pro' } } as MatrixColumnPlan;
    expect(
      announceMatrixSave(
        { failure: { error: new Error('refused'), plan }, written: [] },
        t,
      ),
    ).toEqual({ kind: 'failed' });
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining('Pages.Licenses.Matrix.Save.failed'),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('says a draft was published meanwhile, and that saving again makes a new one', () => {
    const plan = { source: { name: 'Pro' } } as MatrixColumnPlan;
    announceMatrixSave(
      {
        failure: { error: new MatrixVersionNotDraftError('2'), plan },
        written: [],
      },
      t,
    );
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining('Pages.Licenses.Matrix.Save.notDraft {\\"number\\":\\"2\\"}'),
    );
  });
});
