import { type RefObject, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FormDialog } from '@/components/dialog';
import { Button } from '@/components/ui/button';
import { ProblemAlert } from '@/domains/billing';
import { pickerOf, useHeldLinkDialog } from '@/domains/feature-catalog';
import { createFormSubmitHandler } from '@/hooks/form';
import { useLinkFeatureEntitlementForm } from '../../hooks/use-link-feature-entitlement-form';
import type { LinkableEntitlement } from '../../utils/feature-entitlement-links';
import { LinkFeatureEntitlementFields } from './link-feature-entitlement-fields';

type LinkFeatureEntitlementDialogProps = {
  featureSlug: string;
  /** The entitlements of the organization the Feature can be linked to. */
  entitlements: LinkableEntitlement[];
  /** The control that takes the focus when the dialog closes and the one that opened it is gone. */
  finalFocus: () => HTMLElement | null;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

type BodyProps = Omit<
  LinkFeatureEntitlementDialogProps,
  'finalFocus' | 'open'
> & {
  formRef: RefObject<HTMLFormElement | null>;
  onHold: (held: boolean) => void;
};

// It is mounted with the popup of the dialog, so each opening starts from a new form.
function LinkFeatureEntitlementDialogBody({
  entitlements,
  featureSlug,
  formRef,
  onHold,
  onOpenChange,
}: BodyProps) {
  const { t } = useTranslation();
  const formId = useId();
  const { form, pending, problem } = useLinkFeatureEntitlementForm({
    featureSlug,
    nameOf: (entitlementSlug) =>
      entitlements.find((entitlement) => entitlement.slug === entitlementSlug)
        ?.name ?? entitlementSlug,
    onClose: () => onOpenChange(false),
  });

  useEffect(() => onHold(pending), [onHold, pending]);
  // The shell outlives the body: a dialog opened again starts with nothing held.
  useEffect(() => () => onHold(false), [onHold]);

  return (
    <form.AppForm>
      <FormDialog.Header>
        <FormDialog.Title>
          {t('Pages.Features.Detail.Links.Entitlements.Dialog.title')}
        </FormDialog.Title>
        <FormDialog.Description>
          {t('Pages.Features.Detail.Links.Entitlements.Dialog.description')}
        </FormDialog.Description>
      </FormDialog.Header>
      <FormDialog.Content className="-my-1 py-1">
        <form
          id={formId}
          onSubmit={createFormSubmitHandler(form.handleSubmit)}
          ref={formRef}
        >
          <LinkFeatureEntitlementFields
            entitlements={entitlements}
            form={form}
          />
        </form>
        {problem ? <ProblemAlert autoFocus error={problem} /> : null}
      </FormDialog.Content>
      <FormDialog.Footer>
        <Button
          disabled={pending}
          onClick={() => onOpenChange(false)}
          type="button"
          variant="outline"
        >
          {t('Common.cancel')}
        </Button>
        <form.SubmitButton
          disabled={pending}
          form={formId}
          label={t('Pages.Features.Detail.Links.Entitlements.Dialog.submit')}
          needsInputHint={t(
            'Pages.Features.Detail.Links.Entitlements.Dialog.needsInput',
          )}
        />
      </FormDialog.Footer>
    </form.AppForm>
  );
}

/**
 * The dialog that links an entitlement to the Feature. It is held by the card, not by the
 * address: a link has none. Nothing closes it while the request is out, so that the answer is read
 * where it was asked for. A refusal stays in it, on the field it is about or in an alert, so that
 * the entitlement can be changed and sent again. It opens on the entitlement picker.
 */
export function LinkFeatureEntitlementDialog({
  finalFocus,
  open,
  ...bodyProps
}: LinkFeatureEntitlementDialogProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const { handleOpenChange, held, setHeld } = useHeldLinkDialog(
    bodyProps.onOpenChange,
  );

  return (
    <FormDialog
      disablePointerDismissal={held}
      finalFocus={() => finalFocus() ?? true}
      initialFocus={() => pickerOf(formRef.current)}
      onOpenChange={handleOpenChange}
      open={open}
    >
      <LinkFeatureEntitlementDialogBody
        {...bodyProps}
        formRef={formRef}
        onHold={setHeld}
      />
    </FormDialog>
  );
}
