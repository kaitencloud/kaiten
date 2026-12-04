import { z } from 'zod';

const SLUG_LIST = /^[^,\s]+(,[^,\s]+)*$/;
const PICK_LIST = /^[^,:\s]+:[^,:\s]+(,[^,:\s]+:[^,:\s]+)*$/;

/**
 * What the URL of the Licenses page holds for its matrix, so that a link gives
 * the same comparison to whoever opens it and a reload keeps it. Lists are
 * written comma-separated, so that the link stays readable:
 *
 * - `view`: `matrix` shows the matrix; the list is the page without it;
 * - `families`: the families shown, by slug; absent, every family that is not
 *   wholly archived;
 * - `versions`: the version a family's column shows, as `<family>:<version>`;
 *   absent for a family, the version it serves;
 * - `all`: the families shown with every version side by side;
 * - `diff`: only the rows whose value differs between the columns shown;
 * - `q`: a search on the name and the slug of the rows;
 * - `newLicense`: the dialog a new licence is added in, as a column.
 *
 * A link is not an API call: what does not read is dropped, field by field, and
 * the page opens with the rest.
 */
export const licensesPageSearchSchema = z.object({
  all: z.string().regex(SLUG_LIST).optional().catch(undefined),
  diff: z.boolean().optional().catch(undefined),
  families: z.string().regex(SLUG_LIST).optional().catch(undefined),
  newLicense: z.boolean().optional().catch(undefined),
  q: z.string().optional().catch(undefined),
  versions: z.string().regex(PICK_LIST).optional().catch(undefined),
  view: z.enum(['matrix']).optional().catch(undefined),
});

export type LicensesPageSearch = z.output<typeof licensesPageSearchSchema>;

/** The matrix's part of the search, read into what the view works with. */
export type MatrixSearch = {
  /** Families shown with every version. */
  all: ReadonlySet<string>;
  diff: boolean;
  /** Families shown, or `undefined` for the default choice. */
  families: ReadonlySet<string> | undefined;
  q: string;
  /** The version picked per family slug. */
  versions: ReadonlyMap<string, string>;
};

const splitList = (value: string | undefined) =>
  value ? value.split(',') : [];

export function readMatrixSearch(search: LicensesPageSearch): MatrixSearch {
  return {
    all: new Set(splitList(search.all)),
    diff: search.diff === true,
    families: search.families ? new Set(splitList(search.families)) : undefined,
    q: search.q?.trim() ?? '',
    versions: new Map(
      splitList(search.versions).map(
        (pair) => pair.split(':') as [string, string],
      ),
    ),
  };
}

/** A set of slugs as the URL writes it, sorted so that one choice is one link. */
export const writeSlugList = (slugs: Iterable<string>) => {
  const list = [...slugs].sort();
  return list.length > 0 ? list.join(',') : undefined;
};

export const writeVersionPicks = (picks: ReadonlyMap<string, string>) =>
  writeSlugList([...picks].map(([family, version]) => `${family}:${version}`));
