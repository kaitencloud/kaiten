import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vite-plus/test';
import {
  getInstanceStatusFilterOptions,
  getInstanceStatusLabel,
} from '../instance-status';

const translateFallback = ((_: string, fallback?: string) =>
  fallback) as TFunction;

describe('instance status utils', () => {
  it('builds translated filter options for the instances table', () => {
    expect(getInstanceStatusFilterOptions(translateFallback)).toEqual([
      { label: 'Healthy', value: 'HEALTHY' },
      { label: 'Degraded', value: 'DEGRADED' },
      { label: 'Incident', value: 'INCIDENT' },
      { label: 'Maintenance', value: 'MAINTENANCE' },
    ]);
  });

  it('returns a label for each operational status', () => {
    expect(getInstanceStatusLabel(translateFallback, 'INCIDENT')).toBe(
      'Incident',
    );
  });
});
