/**
 * The Cloud edition's own text, as the i18n checks read it: `app/ee/locales`,
 * under roots of its own (`Cloud`) that the shared locales never use. The
 * console merges it into the shared text at start (src/lib/i18n/resources.ts),
 * so a root both use would lose the shared subtree in the Cloud build.
 *
 * A Community source export leaves `app/ee` out: there is then nothing to read,
 * and the checks read the shared locales only.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export type LocaleTree = Record<string, unknown>;

export type EditionLocaleTrees = { en: LocaleTree; fr: LocaleTree };

/** Where the Cloud edition's text is, in the app directory. */
export function editionLocalesDir(appDir: string): string {
  return resolve(appDir, 'ee/locales');
}

/** Imports one locale file, by URL. */
const importLocale = async (file: string): Promise<LocaleTree> =>
  ((await import(pathToFileURL(file).href)) as { default: LocaleTree }).default;

/**
 * The edition's text, read from `directory` (`editionLocalesDir`) where it is
 * there; `undefined` where it is not. The files are imported by URL, so that a
 * Community export, which has no such file, type-checks this module all the
 * same.
 */
export async function loadEditionLocales(
  directory: string,
  load: (file: string) => Promise<LocaleTree> = importLocale,
): Promise<EditionLocaleTrees | undefined> {
  const file = (language: string) => resolve(directory, `${language}.ts`);
  if (!existsSync(file('en'))) {
    return undefined;
  }

  return { en: await load(file('en')), fr: await load(file('fr')) };
}

/** The roots of the edition's text that the shared text uses too: none is allowed. */
export function sharedRoots(core: LocaleTree, edition: LocaleTree): string[] {
  return Object.keys(edition).filter((root) => Object.hasOwn(core, root));
}
