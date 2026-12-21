import { describe, expect, it } from 'vite-plus/test';
import {
  type ChoosableColumn,
  columnVisibilityOf,
  differsFromDefaults,
  isColumnShown,
} from '../column-chooser';

const region: ChoosableColumn = { hiddenByDefault: false, id: 'region', label: 'Region' };
const owner: ChoosableColumn = { hiddenByDefault: true, id: 'owner', label: 'Owner' };
const COLUMNS = [region, owner];
const choice = (hidden: string[] = [], shown: string[] = []) => ({ hidden, shown });

describe('isColumnShown', () => {
  it('is the default of the column when the person chose nothing for it', () => {
    expect(isColumnShown(region, choice())).toBe(true);
    expect(isColumnShown(owner, choice())).toBe(false);
  });

  it('is what the person chose, in either direction', () => {
    expect(isColumnShown(region, choice(['region']))).toBe(false);
    expect(isColumnShown(owner, choice([], ['owner']))).toBe(true);
    expect(isColumnShown(region, choice([], ['region']))).toBe(true);
    expect(isColumnShown(owner, choice(['owner']))).toBe(false);
  });
});

describe('columnVisibilityOf', () => {
  it('hides the columns hidden by default, and those the person hid', () => {
    expect(columnVisibilityOf(COLUMNS, choice())).toEqual({ owner: false });
    expect(columnVisibilityOf(COLUMNS, choice(['region'], ['owner']))).toEqual({ region: false });
  });

  it('ignores an id the table no longer has', () => {
    expect(columnVisibilityOf(COLUMNS, choice(['retired'], ['gone']))).toEqual({ owner: false });
  });
});

describe('differsFromDefaults', () => {
  it('is false for the defaults, and for a choice that repeats them', () => {
    expect(differsFromDefaults(COLUMNS, choice())).toBe(false);
    expect(differsFromDefaults(COLUMNS, choice(['owner'], ['region']))).toBe(false);
  });

  it('is true as soon as one column shows or hides other than its default', () => {
    expect(differsFromDefaults(COLUMNS, choice(['region']))).toBe(true);
    expect(differsFromDefaults(COLUMNS, choice([], ['owner']))).toBe(true);
  });
});
