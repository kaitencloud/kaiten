import { useTranslation } from 'react-i18next';
import type { Addon } from '@/api-client';
import { Badge } from '@/components/ui/badge';
import { useBillingFeatureAccess } from '@/domains/billing';
import { DetailCard } from '@/functionals/detail-card';
import { useSaveAddonFields } from '../../hooks/use-save-addon-fields';
import { PRICING_TYPE_LABEL_KEYS } from '../../utils/addon-labels';
import { AddonDefaultAction } from '../actions/addon-default-action';
import { AddonDeleteDraftAction } from '../actions/addon-delete-draft-action';
import { AddonLifecycleAction } from '../actions/addon-lifecycle-action';
import { AddonLifecycleBadge } from '../actions/addon-lifecycle-badge';
import {
  AddonDescriptionField,
  AddonIncreaseBillingField,
  AddonNameField,
  AddonVersionNameField,
} from './addon-details-fields';
import { AddonMaxQuantityField } from './addon-max-quantity-field';

type AddonDetailsCardProps = {
  addon: Addon;
  /** Called once a draft is deleted: the page it was on is gone. */
  onDraftDeleted: () => void;
};

/**
 * What a version is: its name and number, how it is sold, its state, whether it is the
 * default of its family and the most an instance can hold. What can be done to it is
 * in the header: publish, archive or unarchive it, make it the default, and delete a
 * draft.
 *
 * What the API lets change is edited in place, each value on its own: the name, the
 * version name, the most an instance can hold and the description of the version, and
 * how a mid-period increase is billed, which is the family's. How it is sold stays. A
 * session that may not update add-ons, or whose release lost them, reads them as plain
 * text, as the edit dialog they replace was not offered to it.
 */
export function AddonDetailsCard({
  addon,
  onDraftDeleted,
}: AddonDetailsCardProps) {
  const { t } = useTranslation();
  const { saveFields, saveIncreaseBilling } = useSaveAddonFields(addon);
  const readOnly = !useBillingFeatureAccess('addons.update', 'addons').allowed;
  const fieldProps = { addon, onSaveFields: saveFields, disabled: readOnly };

  return (
    <DetailCard>
      <DetailCard.Header>
        <DetailCard.Title>
          {t('Pages.Addons.Detail.cardTitle')}
        </DetailCard.Title>
        <DetailCard.Description>
          {t('Pages.Addons.Detail.cardDescription')}
        </DetailCard.Description>
        <DetailCard.Action className="flex flex-wrap items-center gap-2">
          <AddonDeleteDraftAction
            addon={addon}
            appearance="card"
            onDeleted={onDraftDeleted}
          />
          <AddonLifecycleAction addon={addon} appearance="card" />
          <AddonDefaultAction addon={addon} appearance="card" />
        </DetailCard.Action>
      </DetailCard.Header>
      <DetailCard.Content>
        <DetailCard.Rows>
          <DetailCard.Row
            label={t('Pages.Addons.Detail.Fields.name')}
            value={<AddonNameField {...fieldProps} />}
          />
          <DetailCard.Row
            label={t('Pages.Addons.Detail.Fields.version')}
            value={<AddonVersionNameField {...fieldProps} />}
          />
          <DetailCard.Row
            label={t('Pages.Addons.Detail.Fields.lifecycleState')}
            value={<AddonLifecycleBadge addon={addon} />}
          />
          {addon.isDefault ? (
            <DetailCard.Row
              label={t('Pages.Addons.Detail.Fields.default')}
              value={
                <Badge variant="default">
                  {t('Pages.Addons.Detail.defaultBadge')}
                </Badge>
              }
            />
          ) : null}
          <DetailCard.Row
            label={t('Pages.Addons.Detail.Fields.pricingType')}
            value={
              <Badge variant="outline">
                {t(PRICING_TYPE_LABEL_KEYS[addon.pricingType])}
              </Badge>
            }
          />
          <DetailCard.Row
            label={t('Pages.Addons.Detail.Fields.maxQuantity')}
            value={<AddonMaxQuantityField {...fieldProps} />}
          />
          <DetailCard.Row
            label={t('Pages.Addons.Detail.Fields.increaseBilling')}
            value={
              <AddonIncreaseBillingField
                addon={addon}
                disabled={readOnly}
                onSaveIncreaseBilling={saveIncreaseBilling}
              />
            }
          />
          <DetailCard.Row
            align="start"
            label={t('Pages.Addons.Detail.Fields.description')}
            value={<AddonDescriptionField {...fieldProps} />}
          />
        </DetailCard.Rows>
      </DetailCard.Content>
    </DetailCard>
  );
}
