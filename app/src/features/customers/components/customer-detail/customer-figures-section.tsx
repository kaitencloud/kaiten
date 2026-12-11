import { useMemo } from 'react';
import { useInstancesBilling } from '@/domains/billing';
import { useInstancesWithRelations } from '@/domains/customer-management';
import {
  customerFigures,
  useInstanceSignals,
} from '@/domains/instance-signals';
import { Skeleton } from '@/components/ui/skeleton';
import { StatCard } from '@/functionals/stat-card';
import { CustomerFiguresRow } from './customer-figures-row';

/**
 * The figures of one customer, under its header. They are counted over the instances
 * the console reads for the whole organization, so they are drawn once those are read:
 * placeholders while the read is pending, and nothing where it failed, since a row built
 * from an empty list would say "0 instances" and "No date" as if they were facts. The
 * page's header does the same with its own loading flag.
 */
export function CustomerFiguresSection({
  customerSlug,
}: {
  customerSlug: string;
}) {
  const instancesQuery = useInstancesWithRelations();
  // The Billing column of the instances: asked for only when billing is on and the
  // session may read it.
  const billing = useInstancesBilling();
  // The dates and the standing of each instance, from the reads of the whole
  // organization: the figures keep this customer's own.
  const signals = useInstanceSignals({ billing });
  const items = instancesQuery.data?.instances?.items;
  const figures = useMemo(
    () =>
      items
        ? customerFigures(
            items.filter((instance) => instance.customer.slug === customerSlug),
            signals.rowOf,
            signals.reads,
          )
        : null,
    [customerSlug, items, signals],
  );

  if (figures) {
    return <CustomerFiguresRow figures={figures} />;
  }
  if (!instancesQuery.isPending) {
    return null;
  }

  return (
    <div aria-busy="true">
      <StatCard.Row columnsClassName="md:grid-cols-2 xl:grid-cols-4" dense>
        {[0, 1].map((index) => (
          <StatCard data-testid="customer-figure-pending" key={index}>
            <StatCard.Label>
              <Skeleton className="h-4 w-24" />
            </StatCard.Label>
            <StatCard.Value>
              <Skeleton className="h-7 w-12" />
            </StatCard.Value>
          </StatCard>
        ))}
      </StatCard.Row>
    </div>
  );
}
