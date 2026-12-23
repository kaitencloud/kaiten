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
import { useFeatureReleaseLinks } from '../../hooks/use-feature-release-links';
import { useLinkFeatureReleaseForm } from '../../hooks/use-link-feature-release-form';
import {
  type OrganizationRelease,
  useOrganizationReleases,
} from '../../hooks/use-organization-releases';
import { linkableReleases } from '../../utils/feature-release-links';
import { LinkFeatureReleaseFields } from './link-feature-release-fields';

type LinkFeatureReleaseDialogProps = {
  featureSlug: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

type ContentProps = Omit<LinkFeatureReleaseDialogProps, 'open'> & {
  formRef: RefObject<HTMLFormElement | null>;
  onHold: (held: boolean) => void;
};

type FormProps = ContentProps & {
  /** The Releases of the organization the Feature can be linked to. */
  releases: OrganizationRelease[];
  /** The dialog opened before the form could be drawn, so its picker takes the focus now. */
  takesFocus: boolean;
};

function LinkFeatureReleaseForm({
  featureSlug,
  formRef,
  onHold,
  onOpenChange,
  releases,
  takesFocus,
}: FormProps) {
  const { t } = useTranslation();
  const formId = useId();
  // The Release chosen, as it was when chosen: it can be deleted or linked meanwhile, and the
  // lists read again then no longer offer it, while the picker and the toast still speak of it.
  const [chosen, setChosen] = useState<OrganizationRelease>();
  const { form, pending, problem } = useLinkFeatureReleaseForm({
    featureSlug,
    onClose: () => onOpenChange(false),
    versionOf: (releaseSlug) =>
      releases.find((release) => release.slug === releaseSlug)?.version ??
      chosen?.version ??
      releaseSlug,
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
          <LinkFeatureReleaseFields
            chosen={chosen}
            form={form}
            onChoose={setChosen}
            releases={releases}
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
          label={t('Pages.Features.Detail.Links.Releases.Dialog.submit')}
          needsInputHint={t(
            'Pages.Features.Detail.Links.Releases.Dialog.needsInput',
          )}
        />
      </FormDialog.Footer>
    </form.AppForm>
  );
}

// The dialog reads what it offers itself, so that it opens by its address too.
function LinkFeatureReleaseContent(props: ContentProps) {
  const { featureSlug, onOpenChange } = props;
  const { t } = useTranslation();
  const links = useFeatureReleaseLinks(featureSlug, false);
  const organization = useOrganizationReleases();
  const releases = useMemo(
    () => linkableReleases(organization.releases ?? [], links.data ?? []),
    [links.data, organization.releases],
  );
  const read = links.data !== undefined && organization.releases !== undefined;
  const offered = read && releases.length > 0;
  const [openedWithoutForm] = useState(!offered);
  // Once drawn, the form stays: its write reads these lists again before the dialog leaves, and
  // the Release just linked may have been the last one there was to link.
  const [drawn, setDrawn] = useState(offered);
  if (offered && !drawn) {
    setDrawn(true);
  }
  const close = () => onOpenChange(false);

  // Why there is nothing to send, once the lists are read and offer nothing.
  const notice =
    drawn || !read
      ? undefined
      : organization.releases?.length === 0
        ? t('Pages.Features.Detail.Links.Releases.Dialog.noRelease')
        : t('Pages.Features.Detail.Links.Releases.Dialog.nothingLeft');

  function body() {
    if (drawn) {
      return (
        <LinkFeatureReleaseForm
          {...props}
          releases={releases}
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
          testId="link-feature-release-problem"
          titleKey="Pages.Features.Detail.Links.Releases.Problem.title"
        />
      );
    }
    if (organization.state === 'failed') {
      return (
        <LinkDialogProblem
          error={organization.error}
          onClose={close}
          onRetry={organization.retry}
          testId="link-feature-release-problem"
          titleKey="Pages.Features.Detail.Links.Releases.releasesFailed"
        />
      );
    }

    return <LinkDialogLoading fields={1} onClose={close} />;
  }

  return (
    <>
      <LinkDialogHeader
        description={
          notice
            ? undefined
            : t('Pages.Features.Detail.Links.Releases.Dialog.description')
        }
        title={t('Pages.Features.Detail.Links.Releases.Dialog.title')}
      />
      {body()}
    </>
  );
}

function OpenDialog({
  featureSlug,
  onOpenChange,
  open,
}: LinkFeatureReleaseDialogProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const { handleOpenChange, held, setHeld } = useHeldLinkDialog(onOpenChange);

  return (
    <FormDialog
      disablePointerDismissal={held}
      initialFocus={() => pickerOf(formRef.current)}
      onOpenChange={handleOpenChange}
      open={open}
    >
      <LinkFeatureReleaseContent
        featureSlug={featureSlug}
        formRef={formRef}
        onHold={setHeld}
        onOpenChange={onOpenChange}
      />
    </FormDialog>
  );
}

/**
 * The dialog that links a Release to the Feature, which a route opens over the page of the
 * Feature. A session that may not write a Feature, or may not read the Releases, is told so and
 * the dialog closes: its address can be typed. It draws nothing meanwhile, and while the token
 * is still being read.
 *
 * Nothing closes it while the request is out, so that the answer is read where it was asked for.
 * The back button is not held: the route that opens the dialog acts on the answer only while it
 * is still at the dialog's address. A refusal stays in the dialog, on the field it is about or in
 * an alert, so that the Release can be changed and sent again. It opens on the Release picker.
 */
export function LinkFeatureReleaseDialog(props: LinkFeatureReleaseDialogProps) {
  const access = useLinkDialogAccess(OPERATION_SCOPES.listReleases);

  useLeaveRestrictedDialog(access, () => props.onOpenChange(false), props.open);
  if (!access.allowed) {
    return null;
  }

  return <OpenDialog {...props} />;
}
