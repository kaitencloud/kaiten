import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { FormDialog } from '@/components/dialog';
import { Button } from '@/components/ui/button';
import { ProblemAlert, useLeaveRestrictedDialog } from '@/domains/billing';
import { createFormSubmitHandler } from '@/hooks/form';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import { useFeaturesToLink } from '../hooks/use-features-to-link';
import { useLinkDialogAccess } from '../hooks/use-link-dialog-access';
import { useLinkToFeatureForm } from '../hooks/use-link-to-feature-form';
import {
  type LinkedFeaturesFilter,
  useLinkedFeatures,
} from '../hooks/use-linked-features';
import type { LinkToFeatureValues } from '../logic/link-to-feature.schema';
import { linkedObjectOf } from '../logic/linked-object';
import { pickerOf, useHeldLinkDialog, useLatePickerFocus } from './link-dialog';
import {
  LinkDialogHeader,
  LinkDialogLoading,
  LinkDialogNotice,
  LinkDialogProblem,
} from './link-dialog-states';
import { LinkToFeatureFields } from './link-to-feature-fields';

/** What the dialog says of the object it links, in the language it is read in. */
type LinkToFeatureTexts = {
  description: string;
  featureDescription: string;
  /** What the toast says once the Feature is linked, by its name. */
  linked: (name: string) => string;
  /**
   * What is said when every Feature that is not archived is linked already, to an object that may
   * have several. A flag serves one, and one that serves a Feature is told which.
   */
  nothingLeft?: string;
  /** What the role is for. A link that has no role leaves it out, and none is asked for. */
  roleDescription?: string;
};

type LinkToFeatureFormDialogProps = {
  /** Makes the link: it rejects with the refusal of the API. */
  link: (values: LinkToFeatureValues) => Promise<unknown>;
  /** Whether the request of the link is out. */
  linking: boolean;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  /**
   * The flag, the entitlement or the Release to link, by slug. A flag serves one Feature at a
   * time, so one that serves a Feature is offered none; an entitlement or a Release may have any
   * number, and is offered those it is not linked to.
   */
  target: LinkedFeaturesFilter;
  texts: LinkToFeatureTexts;
};

