import type { EditionLocales } from '@/lib/i18n/edition-locales';
import en from './en';
import fr from './fr';

/**
 * The Cloud edition's own text. `@edition-locales` resolves here when the
 * console is built as the Cloud edition, and `src/lib/i18n/resources.ts` merges
 * it into the console's text at start.
 */
export const editionLocales = { en, fr } satisfies EditionLocales;
