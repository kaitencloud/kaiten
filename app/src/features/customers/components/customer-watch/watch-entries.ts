import type { GetInstancesWithRelationsQuery } from '@/api-client/graphql/graphql';
import {
  type CustomerWatchRow,
  type InstanceSignalRow,
  instanceWatchSignals,
  type WatchSignalKind,
} from '@/domains/instance-signals';

export type WatchedInstance =
  GetInstancesWithRelationsQuery['instances']['items'][number];

/** A customer, with its instances one level down: the table opens a row to list them. */
export type CustomerEntry = {
  kind: 'customer';
  id: string;
  watch: CustomerWatchRow<WatchedInstance>;
  subRows: InstanceEntry[];
};

/** One instance of a customer, with the signals it raises itself and its own readings. */
export type InstanceEntry = {
  kind: 'instance';
  id: string;
  instance: WatchedInstance;
  kinds: WatchSignalKind[];
  row: InstanceSignalRow;
  subRows?: undefined;
};

export type WatchEntry = CustomerEntry | InstanceEntry;

export function toEntries(
  rows: readonly CustomerWatchRow<WatchedInstance>[],
  rowOf: (instance: WatchedInstance) => InstanceSignalRow,
): CustomerEntry[] {
  return rows.map((watch) => ({
    id: `customer:${watch.customer.slug}`,
    kind: 'customer',
    subRows: watch.instances.map((instance): InstanceEntry => {
      const row = rowOf(instance);

      return {
        id: `instance:${instance.slug}`,
        instance,
        kind: 'instance',
        kinds: instanceWatchSignals(instance, row),
        row,
      };
    }),
    watch,
  }));
}
