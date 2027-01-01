import { useTranslation } from 'react-i18next';
import { BETA_STAGE_OPTIONS, betaStageLabelKey } from '../logic/beta-stage';

/**
 * The stage a flag's metadata names, as its label ("Private beta", "Not a beta"). A stage of the
 * organization's own, outside the convention, is shown as it is written.
 */
export function BetaStageLabel({ stage }: { stage: string }) {
  const { t } = useTranslation();
  const known = BETA_STAGE_OPTIONS.find((option) => option === stage);

  return known ? t(betaStageLabelKey(known)) : stage;
}
