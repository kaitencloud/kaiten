import { ArrowRight, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import env from '@/env';
import { AI_ASSISTANT_DOCS_URLS, claudeAddConnectorUrl } from '../constants';
import type { AiAssistantMeta } from '../types';

type AiAssistantActionProps = {
  assistant: AiAssistantMeta;
  /** The assistant's name, already translated, for the accessible name of its link. */
  name: string;
  onOpenMcpServer: () => void;
};

/**
 * The Connect of an AI assistant. The MCP server's opens its page in the console;
 * the others' are links that open in a new tab, named after the assistant.
 */
export function AiAssistantAction({
  assistant,
  name,
  onOpenMcpServer,
}: AiAssistantActionProps) {
  const { t } = useTranslation();

  if (assistant.id === 'mcp-server') {
    return (
      <Button size="sm" className="w-full" onClick={onOpenMcpServer}>
        {t('Pages.Integrations.Connectors.Card.connect')}
        <ArrowRight />
      </Button>
    );
  }

  return (
    <Button
      aria-label={t('Pages.Integrations.Connectors.Card.connectExternal', {
        name,
      })}
      className="w-full"
      nativeButton={false}
      render={
        <a
          href={aiAssistantHref(assistant.id)}
          rel="noopener noreferrer"
          target="_blank"
        >
          {t('Pages.Integrations.Connectors.Card.connect')}
          <ExternalLink aria-hidden />
        </a>
      }
      role="link"
      size="sm"
    />
  );
}

/**
 * Where an assistant's Connect leads. Claude has a dialog of its own that takes the
 * server's URL, worth opening only where a client can sign in with the URL alone;
 * everywhere else, and for the others, the documentation says how to add it.
 */
function aiAssistantHref(
  id: Exclude<AiAssistantMeta['id'], 'mcp-server'>,
): string {
  if (id === 'claude' && env.MCP_URL && env.MCP_OAUTH) {
    return claudeAddConnectorUrl(env.MCP_URL);
  }

  return AI_ASSISTANT_DOCS_URLS[id];
}
