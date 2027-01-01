import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureStage } from '@/domains/feature-catalog';
import { withForm } from '@/hooks/form';
import { featureStageFormOpts } from '../../schemas';
import { FeatureStageChoices } from './feature-stage-choices';
import { FeatureStageReleaseField } from './feature-stage-release-field';

/**
 * What a change of stage asks, in the order it is decided: the stage to move to, the Release
 * it came with if there is one, and a note. Only the stage is required.
 */
export const FeatureStageFormFields = withForm({
  ...featureStageFormOpts,
  props: {
    current: undefined as FeatureStage | undefined,
    groupRef: undefined as Ref<HTMLFieldSetElement> | undefined,
  },
  render: function FeatureStageFormFieldsRender({ current, form, groupRef }) {
    const { t } = useTranslation();

    return (
      <div className="space-y-6">
        <form.AppField name="stage">
          {(field) => {
            // A message is a translation key, or the API's own words, shown as written.
            const errors = field.state.meta.errors as Array<
              { message?: string } | undefined
            >;
            const message = field.state.meta.isTouched
              ? errors[0]?.message
              : undefined;

            return (
              <FeatureStageChoices
                current={current}
                error={
                  message ? t(message, { defaultValue: message }) : undefined
                }
                groupRef={groupRef}
                onSelect={field.handleChange}
                value={field.state.value}
              />
            );
          }}
        </form.AppField>
        <FeatureStageReleaseField form={form} />
        <form.AppField name="note">
          {(field) => (
            <field.TextAreaField
              description={t('Pages.Features.Stage.Form.Descriptions.note')}
              label={t('Pages.Features.Stage.Form.Labels.note')}
              placeholder={t('Pages.Features.Stage.Form.Placeholders.note')}
            />
          )}
        </form.AppField>
      </div>
    );
  },
});
