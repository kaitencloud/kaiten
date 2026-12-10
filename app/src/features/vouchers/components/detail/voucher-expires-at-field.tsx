import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Voucher } from '@/api-client';
import { DateTimePicker } from '@/components/date-time-picker';
import { formatInstant } from '@/domains/billing';
import {
  InlineEditFooter,
  InlineEditPopover,
  useCommitOnDismiss,
} from '@/functionals/inline-edit';
import {
  dateTimeInputToInstant,
  instantToDateTimeInput,
} from '@/lib/date-time-input';
import {
  type VoucherFieldProps,
  validateVoucherField,
} from './voucher-details-fields';

type ExpiresAtEditorProps = {
  voucher: Voucher;
  /** The end as a `datetime-local` text, in UTC and to the minute; empty for none. */
  initialValue: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
  setDismissHandler: (handler: (() => void) | null) => void;
};

/**
 * The end of the window, a day on a calendar and a time beside it, in UTC, as the
 * picker of the wizard has it. The calendar clears it: a voucher with no end.
 */
function ExpiresAtEditor({
  voucher,
  initialValue,
  onCommit,
  onCancel,
  setDismissHandler,
}: ExpiresAtEditorProps) {
  const { t } = useTranslation();
  const labelId = useId();
  const descriptionId = useId();
  const [draft, setDraft] = useState(initialValue);
  const error = validateVoucherField(t, voucher, 'expiresAt', draft);
  const isDirty = draft !== initialValue;
  const canCommit = isDirty && error === null;

  useCommitOnDismiss({ setDismissHandler, draft, canCommit, onCommit });

  return (
    <div className="flex flex-col gap-2.5">
      <span id={labelId} className="text-xs font-medium text-muted-foreground">
        {t('Pages.Vouchers.Wizard.Labels.expiresAt')}
      </span>
      <DateTimePicker
        // The label names the pair and the date button, as a form field's does.
        aria-labelledby={labelId}
        aria-describedby={descriptionId}
        aria-invalid={(isDirty && error !== null) || undefined}
        groupLabelledBy={labelId}
        value={draft}
        onChange={setDraft}
      />
      <p
        id={descriptionId}
        className={
          isDirty && error
            ? 'text-xs text-destructive-subtle-foreground'
            : 'text-xs text-muted-foreground'
        }
      >
        {isDirty && error
          ? error
          : t('Pages.Vouchers.Edit.Descriptions.expiresAt')}
      </p>
      <InlineEditFooter
        submitLabel={t('Common.save')}
        canSubmit={canCommit}
        onSubmit={() => onCommit(draft)}
        onCancel={onCancel}
      />
    </div>
  );
}

/**
 * Until when the voucher can be redeemed, edited in place. The value is the text
 * of the picker, to the minute: an end the person leaves alone goes back to the
 * API as it is stored, to the second (`voucherToEditBody`).
 */
export function VoucherExpiresAtField({
  voucher,
  onSaveFields,
  disabled,
}: VoucherFieldProps) {
  const { i18n, t } = useTranslation();

  function renderExpiresAt(expiresAt: string) {
    const instant = dateTimeInputToInstant(expiresAt);

    return instant ? (
      formatInstant(instant, i18n.language)
    ) : (
      <span className="font-normal text-muted-foreground">
        {t('Pages.Vouchers.List.noEnd')}
      </span>
    );
  }

  return (
    <InlineEditPopover<string>
      disabled={disabled}
      label={t('Pages.Vouchers.Detail.inlineEdit.editExpiresAt')}
      fieldLabel={t('Pages.Vouchers.Wizard.Labels.expiresAt')}
      value={instantToDateTimeInput(voucher.expiresAt ?? undefined)}
      renderValue={renderExpiresAt}
      onSave={(expiresAt) => onSaveFields({ expiresAt })}
      contentClassName="w-80"
    >
      {({ value, commit, cancel, setDismissHandler }) => (
        <ExpiresAtEditor
          voucher={voucher}
          initialValue={value}
          onCommit={commit}
          onCancel={cancel}
          setDismissHandler={setDismissHandler}
        />
      )}
    </InlineEditPopover>
  );
}
