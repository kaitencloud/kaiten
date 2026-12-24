import type {
  Feature,
  FeatureStageChange,
  FeatureStageChangeResult,
  FeatureWritable,
  PageFeature,
  PageFeatureHistoryEntry,
} from '@/api-client';
import { zFeatureStageChangeResult } from '@/api-client/zod.gen';
import { parseContract } from '../contracts/openapi-contract';
import { ArmedProblems, type ArmedBillingProblem } from './armed-problems';
import { BillingProblem } from './billing-problem';
import { ErrorInjector } from './error-injector';
import {
  checkFeatureBody,
  checkStageChangeBody,
} from './feature-catalog-checks';
import {
  decodeFeatureCursor,
  decodeHistoryCursor,
  encodeFeatureCursor,
  encodeHistoryCursor,
  firstPage,
  historyBefore,
} from './feature-catalog-pages';
import { prepareFeature, prepareNote } from './feature-catalog-prepare';
import {
  checkHistoryQuery,
  checkListQuery,
  type FeatureHistoryQuery,
  type FeatureListQuery,
} from './feature-catalog-queries';
import {
  clone,
  comesAfter,
  compact,
  isDeletable,
  namedARelease,
  newestFirst,
  normalizedTags,
  quoted,
  sameList,
  sameTarget,
  stageWarnings,
} from './feature-catalog-rules';
import { FeatureCatalogReleaseOperations } from './feature-catalog-release-operations';
import type {
  FeatureCatalogOperation,
  SerializedFeatureCatalogAppModel,
  StoredFeature,
} from './feature-catalog-types';

export type {
  EntitlementSource,
  FeatureCatalogOperation,
  FeatureCatalogRelease,
  FeatureCatalogSeed,
  FlagSource,
  LinkableEntitlement,
  LinkableFlag,
  ReleaseSource,
  SerializedFeatureCatalogAppModel,
  ZoneSource,
} from './feature-catalog-types';

/**
 * The Features of the organization, as the API of the feature catalogue
 * serves them (`api/internal/modules/features`): a Feature, its stage and its
 * target, and the history that records every change of either, and the links
 * of a Feature to feature flags, to entitlements and to Releases. It answers
 * the sixteen operations, with their statuses, codes and the order in which the
 * handlers check, and a refusal is thrown as a problem document. A write is
 * dated a minute after the last, by the user of the seed. What it holds and
 * how is `FeatureCatalogStore`'s.
 */
export class FeatureCatalogAppModel extends FeatureCatalogReleaseOperations {
  private readonly errors = new ErrorInjector<FeatureCatalogOperation>();
  private problems = new ArmedProblems<FeatureCatalogOperation>();

  static fromSerialized(state: SerializedFeatureCatalogAppModel) {
    const model = new FeatureCatalogAppModel({
      aiDisabled: state.aiDisabled,
      entitlementLinks: state.entitlementLinks,
      entitlements: state.entitlements,
      features: state.features,
      flagLinks: state.flagLinks,
      flags: state.flags,
      grantedInstances: state.grantedInstances,
      history: state.history,
      releaseLinks: state.releaseLinks,
      releases: state.releases,
      user: state.user,
    });
    model.clock = state.clock;
    model.sequence = state.sequence;
    model.errors.restore(state.pendingErrors);
    model.problems = ArmedProblems.from(state.armedProblems);

    return model;
  }

  /**
   * The state as it is stored between two loads of a page. It holds what the
   * model serves, so that it loads again: the Releases are the organization's,
   * whichever model keeps them, and an entry that names one the organization
   * does not have has no id.
   */
  serializeForMsw(): SerializedFeatureCatalogAppModel {
    return {
      aiDisabled: this.aiDisabled,
      armedProblems: this.problems.serialize(),
      clock: this.clock,
      entitlementLinks: clone(this.entitlementLinks),
      entitlements: clone(this.entitlements),
      features: this.features.map((row) => this.present(row)),
      flagLinks: clone(this.flagLinks),
      flags: clone(this.flags),
      grantedInstances: clone(this.grantedInstances),
      history: Object.fromEntries(
        Object.entries(this.history).map(([slug, entries]) => [
          slug,
          entries.map((entry) => this.presentEntry(entry)),
        ]),
      ),
      pendingErrors: this.errors.snapshot(),
      releaseLinks: clone(this.releaseLinks),
      releases: [...clone(this.knownReleases())],
      sequence: this.sequence,
      user: clone(this.user),
    };
  }

  /** Arm the next call to `operation` to fail with this HTTP status. One-shot. */
  setNextError(operation: FeatureCatalogOperation, status: number) {
    this.errors.setNextError(operation, status);
  }

