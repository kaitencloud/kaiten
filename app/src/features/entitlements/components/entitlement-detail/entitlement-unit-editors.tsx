import { Input } from '@/components/ui/input';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  InlineEditFooter,
  InlineEditPopover,
  useCommitOnDismiss,
} from '@/functionals/inline-edit';
import {
  INLINE_EDIT,
  type EntitlementFieldProps,
} from './entitlement-detail-fields';

const FORM = 'Pages.Entitlements.Mutation.Form';
const UNIT_LABEL_MAX = 100;

type Units = { singular: string; plural: string; factor?: string };

const sameUnits = (left: Units, right: Units) =>
  left.singular === right.singular &&
  left.plural === right.plural &&
  (left.factor ?? '') === (right.factor ?? '');

const trimUnits = ({ singular, plural, factor }: Units): Units => ({
  singular: singular.trim(),
  plural: plural.trim(),
  ...(factor === undefined ? {} : { factor: factor.trim() }),
});

/**
 * The rules of the creation form (`entitlementFormSchema`): a pair is all or
 * none, a sale unit needs its factor, greater than 0, and the base pair.
 */
function unitsError(units: Units, { needsBase }: { needsBase: boolean }) {
  const { singular, plural, factor } = units;
  const labels = [singular, plural];

  if (labels.some((label) => label.length > UNIT_LABEL_MAX)) {
    return `${FORM}.Errors.unitLabelTooLong`;
  }
  if (factor === undefined) {
    if (Boolean(singular) !== Boolean(plural)) {
      return `${FORM}.Errors.unitPair`;
    }
    return !singular && needsBase
      ? `${FORM}.Errors.saleUnitRequiresBase`
      : null;
  }
  const set = [singular, plural, factor].filter(Boolean).length;
  if (set > 0 && set < 3) {
    return `${FORM}.Errors.saleUnitTrio`;
  }
  if (factor && !(Number(factor) > 0)) {
    return `${FORM}.Errors.saleUnitFactor`;
  }

  return null;
}

type UnitsEditorProps = {
  initial: Units;
  /** The base pair is needed by a sale unit the entitlement has. */
  needsBase: boolean;
  onCommit: (units: Units) => void;
  onCancel: () => void;
  setDismissHandler: (handler: (() => void) | null) => void;
};

function UnitsEditor({
  initial,
  needsBase,
  onCommit,
  onCancel,
  setDismissHandler,
}: UnitsEditorProps) {
  const { t } = useTranslation();
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const next = trimUnits(draft);
  const error = unitsError(next, { needsBase });
  const canCommit = error === null && !sameUnits(next, trimUnits(initial));
  const sale = initial.factor !== undefined;
  const set = (key: keyof Units) => (event: { target: { value: string } }) =>
    setDraft((current) => ({ ...current, [key]: event.target.value }));

  useCommitOnDismiss({ setDismissHandler, draft: next, canCommit, onCommit });

  return (
    <div className="flex flex-col gap-2.5">
      <label
        htmlFor={`${id}-singular`}
        className="text-xs font-medium text-muted-foreground"
      >
        {t(
          sale
            ? `${FORM}.Labels.saleUnitSingular`
            : `${FORM}.Labels.unitSingular`,
        )}
      </label>
      <Input
        id={`${id}-singular`}
        autoFocus
        value={draft.singular}
        placeholder={t(
          sale
            ? `${FORM}.Placeholders.saleUnitSingular`
            : `${FORM}.Placeholders.unitSingular`,
        )}
        onChange={set('singular')}
      />
      <label
        htmlFor={`${id}-plural`}
        className="text-xs font-medium text-muted-foreground"
      >
        {t(
          sale ? `${FORM}.Labels.saleUnitPlural` : `${FORM}.Labels.unitPlural`,
        )}
      </label>
      <Input
        id={`${id}-plural`}
        value={draft.plural}
        placeholder={t(
          sale
            ? `${FORM}.Placeholders.saleUnitPlural`
            : `${FORM}.Placeholders.unitPlural`,
        )}
        onChange={set('plural')}
      />
      {sale ? (
        <>
          <label
            htmlFor={`${id}-factor`}
            className="text-xs font-medium text-muted-foreground"
          >
            {t(`${FORM}.Labels.saleUnitFactorValue`)}
          </label>
          <Input
            id={`${id}-factor`}
            inputMode="decimal"
            value={draft.factor ?? ''}
            placeholder={t(`${FORM}.Placeholders.saleUnitFactor`)}
            onChange={set('factor')}
          />
        </>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive-subtle-foreground">{t(error)}</p>
      ) : null}
      <InlineEditFooter
        submitLabel={t('Common.save')}
        canSubmit={canCommit}
        onSubmit={() => onCommit(next)}
        onCancel={onCancel}
      />
    </div>
  );
}

