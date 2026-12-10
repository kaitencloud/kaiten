import { createContext, type ReactNode, useContext } from 'react';
import type { LicenseMatrixBuffer } from '../../hooks/use-license-matrix-buffer';

/**
 * What a cell needs to edit itself: the buffer and what the session may do,
 * and whether a save is running, during which nothing of the grid edits the
 * buffer or publishes.
 */
export type LicenseMatrixEditing = LicenseMatrixBuffer['editing'] & {
  locked: boolean;
};

const Context = createContext<LicenseMatrixEditing | null>(null);

/**
 * Hands the buffer to every cell, so that a cell reads its own edit from the
 * store and only that cell draws again when it changes.
 */
export function LicenseMatrixEditingProvider({
  children,
  value,
}: {
  children: ReactNode;
  value: LicenseMatrixEditing;
}) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** The buffer of the matrix a cell is drawn in. */
export function useLicenseMatrixEditing(): LicenseMatrixEditing {
  const value = useContext(Context);
  if (!value) {
    throw new Error(
      'A matrix cell is drawn outside LicenseMatrixEditingProvider',
    );
  }
  return value;
}
