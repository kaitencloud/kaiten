import { useState } from 'react';
import { useTranslation } from 'react-i18next';

type Pages = readonly { readonly items: readonly unknown[] }[];

/**
 * What a screen reader hears when "Load more" has read the next page of a feed: how many entries
 * came and how many there are in all, which the page does not say by itself, since the focus stays
 * on the button. The first page is read with the page and says nothing; the text is empty until a
 * next page lands, and it differs from one page to the next so that each is announced.
 */
export function useMoreEntriesAnnouncement(pages: Pages): string {
  const { t } = useTranslation();
  const [announced, setAnnounced] = useState({ pages: pages.length, text: '' });

  if (pages.length !== announced.pages) {
    const added = pages.at(-1)?.items.length ?? 0;
    const read = announced.pages > 0 && pages.length > announced.pages;

    setAnnounced({
      pages: pages.length,
      text: read
        ? t('Pages.Features.Detail.Timeline.loadedMore', {
            count: added,
            total: pages.reduce((sum, page) => sum + page.items.length, 0),
          })
        : '',
    });
  }

  return announced.text;
}
