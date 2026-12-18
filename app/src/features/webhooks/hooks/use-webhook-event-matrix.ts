import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Webhook } from '../types';
import {
  buildWebhookEventMatrix,
  filterWebhookMatrixGroups,
} from '../utils/webhook-event-matrix';
import {
  buildEventSearchIndex,
  parseEventSearchQuery,
} from '../utils/webhook-event-search';

/** Manual expansion survives filters; each new filter opens its matching groups. */
export function useWebhookEventMatrix(
  webhooks: readonly Webhook[],
  onlyUnheard: boolean,
) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [manualOpen, setManualOpen] = useState<ReadonlySet<string>>(new Set());
  const [filteredClosed, setFilteredClosed] = useState<{
    key: string;
    ids: ReadonlySet<string>;
  }>({ key: '', ids: new Set() });
  const matrix = useMemo(() => buildWebhookEventMatrix(webhooks), [webhooks]);
  const index = useMemo(
    () =>
      buildEventSearchIndex(
        matrix.groups.flatMap((group) => group.rows.map((row) => row.type)),
        t,
      ),
    [matrix, t],
  );
  const terms = useMemo(() => parseEventSearchQuery(query), [query]);
  const groups = useMemo(
    () => filterWebhookMatrixGroups(matrix, index, terms, onlyUnheard),
    [matrix, index, terms, onlyUnheard],
  );
  const filtering = terms.length > 0 || onlyUnheard;
  const filterKey = JSON.stringify([query, onlyUnheard]);
  if (filteredClosed.key !== filterKey) {
    setFilteredClosed({ key: filterKey, ids: new Set() });
  }
  const openGroups = useMemo(
    () =>
      filtering
        ? new Set(
            groups
              .filter(
                (group) =>
                  filteredClosed.key !== filterKey ||
                  !filteredClosed.ids.has(group.id),
              )
              .map((group) => group.id),
          )
        : manualOpen,
    [filtering, groups, filteredClosed, filterKey, manualOpen],
  );

  const toggleGroup = useCallback(
    (id: string) => {
      if (filtering) {
        setFilteredClosed((current) => {
          const ids = new Set(current.key === filterKey ? current.ids : []);
          if (!ids.delete(id)) ids.add(id);
          return { key: filterKey, ids };
        });
      } else {
        setManualOpen((current) => {
          const next = new Set(current);
          if (!next.delete(id)) next.add(id);
          return next;
        });
      }
    },
    [filtering, filterKey],
  );

  return {
    matrix,
    groups,
    query,
    changeQuery: setQuery,
    openGroups,
    toggleGroup,
    searching: terms.length > 0,
  };
}
