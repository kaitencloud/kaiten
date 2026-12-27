import { defaultParseSearch } from '@tanstack/react-router';
import { describe, expect, it } from 'vite-plus/test';
import { Route as AddonGrantsRoute } from './addons/$addonSlug/entitlements';
import { Route as NewAddonRoute } from './addons/new/index';
import { Route as LicensesRoute } from './licenses/index';

// Parameters of the catalog that open a dialog on the record whose slug they hold. Typed without
// quotes, a slug such as `2024` or `true` reaches the route as a number or a boolean.
const CASES = [
  { route: AddonGrantsRoute, name: 'grant' },
  { route: LicensesRoute, name: 'familySettings' },
  { route: NewAddonRoute, name: 'family' },
];

describe.each(CASES)('the search parameter ?$name', ({ route, name }) => {
  const read = route.options.validateSearch as (
    search: Record<string, unknown>,
  ) => Record<string, unknown>;

  it.each(['2024', 'true'])('reads %s typed without quotes as text', (slug) => {
    expect(read(defaultParseSearch(`?${name}=${slug}`))).toEqual({
      [name]: slug,
    });
  });
});
