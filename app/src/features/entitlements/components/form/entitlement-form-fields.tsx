import {
  GroupsControl,
  UserFacingField,
  DisplayOrderField,
} from './entitlement-presentation-fields';
import { FormDetails } from '@/domains/ai-credits';
import { useAiAccess } from '@/domains/ai-credits';
import { IconPicker } from '@/components/ui/icon-picker';
import { useTranslation } from 'react-i18next';
import type { Entitlement } from '@/api-client';
import FormField from '@/components/form/fields/form-field';
import FormControl from '@/components/form/form-control';
import { NumberInput } from '@/components/ui/number-input';
import { cn } from '@/lib/utils';
import { EntitlementLimitScopeField } from './entitlement-limit-scope-field';
import { EntitlementResetPeriodFields } from './entitlement-reset-period-fields';
import { EntitlementSlugField } from './entitlement-slug-field';
import { EntitlementSourcesFields } from './entitlement-sources-fields';
import { EntitlementUnitFields } from './entitlement-unit-fields';
import { EntitlementUsageSourceField } from './entitlement-usage-source-field';

type EntitlementSelectOption = {
  label: string;
  value: string;
};

// The labels are i18n keys, written out in full so that the check of the keys sees them.
const entitlementTypeOptions: EntitlementSelectOption[] = [
  { label: 'Pages.Entitlements.EntitlementTypes.BOOLEAN', value: 'BOOLEAN' },
  { label: 'Pages.Entitlements.EntitlementTypes.NUMBER', value: 'NUMBER' },
  { label: 'Pages.Entitlements.EntitlementTypes.CONFIG', value: 'CONFIG' },
];

const aggregationMethodOptions: EntitlementSelectOption[] = [
  { label: 'Pages.Entitlements.AggregationMethods.COUNT', value: 'COUNT' },
  { label: 'Pages.Entitlements.AggregationMethods.SUM', value: 'SUM' },
  { label: 'Pages.Entitlements.AggregationMethods.AVERAGE', value: 'AVERAGE' },
  { label: 'Pages.Entitlements.AggregationMethods.MIN', value: 'MIN' },
  { label: 'Pages.Entitlements.AggregationMethods.MAX', value: 'MAX' },
  { label: 'Pages.Entitlements.AggregationMethods.LATEST', value: 'LATEST' },
];

const getSelectOptionLabel = (option: unknown) => {
  if (typeof option === 'object' && option !== null && 'label' in option) {
    return String((option as EntitlementSelectOption).label);
  }

  return String(option);
};

const getSelectOptionValue = (option: unknown) => {
  if (typeof option === 'object' && option !== null && 'value' in option) {
    return String((option as EntitlementSelectOption).value);
  }

  return String(option);
};

type EntitlementIdentityFieldsProps = {
  className?: string;
  entitlement?: Entitlement;
  form: any;
};

export function EntitlementIdentityFields({
  className,
  entitlement,
  form,
}: EntitlementIdentityFieldsProps) {
  const { t } = useTranslation();

  return (
    <div className={cn(className)}>
      <form.AppField name="name">
        {(field: any) => (
          <field.TextField
            label={t('Pages.Entitlements.Mutation.Form.Labels.name')}
            required
            placeholder={t(
              'Pages.Entitlements.Mutation.Form.Placeholders.name',
            )}
            description={t(
              'Pages.Entitlements.Mutation.Form.Descriptions.name',
            )}
          />
        )}
      </form.AppField>
      <EntitlementSlugField entitlement={entitlement} form={form} />
      <form.AppField name="icon">
        {() => (
          <FormField<string | undefined>
            label={t('Pages.Entitlements.Mutation.Form.Labels.icon')}
            description={t(
              'Pages.Entitlements.Mutation.Form.Descriptions.icon',
            )}
          >
            {(field) => (
              <IconPicker
                value={field.value ?? null}
                onChange={(token) => {
                  field.handleChange(token ?? undefined);
                  field.handleBlur();
                }}
                labels={{
                  trigger: t('Pages.Entitlements.Mutation.Form.Icon.trigger'),
                  searchPlaceholder: t(
                    'Pages.Entitlements.Mutation.Form.Icon.search',
                  ),
                  empty: t('Pages.Entitlements.Mutation.Form.Icon.empty'),
                  clear: t('Pages.Entitlements.Mutation.Form.Icon.clear'),
                }}
              />
            )}
          </FormField>
        )}
      </form.AppField>
      <form.AppField name="description">
        {(field: any) => (
          <field.TextAreaField
            label={t('Pages.Entitlements.Mutation.Form.Labels.description')}
            placeholder={t(
              'Pages.Entitlements.Mutation.Form.Placeholders.description',
            )}
            description={t(
              'Pages.Entitlements.Mutation.Form.Descriptions.description',
            )}
          />
        )}
      </form.AppField>
      <form.AppField name="groupSlugs">
        {() => (
          <FormField<string[]>
            label={t('Pages.Entitlements.Mutation.Form.Labels.groups')}
            description={t(
              'Pages.Entitlements.Mutation.Form.Descriptions.groups',
            )}
          >
            {(field) => (
              <GroupsControl
                value={field.value ?? []}
                onChange={(groupSlugs) => {
                  field.handleChange(groupSlugs);
                  field.handleBlur();
                }}
              />
            )}
          </FormField>
        )}
      </form.AppField>
      <UserFacingField form={form} />
      <DisplayOrderField form={form} />
    </div>
  );
}

