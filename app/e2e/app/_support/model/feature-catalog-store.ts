import type {
  Feature,
  FeatureHistoryEntry,
  FeatureTarget,
  User,
} from '@/api-client';
import { zFeature, zUser } from '@/api-client/zod.gen';
import { parseContract } from '../contracts/openapi-contract';
import { BillingProblem } from './billing-problem';
import { isIdentifier, type IsId } from './feature-catalog-pages';
import {
  clone,
  compact,
  isDeletable,
  newestFirst,
  quoted,
} from './feature-catalog-rules';
import { normalizeSeed, startOf, zSeedEntry } from './feature-catalog-seed';
import type {
  FeatureCatalogRelease,
  FeatureCatalogSeed,
  FeatureStage,
  ReleaseSource,
  StoredFeature,
} from './feature-catalog-types';

const DEFAULT_ACTOR: User = { id: 'user-e2e', name: 'E2E Tester' };
/** What a write moves the clock on by: a minute, so that no two writes share an instant. */
const TICK_MS = 60_000;

/**
 * What the model holds, as the database holds it, and how it is read and
 * written: the Features, their history, the Releases and the user and the
 * clock a write is made under. A Feature's `deletable` is not kept but read
 * from its history (no entry ever moved it to a stage other than PLANNED), and
 * a Release an entry names is copied into it, so that it outlives the Release.
 * The operations of the API are the model's own, over what is here.
 */
export class FeatureCatalogStore {
  protected clock: number;
  protected features: StoredFeature[];
  protected history: Record<string, FeatureHistoryEntry[]>;
  protected releases: FeatureCatalogRelease[];
  protected sequence: number;
  protected readonly user: User;
  private entryCounter = 0;
  private readonly issuedIds: Set<string>;
  private releaseSource: ReleaseSource | undefined;

  constructor(seed: FeatureCatalogSeed = {}) {
    this.user = clone(
      parseContract(
        zUser,
        seed.user ?? DEFAULT_ACTOR,
        'FeatureCatalogAppModel seed.user',
      ),
    );
    const world = normalizeSeed(seed, this.user);
    this.features = world.features;
    this.history = world.history;
    this.releases = world.releases;
    this.issuedIds = new Set([
      ...world.features.map(({ id }) => id),
      ...Object.values(world.history).flatMap((entries) =>
        entries.map(({ id }) => id),
      ),
    ]);
    this.sequence = world.features.length + 1;
    this.clock = startOf(seed.clock, world);
  }

  /**
   * Whether a cursor's id is one the API reads, as the ids of the Features and
   * of the entries the model has held are, the ones it deleted included: a
   * cursor may name a row that is gone.
   */
  protected readonly isId: IsId = (value): value is string =>
    isIdentifier(value, this.issuedIds);

  /**
   * Where the Releases are when the page serves them too: the Releases of the
   * organization are one table, so a Release created or deleted there is the
   * one a change of stage may name, or cannot name, here. Without a source
   * the model's own Releases are the organization's.
   */
  linkReleases(source: ReleaseSource) {
    this.releaseSource = source;
  }

  /** The instant the world is at: what the last write was dated with. */
  now(): string {
    return new Date(this.clock).toISOString();
  }

  /** Deletes one of the model's own Releases, as `releaseDeleted` says what that does. */
  deleteRelease(slug: string) {
    const release = this.releases.find((candidate) => candidate.slug === slug);
    if (!release) {
      throw new Error(
        `FeatureCatalogAppModel knows no Release ${quoted(slug)}`,
      );
    }
    this.releaseDeleted(release);
  }

  /**
   * A Release the organization deleted, its own or one of the model that serves
   * the Releases: no write can name it any more, and the entries that did keep
   * its slug and its version, and lose its id. Call it once the deletion was
   * accepted: a refused one changes nothing.
   */
  releaseDeleted(release: FeatureCatalogRelease) {
    this.releases = this.releases.filter(({ id }) => id !== release.id);
    for (const entry of Object.values(this.history).flat()) {
      for (const named of [entry.stage?.release, entry.carried?.release]) {
        if (named?.id === release.id) {
          named.id = null;
        }
      }
    }
  }

  /** A Release created elsewhere, which a change of stage or a link may name. */
  addRelease(release: FeatureCatalogRelease) {
    if (this.releases.some((known) => known.slug === release.slug)) {
      throw new Error(
        `FeatureCatalogAppModel knows the Release ${quoted(release.slug)} already`,
      );
    }
    this.releases.push(clone(release));
  }

  /**
   * Everything the model holds, as the API serves it and newest first like its
   * lists, for a spec that asserts what a flow left. It arms nothing and
   * consumes nothing.
   */
  snapshot(): {
    features: Feature[];
    history: Record<string, FeatureHistoryEntry[]>;
    releases: FeatureCatalogRelease[];
  } {
    return {
      features: [...this.features]
        .sort(newestFirst)
        .map((row) => this.present(row)),
      history: Object.fromEntries(
        Object.entries(clone(this.history)).map(([slug, entries]) => [
          slug,
          entries.reverse(),
        ]),
      ),
      releases: clone(this.releases),
    };
  }

