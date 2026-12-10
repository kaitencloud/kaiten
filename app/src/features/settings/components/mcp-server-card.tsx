import { Link } from '@tanstack/react-router';
import { ArrowRight, Bot, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CopyableValueField } from '@/components/copyable-value-field';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import env from '@/env';
import { MCP_AUTH_HEADER, MCP_DOCS_URL } from '../constants';
import { SettingsCardHeader } from './settings-card-header';

/**
 * Where an AI agent connects to this organization: the Kaiten MCP server. A
 * deployment that runs the server next to its API names it in `VITE_MCP_URL`,
 * and the card offers that URL to copy with how a client authenticates; one
 * that does not says so. Where the gateway in front of the server also offers
 * OAuth sign-in (`VITE_MCP_OAUTH`), the card says first that a client can sign
 * in with the URL alone, then that the service account token still works. The
 * documentation is linked either way. The card reads no server data: what the
 * agent may do is the person's role or the token's to say, not the page's.
 */
export function McpServerCard() {
  const { t } = useTranslation();
  const mcpUrl = env.MCP_URL;
  const signIn = Boolean(mcpUrl) && env.MCP_OAUTH;

  return (
    <Card data-testid="mcp-server">
      <SettingsCardHeader
        action={
          <Button
            variant="outline"
            nativeButton={false}
            role="link"
            render={
              <a href={MCP_DOCS_URL} rel="noopener noreferrer" target="_blank">
                {t('Pages.Settings.Mcp.docs')}
                <ExternalLink aria-hidden className="size-3.5" />
              </a>
            }
          />
        }
        description={t('Pages.Settings.Mcp.description')}
        icon={Bot}
        title={t('Pages.Settings.Mcp.title')}
      />
      <CardContent className={signIn ? 'space-y-6' : 'space-y-3'}>
        {mcpUrl ? (
          <>
            <CopyableValueField
              copiedMessage={t('Pages.Settings.Mcp.copied')}
              copyFailedMessage={t('Pages.Settings.Mcp.copyFailed')}
              copyLabel={t('Pages.Settings.Mcp.copy')}
              label={t('Pages.Settings.Mcp.urlLabel')}
              value={mcpUrl}
            />
            {signIn ? (
              <>
                <div className="space-y-1" data-testid="mcp-sign-in">
                  <h3 className="text-sm font-medium">
                    {t('Pages.Settings.Mcp.signInTitle')}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {t('Pages.Settings.Mcp.signIn')}
                  </p>
                </div>
                <div className="space-y-3" data-testid="mcp-token">
                  <div className="space-y-1">
                    <h3 className="text-sm font-medium">
                      {t('Pages.Settings.Mcp.tokenTitle')}
                    </h3>
                    <TokenHeader sentence={t('Pages.Settings.Mcp.tokenAuth')} />
                  </div>
                  <ServiceAccountsLink />
                </div>
              </>
            ) : (
              <>
                <TokenHeader sentence={t('Pages.Settings.Mcp.auth')} />
                <ServiceAccountsLink />
              </>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Settings.Mcp.notHosted')}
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
      {t('Pages.Settings.Mcp.serviceAccounts')}
      <ArrowRight aria-hidden className="size-3.5" />
    </Link>
  );
}
