import { describe, expect, it } from 'vite-plus/test';
import type { FeatureFlagFormValues } from '../../../types';
import { getFeatureFlagSubmitBlockers } from '../feature-flag-submit-blockers';

// A translator that returns the key, so a test names the reason it expects.
const t = (key: string) => key;

const REASONS = 'Pages.FeatureFlags.Mutation.Form.SubmitBlockers.Reasons';
const slugInvalid = `${REASONS}.slugInvalid`;
const slugRequired = `${REASONS}.slugRequired`;
const nameRequired = `${REASONS}.nameRequired`;
const atLeastOneVariant =
  'Pages.FeatureFlags.Mutation.Form.Step2.Errors.atLeastOneVariant';
const allVariantsMustBeValid =
  'Pages.FeatureFlags.Mutation.Form.Step2.Errors.allVariantsMustBeValid';

const validValues: FeatureFlagFormValues = {
  name: 'Checkout',
  description: null,
  slug: 'checkout',
  enabled: true,
  type: 'boolean',
  event_name: '',
  metadata: {},
  variants: [{ name: 'on', value: true }],
  default_variant: { type: 'basic', value: 'on' },
  targetings: [],
};

function blockersOf(values: Partial<FeatureFlagFormValues>) {
  return getFeatureFlagSubmitBlockers({
    isDirty: true,
    isEditMode: false,
    isSubmitting: false,
    isValid: true,
    isValidating: false,
    t,
    values: { ...validValues, ...values },
  });
}

describe('getFeatureFlagSubmitBlockers', () => {
  it('has nothing to say about a valid, changed flag', () => {
    expect(blockersOf({})).toEqual([]);
  });

  describe('slug', () => {
    it.each([
      ['two characters', 'ab'],
      ['a digit first and last', '1a1'],
      ['dashes inside', 'a-b-c'],
      ['exactly 100 characters', 'a'.repeat(100)],
    ])('accepts %s', (_label, slug) => {
      expect(blockersOf({ slug })).not.toContain(slugInvalid);
    });

    it.each([
      ['a single character', 'a'],
      ['101 characters', 'a'.repeat(101)],
      ['an upper-case letter', 'Checkout'],
      ['an upper-case letter inside', 'check-Out'],
      ['a trailing dash', 'checkout-'],
      ['a leading dash', '-checkout'],
      ['an underscore', 'check_out'],
      ['a space', 'check out'],
    ])('refuses %s', (_label, slug) => {
      expect(blockersOf({ slug })).toContain(slugInvalid);
    });

    it('asks for a slug rather than calling an empty one invalid', () => {
      const reasons = blockersOf({ slug: '' });

      expect(reasons).toContain(slugRequired);
      expect(reasons).not.toContain(slugInvalid);
    });

    it('treats a slug of spaces as missing', () => {
      const reasons = blockersOf({ slug: '   ' });

      expect(reasons).toContain(slugRequired);
      expect(reasons).not.toContain(slugInvalid);
    });
  });

  describe('name', () => {
    it('asks for a name when it is empty or only spaces', () => {
      expect(blockersOf({ name: '' })).toContain(nameRequired);
      expect(blockersOf({ name: '   ' })).toContain(nameRequired);
    });

    it('reports a missing name once, although the schema says so too', () => {
      expect(
        blockersOf({ name: '' }).filter((reason) => reason === nameRequired),
      ).toHaveLength(1);
    });
  });

  describe('variants', () => {
    it('asks for a variant when there is none', () => {
      expect(blockersOf({ variants: null })).toContain(atLeastOneVariant);
      expect(blockersOf({ variants: [] })).toContain(atLeastOneVariant);
    });

    it.each([
      ['a name of spaces', { name: '  ', value: true }],
      ['no value', { name: 'on', value: undefined }],
      ['a null value', { name: 'on', value: null }],
      ['an empty string value', { name: 'on', value: '' }],
    ])('refuses a variant with %s', (_label, variant) => {
      expect(blockersOf({ variants: [variant] })).toContain(
        allVariantsMustBeValid,
      );
    });

    it('accepts a variant whose value is false or 0', () => {
      expect(
        blockersOf({
          variants: [
            { name: 'off', value: false },
            { name: 'zero', value: 0 },
          ],
        }),
      ).not.toContain(allVariantsMustBeValid);
    });
  });

  describe('state of the form', () => {
    const base = {
      isDirty: true,
      isEditMode: false,
      isSubmitting: false,
      isValid: true,
      isValidating: false,
      t,
      values: validValues,
    };

    it('says why an untouched form cannot be saved, by mode', () => {
      expect(
        getFeatureFlagSubmitBlockers({ ...base, isDirty: false }),
      ).toEqual([`${REASONS}.noChangesCreate`]);
      expect(
        getFeatureFlagSubmitBlockers({
          ...base,
          isDirty: false,
          isEditMode: true,
        }),
      ).toEqual([`${REASONS}.noChangesUpdate`]);
    });

    it('says a submission or a validation is under way', () => {
      expect(
        getFeatureFlagSubmitBlockers({ ...base, isSubmitting: true }),
      ).toEqual([`${REASONS}.submissionInProgress`]);
      expect(
        getFeatureFlagSubmitBlockers({ ...base, isValidating: true }),
      ).toEqual([`${REASONS}.validationInProgress`]);
    });

    it('falls back to a generic reason only when the form is invalid for no named one', () => {
      expect(getFeatureFlagSubmitBlockers({ ...base, isValid: false })).toEqual(
        [`${REASONS}.reviewForm`],
      );
      expect(
        getFeatureFlagSubmitBlockers({
          ...base,
          isValid: false,
          values: { ...validValues, name: '' },
        }),
      ).not.toContain(`${REASONS}.reviewForm`);
    });
  });
});
