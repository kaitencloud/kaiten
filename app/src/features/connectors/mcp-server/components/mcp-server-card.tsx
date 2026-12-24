import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CopyableValueField } from '@/components/copyable-value-field';
import { Card, CardContent } from '@/components/ui/card';
import env from '@/env';
import { MCP_AUTH_HEADER } from '../constants';

/**
 * How an AI agent connects to this organization through the Kaiten MCP server. A
 * deployment that runs the server next to its API names it in `VITE_MCP_URL`,
 * and the card offers that URL to copy with how a client authenticates; one
 * that does not says so. Where the gateway in front of the server also offers
 * OAuth sign-in (`VITE_MCP_OAUTH`), the card says first that a client can sign
 * in with the URL alone, then that the service account token still works. The
 * card reads no server data: what the agent may do is the person's role or the
 * token's to say, not the page's.
 */
export function McpServerCard() {
  const { t } = useTranslation();
  const mcpUrl = env.MCP_URL;
  const signIn = Boolean(mcpUrl) && env.MCP_OAUTH;

  return (
    <Card data-testid="mcp-server">
      <CardContent className={signIn ? 'space-y-6' : 'space-y-3'}>
        {mcpUrl ? (
          <>
            <div data-tour="mcp-server-url">
              <CopyableValueField
                copiedMessage={t(
                  'Pages.Integrations.Connectors.McpServer.copied',
                )}
                copyFailedMessage={t(
                  'Pages.Integrations.Connectors.McpServer.copyFailed',
                )}
                copyLabel={t('Pages.Integrations.Connectors.McpServer.copy')}
                label={t('Pages.Integrations.Connectors.McpServer.urlLabel')}
                value={mcpUrl}
              />
            </div>
            {signIn ? (
              <>
                <div className="space-y-1" data-testid="mcp-sign-in">
                  <h2 className="text-sm font-medium">
                    {t('Pages.Integrations.Connectors.McpServer.signInTitle')}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {t('Pages.Integrations.Connectors.McpServer.signIn')}
                  </p>
                </div>
                <div className="space-y-3" data-testid="mcp-token">
                  <div className="space-y-1">
                    <h2 className="text-sm font-medium">
                      {t('Pages.Integrations.Connectors.McpServer.tokenTitle')}
                    </h2>
                    <TokenHeader
                      sentence={t(
                        'Pages.Integrations.Connectors.McpServer.tokenAuth',
                      )}
                    />
                  </div>
                  <ServiceAccountsLink />
                </div>
              </>
            ) : (
              <>
                <TokenHeader
                  sentence={t('Pages.Integrations.Connectors.McpServer.auth')}
                />
                <ServiceAccountsLink />
              </>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Integrations.Connectors.McpServer.notHosted')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function TokenHeader({ sentence }: { sentence: string }) {
  return (
    <p className="text-sm text-muted-foreground">
      {sentence}{' '}
      <code className="font-mono text-xs text-foreground">
        {MCP_AUTH_HEADER}
      </code>
    </p>
  );
}

function ServiceAccountsLink() {
  const { t } = useTranslation();

  return (
    <Link
      className="inline-flex items-center gap-1 text-sm font-medium text-primary-subtle-foreground"
      to="/integrations/service-accounts"
    >
      {t('Pages.Integrations.Connectors.McpServer.serviceAccounts')}
      <ArrowRight aria-hidden className="size-3.5" />
    </Link>
  );
}
