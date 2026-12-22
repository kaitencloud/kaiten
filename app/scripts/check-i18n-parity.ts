/**
 * Fails when the locale key trees diverge: every key present in `en` (the
 * reference locale) must exist in every other locale, and vice versa.
 * Runtime falls back to English silently, so missing keys only show up as a
 * mixed-language UI — this check surfaces them at CI time instead.
 *
 * Where `app/ee` is checked out, it compares the Cloud edition's own text
 * (`ee/locales`) the same way, and fails on a root of it that the shared
 * locales use too: the console merges the two trees root by root
 * (src/lib/i18n/resources.ts), so such a root would hide the shared subtree in
 * the Cloud build.
 *
 * Run with: `pnpm check:i18n-parity` (tsx scripts/check-i18n-parity.ts)
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import en from '../src/lib/i18n/locales/en';
import fr from '../src/lib/i18n/locales/fr';
import {
  editionLocalesDir,
  loadEditionLocales,
  type LocaleTree,
  sharedRoots,
} from './edition-locales';

type Locale = { name: string; tree: LocaleTree };

function flattenKeys(tree: LocaleTree, prefix = '', out: string[] = []) {
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') {
      flattenKeys(value as LocaleTree, path, out);
    } else {
      out.push(path);
    }
  }
  return out;
}

function diff(a: string[], b: Set<string>): string[] {
  return a.filter((key) => !b.has(key));
}

let failed = false;

/** Compares each locale with the reference one; `label` says which text they are. */
function compare(label: string, reference: Locale, locales: Locale[]) {
  const referenceKeys = flattenKeys(reference.tree);
  const referenceSet = new Set(referenceKeys);

  for (const locale of locales) {
    const localeKeys = flattenKeys(locale.tree);
    const localeSet = new Set(localeKeys);

    const missing = diff(referenceKeys, localeSet);
    const extra = diff(localeKeys, referenceSet);

    if (missing.length > 0) {
      failed = true;
      console.error(
        `[i18n] ${label}: ${missing.length} key(s) missing in "${locale.name}" (present in "${reference.name}"):`,
      );
      for (const key of missing) {
        console.error(`  - ${key}`);
      }
    }

    if (extra.length > 0) {
      failed = true;
      console.error(
        `[i18n] ${label}: ${extra.length} key(s) present in "${locale.name}" but absent from "${reference.name}":`,
      );
      for (const key of extra) {
        console.error(`  - ${key}`);
      }
    }

    if (missing.length === 0 && extra.length === 0) {
      console.log(
        `[i18n] ${label}: "${locale.name}" is in sync with "${reference.name}" (${referenceKeys.length} keys).`,
      );
    }
  }
}

const core = { en: en as LocaleTree, fr: fr as LocaleTree };
compare('src/lib/i18n/locales', { name: 'en', tree: core.en }, [
  { name: 'fr', tree: core.fr },
]);

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const edition = await loadEditionLocales(editionLocalesDir(appDir));
if (edition) {
  compare('ee/locales', { name: 'en', tree: edition.en }, [
    { name: 'fr', tree: edition.fr },
  ]);
  for (const language of ['en', 'fr'] as const) {
    const shared = sharedRoots(core[language], edition[language]);
    if (shared.length > 0) {
      failed = true;
      console.error(
        `[i18n] ee/locales/${language}.ts uses ${shared.length} root(s) of the shared locales: ${shared.join(', ')}. Put the Cloud's text under a root of its own (\`Cloud\`).`,
      );
    }
  }
} else {
  console.log('[i18n] No app/ee: the Cloud edition’s text is not checked.');
}

if (failed) {
  process.exit(1);
}
