import { useTranslation } from 'react-i18next';
import {
  BETA_STAGE_OPTIONS,
  type BetaCopyKey,
  type BetaStage,
  BetaStageLabel,
  type BetaStageOption,
  betaCopyOf,
  betaStageLabelKey,
  betaStageOf,
  isListedBetaStage,
  NOT_A_BETA,
  withBetaCopy,
  withBetaStage,
} from '@/domains/flag-signals';
import { DetailCard } from '@/functionals/detail-card';
import { InlineSelect, InlineText } from '@/functionals/inline-edit';

import type { FeatureFlagFieldProps } from './feature-flag-general-fields';

function getStageValue(option: BetaStageOption) {
  return option;
}

function renderStage(stage: string | null | undefined) {
  return <BetaStageLabel stage={stage ?? NOT_A_BETA} />;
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
      options={BETA_STAGE_OPTIONS}
      getOptionValue={getStageValue}
      getOptionLabel={(option) => t(betaStageLabelKey(option))}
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
  const known = BETA_STAGE_OPTIONS.find((option) => option === stage);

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

// The card is in a narrow column: a value takes all the room its label leaves, and the pencil that
// comes before it needs a place between the two.
const EDITED_TEXT_ROW = 'gap-7';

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
          {/* A stage of the organization's own can be longer than the column. */}
          <DetailCard.Row
            align="start"
            className={EDITED_TEXT_ROW}
            label={t(
              'Pages.FeatureFlags.Mutation.Form.Step1.Beta.Labels.stage',
            )}
            value={<FeatureFlagBetaStageField {...fieldProps} />}
          />
          {listed ? (
            <>
              <DetailCard.Row
                align="start"
                className={EDITED_TEXT_ROW}
                label={t(COPY_KEYS.title.label)}
                value={
                  <FeatureFlagBetaCopyField {...fieldProps} copyKey="title" />
                }
              />
              <DetailCard.Row
                align="start"
                className={EDITED_TEXT_ROW}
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
