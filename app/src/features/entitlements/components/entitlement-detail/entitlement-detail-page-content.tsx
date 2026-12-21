import { useAiAccess, isAiEntitlement } from '@/domains/ai-credits';
import { useCanPerform } from '@/domains/billing';
import { EntityIcon } from '@/components/ui/icon';
import { Badge } from '@/components/ui/badge';
import { isCombinedEntitlement } from '@/domains/entitlement-usage';
import { useRouterState } from '@tanstack/react-router';
import { type PropsWithChildren, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Entitlement } from '@/api-client';
import { DetailEntityLayout } from '@/functionals/detail-entity-layout';
import { EditableTitle, Page } from '@/functionals/page';
import { dataModelIcons } from '@/lib/data-model-icons';
import { getActiveTabFromPathname } from '@/lib/detail';
import { useSaveEntitlementFields } from '../../hooks/use-save-entitlement-fields';
import {
  EntitlementDetailProvider,
  useEntitlementDetailContext,
} from './entitlement-detail-context';
import { EntitlementDetailStats } from './entitlement-detail-stats';
import { EntitlementIconDialog } from './entitlement-icon-dialog';

type EntitlementDetailPageContentProps = PropsWithChildren<{
  entitlement: Entitlement;
  entitlementSlug: string;
}>;

const EntitlementComponentIcon = dataModelIcons.entitlement;
const entitlementIconFallback = (
  <EntitlementComponentIcon className="size-8 text-primary-subtle-foreground" />
);

const useEntitlementActiveTab = (entitlementSlug: string) => {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  return getActiveTabFromPathname({
    defaultTab: 'overview',
    matchers: [
      { suffix: '/pricing', value: 'pricing' },
      { suffix: '/usage', value: 'usage' },
    ],
    pathname,
    basePath: `/catalog/entitlements/${entitlementSlug}`,
  });
};

function EntitlementDetailHeader({
  entitlement,
}: {
  entitlement: Entitlement;
}) {
  const { t } = useTranslation();
  const [iconDialogOpen, setIconDialogOpen] = useState(false);
  // The values of the entitlement are edited in place on its Overview; the title
  // renames it and the icon changes it through the same save.
  const saveEntitlementFields = useSaveEntitlementFields(entitlement);
  const mayUpdate =
    useCanPerform('entitlement.update') && Boolean(entitlement.slug);
  const icon = (
    <EntityIcon
      token={entitlement.icon}
      className="size-8 text-primary-subtle-foreground"
      emptyFallback={entitlementIconFallback}
    />
  );

  return (
    <Page.Header>
      <Page.Leading>
        <Page.Icon>
          {mayUpdate ? (
            <>
              <button
                type="button"
                onClick={() => setIconDialogOpen(true)}
                aria-label={t('Pages.Entitlements.Detail.iconDialog.editLabel')}
                title={t('Pages.Entitlements.Detail.iconDialog.editLabel')}
                className="flex cursor-pointer items-center justify-center rounded-md p-1 transition-colors hover:bg-accent"
              >
                {icon}
              </button>
              <EntitlementIconDialog
                entitlement={entitlement}
                open={iconDialogOpen}
                onOpenChange={setIconDialogOpen}
              />
            </>
          ) : (
            icon
          )}
        </Page.Icon>
        <Page.Heading>
          <Page.TitleRow>
            <Page.Title>
              <EditableTitle
                value={entitlement.name}
                onSave={(name) => saveEntitlementFields({ name })}
                label={t('Pages.Entitlements.Detail.editName')}
                disabled={!mayUpdate}
              />
            </Page.Title>
            {entitlement.type === 'NUMBER_AI_CREDIT' ? (
              <Badge variant="secondary">{t('AI.Pool.typeLabel')}</Badge>
            ) : null}
          </Page.TitleRow>
          <Page.Subtitle>
            {entitlement.description ??
              t(
                'Pages.Entitlements.Detail.fallback.noDescription',
                'No description provided.',
              )}
          </Page.Subtitle>
        </Page.Heading>
      </Page.Leading>
    </Page.Header>
  );
}

const getEntitlementTabs = (
  entitlementSlug: string,
  t: ReturnType<typeof useTranslation>['t'],
  entitlement: Entitlement,
  licenseSlug?: string,
  mayPriceAi = false,
) => {
  return [
    {
      label: t('Pages.Entitlements.Detail.tabs.overview', 'Overview'),
      params: { entitlementSlug },
      to: '/catalog/entitlements/$entitlementSlug',
      value: 'overview',
      search: { licenseSlug },
    },
    // A credit pool's Pricing tab summarises the rate card per version.
    ...(mayPriceAi && entitlement.type === 'NUMBER_AI_CREDIT'
      ? [
          {
            label: t('AI.Pool.pricingTab'),
            params: { entitlementSlug },
            to: '/catalog/entitlements/$entitlementSlug/pricing',
            value: 'pricing',
            search: { licenseSlug, version: licenseSlug },
          },
        ]
      : []),
    {
      label: t('Pages.Entitlements.Detail.tabs.usage', 'Usage'),
      params: { entitlementSlug },
      to: '/catalog/entitlements/$entitlementSlug/usage',
      value: 'usage',
      search: { licenseSlug },
    },
  ];
};

function EntitlementDetailLayout({
  children,
  entitlementSlug,
}: PropsWithChildren<{ entitlementSlug: string }>) {
  const { i18n, t } = useTranslation();
  const access = useAiAccess();
  const activeTab = useEntitlementActiveTab(entitlementSlug);
  const licenseSlug = useRouterState({
    select: (state) => {
      const slug = state.location.search.licenseSlug;
      return typeof slug === 'string' ? slug : undefined;
    },
  });
  const locale = i18n.resolvedLanguage ?? 'en-US';
  const { entitlement, isLoading, isUsageLoading, metrics } =
    useEntitlementDetailContext();

  return (
    <DetailEntityLayout>
      <DetailEntityLayout.Top>
        <EntitlementDetailHeader entitlement={entitlement} />
        {activeTab !== 'pricing' && (
          <EntitlementDetailStats
            combined={isCombinedEntitlement(entitlement)}
            isLoading={isLoading}
            isUsageLoading={isUsageLoading}
            locale={locale}
            metrics={metrics}
          />
        )}
      </DetailEntityLayout.Top>
      <DetailEntityLayout.Body>
        <DetailEntityLayout.Tabs
          activeTab={activeTab}
          items={getEntitlementTabs(
            entitlementSlug,
            t,
            entitlement,
            licenseSlug,
            access.allows('getLicenses') &&
              access.allows('listConversionRules'),
          )}
        />
        <DetailEntityLayout.Content>{children}</DetailEntityLayout.Content>
      </DetailEntityLayout.Body>
    </DetailEntityLayout>
  );
}

export function EntitlementDetailPageContent({
  children,
  entitlement,
  entitlementSlug,
}: EntitlementDetailPageContentProps) {
  const access = useAiAccess();
  if (isAiEntitlement(entitlement.type) && !access.available) return null;
  return (
    <EntitlementDetailProvider entitlement={entitlement}>
      <EntitlementDetailLayout entitlementSlug={entitlementSlug}>
        {children}
      </EntitlementDetailLayout>
    </EntitlementDetailProvider>
  );
}
