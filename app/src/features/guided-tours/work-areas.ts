import type { TourId } from './tours';

/**
 * What a person may come to do in the console, in the order they are offered, and the
 * tours of each. Not a job title, since one person may do several, and never a right.
 */
export const workAreas = {
  integration: ['integration', 'releases'],
  offer: ['catalog', 'featureFlags'],
  customers: ['customers'],
  // ponytail: no tour yet, so it is asked about and leads nowhere.
  billing: [],
} satisfies Record<string, TourId[]>;

export type WorkAreaId = keyof typeof workAreas;

export const workAreaIds = Object.keys(workAreas) as WorkAreaId[];

const toursOf = (id: WorkAreaId): TourId[] => workAreas[id];

/** The areas that have a tour, with their tours: what the menu lists. */
export const areasWithTours = workAreaIds
  .map((id) => ({ id, tours: toursOf(id) }))
  .filter(({ tours }) => tours.length > 0);

/** The one tour offered to a person who ticked these areas: the others wait in the menu. */
export const firstTourOf = (selected: WorkAreaId[]): TourId | undefined =>
  workAreaIds.filter((id) => selected.includes(id)).flatMap(toursOf)[0];

/**
 * The answer this browser holds: none yet (`undefined`), or the areas, empty for a
 * person who passed the question. An answer that names only areas of another release
 * is no answer.
 */
export function readWorkAreas(
  stored: string[] | undefined,
): WorkAreaId[] | undefined {
  const known = workAreaIds.filter((id) => stored?.includes(id));
  return known.length > 0 || stored?.length === 0 ? known : undefined;
}
