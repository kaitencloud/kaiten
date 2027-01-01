import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { formatFeaturePeriod } from '../logic';

/**
 * `formatFeaturePeriod` for the language of the console, as a function that stays the same
 * until the language changes: a component calls it for each period it draws, and a memo that
 * holds it does not run again before the language changes.
 */
export function useFeaturePeriodFormatter(): (value: string) => string {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;

  return useCallback(
    (value: string) => formatFeaturePeriod(value, t, locale),
    [locale, t],
  );
}
