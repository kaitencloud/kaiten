import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Page } from '@/functionals/page';
import { isApiError } from '@/lib/errors/api-error';
import { getSessionIdentity } from '@/lib/session-identity';
import { readDemoStatus } from './demo-status.api';
import { DEMO_STATUS_NAMESPACE } from './messages';
import './demo-status.css';

export function DemoStatusPanel() {
  const { t } = useTranslation(DEMO_STATUS_NAMESPACE);
  const identity = getSessionIdentity();
  const hasTenant = Boolean(identity?.userId && identity.organizationId);
  const query = useQuery({
    queryKey: ['cloud-demo-status', identity?.userId, identity?.organizationId],
    queryFn: ({ signal }) => readDemoStatus(signal),
    enabled: hasTenant,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: ({ state }) =>
      !state.error && state.data === 'running' ? 5000 : false,
  });

  // Never render an older success after a failed refresh or while a newly
  // mounted panel is rechecking access. Do not surface raw API error details.
  let message;
  if (!hasTenant) {
    message = 'selectOrganization';
  } else if (query.isError) {
    const status = isApiError(query.error) ? query.error.status : undefined;
    message = status === 401 || status === 403 ? 'denied' : 'unavailable';
  } else if (!query.isFetchedAfterMount || query.isPending) {
    message = 'loading';
  } else {
    message = query.data ?? 'unavailable';
  }

  return (
    <Page>
      <Card className="cloud-demo-status-panel">
        <CardHeader>
          <CardTitle>
            <h1>{t('title')}</h1>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p role="status">{t(message)}</p>
        </CardContent>
      </Card>
    </Page>
  );
}
