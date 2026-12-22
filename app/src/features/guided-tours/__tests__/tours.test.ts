import { describe, expect, it } from 'vite-plus/test';
import en from '@/lib/i18n/locales/en';
import { tourIds, tours } from '../tours';
import {
  areasWithTours,
  firstTourOf,
  readWorkAreas,
  workAreaIds,
} from '../work-areas';

// The keys are built at run time, so `check:i18n-keys` does not see them.
describe('the areas of work', () => {
  it.each(workAreaIds)('has a name, a label and a detail: %s', (id) => {
    expect(en.Features.GuidedTours.WorkAreas[id]).toEqual({
      name: expect.any(String),
      label: expect.any(String),
      detail: expect.any(String),
    });
  });

  it('lists every tour once, so that the menu leaves none out', () => {
    expect(areasWithTours.flatMap((area) => area.tours).sort()).toEqual(
      [...tourIds].sort(),
    );
  });

  it('offers one tour, whatever the order the areas were ticked in', () => {
    expect(firstTourOf(['customers', 'offer'])).toBe('catalog');
    expect(firstTourOf(['offer', 'customers'])).toBe('catalog');
    expect(firstTourOf(['billing'])).toBeUndefined();
    expect(firstTourOf([])).toBeUndefined();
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

describe('the texts of the guided tours', () => {
  it.each(tourIds)('has a name, and a title and a text per step: %s', (id) => {
    const texts: Record<string, unknown> =
      en.Features.GuidedTours[id];

    expect(texts.name).toEqual(expect.any(String));
    for (const step of tours[id]) {
      expect(texts[step.id], step.id).toEqual({
        title: expect.any(String),
        text: expect.any(String),
      });
    }
  });
});
