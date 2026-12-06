import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Entitlement, License } from '@/api-client';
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
  type MatrixSaveSnapshot,
  readMatrixSnapshot,
  readMeteredEntitlements,
} from '../queries/license-matrix-snapshot';
import {
  createMatrixLicense,
  isMatrixDraft,
  writeMatrixGrant,
  writeMatrixNotes,
} from '../queries/license-matrix-writes';
import {
  type LicenseMatrixBufferStore,
  selectMatrixEdits,
  selectMatrixNoteEdits,
} from '../store';
import {
  findMovedColumns,
  findPlanConflicts,
  matrixConflictKey,
  matrixNoteConflictKey,
  uniqueConflicts,
} from '../utils/license-matrix-conflicts.utils';
import { describeNoteRefusal } from '../utils/license-note-refusals.utils';
import {
  type MatrixColumnPlan,
  type MatrixDraftChoice,
  planMatrixSave,
} from '../utils/license-matrix-save.utils';
import {
  getCopyFailure,
  getPriceCopyState,
} from '../utils/license-price-copy.utils';
import { copyConversionRules } from './copy-conversion-rules';
import { matrixBaseCopy } from './matrix-base-copy';
import {
  type MatrixSaveDeps,
  type MatrixSaveOutcome,
  MatrixVersionNotDraftError,
  runMatrixSave,
} from './license-matrix-save-runner';
import { useLicensePriceCopy } from './use-license-price-copy';

export type { MatrixSaveSnapshot } from '../queries/license-matrix-snapshot';

export type MatrixDraftChoices = ReadonlyMap<string, MatrixDraftChoice>;

export type MatrixSaveResult =
  | { kind: 'conflicts'; snapshot: MatrixSaveSnapshot }
  | { kind: 'failed' }
  /** A column's changes would go elsewhere than the review showed: nothing was written. */
  | { kind: 'moved'; snapshot: MatrixSaveSnapshot }
  | { kind: 'saved' };

type UseLicenseMatrixSaveOptions = {
  buffer: LicenseMatrixBufferStore;
  /** The newest draft of a family, which a published column may continue. */
  draftOf: (familyKey: string) => string | undefined;
  /** A version as the matrix loaded it. */
  loaded: (licenseSlug: string) => License | undefined;
  /** Shows each version written in its family's column. */
  onWritten: (written: MatrixSaveOutcome['written']) => void;
};

/** What copies the prices (where billing is on) and the conversion rules (behind AI credits) of a base. */
function useBaseCopy() {
  const queryClient = useQueryClient();
  const access = useAiAccess();
  const { isEnabled: hasBilling } = useBillingCapabilities();
  const { copyPrices, fetchCopiablePrices } = useLicensePriceCopy();

  return useCallback(
    (): MatrixSaveDeps['copy'] =>
      matrixBaseCopy({
        hasBilling,
        mayCopyRules:
          access.allows('listConversionRules') &&
          access.allows('createConversionRule'),
        readAiAccess: () => readCurrentAiAccess(queryClient),
        checkPrices: async (baseSlug) => {
          await fetchCopiablePrices(baseSlug);
        },
        // The prices the draft has a copy of, and the rules it has, are not
        // sent again.
        copyPrices: async (baseSlug, draftSlug) => {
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
        },
        copyRules: async (baseSlug, draftSlug) => {
          const results = await copyConversionRules(baseSlug, draftSlug, {
            skipCopied: true,
          });
          const failed = results.find((result) => result.error);
          if (failed) throw failed.error;
        },
      }),
    [access, copyPrices, fetchCopiablePrices, hasBilling, queryClient],
  );
}

/**
 * One refresh, at the end of a save: the lists and the matrix's document, and
 * the detail of each version written for whoever opens it next.
 */
