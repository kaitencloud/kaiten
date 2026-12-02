import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Feature, FeatureWritable } from '@/api-client';
import {
  handleCreateFeature,
  handleGetFeature,
  handleListFeatures,
  handleUpdateFeature,
} from '@/api-client/msw.gen';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import {
  createTestClient,
  renderWithClient,
} from '@/test-fixtures/billing-test-support';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { FeatureFormDialog } from '../form/feature-form-dialog';

/**
 * What the tests of the dialog of a Feature share: the instant the console is at, the
 * Features an organization has, the API that records what the dialog sends, and the ways a
 * person fills the fields in.
 */

/** The instant of the tests: the year and the quarter a target starts from. */
export const NOW = new Date('2026-08-15T10:00:00.000Z');

/** The Features the organization has, whose tags the dialog offers. */
export const FEATURES: Feature[] = [
  buildFeature({
    name: 'CSV export',
    slug: 'csv-export',
    stage: 'GA',
    tags: ['export', 'reporting'],
  }),
  buildFeature({
    name: 'Single sign-on',
    slug: 'single-sign-on',
    stage: 'BETA',
    tags: ['enterprise', 'security'],
  }),
];

/** The Feature the edit tests open the dialog on: at Beta, with tags and a target. */
export const STORED = buildFeature({
  description: 'Dim the console.',
  name: 'Dark mode',
  slug: 'dark-mode',
  stage: 'BETA',
  tags: ['appearance', 'ui'],
  target: { period: '2027-Q1', stage: 'GA' },
});

type Served = {
  /** What the dialog asked to create, in the order it asked. */
  created: FeatureWritable[];
  /** How many times the whole list of Features was asked for. */
  listReads: { count: number };
  /** What the dialog asked to replace the Feature with. */
  updated: FeatureWritable[];
};

/**
 * Serves the Features of the organization, the Feature being edited as the API holds it
 * (`stored.current`, which a test changes to play another tab), and an API that accepts a
 * creation and an update and records what it was given. A test overrides what it wants to
 * refuse with `server.use`.
 */
export function serveApi({
  stored = { current: STORED },
}: { stored?: { current: Feature } } = {}): Served {
  const served: Served = {
    created: [],
    listReads: { count: 0 },
    updated: [],
  };
  server.use(
    handleListFeatures(() => {
      served.listReads.count += 1;

      return HttpResponse.json({ hasMore: false, items: FEATURES });
    }),
    handleGetFeature(() => HttpResponse.json(stored.current)),
    handleCreateFeature(async ({ request }) => {
      const body = (await request.json()) as FeatureWritable;
      served.created.push(body);

      return HttpResponse.json(
        buildFeature({
          name: body.name,
          slug: body.slug,
          stage: body.stage,
          tags: body.tags,
          target: body.target,
          description: body.description,
        }),
        { status: 201 },
      );
    }),
    handleUpdateFeature(async ({ request }) => {
      const body = (await request.json()) as FeatureWritable;
      served.updated.push(body);

      return HttpResponse.json({ ...stored.current, ...body });
    }),
  );

  return served;
}

type RenderOptions = {
  feature?: Feature;
  onOpenChange?: (open: boolean) => void;
  onSuccess?: (feature: Feature) => void;
  /** The scopes of the token; a token that says nothing of them when left out. */
  scopes?: string[];
};

/** Renders the dialog open, in a session with the given scopes, with every action offered by default. */
export function renderDialog({
  feature,
  onOpenChange = vi.fn(),
  onSuccess,
  scopes,
}: RenderOptions = {}) {
  const client = createTestClient();
  client.setQueryData(grantedScopesQueryKey, scopes ?? null);
  const view = renderWithClient(
    <FeatureFormDialog
      feature={feature}
      onOpenChange={onOpenChange}
      onSuccess={onSuccess}
      open
    />,
    client,
  );

  return { ...view, client, onOpenChange };
}

export const nameField = () => screen.getByLabelText(/^Name/);
export const slugField = () => screen.getByLabelText(/^Slug/);
export const descriptionField = () => screen.getByLabelText(/^Description/);
export const tagsField = () => screen.getByRole('combobox', { name: 'Tags' });
export const yearField = () => screen.getByLabelText('Year');

/** The button that sends the form. */
export const sendButton = (name: 'Create Feature' | 'Update Feature') =>
  screen.getByRole('button', { name });

type User = ReturnType<typeof userEvent.setup>;

/** Chooses an option of a select, found by the name of the select. */
export async function choose(
  user: User,
  select: string | RegExp,
  option: string,
) {
  await user.click(await screen.findByRole('combobox', { name: select }));
  await user.click(await screen.findByRole('option', { name: option }));
}

/** Replaces what a field holds with `text`. */
export async function replace(user: User, field: HTMLElement, text: string) {
  await user.clear(field);
  if (text !== '') {
    await user.type(field, text);
  }
}

/** The tags of the chips of the field, in the order they are drawn. */
export const chips = () =>
  screen
    .queryAllByRole('button', { name: /^Remove / })
    .map((button) => button.getAttribute('aria-label')?.replace('Remove ', ''));
