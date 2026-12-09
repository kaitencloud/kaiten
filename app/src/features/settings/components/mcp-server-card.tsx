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
 * that does not says so. The documentation is linked either way. The card reads
 * no server data: what the agent may do is the token's to say, not the page's.
 */
export function McpServerCard() {
  const { t } = useTranslation();
  const mcpUrl = env.MCP_URL;

  return (
    <Card data-testid="mcp-server">
      <SettingsCardHeader
        action={
          <Button
            variant="outline"
            nativeButton={false}
            role="link"
            render={
              <a
                href={MCP_DOCS_URL}
                rel="noopener noreferrer"
                target="_blank"
              >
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
      <CardContent className="space-y-3">
        {mcpUrl ? (
          <>
            <CopyableValueField
              copiedMessage={t('Pages.Settings.Mcp.copied')}
              copyFailedMessage={t('Pages.Settings.Mcp.copyFailed')}
              copyLabel={t('Pages.Settings.Mcp.copy')}
              label={t('Pages.Settings.Mcp.urlLabel')}
              value={mcpUrl}
            />
            <p className="text-sm text-muted-foreground">
              {t('Pages.Settings.Mcp.auth')}{' '}
              <code className="font-mono text-xs text-foreground">
                {MCP_AUTH_HEADER}
              </code>
            </p>
            <Link
              className="inline-flex items-center gap-1 text-sm font-medium text-primary-subtle-foreground"
              to="/integrations/service-accounts"
            >
              {t('Pages.Settings.Mcp.serviceAccounts')}
              <ArrowRight aria-hidden className="size-3.5" />
            </Link>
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
