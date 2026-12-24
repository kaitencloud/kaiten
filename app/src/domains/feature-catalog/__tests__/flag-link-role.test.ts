import { describe, expect, it } from 'vite-plus/test';
import { NO_ROLE, roleBodyOf, roleOptionOf } from '../logic/flag-link-role';

describe('the role of a link', () => {
  it.each([
    ['GATING', { role: 'GATING' }],
    ['ROLLOUT', { role: 'ROLLOUT' }],
    ['AB_TEST', { role: 'AB_TEST' }],
    ['KILL_SWITCH', { role: 'KILL_SWITCH' }],
    [NO_ROLE, undefined],
    ['', undefined],
    ['not-a-role', undefined],
  ])('is sent for the choice %s as %j: none is no body', (option, body) => {
    expect(roleBodyOf(option)).toEqual(body);
  });

  it('is the choice "none" for a link that has no role', () => {
    expect(roleOptionOf(null)).toBe(NO_ROLE);
    expect(roleOptionOf('AB_TEST')).toBe('AB_TEST');
  });
});
