import type { MatrixSaveDeps } from './license-matrix-save-runner';

/** What the copy of a base reads and writes, and what the session may do. */
export type MatrixBaseCopySources = {
  /** Whether billing is on: the prices are copied only then. */
  hasBilling: boolean;
  /** Whether the session may list and create conversion rules. */
  mayCopyRules: boolean;
  /**
   * A fresh read of AI access: `false` when AI is off, a rejection when it
   * could not be read.
   */
  readAiAccess: () => Promise<boolean>;
  /** Checks, before the draft exists, that the base's prices can be copied. */
  checkPrices: (baseSlug: string) => Promise<void>;
  /** Copies the base's prices the draft has no copy of yet. */
  copyPrices: (baseSlug: string, draftSlug: string) => Promise<void>;
  /** Copies the base's conversion rules the draft has no copy of yet. */
  copyRules: (baseSlug: string, draftSlug: string) => Promise<void>;
};

/**
 * What gives a new draft the prices (where billing is on) and the conversion
 * rules (behind AI credits) of its base, from where a copy stopped: absent
 * where neither can be copied. AI access is read when the rules are due, and
 * a read that fails fails the copy, as any other of its failures does: the
 * draft stays unfinished, and the next save completes it. Only an answer that
 * AI is off leaves the rules out.
 */
export function matrixBaseCopy(
  sources: MatrixBaseCopySources,
): MatrixSaveDeps['copy'] {
  const { hasBilling, mayCopyRules } = sources;
  if (!hasBilling && !mayCopyRules) return undefined;

  return {
    check: async (baseSlug) => {
      if (hasBilling) await sources.checkPrices(baseSlug);
    },
    run: async (baseSlug, draftSlug) => {
      if (hasBilling) await sources.copyPrices(baseSlug, draftSlug);
      if (mayCopyRules && (await sources.readAiAccess())) {
        await sources.copyRules(baseSlug, draftSlug);
      }
    },
  };
}
