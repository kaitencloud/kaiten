import { useTranslation } from 'react-i18next';
import { FeatureStageBadge } from '@/domains/feature-catalog';
import { EditableTitle, Page } from '@/functionals/page';
import { dataModelIcons } from '@/lib/data-model-icons';
import { FeatureDetailActions } from './feature-detail-actions';
import { type FeatureFieldProps, INLINE_EDIT } from './feature-detail-fields';

/**
 * The name of a Feature with its stage where it is read first, and its description under
 * them, held to two lines: the whole of it is in the details card. A session that may write
 * a Feature has its actions at the end, and renames it from its title. The header stays in
 * place while the cards scroll under it.
 */
export function FeatureDetailHeader({
  disabled,
  feature,
  onSaveFields,
}: FeatureFieldProps) {
  const { t } = useTranslation();
  const FeatureIcon = dataModelIcons.feature;

  return (
    <Page.Header>
      <Page.Leading>
        <Page.Icon>
          <FeatureIcon className="size-8 text-primary-subtle-foreground" />
        </Page.Icon>
        <Page.Heading>
          <Page.TitleRow>
            <Page.Title className="min-w-0 wrap-anywhere">
              <EditableTitle
                disabled={disabled}
                label={t(`${INLINE_EDIT}.editName`)}
                onSave={(name) => onSaveFields({ name: name.trim() })}
                value={feature.name}
              />
            </Page.Title>
            <FeatureStageBadge stage={feature.stage} />
          </Page.TitleRow>
          {feature.description ? (
            <Page.Subtitle className="line-clamp-2 max-w-3xl wrap-anywhere">
              {feature.description}
            </Page.Subtitle>
          ) : null}
        </Page.Heading>
      </Page.Leading>
      <FeatureDetailActions feature={feature} />
    </Page.Header>
  );
}
