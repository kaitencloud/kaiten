import type { Locator } from '@playwright/test';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import { expect } from '../_support/app-test';
import type { FeatureCatalogAppModel } from '../_support/model/feature-catalog-app-model';

/**
 * What a French screen of the Features must not show: a key, which is what the console draws for
 * a text it cannot find, an English text of the console, which is what it draws for a text that
 * was left in the language of the code, and the words French never writes for a Feature. What the
 * API wrote (a name, a description, a note, an author, a tag, the words of a refusal the console
 * has no text for) is the API's and stays as it came: a screen is read with those cut out.
 */

type Dictionary = { readonly [key: string]: string | Dictionary };

function flatten(dictionary: Dictionary, prefix = ''): Map<string, string> {
  const texts = new Map<string, string>();
  for (const [name, value] of Object.entries(dictionary)) {
    const key = prefix ? `${prefix}.${name}` : name;
    if (typeof value === 'string') {
      texts.set(key, value);
      continue;
    }
    for (const [nested, text] of flatten(value, key)) {
      texts.set(nested, text);
    }
  }

  return texts;
}

const ENGLISH = flatten(en);
const FRENCH = flatten(fr);

/** The words of a text, lowercased: what is no letter, digit, apostrophe or hyphen separates them. */
const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}'’-]+/u)
    .filter(Boolean);

/** What a text interpolates, `{{name}}`: the name of a value is no word of the text. */
const INTERPOLATION = /\{\{[^}]+\}\}/g;

/**
 * Every word the French texts of the console use: one that the two languages share is no leak.
 * The name of a value that a text interpolates is no word of it, and neither is a key of the code
 * sample that a placeholder shows (`{"name": "on"}`), which is the code's English and not French.
 */
const FRENCH_WORDS = new Set(
  [...FRENCH.values()]
    .filter((text) => !text.includes('"'))
    .flatMap((text) => wordsOf(text.replace(INTERPOLATION, ' '))),
);

/** The shortest fragment of an English text that is told from a word of French. */
const MIN_FRAGMENT = 4;

const isLetterOrDigit = (character: string | undefined) =>
  character !== undefined && /[\p{L}\p{N}]/u.test(character);

/**
 * Whether `haystack` holds `needle` as whole words: the end of a longer word is not the phrase.
 * Both are lowercase, so an English text drawn in capitals is still English.
 */
function holdsLowercase(haystack: string, needle: string): boolean {
  let from = haystack.indexOf(needle);
  while (from !== -1) {
    const after = from + needle.length;
    if (
      !isLetterOrDigit(haystack[from - 1]) &&
      !isLetterOrDigit(haystack[after])
    ) {
      return true;
    }
    from = haystack.indexOf(needle, from + 1);
  }

  return false;
}

/** `holdsLowercase`, whatever the case of the two. */
const holds = (text: string, phrase: string) =>
  holdsLowercase(text.toLowerCase(), phrase.toLowerCase());

/**
 * Every fragment of an English text that French does not say: the text, or what is left of it
 * once the values it interpolates are cut out. A fragment that its French twin holds is the same
 * in both languages, and a lone word that some French text uses ("Alpha", "Slug", "release") is
 * shared by them: neither is a leak.
 */
const ENGLISH_ONLY = [
  ...new Set(
    [...ENGLISH].flatMap(([key, text]) => {
      const twin = FRENCH.get(key) ?? '';

      return text
        .split(INTERPOLATION)
        .map((fragment) => fragment.trim())
        .filter((fragment) => {
          const words = wordsOf(fragment);

          return (
            fragment.length >= MIN_FRAGMENT &&
            words.length > 0 &&
            !holds(twin, fragment) &&
            !(words.length === 1 && FRENCH_WORDS.has(words[0] ?? ''))
          );
        });
    }),
  ),
].map((fragment) => ({ fragment, lowercase: fragment.toLowerCase() }));

/** What `t` draws for a key it finds no text for: the key itself, which starts with a group of the console. */
const KEY_SHAPE = new RegExp(
  `(?<![\\p{L}\\p{N}.])(?:${Object.keys(en).join('|')})(?:\\.[A-Za-z0-9_]+)+`,
  'u',
);

/** English words that no French text holds: a sentence written in the code, with no key, has some. */
const ENGLISH_WORDS = new Set([
  'and',
  'are',
  'because',
  'been',
  'by',
  'can',
  'cannot',
  'from',
  'have',
  'into',
  'is',
  'not',
  'only',
  'that',
  'the',
  'this',
  'to',
  'was',
  'will',
  'with',
  'you',
  'your',
]);

/** The words French never writes for a Feature or for its stage. */
const FORBIDDEN_WORDS = new Set(['feature', 'features', 'stade', 'stades']);

