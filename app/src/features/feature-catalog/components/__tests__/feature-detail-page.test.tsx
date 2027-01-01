import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import type { Feature, FeatureHistoryEntry } from '@/api-client';
import {
  handleGetFeature,
  handleListFeatureHistory,
  handleListFeatureLinkedEntitlements,
  handleListFeatureLinkedReleases,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { handleFeatureHistory } from '@/test-fixtures/feature-history-handler';
import { useTimeZone } from '@/test-fixtures/time-zone';
import {
  ADA,
  aimedAt,
  buildFeature,
  buildFeatureHistoryEntry,
  buildFeatureRecord,
  DELETED_RELEASE,
  GRACE,
} from '../../../../../e2e/app/_support/fixtures';
import { FeatureDetailPage } from '../detail/feature-detail-page';
import {
  renderScreen,
  serveFeature,
} from './feature-catalog-test-support';
import { SEATS } from './feature-entitlements-card-test-support';
import { V160 } from './feature-releases-card-test-support';

vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();
useTimeZone('UTC');

afterEach(async () => {
  await testI18n.changeLanguage('en');
});

// A Feature told from its journal: created at Planned with a target, moved twice, its target
// postponed, postponed again and brought forward, and a CARRIED entry that names no Release, which
// the timeline has no words for.
const SSO = buildFeatureRecord({
  by: ADA,
  description: 'Let a customer’s people sign in with their own identity provider.',
  name: 'Single sign-on',
  slug: 'single-sign-on',
  steps: [
    { at: '2025-11-03T09:00:00.000Z', stage: [null, 'PLANNED'] },
    { at: '2025-11-03T09:00:00.000Z', target: [null, aimedAt('GA', '2026-Q1')] },
    { at: '2025-12-15T11:00:00.000Z', by: GRACE, stage: ['PLANNED', 'ALPHA'] },
    {
      at: '2026-01-12T10:00:00.000Z',
      target: [aimedAt('GA', '2026-Q1'), aimedAt('GA', '2026-Q2')],
    },
    {
      at: '2026-02-02T15:30:00.000Z',
      by: GRACE,
      note: 'SAML first, OIDC next.',
      release: { id: 'release-1-4-0', slug: 'release-1-4-0', version: 'v1.4.0' },
      stage: ['ALPHA', 'BETA'],
    },
    {
      at: '2026-02-16T09:30:00.000Z',
      target: [aimedAt('GA', '2026-Q2'), aimedAt('GA', '2026-Q3')],
    },
    {
      at: '2026-03-09T13:00:00.000Z',
      target: [aimedAt('GA', '2026-Q3'), aimedAt('GA', '2026-Q2')],
    },
    { at: '2026-03-10T08:00:00.000Z', kind: 'CARRIED' },
  ],
  tags: ['enterprise', 'security'],
});

/** The history as the API serves it: the last thing recorded first. */
const newestFirst = (history: FeatureHistoryEntry[]) => [...history].reverse();

async function renderPage(
  feature: Feature = SSO.feature,
  history: FeatureHistoryEntry[] = newestFirst(SSO.history),
  pageSize?: number,
) {
  const reads = serveFeature(feature, history, pageSize);
  renderScreen(
    <FeatureDetailPage
      featureSlug={feature.slug}
      onSearchChange={vi.fn()}
      search={{}}
    />,
  );
  await screen.findByRole('heading', { level: 1, name: feature.name });

  return reads;
}

const timeline = () => screen.getByRole('list', { name: 'Timeline' });
const entries = () => within(timeline()).getAllByRole('listitem');
const entryTexts = () =>
  entries().map((entry) => (entry.textContent ?? '').replace(/\s+/g, ' ').trim());
const card = (title: string) =>
  screen
    .getByText(title, { selector: '[data-slot="card-title"]' })
    .closest('[data-slot="card"]') as HTMLElement;
const detailsCard = () => card('Details');
const lifecycleCard = () => card('Lifecycle');
const field = (from: HTMLElement, label: string) =>
  within(from).getByText(label).parentElement as HTMLElement;

describe('the page of a Feature', () => {
  it('names the Feature, with its stage and its description, in its header', async () => {
    await renderPage();

    const heading = screen.getByRole('heading', { level: 1, name: 'Single sign-on' });
    const titleRow = heading.parentElement as HTMLElement;
    expect(within(titleRow).getByText('Beta')).toHaveAttribute('data-stage', 'BETA');
    // The subtitle sits under the title row, in the block of the heading: the details card holds
    // the same text, so it is not looked for in the whole page.
    expect(
      within(titleRow.parentElement as HTMLElement).getByText(
        'Let a customer’s people sign in with their own identity provider.',
      ),
    ).toBeInTheDocument();
  });

  it('gives each of its cards a key of its own: React finds no two children under one key', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderPage();
    await screen.findByRole('list', { name: 'Timeline' });

    const sameKey = error.mock.calls.filter(([message]) =>
      String(message).includes('same key'),
    );
    error.mockRestore();
    expect(sameKey).toEqual([]);
  });

  it('says in its details the slug, the description, the tags and the dates it was created and changed', async () => {
    await renderPage();

    const details = detailsCard();
    expect(field(details, 'Slug')).toHaveTextContent('single-sign-on');
    expect(field(details, 'Description')).toHaveTextContent(
      'Let a customer’s people sign in with their own identity provider.',
    );
    expect(field(details, 'Tags')).toHaveTextContent('enterprise');
    expect(field(details, 'Tags')).toHaveTextContent('security');
    expect(field(details, 'Created')).toHaveTextContent('Nov 3, 2025, 09:00 AM');
    expect(field(details, 'Updated')).toHaveTextContent('Mar 10, 2026, 08:00 AM');
  });

  it('says in its details who created the Feature and who last changed it', async () => {
    await renderPage({ ...SSO.feature, updatedBy: GRACE });

    const details = detailsCard();
    expect(field(details, 'Created by')).toHaveTextContent('Ada Lovelace');
    expect(field(details, 'Updated by')).toHaveTextContent('Grace Hopper');
  });

  it('writes the system user as Kaiten, and a dash for a user with no name but an id', async () => {
    await renderPage({
      ...SSO.feature,
      createdBy: { id: 'system:kaiten', name: 'Kaiten' },
      updatedBy: { id: 'user-nameless', name: '' },
    });

    const details = detailsCard();
    expect(field(details, 'Created by')).toHaveTextContent('Kaiten (system)');
    expect(field(details, 'Updated by')).toHaveTextContent('—');
  });

  it('says in its lifecycle the stage and since when, and the stage and period its target aims at', async () => {
    await renderPage();

    const lifecycle = lifecycleCard();
    expect(field(lifecycle, 'Stage')).toHaveTextContent('Beta');
    expect(field(lifecycle, 'Stage')).toHaveTextContent('Since Feb 2, 2026');
    const target = field(lifecycle, 'Target');
    expect(target).toHaveTextContent('Generally available');
    expect(target).toHaveTextContent('Q2 2026');
    expect(target.querySelector('[data-target-stage="GA"]')).toHaveAttribute(
      'data-target-period',
      '2026-Q2',
    );
  });

  it('draws a Feature with nothing optional as an offer to add a description, no tags and no target', async () => {
    const sparse = buildFeature({ name: 'Scheduled reports', slug: 'scheduled-reports' });
    await renderPage(sparse, [
      buildFeatureHistoryEntry({
        by: ADA,
        id: 'entry-1',
        stage: { from: null, to: 'PLANNED' },
      }),
    ]);

    expect(field(detailsCard(), 'Description')).toHaveTextContent(
      'Add a description',
    );
    expect(field(detailsCard(), 'Tags')).toHaveTextContent('No tags');
    expect(field(lifecycleCard(), 'Target')).toHaveTextContent('No target');
    // No subtitle, since there is no description to put there.
    expect(document.querySelector('p.line-clamp-2')).not.toBeInTheDocument();
  });

  it('keeps the description of a long one to two lines in the header, whole in the details', async () => {
    const long = 'Define roles that bundle permissions and assign them per project. '.repeat(8).trim();
    await renderPage(buildFeature({ description: long, name: 'RBAC', slug: 'rbac' }), [
      buildFeatureHistoryEntry({ id: 'entry-1', stage: { from: null, to: 'PLANNED' } }),
    ]);

    expect(document.querySelector('p.line-clamp-2')).toHaveTextContent(long);
    expect(field(detailsCard(), 'Description')).toHaveTextContent(long);
  });

  it('draws no stage for a Feature the API sent without one, and invents none', async () => {
    const { stage: _stage, ...withoutStage } = buildFeature({
      name: 'Unstaged',
      slug: 'unstaged',
    });
    await renderPage(withoutStage, [
      buildFeatureHistoryEntry({ id: 'entry-1', stage: { from: null, to: 'PLANNED' } }),
    ]);

    expect(screen.getByRole('heading', { level: 1 }).parentElement?.querySelector('[data-stage]')).toBeNull();
    expect(field(lifecycleCard(), 'Stage')).toHaveTextContent('—');
    expect(field(lifecycleCard(), 'Stage')).not.toHaveTextContent('Planned');
  });
});

