import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { FORM_RECOVERY_DEFAULT_RETENTION_DAYS } from '@/lib/form-recovery';
import {
  type EntitlementFormValues,
  initialEntitlementFormValues,
} from '../entitlement-form.shared';
import { entitlementRecovery } from '../entitlement-recovery';

describe('the recovery descriptor of the entitlement creation page', () => {
  it('pins the identity of what is stored, and what is kept out of it', () => {
    expect(entitlementRecovery.formId).toBe('entitlements.create');
    expect(entitlementRecovery.version).toBe(2);
    // Nothing in the form is a secret, a code entered once or a file.
    expect(entitlementRecovery.omit).toEqual([]);
    expect(entitlementRecovery.steps).toEqual(['identity', 'type']);
  });

  it('keeps an input for the default of seven days', () => {
    expect(entitlementRecovery.retentionDays).toBeUndefined();
    expect(FORM_RECOVERY_DEFAULT_RETENTION_DAYS).toBe(7);
  });

  // The schema derives from the generated one of the API: a change of the contract
  // moves this snapshot, which is the cue to ask whether `version` must be raised,
  // since a stored input is read back through it.
  it('stores values of the shape its schema describes', () => {
    const schema = entitlementRecovery.schema;

    expect(schema).toBeDefined();
    expect(
      z.toJSONSchema(schema!, { io: 'input', unrepresentable: 'any' }),
    ).toMatchSnapshot();
  });

  // What a restore brings back that the form no longer lets anyone choose: the creation page's test
  // plays it through the recovery, and this is the rule itself.
  describe('what a restored input is brought to', () => {
    const restored = (
      values: Partial<EntitlementFormValues>,
    ): EntitlementFormValues => ({ ...initialEntitlementFormValues, ...values });
    const reconcile = (values: EntitlementFormValues) =>
      entitlementRecovery.reconcile!(values, {} as never);

    it('takes a combined usage that counts per resource back to one counter per instance, and says that it was reset', () => {
      const pair = restored({
        limitScope: 'RESOURCE',
        type: 'NUMBER',
        usageSource: 'COMBINED_USAGE',
      });

      const outcome = reconcile(pair);

      expect(outcome.values).toEqual({ ...pair, limitScope: 'INSTANCE' });
      expect(outcome.notes).toEqual([
        { field: entitlementRecovery.fieldLabels.limitScope, kind: 'reset' },
      ]);
    });

    it.each([
      [
        'a combined usage that counts per instance',
        { type: 'NUMBER', usageSource: 'COMBINED_USAGE' },
      ],
      [
        'a calculated usage that counts per resource',
        {
          limitScope: 'RESOURCE',
          type: 'NUMBER',
          usageSource: 'CALCULATED_USAGE',
        },
      ],
      [
        'a calculated usage that counts per instance',
        { type: 'NUMBER', usageSource: 'CALCULATED_USAGE' },
      ],
      // Only a NUMBER has the choice: what a flag still holds from a number is not read.
      [
        'a flag that kept both from a number',
        { limitScope: 'RESOURCE', type: 'BOOLEAN', usageSource: 'COMBINED_USAGE' },
      ],
    ] as const)('leaves %s as it is, and says nothing', (_name, values) => {
      const input = restored(values);

      expect(reconcile(input)).toEqual({ notes: [], values: input });
    });
  });
});
