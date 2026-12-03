import { defineFormRecovery } from '@/functionals/form-recovery';
import {
  type EntitlementFormValues,
  entitlementFormSchema,
  isCombinedFormValues,
} from './entitlement-form.shared';

const limitScopeLabel = {
  key: 'Pages.Entitlements.Mutation.Form.Labels.limitScope',
};

/**
 * What the creation page of an entitlement keeps when it is left unsent, and
 * what it does not. Nothing here is a secret, a code entered once or a file,
 * so `omit` is empty: every field is stored as typed.
 *
 * `limitScope` is one of them, and it did not raise `version`: an input stored
 * before it existed has no value for it, which is read as the initial one (INSTANCE),
 * and what that input says stays true.
 *
 * The steps are those of `EntitlementCreatePage`, by id and in its order; the
 * fields of each one are those its schema asks for (`getIdentityStepValues`
 * for the first), so that a restore lands on the first step with something to
 * correct.
 */
export const entitlementRecovery = defineFormRecovery<EntitlementFormValues>({
  formId: 'entitlements.create',
  // 2: the values gained `usageSource` and `sources`, and a restore that lacks them
  // is offered with a warning that the form changed.
  version: 2,
  omit: [],
  steps: ['identity', 'type'],
  stepFields: {
    identity: [
      'name',
      'slug',
      'icon',
      'description',
      'groupSlugs',
      'userFacing',
      'displayOrder',
    ],
    type: [
      'type',
      'usageSource',
      'sources',
      'aggregationMethod',
      'limitScope',
      'warningThresholdPercent',
      'unitSingular',
      'unitPlural',
      'saleUnitSingular',
      'saleUnitPlural',
      'saleUnitFactor',
      'resetPeriod',
      'resetAnchor',
    ],
  },
  schema: entitlementFormSchema,
  // An input stored before a combined entitlement was held at one counter per instance may
  // carry the pair the form no longer lets anyone choose: a combined usage and a limit that
  // applies to each resource. Resuming puts the values in with `reset`, which the listener of
  // the form does not hear, so the locked control would say RESOURCE until something else was
  // changed. `reconcile` runs once the restored values are in the form, with or without a list
  // of references to wait for, and says what it changed, as the restore does for a value it
  // reset: the person is told. A `version` would not mend it, only offer the input with a warning.
  reconcile: (values) =>
    isCombinedFormValues(values) && values.limitScope !== 'INSTANCE'
      ? {
          notes: [{ kind: 'reset', field: limitScopeLabel }],
          values: { ...values, limitScope: 'INSTANCE' },
        }
      : { notes: [], values },
  fieldLabels: {
    name: { key: 'Pages.Entitlements.Mutation.Form.Labels.name' },
    slug: { key: 'Pages.Entitlements.Mutation.Form.Labels.slug' },
    icon: { key: 'Pages.Entitlements.Mutation.Form.Labels.icon' },
    description: { key: 'Pages.Entitlements.Mutation.Form.Labels.description' },
    groupSlugs: { key: 'Pages.Entitlements.Mutation.Form.Labels.groups' },
    userFacing: { key: 'Pages.Entitlements.Mutation.Form.Labels.userFacing' },
    displayOrder: {
      key: 'Pages.Entitlements.Mutation.Form.Labels.displayOrder',
    },
    type: { key: 'Pages.Entitlements.Mutation.Form.Labels.type' },
    usageSource: {
      key: 'Pages.Entitlements.Mutation.Form.Labels.usageSource',
    },
    sources: { key: 'Pages.Entitlements.Mutation.Form.Labels.sources' },
    aggregationMethod: {
      key: 'Pages.Entitlements.Mutation.Form.Labels.aggregationMethod',
    },
    limitScope: limitScopeLabel,
    warningThresholdPercent: { key: 'AI.warningThreshold' },
    unitSingular: {
      key: 'Pages.Entitlements.Mutation.Form.Labels.unitSingular',
    },
    unitPlural: { key: 'Pages.Entitlements.Mutation.Form.Labels.unitPlural' },
    saleUnitSingular: {
      key: 'Pages.Entitlements.Mutation.Form.Labels.saleUnitSingular',
    },
    saleUnitPlural: {
      key: 'Pages.Entitlements.Mutation.Form.Labels.saleUnitPlural',
    },
    saleUnitFactor: {
      key: 'Pages.Entitlements.Mutation.Form.Labels.saleUnitFactor',
    },
    resetPeriod: { key: 'Pages.Entitlements.Mutation.Form.Labels.resetPeriod' },
    resetAnchor: { key: 'Pages.Entitlements.Mutation.Form.Labels.resetAnchor' },
  },
});
