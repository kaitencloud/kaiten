import type { TourId, TourNeed } from './tours';

/**
 * What a person may come to do in the console, in the order they are offered, and the
 * tours of each. Not a job title, since one person may do several, and never a right.
 * The four are the four tabs of the dashboard.
 */
export const workAreas = {
  integration: ['integration', 'releases'],
  offer: ['catalog', 'featureFlags'],
  customers: ['customers'],
  billing: ['billing'],
} satisfies Record<string, TourId[]>;

export type WorkAreaId = keyof typeof workAreas;

export const workAreaIds = Object.keys(workAreas) as WorkAreaId[];

const toursOf = (id: WorkAreaId): TourId[] => workAreas[id];

/** The tour of no area: the map of the console, offered first to a person who just arrived. */
export const WELCOME_TOUR = 'welcome' satisfies TourId;

/**
 * What a tour needs to be offered. A tour that makes the person create is not offered to
 * one who may not, and the tour of billing only where billing is on. Creating an
 * entitlement, a flag or a service account is offered by the console to everybody.
 */
const tourNeeds: Partial<Record<TourId, TourNeed[]>> = {
  catalog: ['license.create'],
  customers: ['customers.create', 'instances.create'],
  billing: ['billing'],
};

export const needsOf = (id: TourId): TourNeed[] => tourNeeds[id] ?? [];

/**
 * The tour offered at the end of each: the order in which a new organization is set up,
 * which is the one of the quickstart. An offer, then a customer on it, then the product
 * that asks Kaiten, then a flag that reads the license.
 */
const tourAfter: Partial<Record<TourId, TourId>> = {
  catalog: 'customers',
  customers: 'integration',
  integration: 'featureFlags',
};

/** The areas with the tours a person is offered: what the menu lists. */
export const areasWithTours = (isOffered: (id: TourId) => boolean) =>
  workAreaIds
    .map((id) => ({ id, tours: toursOf(id).filter(isOffered) }))
    .filter(({ tours }) => tours.length > 0);

/** The one tour offered to a person who ticked these areas: the others wait in the menu. */
export const firstTourOf = (
  selected: WorkAreaId[],
  isOffered: (id: TourId) => boolean,
): TourId | undefined =>
  workAreaIds
    .filter((id) => selected.includes(id))
    .flatMap(toursOf)
    .find(isOffered);

/**
 * The tour offered at the end of `id`. The welcome leads to the first tour of what the
 * person came to do, or to the offer, where a new organization starts.
 */
export function nextTourOf(
  id: TourId,
  selected: WorkAreaId[],
  isOffered: (id: TourId) => boolean,
): TourId | undefined {
  const next =
    id === WELCOME_TOUR
      ? (firstTourOf(selected, isOffered) ?? 'catalog')
      : tourAfter[id];

  return next && isOffered(next) ? next : undefined;
}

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
