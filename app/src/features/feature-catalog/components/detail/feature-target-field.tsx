import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureTarget } from '@/api-client';
import { zFeatureTarget } from '@/api-client/zod.gen';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  FEATURE_PERIOD_UNIT_LABEL_KEYS,
  FEATURE_PERIOD_UNITS,
  FEATURE_STAGE_LABEL_KEYS,
  FEATURE_STAGES,
  type FeaturePeriodUnit,
  featurePeriodIndexCount,
  type FeatureStage,
  FeatureTargetLabel,
  formatFeaturePeriodIndex,
} from '@/domains/feature-catalog';
import {
  InlineEditFooter,
  InlineEditPopover,
  useCommitOnDismiss,
} from '@/functionals/inline-edit';
import { isSameField } from '@/lib/api/fresh-write';
import {
  currentPeriodIndex,
  type FeatureTargetFields,
  fieldsToPeriod,
  fieldsToTarget,
  NO_TARGET,
  targetToFields,
} from '../../schemas';
import { type FeatureFieldProps, INLINE_EDIT } from './feature-detail-fields';

const FORM = 'Pages.Features.Mutation.Form';

type Choice = { value: string; label: string };

type ChoiceSelectProps = {
  label: string;
  choices: readonly Choice[];
  value: string;
  onChange: (value: string) => void;
};

function renderChoice(choice: Choice) {
  return (
    <SelectItem key={choice.value} value={choice.value}>
      {choice.label}
    </SelectItem>
  );
}

/** A select with its label above it, as the fields of the creation form are drawn. */
function ChoiceSelect({ label, choices, value, onChange }: ChoiceSelectProps) {
  const id = useId();

  return (
    <div className="grid min-w-0 grid-cols-1 gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Select
        items={choices}
        value={value}
        onValueChange={(next) => {
          if (next !== null) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} size="sm" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>{choices.map(renderChoice)}</SelectContent>
      </Select>
    </div>
  );
}

/** The fields spell a period the contract takes, or no target is aimed at. */
function spellsTarget(fields: FeatureTargetFields): boolean {
  if (fields.targetStage === NO_TARGET) {
    return true;
  }
  const period = fieldsToPeriod(fields);

  return (
    period !== null && zFeatureTarget.shape.period.safeParse(period).success
  );
}

type TargetEditorProps = {
  initial: FeatureTarget | undefined;
  onCommit: (target: FeatureTarget | undefined) => void;
  onCancel: () => void;
  setDismissHandler: (handler: (() => void) | null) => void;
};

/**
 * The target of the creation form, in place: the stage aimed at, which can be none, and
 * once one is chosen the unit of the period, its year and which half, quarter or month of
 * it. Another unit moves the last one to the one that holds today. A year that is not four
 * digits is refused under it, and nothing is saved.
 */
function TargetEditor({
  initial,
  onCommit,
  onCancel,
  setDismissHandler,
}: TargetEditorProps) {
  const { t } = useTranslation();
  const yearId = useId();
  // A target this build cannot read opens as none: only a change made here replaces it.
  const [opened] = useState(() => targetToFields(initial));
  const [fields, setFields] = useState(opened);
  const valid = spellsTarget(fields);
  const target = valid ? fieldsToTarget(fields) : undefined;
  const canCommit =
    valid && !isSameField(fields, opened) && !isSameField(target, initial);
  const aimed = fields.targetStage !== NO_TARGET;
  const unit = fields.targetUnit;
  const stages: Choice[] = [
    { value: NO_TARGET, label: t('Features.FeatureCatalog.target.none') },
    ...FEATURE_STAGES.map((stage) => ({
      value: stage,
      label: t(FEATURE_STAGE_LABEL_KEYS[stage]),
    })),
  ];
  const units: Choice[] = FEATURE_PERIOD_UNITS.map((value) => ({
    value,
    label: t(FEATURE_PERIOD_UNIT_LABEL_KEYS[value]),
  }));
  const indexes: Choice[] =
    unit === 'year'
      ? []
      : Array.from({ length: featurePeriodIndexCount(unit) }, (_, i) => ({
          value: String(i + 1),
          label: formatFeaturePeriodIndex(unit, i + 1, t),
        }));

  useCommitOnDismiss({ setDismissHandler, draft: target, canCommit, onCommit });

  const change = (next: Partial<FeatureTargetFields>) =>
    setFields((current) => ({ ...current, ...next }));

  return (
    <div className="flex flex-col gap-3">
      <ChoiceSelect
        label={t(`${FORM}.Labels.targetStage`)}
        choices={stages}
        value={fields.targetStage}
        onChange={(stage) =>
          change({ targetStage: stage as FeatureStage | typeof NO_TARGET })
        }
      />
      {aimed ? (
        <div className="grid grid-cols-2 gap-2">
          <ChoiceSelect
            label={t(`${FORM}.Labels.targetUnit`)}
            choices={units}
            value={unit}
            onChange={(next) =>
              change({
                targetIndex: currentPeriodIndex(next as FeaturePeriodUnit),
                targetUnit: next as FeaturePeriodUnit,
              })
            }
          />
          <div className="grid min-w-0 grid-cols-1 gap-1.5">
            <Label htmlFor={yearId} className="text-xs text-muted-foreground">
              {t(`${FORM}.Labels.targetYear`)}
            </Label>
            <Input
              id={yearId}
              inputMode="numeric"
              className="h-8"
              aria-invalid={valid ? undefined : true}
              placeholder={t(`${FORM}.Placeholders.targetYear`)}
              value={fields.targetYear}
              onChange={(event) => change({ targetYear: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && canCommit) {
                  event.preventDefault();
                  onCommit(target);
                }
              }}
            />
          </div>
          {unit === 'year' ? null : (
            <div className="col-span-2">
              <ChoiceSelect
                label={t(FEATURE_PERIOD_UNIT_LABEL_KEYS[unit])}
                choices={indexes}
                value={fields.targetIndex}
                onChange={(targetIndex) => change({ targetIndex })}
              />
            </div>
          )}
        </div>
      ) : null}
      {valid ? null : (
        <p className="text-xs text-destructive-subtle-foreground">
          {t(`${FORM}.Errors.targetYear`)}
        </p>
      )}
      <InlineEditFooter
        submitLabel={t('Common.save')}
        canSubmit={canCommit}
        onSubmit={() => onCommit(target)}
        onCancel={onCancel}
      />
    </div>
  );
}

function renderTarget(target: FeatureTarget | undefined) {
  return <FeatureTargetLabel className="justify-end" target={target} />;
}

/**
 * The target of the Feature: the stage it aims at and the period it aims at it for, or
 * none. Choosing none takes the target away. A change of target is an entry of the
 * timeline, which the save refreshes.
 */
export function FeatureTargetField({
  feature,
  onSaveFields,
  disabled,
}: FeatureFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineEditPopover<FeatureTarget | undefined>
      disabled={disabled}
      label={t(`${INLINE_EDIT}.editTarget`)}
      fieldLabel={t('Pages.Features.Detail.Lifecycle.Fields.target')}
      value={feature.target ?? undefined}
      isEqual={isSameField}
      renderValue={renderTarget}
      onSave={(target) => onSaveFields({ target })}
      contentClassName="w-80"
    >
      {({ value: initial, commit, cancel, setDismissHandler }) => (
        <TargetEditor
          initial={initial}
          onCommit={commit}
          onCancel={cancel}
          setDismissHandler={setDismissHandler}
        />
      )}
    </InlineEditPopover>
  );
}
