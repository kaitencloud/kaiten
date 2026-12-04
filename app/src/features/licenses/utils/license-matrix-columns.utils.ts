import type { LicenseFamilyView } from '@/api-client';
import type { MatrixSearch } from '../schemas/license-matrix-search.schema';
import type { LicenseWithInstances } from '../types';
import { buildLicenseGroups } from './license-list.utils';

/** A licence family as the matrix shows it. */
export type MatrixFamily = {
  /** Every version of the family is archived: hidden until the picker shows it. */
  archivedOnly: boolean;
  /** What the URL names it by: its slug, else its id when the API did not list it. */
  key: string;
  name: string;
  /** The version the family serves, when it serves one. */
  servedSlug: string | undefined;
  /** Its versions, oldest first. */
  versions: LicenseWithInstances[];
};

/** One column: a family shown in one of its versions. */
export type MatrixColumn = {
  /** The family's newest draft, when the column shows another version. */
  draft: LicenseWithInstances | undefined;
  family: MatrixFamily;
  /** The family is shown with every version, of which this column is one. */
  expanded: boolean;
  license: LicenseWithInstances;
};

const versionNumber = (license: LicenseWithInstances) =>
  Number(license.version) || 0;

const byVersion = (a: LicenseWithInstances, b: LicenseWithInstances) =>
  versionNumber(a) - versionNumber(b);

const stateOf = (license: LicenseWithInstances) =>
  license.lifecycleState ?? 'PUBLISHED';

/** The families of the catalogue, by name, each with its versions oldest first. */
export function buildMatrixFamilies(
  licenses: LicenseWithInstances[],
  families: LicenseFamilyView[],
): MatrixFamily[] {
  return buildLicenseGroups(licenses, families)
    .map((group) => {
      const versions = [...group.licenses].sort(byVersion);
      const family = families.find((item) => item.id === group.familyId);

      return {
        archivedOnly: versions.every(
          (version) => stateOf(version) === 'ARCHIVED',
        ),
        key: group.familySlug ?? group.familyId,
        name: group.licenseName,
        servedSlug: family?.currentVersion?.slug,
        versions,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const newestDraft = (family: MatrixFamily) =>
  family.versions.filter((version) => stateOf(version) === 'DRAFT').at(-1);

/** The slug of a family's newest draft, which a published column may continue. */
export const newestDraftSlug = (family: MatrixFamily | undefined) =>
  family ? newestDraft(family)?.slug : undefined;

/** The number the next version of a family gets: the server numbers it after the highest. */
export const nextVersionNumber = (family: MatrixFamily | undefined) =>
  family && family.versions.length > 0
    ? String(Math.max(...family.versions.map(versionNumber)) + 1)
    : undefined;

/**
 * The version a family's column opens on: the one the family serves (its
 * default, else its highest published version), else its newest draft, else
 * its newest version.
 */
export function defaultMatrixVersion(
  family: MatrixFamily,
): LicenseWithInstances | undefined {
  return (
    family.versions.find((version) => version.slug === family.servedSlug) ??
    newestDraft(family) ??
    family.versions.at(-1)
  );
}

/** Whether the picker shows a family: the link's choice, else all but the archived. */
export const isFamilyShown = (family: MatrixFamily, search: MatrixSearch) =>
  search.families ? search.families.has(family.key) : !family.archivedOnly;

function columnsOf(family: MatrixFamily, search: MatrixSearch): MatrixColumn[] {
  const draft = newestDraft(family);

  if (search.all.has(family.key)) {
    return family.versions.map((license) => ({
      draft: undefined,
      expanded: true,
      family,
      license,
    }));
  }

  const picked = family.versions.find(
    (version) => version.slug === search.versions.get(family.key),
  );
  const license = picked ?? defaultMatrixVersion(family);
  if (!license) return [];

  return [
    {
      draft: draft && draft.slug !== license.slug ? draft : undefined,
      expanded: false,
      family,
      license,
    },
  ];
}

/** The columns of the matrix: the families shown, each in its version, or all of them. */
export function buildMatrixColumns(
  families: MatrixFamily[],
  search: MatrixSearch,
): MatrixColumn[] {
  return families
    .filter((family) => isFamilyShown(family, search))
    .flatMap((family) => columnsOf(family, search));
}
