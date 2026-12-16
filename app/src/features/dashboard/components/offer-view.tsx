import { useTranslation } from 'react-i18next';
import type { DashboardSummary } from '@/api-client';
import { type AttentionLine, offerQuietChecks } from '../logic/attention';
import { AttentionCard } from './attention-card';
import { LicenseMixCard } from './license-mix-card';
import { OfferFlags } from './offer-flags';
import { RecentChangesCard } from './recent-changes-card';

type OfferViewProps = {
  summary: DashboardSummary;
  locale: string;
  checkedAt: string;
  lines: AttentionLine[];
};

/**
 * What is sold and who it is opened to: the versions customers run, the flags that
 * need a hand and the rollouts under way. The flags are there for a session that may
 * read them, which the summary says.
 */
export function OfferView({
  summary,
  locale,
  checkedAt,
  lines,
}: OfferViewProps) {
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      <AttentionCard
        description={t('Pages.Dashboard.attention.offerDescription')}
        lines={lines}
        checked={offerQuietChecks(summary, t)}
        checkedAt={checkedAt}
      />
      <LicenseMixCard mix={summary.licenses.mix} />
      {summary.featureFlags ? (
        <OfferFlags summary={summary} locale={locale} />
      ) : null}
      <RecentChangesCard view="offer" locale={locale} />
    </div>
  );
}
