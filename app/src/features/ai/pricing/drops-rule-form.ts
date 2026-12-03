import type { GuardedLocation } from '@/hooks/use-dirty-guard';

const FORM_KEYS = ['cell', 'pool', 'type', 'family'] as const;

/**
 * Whether going from one location to another drops the open rule form: another
 * page, or another cell, pool, request type or family of the rate card. A
 * change of the search box or of the status filter keeps the form.
 */
export function dropsRuleForm(current: GuardedLocation, next: GuardedLocation) {
  if (current.pathname !== next.pathname) {
    return true;
  }
  const from = (current.search ?? {}) as Record<string, unknown>;
  const to = (next.search ?? {}) as Record<string, unknown>;

  return FORM_KEYS.some((key) => from[key] !== to[key]);
}
