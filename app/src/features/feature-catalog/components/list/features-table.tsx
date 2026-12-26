import { useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { Feature } from '@/api-client';
import { DataTable } from '@/functionals/table';
import { useFeaturesColumns } from './features-columns';

type FeaturesTableProps = {
  /** What to say when there is no row, which tells why for the state of the list. */
  emptyMessage?: ReactNode;
  features: readonly Feature[];
  /** Opens the dialog of a change of stage for the Feature of a row. */
  onChangeStage: (feature: Feature) => void;
};

/**
 * The Features as rows, sorted and paged in the browser since the list is read whole.
 * Unsorted, the rows keep the API's order, newest first. A row leads to its Feature.
 */
export function FeaturesTable({
  emptyMessage,
  features,
  onChangeStage,
}: FeaturesTableProps) {
  const router = useRouter();
  const columns = useFeaturesColumns({ onChangeStage });

  const getPath = (feature: Feature) =>
    router.buildLocation({
      params: { featureSlug: feature.slug },
      to: '/catalog/features/$featureSlug',
    }).pathname;

  return (
    <DataTable
      bodyScrollable
      className="h-full"
      columns={columns}
      data={features as Feature[]}
      emptyMessage={emptyMessage}
      getPath={getPath}
      getRowId={(feature) => feature.id}
      linkColumnId="name"
    />
  );
}
