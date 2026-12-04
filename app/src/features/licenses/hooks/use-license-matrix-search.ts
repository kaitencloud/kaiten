import { useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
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
 */
export function useLicenseMatrixSearch(
  matrix: MatrixSearch,
  families: readonly MatrixFamily[],
  shownFamilies: ReadonlySet<string>,
) {
  const navigate = useNavigate();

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

  /**
   * Closes the dialog of a new licence and shows the family it made: added
   * to the list of the URL when it holds one.
   */
  const showNewFamily = useCallback(
    (familyKey: string) =>
      void navigate({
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
      }),
    [navigate],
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
    setNewLicense: (open: boolean) =>
      setSearch({ newLicense: open || undefined }),
    showNewFamily,
    showVersions,
    toggleAllVersions,
    toggleFamily,
  };
}
