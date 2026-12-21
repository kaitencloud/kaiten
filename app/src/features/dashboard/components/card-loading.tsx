import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/components/ui/skeleton';

/** What a card shows while its own read is under way, said to a screen reader too. */
export function CardLoading() {
  const { t } = useTranslation();

  return (
    <div
      className="space-y-2"
      role="status"
      aria-busy="true"
      aria-label={t('Pages.Dashboard.loading')}
    >
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-11/12" />
    </div>
  );
}
