import { describe, expect, it } from 'vite-plus/test';
import {
  featureWarningKey,
  featureWarningText,
} from '../feature-stage-warnings';

const ZONES = 'Pages.Features.Stage.Warnings.ARCHIVED_WITH_CARRYING_ZONES';

const EU = { name: 'EU production', slug: 'eu-production' };
const US = { name: 'US production', slug: 'us-production' };
const STAGING = { name: 'Staging', slug: 'staging' };

const zonesWarning = (zones?: (typeof EU)[], zoneCount?: number) => ({
  code: 'ARCHIVED_WITH_CARRYING_ZONES',
  message: 'The API’s own sentence.',
  zoneCount,
  zones,
});

describe('featureWarningKey', () => {
  it('has a text for each of the three codes the API raises', () => {
    expect(featureWarningKey('GA_WITHOUT_CARRIER')).toBe(
      'Pages.Features.Stage.Warnings.GA_WITHOUT_CARRIER',
    );
    expect(featureWarningKey('ARCHIVED_WITH_GRANTED_INSTANCES', 3)).toBe(
      'Pages.Features.Stage.Warnings.ARCHIVED_WITH_GRANTED_INSTANCES.counted',
    );
    expect(featureWarningKey('ARCHIVED_WITH_CARRYING_ZONES', 2)).toBe(
      `${ZONES}.counted`,
    );
  });

  it('has a text that names the zones, for a warning that comes with their names', () => {
    expect(featureWarningKey('ARCHIVED_WITH_CARRYING_ZONES', 2, true)).toBe(
      `${ZONES}.named`,
    );
  });

  it.each([undefined, 0, -2, 1.5, Number.NaN])(
    'has the text without a number when the zones warning carries %s',
    (count) => {
      expect(featureWarningKey('ARCHIVED_WITH_CARRYING_ZONES', count)).toBe(
        `${ZONES}.uncounted`,
      );
    },
  );

  it('has no text that names anything for a code that names nothing', () => {
    expect(featureWarningKey('GA_WITHOUT_CARRIER', undefined, true)).toBe(
      'Pages.Features.Stage.Warnings.GA_WITHOUT_CARRIER',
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

describe('featureWarningText', () => {
  it('counts the zones by their own number, not by that of the Instances', () => {
    const warning = { ...zonesWarning(undefined, 2), instanceCount: 7 };

    expect(featureWarningText(warning, 'en')).toMatchObject({
      key: `${ZONES}.counted`,
      values: { count: 2 },
    });
  });

  it.each([
    ['en', [EU], 'EU production'],
    ['en', [US, EU], 'US production and EU production'],
    ['en', [US, STAGING, EU], 'US production, Staging, and EU production'],
    ['fr', [US, EU], 'US production et EU production'],
    ['fr', [US, STAGING, EU], 'US production, Staging et EU production'],
  ])(
    'lists the names as %s lists things, in the order given: %#',
    (language, zones, names) => {
      expect(
        featureWarningText(zonesWarning(zones, zones.length), language),
      ).toEqual({
        key: `${ZONES}.named`,
        values: { count: zones.length, zones: names },
      });
    },
  );

  it.each([
    ['en', 'Alpha (alpha-eu), Alpha (alpha-us), and Zulu'],
    ['fr', 'Alpha (alpha-eu), Alpha (alpha-us) et Zulu'],
  ])(
    'tells two zones of one name apart by their slugs, and leaves a name alone as it is, in %s',
    (language, names) => {
      const zones = [
        { name: 'Alpha', slug: 'alpha-eu' },
        { name: 'Alpha', slug: 'alpha-us' },
        { name: 'Zulu', slug: 'zulu' },
      ];

      expect(
        featureWarningText(zonesWarning(zones, 3), language)?.values.zones,
      ).toBe(names);
    },
  );

  it('shows no slug when every zone has a name of its own', () => {
    const zones = [
      { name: 'Alpha', slug: 'alpha-eu' },
      { name: 'Bravo', slug: 'alpha-us' },
      { name: 'Zulu', slug: 'zulu' },
    ];

    expect(featureWarningText(zonesWarning(zones, 3), 'en')?.values.zones).toBe(
      'Alpha, Bravo, and Zulu',
    );
  });

  it('names nothing for a warning with an empty list of zones', () => {
    expect(featureWarningText(zonesWarning([], 1), 'en')?.key).toBe(
      `${ZONES}.counted`,
    );
  });

  it('has nothing to say of a code it does not know', () => {
    expect(
      featureWarningText(
        { code: 'FUTURE_CODE', message: 'Said by the API.', zones: [EU] },
        'en',
      ),
    ).toBeUndefined();
  });
});