type ContentProps = Omit<LinkToFeatureFormDialogProps, 'open'> & {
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
  formRef,
  link,
  linking,
  onHold,
  onOpenChange,
  takesFocus,
  target,
  texts,
}: FormProps) {
  const { t } = useTranslation();
  const formId = useId();
  // The Feature chosen, as it was when chosen: it can be deleted, archived or linked meanwhile,
  // and the list read again then no longer offers it, while the picker and a refusal still speak
  // of it.
  const [chosen, setChosen] = useState<Feature>();
  const { form, problem, submitting } = useLinkToFeatureForm({
    flagSlug: rulesOfTarget(target).flagSlug,
    link,
    linkedText: texts.linked,
    nameOf: (featureSlug) =>
      features.find((feature) => feature.slug === featureSlug)?.name ??
      chosen?.name ??
      featureSlug,
    onClose: () => onOpenChange(false),
  });
  const pending = linking || submitting;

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
          <LinkToFeatureFields
            chosen={chosen}
            featureDescription={texts.featureDescription}
            features={[...features]}
            form={form}
            onChoose={setChosen}
            roleDescription={texts.roleDescription}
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

/**
 * What the object linked changes in the dialog: a flag serves one Feature at a time, so it is
 * told which one it has and a refusal names it; an entitlement or a Release may have any number.
 */
function rulesOfTarget(target: LinkedFeaturesFilter): {
  flagSlug: string | undefined;
  servesOne: boolean;
} {
  const { kind, slug } = linkedObjectOf(target);
  switch (kind) {
    case 'flag':
      return { flagSlug: slug, servesOne: true };
    case 'entitlement':
    case 'release':
      return { flagSlug: undefined, servesOne: false };
  }
}

// The dialog reads what it offers itself, so that it opens by its address too.
function LinkToFeatureContent(props: ContentProps) {
  const { onOpenChange, target, texts } = props;
  const { t } = useTranslation();
  const linked = useLinkedFeatures(target);
  const catalogue = useFeaturesToLink();
  const { servesOne } = rulesOfTarget(target);
  const served = servesOne ? linked.features.at(0) : undefined;
  const options = servesOne
    ? catalogue.features
    : catalogue.features?.filter((feature) =>
        linked.features.every(({ id }) => id !== feature.id),
      );
  const offered =
    linked.state === 'ready' &&
    !served &&
    options !== undefined &&
    options.length > 0;
  const [openedWithoutForm] = useState(!offered);
  // Once drawn, the form stays: its write reads the Features of the object again before the dialog
  // leaves, and the Feature chosen is then one of them.
  const [drawn, setDrawn] = useState(offered);
  if (offered && !drawn) {
    setDrawn(true);
  }
  const close = () => onOpenChange(false);

  // Why there is nothing to send, once that is known: the object serves a Feature already, or
  // there is no Feature to offer it.
  function whyNothingToSend(): string | undefined {
    if (served) {
      return t('Features.FeatureCatalog.linkRefusals.flagLinkedElsewhere', {
        name: served.name,
      });
    }
    if (linked.state !== 'ready' || options === undefined || offered) {
      return undefined;
    }
    if (catalogue.noneAtAll) {
      return t('Features.FeatureCatalog.linkToFeature.noFeature');
    }

    return catalogue.features?.length === 0
      ? t('Features.FeatureCatalog.linkToFeature.allArchived')
      : texts.nothingLeft;
  }

  const notice = drawn ? undefined : whyNothingToSend();

  function body() {
    if (drawn) {
      return (
        <LinkToFeatureForm
          {...props}
          features={options ?? []}
          takesFocus={openedWithoutForm}
        />
      );
    }
    if (notice) {
      return <LinkDialogNotice onClose={close}>{notice}</LinkDialogNotice>;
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

    return (
      <LinkDialogLoading
        fields={texts.roleDescription ? 2 : 1}
        onClose={close}
      />
    );
  }

  return (
    <>
      <LinkDialogHeader
        description={notice ? undefined : texts.description}
        title={t('Features.FeatureCatalog.linkToFeature.title')}
      />
      {body()}
    </>
  );
}

function OpenDialog({ open, ...props }: LinkToFeatureFormDialogProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const { handleOpenChange, held, setHeld } = useHeldLinkDialog(
    props.onOpenChange,
  );

  return (
    <FormDialog
      disablePointerDismissal={held}
      initialFocus={() => pickerOf(formRef.current)}
      onOpenChange={handleOpenChange}
      open={open}
    >
      <LinkToFeatureContent {...props} formRef={formRef} onHold={setHeld} />
    </FormDialog>
  );
}

/**
 * The dialog that links a flag, an entitlement or a Release to a Feature from its own page, which a route
 * opens over that page. A session that may not write a Feature, or may not list them, is told so
 * and the dialog closes: its address can be typed. It draws nothing meanwhile, and while the
 * token is still being read. Opened on a flag that already serves a Feature, or when there is no
 * Feature to offer, it says so and has nothing to send.
 *
 * Nothing closes it while the request is out, so that the answer is read where it was asked for.
 * The back button is not held: the route that opens the dialog acts on the answer only while it
 * is still at the dialog's address. It opens on the Feature, the one field that is required.
 */
export function LinkToFeatureFormDialog(props: LinkToFeatureFormDialogProps) {
  const access = useLinkDialogAccess(OPERATION_SCOPES.listFeatures);

  useLeaveRestrictedDialog(access, () => props.onOpenChange(false), props.open);
  if (!access.allowed) {
    return null;
  }

  return <OpenDialog {...props} />;
}
