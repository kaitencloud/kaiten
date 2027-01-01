import { useTranslation } from 'react-i18next';
import type { User } from '@/api-client';
import { EMPTY_VALUE, EMPTY_VALUE_CLASS_NAME } from '@/domains/feature-catalog';
import { DetailCard } from '@/functionals/detail-card';
import { formatDetailDateTime } from '@/lib/detail';
import { authorNameOf } from '../../utils/feature-author';
import {
  FeatureDescriptionField,
  type FeatureFieldProps,
  FeatureTagsField,
} from './feature-detail-fields';

/** A row that names who did something, a dash when the user has no name. */
function AuthorRow({ label, user }: { label: string; user: User }) {
  const name = authorNameOf(user);

  return (
    <DetailCard.Row
      label={label}
      value={name ?? EMPTY_VALUE}
      valueClassName={name ? undefined : EMPTY_VALUE_CLASS_NAME}
    />
  );
}

/**
 * What names a Feature and when it was written down: its slug, its description, its tags,
 * the dates it was created and last changed, and who did each. A service account is a user,
 * so it is named as a person is. What each change was is in the timeline. The description
 * and the tags are edited in place; the slug never changes.
 */
export function FeatureDetailsCard(props: FeatureFieldProps) {
  const { feature } = props;
  const { i18n, t } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en-US';

  return (
    <DetailCard>
      <DetailCard.Header>
        <DetailCard.Title>
          {t('Pages.Features.Detail.Details.title')}
        </DetailCard.Title>
        <DetailCard.Description>
          {t('Pages.Features.Detail.Details.description')}
        </DetailCard.Description>
      </DetailCard.Header>
      <DetailCard.Content>
        <DetailCard.Rows>
          <DetailCard.Row
            align="start"
            label={t('Pages.Features.Detail.Details.Fields.slug')}
            value={<span className="font-mono">{feature.slug}</span>}
          />
          <DetailCard.Row
            align="start"
            label={t('Pages.Features.Detail.Details.Fields.description')}
            value={<FeatureDescriptionField {...props} />}
          />
          <DetailCard.Row
            align="start"
            label={t('Pages.Features.Detail.Details.Fields.tags')}
            value={<FeatureTagsField {...props} />}
          />
          <DetailCard.Row
            label={t('Pages.Features.Detail.Details.Fields.created')}
            value={formatDetailDateTime(feature.createdAt, locale)}
          />
          <AuthorRow
            label={t('Pages.Features.Detail.Details.Fields.createdBy')}
            user={feature.createdBy}
          />
          <DetailCard.Row
            label={t('Pages.Features.Detail.Details.Fields.updated')}
            value={formatDetailDateTime(feature.updatedAt, locale)}
          />
          <AuthorRow
            label={t('Pages.Features.Detail.Details.Fields.updatedBy')}
            user={feature.updatedBy}
          />
        </DetailCard.Rows>
      </DetailCard.Content>
    </DetailCard>
  );
}
