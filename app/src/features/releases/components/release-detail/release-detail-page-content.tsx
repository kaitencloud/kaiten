import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { CalendarClock, Rocket, Trash } from 'lucide-react';
import type { PropsWithChildren } from 'react';
import { useTranslation } from 'react-i18next';
import type { Release } from '@/api-client';
import { DestructiveActionButton } from '@/components/destructive-action-button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  formatReleaseStatus,
  getReleaseStatusBadgeVariant,
} from '@/domains/release-management';
import { DetailEntityLayout } from '@/functionals/detail-entity-layout';
import { Page, PageActionsMenu } from '@/functionals/page';
import { StatCard } from '@/functionals/stat-card';
import { dataModelIcons } from '@/lib/data-model-icons';
import { formatDetailDateTime, getActiveTabFromPathname } from '@/lib/detail';
import { useDeleteReleaseMutation } from '../../hooks';
import {
  ReleaseDetailProvider,
  useReleaseDetailContext,
} from './release-detail-context';

type ReleaseDetailPageContentProps = PropsWithChildren<{
  release: Release;
  releaseSlug: string;
}>;

function ReleaseDetailLayout({ children }: PropsWithChildren) {
  const { i18n, t } = useTranslation();
  const navigate = useNavigate();
  const ReleaseIcon = dataModelIcons.release;
  const DeploymentZoneIcon = dataModelIcons.deploymentZone;
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const activeTab = getActiveTabFromPathname({
    defaultTab: 'overview',
    matchers: [{ suffix: '/deployment-zones', value: 'deployment-zones' }],
    pathname,
  });
  const locale = i18n.resolvedLanguage ?? 'en-US';
  const {
    isLastDeploymentPending,
    lastDeploymentAt,
    linkedDeploymentZones,
    productionZonesCount,
    release,
    releaseSlug,
    status,
  } = useReleaseDetailContext();
  const deleteMutation = useDeleteReleaseMutation(release);
  const deleteRelease = async () => {
    await deleteMutation.mutateAsync({
      path: { releaseSlug },
    });
    navigate({ to: '/releases/deployments' });
  };

  return (
    <DetailEntityLayout>
      <DetailEntityLayout.Top>
        <Page.Header>
          <Page.Leading>
            <Page.Icon>
              <ReleaseIcon className="size-8 text-primary-subtle-foreground" />
            </Page.Icon>
            <Page.Heading>
              <Page.TitleRow>
                <Page.Title>{release.version}</Page.Title>
                <Badge variant={getReleaseStatusBadgeVariant(status)}>
                  {formatReleaseStatus(status, t)}
                </Badge>
                <PageActionsMenu
                  actions={[
                    {
                      id: 'deploy',
                      label: t(
                        'Pages.Releases.Detail.actions.deploy',
                        'Deploy',
                      ),
                      icon: Rocket,
                      onSelect: () =>
                        void navigate({
                          to: '/releases/$releaseSlug/deploy',
                          params: { releaseSlug },
                        }),
                    },
                    {
                      id: 'delete',
                      label: t('Common.delete'),
                      icon: Trash,
                      destructive: true,
                      disabled: deleteMutation.isPending,
                      confirm: {
                        title: t('Common.confirmDeleteTitle'),
                        description: t('Common.confirmDeleteDescription', {
                          name: release.version,
                        }),
                        cancelLabel: t('Common.cancel'),
                        confirmLabel: t('Common.confirm'),
                      },
                      onSelect: () => void deleteRelease(),
                    },
                  ]}
                />
              </Page.TitleRow>
              <Page.Subtitle>
                {release.description ??
                  t(
                    'Pages.Releases.Detail.fallback.noDescription',
                    'No description provided.',
                  )}
              </Page.Subtitle>
            </Page.Heading>
          </Page.Leading>

          <Page.Actions className="max-md:hidden">
            <div className="flex items-center gap-2">
              {/* The page's main action: solid, like Deploy on the instance page. */}
              <Button
                className="gap-2"
                nativeButton={false}
                role="link"
                render={
                  <Link
                    to="/releases/$releaseSlug/deploy"
                    params={{ releaseSlug }}
                  >
                    <Rocket className="size-4" />
                    {t('Pages.Releases.Detail.actions.deploy', 'Deploy')}
                  </Link>
                }
              />
              <DestructiveActionButton
                label={t('Common.delete')}
                title={t('Common.confirmDeleteTitle')}
                description={t('Common.confirmDeleteDescription', {
                  name: release.version,
                })}
                cancelLabel={t('Common.cancel')}
                confirmLabel={t('Common.confirm')}
                onConfirm={deleteRelease}
                disabled={deleteMutation.isPending}
              />
            </div>
          </Page.Actions>
        </Page.Header>
        {/* The status already sits beside the title as a badge. */}
        <StatCard.Row columnsClassName="md:grid-cols-3">
          <StatCard>
            <StatCard.Label>
              {t(
                'Pages.Releases.Detail.stats.deploymentZones',
                'Deployment zones',
              )}
            </StatCard.Label>
            <StatCard.Icon>
              <DeploymentZoneIcon />
            </StatCard.Icon>
            <StatCard.Value>{linkedDeploymentZones.length}</StatCard.Value>
          </StatCard>
          <StatCard>
            <StatCard.Label>
              {t(
                'Pages.Releases.Detail.stats.productionZones',
                'Production zones',
              )}
            </StatCard.Label>
            <StatCard.Icon className="text-destructive-subtle-foreground">
              <DeploymentZoneIcon />
            </StatCard.Icon>
            <StatCard.Value>{productionZonesCount}</StatCard.Value>
          </StatCard>
          <StatCard aria-busy={isLastDeploymentPending || undefined}>
            <StatCard.Label>
              {t(
                'Pages.Releases.Detail.stats.lastDeployment',
                'Last deployment update',
              )}
            </StatCard.Label>
            <StatCard.Icon>
              <CalendarClock />
            </StatCard.Icon>
            <StatCard.Value>
              {isLastDeploymentPending ? (
                <Skeleton className="h-7 w-32" />
              ) : lastDeploymentAt ? (
                formatDetailDateTime(lastDeploymentAt, locale)
              ) : lastDeploymentAt === null ? (
                t('Pages.Releases.Detail.stats.never', 'Never')
              ) : (
                '-'
              )}
            </StatCard.Value>
          </StatCard>
        </StatCard.Row>
      </DetailEntityLayout.Top>
      <DetailEntityLayout.Body>
        <DetailEntityLayout.Tabs
          activeTab={activeTab}
          items={[
            {
              label: t('Pages.Releases.Detail.tabs.overview', 'Overview'),
              params: { releaseSlug },
              to: '/releases/$releaseSlug',
              value: 'overview',
            },
            {
              label: t(
                'Pages.Releases.Detail.tabs.deploymentZones',
                'Deployment Zones',
              ),
              params: { releaseSlug },
              to: '/releases/$releaseSlug/deployment-zones',
              value: 'deployment-zones',
            },
          ]}
        />
        <DetailEntityLayout.Content>{children}</DetailEntityLayout.Content>
      </DetailEntityLayout.Body>
    </DetailEntityLayout>
  );
}

export function ReleaseDetailPageContent({
  children,
  release,
  releaseSlug,
}: ReleaseDetailPageContentProps) {
  return (
    <ReleaseDetailProvider release={release} releaseSlug={releaseSlug}>
      <ReleaseDetailLayout>{children}</ReleaseDetailLayout>
    </ReleaseDetailProvider>
  );
}
