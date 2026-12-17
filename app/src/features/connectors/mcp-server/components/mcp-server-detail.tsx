import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Page } from '@/functionals/page';
import { ConnectorTile } from '../../components/connector-tile';
import { MCP_DOCS_URL, MCP_SERVER_ASSISTANT } from '../constants';
import { McpServerCard } from './mcp-server-card';

/**
 * The page of the Kaiten MCP server, the entry of the AI assistants that has no
 * vendor of its own: what it is for, how a client connects, and its documentation.
 * Kaiten keeps no state of it, so there is nothing to connect or disconnect here.
 */
export function McpServerDetail() {
  const { t } = useTranslation();

  return (
    <Page layout="scroll">
      <Page.Fixed>
        <Page.Header>
          <Page.Leading>
            <Page.Icon>
              <ConnectorTile connector={MCP_SERVER_ASSISTANT} />
            </Page.Icon>
            <Page.Heading>
              <Page.Title>{t(MCP_SERVER_ASSISTANT.nameKey)}</Page.Title>
              <Page.Subtitle>
                {t('Pages.Integrations.Connectors.McpServer.description')}
              </Page.Subtitle>
            </Page.Heading>
          </Page.Leading>
          <Page.Actions>
            <Button
              nativeButton={false}
              render={
                <a
                  href={MCP_DOCS_URL}
                  rel="noopener noreferrer"
                  target="_blank"
                >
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
      </Page.Fixed>
      <Page.Scroll className="mt-6">
        <McpServerCard />
      </Page.Scroll>
    </Page>
  );
}
