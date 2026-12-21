import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useId,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { NumberInput } from '@/components/ui/number-input';
import { cn } from '@/lib/utils';
import { InlineEditFooter } from './inline-edit-footer';
import {
  InlineEditPopover,
  type InlineEditPopoverProps,
} from './inline-edit-popover';
import { useCommitOnDismiss } from './use-commit-on-dismiss';

/** A number, or `null` for a field left empty (no maximum, no trial). */
export type InlineNumberValue = number | null;

export type InlineNumberProps = Omit<
  InlineEditPopoverProps<InlineNumberValue>,
  'children' | 'isEqual'
> & {
  placeholder?: string;
  /** Said under the field while the draft is valid: what the number means. */
  description?: ReactNode;
  min?: number;
  max?: number;
  step?: number;
  /**
   * The translated reason a draft cannot be saved, or `null`. Run the field's
   * schema here, so that the rule is the creation form's.
   */
  validate?: (value: InlineNumberValue) => string | null;
};

type NumberEditorProps = Pick<
  InlineNumberProps,
  | 'fieldLabel'
  | 'placeholder'
  | 'description'
  | 'min'
  | 'max'
  | 'step'
  | 'validate'
> & {
  initialValue: InlineNumberValue;
  onCommit: (value: InlineNumberValue) => void;
  onCancel: () => void;
  setDismissHandler: (handler: (() => void) | null) => void;
};

function NumberEditor({
  fieldLabel,
  placeholder,
  description,
  min,
  max,
  step = 1,
  validate,
  initialValue,
  onCommit,
  onCancel,
  setDismissHandler,
}: NumberEditorProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const hintId = useId();
  const [draft, setDraft] = useState<InlineNumberValue>(initialValue);
  const error = validate?.(draft) ?? null;
  const isDirty = draft !== initialValue;
  const canCommit = isDirty && error === null;
  const focusOnMount = useCallback((input: HTMLInputElement | null) => {
    input?.focus();
    input?.select();
  }, []);

  useCommitOnDismiss({ setDismissHandler, draft, canCommit, onCommit });

  const submit = () => {
    if (canCommit) {
      onCommit(draft);
    }
  };

  const submitOnEnter = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="flex flex-col gap-2.5" onKeyDown={submitOnEnter}>
      <label
        htmlFor={inputId}
        className="text-xs font-medium text-muted-foreground"
      >
        {fieldLabel}
      </label>
      <NumberInput
        allowOutOfRange
        id={inputId}
        ref={focusOnMount}
        min={min}
        max={max}
        step={step}
        value={draft}
        placeholder={placeholder}
        aria-describedby={description ? hintId : undefined}
        aria-invalid={(isDirty && error !== null) || undefined}
        onValueChange={setDraft}
      />
      {isDirty && error ? (
        <p className="text-xs text-destructive-subtle-foreground">{error}</p>
      ) : null}
      {description ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {description}
        </p>
      ) : null}
      <InlineEditFooter
        hint={t('Functionals.InlineEdit.saveHint')}
        submitLabel={t('Common.save')}
        canSubmit={canCommit}
        onSubmit={submit}
        onCancel={onCancel}
      />
    </div>
  );
}

/**
 * A number edited in a popover, saved with Enter. An emptied field is `null`:
 * the caller says what that means (no maximum, no trial). Escape discards; a
 * click outside keeps a valid change.
 */
export function InlineNumber({
  placeholder,
  description,
  min,
  max,
  step,
  validate,
  contentClassName,
  ...popoverProps
}: InlineNumberProps) {
  return (
    <InlineEditPopover<InlineNumberValue>
      {...popoverProps}
      contentClassName={cn('w-72', contentClassName)}
    >
      {({ value, commit, cancel, setDismissHandler }) => (
        <NumberEditor
          fieldLabel={popoverProps.fieldLabel}
          placeholder={placeholder}
          description={description}
          min={min}
          max={max}
          step={step}
          validate={validate}
          initialValue={value}
          onCommit={commit}
          onCancel={cancel}
          setDismissHandler={setDismissHandler}
        />
      )}
    </InlineEditPopover>
  );
}
