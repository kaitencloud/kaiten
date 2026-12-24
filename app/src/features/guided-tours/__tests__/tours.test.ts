import { describe, expect, it } from 'vite-plus/test';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
// The generated route tree, as text: importing it would load every page of the console.
import routeTree from '@/routeTree.gen.ts?raw';
import { type TourId, type TourStep, tourIds, tours } from '../tours';
import {
  areasWithTours,
  firstTourOf,
  needsOf,
  nextTourOf,
  readWorkAreas,
  WELCOME_TOUR,
  workAreaIds,
} from '../work-areas';

const everyTour = () => true;
const without =
  (...left: TourId[]) =>
  (id: TourId) =>
    !left.includes(id);
const stepsOf = (id: TourId): TourStep[] => tours[id];

const locales = [
  ['en', en.Features.GuidedTours],
  ['fr', fr.Features.GuidedTours],
] as const;

// The keys are built at run time, so `check:i18n-keys` does not see them.
describe('the areas of work', () => {
  it.each(locales)('has a name, a label and a detail each: %s', (_, texts) => {
    for (const id of workAreaIds) {
      expect(texts.WorkAreas[id], id).toEqual({
        name: expect.any(String),
        label: expect.any(String),
        detail: expect.any(String),
      });
    }
  });

  it('lists every tour once with the welcome, so that the menu leaves none out', () => {
    const listed = areasWithTours(everyTour).flatMap((area) => area.tours);

    expect([WELCOME_TOUR, ...listed].sort()).toEqual([...tourIds].sort());
  });

  it('leaves out a tour that is not offered, and an area left with none', () => {
    expect(
      areasWithTours(without('billing', 'catalog')).map(({ id, tours }) => [
        id,
        tours,
      ]),
    ).toEqual([
      ['integration', ['integration', 'releases']],
      ['offer', ['featureFlags']],
      ['customers', ['customers']],
    ]);
  });

  it('offers one tour, whatever the order the areas were ticked in', () => {
    expect(firstTourOf(['customers', 'offer'], everyTour)).toBe('catalog');
    expect(firstTourOf(['offer', 'customers'], everyTour)).toBe('catalog');
    expect(firstTourOf(['billing'], everyTour)).toBe('billing');
    expect(firstTourOf([], everyTour)).toBeUndefined();
  });

  it('offers the next tour of an area when its first one is not offered', () => {
    expect(firstTourOf(['offer'], without('catalog'))).toBe('featureFlags');
    expect(firstTourOf(['customers'], without('customers'))).toBeUndefined();
  });

  it('asks a person who never answered, not one who passed the question', () => {
    expect(readWorkAreas(undefined)).toBeUndefined();
    expect(readWorkAreas([])).toEqual([]);
    expect(readWorkAreas(['offer'])).toEqual(['offer']);
  });

  it('forgets an area that no longer exists, and asks again when none is left', () => {
    expect(readWorkAreas(['astronaut', 'offer'])).toEqual(['offer']);
    expect(readWorkAreas(['astronaut'])).toBeUndefined();
  });
});

describe('the tour offered at the end of another', () => {
  it('follows the order in which a new organization is set up', () => {
    expect(nextTourOf('catalog', [], everyTour)).toBe('customers');
    expect(nextTourOf('customers', [], everyTour)).toBe('integration');
    expect(nextTourOf('integration', [], everyTour)).toBe('featureFlags');
    expect(nextTourOf('featureFlags', [], everyTour)).toBeUndefined();
  });

  it('leads from the welcome to what the person came to do, else to the offer', () => {
    expect(nextTourOf(WELCOME_TOUR, ['customers'], everyTour)).toBe('customers');
    expect(nextTourOf(WELCOME_TOUR, ['billing'], everyTour)).toBe('billing');
    expect(nextTourOf(WELCOME_TOUR, [], everyTour)).toBe('catalog');
  });

  it('offers none where the next one is not offered to this person', () => {
    expect(nextTourOf('catalog', [], without('customers'))).toBeUndefined();
    expect(nextTourOf(WELCOME_TOUR, [], without('catalog'))).toBeUndefined();
  });

  it('never leads back to a tour already done on the way', () => {
    for (const id of tourIds) {
      const seen: TourId[] = [id];
      let next = nextTourOf(id, [], everyTour);
      while (next) {
        expect(seen, `${id} leads back to ${next}`).not.toContain(next);
        seen.push(next);
        next = nextTourOf(next, [], everyTour);
      }
    }
  });

  it('asks the right to create of the tours that make the person create', () => {
    expect(needsOf('catalog')).toEqual(['license.create']);
    expect(needsOf('customers')).toEqual([
      'customers.create',
      'instances.create',
    ]);
    expect(needsOf('billing')).toEqual(['billing']);
    expect(needsOf(WELCOME_TOUR)).toEqual([]);
  });
});

