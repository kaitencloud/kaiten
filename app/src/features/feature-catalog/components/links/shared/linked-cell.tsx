import { useTranslation } from 'react-i18next';
import { formatDate } from '@/lib/detail';

// Written out in full: no check reads a key built from a kind or an ending at run time.
const ENDED_KEYS = {
  entitlement: {
    DELETED: 'Pages.Features.Detail.Links.Entitlements.Ended.DELETED',
    UNLINKED: 'Pages.Features.Detail.Links.Entitlements.Ended.UNLINKED',
  },
  flag: {
    DELETED: 'Pages.Features.Detail.Links.Flags.Ended.DELETED',
    UNLINKED: 'Pages.Features.Detail.Links.Flags.Ended.UNLINKED',
  },
  release: {
    DELETED: 'Pages.Features.Detail.Links.Releases.Ended.DELETED',
    UNLINKED: 'Pages.Features.Detail.Links.Releases.Ended.UNLINKED',
  },
} as const;

type LinkedCellProps = {
  /** What the link names, which words why it ended. */
  kind: keyof typeof ENDED_KEYS;
  link: {
    endedAs: 'DELETED' | 'UNLINKED' | null;
    endedAt: string | null;
    linkedAt: string;
  };
};

/**
 * When a link was made and, once it has ended, when and why: a person unlinked it, or what it
 * named was deleted.
 */
export function LinkedCell({ kind, link }: LinkedCellProps) {
  const { i18n, t } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en-US';
  const { endedAs, endedAt, linkedAt } = link;

  return (
    <div className="space-y-0.5 whitespace-normal">
      <p>{formatDate(linkedAt, locale)}</p>
      {endedAs && endedAt ? (
        <p className="text-xs">
          {t(ENDED_KEYS[kind][endedAs], { date: formatDate(endedAt, locale) })}
        </p>
      ) : null}
    </div>
  );
}
