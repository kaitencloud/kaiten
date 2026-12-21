import { ArrowRight, Target } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureTarget } from '@/api-client';
import {
  FeatureStageBadge,
  FeatureStageMark,
  FeatureTargetLabel,
} from '@/domains/feature-catalog';
import { formatDateTime } from '@/lib/detail';
import { cn } from '@/lib/utils';
import { authorNameOf } from '../../utils/feature-author';
import type {
  LinkChange,
  TargetChange,
  TimelineRow,
} from '../../utils/feature-timeline-rows';
import { TimelineReleaseReference } from './timeline-release-reference';

type FeatureTimelineEntryProps = {
  row: TimelineRow;
};

type TargetRow = Extract<TimelineRow, { kind: 'target' }>;
type LinkRow = Extract<TimelineRow, { kind: 'entitlementLink' | 'flagLink' }>;

// Written out in full, since no check reads a key built from a value at run time.
const TARGET_CHANGE_KEYS = {
  set: 'Pages.Features.Detail.Timeline.Target.set',
  postponed: 'Pages.Features.Detail.Timeline.Target.postponed',
  broughtForward: 'Pages.Features.Detail.Timeline.Target.broughtForward',
  changed: 'Pages.Features.Detail.Timeline.Target.changed',
  removed: 'Pages.Features.Detail.Timeline.Target.removed',
} as const satisfies Record<TargetChange, string>;

const FLAG_LINK_KEYS = {
  linked: 'Pages.Features.Detail.Timeline.FlagLink.linked',
  unlinked: 'Pages.Features.Detail.Timeline.FlagLink.unlinked',
  deleted: 'Pages.Features.Detail.Timeline.FlagLink.deleted',
  roleChanged: 'Pages.Features.Detail.Timeline.FlagLink.roleChanged',
  changed: 'Pages.Features.Detail.Timeline.FlagLink.changed',
} as const satisfies Record<LinkChange, string>;

const ENTITLEMENT_LINK_KEYS = {
  linked: 'Pages.Features.Detail.Timeline.EntitlementLink.linked',
  unlinked: 'Pages.Features.Detail.Timeline.EntitlementLink.unlinked',
  deleted: 'Pages.Features.Detail.Timeline.EntitlementLink.deleted',
  roleChanged: 'Pages.Features.Detail.Timeline.EntitlementLink.changed',
  changed: 'Pages.Features.Detail.Timeline.EntitlementLink.changed',
} as const satisfies Record<LinkChange, string>;

// The marker sits on the rail in a box of its own, so that a dot and a glyph line up.
const MARKER_BOX = 'flex size-6 shrink-0 items-center justify-center';

function TimelineMarker({ row }: { row: TimelineRow }) {
  switch (row.kind) {
    case 'created':
    case 'moved':
      return (
        <span aria-hidden className={MARKER_BOX}>
          <FeatureStageMark
            className="size-3 ring-4 ring-card"
            stage={row.kind === 'created' ? row.stage : row.to}
          />
        </span>
      );
    case 'target':
      return (
        <span
          aria-hidden
          className={cn(
            MARKER_BOX,
            'rounded-full border bg-card text-muted-foreground',
          )}
        >
          <Target className="size-3.5" />
        </span>
      );
    case 'flagLink':
    case 'entitlementLink':
    case 'other':
      return (
        <span aria-hidden className={MARKER_BOX}>
          <span className="size-2 rounded-full bg-muted-foreground/40 ring-4 ring-card" />
        </span>
      );
  }
}

function TargetMove({
  from,
  to,
}: {
  from: FeatureTarget | null;
  to: FeatureTarget | null;
}) {
  const { t } = useTranslation();

  if (from && to) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <FeatureTargetLabel target={from} />
        <ArrowRight
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        <span className="sr-only">
          {t('Pages.Features.Detail.Timeline.Target.becoming')}
        </span>
        <FeatureTargetLabel target={to} />
      </div>
    );
  }
  if (from) {
    // The closing parenthesis follows the target with no gap, as it would in a sentence.
    return (
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
        <span>({t('Pages.Features.Detail.Timeline.Target.was')}</span>
        <div className="inline-flex items-center">
          <FeatureTargetLabel target={from} />)
        </div>
      </div>
    );
  }

  return to ? <FeatureTargetLabel target={to} /> : null;
}

