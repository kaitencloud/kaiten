import { useTranslation } from 'react-i18next';
import { DetailCard } from '@/functionals/detail-card';
import { InlineSelect, InlineText } from '@/functionals/inline-edit';
import {
  BETA_STAGES,
  type BetaCopyKey,
  type BetaStage,
  betaCopyOf,
  betaStageOf,
  isListedBetaStage,
  withBetaCopy,
  withBetaStage,
} from '../../utils/beta-stage';
import type { FeatureFlagFieldProps } from './feature-flag-general-fields';

/** The list has no empty value: a flag that is not a beta picks this option. */
const NOT_A_BETA = 'none';

const STAGE_OPTIONS = [NOT_A_BETA, ...BETA_STAGES] as const;

type StageOption = (typeof STAGE_OPTIONS)[number];

const stageLabelKey = (option: StageOption) =>
  `Pages.FeatureFlags.Mutation.Form.Step1.Beta.Stages.${option}` as const;

function getStageValue(option: StageOption) {
  return option;
}

/**
 * The stage the metadata names, as its label. A stage of the organization's
 * own, outside the convention, is shown as it is written.
 */
function StageValue({ stage }: { stage: string }) {
  const { t } = useTranslation();
  const known = STAGE_OPTIONS.find((option) => option === stage);

  return known ? t(stageLabelKey(known)) : stage;
}

function renderStage(stage: string | null | undefined) {
  return <StageValue stage={stage ?? NOT_A_BETA} />;
}

/** The stage a flag names, or the organization's own one, or none. */
function currentStage(metadata: Record<string, unknown>): string {
  const stage = betaStageOf(metadata);
  if (stage) {
    return stage;
  }

  return typeof metadata.stage === 'string' && metadata.stage !== ''
    ? metadata.stage
    : NOT_A_BETA;
}

function FeatureFlagBetaStageField({
  featureFlag,
  onSaveFields,
}: FeatureFlagFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineSelect
      label={t('Pages.FeatureFlags.Detail.inlineEdit.editBetaStage')}
      fieldLabel={t('Pages.FeatureFlags.Mutation.Form.Step1.Beta.Labels.stage')}
      value={currentStage(featureFlag.metadata)}
      options={STAGE_OPTIONS}
      getOptionValue={getStageValue}
      getOptionLabel={(option) => t(stageLabelKey(option))}
      renderValue={renderStage}
      onSave={(option) =>
        onSaveFields({
          metadata: withBetaStage(
            featureFlag.metadata,
            option === NOT_A_BETA ? null : (option as BetaStage),
          ),
        })
      }
    />
  );
}

function renderCopy(copy: string) {
  return copy || <span className="font-normal text-muted-foreground">—</span>;
}

type BetaCopyFieldProps = FeatureFlagFieldProps & { copyKey: BetaCopyKey };

const COPY_KEYS = {
  title: {
    edit: 'Pages.FeatureFlags.Detail.inlineEdit.editBetaTitle',
    label: 'Pages.FeatureFlags.Mutation.Form.Step1.Beta.Labels.title',
  },
  description: {
    edit: 'Pages.FeatureFlags.Detail.inlineEdit.editBetaDescription',
    label: 'Pages.FeatureFlags.Mutation.Form.Step1.Beta.Labels.description',
  },
} as const satisfies Record<BetaCopyKey, { edit: string; label: string }>;

/** A piece of the copy shown to customers; emptied, its key is removed. */
function FeatureFlagBetaCopyField({
  featureFlag,
  onSaveFields,
  copyKey,
}: BetaCopyFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      multiline={copyKey === 'description'}
      label={t(COPY_KEYS[copyKey].edit)}
      fieldLabel={t(COPY_KEYS[copyKey].label)}
      value={betaCopyOf(featureFlag.metadata, copyKey)}
      renderValue={renderCopy}
      onSave={(copy) =>
        onSaveFields({
          metadata: withBetaCopy(featureFlag.metadata, copyKey, copy),
        })
      }
    />
  );
}

function StageNote({ metadata }: { metadata: Record<string, unknown> }) {
  const { t } = useTranslation();
  const stage = currentStage(metadata);
  const known = STAGE_OPTIONS.find((option) => option === stage);

  return (
    <p className="text-xs text-muted-foreground">
      {known
        ? t(
            `Pages.FeatureFlags.Mutation.Form.Step1.Beta.StageDescriptions.${known}`,
          )
        : t('Pages.FeatureFlags.Mutation.Form.Step1.Beta.ownStage', { stage })}
    </p>
  );
}

/**
 * The beta stage of the flag, and at a stage customers may see, the copy shown
 * to them: keys of its metadata, each saved alone. Leaving a beta keeps the
 * copy, so that a flag that goes back to one finds it again.
 */
export function FeatureFlagBetaCard({
  featureFlag,
  onSaveFields,
}: FeatureFlagFieldProps) {
  const { t } = useTranslation();
  const fieldProps = { featureFlag, onSaveFields };
  const listed = isListedBetaStage(betaStageOf(featureFlag.metadata));

  return (
    <DetailCard>
      <DetailCard.Header>
        <DetailCard.Title>
          {t('Pages.FeatureFlags.Mutation.Form.Step1.Beta.title')}
        </DetailCard.Title>
        <DetailCard.Description>
          {t('Pages.FeatureFlags.Mutation.Form.Step1.Beta.description')}
        </DetailCard.Description>
      </DetailCard.Header>
      <DetailCard.Content>
        <DetailCard.Rows>
          <DetailCard.Row
            label={t(
              'Pages.FeatureFlags.Mutation.Form.Step1.Beta.Labels.stage',
            )}
            value={<FeatureFlagBetaStageField {...fieldProps} />}
          />
          {listed ? (
            <>
              <DetailCard.Row
                label={t(COPY_KEYS.title.label)}
                value={
                  <FeatureFlagBetaCopyField {...fieldProps} copyKey="title" />
                }
              />
              <DetailCard.Row
                align="start"
                label={t(COPY_KEYS.description.label)}
                value={
                  <FeatureFlagBetaCopyField
                    {...fieldProps}
                    copyKey="description"
                  />
                }
                valueClassName="max-w-xl"
              />
            </>
          ) : null}
        </DetailCard.Rows>
        <StageNote metadata={featureFlag.metadata} />
        {listed ? (
          <p className="text-xs text-muted-foreground">
            {t('Pages.FeatureFlags.Mutation.Form.Step1.Beta.copyHint')}
          </p>
        ) : null}
      </DetailCard.Content>
    </DetailCard>
  );
}
