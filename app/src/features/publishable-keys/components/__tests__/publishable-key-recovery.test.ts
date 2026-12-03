import { describe, expect, it } from 'vite-plus/test';
import { initialPublishableKeyFormValues } from '../../schemas';
import { publishableKeyRecovery } from '../form/publishable-key-recovery';

describe('the recovery descriptor of the issue of a publishable key', () => {
  it('pins the identity of what is stored, and keeps the Turnstile secret out of it', () => {
    expect(publishableKeyRecovery.formId).toBe('publishableKeys.create');
    expect(publishableKeyRecovery.version).toBe(1);
    // A secret is written to the API and read by nobody: never to the device.
    expect(publishableKeyRecovery.omit).toEqual(['turnstileSecret']);
    expect(publishableKeyRecovery.steps).toBeUndefined();
  });

  it('names every field of the form, for the notes of a restore', () => {
    expect(Object.keys(publishableKeyRecovery.fieldLabels ?? {}).sort()).toEqual(
      Object.keys(initialPublishableKeyFormValues).sort(),
    );
  });
});
