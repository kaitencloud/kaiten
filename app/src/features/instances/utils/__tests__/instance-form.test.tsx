import { describe, expect, it } from 'vite-plus/test';
import type { License } from '@/api-client';
import { instanceFormValuesToInstanceInput } from '../instance-form.shared';

// Test data
const mockInstanceFormValues = {
  name: 'Test Instance',
  description: 'Test Description',
  customerId: 'customer-1',
  slug: '',
  deploymentZoneId: '',
  licenseSlug: 'license-slug-1',
  licenseDate: {
    from: new Date('2024-01-01'),
    to: new Date('2024-12-31'),
  },
  metadata: { owner: 'team-platform', tier: 'gold' },
  lifecycleStage: '',
};

const mockLicenses: License[] = [
  {
    id: 'license-1',
    slug: 'license-slug-1',
    name: 'Test License',
    description: 'Test License Description',
    isDefault: false,
    type: 'PAID',
  } as License,
];

describe('InstanceForm - Helper Functions', () => {
  describe('instanceFormValuesToInstanceInput', () => {
    it('should transform form values to InstanceInput correctly', () => {
      const result = instanceFormValuesToInstanceInput(
        mockInstanceFormValues,
        mockLicenses,
      );

      expect(result).toEqual({
        name: 'Test Instance',
        description: 'Test Description',
        customerId: 'customer-1',
        licenseId: 'license-1',
        startLicenseDate: '2024-01-01T00:00:00.000Z',
        endLicenseDate: '2024-12-31T00:00:00.000Z',
        metadata: { owner: 'team-platform', tier: 'gold' },
      });
    });

    // Instance metadata is tolerant: a key no field declares is legitimate,
    // so the body carries the form value through untouched.
    it('should send the metadata the form carries, undeclared keys included', () => {
      const values = {
        ...mockInstanceFormValues,
        metadata: { tier: 'gold', reported_by_saas: 'agent-1' },
      };

      const result = instanceFormValuesToInstanceInput(values, mockLicenses);
      expect(result.metadata).toEqual({
        tier: 'gold',
        reported_by_saas: 'agent-1',
      });
    });

    it('should convert dates to ISO strings correctly', () => {
      const fromDate = new Date('2024-06-15T10:30:00Z');
      const toDate = new Date('2025-06-15T15:45:00Z');

      const values = {
        ...mockInstanceFormValues,
        licenseDate: { from: fromDate, to: toDate },
      };

      const result = instanceFormValuesToInstanceInput(values, mockLicenses);
      expect(result.startLicenseDate).toBe('2024-06-15T10:30:00.000Z');
      expect(result.endLicenseDate).toBe('2025-06-15T15:45:00.000Z');
    });

    it('should omit an empty slug so the API generates one', () => {
      const result = instanceFormValuesToInstanceInput(
        mockInstanceFormValues,
        mockLicenses,
      );

      expect(result.slug).toBeUndefined();
    });

    it('should keep a provided slug (trimmed)', () => {
      const result = instanceFormValuesToInstanceInput(
        { ...mockInstanceFormValues, slug: '  acme-prod  ' },
        mockLicenses,
      );

      expect(result.slug).toBe('acme-prod');
    });

    // The zone is optional on create: an instance can be created orphan and
    // deployed later from the list or its detail page.
    it('should omit an empty deployment zone', () => {
      const result = instanceFormValuesToInstanceInput(
        mockInstanceFormValues,
        mockLicenses,
      );

      expect(result.deploymentZoneId).toBeUndefined();
    });

    it('should keep the selected deployment zone', () => {
      const result = instanceFormValuesToInstanceInput(
        { ...mockInstanceFormValues, deploymentZoneId: 'zone-1' },
        mockLicenses,
      );

      expect(result.deploymentZoneId).toBe('zone-1');
    });
  });
});