  /**
   * Arm the next call to `operation` to be refused with a problem document: its
   * status, its code and its detail. One-shot, or `times` calls in a row, after
   * `after` calls that go through, to play a race.
   */
  setNextProblem(
    operation: FeatureCatalogOperation,
    problem: ArmedBillingProblem,
  ) {
    this.problems.arm(operation, problem);
  }

  /**
   * Whether a refusal is armed, for this operation or, with none named, for any.
   * It is what a read changes in the model: the countdown of the refusal.
   */
  isArmed(operation?: FeatureCatalogOperation): boolean {
    return [...this.errors.snapshot(), ...this.problems.serialize()].some(
      ([armed]) => operation === undefined || armed === operation,
    );
  }

  /**
   * `GET /features`: newest first, `stage` any of, `tag` all of, a cursor per page. `flag`,
   * `entitlement` and `release` keep the Features live linked to the object that has that slug
   * now: an ended link matches nothing, nor does a Release that only a change of stage names,
   * nor a slug nothing has, which is an empty page.
   */
  listFeatures(query: FeatureListQuery = {}): PageFeature {
    this.begin('listFeatures');
    const { cursor, entitlement, flag, limit, release, stages, tags } =
      checkListQuery(query);
    const after =
      cursor === undefined ? undefined : decodeFeatureCursor(cursor, this.isId);
    const rows = this.features
      .filter(
        (row) =>
          (stages.length === 0 || stages.includes(row.stage)) &&
          tags.every((tag) => row.tags.includes(tag)) &&
          (flag === undefined ||
            this.listedFlagLinks(row.slug, false).some(
              (link) => link.flag.slug === flag,
            )) &&
          (entitlement === undefined ||
            this.listedEntitlementLinks(row.slug, false).some(
              (link) => link.entitlement.slug === entitlement,
            )) &&
          (release === undefined || this.carriesRelease(row.slug, release)),
      )
      .sort(newestFirst)
      .filter((row) => !after || comesAfter(row, after));
    const page = firstPage(rows, limit, encodeFeatureCursor);

    return { ...page, items: page.items.map((row) => this.present(row)) };
  }

  /** `GET /features/{featureSlug}` */
  getFeature(slug: string): Feature {
    this.begin('getFeature');

    return this.present(this.require(slug, 'GetFeature'));
  }

  /**
   * `POST /features`: at the stage the body names, PLANNED when it names none.
   * The history opens with a STAGE entry from none and, when the body sets a
   * target, a TARGET entry from none, both at the instant of the creation.
   */
  createFeature(body: FeatureWritable): Feature {
    this.begin('createFeature');
    const draft = checkFeatureBody(body);
    prepareFeature(draft, 'CreateFeature');
    if (this.find(draft.slug)) {
      throw new BillingProblem(
        409,
        'CreateFeature.SlugConflict',
        `a Feature with slug ${quoted(draft.slug)} already exists`,
      );
    }
    const at = this.tick();
    const stage = draft.stage ?? 'PLANNED';
    const row = compact<StoredFeature>({
      createdAt: at,
      createdBy: clone(this.user),
      description: draft.description,
      id: this.featureId(),
      name: draft.name,
      slug: draft.slug,
      stage,
      stageSince: at,
      tags: normalizedTags(draft.tags ?? []),
      target: clone(draft.target),
      updatedAt: at,
      updatedBy: clone(this.user),
    });
    this.add(row);
    this.recordStage(row.slug, null, stage, at);
    if (row.target) {
      this.recordTarget(row.slug, undefined, row.target, at);
    }

    return this.checked(row);
  }

  /**
   * `PUT /features/{featureSlug}`: replaces the name, the description, the tags
   * and the target, so that what the body omits is cleared. The slug and the
   * stage cannot change, and a body that changes nothing writes nothing: the
   * Feature, its history and its `updatedAt` stay as they are. A change of
   * target is the one change that writes a history entry.
   */
  updateFeature(slug: string, body: FeatureWritable): Feature {
    this.begin('updateFeature');
    const draft = checkFeatureBody(body);
    prepareFeature(draft, 'UpdateFeature');
    const row = this.require(slug, 'UpdateFeature');
    if (draft.slug !== row.slug) {
      throw new BillingProblem(
        422,
        'UpdateFeature.ImmutableSlug',
        "a Feature's slug is immutable",
      );
    }
    if (draft.stage !== undefined && draft.stage !== row.stage) {
      throw new BillingProblem(
        422,
        'UpdateFeature.StageNotSettable',
        `Feature ${quoted(slug)} is ${row.stage}: its stage changes only through changeFeatureStage`,
      );
    }
    const tags = normalizedTags(draft.tags ?? []);
    const detailsChanged =
      draft.name !== row.name ||
      draft.description !== row.description ||
      !sameList(tags, row.tags);
    const targetChanged = !sameTarget(row.target, draft.target);
    if (!detailsChanged && !targetChanged) {
      return this.present(row);
    }
    const at = this.tick();
    const next = compact<StoredFeature>({
      ...row,
      description: draft.description,
      name: draft.name,
      tags,
      target: clone(draft.target),
      updatedAt: at,
      updatedBy: clone(this.user),
    });
    this.replace(row, next);
    if (targetChanged) {
      this.recordTarget(slug, row.target, next.target, at);
    }

    return this.checked(next);
  }

