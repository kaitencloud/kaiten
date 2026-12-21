import { Check } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntitlementWritable } from '@/api-client';
import { isCombinedEntitlement } from '@/domains/entitlement-usage';
import {
  InlineEditFooter,
  InlineEditPopover,
  useCommitOnDismiss,
} from '@/functionals/inline-edit';
import { cn } from '@/lib/utils';
import {
  hasImmutableResetPeriod,
  isBillingPeriodCadence,
  RESET_ANCHOR_VALUES,
  RESET_PERIOD_NONE,
  RESET_PERIOD_VALUES,
} from '../form/entitlement-reset-period.shared';
import { ResetPeriodDisplay } from '../display/reset-period-display';
import {
  INLINE_EDIT,
  type EntitlementFieldProps,
} from './entitlement-detail-fields';

const FORM = 'Pages.Entitlements.Mutation.Form';
const BILLING_PERIOD = 'BILLING_PERIOD';

type ResetWindow = { resetPeriod: string; resetAnchor: string };

const sameWindow = (left: ResetWindow, right: ResetWindow) =>
  left.resetPeriod === right.resetPeriod &&
  left.resetAnchor === right.resetAnchor;

type ChoiceListProps = {
  label: string;
  options: ReadonlyArray<{ value: string; label: string; disabled?: boolean }>;
  value: string;
  onChoose: (value: string) => void;
};

/** A short list of choices, one button each, the chosen one checked. */
function ChoiceList({ label, options, value, onChoose }: ChoiceListProps) {
  function renderOption(option: ChoiceListProps['options'][number]) {
    const chosen = option.value === value;

    return (
      <button
        key={option.value}
        type="button"
        aria-pressed={chosen}
        disabled={option.disabled}
        onClick={() => onChoose(option.value)}
        className="flex items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent"
      >
        <span className="min-w-0 flex-1">{option.label}</span>
        <Check
          aria-hidden
          className={cn('size-4', chosen ? 'opacity-100' : 'opacity-0')}
        />
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div role="group" aria-label={label} className="flex flex-col gap-0.5">
        {options.map(renderOption)}
      </div>
    </div>
  );
}

type ResetWindowEditorProps = {
  initial: ResetWindow;
  onCommit: (value: ResetWindow) => void;
  onCancel: () => void;
  setDismissHandler: (handler: (() => void) | null) => void;
};

/**
 * The cadence of a lifetime counter and the alignment of its windows, as the
 * creation form asks for them. The billing date follows a month or a year only:
 * on another cadence it is listed with the reason, and the calendar is taken back.
 */
function ResetWindowEditor({
  initial,
  onCommit,
  onCancel,
  setDismissHandler,
}: ResetWindowEditorProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const lifetime = draft.resetPeriod === RESET_PERIOD_NONE;
  const canCommit = !lifetime && !sameWindow(draft, initial);
  const periods = RESET_PERIOD_VALUES.map((value) => ({
    value,
    label: t(`Pages.Entitlements.ResetPeriods.${value}`),
  }));
  const anchors = RESET_ANCHOR_VALUES.map((value) => {
    const unavailable =
      value === BILLING_PERIOD && !isBillingPeriodCadence(draft.resetPeriod);

    return {
      value,
      disabled: unavailable,
      label: unavailable
        ? t('Pages.Entitlements.ResetAnchors.billingPeriodUnavailable')
        : t(`Pages.Entitlements.ResetAnchors.${value}`),
    };
  });

  useCommitOnDismiss({ setDismissHandler, draft, canCommit, onCommit });

  const choosePeriod = (resetPeriod: string) =>
    setDraft((current) => ({
      resetPeriod,
      resetAnchor:
        current.resetAnchor === BILLING_PERIOD &&
        !isBillingPeriodCadence(resetPeriod)
          ? 'CALENDAR'
          : current.resetAnchor,
    }));

  return (
    <div className="flex flex-col gap-3">
      <ChoiceList
        label={t(`${FORM}.Labels.resetPeriod`)}
        options={periods}
        value={draft.resetPeriod}
        onChoose={choosePeriod}
      />
      {lifetime ? null : (
        <ChoiceList
          label={t(`${FORM}.Labels.resetAnchor`)}
          options={anchors}
          value={draft.resetAnchor}
          onChoose={(resetAnchor) =>
            setDraft((current) => ({ ...current, resetAnchor }))
          }
        />
      )}
      {draft.resetAnchor === BILLING_PERIOD && !lifetime ? (
        <p className="text-xs text-muted-foreground">
          {t(`${FORM}.Hints.resetAnchorBillingPeriod`)}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {t(`${INLINE_EDIT}.resetPeriodOnce`)}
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

function ResetPeriodValue({ resetPeriod }: { resetPeriod: string }) {
  return (
    <ResetPeriodDisplay
      resetPeriod={
        resetPeriod === RESET_PERIOD_NONE
          ? undefined
          : (resetPeriod as EntitlementWritable['resetPeriod'])
      }
    />
  );
}

function renderResetWindow(window: ResetWindow) {
  return <ResetPeriodValue resetPeriod={window.resetPeriod} />;
}

/**
 * The usage reset of a number. The window is a one-way door: a lifetime counter
 * may adopt a cadence and its alignment once, as the edit form allowed, and an
 * entitlement that has one shows it as plain text. A combined entitlement takes
 * the window of its sources, and the Latest aggregation has none. No Undo is
 * offered, since a cadence cannot be taken back.
 */
export function EntitlementResetPeriodField({
  entitlement,
  onSaveFields,
  disabled,
}: EntitlementFieldProps) {
  const { t } = useTranslation();
  const editable =
    !hasImmutableResetPeriod(entitlement) &&
    !isCombinedEntitlement(entitlement) &&
    entitlement.aggregationMethod !== 'LATEST';
  const value: ResetWindow = {
    resetPeriod: entitlement.resetPeriod ?? RESET_PERIOD_NONE,
    resetAnchor: entitlement.resetAnchor ?? 'CALENDAR',
  };

  return (
    <InlineEditPopover<ResetWindow>
      disabled={disabled || !editable}
      undoable={false}
      label={t(`${INLINE_EDIT}.editResetPeriod`)}
      fieldLabel={t(
        'Pages.Entitlements.Detail.Overview.general.fields.resetPeriod',
      )}
      value={value}
      isEqual={sameWindow}
      renderValue={renderResetWindow}
      onSave={({ resetPeriod, resetAnchor }) =>
        onSaveFields({
          resetPeriod: resetPeriod as EntitlementWritable['resetPeriod'],
          resetAnchor: resetAnchor as EntitlementWritable['resetAnchor'],
        })
      }
      contentClassName="w-80"
    >
      {({ value: initial, commit, cancel, setDismissHandler }) => (
        <ResetWindowEditor
          initial={initial}
          onCommit={commit}
          onCancel={cancel}
          setDismissHandler={setDismissHandler}
        />
      )}
    </InlineEditPopover>
  );
}
