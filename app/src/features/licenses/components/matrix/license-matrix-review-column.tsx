import { ArrowRight } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { License } from '@/api-client';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { dataModelIcons } from '@/lib/data-model-icons';
import type {
  MatrixColumnPlan,
  MatrixDraftChoice,
  MatrixPlannedChange,
} from '../../utils/license-matrix-save.utils';
import { useMatrixCellLabel } from './use-matrix-cell-label';

type LicenseMatrixReviewColumnProps = {
  choice: MatrixDraftChoice;
  /** The family's draft, which a published column may continue. */
  draft: License | undefined;
  nameOf: (entitlementSlug: string) => string;
  /** The number a new draft of the family gets, when it is known. */
  nextVersion: string | undefined;
  onChoose: (choice: MatrixDraftChoice) => void;
  plan: MatrixColumnPlan;
};

const REVIEW = 'Pages.Licenses.Matrix.Review';

/** Where a column's changes go: the version they leave, and the one they are written on. */
function useRoute(
  plan: MatrixColumnPlan,
  choice: MatrixDraftChoice,
  draft: License | undefined,
  nextVersion: string | undefined,
) {
  const { t } = useTranslation();
  const from = plan.source.version;
  if (plan.blocked === 'archived') {
    return { note: undefined, route: t(`${REVIEW}.routeArchived`, { from }) };
  }
  if (plan.source.lifecycleState === 'DRAFT') {
    return { note: undefined, route: t(`${REVIEW}.routeDraft`, { from }) };
  }
  if (choice.kind === 'continue' && draft) {
    return {
      note: t(`${REVIEW}.noteContinue`, { from, to: draft.version }),
      route: t(`${REVIEW}.routeNew`, { from, to: draft.version }),
    };
  }
  return {
    note: t(`${REVIEW}.noteNew`, { from }),
    route: nextVersion
      ? t(`${REVIEW}.routeNew`, { from, to: nextVersion })
      : t(`${REVIEW}.routeNewUnknown`, { from }),
  };
}

/** Continue the family's draft, or start another from the published version. */
function DraftChoice({
  choice,
  draft,
  name,
  onChoose,
  from,
}: {
  choice: MatrixDraftChoice;
  draft: License;
  from: string | undefined;
  name: string;
  onChoose: (choice: MatrixDraftChoice) => void;
}) {
  const { t } = useTranslation();

  function pick(next: unknown[]) {
    if (next[0] === 'new') onChoose({ kind: 'new' });
    if (next[0] === 'continue' && draft.slug) {
      onChoose({ draftSlug: draft.slug, kind: 'continue' });
    }
  }

  return (
    <ToggleGroup
      aria-label={t(`${REVIEW}.choice`, { name })}
      className="w-full"
      onValueChange={pick}
      size="sm"
      value={[choice.kind]}
      variant="outline"
    >
      <ToggleGroupItem className="flex-1" value="continue">
        {t(`${REVIEW}.choiceContinue`, { number: draft.version })}
      </ToggleGroupItem>
      <ToggleGroupItem className="flex-1" value="new">
        {t(`${REVIEW}.choiceNew`, { number: from })}
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

/** One section of the review: a licence, where its changes go, and each value before and after. */
export function LicenseMatrixReviewColumn({
  choice,
  draft,
  nameOf,
  nextVersion,
  onChoose,
  plan,
}: LicenseMatrixReviewColumnProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const cellLabel = useMatrixCellLabel();
  const { note, route } = useRoute(plan, choice, draft, nextVersion);
  const LicenseIcon = dataModelIcons.license;
  const published = (plan.source.lifecycleState ?? 'PUBLISHED') === 'PUBLISHED';

  function renderChange(change: MatrixPlannedChange) {
    const before = cellLabel(change.before);
    const after = cellLabel(change.after);

    return (
      <li
        className="flex flex-col gap-0.5 px-3 py-2"
        key={change.entitlementSlug}
      >
        <span className="font-medium">{nameOf(change.entitlementSlug)}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="sr-only">
            {t(`${REVIEW}.change`, { after, before })}
          </span>
          <s aria-hidden="true" className="text-muted-foreground">
            {before}
          </s>
          <ArrowRight aria-hidden="true" className="size-3" />
          <span aria-hidden="true">{after}</span>
        </span>
      </li>
    );
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="flex items-center gap-2 font-semibold" id={headingId}>
          <LicenseIcon aria-hidden="true" className="size-4" />
          {plan.source.name}
        </h3>
        <span className="text-xs text-muted-foreground">{route}</span>
      </div>
      {published && draft && !plan.blocked ? (
        <DraftChoice
          choice={choice}
          draft={draft}
          from={plan.source.version}
          name={plan.source.name}
          onChoose={onChoose}
        />
      ) : null}
      {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      {plan.blocked ? (
        <p className="text-sm text-destructive-subtle-foreground" role="note">
          {t(`${REVIEW}.Blocked.${plan.blocked}`, {
            number: draft?.version,
          })}
        </p>
      ) : null}
      {plan.changes.length > 0 ? (
        <ul className="divide-y rounded-lg border text-sm">
          {plan.changes.map(renderChange)}
        </ul>
      ) : null}
      {plan.copyFrom && !plan.create && !plan.blocked ? (
        <p className="text-sm text-muted-foreground">
          {t(`${REVIEW}.finishCopy`)}
        </p>
      ) : null}
      {plan.changes.length === 0 && plan.ops.length === 0 && !plan.copyFrom ? (
        <p className="text-sm text-muted-foreground">
          {t(`${REVIEW}.upToDate`)}
        </p>
      ) : null}
    </section>
  );
}
