import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormDialog, type FormDialogProps } from '@/components/dialog';
import { Button } from '@/components/ui/button';
import { ProblemAlert } from '@/domains/billing';
import { createFormSubmitHandler } from '@/hooks/form';
import { useLinkFeatureFlagForm } from '../../hooks/use-link-feature-flag-form';
import type { LinkableFlag } from '../../utils/feature-flag-links';
import { LinkFeatureFlagFields } from './link-feature-flag-fields';

type LinkFeatureFlagDialogProps = {
  featureSlug: string;
  /** The flags of the organization the Feature is not linked to. */
  flags: LinkableFlag[];
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

type BodyProps = Omit<LinkFeatureFlagDialogProps, 'open'> & {
  onHold: (held: boolean) => void;
};

// It is mounted with the popup of the dialog, so each opening starts from a new form.
function LinkFeatureFlagDialogBody({
  featureSlug,
  flags,
  onHold,
  onOpenChange,
}: BodyProps) {
  const { t } = useTranslation();
  const formId = useId();
  const { form, pending, problem } = useLinkFeatureFlagForm({
    featureSlug,
    nameOf: (flagSlug) =>
      flags.find((flag) => flag.slug === flagSlug)?.name ?? flagSlug,
    onClose: () => onOpenChange(false),
  });

  useEffect(() => onHold(pending), [onHold, pending]);
  // The shell outlives the body: a dialog opened again starts with nothing held.
  useEffect(() => () => onHold(false), [onHold]);

  return (
    <form.AppForm>
      <FormDialog.Header>
        <FormDialog.Title>
          {t('Pages.Features.Detail.Links.Flags.Dialog.title')}
        </FormDialog.Title>
        <FormDialog.Description>
          {t('Pages.Features.Detail.Links.Flags.Dialog.description')}
        </FormDialog.Description>
      </FormDialog.Header>
      <FormDialog.Content className="-my-1 py-1">
        <form id={formId} onSubmit={createFormSubmitHandler(form.handleSubmit)}>
          <LinkFeatureFlagFields flags={flags} form={form} />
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
          label={t('Pages.Features.Detail.Links.Flags.Dialog.submit')}
          needsInputHint={t(
            'Pages.Features.Detail.Links.Flags.Dialog.needsInput',
          )}
        />
      </FormDialog.Footer>
    </form.AppForm>
  );
}

/**
 * The dialog that links a flag to the Feature, with the role the Feature gives it if there is
 * one. It is held by the card, not by the address: a link has none. Nothing closes it while the
 * request is out, so that the answer is read where it was asked for. A refusal stays in it, on
 * the field it is about, so that the flag or the role can be changed and sent again.
 */
export function LinkFeatureFlagDialog({
  open,
  ...bodyProps
}: LinkFeatureFlagDialogProps) {
  const [held, setHeld] = useState(false);
  const { onOpenChange } = bodyProps;

  const handleOpenChange: FormDialogProps['onOpenChange'] = (next) => {
    if (!next && held) {
      return;
    }
    onOpenChange(next);
  };

  return (
    <FormDialog
      disablePointerDismissal={held}
      onOpenChange={handleOpenChange}
      open={open}
    >
      <LinkFeatureFlagDialogBody {...bodyProps} onHold={setHeld} />
    </FormDialog>
  );
}
