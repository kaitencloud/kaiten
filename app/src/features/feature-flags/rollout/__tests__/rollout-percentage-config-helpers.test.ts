import { describe, expect, it } from 'vite-plus/test';
import {
  addVariantToDistribution,
  equalizeDistribution,
  redistributeDistribution,
  removeVariantFromDistribution,
} from '../logic/rollout-percentage-config-helpers';

type Distribution = Record<string, number>;

const sumOf = (distribution: Distribution) =>
  Object.values(distribution).reduce((sum, value) => sum + value, 0);

/**
 * What every distribution the helpers hand back must be, whatever it was given:
 * whole percentages, none of them negative or NaN, adding up to exactly 100.
 * Returns what is wrong with it, or nothing: the sweeps below check thousands of
 * distributions, and collect the failures instead of asserting on each.
 */
function violationOf(distribution: Distribution): string | undefined {
  for (const [name, value] of Object.entries(distribution)) {
    if (!Number.isInteger(value) || value < 0) {
      return `${name} is ${value}`;
    }
  }
  const sum = sumOf(distribution);
  return sum === 100 ? undefined : `adds up to ${sum}`;
}

const sameKeys = (distribution: Distribution, keys: string[]) =>
  Object.keys(distribution).join() === keys.join();

/** Every distribution of `size` variants over these weights. */
function distributionsOf(size: number, weights: number[]): Distribution[] {
  let distributions: Distribution[] = [{}];
  for (let index = 0; index < size; index += 1) {
    distributions = distributions.flatMap((distribution) =>
      weights.map((weight) => ({ ...distribution, [`v${index}`]: weight })),
    );
  }
  return distributions;
}

const WEIGHTS = [0, 1, 3, 10, 33, 50, 99, 100];

describe('redistributeDistribution', () => {
  it('keeps the other variants as they are when the change already adds up to 100', () => {
    expect(
      redistributeDistribution({ a: 50, b: 30, c: 10 }, 'c', 20),
    ).toEqual({ a: 50, b: 30, c: 20 });
  });

  it('scales every variant, the moved one included, back to 100', () => {
    // 70 + 50 = 120: 58.33 and 41.67, the larger fraction taking the odd point
    expect(redistributeDistribution({ a: 50, b: 50 }, 'a', 70)).toEqual({
      a: 58,
      b: 42,
    });
  });

  it('hands the points lost to rounding to the largest fractions', () => {
    // 1 + 1 + 1: a third each, one point left over
    const result = redistributeDistribution({ a: 1, b: 1, c: 1 }, 'a', 1);
    expect(sumOf(result)).toBe(100);
    expect(Object.values(result).sort()).toEqual([33, 33, 34]);
  });

  it('gives a lone variant the whole distribution', () => {
    expect(redistributeDistribution({ a: 100 }, 'a', 40)).toEqual({ a: 100 });
  });

  it('does not produce NaN when every variant is brought down to 0', () => {
    const result = redistributeDistribution({ a: 100, b: 0, c: 0 }, 'a', 0);

    expect(Object.values(result).some(Number.isNaN)).toBe(false);
    expect(result).toEqual({ a: 33, b: 33, c: 34 });
  });

  it('does not produce NaN when a lone variant is brought down to 0', () => {
    expect(redistributeDistribution({ a: 100 }, 'a', 0)).toEqual({ a: 100 });
  });

  it('does not produce NaN when it starts from nothing at all', () => {
    expect(redistributeDistribution({ a: 0, b: 0 }, 'a', 0)).toEqual({
      a: 50,
      b: 50,
    });
  });

  it.each([1, 2, 3])(
    'adds up to exactly 100 for every move of a slider, over %i variants',
    (size) => {
      const violations: string[] = [];
      for (const distribution of distributionsOf(size, WEIGHTS)) {
        for (const newValue of [0, 1, 7, 33, 50, 99, 100]) {
          const result = redistributeDistribution(distribution, 'v0', newValue);
          const violation =
            violationOf(result) ??
            (sameKeys(result, Object.keys(distribution))
              ? undefined
              : `has the keys ${Object.keys(result)}`);
          if (violation) {
            violations.push(
              `${JSON.stringify(distribution)}, v0 to ${newValue}: ${violation}`,
            );
          }
        }
      }
      expect(violations).toEqual([]);
    },
  );
});

