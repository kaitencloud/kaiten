import { describe, expect, it } from 'vite-plus/test';
import {
  buildEntitlement,
  buildFeatureEntitlementLink,
} from '../../../../../e2e/app/_support/fixtures';
import { linkableEntitlements } from '../feature-entitlement-links';

const SEATS = buildEntitlement({ name: 'Seats', slug: 'seats' });
const AI_CREDITS = buildEntitlement({
  name: 'AI credits',
  slug: 'ai-credits',
  type: 'NUMBER_AI_CREDIT',
});
const COMBINED = {
  ...buildEntitlement({ name: 'Total usage', slug: 'total-usage' }),
  usageSource: 'COMBINED_USAGE' as const,
};

const slugsOf = (entitlements: ReturnType<typeof linkableEntitlements>) =>
  entitlements.map((entitlement) => entitlement.slug);

describe('the entitlements a Feature can be linked to', () => {
  it('leaves out an AI credit entitlement while AI is not available, as the API does not list it then', () => {
    const all = [SEATS, AI_CREDITS];

    expect(slugsOf(linkableEntitlements(all, [], false))).toEqual(['seats']);
    expect(slugsOf(linkableEntitlements(all, [], true))).toEqual([
      'seats',
      'ai-credits',
    ]);
  });

  it('leaves out a combined entitlement and one the Feature is live linked to, whether AI is available or not', () => {
    const link = buildFeatureEntitlementLink({
      entitlement: { name: 'Seats', slug: 'seats' },
    });

    for (const aiAvailable of [false, true]) {
      expect(
        slugsOf(
          linkableEntitlements(
            [SEATS, COMBINED, AI_CREDITS],
            [link],
            aiAvailable,
          ),
        ),
      ).toEqual(aiAvailable ? ['ai-credits'] : []);
    }
  });
});
