import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { FormDialog } from '@/components/dialog';
import { Button } from '@/components/ui/button';
import { ProblemAlert, useLeaveRestrictedDialog } from '@/domains/billing';
import {
  LinkDialogLoading,
  LinkDialogNotice,
  LinkDialogProblem,
  pickerOf,
  useFeaturesToLink,
  useHeldLinkDialog,
  useLinkDialogAccess,
  useLinkedFeatures,
} from '@/domains/feature-catalog';
import { createFormSubmitHandler } from '@/hooks/form';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import { useLinkToFeatureForm } from '../../hooks/use-link-to-feature-form';
import { LinkToFeatureFields } from './link-to-feature-fields';

type LinkToFeatureDialogProps = {
  flagSlug: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

type ContentProps = Omit<LinkToFeatureDialogProps, 'open'> & {
  formRef: RefObject<HTMLFormElement | null>;
  onHold: (held: boolean) => void;
};

type FormProps = ContentProps & {
  features: readonly Feature[];
  /** The dialog opened before the form could be drawn, so its picker takes the focus now. */
  takesFocus: boolean;
};

function LinkToFeatureForm({
  features,
  flagSlug,
  formRef,
  onHold,
  onOpenChange,
  takesFocus,
}: FormProps) {
  const { t } = useTranslation();
  const formId = useId();
  // The Feature chosen, as it was when chosen: it can be deleted or archived meanwhile, and the
  // list read again then no longer holds it, while the picker and a refusal still speak of it.
  const [chosen, setChosen] = useState<Feature>();
  const { form, pending, problem } = useLinkToFeatureForm({
    flagSlug,
    nameOf: (featureSlug) =>
      features.find((feature) => feature.slug === featureSlug)?.name ??
      chosen?.name ??
      featureSlug,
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
          <LinkToFeatureFields
            chosen={chosen}
            features={[...features]}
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
          label={t('Features.FeatureCatalog.linkToFeature.submit')}
          needsInputHint={t('Features.FeatureCatalog.linkToFeature.needsInput')}
        />
      </FormDialog.Footer>
    </form.AppForm>
  );
}

// The dialog reads what it offers itself, so that it opens by its address too.
function LinkToFeatureContent(props: ContentProps) {
  const { flagSlug, onOpenChange } = props;
  const { t } = useTranslation();
  const linked = useLinkedFeatures({ flag: flagSlug });
  const catalogue = useFeaturesToLink();
  const served = linked.features.at(0);
  // A flag serves one Feature at a time: one that serves a Feature has nothing to be linked to.
  const offered =
    linked.state === 'ready' &&
    !served &&
    catalogue.features !== undefined &&
    catalogue.features.length > 0;
  const [openedWithoutForm] = useState(!offered);
  // Once drawn, the form stays: its write reads the Features of the flag again before the dialog
  // leaves, and the flag then serves one.
  const [drawn, setDrawn] = useState(offered);
  if (offered && !drawn) {
    setDrawn(true);
  }
  const close = () => onOpenChange(false);

  if (drawn) {
    return (
      <LinkToFeatureForm
        {...props}
        features={catalogue.features ?? []}
        takesFocus={openedWithoutForm}
      />
    );
  }
  if (served) {
    return (
      <LinkDialogNotice onClose={close}>
        {t('Features.FeatureCatalog.linkRefusals.flagLinkedElsewhere', {
          name: served.name,
        })}
      </LinkDialogNotice>
    );
  }
  const linkedFailed = linked.state === 'failed';
  if (linkedFailed || catalogue.isError) {
    // Both reads can fail together, as the API being down does: one press reads both again.
    const retry = () => {
      if (linkedFailed) {
        linked.retry();
      }
      if (catalogue.isError) {
        catalogue.retry();
      }
    };

    return (
      <LinkDialogProblem
        error={linkedFailed ? linked.error : catalogue.error}
        onClose={close}
        onRetry={retry}
        testId="link-to-feature-problem"
        titleKey={
          linkedFailed
            ? 'Features.FeatureCatalog.linked.problem'
            : 'Features.FeatureCatalog.linkToFeature.readFailed'
        }
      />
    );
  }
  if (linked.state !== 'ready' || catalogue.features === undefined) {
    return <LinkDialogLoading fields={2} onClose={close} />;
  }

  return (
    <LinkDialogNotice onClose={close}>
      {t('Pages.FeatureFlags.Detail.Overview.feature.Dialog.nothingLeft')}
    </LinkDialogNotice>
  );
}

function OpenDialog({
  flagSlug,
  onOpenChange,
  open,
}: LinkToFeatureDialogProps) {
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
          {t('Features.FeatureCatalog.linkToFeature.title')}
        </FormDialog.Title>
        <FormDialog.Description>
          {t('Pages.FeatureFlags.Detail.Overview.feature.Dialog.description')}
        </FormDialog.Description>
      </FormDialog.Header>
      <LinkToFeatureContent
        flagSlug={flagSlug}
        formRef={formRef}
        onHold={setHeld}
        onOpenChange={onOpenChange}
      />
    </FormDialog>
  );
}

/**
 * The dialog that links the flag to a Feature, with the role the Feature gives it if there is one,
 * which a route opens over the page of the flag. A session that may not write a Feature, or may
 * not list them, is told so and the dialog closes: its address can be typed. It draws nothing
 * meanwhile, and while the token is still being read. Opened on a flag that already serves a
 * Feature, or when there is no Feature to offer, it says so and has nothing to send.
 *
 * Nothing closes it while the request is out, so that the answer is read where it was asked for.
 * The back button is not held: the route that opens the dialog acts on the answer only while it
 * is still at the dialog's address. It opens on the Feature, the one field that is required.
 */
export function LinkToFeatureDialog(props: LinkToFeatureDialogProps) {
  const access = useLinkDialogAccess(OPERATION_SCOPES.listFeatures);

  useLeaveRestrictedDialog(access, () => props.onOpenChange(false), props.open);
  if (!access.allowed) {
    return null;
  }

  return <OpenDialog {...props} />;
}
