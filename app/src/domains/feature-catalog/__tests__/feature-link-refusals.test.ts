import { describe, expect, it } from 'vite-plus/test';
import { linkRefusalOf } from '../logic/feature-link-refusals';

describe('linkRefusalOf', () => {
  it.each([
    'LinkFeatureToFlag.NotFound',
    'UnlinkFeatureFromFlag.NotFound',
    'LinkFeatureToEntitlement.NotFound',
    'UnlinkFeatureFromEntitlement.NotFound',
    'LinkFeatureToRelease.NotFound',
    'UnlinkFeatureFromRelease.NotFound',
  ])('says the Feature is gone for %s', (code) => {
    expect(linkRefusalOf({ code, detail: 'x', status: 404 })).toBe('feature');
  });

  it.each([
    'LinkFeatureToFlag.FlagNotFound',
    'LinkFeatureToFlag.FlagLinkedElsewhere',
    'UnlinkFeatureFromFlag.FlagNotFound',
    'UnlinkFeatureFromFlag.NotLinked',
    'LinkFeatureToEntitlement.EntitlementNotFound',
    'UnlinkFeatureFromEntitlement.EntitlementNotFound',
    'UnlinkFeatureFromEntitlement.NotLinked',
    'LinkFeatureToRelease.ReleaseNotFound',
    'UnlinkFeatureFromRelease.ReleaseNotFound',
    'UnlinkFeatureFromRelease.NotLinked',
  ])('says what the Feature was to be linked to has changed for %s', (code) => {
    expect(linkRefusalOf({ code, detail: 'x', status: 409 })).toBe('object');
  });

  it.each([
    { code: 'LinkFeatureToFlag.InvalidRole', detail: 'x', status: 422 },
    { code: 'LinkFeatureToEntitlement.EntitlementIsCombined', detail: 'x', status: 422 },
    { code: 'AIUsage.Disabled', detail: 'x', status: 403 },
    new Error('offline'),
    undefined,
  ])('says nothing is out of date for %j', (error) => {
    expect(linkRefusalOf(error)).toBeNull();
  });
});