type EntitlementTypeFieldsProps = {
  className?: string;
  entitlement?: Entitlement;
  form: any;
};

export function EntitlementTypeFields({
  className,
  entitlement,
  form,
}: EntitlementTypeFieldsProps) {
  const { t } = useTranslation();
  const access = useAiAccess();
  const aiEnabled = access.allows(
    entitlement ? 'updateEntitlement' : 'createEntitlement',
  );
  const typeOptions = aiEnabled
    ? [
        ...entitlementTypeOptions,
        { label: t('AI.credits'), value: 'NUMBER_AI_CREDIT' },
      ]
    : entitlementTypeOptions;

  return (
    <div className={cn(className)}>
      {aiEnabled && entitlement?.type === 'NUMBER_AI_CREDIT' ? (
        <p className="text-sm font-medium">
          {t('AI.credits')} · {t('AI.Minimal.sumFixed')}
        </p>
      ) : (
        <form.AppField name="type">
          {(field: any) => (
            <field.SelectField
              label={t('Pages.Entitlements.Mutation.Form.Labels.type')}
              required
              placeholder={t(
                'Pages.Entitlements.Mutation.Form.Placeholders.type',
              )}
              description={t(
                aiEnabled
                  ? 'AI.Pool.typeHelp'
                  : 'Pages.Entitlements.Mutation.Form.Descriptions.type',
              )}
              options={typeOptions}
              getOptionValue={getSelectOptionValue}
              getOptionLabel={(option: unknown) =>
                t(getSelectOptionLabel(option))
              }
              disabled={Boolean(entitlement)}
            />
          )}
        </form.AppField>
      )}
      <form.Subscribe
        selector={(state: any) => [
          state.values.type,
          state.values.usageSource,
          state.values.limitScope,
        ]}
      >
        {([type, usageSource, limitScope]: string[]) =>
          type === 'NUMBER' || (aiEnabled && type === 'NUMBER_AI_CREDIT') ? (
            <>
              {type === 'NUMBER' ? (
                <EntitlementUsageSourceField
                  entitlement={entitlement}
                  form={form}
                  perResource={limitScope === 'RESOURCE'}
                />
              ) : null}
              {type === 'NUMBER' && usageSource === 'COMBINED_USAGE' ? (
                <EntitlementSourcesFields
                  entitlement={entitlement}
                  form={form}
                />
              ) : null}
              {type === 'NUMBER_AI_CREDIT' ? (
                !entitlement ? (
                  <p className="text-sm text-muted-foreground">
                    {t('AI.Minimal.sumFixed')}
                  </p>
                ) : null
              ) : (
                <form.AppField name="aggregationMethod">
                  {(field: any) => (
                    <field.SelectField
                      label={t(
                        'Pages.Entitlements.Mutation.Form.Labels.aggregationMethod',
                      )}
                      placeholder={t(
                        'Pages.Entitlements.Mutation.Form.Placeholders.aggregationMethod',
                      )}
                      description={t(
                        'Pages.Entitlements.Mutation.Form.Descriptions.aggregationMethod',
                      )}
                      options={aggregationMethodOptions}
                      getOptionValue={getSelectOptionValue}
                      getOptionLabel={(option: unknown) =>
                        t(getSelectOptionLabel(option))
                      }
                      // A combined entitlement is always summed: shown, and greyed.
                      disabled={
                        Boolean(entitlement) || usageSource === 'COMBINED_USAGE'
                      }
                    />
                  )}
                </form.AppField>
              )}
              {type === 'NUMBER' ? (
                <EntitlementLimitScopeField
                  combined={usageSource === 'COMBINED_USAGE'}
                  entitlement={entitlement}
                  form={form}
                />
              ) : null}
              {type === 'NUMBER_AI_CREDIT' ? (
                <form.AppField name="warningThresholdPercent">
                  {() => (
                    <FormField<number | undefined>
                      label={t('AI.warningThreshold')}
                      description={t('AI.Minimal.thresholdHelp')}
                    >
                      {(field) => (
                        <FormControl>
                          <NumberInput
                            value={field.value ?? null}
                            min={0}
                            max={100}
                            step={1}
                            onValueChange={(value) =>
                              field.handleChange(value ?? undefined)
                            }
                            onBlur={field.handleBlur}
                            aria-invalid={field.hasError}
                          />
                        </FormControl>
                      )}
                    </FormField>
                  )}
                </form.AppField>
              ) : null}
              {type === 'NUMBER' && usageSource === 'COMBINED_USAGE' ? null : (
                <EntitlementResetPeriodFields
                  entitlement={entitlement}
                  form={form}
                />
              )}
              {type === 'NUMBER_AI_CREDIT' ? (
                <form.Subscribe
                  selector={(state: any) => [
                    state.values.unitPlural,
                    state.values.saleUnitFactor,
                  ]}
                >
                  {([unit, factor]: any[]) => (
                    <FormDetails
                      form={form}
                      names={[
                        'unitSingular',
                        'unitPlural',
                        'saleUnitSingular',
                        'saleUnitPlural',
                        'saleUnitFactor',
                      ]}
                      title={`${t('AI.Minimal.unitsDetails')}${unit ? ` · ${unit}` : ''}${factor != null ? ` · ×${factor}` : ''}`}
                    >
                      <EntitlementUnitFields form={form} />
                    </FormDetails>
                  )}
                </form.Subscribe>
              ) : (
                <EntitlementUnitFields form={form} />
              )}
            </>
          ) : null
        }
      </form.Subscribe>
    </div>
  );
}
