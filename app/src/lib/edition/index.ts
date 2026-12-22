/**
 * The edition the console is built as. `@edition` is resolved at build time
 * (`app/console-edition.mts`): to `./community.ts` for the Community edition,
 * to `app/ee/edition.ts` for the Cloud one. Shared code imports it from here,
 * never from `@edition`.
 */
export { edition } from '@edition';
export type { ConsoleEdition, StripeOAuthWording } from './types';
