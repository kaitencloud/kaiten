import { useCallback, useState } from 'react';
import type { Feature } from '@/api-client';
import type { FeatureStage } from '@/domains/feature-catalog';
import { FeatureStageDialog } from './feature-stage-dialog';

type Opened = {
  /** What the Feature was when the dialog opened: drawn only if `features` no longer holds it. */
  fallback: Feature;
  featureSlug: string;
  initialStage?: FeatureStage;
  open: boolean;
};

/**
 * The dialog of a change of stage, opened from local state by whichever control asks for it,
 * for the Feature that control belongs to. `features` is what the caller reads from the
 * server, the whole list or the one Feature of a page: the state names the Feature the
 * dialog was opened for, and the dialog reads it from `features` each time it draws, so that
 * its current stage moves with the data. The dialog is drawn where the caller puts `dialog`,
 * which must outlive the control: a row that a filter hides once its Feature moved takes its
 * own state with it, and the result of the change, which the dialog still has to show, would
 * go with it. The one thing kept of the Feature itself is how it was when the dialog opened,
 * for a Feature that `features` stops holding while the dialog is open, such as one deleted
 * elsewhere: the result on show must not vanish with its row, and the next write is refused
 * by the API.
 */
export function useFeatureStageDialog(features: readonly Feature[]) {
  const [opened, setOpened] = useState<Opened | null>(null);

  const openFor = useCallback(
    (feature: Feature, initialStage?: FeatureStage) =>
      setOpened({
        fallback: feature,
        featureSlug: feature.slug,
        initialStage,
        open: true,
      }),
    [],
  );
  const setOpen = useCallback(
    (open: boolean) =>
      setOpened((previous) => (previous ? { ...previous, open } : previous)),
    [],
  );
  const feature = opened
    ? (features.find(({ slug }) => slug === opened.featureSlug) ??
      opened.fallback)
    : undefined;

  return {
    dialog:
      opened && feature ? (
        <FeatureStageDialog
          feature={feature}
          initialStage={opened.initialStage}
          onOpenChange={setOpen}
          open={opened.open}
        />
      ) : null,
    openFor,
  };
}
