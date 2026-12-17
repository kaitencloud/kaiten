import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Page } from '@/functionals/page';
import { ConnectorTile } from '../../components/connector-tile';
import { MCP_SERVER_ASSISTANT } from '../../constants';
import { MCP_DOCS_URL } from '../constants';
import { McpServerCard } from './mcp-server-card';

/**
 * The page of the Kaiten MCP server, the entry of the AI assistants that has no
 * vendor of its own: what it is for, how a client connects, and its documentation.
 * Kaiten keeps no state of it, so there is nothing to connect or disconnect here.
 */
export function McpServerDetail() {
  const { t } = useTranslation();

  return (
    <Page className="h-full min-h-0 overflow-hidden">
      <Page.Header>
        <Page.Leading>
          <Page.Icon>
            <ConnectorTile connector={MCP_SERVER_ASSISTANT} />
          </Page.Icon>
          <Page.Heading>
            <Page.Title>{t(MCP_SERVER_ASSISTANT.name)}</Page.Title>
            <Page.Subtitle>
              {t('Pages.Integrations.Connectors.McpServer.description')}
            </Page.Subtitle>
          </Page.Heading>
        </Page.Leading>
        <Page.Actions>
          <Button
            nativeButton={false}
            render={
              <a href={MCP_DOCS_URL} rel="noopener noreferrer" target="_blank">
                {t('Pages.Integrations.Connectors.McpServer.docs')}
                <ExternalLink aria-hidden className="size-3.5" />
              </a>
            }
            role="link"
            size="sm"
            variant="outline"
          />
        </Page.Actions>
      </Page.Header>
      <div className="mt-6 min-h-0 flex-1 overflow-y-auto">
        <McpServerCard />
      </div>
    </Page>
  );
}
