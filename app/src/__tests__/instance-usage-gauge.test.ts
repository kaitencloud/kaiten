import { describe, expect, it } from 'vite-plus/test';
import { projectUsage, warningBoundary } from '@/domains/entitlement-usage';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import { createUsageGaugeModels, USAGE_GAUGE_NOW } from '../../e2e/app/_support/model/instance-usage-gauge';

useFixedDate(USAGE_GAUGE_NOW);

describe('the usage gauge world', () => {
  it.each(['combined', 'sources', 'ai-credits'])('%s would have a date and a warning without its scope guard', (slug) => {
    const { instances, entitlements } = createUsageGaugeModels();
    const usage = instances.getEntitlementsUsageMetrics('acme-prod').find((row) => row.entitlementSlug === slug);
    const definition = entitlements.listEntitlements().find((row) => row.slug === slug);
    expect(usage).toBeDefined();
    expect(definition).toBeDefined();
    if (!usage || !definition || usage.value.type !== 'number' || usage.limit?.type !== 'number') throw new Error('Expected a counted usage row');
    expect(usage.currentPeriodStart).toBe('2026-11-01T00:00:00Z');
    expect(usage.currentPeriodEnd).toBe('2026-12-01T00:00:00Z');
    expect(definition.warningThresholdPercent).toBe(80);
    const projection = projectUsage({
      used: usage.value.value, limit: usage.limit.value,
      limitCapExceededOveragePercent: usage.limitCapExceededOveragePercent,
      aggregationMethod: definition.aggregationMethod,
      windowStart: usage.currentPeriodStart, windowEnd: usage.currentPeriodEnd, now: USAGE_GAUGE_NOW,
    });
    expect(projection).toMatchObject({ kind: 'pace', grant: { kind: 'ON' } });
    expect(warningBoundary(usage.limit.value, definition.warningThresholdPercent)).toBeGreaterThan(0);
    if (slug === 'combined') {
      expect(usage.value.value).toBe(1650);
      expect(usage.limit.value).toBe(2000);
      expect(usage.sources).toHaveLength(2);
    }
    if (slug === 'sources') expect(usage.resources).toEqual({ count: 1, atLimit: 0 });
    if (slug === 'ai-credits') expect(definition.type).toBe('NUMBER_AI_CREDIT');
  });
});
