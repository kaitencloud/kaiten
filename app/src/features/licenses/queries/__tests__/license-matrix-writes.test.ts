import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { updateLicenseEntitlementNotes } from '@/api-client';
import { zLicenseEntitlementNoteChanges } from '@/api-client/zod.gen';
import {
  MAX_NOTE_ENTRIES_PER_WRITE,
  writeMatrixNotes,
} from '../license-matrix-writes';

vi.mock('@/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api-client')>()),
  updateLicenseEntitlementNotes: vi.fn(async () => ({ data: [] })),
}));

const entriesOf = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    entitlementSlug: `entitlement-${index}`,
    note: 'a note',
    toDecide: false,
  }));

describe('writeMatrixNotes', () => {
  beforeEach(() => {
    vi.mocked(updateLicenseEntitlementNotes).mockClear();
  });

  it('lists no more entries in one write than the contract takes', () => {
    const changes = (count: number) =>
      zLicenseEntitlementNoteChanges.safeParse({ entries: entriesOf(count) });

    expect(changes(MAX_NOTE_ENTRIES_PER_WRITE).success).toBe(true);
    expect(changes(MAX_NOTE_ENTRIES_PER_WRITE + 1).success).toBe(false);
  });

  it('sends a version with fewer entries in one write', async () => {
    await writeMatrixNotes('pro-v2', entriesOf(3));

    expect(updateLicenseEntitlementNotes).toHaveBeenCalledTimes(1);
    expect(updateLicenseEntitlementNotes).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { entries: entriesOf(3) },
        path: { licenseSlug: 'pro-v2' },
      }),
    );
  });

  it('splits more entries into writes the contract takes, in order', async () => {
    const entries = entriesOf(2 * MAX_NOTE_ENTRIES_PER_WRITE + 1);

    await writeMatrixNotes('pro-v2', entries);

    const sent = vi
      .mocked(updateLicenseEntitlementNotes)
      .mock.calls.map(([options]) => options.body.entries);
    expect(sent.map((batch) => batch.length)).toEqual([
      MAX_NOTE_ENTRIES_PER_WRITE,
      MAX_NOTE_ENTRIES_PER_WRITE,
      1,
    ]);
    expect(sent.flat()).toEqual(entries);
  });

  it('sends nothing for no entries', async () => {
    await writeMatrixNotes('pro-v2', []);

    expect(updateLicenseEntitlementNotes).not.toHaveBeenCalled();
  });
});
