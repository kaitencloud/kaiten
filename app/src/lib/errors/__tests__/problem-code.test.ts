import { describe, expect, it } from 'vite-plus/test';
import {
  hasProblemOperation,
  hasProblemReason,
  isProblemCode,
  lookupProblemCode,
  problemReasonOf,
  type ProblemCodeTable,
} from '..';

describe('the problem codes of the API', () => {
  it('compares a code with one the API answers', () => {
    expect(isProblemCode('Customer.NotFound', 'Customer.NotFound')).toBe(true);
    expect(isProblemCode('Customer.Gone', 'Customer.NotFound')).toBe(false);
    expect(isProblemCode(undefined, 'Customer.NotFound')).toBe(false);
  });

  it('refuses at build time a code the API does not answer', () => {
    // @ts-expect-error no API answers this code
    expect(isProblemCode('Customer.Gone', 'Customer.Gone')).toBe(true);
    // @ts-expect-error no API answers this reason
    expect(hasProblemReason('Customer.Gone', 'Gone')).toBe(true);
    // @ts-expect-error no API has this operation
    expect(hasProblemOperation('Gone.Customer', 'Gone')).toBe(true);
    const table: ProblemCodeTable<string> = {
      // @ts-expect-error no API answers this code
      'Customer.Gone': 'gone',
    };
    expect(table).toBeDefined();
  });

  it('reads the reason of any operation', () => {
    expect(hasProblemReason('SetInstanceAddonQuantity.BoundaryPending', 'BoundaryPending')).toBe(true);
    expect(hasProblemReason('BoundaryPendingX.Other', 'BoundaryPending')).toBe(false);
    expect(hasProblemReason(undefined, 'BoundaryPending')).toBe(false);
  });

  it('reads the operation of a code', () => {
    expect(hasProblemOperation('Billing.Disabled', 'Billing')).toBe(true);
    expect(hasProblemOperation('BillingX.Disabled', 'Billing')).toBe(false);
    expect(hasProblemOperation(null, 'Billing')).toBe(false);
  });

  it('looks a code up in a table, and finds nothing for a code the table lacks', () => {
    const table: ProblemCodeTable<string> = { 'Customer.NotFound': 'gone' };

    expect(lookupProblemCode(table, 'Customer.NotFound')).toBe('gone');
    expect(lookupProblemCode(table, 'Anything.Else')).toBeUndefined();
    expect(lookupProblemCode(table, 'toString')).toBeUndefined();
    expect(lookupProblemCode(table, undefined)).toBeUndefined();
  });

  it('reads the reason of a code as the text after its operation', () => {
    expect(problemReasonOf('CreateVoucher.InvalidCode')).toBe('InvalidCode');
    expect(problemReasonOf('NOT_FOUND')).toBeUndefined();
    expect(problemReasonOf(undefined)).toBeUndefined();
  });
});