function useMatrixSaveRefresh() {
  const queryClient = useQueryClient();

  return useCallback(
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
}

/** Why a save stopped, in the console's words where it has them. */
function failureReason(
  error: unknown,
  t: TFunction,
  nameOf: (entitlementSlug: string) => string,
) {
  if (error instanceof MatrixVersionNotDraftError) {
    return t('Pages.Licenses.Matrix.Save.notDraft', { number: error.version });
  }
  return describeNoteRefusal(error, t, nameOf) ?? getApiErrorMessage(error);
}

/**
 * Says how a save ended: where it stopped, or on how many drafts it wrote, or
 * that it wrote notes only. A save that wrote nothing says nothing, as the
 * runner drops the edits that change nothing without a word: the review
 * already said, column by column, that nothing was left to write. A refusal of
 * the notes is said in its own words, with the entitlements it names.
 */
export function announceMatrixSave(
  outcome: MatrixSaveOutcome,
  t: TFunction,
  nameOf: (entitlementSlug: string) => string = (slug) => slug,
): Extract<MatrixSaveResult, { kind: 'failed' | 'saved' }> {
  if (outcome.failure) {
    const error = getCopyFailure(outcome.failure.error);
    toast.error(
      t('Pages.Licenses.Matrix.Save.failed', {
        name: outcome.failure.plan.source.name,
        reason: failureReason(error, t, nameOf),
      }),
    );
    return { kind: 'failed' };
  }
  if (outcome.written.length > 0) {
    toast.success(
      t('Pages.Licenses.Matrix.Save.saved', {
        count: outcome.written.length,
      }),
    );
  } else if ((outcome.notesWritten ?? []).length > 0) {
    toast.success(t('Pages.Licenses.Matrix.Save.notesSaved'));
  }
  return { kind: 'saved' };
}

/** The catalogue the save reads grants against, by slug. */
function useMatrixCatalogue(): ReadonlyMap<string, Entitlement> {
  const { data } = useSuspenseQuery(entitlementsQueryOptions);
  return useMemo(
    () => new Map((data?.items ?? []).map((item) => [item.slug ?? '', item])),
    [data],
  );
}

/**
 * The review and the save of the matrix's buffer. `read` reads again every
 * version the save touches and lists what changed on the server since the
 * matrix loaded it; `plan` says what saving writes; `save` reads again and
 * plans again, stops when a column's changes would go elsewhere than the
 * review showed (its family's draft published or deleted since), adds every
 * cell its plans write that changed since the review on a version that exists
 * (the draft a published column continues included), stops on a change the
 * person has not seen, and otherwise writes each version to its target, then
 * refreshes once.
 */
export function useLicenseMatrixSave({
  buffer,
  draftOf,
  loaded,
  onWritten,
}: UseLicenseMatrixSaveOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const access = useAiAccess();
  const { isEnabled: hasBilling } = useBillingCapabilities();
  const catalogue = useMatrixCatalogue();
  const baseCopy = useBaseCopy();
  const refresh = useMatrixSaveRefresh();

  const read = useCallback(
    (): Promise<MatrixSaveSnapshot> =>
      readMatrixSnapshot({
        catalogue,
        copies: buffer.store.state.copies,
        draftOf,
        edits: selectMatrixEdits(buffer.store.state),
        loaded,
        notes: selectMatrixNoteEdits(buffer.store.state),
        readMetered: hasBilling
          ? (slug) => readMeteredEntitlements(queryClient, slug)
          : undefined,
      }),
    [buffer, catalogue, draftOf, hasBilling, loaded, queryClient],
  );

  const plan = useCallback(
    (snapshot: MatrixSaveSnapshot, choices: MatrixDraftChoices) =>
      planMatrixSave(snapshot.touches, snapshot.fresh, choices, {
        aiAvailable: access.available,
        catalogue,
        meteredBy: snapshot.meteredBy,
      }),
    [access.available, catalogue],
  );

  const save = useCallback(
    async (
      choices: MatrixDraftChoices,
      acknowledged: ReadonlySet<string>,
      reviewed: readonly MatrixColumnPlan[],
    ): Promise<MatrixSaveResult> => {
      const reread = await read();
      const plans = plan(reread, choices);
      const moved = findPlanConflicts(
        reviewed,
        plans,
        reread.fresh,
        catalogue,
      );
      const snapshot: MatrixSaveSnapshot = {
        ...reread,
        conflicts: uniqueConflicts(
          [...reread.conflicts, ...moved.conflicts],
          matrixConflictKey,
        ),
        noteConflicts: uniqueConflicts(
          [...reread.noteConflicts, ...moved.noteConflicts],
          matrixNoteConflictKey,
        ),
      };
      if (findMovedColumns(reviewed, plans).length > 0) {
        return { kind: 'moved', snapshot };
      }
      if (
        snapshot.conflicts.some(
          (conflict) => !acknowledged.has(matrixConflictKey(conflict)),
        ) ||
        snapshot.noteConflicts.some(
          (conflict) => !acknowledged.has(matrixNoteConflictKey(conflict)),
        )
      ) {
        return { kind: 'conflicts', snapshot };
      }
      const outcome = await runMatrixSave(plans, {
        actions: buffer.actions,
        catalogue,
        copy: baseCopy(),
        createLicense: createMatrixLicense,
        isDraft: isMatrixDraft,
        writeGrant: writeMatrixGrant,
        writeNotes: writeMatrixNotes,
      });
      onWritten(outcome.written);
      await refresh(outcome.written);

      return announceMatrixSave(
        outcome,
        t,
        (slug) => catalogue.get(slug)?.name ?? slug,
      );
    },
    [baseCopy, buffer, catalogue, onWritten, plan, read, refresh, t],
  );

  return { catalogue, plan, read, save };
}

export type LicenseMatrixSave = ReturnType<typeof useLicenseMatrixSave>;