/**
 * What the model of a scenario holds of what the API wrote: the names, the slugs, the
 * descriptions, the tags, the notes, the authors and the Releases, the feature flags and the
 * entitlements the Features are linked to, longest first so that a text that holds another is cut
 * out whole.
 */
export function writtenByTheApi(model: FeatureCatalogAppModel): string[] {
  const { features, history, releaseLinks, releases } = model.snapshot();
  const { entitlements, flags } = model.serializeForMsw();
  const texts = new Set<string>(['E2E Tester']);
  for (const feature of features) {
    texts.add(feature.name);
    texts.add(feature.slug);
    if (feature.description) {
      texts.add(feature.description);
    }
    for (const tag of feature.tags ?? []) {
      texts.add(tag);
    }
  }
  for (const entries of Object.values(history)) {
    for (const entry of entries) {
      if (entry.note) {
        texts.add(entry.note);
      }
      if (entry.by.name) {
        texts.add(entry.by.name);
      }
      texts.add(entry.by.id);
      if (entry.stage?.release) {
        texts.add(entry.stage.release.slug);
        texts.add(entry.stage.release.version);
      }
    }
  }
  // A link keeps the slug and the version of its Release, one that was deleted since included.
  const linkedReleases = Object.values(releaseLinks)
    .flat()
    .map((link) => link.release);
  for (const release of [...releases, ...linkedReleases]) {
    texts.add(release.slug);
    texts.add(release.version);
  }
  for (const named of [...(flags ?? []), ...(entitlements ?? [])]) {
    texts.add(named.name);
    texts.add(named.slug);
  }
  for (const entries of Object.values(history)) {
    for (const { entitlementLink, flagLink } of entries) {
      for (const named of [flagLink?.flag, entitlementLink?.entitlement]) {
        if (named) {
          texts.add(named.name);
          texts.add(named.slug);
        }
      }
    }
  }

  return [...texts].sort((a, b) => b.length - a.length);
}

/**
 * What is wrong with the text of a screen read in French, bar what the API wrote: the key it
 * shows, the English text of the console it shows, an English word it holds, and a word French
 * never writes for a Feature. A screen with nothing wrong answers an empty list.
 */
export function leaksOf(text: string, written: readonly string[]): string[] {
  let kept = text;
  for (const phrase of written) {
    kept = kept.split(phrase).join(' ');
  }
  kept = kept.replace(/\s+/g, ' ').trim();

  const leaks: string[] = [];
  const key = KEY_SHAPE.exec(kept)?.[0];
  if (key) {
    leaks.push(`the key ${key}`);
  }
  const lowercase = kept.toLowerCase();
  for (const { fragment, lowercase: needle } of ENGLISH_ONLY) {
    if (holdsLowercase(lowercase, needle)) {
      leaks.push(`the English text "${fragment}"`);
    }
  }
  for (const word of wordsOf(kept)) {
    if (ENGLISH_WORDS.has(word)) {
      leaks.push(`the English word "${word}"`);
    }
    if (FORBIDDEN_WORDS.has(word)) {
      leaks.push(`the word "${word}", which French never writes for this`);
    }
  }

  return [...new Set(leaks)];
}

/** The attributes that say something to a reader, as `innerText` does not read them. */
const SAYING_ATTRIBUTES = ['alt', 'aria-label', 'placeholder', 'title'];

/**
 * What a part of a screen says: its text as drawn, and what its controls say in an attribute
 * (the placeholder of a field, the name a button is given for a screen reader, a tooltip).
 */
export async function whatIsSaid(scope: Locator): Promise<string> {
  const text = await scope.innerText();
  const attributes = await scope.evaluate((root, names) => {
    const said: string[] = [];
    for (const element of [root, ...root.querySelectorAll('*')]) {
      for (const name of names) {
        const value = element.getAttribute(name);
        if (value) {
          said.push(value);
        }
      }
    }

    return said;
  }, SAYING_ATTRIBUTES);

  return [text, ...attributes].join('\n');
}

/**
 * A screen, or the part of one that a locator names, read in French: it holds no key, no text of
 * the console in English and none of the words French never writes for a Feature, in what it
 * draws and in what its controls say in an attribute. `written` is what the API wrote that the
 * screen shows as it came: `writtenByTheApi(model)`, and the words of a refusal that the console
 * has no text for. A part with nothing drawn yet holds no leak and is no French screen either, so
 * the check waits for something to read.
 */
export async function expectReadInFrench(
  scope: Locator,
  written: readonly string[],
  { timeout }: { timeout?: number } = {},
) {
  await expect
    .poll(
      async () => {
        const said = await whatIsSaid(scope);

        return said.trim() === ''
          ? ['nothing drawn to read']
          : leaksOf(said, written);
      },
      {
        message: 'the French screen holds a key or a text in English',
        timeout,
      },
    )
    .toEqual([]);
}
