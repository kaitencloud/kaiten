import { useTranslation } from 'react-i18next';
import {
  FEATURE_PERIOD_UNIT_LABEL_KEYS,
  FEATURE_PERIOD_UNITS,
  FEATURE_STAGE_LABEL_KEYS,
  FEATURE_STAGES,
  type FeaturePeriodUnit,
  featurePeriodIndexCount,
  type FeatureStage,
  formatFeaturePeriodIndex,
} from '@/domains/feature-catalog';
import { withForm } from '@/hooks/form';
import { currentPeriodIndex, featureFormOpts, NO_TARGET } from '../../schemas';

const TARGET_STAGE_OPTIONS = [NO_TARGET, ...FEATURE_STAGES];

/** The choices of the second select of a period: the halves, the quarters or the months, from 1. */
const indexOptions = (unit: Exclude<FeaturePeriodUnit, 'year'>) =>
  Array.from({ length: featurePeriodIndexCount(unit) }, (_, i) =>
    String(i + 1),
  );

/**
 * The period of a target as the unit that measures it, the year, and which half, quarter
 * or month of it. Picking another unit moves the last one to the one that holds today, so
 * that it never holds a quarter of a unit that has halves. A year has nothing after it.
 */
const TargetPeriodFields = withForm({
  ...featureFormOpts,
  render: function TargetPeriodFieldsRender({ form }) {
    const { t } = useTranslation();

    return (
      <fieldset className="grid min-w-0 gap-3">
        <legend className="mb-3 text-sm leading-none font-medium">
          {t('Pages.Features.Mutation.Form.Labels.targetPeriod')}
        </legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <form.AppField
            listeners={{
              onChange: ({ value }) =>
                form.setFieldValue('targetIndex', currentPeriodIndex(value), {
                  dontUpdateMeta: true,
                }),
            }}
            name="targetUnit"
          >
            {(field) => (
              <field.SelectField
                getOptionLabel={(unit) =>
                  t(FEATURE_PERIOD_UNIT_LABEL_KEYS[unit as FeaturePeriodUnit])
                }
                label={t('Pages.Features.Mutation.Form.Labels.targetUnit')}
                options={[...FEATURE_PERIOD_UNITS]}
              />
            )}
          </form.AppField>
          <form.AppField name="targetYear">
            {(field) => (
              <field.TextField
                inputMode="numeric"
                label={t('Pages.Features.Mutation.Form.Labels.targetYear')}
                placeholder={t(
                  'Pages.Features.Mutation.Form.Placeholders.targetYear',
                )}
              />
            )}
          </form.AppField>
          <form.Subscribe selector={(state) => state.values.targetUnit}>
            {(unit) =>
              unit === 'year' ? null : (
                <form.AppField name="targetIndex">
                  {(field) => (
                    <field.SelectField
                      getOptionLabel={(index) =>
                        formatFeaturePeriodIndex(unit, Number(index), t)
                      }
                      label={t(FEATURE_PERIOD_UNIT_LABEL_KEYS[unit])}
                      options={indexOptions(unit)}
                    />
                  )}
                </form.AppField>
              )
            }
          </form.Subscribe>
        </div>
      </fieldset>
    );
  },
});

/**
 * The target of a Feature: the stage it aims at, which can be none, and once one is chosen
 * the period it aims at it for. The fields are flat and `fieldsToTarget` makes the target
 * of them.
 */
export const FeatureTargetFields = withForm({
  ...featureFormOpts,
  render: function FeatureTargetFieldsRender({ form }) {
    const { t } = useTranslation();

    return (
      <div className="space-y-6">
        <form.AppField name="targetStage">
          {(field) => (
            <field.SelectField
              description={t(
                'Pages.Features.Mutation.Form.Descriptions.targetStage',
              )}
              getOptionLabel={(stage) =>
                stage === NO_TARGET
                  ? t('Features.FeatureCatalog.target.none')
                  : t(FEATURE_STAGE_LABEL_KEYS[stage as FeatureStage])
              }
              label={t('Pages.Features.Mutation.Form.Labels.targetStage')}
              options={TARGET_STAGE_OPTIONS}
            />
          )}
        </form.AppField>
        <form.Subscribe
          selector={(state) => state.values.targetStage !== NO_TARGET}
        >
          {(aimed) => (aimed ? <TargetPeriodFields form={form} /> : null)}
        </form.Subscribe>
      </div>
    );
  },
});
