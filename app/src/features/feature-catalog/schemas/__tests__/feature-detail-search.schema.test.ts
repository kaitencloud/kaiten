import { describe, expect, it } from 'vite-plus/test';
import { featureDetailSearchSchema } from '../feature-detail-search.schema';

const read = (search: Record<string, unknown>) =>
  featureDetailSearchSchema.parse(search);

describe('what the address of the page of a Feature says', () => {
  it('is that every switch is off when it holds no parameter', () => {
    expect(read({})).toStrictEqual({});
  });

  it.each([
    ['endedFlags', { endedFlags: true }],
    ['endedEntitlements', { endedEntitlements: true }],
    ['endedReleases', { endedReleases: true }],
  ])('turns one switch on with %s alone', (_parameter, search) => {
    expect(read(search)).toStrictEqual(search);
  });

  it('turns every one on with every parameter', () => {
    const search = {
      endedEntitlements: true,
      endedFlags: true,
      endedReleases: true,
    };

    expect(read(search)).toStrictEqual(search);
  });

  // The router reads `?endedFlags=true` as the boolean, and anything else as what it spells.
  it.each([false, 'true', 'yes', 1, 0, '', null, [true], { on: true }])(
    'reads %j as off, with no error',
    (value) => {
      const search = read({
        endedEntitlements: value,
        endedFlags: value,
        endedReleases: value,
      });

      expect(search.endedEntitlements).toBeUndefined();
      expect(search.endedFlags).toBeUndefined();
      expect(search.endedReleases).toBeUndefined();
    },
  );

  it('drops a wrong parameter and keeps the other', () => {
    expect(read({ endedEntitlements: true, endedFlags: 'no' })).toEqual({
      endedEntitlements: true,
    });
  });
});