function UnitPairValue({ units }: { units: Units }) {
  const { t } = useTranslation();

  return units.singular && units.plural
    ? t('Pages.Entitlements.Detail.Overview.general.unitPair', {
        singular: units.singular,
        plural: units.plural,
      })
    : t('Pages.Entitlements.Detail.fallback.notAvailable');
}

function renderUnitPair(units: Units) {
  return <UnitPairValue units={units} />;
}

/**
 * The base unit of a number: a singular and a plural label, both or none. A
 * sale unit needs it, so it cannot be cleared while the entitlement has one.
 */
export function EntitlementBaseUnitField({
  entitlement,
  onSaveFields,
  disabled,
}: EntitlementFieldProps) {
  const { t } = useTranslation();
  const value: Units = {
    singular: entitlement.unitSingular ?? '',
    plural: entitlement.unitPlural ?? '',
  };

  return (
    <InlineEditPopover<Units>
      disabled={disabled}
      label={t(`${INLINE_EDIT}.editBaseUnit`)}
      fieldLabel={t(
        'Pages.Entitlements.Detail.Overview.general.fields.baseUnit',
      )}
      value={value}
      isEqual={sameUnits}
      renderValue={renderUnitPair}
      onSave={({ singular, plural }) =>
        onSaveFields({
          unitSingular: singular || undefined,
          unitPlural: plural || undefined,
        })
      }
    >
      {({ value: initial, commit, cancel, setDismissHandler }) => (
        <UnitsEditor
          initial={initial}
          needsBase={entitlement.saleUnitFactor != null}
          onCommit={commit}
          onCancel={cancel}
          setDismissHandler={setDismissHandler}
        />
      )}
    </InlineEditPopover>
  );
}

/**
 * The unit the entitlement is sold in: its labels and how many base units one
 * of them holds, all three or none. It needs the base unit: without it, the row
 * is plain text.
 */
export function EntitlementSaleUnitField({
  entitlement,
  onSaveFields,
  disabled,
}: EntitlementFieldProps) {
  const { t } = useTranslation();
  const value: Units = {
    singular: entitlement.saleUnitSingular ?? '',
    plural: entitlement.saleUnitPlural ?? '',
    factor:
      entitlement.saleUnitFactor == null
        ? ''
        : String(entitlement.saleUnitFactor),
  };
  const hasBase = Boolean(entitlement.unitSingular && entitlement.unitPlural);

  return (
    <InlineEditPopover<Units>
      disabled={disabled || !hasBase}
      label={t(`${INLINE_EDIT}.editSaleUnit`)}
      fieldLabel={t(
        'Pages.Entitlements.Detail.Overview.general.fields.saleUnit',
      )}
      value={value}
      isEqual={sameUnits}
      renderValue={renderUnitPair}
      onSave={({ singular, plural, factor }) =>
        onSaveFields({
          saleUnitSingular: singular || undefined,
          saleUnitPlural: plural || undefined,
          saleUnitFactor: factor ? Number(factor) : undefined,
        })
      }
    >
      {({ value: initial, commit, cancel, setDismissHandler }) => (
        <UnitsEditor
          initial={initial}
          needsBase={false}
          onCommit={commit}
          onCancel={cancel}
          setDismissHandler={setDismissHandler}
        />
      )}
    </InlineEditPopover>
  );
}
