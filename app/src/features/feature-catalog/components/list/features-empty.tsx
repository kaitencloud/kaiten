import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { TableEmptyMessage } from '@/domains/billing';

type FeaturesEmptyProps = {
  /** Takes every filter of the list off. */
  onClearFilters: () => void;
};

/**
 * What the table says when a search or a filter hides every Feature: that it does, and the
 * way back. An organization with no Feature at all is not this: it is the empty state of the
 * page.
 */
export function FeaturesEmpty({ onClearFilters }: FeaturesEmptyProps) {
  const { t } = useTranslation();

  return (
    <TableEmptyMessage
      description={t('Pages.Features.List.Empty.filteredDescription')}
      testId="features-filtered-empty"
      title={t('Pages.Features.List.Empty.filteredTitle')}
    >
      <Button onClick={onClearFilters} size="sm" variant="outline">
        {t('Pages.Features.List.Filters.clear')}
      </Button>
    </TableEmptyMessage>
  );
}
