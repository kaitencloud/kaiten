import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Entitlement } from '@/api-client';
import { toast } from 'sonner';
import {
  getLicenseEntitlementsQueryKey,
  getLicenseQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { readCurrentAiAccess, useAiAccess } from '@/domains/ai-credits';
import { useBillingCapabilities } from '@/domains/billing';
import { getApiErrorMessage } from '@/lib/errors';
import {
  entitlementsQueryOptions,
  invalidateLicenseLists,
  licensePricesQueryOptions,
} from '../queries';
import {
  createMatrixLicense,
  readMatrixVersion,
  writeMatrixGrant,
} from '../queries/license-matrix-writes';
import { type LicenseMatrixBufferStore, selectMatrixEdits } from '../store';
import {
  findMatrixConflicts,
  type MatrixConflict,
  matrixConflictKey,
} from '../utils/license-matrix-conflicts.utils';
import {
  type MatrixDraftChoice,
  type MatrixSaveTouch,
  type MatrixVersionState,
  planMatrixSave,
  touchedColumns,
  versionsToRead,
} from '../utils/license-matrix-save.utils';
import {
  getCopyFailure,
  getPriceCopyState,
} from '../utils/license-price-copy.utils';
import { copyConversionRules } from './copy-conversion-rules';
import {
  type MatrixSaveDeps,
  type MatrixSaveOutcome,
  runMatrixSave,
} from './license-matrix-save-runner';
import { useLicensePriceCopy } from './use-license-price-copy';

/** The versions a save touches, as they were just read, and what changed in them since. */
export type MatrixSaveSnapshot = {
  conflicts: MatrixConflict[];
  fresh: ReadonlyMap<string, MatrixVersionState>;
  touches: MatrixSaveTouch[];
};

export type MatrixDraftChoices = ReadonlyMap<string, MatrixDraftChoice>;

export type MatrixSaveResult =
  | { kind: 'conflicts'; snapshot: MatrixSaveSnapshot }
  | { kind: 'failed' }
  | { kind: 'saved' };

type UseLicenseMatrixSaveOptions = {
  buffer: LicenseMatrixBufferStore;
  /** The newest draft of a family, which a published column may continue. */
  draftOf: (familyKey: string) => string | undefined;
  /** Shows each version written in its family's column. */
  onWritten: (written: MatrixSaveOutcome['written']) => void;
};

/** What copies the prices (where billing is on) and the conversion rules (behind AI credits) of a base. */
function useBaseCopy() {
  const queryClient = useQueryClient();
  const access = useAiAccess();
  const { isEnabled: hasBilling } = useBillingCapabilities();
  const { copyPrices, fetchCopiablePrices } = useLicensePriceCopy();

  return useCallback(async (): Promise<MatrixSaveDeps['copy']> => {
    const rules =
      access.allows('listConversionRules') &&
      access.allows('createConversionRule') &&
      (await readCurrentAiAccess(queryClient).catch(() => false));
    if (!hasBilling && !rules) return undefined;

    return {
      check: async (baseSlug) => {
        if (hasBilling) await fetchCopiablePrices(baseSlug);
      },
      // From where a copy stopped: the prices the draft has a copy of, and the
      // rules it has, are not sent again.
      run: async (baseSlug, draftSlug) => {
        if (hasBilling) {
          const source = await fetchCopiablePrices(baseSlug);
          const target =
            (await queryClient.fetchQuery({
              ...licensePricesQueryOptions(draftSlug),
              staleTime: 0,
            })) ?? [];
          const { pending } = getPriceCopyState(source, target);
          if (pending.length > 0) {
            await copyPrices({
              existing: target,
              pending,
              targetSlug: draftSlug,
            });
          }
        }
        if (rules) {
          const results = await copyConversionRules(baseSlug, draftSlug, {
            skipCopied: true,
          });
          const failed = results.find((result) => result.error);
          if (failed) throw failed.error;
        }
      },
    };
  }, [access, copyPrices, fetchCopiablePrices, hasBilling, queryClient]);
}

/**
 * The review and the save of the matrix's buffer. `read` reads again every
 * version the save touches and lists what changed on the server since the
 * matrix loaded it; `plan` says what saving writes; `save` reads again, stops
 * on a change the person has not seen, and otherwise writes each column to
 * its target, then refreshes once.
 */
export function useLicenseMatrixSave({
  buffer,
  draftOf,
  onWritten,
}: UseLicenseMatrixSaveOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const access = useAiAccess();
  const { data: entitlementList } = useSuspenseQuery(entitlementsQueryOptions);
  const catalogue: ReadonlyMap<string, Entitlement> = useMemo(
    () =>
      new Map(
        (entitlementList?.items ?? []).map((item) => [item.slug ?? '', item]),
      ),
    [entitlementList],
  );
  const baseCopy = useBaseCopy();

  const read = useCallback(async (): Promise<MatrixSaveSnapshot> => {
    const state = buffer.store.state;
    const edits = selectMatrixEdits(state);
    const touches = touchedColumns(edits, state.copies, draftOf);
    const slugs = versionsToRead(touches);
    const versions = await Promise.all(slugs.map(readMatrixVersion));
    const fresh = new Map(
      versions.map((version, index) => [slugs[index] ?? '', version]),
    );
    const grants = new Map(
      [...fresh].map(([slug, version]) => [slug, version.grants]),
    );

    return {
      conflicts: findMatrixConflicts(edits, grants, catalogue),
      fresh,
      touches,
    };
  }, [buffer, catalogue, draftOf]);

  const plan = useCallback(
    (snapshot: MatrixSaveSnapshot, choices: MatrixDraftChoices) =>
      planMatrixSave(snapshot.touches, snapshot.fresh, choices, {
        aiAvailable: access.available,
        catalogue,
      }),
    [access.available, catalogue],
  );

  // One refresh, at the end: the lists and the matrix's document, and the
  // detail of each version written for whoever opens it next.
  const refresh = useCallback(
    async (written: MatrixSaveOutcome['written']) => {
      for (const { slug } of written) {
        const path = { licenseSlug: slug };
        void queryClient.invalidateQueries({
          queryKey: getLicenseQueryKey({ path }),
          refetchType: 'none',
        });
        void queryClient.invalidateQueries({
          queryKey: getLicenseEntitlementsQueryKey({ path }),
          refetchType: 'none',
        });
      }
      await invalidateLicenseLists(queryClient);
    },
    [queryClient],
  );

  const save = useCallback(
    async (
      choices: MatrixDraftChoices,
      acknowledged: ReadonlySet<string>,
    ): Promise<MatrixSaveResult> => {
      const snapshot = await read();
      if (
        snapshot.conflicts.some(
          (conflict) => !acknowledged.has(matrixConflictKey(conflict)),
        )
      ) {
        return { kind: 'conflicts', snapshot };
      }
      const outcome = await runMatrixSave(plan(snapshot, choices), {
        actions: buffer.actions,
        catalogue,
        copy: await baseCopy(),
        createLicense: createMatrixLicense,
        writeGrant: writeMatrixGrant,
      });
      onWritten(outcome.written);
      await refresh(outcome.written);

      if (outcome.failure) {
        toast.error(
          t('Pages.Licenses.Matrix.Save.failed', {
            name: outcome.failure.plan.source.name,
            reason: getApiErrorMessage(getCopyFailure(outcome.failure.error)),
          }),
        );
        return { kind: 'failed' };
      }
      toast.success(
        t('Pages.Licenses.Matrix.Save.saved', {
          count: outcome.written.length,
        }),
      );
      return { kind: 'saved' };
    },
    [baseCopy, buffer, catalogue, onWritten, plan, read, refresh, t],
  );

  return { catalogue, plan, read, save };
}

export type LicenseMatrixSave = ReturnType<typeof useLicenseMatrixSave>;
