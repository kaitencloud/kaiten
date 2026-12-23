import { screen } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type {
  Feature,
  FeatureStageChange,
  FeatureStageChangeResult,
  FeatureWarning,
} from '@/api-client';
import {
  handleChangeFeatureStage,
  handleGetFeature,
  handleListReleases,
} from '@/api-client/msw.gen';
import { renderWithClient } from '@/test-fixtures/billing-test-support';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { GA_WITHOUT_CARRIER } from '../../../../../e2e/app/_support/model/feature-catalog-rules';
import { FeatureStageDialog } from '../stage/feature-stage-dialog';
import { createClientWithScopes } from './feature-catalog-test-support';

/**
 * What the tests of the dialog of a change of stage share: the Feature it moves, the Releases
 * the organization has, the API that records what the dialog sends and answers it, and the
 * controls a person uses.
 */

/** The Feature the tests move: at Beta, which has left Planned, so it cannot be deleted. */
export const DARK_MODE = buildFeature({
  name: 'Dark mode',
  slug: 'dark-mode',
  stage: 'BETA',
});

/** What the list of Releases answers for one: the members a change of stage reads. */
export type ReleaseRow = { id: string; slug?: string; version: string };

/** The Releases of the organization: the last one has no slug, so it cannot be named. */
export const RELEASES: ReleaseRow[] = [
  { id: 'release-1-4-0', slug: 'release-1-4-0', version: 'v1.4.0' },
  { id: 'release-1-3-0', slug: 'release-1-3-0', version: 'v1.3.0' },
  { id: 'release-draft', version: 'v2.0.0-draft' },
];

// The warning the API raises for a move to GA with nothing to say where the Feature is carried,
// as the mock raises it.
export { GA_WITHOUT_CARRIER };

export type StageRequest = { body: FeatureStageChange; slug: string };

type Served = {
  /** What the dialog asked for, in the order it asked. */
  changes: StageRequest[];
  /** How many times the Releases were asked for. */
  releaseReads: { count: number };
};

/**
 * Serves the Releases, and a change of stage that moves the Feature to the stage it is asked
 * for and answers `warnings`, recording what it was asked. A test overrides what it wants to
 * refuse with `server.use`.
 */
export function serveStageApi({
  feature = DARK_MODE,
  releases = RELEASES,
  warnings = [],
}: {
  feature?: Feature;
  releases?: ReleaseRow[];
  warnings?: FeatureWarning[];
} = {}): Served {
  const served: Served = { changes: [], releaseReads: { count: 0 } };
  server.use(
    handleListReleases(() => {
      served.releaseReads.count += 1;

      return HttpResponse.json({ hasMore: false, items: releases });
    }),
    handleChangeFeatureStage(async ({ params, request }) => {
      const body = (await request.json()) as FeatureStageChange;
      served.changes.push({ body, slug: String(params.featureSlug) });
      const result: FeatureStageChangeResult = {
        feature: { ...feature, deletable: false, stage: body.stage },
        warnings,
      };

      return HttpResponse.json(result);
    }),
    handleGetFeature(() => HttpResponse.json(feature)),
  );

  return served;
}

type RenderOptions = {
  feature?: Feature;
  initialStage?: Feature['stage'];
  onOpenChange?: (open: boolean) => void;
  /** The scopes of the token; a token that says nothing of them when left out. */
  scopes?: string[];
};

/** Renders the dialog open, in a session with the given scopes, with every action offered by default. */
export function renderStageDialog({
  feature = DARK_MODE,
  initialStage,
  onOpenChange = vi.fn(),
  scopes,
}: RenderOptions = {}) {
  const client = createClientWithScopes(scopes);
  const view = renderWithClient(
    <FeatureStageDialog
      feature={feature}
      initialStage={initialStage}
      onOpenChange={onOpenChange}
      open
    />,
    client,
  );

  return { ...view, client, onOpenChange };
}

/** One of the six choices of stage, found by the name of the stage. */
export const stageChoice = (name: string) =>
  screen.getByRole('button', { name: stageNamed(name) });

/**
 * The name of the choice of a stage: a choice is named by all it shows, its stage first and,
 * for the stage the Feature is at, the words that say so after it ("Beta", "BetaCurrent
 * stage" where the spans are not spaced). No lowercase letter follows the stage.
 */
export const stageNamed = (stage: string) =>
  new RegExp(
    `^${stage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{Ll})`,
    'u',
  );

/** The button that sends the change. */
export const saveButton = () =>
  screen.getByRole('button', { name: 'Change stage' });

/** The Release field once the Releases are read: a combobox button named by the field and what it holds. */
export const releaseField = (holds = 'None') =>
  screen.findByRole('button', { name: `Release ${holds}` });

export const noteField = () => screen.getByLabelText('Note');
