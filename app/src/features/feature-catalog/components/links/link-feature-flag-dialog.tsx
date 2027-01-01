import {
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { FormDialog } from '@/components/dialog';
import { Button } from '@/components/ui/button';
import { ProblemAlert, useLeaveRestrictedDialog } from '@/domains/billing';
import {
  LinkDialogHeader,
  LinkDialogLoading,
  LinkDialogNotice,
  LinkDialogProblem,
  pickerOf,
  useHeldLinkDialog,
  useLatePickerFocus,
  useLinkDialogAccess,
} from '@/domains/feature-catalog';
import { createFormSubmitHandler } from '@/hooks/form';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import { useFeatureFlagLinks } from '../../hooks/use-feature-flag-links';
import { useLinkFeatureFlagForm } from '../../hooks/use-link-feature-flag-form';
import { useOrganizationFlags } from '../../hooks/use-organization-flags';
import {
  type LinkableFlag,
  linkableFlags,
} from '../../utils/feature-flag-links';
import { LinkFeatureFlagFields } from './link-feature-flag-fields';

type LinkFeatureFlagDialogProps = {
  featureSlug: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

type ContentProps = Omit<LinkFeatureFlagDialogProps, 'open'> & {
  formRef: RefObject<HTMLFormElement | null>;
  onHold: (held: boolean) => void;
};

type FormProps = ContentProps & {
  /** The flags of the organization the Feature is not linked to. */
  flags: LinkableFlag[];
  /** The dialog opened before the form could be drawn, so its picker takes the focus now. */
  takesFocus: boolean;
};

function LinkFeatureFlagForm({
  featureSlug,
  flags,
  formRef,
  onHold,
  onOpenChange,
  takesFocus,
}: FormProps) {
  const { t } = useTranslation();
  const formId = useId();
  // The flag chosen, as it was when chosen: it can be deleted or linked meanwhile, and the lists
  // read again then no longer offer it, while the picker and the toast still speak of it.
  const [chosen, setChosen] = useState<LinkableFlag>();
  const { form, pending, problem } = useLinkFeatureFlagForm({
    featureSlug,
    nameOf: (flagSlug) =>
      flags.find((flag) => flag.slug === flagSlug)?.name ??
      chosen?.name ??
      flagSlug,
    onClose: () => onOpenChange(false),
  });

  useEffect(() => onHold(pending), [onHold, pending]);
  useLatePickerFocus(formRef, takesFocus);

  return (
    <form.AppForm>
      <FormDialog.Content className="-my-1 py-1">
        <form
          id={formId}
          onSubmit={createFormSubmitHandler(form.handleSubmit)}
          ref={formRef}
        >
          <LinkFeatureFlagFields
            chosen={chosen}
            flags={flags}
            form={form}
            onChoose={setChosen}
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
          label={t('Pages.Features.Detail.Links.Flags.Dialog.submit')}
          needsInputHint={t(
            'Pages.Features.Detail.Links.Flags.Dialog.needsInput',
          )}
        />
      </FormDialog.Footer>
    </form.AppForm>
  );
}

// The dialog reads what it offers itself, so that it opens by its address too.
function LinkFeatureFlagContent(props: ContentProps) {
  const { featureSlug, onOpenChange } = props;
  const { t } = useTranslation();
  const links = useFeatureFlagLinks(featureSlug, false);
  const organization = useOrganizationFlags();
  const flags = useMemo(
    () => linkableFlags(organization.flags ?? [], links.data ?? []),
    [links.data, organization.flags],
  );
  const read = links.data !== undefined && organization.flags !== undefined;
  const offered = read && flags.length > 0;
  const [openedWithoutForm] = useState(!offered);
  // Once drawn, the form stays: its write reads these lists again before the dialog leaves, and
  // the flag just linked may have been the last one there was to link.
  const [drawn, setDrawn] = useState(offered);
  if (offered && !drawn) {
    setDrawn(true);
  }
  const close = () => onOpenChange(false);

  // Why there is nothing to send, once the lists are read and offer nothing.
  const notice =
    drawn || !read
      ? undefined
      : organization.flags?.length === 0
        ? t('Pages.Features.Detail.Links.Flags.Dialog.noFlag')
        : t('Pages.Features.Detail.Links.Flags.Dialog.nothingLeft');

  function body() {
    if (drawn) {
      return (
        <LinkFeatureFlagForm
          {...props}
          flags={flags}
          takesFocus={openedWithoutForm}
        />
      );
    }
    if (notice) {
      return <LinkDialogNotice onClose={close}>{notice}</LinkDialogNotice>;
    }
    if (links.isError && links.data === undefined) {
      return (
        <LinkDialogProblem
          error={links.error}
          onClose={close}
          onRetry={() => void links.refetch()}
          testId="link-feature-flag-problem"
          titleKey="Pages.Features.Detail.Links.Flags.Problem.title"
        />
      );
    }
    if (organization.state === 'failed') {
      return (
        <LinkDialogProblem
          error={organization.error}
          onClose={close}
          onRetry={organization.retry}
          testId="link-feature-flag-problem"
          titleKey="Pages.Features.Detail.Links.Flags.flagsFailed"
        />
      );
    }

    return <LinkDialogLoading fields={2} onClose={close} />;
  }

  return (
    <>
      <LinkDialogHeader
        description={
          notice
            ? undefined
            : t('Pages.Features.Detail.Links.Flags.Dialog.description')
        }
        title={t('Pages.Features.Detail.Links.Flags.Dialog.title')}
      />
      {body()}
    </>
  );
}

function OpenDialog({
  featureSlug,
  onOpenChange,
  open,
}: LinkFeatureFlagDialogProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const { handleOpenChange, held, setHeld } = useHeldLinkDialog(onOpenChange);

  return (
    <FormDialog
      disablePointerDismissal={held}
      initialFocus={() => pickerOf(formRef.current)}
      onOpenChange={handleOpenChange}
      open={open}
    >
      <LinkFeatureFlagContent
        featureSlug={featureSlug}
        formRef={formRef}
        onHold={setHeld}
        onOpenChange={onOpenChange}
      />
    </FormDialog>
  );
}

/**
 * The dialog that links a flag to the Feature, with the role the Feature gives it if there is
 * one, which a route opens over the page of the Feature. A session that may not write a Feature,
 * or may not read the flags, is told so and the dialog closes: its address can be typed. It
 * draws nothing meanwhile, and while the token is still being read.
 *
 * Nothing closes it while the request is out, so that the answer is read where it was asked for.
 * The back button is not held: the route that opens the dialog acts on the answer only while it
 * is still at the dialog's address. A refusal stays in the dialog, on the field it is about, so
 * that the flag or the role can be changed and sent again. It opens on the flag, the one field
 * that is required.
 */
export function LinkFeatureFlagDialog(props: LinkFeatureFlagDialogProps) {
  const access = useLinkDialogAccess(OPERATION_SCOPES.getFeatureFlags);

  useLeaveRestrictedDialog(access, () => props.onOpenChange(false), props.open);
  if (!access.allowed) {
    return null;
  }

  return <OpenDialog {...props} />;
}
