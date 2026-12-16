import { Link } from '@tanstack/react-router';
import { Pencil, RefreshCw, Trash } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Model } from '@/api-client';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAiAccess, useAiNavigationContext } from '@/domains/ai-credits';
import { TableActionButton, TableActions } from '@/functionals/table';
import { formatDecimalQuantity } from '@/lib/decimal';
import { cn } from '@/lib/utils';
import { vendorCostSummary } from './model-list-model';

export function ModelIdentity({ model }: { model: Model }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <p className="font-medium wrap-anywhere">{model.name}</p>
      <p className="font-mono text-xs text-muted-foreground wrap-anywhere">
        {model.slug}
      </p>
    </div>
  );
}

export function ModelProvider({ model }: { model: Model }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-0.5">
      <p>{model.vendor}</p>
      <p className="text-xs text-muted-foreground">
        {t(`AI.enums.${model.modality}`)}
      </p>
    </div>
  );
}

type Tone = { className?: string; variant: BadgeProps['variant'] };

// The tones of the other status badges of the console (vouchers): green while
// in use, amber on its way out, muted once archived.
const STATUS_TONES: Record<Model['status'], Tone> = {
  ACTIVE: { variant: 'success' },
  DEPRECATED: {
    className:
      'border-transparent bg-warning-subtle text-warning-subtle-foreground',
    variant: 'secondary',
  },
  ARCHIVED: { className: 'text-muted-foreground', variant: 'outline' },
};

export function ModelStatus({ model }: { model: Model }) {
  const { t } = useTranslation();
  const tone = STATUS_TONES[model.status];
  return (
    <Badge
      className={cn('whitespace-nowrap', tone.className)}
      data-status={model.status}
      variant={tone.variant}
    >
      {t(`AI.enums.${model.status}`)}
    </Badge>
  );
}

/** What the model costs at the vendor, on one line: per million tokens, or per unit. */
export function ModelVendorCost({ model }: { model: Model }) {
  const { t, i18n } = useTranslation();
  const summary = vendorCostSummary(model.vendorCosts);
  // As the language writes a number ("0,3" in French); the digits are the API's.
  const written = (value: string | null) =>
    value === null ? null : formatDecimalQuantity(value, i18n.language);
  const cost = summary && {
    input: written(summary.input),
    output: written(summary.output),
    unit: written(summary.unit),
  };
  if (!cost) {
    return (
      <span className="text-muted-foreground">{t('AI.Models.cost.none')}</span>
    );
  }
  const tokens =
    cost.input && cost.output
      ? t('AI.Models.cost.tokens', { input: cost.input, output: cost.output })
      : cost.input
        ? t('AI.Models.cost.inputOnly', { input: cost.input })
        : cost.output
          ? t('AI.Models.cost.outputOnly', { output: cost.output })
          : null;

  return (
    <div className="space-y-0.5 text-sm whitespace-nowrap tabular-nums">
      {tokens ? <p>{tokens}</p> : null}
      {cost.unit ? (
        <p>{t('AI.Models.cost.unit', { unit: cost.unit })}</p>
      ) : null}
    </div>
  );
}

/**
 * How many rules name the model, as a link to the rate card filtered on it.
 * Undefined while the rate card is not read (or may not be): a dash, not a 0.
 */
export function ModelRulesCount({
  count,
  model,
}: {
  count: number | undefined;
  model: Model;
}) {
  const { t } = useTranslation();
  if (count === undefined) {
    return <span className="text-muted-foreground">—</span>;
  }

  return (
    <Button
      nativeButton={false}
      variant="link"
      size="sm"
      className="h-auto px-0 tabular-nums"
      aria-label={t('AI.Models.rulesLink', {
        count,
        model: model.name,
      })}
      render={
        <Link
          to="/ai/pricing"
          // An archived model is hidden from the rate card unless asked for.
          search={{
            q: model.slug,
            status: model.status === 'ARCHIVED' ? 'all' : undefined,
          }}
        />
      }
    >
      {t('AI.Models.rulesCount', { count })}
    </Button>
  );
}

/**
 * A row's actions, as icon buttons like every other table of the console: its
 * source and vendor pricing, its form, and its deletion. The list opens the
 * deletion's dialog, outside the table, so that neither a search that narrows
 * the rows nor a refetch closes it.
 */
export function ModelActions({
  model,
  onDelete,
}: {
  model: Model;
  onDelete: (model: Model) => void;
}) {
  const context = useAiNavigationContext();
  const access = useAiAccess();
  const { t } = useTranslation();
  if (!access.allows('getModel')) return null;
  const mayUpdate = access.allows('updateModel');
  return (
    <TableActions>
      <TableActionButton asChild tooltip={t('AI.OpenRouter.sourcePricing')}>
        <Link
          to="/ai/models/$modelSlug/source"
          params={{ modelSlug: model.slug }}
          search={context}
        >
          <RefreshCw className="size-4" />
        </Link>
      </TableActionButton>
      {mayUpdate ? (
        <TableActionButton asChild tooltip={t('AI.Models.edit')}>
          <Link
            to="/ai/models/$modelSlug/edit"
            params={{ modelSlug: model.slug }}
            search={context}
          >
            <Pencil className="size-4" />
          </Link>
        </TableActionButton>
      ) : (
        <TableActionButton disabled tooltip={t('AI.Models.edit')}>
          <Pencil className="size-4" />
        </TableActionButton>
      )}
      <TableActionButton
        disabled={!access.allows('deleteModel')}
        tooltip={t('AI.Models.deleteModel', { model: model.name })}
        onClick={() => onDelete(model)}
      >
        <Trash className="size-4" />
      </TableActionButton>
    </TableActions>
  );
}
