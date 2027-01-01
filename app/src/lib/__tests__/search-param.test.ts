import { defaultParseSearch } from '@tanstack/react-router';
import { describe, expect, it } from 'vite-plus/test';
import { searchValueAsText } from '../search-param';

/** A parameter of a bare address, as the router reads it. */
const parsed = (query: string, name: string) =>
  (defaultParseSearch(query) as Record<string, unknown>)[name];

describe('searchValueAsText', () => {
  it('gives the text of a number and of a boolean', () => {
    expect([2024, 0, true, false].map(searchValueAsText)).toEqual([
      '2024',
      '0',
      'true',
      'false',
    ]);
  });

  it('leaves a text and what is not one value as it is', () => {
    for (const value of ['api-calls', '007', '', null, undefined, ['a'], {}]) {
      expect(searchValueAsText(value)).toBe(value);
    }
  });

  it('leaves a fraction and a number past the safe integers as they are', () => {
    for (const value of [1.5, Infinity, 12345678901234567000]) {
      expect(searchValueAsText(value)).toBe(value);
    }
  });

  it('reads what the router parsed from a bare address', () => {
    expect(searchValueAsText(parsed('?history=2024', 'history'))).toBe('2024');
  });

  it('reads a number written another way as the integer it is worth', () => {
    expect(searchValueAsText(parsed('?resource=1.0', 'resource'))).toBe('1');
  });
});
