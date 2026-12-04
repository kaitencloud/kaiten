import { describe, expect, it } from 'vite-plus/test';
import { dropsRuleForm } from '../drops-rule-form';

describe('dropsRuleForm', () => {
  const at = (search: Record<string, unknown>, pathname = '/ai/pricing') => ({ pathname, search });

  it('is true for another page, cell, pool, request type or family', () => {
    const open = at({ cell: 'pro~gpt-5', pool: 'credits' });

    expect(dropsRuleForm(open, at({}, '/ai/models'))).toBe(true);
    expect(dropsRuleForm(open, at({ cell: 'pro~*', pool: 'credits' }))).toBe(true);
    expect(dropsRuleForm(open, at({ pool: 'credits' }))).toBe(true);
    expect(dropsRuleForm(open, at({ cell: 'pro~gpt-5', pool: 'other' }))).toBe(true);
    expect(dropsRuleForm(open, at({ cell: 'pro~gpt-5', pool: 'credits', type: 'EMBEDDING' }))).toBe(true);
    expect(dropsRuleForm(open, at({ cell: 'pro~gpt-5', pool: 'credits', family: 'pro' }))).toBe(true);
  });

  it('is false for what keeps the form: the search box and the status filter', () => {
    const open = at({ cell: 'pro~gpt-5', pool: 'credits' });

    expect(dropsRuleForm(open, at({ cell: 'pro~gpt-5', pool: 'credits', q: 'gpt', status: 'all' }))).toBe(false);
  });
});
