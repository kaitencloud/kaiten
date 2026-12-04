import { ArrowRight } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { License } from '@/api-client';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { dataModelIcons } from '@/lib/data-model-icons';
import type {
  MatrixColumnPlan,
  MatrixDraftChoice,
  MatrixPlannedChange,
  MatrixPlanSource,
} from '../../utils/license-matrix-save.utils';
import { LicenseMatrixReviewNotes } from './license-matrix-review-notes';
import { useMatrixCellLabel } from './use-matrix-cell-label';

type LicenseMatrixReviewColumnProps = {
  nameOf: (entitlementSlug: string) => string;
  /** The number a new draft of the family gets, when it is known. */
  nextVersion: string | undefined;
  onChoose: (sourceSlug: string, choice: MatrixDraftChoice) => void;
  /** Drops the edits of a column that cannot be saved. */
  onDrop: (plan: MatrixColumnPlan) => void;
  plan: MatrixColumnPlan;
};

const REVIEW = 'Pages.Licenses.Matrix.Review';

// The two choices share the width, and their words wrap rather than push the
// sheet past a phone's screen.
const CHOICE = 'h-auto min-h-8 flex-1 py-1 whitespace-normal';

/** Where the changes made in one column go: the version they leave, and the one they are written on. */
function useRoute(
  plan: MatrixColumnPlan,
  source: MatrixPlanSource,
  nextVersion: string | undefined,
) {
  const { t } = useTranslation();
  const from = source.license.version;
  const { blocked, draft } = plan;
  if (plan.inPlace) {
    return {
      note: undefined,
      route: t(`${REVIEW}.routeNotesInPlace`, { from }),
    };
  }
  if (blocked === 'archived' || blocked === 'gone') {
    const key = blocked === 'gone' ? 'routeGone' : 'routeArchived';
    return { note: undefined, route: t(`${REVIEW}.${key}`, { from }) };
  }
  if (!source.choice) {
    const key =
      source.license.lifecycleState === 'DRAFT'
        ? 'routeDraft'
        : 'routePublished';
    return { note: undefined, route: t(`${REVIEW}.${key}`, { from }) };
  }
  if (source.choice.kind === 'continue' && draft) {
    return {
      note: t(`${REVIEW}.noteContinue`, { from, to: draft.version }),
      route: t(`${REVIEW}.routeNew`, { from, to: draft.version }),
    };
  }
  return {
    note: t(`${REVIEW}.noteNew`, { from }),
    route:
      nextVersion && blocked !== 'secondNewDraft'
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
      <ToggleGroupItem className={CHOICE} value="continue">
        {t(`${REVIEW}.choiceContinue`, { number: draft.version })}
      </ToggleGroupItem>
      <ToggleGroupItem className={CHOICE} value="new">
        {t(`${REVIEW}.choiceNew`, { number: from })}
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

/** One column whose changes the section writes: where they go, and the choice of a published one. */
function SourceRoute({
  nextVersion,
  onChoose,
  plan,
  source,
}: Omit<LicenseMatrixReviewColumnProps, 'nameOf' | 'onDrop'> & {
  source: MatrixPlanSource;
}) {
  const { note, route } = useRoute(plan, source, nextVersion);
  const canChoose =
    source.choice &&
    plan.draft &&
    plan.blocked !== 'archived' &&
    plan.blocked !== 'gone';

  function choose(choice: MatrixDraftChoice) {
    onChoose(source.slug, choice);
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs text-muted-foreground">{route}</span>
      {canChoose && source.choice && plan.draft ? (
        <DraftChoice
          choice={source.choice}
          draft={plan.draft}
          from={source.license.version}
          name={source.license.name}
          onChoose={choose}
        />
      ) : null}
      {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
    </div>
  );
}

/** Why the section is not saved, and, for a version deleted since, a way to drop its changes. */
function Blocked({
  nameOf,
  onDrop,
  plan,
}: Pick<LicenseMatrixReviewColumnProps, 'nameOf' | 'onDrop' | 'plan'>) {
  const { t } = useTranslation();
  if (!plan.blocked) return null;

  function drop() {
    onDrop(plan);
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-destructive-subtle-foreground" role="note">
        {t(`${REVIEW}.Blocked.${plan.blocked}`, {
          names: plan.metered.map(nameOf).join(', '),
          number: plan.startedFrom?.version,
        })}
      </p>
      {plan.blocked === 'gone' ? (
        <Button onClick={drop} size="sm" type="button" variant="outline">
          {t(`${REVIEW}.drop`)}
        </Button>
      ) : null}
    </div>
  );
}

/** One section of the review: a licence, where its changes go, and each value before and after. */
export function LicenseMatrixReviewColumn(
  props: LicenseMatrixReviewColumnProps,
) {
  const { nameOf, plan } = props;
  const { t } = useTranslation();
  const headingId = useId();
  const cellLabel = useMatrixCellLabel();
  const LicenseIcon = dataModelIcons.license;
  const idle =
    !plan.blocked &&
    plan.changes.length === 0 &&
    plan.ops.length === 0 &&
    plan.notes.changes.length === 0 &&
    plan.notes.entries.length === 0 &&
    !plan.copyFrom;

  function renderSource(source: MatrixPlanSource) {
    return <SourceRoute {...props} key={source.slug} source={source} />;
  }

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
      <h3 className="flex items-center gap-2 font-semibold" id={headingId}>
        <LicenseIcon aria-hidden="true" className="size-4" />
        {plan.source.name}
      </h3>
      {plan.sources.map(renderSource)}
      <Blocked {...props} />
      {plan.changes.length > 0 ? (
        <ul className="divide-y rounded-lg border text-sm">
          {plan.changes.map(renderChange)}
        </ul>
      ) : null}
      <LicenseMatrixReviewNotes nameOf={nameOf} plan={plan} />
      {plan.copyFrom && !plan.create && !plan.blocked ? (
        <p className="text-sm text-muted-foreground">
          {t(`${REVIEW}.finishCopy`)}
        </p>
      ) : null}
      {plan.copied.length > 0 && !plan.blocked ? (
        <p className="text-sm text-muted-foreground">
          {t(`${REVIEW}.copied`, { names: plan.copied.map(nameOf).join(', ') })}
        </p>
      ) : null}
      {idle && plan.forget.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t(`${REVIEW}.forgotten`)}
        </p>
      ) : null}
      {idle && plan.forget.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t(`${REVIEW}.upToDate`)}
        </p>
      ) : null}
    </section>
  );
}