describe('the steps of the guided tours', () => {
  it.each(tourIds)('names each step once: %s', (id) => {
    const ids = stepsOf(id).map((step) => step.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(tourIds)(
    'begins on a step that can always be shown, and ends on one whatever the person did: %s',
    (id) => {
      const steps = stepsOf(id);
      const first = steps[0];
      const last = steps[steps.length - 1];

      // Nothing to wait for and nothing the person must have done.
      expect(first).not.toHaveProperty('target');
      expect(first).not.toHaveProperty('route');
      expect(first).not.toHaveProperty('needs');
      // Not bound to a page the person may not have opened, nor to a need: the tour never
      // ends on a step that was left out, which would end it without the offer of the next.
      expect(last).not.toHaveProperty('route');
      expect(last).not.toHaveProperty('needs');
    },
  );

  it.each(tourIds)('stands each step on one page at most: %s', (id) => {
    for (const step of stepsOf(id)) {
      expect(Boolean(step.path && step.route), step.id).toBe(false);
      expect(Boolean(step.search && !step.path), step.id).toBe(false);
      // A step the person clicks through is not one they fill.
      expect(Boolean(step.click && step.interactive), step.id).toBe(false);
      // A click needs something to click.
      expect(Boolean(step.click && !step.target), step.id).toBe(false);
    }
  });

  // The click of the person does the navigation, and the tour does not navigate again: the
  // step that follows must be the one of the page the link opens.
  it.each(tourIds)('follows a clicked link to the page it opens: %s', (id) => {
    const steps = stepsOf(id);

    steps.forEach((step, index) => {
      const link = step.click && /\[href="([^"]+)"\]/.exec(step.target ?? '');
      if (link) {
        expect(steps[index + 1]?.path, step.id).toBe(link[1]);
      }
    });
  });
});

describe('the pages of the guided tours', () => {
  const routes = [...routeTree.matchAll(/^ {2}'([^']+)': typeof /gm)].map(
    (match) => match[1] ?? '',
  );
  /** Whether an address is one a route answers, `$param` standing for any name. */
  const isAnswered = (address: string) =>
    routes.some((route) => {
      const segments = route.split('/');
      const given = address.split('/');
      return (
        segments.length === given.length &&
        segments.every(
          (segment, index) =>
            segment.startsWith('$') || segment === given[index],
        )
      );
    });

  it('reads the routes of the console', () => {
    expect(routes).toContain('/customers/$customerSlug');
    expect(isAnswered('/customers/acme')).toBe(true);
    expect(isAnswered('/nowhere')).toBe(false);
  });

  // A page that is renamed would silently drop the steps that stand on it.
  it.each(tourIds)('stands on pages and points at links that exist: %s', (id) => {
    for (const step of stepsOf(id)) {
      const link = /\[href="([^"]+)"\]/.exec(step.target ?? '')?.[1];
      for (const address of [step.path, link]) {
        if (address) {
          expect(isAnswered(address), `${step.id}: ${address}`).toBe(true);
        }
      }
      if (step.route) {
        expect(routes, step.id).toContain(step.route);
      }
    }
  });
});

describe('the texts of the guided tours', () => {
  it.each(locales)('has the words of the buttons: %s', (_, texts) => {
    for (const key of [
      'menu',
      'next',
      'previous',
      'finish',
      'close',
    ] as const) {
      expect(texts[key], key).toEqual(expect.any(String));
    }
    expect(texts.nextTour).toContain('{{name}}');
  });

  describe.each(locales)('%s', (_, texts) => {
    it.each(tourIds)('has a name, and a title and a text per step: %s', (id) => {
      const { name, ...steps }: Record<string, unknown> = texts[id];

      expect(name).toEqual(expect.any(String));
      for (const step of stepsOf(id)) {
        expect(steps[step.id], step.id).toEqual({
          title: expect.any(String),
          text: expect.any(String),
        });
      }
      // The popover shows a text as HTML: a link or a piece of code, written by us. A value
      // put into one (`{{name}}`) would be shown as HTML too, whoever typed it.
      for (const step of Object.values(steps)) {
        const { title, text } = step as { title: string; text: string };
        expect(title).not.toMatch(/[<{]/);
        expect(text).not.toContain('{{');
        expect(text.replace(/<\/?(a|code)(\s[^<>]*)?>/g, '')).not.toMatch(/[<>]/);
      }
      // No text is left behind by a step that was removed.
      expect(Object.keys(steps).sort()).toEqual(
        stepsOf(id)
          .map((step) => step.id)
          .sort(),
      );
    });
  });
});
