import { describe, expect, it } from 'vite-plus/test';
import { buildDeploymentZoneEditRedirect } from './edit';

describe('buildDeploymentZoneEditRedirect', () => {
  it('leads an old edit link to the page of the zone, where its fields are edited', () => {
    const redirectOptions = buildDeploymentZoneEditRedirect('production-eu');

    expect(redirectOptions.to).toBe('/releases/deployment-zones/$zoneSlug');
    expect(redirectOptions.params).toEqual({ zoneSlug: 'production-eu' });
    expect(redirectOptions.replace).toBe(true);
    expect(redirectOptions).not.toHaveProperty('search');
  });
});
