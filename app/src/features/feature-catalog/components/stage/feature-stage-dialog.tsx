import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { FormDialog, type FormDialogProps } from '@/components/dialog';
import { Button } from '@/components/ui/button';
import type { FeatureStage } from '@/domains/feature-catalog';
import { createFormSubmitHandler } from '@/hooks/form';
import { useFeatureStageForm } from '../../hooks/use-feature-stage-form';
import { FeatureStageFormFields } from './feature-stage-fields';
import { FeatureStageResult } from './feature-stage-result';

type FeatureStageDialogProps = {
  /** The Feature to move. */
  feature: Feature;
  /** The stage chosen when the dialog opens, for the control that moves a Feature to one. */
  initialStage?: FeatureStage;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

/**
 * What keeps the dialog from being dismissed: the request is out, or its result is on show.
 * The body reports it, the shell refuses the closes it rules out.
 */
type Hold = 'none' | 'pending' | 'result';

type BodyProps = {
  choices: RefObject<HTMLFieldSetElement | null>;
  feature: Feature;
  initialStage?: FeatureStage;
  onClose: () => void;
  onHold: (hold: Hold) => void;
};

// The first thing to decide is the stage, not the first field of the form: the focus goes to
// the stage that was chosen when the dialog opened, or to the first one that can be.
function firstChoice(group: HTMLFieldSetElement | null) {
  return (
    group?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
    group?.querySelector<HTMLElement>('button:not([aria-disabled="true"])') ??
    true
  );
}

// It is mounted with the popup of the dialog, so each opening starts from a new form.
function FeatureStageDialogBody({
  choices,
  feature,
  initialStage,
  onClose,
  onHold,
}: BodyProps) {
  const { t } = useTranslation();
  const formId = useId();
  const { form, pending, result } = useFeatureStageForm({
    feature,
    initialStage,
    onClose,
  });
  const hold: Hold = pending ? 'pending' : result ? 'result' : 'none';

  useEffect(() => onHold(hold), [hold, onHold]);
  // The shell outlives the body: a dialog opened again starts with nothing held.
  useEffect(() => () => onHold('none'), [onHold]);

  return (
    <form.AppForm>
      <FormDialog.Header>
        <FormDialog.Title>{t('Pages.Features.Stage.title')}</FormDialog.Title>
        {result ? null : (
          <FormDialog.Description>
            {t('Pages.Features.Stage.description', { name: feature.name })}
          </FormDialog.Description>
        )}
      </FormDialog.Header>
      <FormDialog.Content className="-my-1 py-1">
        {result ? (
          <FeatureStageResult outcome={result} />
        ) : (
          <form
            id={formId}
            onSubmit={createFormSubmitHandler(form.handleSubmit)}
          >
            <FeatureStageFormFields
              current={feature.stage}
              form={form}
              groupRef={choices}
            />
          </form>
        )}
      </FormDialog.Content>
      <FormDialog.Footer>
        {result ? (
          <Button onClick={onClose} type="button">
            {t('Pages.Features.Stage.Result.done')}
          </Button>
        ) : (
          <>
            <Button
              disabled={pending}
              onClick={onClose}
              type="button"
              variant="outline"
            >
              {t('Common.cancel')}
            </Button>
            <form.SubmitButton
              allowPristine={initialStage !== undefined}
              disabled={pending}
              form={formId}
              label={t('Pages.Features.Stage.Form.submit')}
              needsInputHint={t('Pages.Features.Mutation.Form.invalidHint')}
            />
          </>
        )}
      </FormDialog.Footer>
    </form.AppForm>
  );
}

/**
 * The dialog that moves a Feature to another stage, with the Release it came with and a note
 * if there are any. It opens from local state, over the page or the list that holds the
 * control, and leaves the address as it is. Nothing is computed before it is sent: a warning
 * is what the API noticed when it made the change, and is shown, with what was done, until
 * the person is done. The change itself closes the dialog when it raised none. Any stage but
 * the one the Feature is at can be chosen, and `initialStage` has one chosen already, as
 * Archive does, which can then be sent as it opens. While the request is out nothing closes
 * the dialog, and while the result shows only its button and its cross do, not the Escape key
 * or a click outside: what the answer noticed is shown nowhere else, so it is not to be lost
 * to a stray key.
 */
export function FeatureStageDialog({
  feature,
  initialStage,
  onOpenChange,
  open,
}: FeatureStageDialogProps) {
  const choices = useRef<HTMLFieldSetElement>(null);
  const [hold, setHold] = useState<Hold>('none');

  const handleOpenChange: FormDialogProps['onOpenChange'] = (next, details) => {
    const refused =
      hold === 'pending' ||
      (hold === 'result' &&
        (details.reason === 'escape-key' ||
          details.reason === 'outside-press'));
    if (!next && refused) {
      return;
    }
    onOpenChange(next);
  };

  return (
    <FormDialog
      className="sm:max-w-xl"
      disablePointerDismissal={hold !== 'none'}
      initialFocus={() => firstChoice(choices.current)}
      onOpenChange={handleOpenChange}
      open={open}
    >
      <FeatureStageDialogBody
        choices={choices}
        feature={feature}
        initialStage={initialStage}
        onClose={() => onOpenChange(false)}
        onHold={setHold}
      />
    </FormDialog>
  );
}