describe('the cards of the page of a Feature', () => {
  it('come in the order a reader meets them: the flags, the entitlements and the Releases, then the timeline', async () => {
    await renderPage();

    expect(
      Array.from(
        document.querySelectorAll('[data-slot="card-title"]'),
        (title) => title.textContent,
      ),
    ).toEqual([
      'Details',
      'Lifecycle',
      'Feature flags',
      'Entitlements',
      'Releases',
      'Timeline',
    ]);
  });

  it('show none of the links of the Feature left on the page of another, while its own are on their way', async () => {
    const left = buildFeature({ name: 'New checkout', slug: 'new-checkout' });
    const next = buildFeature({ name: 'Bulk import', slug: 'bulk-import' });
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    /** The links of the Feature left are there at once, those of the next one wait. */
    async function linksOf<Link>(featureSlug: unknown, link: Link) {
      if (featureSlug === next.slug) {
        await answered;

        return HttpResponse.json([] as Link[]);
      }

      return HttpResponse.json([link]);
    }
    serveFeature(left, []);
    server.use(
      handleGetFeature(({ params }) =>
        HttpResponse.json(params.featureSlug === next.slug ? next : left),
      ),
      handleListFeatureLinkedEntitlements(({ params }) =>
        linksOf(params.featureSlug, SEATS),
      ),
      handleListFeatureLinkedReleases(({ params }) =>
        linksOf(params.featureSlug, V160),
      ),
    );
    // `renderScreen` draws what it is given in a `Suspense`: the next render gives it again, so
    // that React keeps the page it has and only its Feature changes.
    const pageOf = ({ slug }: Feature) => (
      <Suspense fallback={null}>
        <FeatureDetailPage
          featureSlug={slug}
          onSearchChange={vi.fn()}
          search={{}}
        />
      </Suspense>
    );
    const { rerender } = renderScreen(
      <FeatureDetailPage
        featureSlug={left.slug}
        onSearchChange={vi.fn()}
        search={{}}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: left.name });
    await within(card('Entitlements')).findByText('Seats');
    await within(card('Releases')).findByText('v1.6.0');

    rerender(pageOf(next));
    await screen.findByRole('heading', { level: 1, name: next.name });

    expect(within(card('Entitlements')).queryByText('Seats')).toBeNull();
    expect(within(card('Releases')).queryByText('v1.6.0')).toBeNull();
    answer();
    await within(card('Entitlements')).findByTestId(
      'feature-entitlements-empty',
    );
    await within(card('Releases')).findByTestId('feature-releases-empty');
  });
});

