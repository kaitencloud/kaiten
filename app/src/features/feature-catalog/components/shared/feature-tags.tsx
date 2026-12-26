import { Hash } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

type FeatureTagsProps = {
  className?: string;
  /** How many tags are drawn before "+n" says there are more. All of them when left out. */
  limit?: number;
  tags: readonly string[];
};

function TagChip({ tag }: { tag: string }) {
  return (
    <Badge
      className="max-w-48 gap-0.5 px-1.5 py-0 font-normal text-muted-foreground"
      title={tag}
      variant="outline"
    >
      <Hash aria-hidden className="size-3 shrink-0" />
      <span className="truncate">{tag}</span>
    </Badge>
  );
}

// The tags that do not fit are named in a tooltip, and for a screen reader beside the
// "+n", so that the count is never the only thing said about them.
function MoreTags({ tags }: { tags: readonly string[] }) {
  const { t } = useTranslation();

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className="rounded-sm px-1 text-xs text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            data-row-actions
            tabIndex={0}
          />
        }
      >
        <span aria-hidden>+{tags.length}</span>
        <span className="sr-only">
          {t('Pages.Features.List.moreTags', {
            count: tags.length,
            tags: tags.join(', '),
          })}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs whitespace-normal">
        {tags.join(', ')}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The tags of a Feature as flat chips. With a `limit`, the first ones and a "+n" that names
 * the rest, so that a column stays a few chips wide whatever a Feature carries.
 */
export function FeatureTags({ className, limit, tags }: FeatureTagsProps) {
  const shown = limit === undefined ? tags : tags.slice(0, limit);
  const rest = limit === undefined ? [] : tags.slice(limit);

  function renderTag(tag: string) {
    return <TagChip key={tag} tag={tag} />;
  }

  return (
    <div className={cn('inline-flex flex-wrap items-center gap-1', className)}>
      {shown.map(renderTag)}
      {rest.length > 0 ? <MoreTags tags={rest} /> : null}
    </div>
  );
}
