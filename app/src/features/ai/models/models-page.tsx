import {
  AiLoading,
  AiQueryError,
  aiRateCardQueryOptions,
  modelsQueryOptions,
  useAiAccess,
  useAiNavigationContext,
} from '@/domains/ai-credits';
import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { Model } from '@/api-client';
import { Button } from '@/components/ui/button';
import { Page } from '@/functionals/page';
import { dataModelIcons } from '@/lib/data-model-icons';
import { ModelList } from './model-list';
import { ruleCountsByModel } from './model-list-model';

const ModelIcon = dataModelIcons.model;
const PricingIcon = dataModelIcons.aiPricing;

/**
 * The models a pool's rules price, as a list page like the others: the page
 * header with its icon and subtitle, then the list, whose body scrolls under
 * its toolbar.
 */
export function ModelsPage() {
  const context = useAiNavigationContext();
  const access = useAiAccess();
  const { t } = useTranslation();
  const query = useQuery({
    ...modelsQueryOptions,
    enabled: access.allows('listModels'),
  });
  // The rules that name each model come from the rate card, read where the
  // session may read it: the count is a dash, not a zero, where it may not.
  const rateCard = useQuery({
    ...aiRateCardQueryOptions,
    enabled:
      access.allows('getLicenses') && access.allows('listConversionRules'),
  });
  const ruleCounts = useMemo(
    () => (rateCard.data ? ruleCountsByModel(rateCard.data) : null),
    [rateCard.data],
  );
  const rulesOf = useCallback(
    (model: Model) =>
      ruleCounts ? (ruleCounts.get(model.slug) ?? 0) : undefined,
    [ruleCounts],
  );
  if (!access.available) return null;
  return (
    <Page className="h-full min-h-0 overflow-hidden">
      <Page.Header>
        <Page.Leading>
          <Page.Icon>
            <ModelIcon className="size-8 text-primary-subtle-foreground" />
          </Page.Icon>
          <Page.Heading>
            <Page.Title>{t('AI.Models.title')}</Page.Title>
            <Page.Subtitle>{t('AI.Models.description')}</Page.Subtitle>
          </Page.Heading>
        </Page.Leading>
        <Page.Actions>
          <Button
            nativeButton={false}
            variant="outline"
            render={
              <Link
                to="/ai/pricing"
                search={{
                  pool: context.entitlementSlug,
                  version: context.licenseSlug,
                }}
              />
            }
          >
            <PricingIcon aria-hidden="true" />
            {t('AI.Nav.pricing')}
          </Button>
        </Page.Actions>
      </Page.Header>
      <div className="min-h-0 flex-1">
        {query.data ? (
          // Also while a refetch fails: the list holds its search and filters.
          <ModelList models={query.data.items} rulesOf={rulesOf} />
        ) : query.isError ? (
          <div className="pt-6">
            <AiQueryError error={query.error} onRetry={() => query.refetch()} />
          </div>
        ) : (
          <div className="pt-6">
            <AiLoading label={t('AI.Models.loading')} />
          </div>
        )}
      </div>
    </Page>
  );
}
