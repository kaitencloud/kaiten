import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { getEntitlementsUsageMetricsOptions } from '@/api-client/@tanstack/react-query.gen';
import {
  ProblemAlert,
  useAlertFocus,
  useGrantedScopes,
} from '@/domains/billing';
import {
  StackedFormDialog,
  StackedFormDialogFooter,
  StackedFormDialogPanel,
} from '@/functionals/stacked-form-dialog';
import { createFormSubmitHandler } from '@/hooks/form';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import { hasScope } from '@/lib/granted-scopes';
import { useInstanceDetail } from '../components/instance-detail/instance-detail-context';
import { ExceptionFields } from './exception-fields';
import { useExceptionForm } from './use-exception-form';

export function CreateExceptionDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { instance, entitlements } = useInstanceDetail();
  const instanceSlug = instance.slug ?? instance.id;
  const access = useGrantedScopes();
  const formId = useId();
  const { form, failure, conflictId } = useExceptionForm(
    instanceSlug,
    onClose,
    entitlements,
  );
  // The overlap is a refusal of this dialog like the others: it takes the focus when it appears.
  const conflictRef = useAlertFocus(true, conflictId);
  const submitButton = useRef<HTMLButtonElement>(null);
  // One guard for the form element and Retry: a press made while a send is out is dropped.
  const submit = useSingleFlight(() => form.handleSubmit());
  const current = useQuery(
    getEntitlementsUsageMetricsOptions({ path: { instanceSlug } }),
  );
  const allowed =
    !access.isPending &&
    OPERATION_SCOPES.createEntitlementException.every((scope) =>
      hasScope(access.scopes, scope),
    );
  const KEY = 'Pages.EntitlementExceptions';
  return (
    <StackedFormDialog
      open
      title={t(`${KEY}.create`)}
      description={t(`${KEY}.description`)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <form id={formId} onSubmit={createFormSubmitHandler(submit)}>
        <form.AppForm>
          <StackedFormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Common.cancel')}
            </Button>
            {allowed && (
              <form.SubmitButton
                form={formId}
                label={t(`${KEY}.save`)}
                ref={submitButton}
              />
            )}
          </StackedFormDialogFooter>
          <StackedFormDialogPanel>
            <div className="space-y-4">
              {!allowed ? (
                <p role="status">{t(`${KEY}.forbidden`)}</p>
              ) : (
                <ExceptionFields
                  form={form}
                  entitlements={entitlements}
                  current={current.data ?? []}
                />
              )}
              {failure ? (
                <ProblemAlert
                  autoFocus
                  error={failure}
                  onRetry={() => {
                    // As a press of the button, so that a refusal of a field takes the focus there.
                    submitButton.current?.focus();
                    void submit();
                  }}
                />
              ) : null}
              {conflictId && (
                <div ref={conflictRef} role="alert" tabIndex={-1}>
                  <p>{t(`${KEY}.overlap`)}</p>
                  {/* The revoke dialog takes the place of this one, so that it is left for the tab. */}
                  <Link
                    replace
                    to="/customers/instances/$instanceSlug/entitlements/exceptions/$exceptionId/revoke"
                    params={{ instanceSlug, exceptionId: conflictId }}
                  >
                    {t(`${KEY}.openOverlap`)}
                  </Link>
                </div>
              )}
            </div>
          </StackedFormDialogPanel>
        </form.AppForm>
      </form>
    </StackedFormDialog>
  );
}