describe('addVariantToDistribution', () => {
  it('gives the first variant the whole distribution', () => {
    expect(addVariantToDistribution({}, 'a')).toEqual({ a: 100 });
  });

  it('shares the distribution equally, the new variant taking what is left over', () => {
    expect(addVariantToDistribution({ a: 100 }, 'b')).toEqual({ a: 50, b: 50 });
    expect(addVariantToDistribution({ a: 50, b: 50 }, 'c')).toEqual({
      a: 33,
      b: 33,
      c: 34,
    });
    expect(addVariantToDistribution({ a: 25, b: 25, c: 25, d: 25 }, 'e')).toEqual(
      { a: 20, b: 20, c: 20, d: 20, e: 20 },
    );
  });

  it('does not keep the weights the variants had', () => {
    expect(addVariantToDistribution({ a: 90, b: 10 }, 'c')).toEqual({
      a: 33,
      b: 33,
      c: 34,
    });
    expect(addVariantToDistribution({ a: 30 }, 'b')).toEqual({ a: 50, b: 50 });
  });

  it('puts the whole remainder on the new variant', () => {
    expect(
      addVariantToDistribution({ a: 1, b: 1, c: 1, d: 1, e: 1, f: 1 }, 'g'),
    ).toEqual({ a: 14, b: 14, c: 14, d: 14, e: 14, f: 14, g: 16 });
  });

  it('leaves a distribution that already has the variant as it is', () => {
    const distribution = { a: 70, b: 30 };

    expect(addVariantToDistribution(distribution, 'b')).toBe(distribution);
  });

  it.each(['constructor', 'toString', 'valueOf'])(
    'adds a variant named %s, which no distribution has yet',
    (name) => {
      const result = addVariantToDistribution({ a: 100 }, name);

      expect(Object.keys(result)).toEqual(['a', name]);
      expect(Object.getOwnPropertyDescriptor(result, name)?.value).toBe(50);
      expect(sumOf(result)).toBe(100);
    },
  );

  it('leaves a distribution that has the variant at 0% as it is', () => {
    const distribution = { a: 100, b: 0 };

    expect(addVariantToDistribution(distribution, 'b')).toEqual({
      a: 100,
      b: 0,
    });
  });

  it.each([0, 1, 2, 3, 4, 6, 8])(
    'adds up to exactly 100 after the variant joins %i others',
    (size) => {
      const violations: string[] = [];
      for (const distribution of distributionsOf(size, [0, 1, 50, 100])) {
        const result = addVariantToDistribution(distribution, 'joiner');
        const violation =
          violationOf(result) ??
          (sameKeys(result, [...Object.keys(distribution), 'joiner'])
            ? undefined
            : `has the keys ${Object.keys(result)}`);
        if (violation) {
          violations.push(`${JSON.stringify(distribution)}: ${violation}`);
        }
      }
      expect(violations).toEqual([]);
    },
  );
});

