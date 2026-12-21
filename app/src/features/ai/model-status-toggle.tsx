import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/segmented-control';
import type { ModelStatusFilter } from './pricing/rate-card-model';

type ModelStatusToggleProps = {
  onChange: (status: ModelStatusFilter) => void;
  value: ModelStatusFilter;
};

/**
 * The status filter of the AI lists, the rate card and the model list alike:
 * "All statuses" or "Hide archived", as a segmented control at the height of
 * the toolbar it stands in.
 */
export function ModelStatusToggle({ onChange, value }: ModelStatusToggleProps) {
  const { t } = useTranslation();

  return (
    <SegmentedControl<ModelStatusFilter>
      label={t('AI.Pricing.toolbar.statusLabel')}
      onChange={onChange}
      options={[
        { label: t('AI.Pricing.toolbar.allStatuses'), value: 'all' },
        { label: t('AI.Pricing.toolbar.hideArchived'), value: 'active' },
      ]}
      value={value}
    />
  );
}
