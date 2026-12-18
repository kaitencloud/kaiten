import { ArrowRight, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { AI_ASSISTANT_DOCS_URLS } from '../constants';
import type { AiAssistantMeta } from '../types';

type AiAssistantActionProps = {
  assistant: AiAssistantMeta;
  /** The assistant's name, already translated, for the accessible name of its link. */
  name: string;
  onOpenMcpServer: () => void;
};

/**
 * The Connect of an AI assistant. The MCP server's opens its page in the console;
 * the others' are links to the assistant's page of the documentation, which says
 * how to add Kaiten to it. They open in a new tab and are named after the assistant.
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
          href={AI_ASSISTANT_DOCS_URLS[assistant.id]}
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
