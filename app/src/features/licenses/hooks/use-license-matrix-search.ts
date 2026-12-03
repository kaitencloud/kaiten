import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useCallback } from 'react';
import { useRouteDialog } from '@/hooks/use-route-dialog';
import {
  type LicensesPageSearch,
  type MatrixSearch,
  readMatrixSearch,
  writeSlugList,
  writeVersionPicks,
} from '../schemas/license-matrix-search.schema';
import {
  defaultMatrixVersion,
  type MatrixFamily,
} from '../utils/license-matrix-columns.utils';

const toggled = (set: ReadonlySet<string>, key: string) => {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
};

/**
 * What the matrix writes into the URL of the page: each choice of the toolbar
 * and of a column head is a change of the search, so that a link keeps it. A
 * choice that is the default leaves its field out, so one view is one link.
 *
 * The dialog of a new licence (`?newLicense=true`) is a route dialog: it is
 * left by going back to where it was opened from (`useRouteDialog`), and a
 * creation takes the place of its entry with the matrix showing the new
 * family, so that Back never reopens it empty.
 */
export function useLicenseMatrixSearch(
  matrix: MatrixSearch,
  families: readonly MatrixFamily[],
  shownFamilies: ReadonlySet<string>,
  newLicenseOpen: boolean,
) {
  const navigate = useNavigate();
  // The dialog stands over the path the person is on; an absent parameter
  // never matches.
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const newLicenseDialog = useRouteDialog({
    pathname,
    search: { newLicense: newLicenseOpen ? 'true' : '' },
  });

  const setSearch = useCallback(
    (patch: Partial<LicensesPageSearch>, replace = false) =>
      void navigate({
        replace,
        search: (previous) => ({ ...previous, ...patch }),
        to: '/catalog/licenses',
      }),
    [navigate],
  );

  const pickVersion = useCallback(
    (familyKey: string, versionSlug: string) => {
      const family = families.find((item) => item.key === familyKey);
      const picks = new Map(matrix.versions);
      if (family && defaultMatrixVersion(family)?.slug === versionSlug) {
        picks.delete(familyKey);
      } else {
        picks.set(familyKey, versionSlug);
      }
      setSearch({ versions: writeVersionPicks(picks) });
    },
    [families, matrix.versions, setSearch],
  );

  const toggleAllVersions = useCallback(
    (familyKey: string) =>
      setSearch({ all: writeSlugList(toggled(matrix.all, familyKey)) }),
    [matrix.all, setSearch],
  );

  // Written from the search as it stands when they run: a save or a creation
  // ends after the render that started it.
  const showVersions = useCallback(
    (picks: ReadonlyArray<{ familyKey: string; slug: string }>) =>
      void navigate({
        search: (previous: LicensesPageSearch) => {
          const versions = new Map(readMatrixSearch(previous).versions);
          for (const { familyKey, slug } of picks) {
            if (familyKey) versions.set(familyKey, slug);
          }
          return { ...previous, versions: writeVersionPicks(versions) };
        },
        to: '/catalog/licenses',
      }),
    [navigate],
  );

  // The page beneath the dialog is the matrix without it.
  const closeNewLicense = () =>
    newLicenseDialog.leave({
      search: (previous: LicensesPageSearch) => ({
        ...previous,
        newLicense: undefined,
      }),
      to: '/catalog/licenses',
    });

  /**
   * Shows the family a new licence made. With no list in the URL, every
   * family that is not wholly archived is shown, the new one too: the matrix
   * beneath the dialog is that page, and the creation goes back to it. A list
   * gains the new family, in the place of the dialog's entry. Built at every
   * render, as the route dialog's functions are.
   */
  const showNewFamily = (familyKey: string) => {
    if (!matrix.families) {
      closeNewLicense();
      return;
    }
    newLicenseDialog.replaceWith({
      search: (previous: LicensesPageSearch) => {
        const shown = readMatrixSearch(previous).families;
        return {
          ...previous,
          families: shown
            ? writeSlugList([...shown, familyKey])
            : previous.families,
          newLicense: undefined,
        };
      },
      to: '/catalog/licenses',
    });
  };

  // Stable, as the grid it is handed to draws again when its props change.
  const openNewLicense = useCallback(
    () => setSearch({ newLicense: true }),
    [setSearch],
  );

  function toggleFamily(familyKey: string) {
    const next = toggled(shownFamilies, familyKey);
    // The last licence shown stays: a matrix of no column compares nothing.
    if (next.size === 0) return;
    const byDefault = families.filter((family) => !family.archivedOnly);
    const isDefault =
      next.size === byDefault.length &&
      byDefault.every((family) => next.has(family.key));
    setSearch({ families: isDefault ? undefined : writeSlugList(next) });
  }

  return {
    pickVersion,
    setDiff: (diff: boolean) => setSearch({ diff: diff || undefined }),
    // Typing replaces the entry: the back button leaves the search, not each letter.
    setQuery: (q: string) => setSearch({ q: q || undefined }, true),
    openNewLicense,
    closeNewLicense,
    showNewFamily,
    showVersions,
    toggleAllVersions,
    toggleFamily,
  };
}
