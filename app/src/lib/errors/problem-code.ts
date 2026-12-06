import type {
  ApiProblemCode,
  ProblemCode,
  ProblemOperation,
  ProblemReason,
  ProblemReasonOf,
} from '@/api-client/error-codes.gen';

export type {
  ApiProblemCode,
  ProblemCode,
  ProblemOperation,
  ProblemReason,
  ProblemReasonOf,
};

/**
 * The problem codes of the API, as the console names them.
 *
 * A response carries its code as text, so a reader of one compares text. What
 * these helpers add is the check at build time: the code, the reason or the
 * operation a reader names must be one the API answers (`app/error-codes.json`,
 * `pnpm run generate`), so a code the API stops answering fails the type check
 * where the console still reads it.
 */

/** A table keyed by the codes it knows; the other codes are absent. */
export type ProblemCodeTable<Value> = Readonly<
  Partial<Record<ProblemCode, Value>>
>;

/**
 * Reads the entry of `code` in a table keyed by problem codes. The code of a
 * response is any text: one the table does not know has no entry.
 */
export function lookupProblemCode<Value>(
  table: ProblemCodeTable<Value>,
  code: string | null | undefined,
): Value | undefined {
  return code && Object.hasOwn(table, code)
    ? (table as Readonly<Record<string, Value>>)[code]
    : undefined;
}

/** `code` is `expected`. */
export function isProblemCode(
  code: string | null | undefined,
  expected: ProblemCode,
): boolean {
  return code === expected;
}

/** `code` is the `reason` of any operation: `hasProblemReason(code, 'BoundaryPending')`. */
export function hasProblemReason(
  code: string | null | undefined,
  reason: ProblemReason,
): boolean {
  return code?.endsWith(`.${reason}`) ?? false;
}

/** `code` is a code of `operation`, whatever its reason. */
export function hasProblemOperation(
  code: string | null | undefined,
  operation: ProblemOperation,
): boolean {
  return code?.startsWith(`${operation}.`) ?? false;
}

/**
 * The reason of a code, read as text: the part after its first dot. The type
 * is that of `Reasons`, which the reader names so that a table of reasons can be
 * checked against the API.
 */
export function problemReasonOf<Reasons extends string = ProblemReason>(
  code: string | null | undefined,
): Reasons | undefined {
  const dot = code?.indexOf('.') ?? -1;
  return code && dot >= 0 ? (code.slice(dot + 1) as Reasons) : undefined;
}
