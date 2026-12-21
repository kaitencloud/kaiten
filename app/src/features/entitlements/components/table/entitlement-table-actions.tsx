import { useMutation } from '@tanstack/react-query';
import { aiRateCardQueryKey, isAiEntitlement } from '@/domains/ai-credits';
import { isCombinedEntitlement } from '@/domains/entitlement-usage';
import { invalidateFeaturesOfDeletedObject } from '@/domains/feature-catalog';
import { useRouteContext } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Entitlement } from '@/api-client';
import {
  deleteEntitlementMutation,
  listEntitlementsQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { TableActions, TableDeleteDialog } from '@/functionals/table';
import { optimisticDeleteCallbacks } from '@/lib/optimistic-mutations';
import { useEntitlementLicenseLinks } from '../../hooks';
import { invalidateInstanceUsage } from '../../queries/entitlement-usage-invalidation';

type EntitlementTableActionsProps = {
  entitlement: Entitlement;
  /**
   * Called with the failure of the delete, once the row is back in the list: true
   * when the table shows it itself (the dialog that says what still uses the
   * entitlement), and then there is no toast.
   */
  onDeleteRefused: (error: unknown, entitlementSlug?: string) => boolean;
};

export const EntitlementTableActions = ({
  entitlement,
  onDeleteRefused,
}: EntitlementTableActionsProps) => {
  const { t } = useTranslation();
  const { queryClient } = useRouteContext({ from: '__root__' });
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  // A license that still grants the entitlement blocks the delete (the
  // database restricts it). The check runs when the dialog opens, and the
  // confirmation waits for its answer.
  const licenseLinks = useEntitlementLicenseLinks(
    entitlement.slug,
    isDeleteDialogOpen,
  );
  const isGrantedByLicense = licenseLinks.linkedLicenseCount > 0;

  const deleteCallbacks = optimisticDeleteCallbacks<
    Entitlement,
    { path: { entitlementSlug: string } }
  >(
    queryClient,
    listEntitlementsQueryKey(),
    entitlement.id,
    {
      success: t('Pages.Entitlements.Mutation.deleteSuccess'),
      error: t('Common.deleteError', 'Error deleting entitlement'),
    },
    // What a license grants is checked above; an instance that counts the
    // entitlement or a price that meters it blocks the delete too, and the
    // dialog says which, with how many. The table holds that dialog: the row
    // leaves the list while the API answers, and takes with it whatever it
    // holds, so a refusal kept here would never be shown. The record is the
    // one the delete was sent for, since by then this row may show another.
    {
      handleError: (error, { path }) =>
        onDeleteRefused(error, path.entitlementSlug),
    },
  );
  const deleteMutation = useMutation({
    ...deleteEntitlementMutation(),
    ...deleteCallbacks,
    onSuccess: () => {
      deleteCallbacks.onSuccess();
      // The rules of a credit pool go with it: the rate card read, which
      // carries the rules of every version, is read again. Creating or editing
      // a pool changes nothing that read holds (its pools come from the
      // entitlement list, which those writes refresh).
      if (isAiEntitlement(entitlement.type)) {
        void queryClient.invalidateQueries({ queryKey: aiRateCardQueryKey });
      }
      // A combined one is in the usage of every instance that has a source, and has
      // no row there to make the delete refuse: it leaves them with it.
      if (isCombinedEntitlement(entitlement)) {
        void invalidateInstanceUsage(queryClient);
      }
      // The links of the entitlement to Features end with it: what a Feature's page and the
      // Features of the entitlement show is read again, and each Feature records the deletion.
      if (entitlement.slug) {
        void invalidateFeaturesOfDeletedObject(queryClient, {
          entitlement: entitlement.slug,
        });
      }
    },
  });

  const handleConfirm = async () => {
    deleteMutation.mutate({
      path: { entitlementSlug: entitlement.slug! },
    });
  };

  const getDeleteDescription = () => {
    if (licenseLinks.isPending) {
      return t('Pages.Entitlements.Delete.checkingLicenses');
    }

    if (isGrantedByLicense) {
      return t('Pages.Entitlements.Delete.grantedByLicenses', {
        count: licenseLinks.linkedLicenseCount,
      });
    }

    return t('Pages.EntitlementExceptions.cascade');
  };

  return (
    <TableActions>
      <TableDeleteDialog
        name={entitlement.name}
        description={getDeleteDescription()}
        confirmDisabled={licenseLinks.isPending || isGrantedByLicense}
        onConfirm={handleConfirm}
        onOpenChange={setIsDeleteDialogOpen}
      />
    </TableActions>
  );
};
