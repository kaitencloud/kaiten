import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { AddonEntitlement, Entitlement } from '@/api-client';
import { Button } from '@/components/ui/button';
import {
  ProblemAlert,
  useBillingFeatureAccess,
  useLeaveRestrictedDialog,
} from '@/domains/billing';
import {
  StackedFormDialog,
  StackedFormDialogFooter,
  StackedFormDialogPanel,
} from '@/functionals/stacked-form-dialog';
import { createFormSubmitHandler } from '@/hooks/form';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { useAddonGrantForm, useCompatibleLicenseGrants } from '../../hooks';
import { AddonGrantFields } from './addon-grant-fields';

type AddonGrantDialogProps = {
  addonName: string;
  addonSlug: string;
  /** The grant being edited; a new one when left out. */
  grant?: AddonEntitlement;
  /** The entitlements the version does not grant yet: what a new grant can be for. */
  options: readonly Entitlement[];
  /**
   * Leaves the dialog: the route goes back to where it was opened from, or takes the place of its
   * entry with the page beneath.
   */
  onClose: () => void;
  /** The API refused because the version cannot be changed where it is. */
  onFrozen: (error: unknown) => void;
};

function GrantForm({
  addonSlug,
  grant,
  onClose,
  onFrozen,
  options,
}: Omit<AddonGrantDialogProps, 'addonName'>) {
  const { t } = useTranslation();
  const formId = useId();
  const licenseGrants = useCompatibleLicenseGrants(addonSlug);
  const { failure, form, isEditing } = useAddonGrantForm({
    addonSlug,
    grant,
    onDone: onClose,
    onFrozen,
  });
  const submitButton = useRef<HTMLButtonElement>(null);
  // One guard for the form element and Retry: a press made while a send is out is dropped.
  const submit = useSingleFlight(() => form.handleSubmit());

  return (
    <form id={formId} onSubmit={createFormSubmitHandler(submit)}>
      <form.AppForm>
        <StackedFormDialogFooter>
          <Button onClick={onClose} type="button" variant="outline">
            {t('Common.cancel')}
          </Button>
          {/* Clickable on an invalid form, so that a choice never made says so once the
              button is pressed. A new grant is sendable untouched for the same reason. */}
          <form.SubmitButton
            allowInvalid
            allowPristine={!isEditing}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            focusableWhenDisabled
            form={formId}
            label={t(
              isEditing
                ? 'Pages.Addons.Grants.Form.update'
                : 'Pages.Addons.Grants.Form.create',
            )}
            ref={submitButton}
          />
        </StackedFormDialogFooter>
        <StackedFormDialogPanel>
          <div className="space-y-6">
            <AddonGrantFields
              form={form}
              isEditing={isEditing}
              licenseGrants={licenseGrants}
              options={options}
            />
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
          </div>
        </StackedFormDialogPanel>
      </form.AppForm>
    </form>
  );
}

/**
 * The dialog a grant is added or edited in, which the URL opens (`?grant=new`,
 * `?grant=<entitlement>`) so that it can be linked to and the back button closes it.
 * It is the form of one grant and leaves the tab under it as it was.
 */
export function AddonGrantDialog({
  addonName,
  grant,
  ...props
}: AddonGrantDialogProps) {
  const { t } = useTranslation();
  const access = useBillingFeatureAccess(
    grant ? 'addonGrants.update' : 'addonGrants.assign',
    'addons',
  );
  useLeaveRestrictedDialog(access, props.onClose);
  if (!access.allowed) {
    return null;
  }

  return (
    <StackedFormDialog
      confirmOnClose={false}
      description={t('Pages.Addons.Grants.Form.description', {
        name: addonName,
      })}
      onOpenChange={(open) => !open && props.onClose()}
      open
      title={t(
        grant
          ? 'Pages.Addons.Grants.Form.titleEdit'
          : 'Pages.Addons.Grants.Form.titleNew',
      )}
    >
      <GrantForm grant={grant} {...props} />
    </StackedFormDialog>
  );
}