  /**
   * `DELETE /features/{featureSlug}`: the Feature goes with its history, and
   * its slug is free again. One that ever left PLANNED is refused.
   */
  deleteFeature(slug: string) {
    this.begin('deleteFeature');
    const row = this.require(slug, 'DeleteFeature');
    if (!isDeletable(this.entriesOf(slug))) {
      throw new BillingProblem(
        409,
        'DeleteFeature.LeftPlanned',
        `Feature ${quoted(slug)} has left PLANNED: it is history and cannot be deleted; archive it instead by changing its stage to ARCHIVED`,
      );
    }
    this.remove(row);
  }

  /**
   * `POST /features/{featureSlug}/change-stage`: to any other stage, with the
   * Release it came with and a note when given. One STAGE entry records it
   * and dates `stageSince`; the target is left as it is. The warnings are
   * answered once and recorded nowhere. `zonesReadable` says whether the caller
   * may read deployment zones, which its scopes tell the API: a warning names
   * zones only then.
   */
  changeFeatureStage(
    slug: string,
    body: FeatureStageChange,
    { zonesReadable = true }: { zonesReadable?: boolean } = {},
  ): FeatureStageChangeResult {
    this.begin('changeFeatureStage');
    const change = checkStageChangeBody(body);
    prepareNote(change.note);
    const row = this.require(slug, 'ChangeFeatureStage');
    if (row.stage === change.stage) {
      throw new BillingProblem(
        409,
        'ChangeFeatureStage.AlreadyInStage',
        `Feature ${quoted(slug)} is already ${row.stage}`,
      );
    }
    const release =
      change.releaseSlug === undefined
        ? undefined
        : this.releaseNamed(change.releaseSlug, 'ChangeFeatureStage');
    const warnings = stageWarnings(
      change.stage,
      release !== undefined,
      namedARelease(this.entriesOf(slug)),
      change.stage === 'ARCHIVED' ? this.grantedInstanceCount(slug) : 0,
      {
        carriedNow: this.carriesAnyRelease(slug),
        carryingZones:
          change.stage === 'ARCHIVED' ? this.carryingZones(slug) : [],
        zonesReadable,
      },
    );
    const at = this.tick();
    const from = row.stage;
    row.stage = change.stage;
    row.stageSince = at;
    row.updatedAt = at;
    row.updatedBy = clone(this.user);
    this.recordStage(slug, from, change.stage, at, release, change.note);

    return parseContract(
      zFeatureStageChangeResult,
      { feature: this.checked(row), warnings },
      'FeatureCatalogAppModel.changeFeatureStage result',
    );
  }

  /**
   * `GET /features/{featureSlug}/history`: newest first in the order the
   * entries were recorded, whatever their dates. A cursor names the last entry
   * of the page before by its id: one that is no id is refused before the
   * Feature is looked up, one that is not in this Feature's history after.
   */
  listFeatureHistory(
    slug: string,
    query: FeatureHistoryQuery = {},
  ): PageFeatureHistoryEntry {
    this.begin('listFeatureHistory');
    const { cursor, limit } = checkHistoryQuery(query);
    const after =
      cursor === undefined ? undefined : decodeHistoryCursor(cursor, this.isId);
    this.require(slug, 'ListFeatureHistory');
    const rows = historyBefore(this.entriesOf(slug), after);
    const page = firstPage(rows, limit, ({ id }) => encodeHistoryCursor(id));

    return {
      ...page,
      items: page.items.map((entry) => this.presentEntry(entry)),
    };
  }

  /** The arming of a spec, then the call: the first thing every operation does. */
  protected begin(operation: FeatureCatalogOperation) {
    this.errors.consume(operation);
    this.problems.consume(operation);
  }
}
