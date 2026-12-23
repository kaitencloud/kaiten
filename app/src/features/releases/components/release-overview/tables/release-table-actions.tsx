import { TableActions, TableDeleteDialog } from '@/functionals/table';
import { useSingleFlightMutate } from '@/hooks/use-single-flight';
import { useDeleteReleaseMutation } from '../../../hooks';
import type { ReleaseManagementOverviewRelease } from '../../../types';

type ReleaseTableActionsProps = {
  release: ReleaseManagementOverviewRelease;
};

export const ReleaseTableActions = ({ release }: ReleaseTableActionsProps) => {
  const deleteMutation = useDeleteReleaseMutation(release);

  // Sent once, however many times Confirm is pressed.
  const sendDeletion = useSingleFlightMutate(deleteMutation.mutateAsync);
  const handleConfirm = () =>
    sendDeletion({ path: { releaseSlug: release.slug } });

  return (
    <TableActions>
      <TableDeleteDialog name={release.version} onConfirm={handleConfirm} />
    </TableActions>
  );
};
