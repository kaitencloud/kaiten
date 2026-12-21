import { describe, expect, it } from 'vite-plus/test';
import { featureWarningKey } from '../feature-stage-warnings';

describe('featureWarningKey', () => {
  it('has a text for the two codes the API raises', () => {
    expect(featureWarningKey('GA_WITHOUT_CARRIER')).toBe(
      'Pages.Features.Stage.Warnings.GA_WITHOUT_CARRIER',
    );
    expect(featureWarningKey('ARCHIVED_WITH_GRANTED_INSTANCES', 3)).toBe(
      'Pages.Features.Stage.Warnings.ARCHIVED_WITH_GRANTED_INSTANCES.counted',
    );
  });

  it('has the same text for one Instance as for several: the plural forms choose', () => {
    expect(featureWarningKey('ARCHIVED_WITH_GRANTED_INSTANCES', 1)).toBe(
      featureWarningKey('ARCHIVED_WITH_GRANTED_INSTANCES', 40),
    );
  });

  it.each([undefined, 0, -2, 1.5, Number.NaN])(
    'has the text without a number when the archived warning carries %s',
    (count) => {
      expect(featureWarningKey('ARCHIVED_WITH_GRANTED_INSTANCES', count)).toBe(
        'Pages.Features.Stage.Warnings.ARCHIVED_WITH_GRANTED_INSTANCES.uncounted',
      );
    },
  );

  it('does not take a number into account for a code that has no text without one', () => {
    expect(featureWarningKey('GA_WITHOUT_CARRIER', 3)).toBe(
      'Pages.Features.Stage.Warnings.GA_WITHOUT_CARRIER',
    );
  });

  it('has no text for a code it does not know, so that the API’s sentence is told', () => {
    expect(featureWarningKey('FUTURE_CODE', 3)).toBeUndefined();
    expect(featureWarningKey('toString')).toBeUndefined();
  });
});