describe('the timeline of a Feature', () => {
  it('lists the entries newest first, each with its date and its author, in the order the API gave', async () => {
    await renderPage();

    await waitFor(() => expect(entries()).toHaveLength(8));
    expect(
      entries().map((entry) => entry.querySelector('time')?.getAttribute('datetime')),
    ).toEqual(newestFirst(SSO.history).map((entry) => entry.occurredAt));
    expect(entryTexts()[1]).toMatch(/^Mar 9, 2026, 01:00 PM\s*Target brought forward/);
    expect(
      entries().map((entry) => /by ([A-Z][a-z]+ [A-Z][a-z]+)/.exec(entry.textContent ?? '')?.[1]),
    ).toEqual([
      'Ada Lovelace',
      'Ada Lovelace',
      'Ada Lovelace',
      'Grace Hopper',
      'Ada Lovelace',
      'Grace Hopper',
      'Ada Lovelace',
      'Ada Lovelace',
    ]);
  });

  it('marks each entry with the kind it is, so that a stage, a target and an unknown kind are told apart', async () => {
    await renderPage();

    await waitFor(() => expect(entries()).toHaveLength(8));
    expect(entries().map((entry) => entry.getAttribute('data-kind'))).toEqual([
      'other',
      'target',
      'target',
      'moved',
      'target',
      'moved',
      'target',
      'created',
    ]);
    expect(entries().map((entry) => entry.getAttribute('data-change'))).toEqual([
      null,
      'broughtForward',
      'postponed',
      null,
      'postponed',
      null,
      'set',
      null,
    ]);
  });

  it('tells the creation, then the target set with it above it, as the API orders the two', async () => {
    await renderPage();

    await waitFor(() => expect(entries()).toHaveLength(8));
    const created = entries().at(-1) as HTMLElement;
    expect(created).toHaveTextContent('Created at stage');
    expect(within(created).getByText('Planned')).toHaveAttribute('data-stage', 'PLANNED');
    expect(created).toHaveTextContent('by Ada Lovelace');
    const set = entries().at(-2) as HTMLElement;
    expect(set).toHaveTextContent('Target set');
    expect(set.querySelector('[data-target-period]')).toHaveAttribute('data-target-period', '2026-Q1');
    expect(set.querySelector('time')).toHaveAttribute('datetime', '2025-11-03T09:00:00.000Z');
    expect(created.querySelector('time')).toHaveAttribute('datetime', '2025-11-03T09:00:00.000Z');
  });

  it('tells a move between two stages with the Release it came with, as a link, and the note it was given', async () => {
    await renderPage();

    await waitFor(() => expect(entries()).toHaveLength(8));
    // The move to Beta is the fourth from the top, under an entry of an unknown kind and two of the target.
    const moved = entries()[3] as HTMLElement;
    expect(moved).toHaveTextContent('Moved from');
    expect(
      within(moved)
        .getAllByText(/^(Alpha|Beta)$/)
        .map((badge) => badge.textContent),
    ).toEqual(['Alpha', 'Beta']);
    expect(moved).toHaveTextContent('by Grace Hopper');
    expect(moved).toHaveTextContent('with release v1.4.0');
    expect(within(moved).getByRole('link', { name: 'v1.4.0' })).toHaveAttribute(
      'href',
      '/releases/release-1-4-0',
    );
    expect(moved).toHaveTextContent('“SAML first, OIDC next.”');
  });

  it('writes the Release that was deleted as plain text, its version kept', async () => {
    const archived = buildFeatureRecord({
      by: ADA,
      name: 'Slack digest',
      slug: 'slack-digest',
      steps: [
        { at: '2025-10-20T09:00:00.000Z', stage: [null, 'PLANNED'] },
        {
          at: '2026-01-12T11:00:00.000Z',
          release: DELETED_RELEASE,
          stage: ['PLANNED', 'GA'],
        },
      ],
    });
    await renderPage(archived.feature, newestFirst(archived.history));

    await waitFor(() => expect(entries()).toHaveLength(2));
    const moved = entries()[0] as HTMLElement;
    expect(moved).toHaveTextContent('with release v1.2.0');
    expect(within(moved).queryByRole('link')).not.toBeInTheDocument();
  });

  it('words each move of a target: set, postponed in a warning tone, brought forward, changed, removed', async () => {
    const targets = buildFeatureRecord({
      by: ADA,
      name: 'Targets',
      slug: 'targets',
      steps: [
        { at: '2026-01-01T09:00:00.000Z', stage: [null, 'PLANNED'] },
        { at: '2026-01-01T09:00:00.000Z', target: [null, aimedAt('BETA', '2026-Q1')] },
        {
          at: '2026-01-02T09:00:00.000Z',
          target: [aimedAt('BETA', '2026-Q1'), aimedAt('BETA', '2026-Q3')],
        },
        {
          at: '2026-01-03T09:00:00.000Z',
          target: [aimedAt('BETA', '2026-Q3'), aimedAt('BETA', '2026-Q2')],
        },
        {
          at: '2026-01-04T09:00:00.000Z',
          target: [aimedAt('BETA', '2026-Q2'), aimedAt('GA', '2027')],
        },
        { at: '2026-01-05T09:00:00.000Z', target: [aimedAt('GA', '2027'), null] },
      ],
    });
    await renderPage(targets.feature, newestFirst(targets.history));

    await waitFor(() => expect(entries()).toHaveLength(6));
    const [removed, changed, broughtForward, postponed, set] = entries();
    expect(removed).toHaveTextContent('Target removed');
    expect(removed).toHaveTextContent('(was');
    expect(removed?.querySelector('[data-target-period]')).toHaveAttribute('data-target-period', '2027');
    expect(changed).toHaveTextContent('Target changed');
    expect(
      Array.from(changed?.querySelectorAll('[data-target-stage]') ?? []).map((target) =>
        target.getAttribute('data-target-stage'),
      ),
    ).toEqual(['BETA', 'GA']);
    expect(broughtForward).toHaveTextContent('Target brought forward');
    expect(
      Array.from(postponed?.querySelectorAll('[data-target-period]') ?? []).map((target) =>
        target.getAttribute('data-target-period'),
      ),
    ).toEqual(['2026-Q1', '2026-Q3']);
    expect(set).toHaveTextContent('Target set');
    // Only a postponement is in the warning tone.
    const tone = (entry: HTMLElement | undefined) =>
      entry?.querySelector('p.text-warning-subtle-foreground') !== null;
    expect([removed, changed, broughtForward, postponed, set].map(tone)).toEqual([
      false,
      false,
      false,
      true,
      false,
    ]);
  });

  it('draws a CARRIED entry that names no Release as its date and its author', async () => {
    await renderPage();

    await waitFor(() => expect(entries()).toHaveLength(8));
    const other = entries()[0] as HTMLElement;
    expect(other).toHaveAttribute('data-kind', 'other');
    expect(other.textContent).toBe('Mar 10, 2026, 08:00 AMby Ada Lovelace');
    expect(other.querySelector('[data-stage], [data-target-period]')).toBeNull();
  });

  it('draws a change of a link as a sentence that names what it links, with its date and its author', async () => {
    const flag = buildFeatureHistoryEntry({
      by: ADA,
      flagLink: {
        action: 'LINKED',
        flag: { id: 'flag-1', name: 'New dashboard', slug: 'new-dashboard' },
        fromRole: null,
        role: 'GATING',
      },
      id: 'entry-2',
      occurredAt: '2026-03-12T09:00:00.000Z',
    });
    const entitlement = buildFeatureHistoryEntry({
      by: ADA,
      entitlementLink: {
        action: 'DELETED',
        entitlement: { id: null, name: 'Seats', slug: 'seats' },
      },
      id: 'entry-3',
      occurredAt: '2026-03-13T09:00:00.000Z',
    });
    await renderPage(buildFeature({ name: 'Audit log', slug: 'audit-log', stage: 'GA' }), [
      entitlement,
      flag,
    ]);

    await waitFor(() => expect(entries()).toHaveLength(2));
    expect(entries().map((entry) => entry.getAttribute('data-kind'))).toEqual([
      'entitlementLink',
      'flagLink',
    ]);
    expect(entries()[0]).toHaveTextContent('Entitlement Seats deleted while linked');
    expect(entries()[1]).toHaveTextContent('Linked to feature flag New dashboard');
    expect(entries()[1]).toHaveTextContent('by Ada Lovelace');
  });

  it('names the author as the console names an actor: Kaiten itself is the system', async () => {
    const entry = buildFeatureHistoryEntry({
      by: { id: 'system:kaiten' },
      id: 'entry-1',
      stage: { from: null, to: 'GA' },
    });
    await renderPage(buildFeature({ name: 'Audit log', slug: 'audit-log', stage: 'GA' }), [entry]);

    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(entries()[0]).toHaveTextContent('by Kaiten (system)');
  });

  it('leaves the author out when the API names them by nothing but an id, rather than write the id', async () => {
    const raw = '3f6c1f0e-9b52-4c0a-8f3a-5d2f0c9b7a11';
    const entry = buildFeatureHistoryEntry({
      by: { id: raw },
      id: 'entry-1',
      stage: { from: null, to: 'GA' },
    });
    await renderPage(buildFeature({ name: 'Audit log', slug: 'audit-log', stage: 'GA' }), [entry]);

    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(entries()[0]).not.toHaveTextContent(raw);
    expect(entries()[0]).not.toHaveTextContent('by');
  });

  it('keeps the line breaks of a note', async () => {
    const entry = buildFeatureHistoryEntry({
      id: 'entry-1',
      note: 'Line one\nLine two',
      stage: { from: 'PLANNED', to: 'ALPHA' },
    });
    await renderPage(buildFeature({ name: 'Notes', slug: 'notes', stage: 'ALPHA' }), [entry]);

    await waitFor(() => expect(entries()).toHaveLength(1));
    const note = within(entries()[0] as HTMLElement).getByText(/Line one/);
    expect(note.textContent).toBe('“Line one\nLine two”');
    expect(note).toHaveClass('whitespace-pre-line');
  });

  it('marks a stage entry with the fill of the stage it reached, a target entry with a glyph and the rest with a plain dot', async () => {
    await renderPage();

    await waitFor(() => expect(entries()).toHaveLength(8));
    const markOf = (entry: HTMLElement | undefined) =>
      entry?.querySelector('[data-stage-mark]')?.getAttribute('data-stage-mark') ?? null;
    // The creation at Planned, the move to Beta; no target entry and no unknown kind has one.
    expect(entries().map(markOf)).toEqual([null, null, null, 'BETA', null, 'ALPHA', null, 'PLANNED']);
    const target = entries()[1] as HTMLElement;
    expect(target.querySelector('svg.lucide-target')).not.toBeNull();
    const other = entries()[0] as HTMLElement;
    expect(other.querySelector('svg')).toBeNull();
  });

  it('says "becoming" between the two targets of a move, for a screen reader only', async () => {
    await renderPage();

    await waitFor(() => expect(entries()).toHaveLength(8));
    const moved = entries()[1] as HTMLElement;
    const becoming = within(moved).getByText('becoming');
    expect(becoming).toHaveClass('sr-only');
    // A target set or removed has no second target to lead to.
    expect(within(entries()[6] as HTMLElement).queryByText('becoming')).not.toBeInTheDocument();
  });

  it('keeps the order the API gave, whatever the dates say, and never sorts the entries', async () => {
    const history = [
      buildFeatureHistoryEntry({
        id: 'entry-c',
        occurredAt: '2026-03-10T09:00:00.000Z',
        stage: { from: 'BETA', to: 'GA' },
      }),
      buildFeatureHistoryEntry({
        id: 'entry-b',
        occurredAt: '2026-03-12T09:00:00.000Z',
        stage: { from: 'ALPHA', to: 'BETA' },
      }),
      buildFeatureHistoryEntry({
        id: 'entry-a',
        occurredAt: '2026-03-01T09:00:00.000Z',
        stage: { from: null, to: 'ALPHA' },
      }),
    ];
    await renderPage(buildFeature({ name: 'Odd', slug: 'odd', stage: 'GA' }), history);

    await waitFor(() => expect(entries()).toHaveLength(3));
    expect(
      entries().map((entry) => entry.querySelector('time')?.getAttribute('datetime')),
    ).toEqual([
      '2026-03-10T09:00:00.000Z',
      '2026-03-12T09:00:00.000Z',
      '2026-03-01T09:00:00.000Z',
    ]);
  });
});