describe('removeVariantFromDistribution', () => {
  it('scales the variants that stay back up to 100', () => {
    expect(
      removeVariantFromDistribution({ a: 30, b: 30, c: 40 }, 'c'),
    ).toEqual({ a: 50, b: 50 });
    expect(
      removeVariantFromDistribution({ a: 20, b: 20, c: 60 }, 'a'),
    ).toEqual({ b: 25, c: 75 });
  });

  it('gives the first variant that stays the points lost to rounding', () => {
    // 33 / 66 and 33 / 66 are exactly half; 10 / 30, 10 / 30 and 10 / 30 are not
    expect(
      removeVariantFromDistribution({ a: 10, b: 10, c: 10, d: 70 }, 'd'),
    ).toEqual({ a: 34, b: 33, c: 33 });
  });

  it('shares 100 equally between the variants that stay when they were all at 0', () => {
    expect(
      removeVariantFromDistribution({ a: 0, b: 0, c: 0 }, 'c'),
    ).toEqual({ a: 50, b: 50 });
    expect(
      removeVariantFromDistribution({ a: 0, b: 0, c: 0, d: 0 }, 'd'),
    ).toEqual({ a: 34, b: 33, c: 33 });
  });

  it('shares 100 equally when the variant that goes held everything', () => {
    expect(
      removeVariantFromDistribution({ a: 100, b: 0, c: 0 }, 'a'),
    ).toEqual({ b: 50, c: 50 });
  });

  it('gives the last variant that stays the whole distribution', () => {
    expect(removeVariantFromDistribution({ a: 40, b: 60 }, 'a')).toEqual({
      b: 100,
    });
    expect(removeVariantFromDistribution({ a: 0, b: 0 }, 'a')).toEqual({
      b: 100,
    });
  });

  it('leaves nothing when the last variant goes', () => {
    expect(removeVariantFromDistribution({ a: 100 }, 'a')).toEqual({});
  });

  it('does not change the distribution it is given', () => {
    const distribution = { a: 30, b: 30, c: 40 };

    removeVariantFromDistribution(distribution, 'c');

    expect(distribution).toEqual({ a: 30, b: 30, c: 40 });
  });

  it.each([2, 3, 4])(
    'adds up to exactly 100 after one of %i variants goes, whichever it is',
    (size) => {
      const violations: string[] = [];
      for (const distribution of distributionsOf(size, WEIGHTS)) {
        for (const removed of Object.keys(distribution)) {
          const result = removeVariantFromDistribution(distribution, removed);
          const violation =
            violationOf(result) ??
            (sameKeys(
              result,
              Object.keys(distribution).filter((name) => name !== removed),
            )
              ? undefined
              : `has the keys ${Object.keys(result)}`);
          if (violation) {
            violations.push(
              `${JSON.stringify(distribution)} without ${removed}: ${violation}`,
            );
          }
        }
      }
      expect(violations).toEqual([]);
    },
  );
});

describe('equalizeDistribution', () => {
  it('leaves an empty distribution empty', () => {
    expect(equalizeDistribution({})).toEqual({});
  });

  it('gives a lone variant the whole distribution', () => {
    expect(equalizeDistribution({ a: 20 })).toEqual({ a: 100 });
  });

  it('gives every variant the same share when 100 divides evenly', () => {
    expect(equalizeDistribution({ a: 90, b: 10 })).toEqual({ a: 50, b: 50 });
    expect(equalizeDistribution({ a: 1, b: 2, c: 3, d: 4 })).toEqual({
      a: 25,
      b: 25,
      c: 25,
      d: 25,
    });
  });

  it('gives the last variant what is left over when it does not', () => {
    expect(equalizeDistribution({ a: 0, b: 0, c: 0 })).toEqual({
      a: 33,
      b: 33,
      c: 34,
    });
    expect(
      equalizeDistribution({ a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0 }),
    ).toEqual({ a: 14, b: 14, c: 14, d: 14, e: 14, f: 14, g: 16 });
  });

  it.each([1, 2, 3, 4, 6, 7])(
    'adds up to exactly 100 over %i variants, whatever they were at',
    (size) => {
      const violations: string[] = [];
      for (const distribution of distributionsOf(size, [0, 1, 50, 100])) {
        const result = equalizeDistribution(distribution);
        const violation =
          violationOf(result) ??
          (sameKeys(result, Object.keys(distribution))
            ? undefined
            : `has the keys ${Object.keys(result)}`);
        if (violation) {
          violations.push(`${JSON.stringify(distribution)}: ${violation}`);
        }
      }
      expect(violations).toEqual([]);
    },
  );
});
