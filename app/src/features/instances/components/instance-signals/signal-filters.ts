import type { TFunction } from 'i18next';
import {
  type InstanceSignals,
  matchesSignal,
  TERM_FACETS,
  termFacetOf,
} from '@/domains/instance-signals';
import { STANDING_ORDER } from '@/domains/instance-standing';
import type { FilterFieldDefinition } from '@/functionals/filters';
import type { InstanceRow } from '../instance-table-columns';

const FILTERS = 'Pages.Customers.Instances.Signals';

/**
 * The filters of the columns the signals add to the list, in the Filter menu. Each
 * one reads the row through the same predicates as the counts above the list
 * (`matchesSignal`, `termFacetOf`), so a filter and a count never disagree. A
 * filter whose read is missing is not offered, as its column is not drawn.
 */
export function signalFilterFields(
  t: TFunction,
  signals: InstanceSignals,
): FilterFieldDefinition<InstanceRow>[] {
  const fields: FilterFieldDefinition<InstanceRow>[] = [
    {
      accessor: (instance) => termFacetOf(signals.rowOf(instance)),
      id: 'term',
      label: t(`${FILTERS}.filters.term`),
      options: TERM_FACETS.map((facet) => ({
        label: t(`${FILTERS}.termFacets.${facet}`),
        value: facet,
      })),
      type: 'enum',
    },
  ];
  if (signals.reads.billing) {
    fields.push(
      {
        accessor: (instance) => matchesSignal(signals.rowOf(instance), 'trial'),
        id: 'trial',
        label: t(`${FILTERS}.filters.trial`),
        type: 'boolean',
      },
      {
        accessor: (instance) =>
          matchesSignal(signals.rowOf(instance), 'pastDue'),
        id: 'pastDue',
        label: t(`${FILTERS}.filters.pastDue`),
        type: 'boolean',
      },
    );
  }
  if (signals.reads.standing) {
    fields.push({
      accessor: (instance) => signals.rowOf(instance).standing?.standing ?? '',
      id: 'standing',
      label: t(`${FILTERS}.filters.standing`),
      options: STANDING_ORDER.map((standing) => ({
        label: t(`Features.InstanceStanding.standing.${standing}`),
        value: standing,
      })),
      type: 'enum',
    });
  }

  return fields;
}