function TargetSentence({ row }: { row: TargetRow }) {
  const { t } = useTranslation();

  return (
    <>
      <p
        className={cn(
          'text-sm',
          row.change === 'postponed' && 'text-warning-subtle-foreground',
        )}
      >
        {t(TARGET_CHANGE_KEYS[row.change])}
      </p>
      <TargetMove from={row.from} to={row.to} />
    </>
  );
}

function LinkSentence({ row }: { row: LinkRow }) {
  const { t } = useTranslation();
  const keys = row.kind === 'flagLink' ? FLAG_LINK_KEYS : ENTITLEMENT_LINK_KEYS;

  return <p className="text-sm">{t(keys[row.action], { name: row.name })}</p>;
}

function StageSentence({
  row,
}: {
  row: Extract<TimelineRow, { kind: 'created' | 'moved' }>;
}) {
  const { t } = useTranslation();

  if (row.kind === 'created') {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>{t('Pages.Features.Detail.Timeline.Stage.created')}</span>
        <FeatureStageBadge stage={row.stage} />
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span>{t('Pages.Features.Detail.Timeline.Stage.movedFrom')}</span>
      <FeatureStageBadge stage={row.from} />
      <span>{t('Pages.Features.Detail.Timeline.Stage.movedTo')}</span>
      <FeatureStageBadge stage={row.to} />
    </div>
  );
}

function TimelineSentence({ row }: { row: TimelineRow }): ReactNode {
  switch (row.kind) {
    case 'created':
    case 'moved':
      return <StageSentence row={row} />;
    case 'target':
      return <TargetSentence row={row} />;
    case 'flagLink':
    case 'entitlementLink':
      return <LinkSentence row={row} />;
    case 'other':
      return null;
  }
}

function TimelineByLine({ row }: { row: TimelineRow }) {
  const { t } = useTranslation();
  const name = authorNameOf(row.by);
  const release = row.kind === 'moved' ? row.release : undefined;

  if (!name && !release) {
    return null;
  }

  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-sm">
      {name ? (
        <span>{t('Pages.Features.Detail.Timeline.by', { name })}</span>
      ) : null}
      {name && release ? (
        <span aria-hidden className="text-muted-foreground">
          ·
        </span>
      ) : null}
      {release ? (
        <span className="text-muted-foreground">
          {t('Pages.Features.Detail.Timeline.withRelease')}{' '}
          <TimelineReleaseReference release={release} />
        </span>
      ) : null}
    </p>
  );
}

/**
 * One entry of the timeline: a marker on the rail, the date and what happened, then who did
 * it and the note it was given. A stage entry is marked by the fill of the stage it reached,
 * a target entry by a glyph, a change of a link by a neutral dot and a sentence that names
 * what it links, and any other kind by a neutral dot with its date and its author alone. The rail is drawn from each marker to the next entry.
 */
export function FeatureTimelineEntry({ row }: FeatureTimelineEntryProps) {
  const { i18n, t } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en-US';

  return (
    <li
      className="group relative flex gap-3 pb-5 last:pb-0"
      data-change={row.kind === 'target' ? row.change : undefined}
      data-kind={row.kind}
    >
      <span
        aria-hidden
        className="absolute top-7 bottom-1 left-3 w-px -translate-x-1/2 bg-border group-last:hidden"
      />
      <TimelineMarker row={row} />
      <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
        <time
          className="text-xs text-muted-foreground"
          dateTime={row.occurredAt}
        >
          {formatDateTime(row.occurredAt, locale)}
        </time>
        <TimelineSentence row={row} />
        <TimelineByLine row={row} />
        {row.note ? (
          <p className="text-sm wrap-anywhere whitespace-pre-line text-muted-foreground italic">
            {t('Pages.Features.Detail.Timeline.note', { note: row.note })}
          </p>
        ) : null}
      </div>
    </li>
  );
}
