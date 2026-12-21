import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Entitlement } from '@/api-client';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { createFormSubmitHandler } from '@/hooks/form';
import { EntitlementSourcesFields } from '../form/entitlement-sources-fields';
import { useEntitlementSourcesForm } from './use-entitlement-sources-form';

type EntitlementSourcesDialogProps = {
  entitlement: Entitlement;
  onOpenChange: (open: boolean) => void;
};

/**
 * The sources of a combined entitlement and their weights: a list, edited in a
 * dialog of its own opened from the Sources card, as the rest of the entitlement
 * is edited in place. It shows the window the sources share and, once they
 * differ from what is stored, that saving re-values the present.
 */
export function EntitlementSourcesDialog({
  entitlement,
  onOpenChange,
}: EntitlementSourcesDialogProps) {
  const { t } = useTranslation();
  const formId = useId();
  const { form } = useEntitlementSourcesForm(entitlement, () =>
    onOpenChange(false),
  );

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="sm:max-w-xl"
        variant="form"
      >
        <DialogHeader>
          <DialogTitle>
            {t('Pages.Entitlements.Detail.inlineEdit.sourcesDialogTitle')}
          </DialogTitle>
        </DialogHeader>
        <form id={formId} onSubmit={createFormSubmitHandler(form.handleSubmit)}>
          <form.AppForm>
            <DialogBody className="space-y-4">
              <EntitlementSourcesFields entitlement={entitlement} form={form} />
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                {t('Common.cancel')}
              </Button>
              <form.SubmitButton form={formId} label={t('Common.save')} />
            </DialogFooter>
          </form.AppForm>
        </form>
      </DialogContent>
    </Dialog>
  );
}
