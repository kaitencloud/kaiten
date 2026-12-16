import { describe, expect, it } from 'vite-plus/test';
import type { DashboardSummary } from '@/api-client';
import { buildOfferAttention, offerQuietChecks } from '../attention';
import { summaryWith, t } from './summary-fixtures';

const version = (
  slug: string,
  lifecycleState: string,
  instances: number,
  isDefault = false,
) => ({ instances, isDefault, lifecycleState, name: slug, slug, version: 1 });

const flag = (name: string, enabled: boolean, evaluations: number) => ({
  enabled,
  evaluations,
  name,
  slug: name,
});

function offerSummary(
  versions: ReturnType<typeof version>[],
  perFlag?: ReturnType<typeof flag>[],
  auditTrailDays = 30,
) {
  return {
    ...summaryWith({}, { auditTrailDays }),
    featureFlags: perFlag ? { perFlag } : undefined,
    licenses: {
      mix: [{ familySlug: 'pro', instances: 0, versions }],
    },
  } as unknown as DashboardSummary;
}

describe('the offer attention', () => {
  it('draws one line per archived version still in use, with the instances on it', () => {
    const lines = buildOfferAttention(
      offerSummary([
        version('pro-v1', 'ARCHIVED', 3),
        version('pro-v2', 'ARCHIVED', 0),
        version('pro-v3', 'PUBLISHED', 5, true),
      ]),
      t,
      'en',
    );

    expect(lines).toMatchObject([
      {
        action: { to: '/catalog/licenses/pro-v1' },
        count: 3,
        detail:
          'Pages.Dashboard.attention.lines.archived.defaultIs {"name":"pro-v3"}',
        id: 'archived-pro-v1',
      },
    ]);
  });

  it('counts the flags that are on and were not evaluated, never the ones that are off', () => {
    const lines = buildOfferAttention(
      offerSummary(
        [],
        [flag('used', true, 4), flag('idle', true, 0), flag('off', false, 0)],
        7,
      ),
      t,
      'en',
    );

    expect(lines).toMatchObject([
      {
        action: {
          search: { range: '30d', signal: 'never-evaluated' },
          to: '/feature-flags',
        },
        count: 1,
        detail: 'idle',
        id: 'never-evaluated',
      },
    ]);
    // The days the trail keeps, not the period asked for.
    expect(lines[0].title).toContain('lastDays');
  });

  it('names three flags and counts the rest', () => {
    const [line] = buildOfferAttention(
      offerSummary(
        [],
        ['a', 'b', 'c', 'd', 'e'].map((name) => flag(name, true, 0)),
      ),
      t,
      'en',
    );

    expect(line.count).toBe(5);
    expect(line.detail).toBe(
      'a, b, c, and Pages.Dashboard.attention.more {"count":2}',
    );
  });

  it('names the checks that found nothing, and not the flags it could not read', () => {
    expect(offerQuietChecks(offerSummary([], []), t)).toEqual([
      'Pages.Dashboard.attention.checks.archivedVersions',
      'Pages.Dashboard.attention.checks.neverEvaluated',
    ]);
    expect(offerQuietChecks(offerSummary([]), t)).toEqual([
      'Pages.Dashboard.attention.checks.archivedVersions',
    ]);
  });
});
