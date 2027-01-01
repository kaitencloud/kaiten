/**
 * The value of a search parameter that is read as text, such as a slug or an id. The router parses a
 * search value as JSON, so `?history=2024` typed without quotes reaches a route as the number 2024,
 * and `?manageRole=true` as a boolean. The console's own links write such a text between quotes.
 *
 * A boolean and a safe integer are given back as text, within these limits: a number written another
 * way reads as the integer it is worth (`1e3` as 1000, `1.0` as 1), so it can name another record,
 * and surrounding spaces are lost. Anything else is returned as it is, for the reader to judge: a
 * number that keeps a fraction (`1.5`) or is past 2^53, `null`, arrays and objects stay refused.
 */
export function searchValueAsText(value: unknown): unknown {
  return typeof value === 'boolean' || Number.isSafeInteger(value)
    ? String(value)
    : value;
}
