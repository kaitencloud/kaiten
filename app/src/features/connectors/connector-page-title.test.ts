import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import en from '@/lib/i18n/locales/en';
import { connectorPageTitle } from './connector-page-title';

describe('connectorPageTitle', () => {
  beforeAll(() => {
    testI18n.addResourceBundle('en', 'translation', en, true, true);
  });

  it.each([
    ['stripe', 'Stripe'],
    ['attio', 'Attio'],
    ['mcp-server', 'MCP server'],
  ])('titles the page of %s "%s"', (connectorId, title) => {
    expect(connectorPageTitle(connectorId, testI18n.t)).toBe(title);
  });
});
