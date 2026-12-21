import { describe, expect, it } from 'vite-plus/test';
import { featureDetailSearchSchema } from '../feature-detail-search.schema';

const read = (search: Record<string, unknown>) =>
  featureDetailSearchSchema.parse(search);

describe('what the address of the page of a Feature says', () => {
  it('is that both switches are off when it holds neither parameter', () => {
    expect(read({})).toStrictEqual({});
  });

  it.each([
    ['endedFlags', { endedFlags: true }],
    ['endedEntitlements', { endedEntitlements: true }],
  ])('turns one switch on with %s alone', (_parameter, search) => {
    expect(read(search)).toStrictEqual(search);
  });

  it('turns both on with both parameters', () => {
    const search = { endedEntitlements: true, endedFlags: true };

    expect(read(search)).toStrictEqual(search);
  });

  // The router reads `?endedFlags=true` as the boolean, and anything else as what it spells.
  it.each([false, 'true', 'yes', 1, 0, '', null, [true], { on: true }])(
    'reads %j as off, with no error',
    (value) => {
      const search = read({ endedEntitlements: value, endedFlags: value });

      expect(search.endedEntitlements).toBeUndefined();
      expect(search.endedFlags).toBeUndefined();
    },
  );

  it('drops a wrong parameter and keeps the other', () => {
    expect(read({ endedEntitlements: true, endedFlags: 'no' })).toEqual({
      endedEntitlements: true,
    });
  });
});
