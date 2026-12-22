import { useTranslation } from 'react-i18next';
import { DetailCard } from '@/functionals/detail-card';
import { formatDetailDateTime } from '@/lib/detail';
import type { SaveFeatureFlagFields } from '../../hooks/use-save-feature-flag-fields';
import { useFeatureFlagDetailContext } from './context';
import {
  FeatureFlagDescriptionField,
  FeatureFlagNameField,
  FeatureFlagStatusField,
} from './feature-flag-general-fields';
import { EDITED_TEXT_ROW } from './shared';

type AuditStampProps = {
  actorName: string;
  align?: 'left' | 'right';
  label: string;
  value?: string;
};

function AuditStamp({
  actorName,
  align = 'left',
  label,
  value,
}: AuditStampProps) {
  const { t } = useTranslation();
  const { locale } = useFeatureFlagDetailContext();

  return (
    <div className={align === 'right' ? 'space-y-1 text-right' : 'space-y-1'}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm">
        {value
          ? formatDetailDateTime(value, locale)
          : t('Pages.FeatureFlags.Detail.fallback.notAvailable')}
      </p>
      {actorName ? (
        <p className="text-xs text-muted-foreground">
          {t('Pages.FeatureFlags.Detail.Overview.general.audit.by')} {actorName}
        </p>
      ) : null}
    </div>
  );
}

// A slug has up to a hundred characters, and an event name and an owner any number: more than the
// card has room for on one line.
const WRAPPING_VALUE = 'shrink wrap-anywhere';

function Code({ children }: { children: string | undefined }) {
  return (
    <code className="inline-flex w-fit rounded bg-muted px-2 py-1 font-mono text-xs">
      {children}
    </code>
  );
}

type FeatureFlagGeneralCardProps = {
  onSaveFields: SaveFeatureFlagFields;
};

/**
 * The identity of the flag. Its name, description and status are edited in
 * place; its type, which its variants depend on, its slug, which products
 * evaluate it by, its event name and its owner are read only.
 */
export function FeatureFlagGeneralCard({
  onSaveFields,
}: FeatureFlagGeneralCardProps) {
  const { t } = useTranslation();
  const {
    createdAt,
    createdByName,
    eventName,
    featureFlag,
    owner,
    updatedAt,
    updatedByName,
  } = useFeatureFlagDetailContext();
  const fieldProps = { featureFlag, onSaveFields };

  return (
    <DetailCard className="xl:col-span-2">
      <DetailCard.Header>
        <DetailCard.Title>
          {t('Pages.FeatureFlags.Detail.Overview.general.title')}
        </DetailCard.Title>
        <DetailCard.Description>
          {t('Pages.FeatureFlags.Detail.Overview.general.description')}
        </DetailCard.Description>
      </DetailCard.Header>
      <DetailCard.Content>
        <DetailCard.Rows>
          <DetailCard.Row
            align="start"
            className={EDITED_TEXT_ROW}
            label={t('Pages.FeatureFlags.Detail.Overview.general.fields.name')}
            value={<FeatureFlagNameField {...fieldProps} />}
          />
          <DetailCard.Row
            align="start"
            className={EDITED_TEXT_ROW}
            label={t(
              'Pages.FeatureFlags.Detail.Overview.general.fields.description',
            )}
            value={<FeatureFlagDescriptionField {...fieldProps} />}
            valueClassName="max-w-xl"
          />
          <DetailCard.Row
            label={t('Pages.FeatureFlags.Detail.Overview.general.fields.type')}
            value={
              <span className="capitalize">
                {t(`Pages.FeatureFlags.Types.${featureFlag.type}`)}
              </span>
            }
          />
          <DetailCard.Row
            label={t(
              'Pages.FeatureFlags.Detail.Overview.general.fields.eventName',
            )}
            value={<Code>{eventName}</Code>}
            valueClassName={WRAPPING_VALUE}
          />
          <DetailCard.Row
            label={t('Pages.FeatureFlags.Detail.Overview.general.fields.slug')}
            value={<Code>{featureFlag.slug}</Code>}
            valueClassName={WRAPPING_VALUE}
          />
          <DetailCard.Row
            label={t(
              'Pages.FeatureFlags.Detail.Overview.general.fields.enabled',
            )}
            value={<FeatureFlagStatusField {...fieldProps} />}
          />
          <DetailCard.Row
            label={t('Pages.FeatureFlags.Detail.Overview.general.fields.owner')}
            value={owner}
            valueClassName={WRAPPING_VALUE}
          />
        </DetailCard.Rows>

        {/* The flags API carries no audit stamps yet: rather than two
            "n/a · by Unknown user" columns, the block waits for the data. */}
        {createdAt || updatedAt ? (
          <>
            <DetailCard.Divider />
            <div className="flex items-start justify-between gap-4">
              <AuditStamp
                actorName={createdByName}
                label={t(
                  'Pages.FeatureFlags.Detail.Overview.general.audit.createdAt',
                )}
                value={createdAt}
              />
              <AuditStamp
                actorName={updatedByName}
                align="right"
                label={t(
                  'Pages.FeatureFlags.Detail.Overview.general.audit.updatedAt',
                )}
                value={updatedAt}
              />
            </div>
          </>
        ) : null}
      </DetailCard.Content>
    </DetailCard>
  );
}
