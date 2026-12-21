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
import { useAiAccess } from '@/domains/ai-credits';
import { ProblemAlert, useLeaveRestrictedDialog } from '@/domains/billing';
import { pickerOf, useHeldLinkDialog } from '@/domains/feature-catalog';
import { createFormSubmitHandler } from '@/hooks/form';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import { useFeatureEntitlementLinks } from '../../hooks/use-feature-entitlement-links';
import { useLinkDialogAccess } from '../../hooks/use-link-dialog-access';
import { useLinkFeatureEntitlementForm } from '../../hooks/use-link-feature-entitlement-form';
import { useOrganizationEntitlements } from '../../hooks/use-organization-entitlements';
import {
  type LinkableEntitlement,
  linkableEntitlements,
} from '../../utils/feature-entitlement-links';
import { LinkFeatureEntitlementFields } from './link-feature-entitlement-fields';
import {
  LinkDialogLoading,
  LinkDialogNotice,
  LinkDialogProblem,
} from './shared/link-dialog-states';

type LinkFeatureEntitlementDialogProps = {
  featureSlug: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

type ContentProps = Omit<LinkFeatureEntitlementDialogProps, 'open'> & {
  formRef: RefObject<HTMLFormElement | null>;
  onHold: (held: boolean) => void;
};

type FormProps = ContentProps & {
  /** The entitlements of the organization the Feature can be linked to. */
  entitlements: LinkableEntitlement[];
  /** The dialog opened before the form could be drawn, so its picker takes the focus now. */
  takesFocus: boolean;
};

function LinkFeatureEntitlementForm({
  entitlements,
  featureSlug,
  formRef,
  onHold,
  onOpenChange,
  takesFocus,
}: FormProps) {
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
  useEffect(() => {
    const picker = takesFocus ? pickerOf(formRef.current) : true;
    if (picker !== true) {
      picker.focus();
    }
  }, [formRef, takesFocus]);

  return (
    <form.AppForm>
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

// The dialog reads what it offers itself, so that it opens by its address too.
function LinkFeatureEntitlementContent(props: ContentProps) {
  const { featureSlug, onOpenChange } = props;
  const { t } = useTranslation();
  const ai = useAiAccess();
  const links = useFeatureEntitlementLinks(featureSlug, false);
  const organization = useOrganizationEntitlements();
  const entitlements = useMemo(
    () =>
      linkableEntitlements(
        organization.entitlements ?? [],
        links.data ?? [],
        ai.available,
      ),
    [ai.available, links.data, organization.entitlements],
  );
  // Whether AI is available decides whether the credits are offered, so it is read first too.
  const read =
    !ai.isPending &&
    links.data !== undefined &&
    organization.entitlements !== undefined;
  const offered = read && entitlements.length > 0;
  const [openedWithoutForm] = useState(!offered);
  // Once drawn, the form stays: its write reads these lists again before the dialog leaves, and
  // the entitlement just linked may have been the last one there was to link.
  const [drawn, setDrawn] = useState(offered);
  if (offered && !drawn) {
    setDrawn(true);
  }
  const close = () => onOpenChange(false);

  if (drawn) {
    return (
      <LinkFeatureEntitlementForm
        {...props}
        entitlements={entitlements}
        takesFocus={openedWithoutForm}
      />
    );
  }
  if (links.isError && links.data === undefined) {
    return (
      <LinkDialogProblem
        error={links.error}
        onClose={close}
        onRetry={() => void links.refetch()}
        testId="link-feature-entitlement-problem"
        titleKey="Pages.Features.Detail.Links.Entitlements.Problem.title"
      />
    );
  }
  if (organization.state === 'failed') {
    return (
      <LinkDialogProblem
        error={organization.error}
        onClose={close}
        onRetry={organization.retry}
        testId="link-feature-entitlement-problem"
        titleKey="Pages.Features.Detail.Links.Entitlements.entitlementsFailed"
      />
    );
  }
  if (!read) {
    return <LinkDialogLoading fields={1} onClose={close} />;
  }

  return (
    <LinkDialogNotice onClose={close}>
      {t('Pages.Features.Detail.Links.Entitlements.Dialog.nothingLeft')}
    </LinkDialogNotice>
  );
}

function OpenDialog({
  featureSlug,
  onOpenChange,
  open,
}: LinkFeatureEntitlementDialogProps) {
  const { t } = useTranslation();
  const formRef = useRef<HTMLFormElement>(null);
  const { handleOpenChange, held, setHeld } = useHeldLinkDialog(onOpenChange);

  return (
    <FormDialog
      disablePointerDismissal={held}
      initialFocus={() => pickerOf(formRef.current)}
      onOpenChange={handleOpenChange}
      open={open}
    >
      <FormDialog.Header>
        <FormDialog.Title>
          {t('Pages.Features.Detail.Links.Entitlements.Dialog.title')}
        </FormDialog.Title>
        <FormDialog.Description>
          {t('Pages.Features.Detail.Links.Entitlements.Dialog.description')}
        </FormDialog.Description>
      </FormDialog.Header>
      <LinkFeatureEntitlementContent
        featureSlug={featureSlug}
        formRef={formRef}
        onHold={setHeld}
        onOpenChange={onOpenChange}
      />
    </FormDialog>
  );
}

/**
 * The dialog that links an entitlement to the Feature, which a route opens over the page of the
 * Feature. A session that may not write a Feature, or may not read the entitlements, is told so
 * and the dialog closes: its address can be typed. It draws nothing meanwhile, and while the
 * token is still being read.
 *
 * Nothing closes it while the request is out, so that the answer is read where it was asked for.
 * The back button is not held: the route that opens the dialog acts on the answer only while it
 * is still at the dialog's address. A refusal stays in the dialog, on the field it is about or in
 * an alert, so that the entitlement can be changed and sent again. It opens on the entitlement
 * picker.
 */
export function LinkFeatureEntitlementDialog(
  props: LinkFeatureEntitlementDialogProps,
) {
  const access = useLinkDialogAccess(OPERATION_SCOPES.listEntitlements);

  useLeaveRestrictedDialog(access, () => props.onOpenChange(false), props.open);
  if (!access.allowed) {
    return null;
  }

  return <OpenDialog {...props} />;
}
