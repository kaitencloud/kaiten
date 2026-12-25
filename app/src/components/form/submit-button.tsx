import { Button } from '@/components/ui/button';
import { LoaderCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormContext } from './form-context';
import { focusFirstInvalidControl, useSubmitFocus } from './use-submit-focus';

type SubmitButtonProps = Omit<
  ComponentProps<typeof Button>,
  'children' | 'type'
> & {
  label: string;
  /**
   * Keeps the button clickable while the form is invalid. A field shows its error
   * once it is touched, and a select that was never chosen from is not: pressing the
   * button touches every field, so each says what it misses, and the focus goes to
   * the first one in error.
   */
  allowInvalid?: boolean;
  /**
   * Lets the form be submitted untouched. An edit form has nothing to save
   * until something changes, which is why that is the rule; a create form
   * whose defaults already make a complete submission (a new license version
   * pre-filled from its base) is the exception, and the caller that knows the
   * defaults are complete sets this.
   */
  allowPristine?: boolean;
  /**
   * The sentence next to the button while the form is invalid, when "fill in the
   * required fields" would be wrong: nothing is empty, and a field already says
   * what to change.
   */
  needsInputHint?: string;
};

type SubmitButtonState = {
  disabled: boolean;
  isSubmitSuccessful: boolean;
  isSubmitting: boolean;
  isValid: boolean;
  isValidating: boolean;
  needsInput: boolean;
  submissionAttempts: number;
};

type SubmitControlsProps = Omit<SubmitButtonProps, 'allowPristine'> & {
  state: SubmitButtonState;
};

/**
 * Puts the focus on the first control in error when validation refuses a send of a
 * form whose button stays clickable. A first press on a form already known to be
 * invalid is refused before the button is disabled, so `useSubmitFocus` has nothing to
 * act on then. A send whose `onSubmit` resolved is left alone, whatever the API
 * answered: a person who moved on keeps their place.
 */
function useRefusedSendFocus(
  buttonRef: React.RefObject<HTMLButtonElement | null>,
  enabled: boolean,
  {
    isSubmitSuccessful,
    isSubmitting,
    isValid,
    isValidating,
    submissionAttempts,
  }: SubmitButtonState,
) {
  const seenAttempts = useRef(submissionAttempts);

  useEffect(() => {
    if (
      !enabled ||
      isSubmitting ||
      isValidating ||
      submissionAttempts === seenAttempts.current
    ) {
      return undefined;
    }

    // One frame later: the fields draw the errors after the attempt is counted.
    const frame = requestAnimationFrame(() => {
      seenAttempts.current = submissionAttempts;
      if (!isValid && !isSubmitSuccessful) {
        focusFirstInvalidControl(buttonRef.current?.form ?? null);
      }
    });

    return () => cancelAnimationFrame(frame);
  }, [
    buttonRef,
    enabled,
    isSubmitSuccessful,
    isSubmitting,
    isValid,
    isValidating,
    submissionAttempts,
  ]);
}

const SubmitControls = ({
  allowInvalid = false,
  disabled: disabledProp,
  label,
  needsInputHint,
  ref,
  state,
  ...props
}: SubmitControlsProps) => {
  const { t } = useTranslation();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const setButton = useCallback(
    (element: HTMLButtonElement | null) => {
      buttonRef.current = element;
      if (typeof ref === 'function') ref(element);
      else if (ref) ref.current = element;
    },
    [ref],
  );
  useSubmitFocus(buttonRef, state);
  useRefusedSendFocus(buttonRef, allowInvalid, state);

  return (
    <>
      {state.needsInput ? (
        <span
          role="status"
          className="self-center text-xs text-muted-foreground"
        >
          {needsInputHint ?? t('Common.requiredFieldsHint')}
        </span>
      ) : null}
      <Button
        {...props}
        ref={setButton}
        type="submit"
        disabled={state.disabled || disabledProp}
      >
        {state.isSubmitting && (
          <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
        )}
        {label}
      </Button>
    </>
  );
};

type ErrorMap = Record<string, unknown> | undefined;

const hasErrorsOtherThan = (errorMap: ErrorMap, source: string) =>
  Object.entries(errorMap ?? {}).some(
    ([key, error]) => key !== source && Boolean(error),
  );

/**
 * Whether what makes the form invalid is nothing the person has left empty or
 * mistyped, but only what a server refused after a send (`onServer`, as the
 * field shows it): the refusal is on its field already, and "fill in the required
 * fields" would be wrong about a form that is complete.
 */
const isInvalidOnlyByServerRefusal = (state: {
  errorMap: ErrorMap;
  fieldMeta: Record<string, { errorMap?: ErrorMap } | undefined>;
}) =>
  !hasErrorsOtherThan(state.errorMap, 'onServer') &&
  Object.values(state.fieldMeta).every(
    (meta) => !hasErrorsOtherThan(meta?.errorMap, 'onServer'),
  );

const SubmitButton = ({
  allowInvalid = false,
  allowPristine = false,
  ...props
}: SubmitButtonProps) => {
  const form = useFormContext();

  return (
    <form.Subscribe
      selector={(state): SubmitButtonState => ({
        disabled:
          state.isValidating ||
          (!state.isValid && !allowInvalid) ||
          (!state.isDirty && !allowPristine) ||
          state.isSubmitting,
        isSubmitSuccessful: state.isSubmitSuccessful,
        isSubmitting: state.isSubmitting,
        isValid: state.isValid,
        isValidating: state.isValidating,
        // A greyed-out button explains nothing. Once the form has been
        // touched and is still invalid, say what is missing next to it.
        needsInput:
          state.isTouched &&
          !state.isValid &&
          !state.isSubmitting &&
          !isInvalidOnlyByServerRefusal(state),
        submissionAttempts: state.submissionAttempts,
      })}
    >
      {(state) => (
        <SubmitControls {...props} allowInvalid={allowInvalid} state={state} />
      )}
    </form.Subscribe>
  );
};

export default SubmitButton;