describe('the states of the timeline', () => {
  it('shows rows to be while the first page is on the way, then the entries', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    serveFeature(SSO.feature, newestFirst(SSO.history));
    server.use(
      handleListFeatureHistory(async () => {
        await gate;

        return HttpResponse.json({ hasMore: false, items: newestFirst(SSO.history) });
      }),
    );
    renderScreen(<FeatureDetailPage featureSlug="single-sign-on" onSearchChange={vi.fn()} search={{}} />);

    expect(await screen.findByRole('status', { name: 'Loading the timeline' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Timeline' })).not.toBeInTheDocument();
    // The rest of the page does not wait for it.
    expect(screen.getByRole('heading', { level: 1, name: 'Single sign-on' })).toBeInTheDocument();

    release();

    await waitFor(() => expect(entries()).toHaveLength(8));
    expect(screen.queryByRole('status', { name: 'Loading the timeline' })).not.toBeInTheDocument();
  });

  it('says so when there is nothing recorded', async () => {
    await renderPage(buildFeature({ name: 'Bare', slug: 'bare' }), []);

    const empty = await screen.findByTestId('feature-timeline-empty');
    expect(empty).toHaveTextContent('Nothing recorded yet');
    expect(screen.queryByRole('list', { name: 'Timeline' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('words a refusal that says nothing for a Feature, never as the failure of billing', async () => {
    serveFeature(SSO.feature, newestFirst(SSO.history));
    server.use(
      handleListFeatureHistory(() => HttpResponse.json({ status: 503 }, { status: 503 })),
    );
    renderScreen(<FeatureDetailPage featureSlug="single-sign-on" onSearchChange={vi.fn()} search={{}} />);

    const error = await screen.findByTestId('feature-timeline-error');
    expect(error).toHaveTextContent('The timeline could not be read');
    expect(error).toHaveTextContent('The server encountered an error. Please try again later.');
    expect(error).not.toHaveTextContent(/billing/i);
    expect(within(error).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('offers no retry to a session the API refuses: asking again gets the same answer, and the scope is not billing\'s', async () => {
    serveFeature(SSO.feature, newestFirst(SSO.history));
    server.use(
      handleListFeatureHistory(() =>
        refusal(403, {
          code: 'Auth.MissingScope',
          detail: 'missing required scope: read:features',
        }),
      ),
    );
    renderScreen(<FeatureDetailPage featureSlug="single-sign-on" onSearchChange={vi.fn()} search={{}} />);

    const error = await screen.findByTestId('feature-timeline-error');
    expect(error).toHaveTextContent('missing required scope: read:features');
    expect(error).not.toHaveTextContent(/billing/i);
    expect(within(error).queryByRole('button')).not.toBeInTheDocument();
  });

  it('takes the focus when Retry starts the read again and goes with the refusal', async () => {
    serveFeature(SSO.feature, newestFirst(SSO.history));
    let refused = true;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleListFeatureHistory(async () => {
        if (refused) {
          refused = false;

          return refusal(503, {
            code: 'UNAVAILABLE',
            detail: 'The history could not be read right now.',
          });
        }
        await gate;

        return HttpResponse.json({ hasMore: false, items: newestFirst(SSO.history) });
      }),
    );
    renderScreen(<FeatureDetailPage featureSlug="single-sign-on" onSearchChange={vi.fn()} search={{}} />);
    const error = await screen.findByTestId('feature-timeline-error');

    await userEvent.click(within(error).getByRole('button', { name: 'Retry' }));

    expect(
      await screen.findByRole('status', { name: 'Loading the timeline' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Timeline' })).toHaveFocus();

    release();

    await waitFor(() => expect(entries()).toHaveLength(8));
    expect(screen.getByRole('group', { name: 'Timeline' })).toHaveFocus();
  });

  it('says in its card why the first page was refused, in the API words, and reads it again on a retry', async () => {
    serveFeature(SSO.feature, newestFirst(SSO.history));
    let refused = true;
    server.use(
      handleListFeatureHistory(() => {
        if (refused) {
          refused = false;

          return refusal(503, {
            code: 'UNAVAILABLE',
            detail: 'The history could not be read right now.',
          });
        }

        return HttpResponse.json({ hasMore: false, items: newestFirst(SSO.history) });
      }),
    );
    renderScreen(<FeatureDetailPage featureSlug="single-sign-on" onSearchChange={vi.fn()} search={{}} />);

    const error = await screen.findByTestId('feature-timeline-error');
    expect(error).toHaveTextContent('The history could not be read right now.');
    // The details and the lifecycle are there: the card carries the refusal, not the page.
    expect(field(detailsCard(), 'Slug')).toHaveTextContent('single-sign-on');
    expect(screen.queryByRole('list', { name: 'Timeline' })).not.toBeInTheDocument();

    await userEvent.click(within(error).getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(entries()).toHaveLength(8));
    expect(screen.queryByTestId('feature-timeline-error')).not.toBeInTheDocument();
  });
});

describe('"Load more" under the timeline', () => {
  // 125 entries, the oldest first as they are recorded: a creation, then 124 moves of the target.
  const LONG = buildFeatureRecord({
    by: ADA,
    name: 'Report builder',
    slug: 'report-builder',
    steps: [
      { at: '2025-06-02T09:00:00.000Z', stage: [null, 'PLANNED'] },
      { at: '2025-06-02T09:00:00.000Z', target: [null, aimedAt('GA', '2026-Q1')] },
      ...Array.from({ length: 123 }, (_, index) => ({
        at: new Date(Date.UTC(2025, 5, 3 + index, 9)).toISOString(),
        target: (index % 2 === 0
          ? [aimedAt('GA', '2026-Q1'), aimedAt('GA', '2026-Q2')]
          : [aimedAt('GA', '2026-Q2'), aimedAt('GA', '2026-Q1')]) as [
          ReturnType<typeof aimedAt>,
          ReturnType<typeof aimedAt>,
        ],
      })),
    ],
  });
  const long = () => newestFirst(LONG.history);

  it('is not there when the first page holds the whole history', async () => {
    await renderPage();

    await waitFor(() => expect(entries()).toHaveLength(8));
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('reads the next page with the cursor of the last, keeps the entries read and ends with the creation', async () => {
    const reads = await renderPage(LONG.feature, long(), 50);

    await waitFor(() => expect(entries()).toHaveLength(50));
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(entries()).toHaveLength(100));
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(entries()).toHaveLength(125));

    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(reads).toEqual([
      { cursor: null, limit: '50' },
      { cursor: '50', limit: '50' },
      { cursor: '100', limit: '50' },
    ]);
    expect(entries().at(-1)).toHaveAttribute('data-kind', 'created');
    // Each entry is there once, and the order is the one of the pages.
    const instants = entries().map((entry) => entry.querySelector('time')?.getAttribute('datetime'));
    expect(instants).toEqual(
      long().map((entry) => entry.occurredAt),
    );
  });

  it('reads as disabled, with a spinner, while the next page is on the way, and keeps the focus without asking for another', async () => {
    serveFeature(LONG.feature, long(), 50);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const asked: string[] = [];
    server.use(
      handleFeatureHistory(long(), {
        hold: async (cursor) => {
          if (cursor) {
            asked.push(cursor);
            await gate;
          }
        },
      }),
    );
    renderScreen(<FeatureDetailPage featureSlug="report-builder" onSearchChange={vi.fn()} search={{}} />);
    await waitFor(() => expect(entries()).toHaveLength(50));
    const button = screen.getByRole('button', { name: 'Load more' });

    await userEvent.click(button);

    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'));
    expect(button.querySelector('.animate-spin')).not.toBeNull();
    // It is not disabled for the browser, which would send the focus to the page: Enter and a
    // click find it taken.
    expect(button).not.toHaveAttribute('disabled');
    expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(button);
    expect(entries()).toHaveLength(50);

    release();

    await waitFor(() => expect(entries()).toHaveLength(100));
    expect(asked).toEqual(['50']);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'false');
    expect(button.querySelector('.animate-spin')).toBeNull();
  });

  it('says in a live region how many entries a next page brought and how many there are in all', async () => {
    await renderPage(LONG.feature, long(), 50);
    await waitFor(() => expect(entries()).toHaveLength(50));
    const status = () => within(card('Timeline')).getByRole('status');
    // The first page is read with the page: nothing is said of it.
    expect(status()).toBeEmptyDOMElement();

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() =>
      expect(status()).toHaveTextContent('50 more entries loaded. 100 in all.'),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() =>
      expect(status()).toHaveTextContent('25 more entries loaded. 125 in all.'),
    );
  });

  it('says in the singular that one entry came, when the next page holds one', async () => {
    // 51 entries: a page of 50 and a page of one.
    await renderPage(LONG.feature, long().slice(0, 51), 50);
    await waitFor(() => expect(entries()).toHaveLength(50));

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() =>
      expect(within(card('Timeline')).getByRole('status')).toHaveTextContent(
        '1 more entry loaded. 51 in all.',
      ),
    );
    expect(entries()).toHaveLength(51);
  });

  it('says in French how many entries a next page brought and how many there are in all, in the plural and in the singular', async () => {
    await testI18n.changeLanguage('fr');
    // 101 entries: two pages of 50 and a page of one.
    await renderPage(LONG.feature, long().slice(0, 101), 50);
    const frenchEntries = () =>
      within(screen.getByRole('list', { name: 'Chronologie' })).getAllByRole('listitem');
    const status = () => within(card('Chronologie')).getByRole('status');
    await waitFor(() => expect(frenchEntries()).toHaveLength(50));
    // The first page is read with the page: nothing is said of it.
    expect(status()).toBeEmptyDOMElement();

    await userEvent.click(screen.getByRole('button', { name: 'Charger plus' }));

    await waitFor(() =>
      expect(status()).toHaveTextContent('50 entrées de plus chargées. 100 au total.'),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Charger plus' }));

    await waitFor(() =>
      expect(status()).toHaveTextContent('1 entrée de plus chargée. 101 au total.'),
    );
    expect(frenchEntries()).toHaveLength(101);
  });

  it('takes the focus when the last page is read and "Load more" goes with it, so that the next Tab does not start again from the top of the page', async () => {
    await renderPage(LONG.feature, long(), 50);
    await waitFor(() => expect(entries()).toHaveLength(50));
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(entries()).toHaveLength(100));
    // A button that keeps the focus has nothing to take.
    expect(screen.getByRole('button', { name: 'Load more' })).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(entries()).toHaveLength(125));

    expect(
      screen.queryByRole('button', { name: 'Load more' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Timeline' })).toHaveFocus();
  });

  it('leaves the focus where a person put it while the last page was on the way', async () => {
    serveFeature(LONG.feature, long(), 50);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleFeatureHistory(long(), {
        hold: (cursor) => (cursor === '100' ? gate : undefined),
      }),
    );
    renderScreen(<FeatureDetailPage featureSlug="report-builder" onSearchChange={vi.fn()} search={{}} />);
    await waitFor(() => expect(entries()).toHaveLength(50));
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(entries()).toHaveLength(100));
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    // The person goes on to the page itself while the last page is read.
    const page = screen.getByRole('region', { name: 'Report builder' });
    page.focus();
    release();

    await waitFor(() => expect(entries()).toHaveLength(125));
    expect(page).toHaveFocus();
  });

  it('shows a refusal of the next page under the entries read, which stay, and reads it when asked again', async () => {
    serveFeature(LONG.feature, long(), 50);
    let refused = false;
    server.use(
      handleFeatureHistory(long(), {
        refuse: (cursor) => {
          if (!cursor || refused) {
            return undefined;
          }
          refused = true;

          return refusal(503, {
            code: 'UNAVAILABLE',
            detail: 'The next entries could not be read right now.',
          });
        },
      }),
    );
    renderScreen(<FeatureDetailPage featureSlug="report-builder" onSearchChange={vi.fn()} search={{}} />);
    await waitFor(() => expect(entries()).toHaveLength(50));

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    expect(
      await screen.findByText('The next entries could not be read right now.'),
    ).toBeInTheDocument();
    expect(entries()).toHaveLength(50);
    expect(screen.getByRole('button', { name: 'Load more' })).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() => expect(entries()).toHaveLength(100));
    expect(
      screen.queryByText('The next entries could not be read right now.'),
    ).not.toBeInTheDocument();
  });
});

describe('the page of a Feature, in French', () => {
  it('words each sentence in French, the Release a change came with, the note and the author, with "étape" for a stage and "release" kept', async () => {
    await testI18n.changeLanguage('fr');
    await renderPage();
    await waitFor(() => expect(screen.getAllByRole('listitem').length).toBeGreaterThan(7));

    const list = screen.getByRole('list', { name: 'Chronologie' });
    const items = within(list).getAllByRole('listitem');
    const text = (index: number) =>
      (items[index]?.textContent ?? '').replace(/\s+/g, ' ');
    expect(text(7)).toContain('Créée à l’étape');
    expect(text(7)).toContain('par Ada Lovelace');
    expect(text(6)).toContain('Cible annoncée');
    expect(text(3)).toContain('Passée de l’étape');
    expect(text(3)).toContain('à l’étape');
    expect(text(3)).toContain('avec la release v1.4.0');
    expect(text(3)).toContain('« SAML first, OIDC next. »');
    expect(text(4)).toContain('Cible reportée');
    expect(text(1)).toContain('Cible avancée');
    expect(within(items[3] as HTMLElement).getByText('Bêta')).toHaveAttribute('data-stage', 'BETA');
    expect(screen.getByText('Chronologie', { selector: '[data-slot="card-title"]' })).toBeInTheDocument();
    expect(screen.getByText('Cycle de vie', { selector: '[data-slot="card-title"]' })).toBeInTheDocument();
    expect(field(card('Cycle de vie'), 'Étape')).toHaveTextContent('Depuis le 2 févr. 2026');
  });
});

describe('the switches of the ended links', () => {
  const switchOf = (title: string) =>
    within(card(title)).getByRole('switch', { name: 'Show ended links' });

  it('are what the address says, a card each, and ask the address to change when turned', async () => {
    const user = userEvent.setup();
    const onSearchChange = vi.fn();
    serveFeature(SSO.feature, []);
    renderScreen(
      <FeatureDetailPage
        featureSlug={SSO.feature.slug}
        onSearchChange={onSearchChange}
        search={{ endedFlags: true }}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: SSO.feature.name });

    expect(switchOf('Feature flags')).toBeChecked();
    expect(switchOf('Entitlements')).not.toBeChecked();
    expect(switchOf('Releases')).not.toBeChecked();

    await user.click(switchOf('Entitlements'));
    await user.click(switchOf('Feature flags'));
    await user.click(switchOf('Releases'));

    // Each asks for its own parameter alone, and off is the parameter gone.
    expect(onSearchChange.mock.calls).toEqual([
      [{ endedEntitlements: true }],
      [{ endedFlags: undefined }],
      [{ endedReleases: true }],
    ]);
  });
});