  /** What a write moves the clock on to: its own instant. */
  protected tick(): string {
    this.clock += TICK_MS;

    return new Date(this.clock).toISOString();
  }

  protected find(slug: string): StoredFeature | undefined {
    return this.features.find((row) => row.slug === slug);
  }

  /** The Feature of this slug, or `<operation>.NotFound`. */
  protected require(slug: string, operation: string): StoredFeature {
    const row = this.find(slug);
    if (!row) {
      throw new BillingProblem(
        404,
        `${operation}.NotFound`,
        `Feature ${quoted(slug)} not found`,
      );
    }

    return row;
  }

  /** The Release of this slug a write names, or `<operation>.ReleaseNotFound`. */
  protected releaseNamed(
    slug: string,
    operation: string,
  ): FeatureCatalogRelease {
    const release = this.knownReleases().find((known) => known.slug === slug);
    if (!release) {
      throw new BillingProblem(
        404,
        `${operation}.ReleaseNotFound`,
        `Release ${quoted(slug)} not found`,
      );
    }

    return release;
  }

  protected knownReleases(): ReadonlyArray<FeatureCatalogRelease> {
    return this.releaseSource
      ? this.releaseSource().flatMap(({ id, slug, version }) =>
          slug ? [{ id, slug, version }] : [],
        )
      : this.releases;
  }

  /**
   * An entry as it is served: a Release that is gone is named by the slug and
   * the version the entry copied, and has a null id.
   */
  protected presentEntry(entry: FeatureHistoryEntry): FeatureHistoryEntry {
    const copy = clone(entry);
    for (const release of [copy.stage?.release, copy.carried?.release]) {
      if (
        release?.id &&
        this.releaseSource &&
        !this.releaseSource().some(({ id }) => id === release.id)
      ) {
        release.id = null;
      }
    }

    return copy;
  }

  /** The entries of a Feature in the order they were recorded. */
  protected entriesOf(slug: string): FeatureHistoryEntry[] {
    return this.history[slug] ?? [];
  }

  protected present(row: StoredFeature): Feature {
    return clone({
      ...row,
      deletable: isDeletable(this.entriesOf(row.slug)),
    });
  }

  /** A Feature as it is served after a write, held to the contract. */
  protected checked(row: StoredFeature): Feature {
    return parseContract(
      zFeature,
      this.present(row),
      `FeatureCatalogAppModel result for ${row.slug}`,
    );
  }

  /** A Feature that is new, with a history that is empty until its creation is recorded. */
  protected add(row: StoredFeature) {
    this.features.push(row);
    this.history[row.slug] = [];
  }

  protected replace(row: StoredFeature, next: StoredFeature) {
    this.features = this.features.map((stored) =>
      stored === row ? next : stored,
    );
  }

  /** A Feature gone with its history. */
  protected remove(row: StoredFeature) {
    delete this.history[row.slug];
    this.features = this.features.filter((stored) => stored !== row);
  }

  protected featureId(): string {
    for (;;) {
      const id = `feature-${this.sequence}`;
      this.sequence += 1;
      if (!this.issuedIds.has(id)) {
        this.issuedIds.add(id);

        return id;
      }
    }
  }

  /** Records a change of stage, from none on the entry that creates a Feature. */
  protected recordStage(
    slug: string,
    from: FeatureStage | null,
    to: FeatureStage,
    at: string,
    release?: FeatureCatalogRelease,
    note?: string,
  ) {
    this.append(
      slug,
      compact<FeatureHistoryEntry>({
        by: clone(this.user),
        id: this.entryId(),
        kind: 'STAGE',
        note,
        occurredAt: at,
        stage: {
          from,
          ...(release
            ? {
                release: {
                  id: release.id,
                  slug: release.slug,
                  version: release.version,
                },
              }
            : {}),
          to,
        },
      }),
    );
  }

  /** Records a change of target: from none is a target set, to none a target removed. */
  protected recordTarget(
    slug: string,
    from: FeatureTarget | undefined,
    to: FeatureTarget | undefined,
    at: string,
  ) {
    this.append(slug, {
      by: clone(this.user),
      id: this.entryId(),
      kind: 'TARGET',
      occurredAt: at,
      target: { from: clone(from) ?? null, to: clone(to) ?? null },
    });
  }

  protected entryId(): string {
    for (;;) {
      this.entryCounter += 1;
      const id = `feature-history-${this.entryCounter}`;
      if (!this.issuedIds.has(id)) {
        this.issuedIds.add(id);

        return id;
      }
    }
  }

  /** Appends an entry to a Feature's history, held to the contract. */
  protected append(slug: string, entry: FeatureHistoryEntry) {
    const entries = this.history[slug];
    if (!entries) {
      throw new Error(
        `FeatureCatalogAppModel has no history for ${quoted(slug)}`,
      );
    }
    entries.push(
      parseContract(
        zSeedEntry,
        entry,
        `FeatureCatalogAppModel history entry of ${slug}`,
      ),
    );
  }
}
