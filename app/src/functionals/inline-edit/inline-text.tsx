import {
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  useId,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { InlineEditFooter } from './inline-edit-footer';
import {
  InlineEditPopover,
  type InlineEditPopoverProps,
} from './inline-edit-popover';
import { useCommitOnDismiss } from './use-commit-on-dismiss';

export type InlineTextProps = Omit<
  InlineEditPopoverProps<string>,
  'children' | 'isEqual'
> & {
  placeholder?: string;
  /** Long text: a textarea, saved with ⌘/Ctrl + Enter instead of Enter. */
  multiline?: boolean;
  /**
   * The translated reason a trimmed draft cannot be saved, or `null`. Run the
   * field's generated schema here, so that the rule is the API's.
   */
  validate?: (value: string) => string | null;
};

type TextFieldElement = HTMLInputElement | HTMLTextAreaElement;

const isApplePlatform = () =>
  typeof navigator !== 'undefined' &&
  /Mac|iP(hone|ad)/.test(navigator.platform);

type TextEditorFieldProps = {
  id: string;
  value: string;
  placeholder?: string;
  multiline: boolean;
  invalid: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
};

/** The input or the textarea, focused on open; Enter (⌘/Ctrl + Enter) saves. */
function TextEditorField({
  id,
  value,
  placeholder,
  multiline,
  invalid,
  onChange,
  onSubmit,
}: TextEditorFieldProps) {
  const fieldProps = {
    id,
    value,
    placeholder,
    autoFocus: true,
    'aria-invalid': invalid || undefined,
    onChange: (event: ChangeEvent<TextFieldElement>) =>
      onChange(event.target.value),
    onKeyDown: (event: KeyboardEvent<TextFieldElement>) => {
      const submits = multiline
        ? event.metaKey || event.ctrlKey
        : !event.shiftKey;
      if (event.key === 'Enter' && submits) {
        event.preventDefault();
        onSubmit();
      }
    },
    onFocus: (event: FocusEvent<TextFieldElement>) => {
      // The caret at the end of prose; a short label is selected whole.
      if (multiline) {
        const end = event.target.value.length;
        event.target.setSelectionRange(end, end);
      } else {
        event.target.select();
      }
    },
  };

  return multiline ? (
    <Textarea
      {...fieldProps}
      rows={4}
      className="max-h-64 min-h-24 resize-none"
    />
  ) : (
    <Input {...fieldProps} />
  );
}

type TextEditorProps = Pick<
  InlineTextProps,
  'fieldLabel' | 'placeholder' | 'multiline' | 'validate'
> & {
  initialValue: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
  setDismissHandler: (handler: (() => void) | null) => void;
};

function TextEditor({
  fieldLabel,
  placeholder,
  multiline = false,
  validate,
  initialValue,
  onCommit,
  onCancel,
  setDismissHandler,
}: TextEditorProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const [draft, setDraft] = useState(initialValue);
  const trimmed = draft.trim();
  const error = validate?.(trimmed) ?? null;
  const isDirty = trimmed !== initialValue.trim();
  const canCommit = isDirty && error === null;

  useCommitOnDismiss({
    setDismissHandler,
    draft: trimmed,
    canCommit,
    onCommit,
  });

  const submit = () => {
    if (error === null) {
      onCommit(trimmed);
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      <label
        htmlFor={inputId}
        className="text-xs font-medium text-muted-foreground"
      >
        {fieldLabel}
      </label>
      <TextEditorField
        id={inputId}
        value={draft}
        placeholder={placeholder}
        multiline={multiline}
        invalid={isDirty && error !== null}
        onChange={setDraft}
        onSubmit={submit}
      />
      {isDirty && error ? (
        <p className="text-xs text-destructive-subtle-foreground">{error}</p>
      ) : null}
      <InlineEditFooter
        hint={
          multiline
            ? t('Functionals.InlineEdit.saveHintMultiline', {
                modifier: isApplePlatform() ? '⌘' : 'Ctrl',
              })
            : t('Functionals.InlineEdit.saveHint')
        }
        submitLabel={t('Common.save')}
        canSubmit={canCommit}
        onSubmit={submit}
        onCancel={onCancel}
      />
    </div>
  );
}

/**
 * A text value edited in a popover: an input saved with Enter, or a textarea
 * (`multiline`) saved with ⌘/Ctrl + Enter. Escape discards; a click outside
 * keeps a valid change.
 */
export function InlineText({
  placeholder,
  multiline,
  validate,
  contentClassName,
  ...popoverProps
}: InlineTextProps) {
  return (
    <InlineEditPopover<string>
      {...popoverProps}
      contentClassName={cn(multiline ? 'w-96' : 'w-80', contentClassName)}
    >
      {({ value, commit, cancel, setDismissHandler }) => (
        <TextEditor
          fieldLabel={popoverProps.fieldLabel}
          placeholder={placeholder}
          multiline={multiline}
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
