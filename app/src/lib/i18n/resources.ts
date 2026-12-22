import { editionLocales } from '@edition-locales';
import en from './locales/en';
import fr from './locales/fr';

/**
 * The console's text: the shared locales, and the text of the edition it is
 * built as (`./edition-locales.ts`), in one namespace. The roots are disjoint
 * (`check:i18n-parity` refuses an edition root the shared locales use), so a
 * shallow merge loses nothing.
 *
 * The edition's text is there from the start, not added when its screens load:
 * a route's `beforeLoad` title is read with `i18n.t` from the eager route tree,
 * and a key registered later would stay raw.
 */
export const translations = {
  en: { ...en, ...editionLocales.en },
  fr: { ...fr, ...editionLocales.fr },
};
