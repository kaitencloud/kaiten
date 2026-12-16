import type { TFunction } from 'i18next';
import type { DashboardSummary } from '@/api-client';
import { activityWindows, windowPhrase } from './activity';
import { listNames } from './format';
import { type AttentionLine, TOP } from './attention-shared';

const LINES = 'Pages.Dashboard.attention.lines';

/** The versions withdrawn from sale that instances still run. */
const archivedInUse = (summary: DashboardSummary) =>
  summary.licenses.mix.flatMap((family) =>
    family.versions
      .filter(
        (version) =>
          version.lifecycleState === 'ARCHIVED' && version.instances > 0,
      )
      .map((version) => ({ family, version })),
  );

/** The flags that are on and that nothing evaluated, as the flags page counts them. */
export const neverEvaluated = (summary: DashboardSummary) =>
  (summary.featureFlags?.perFlag ?? []).filter(
    (flag) => flag.enabled && flag.evaluations === 0,
  );

/** One line for the flags nobody evaluates, and none when there is none. */
export function neverEvaluatedLines(
  summary: DashboardSummary,
  t: TFunction,
  locale: string,
): AttentionLine[] {
  const unused = neverEvaluated(summary);
  if (unused.length === 0) {
    return [];
  }
  const windows = activityWindows(summary);
  const names = unused.slice(0, TOP).map((flag) => flag.name);
  if (unused.length > TOP) {
    names.push(
      t('Pages.Dashboard.attention.more', { count: unused.length - TOP }),
    );
  }
  return [
    {
      id: 'never-evaluated',
      tone: 'info',
      count: unused.length,
      title: t(`${LINES}.neverEvaluated.title`, {
        count: unused.length,
        window: windowPhrase(t, windows.auditTrail, windows.period),
      }),
      detail: listNames(names, locale),
      action: {
        label: t(`${LINES}.neverEvaluated.action`),
        search: { range: summary.range.range, signal: 'never-evaluated' },
        to: '/feature-flags',
      },
    },
  ];
}

/** What is checked of the flags, to name when it finds nothing: no word for a session that may not read them. */
export const flagsQuietChecks = (
  summary: DashboardSummary,
  t: TFunction,
): string[] =>
  summary.featureFlags && neverEvaluated(summary).length === 0
    ? [t('Pages.Dashboard.attention.checks.neverEvaluated')]
    : [];

/**
 * The attention lines of the Offer view: one per archived version still in use, with
 * the instances on it, and one for the flags nobody evaluates. The Customers view
 * says the first one customer at a time, where the License is changed.
 */
export function buildOfferAttention(
  summary: DashboardSummary,
  t: TFunction,
  locale: string,
): AttentionLine[] {
  const lines: AttentionLine[] = archivedInUse(summary).map(
    ({ family, version }) => {
      const served = family.versions.find((other) => other.isDefault);
      return {
        id: `archived-${version.slug}`,
        tone: 'warning',
        count: version.instances,
        title: t(`${LINES}.archivedVersion.title`, {
          count: version.instances,
          license: version.name,
        }),
        detail: served
          ? t(`${LINES}.archived.defaultIs`, { name: served.name })
          : t(`${LINES}.archived.noDefault`),
        action: {
          label: t(`${LINES}.archivedVersion.action`),
          to: `/catalog/licenses/${version.slug}`,
        },
      };
    },
  );
  lines.push(...neverEvaluatedLines(summary, t, locale));
  return lines;
}

/** The labels of what was looked at and found nothing. */
export function offerQuietChecks(
  summary: DashboardSummary,
  t: TFunction,
): string[] {
  const labels: string[] = [];
  if (archivedInUse(summary).length === 0) {
    labels.push(t('Pages.Dashboard.attention.checks.archivedVersions'));
  }
  return [...labels, ...flagsQuietChecks(summary, t)];
}
