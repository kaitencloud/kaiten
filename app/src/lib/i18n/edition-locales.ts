/**
 * An edition's own text, in each language the console speaks: under roots of
 * its own (the Cloud edition's is `Cloud`), which the shared locales never use
 * and the shared code never names. `@edition-locales` resolves to the text of
 * the edition the console is built as (`app/console-edition.mts`), and
 * `./resources.ts` merges it into the console's at start.
 */
export type EditionLocales = {
  en: Record<string, unknown>;
  fr: Record<string, unknown>;
};
