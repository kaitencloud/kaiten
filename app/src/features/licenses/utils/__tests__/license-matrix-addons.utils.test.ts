import { describe, expect, it } from 'vite-plus/test';
import type { MatrixAddonGrant } from '../../queries/license-matrix-query-options';
import { indexMatrixAddons } from '../license-matrix-addons.utils';

const grant = (
  entitlementSlug: string,
  lifecycleState: MatrixAddonGrant['lifecycleState'] = 'PUBLISHED',
) => ({ entitlementSlug, lifecycleState }) as MatrixAddonGrant;
const answered = (grants: MatrixAddonGrant[]) => ({
  data: { grants, readable: true as const },
  isError: false,
});
const failed = { isError: true };

describe('indexMatrixAddons', () => {
  it('indexes the published grants of each family by entitlement', () => {
    const { failed: none, index } = indexMatrixAddons(
      ['pro', 'starter'],
      [answered([grant('seats'), grant('sso', 'DRAFT')]), answered([])],
    );

    expect(none).toEqual([]);
    expect(index?.get('pro')?.get('seats')).toEqual([grant('seats')]);
    expect(index?.get('pro')?.has('sso')).toBe(false);
    expect(index?.get('starter')?.size).toBe(0);
  });

  it('makes a family whose read failed unreadable, not granted by no add-on, and lists it', () => {
    const { failed: families, index } = indexMatrixAddons(
      ['pro', 'starter', 'team'],
      [answered([grant('seats')]), failed, answered([grant('sso')])],
    );

    expect(families).toEqual(['starter']);
    expect(index?.has('starter')).toBe(false);
    expect(index?.get('pro')?.get('seats')).toHaveLength(1);
    expect(index?.get('team')?.get('sso')).toHaveLength(1);
  });

  it('keeps a read that failed again unreadable, whatever it answered before', () => {
    const { failed: families, index } = indexMatrixAddons(
      ['pro'],
      [{ ...answered([grant('seats')]), isError: true }],
    );

    expect(families).toEqual(['pro']);
    expect(index?.has('pro')).toBe(false);
  });

  it('reads nothing where the grants cannot be read at all, as billing off', () => {
    expect(
      indexMatrixAddons(
        ['pro', 'starter'],
        [
          answered([grant('seats')]),
          {
            data: { readable: false as const, reason: 'BILLING_OFF' as const },
            isError: false,
          },
        ],
      ),
    ).toEqual({ failed: [], index: undefined });
  });

  it('gives a family still being read an empty entry until it answers', () => {
    const { failed: families, index } = indexMatrixAddons(
      ['pro'],
      [{ isError: false }],
    );

    expect(families).toEqual([]);
    expect(index?.get('pro')?.size).toBe(0);
  });
});
