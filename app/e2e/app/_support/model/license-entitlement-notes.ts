import type {
  Entitlement,
  ErrorDetail,
  License,
  LicenseEntitlementNote,
  LicenseEntitlementNoteChanges,
} from '@/api-client';
import { LicenseProblem } from './license-problem';

/** A note as a seed states it: the cell and what it says. */
export type SeedEntitlementNote = {
  entitlementSlug: string;
  note: string;
  toDecide: boolean;
};

/** The notes of every version, by version slug, as `serialize` writes them. */
export type SerializedEntitlementNotes = Record<
  string,
  LicenseEntitlementNote[]
>;

/** What the notes read of the licence model around them. */
export type NoteBookHost = {
  entitlements: () => Entitlement[];
  findLicense: (slug: string) => License;
  hasGrant: (slug: string, entitlementSlug: string) => boolean;
  nextTimestamp: () => string;
};

/** Who writes in the mocks: one session, always the same person. */
const AUTHOR = { id: 'user-1', name: 'Ada Admin' };

const entryAt = (index: number, field: string) =>
  `body.entries[${index}].${field}`;

/**
 * The notes beside a version's grants, as the Core API keeps them: one per
 * version and entitlement, a text and a "to decide" mark, written by a list of
 * entries that each replace their cell's note, with the API's refusals. A
 * mark is a draft's, never on a granted or combined cell; a new grant clears
 * it; a version with a cell to decide is not published; a version deleted
 * takes its notes with it.
 */
export class LicenseNoteBook {
  private readonly notes: Map<string, LicenseEntitlementNote[]>;

  constructor(
    private readonly host: NoteBookHost,
    seed:
      | Record<string, SeedEntitlementNote[]>
      | SerializedEntitlementNotes = {},
  ) {
    this.notes = new Map(
      Object.entries(seed).map(([slug, notes]) => [
        slug,
        notes.map((note) =>
          'createdAt' in note
            ? (note as LicenseEntitlementNote)
            : this.stamp(note, undefined),
        ),
      ]),
    );
  }

  serialize(): SerializedEntitlementNotes {
    return structuredClone(Object.fromEntries(this.notes));
  }

  /** GET /licenses/{slug}/entitlement-notes, by entitlement slug. */
  list(slug: string): LicenseEntitlementNote[] {
    this.host.findLicense(slug);
    return structuredClone(
      [...(this.notes.get(slug) ?? [])].sort((a, b) =>
        a.entitlementSlug.localeCompare(b.entitlementSlug),
      ),
    );
  }

  /** The entitlements of a version still to decide: what holds its publication. */
  toDecide(slug: string): string[] {
    return this.list(slug)
      .filter((note) => note.toDecide)
      .map((note) => note.entitlementSlug);
  }

  /** PUT /licenses/{slug}/entitlement-notes: all of it, or nothing. */
  update(slug: string, { entries }: LicenseEntitlementNoteChanges) {
    const license = this.host.findLicense(slug);
    this.refuseUnknownOrRepeated(entries);
    const marks = entries.flatMap((entry, index) =>
      entry.toDecide ? [{ entry, index }] : [],
    );
    if (marks.length > 0 && license.lifecycleState !== 'DRAFT') {
      throw new LicenseProblem(
        422,
        'UpdateLicenseEntitlementNotes.ToDecideOnDraftOnly',
        `License "${slug}" is ${license.lifecycleState}: only a draft has cells to decide`,
      );
    }
    const combined: ErrorDetail[] = marks.flatMap(({ entry, index }) =>
      this.host
        .entitlements()
        .some(
          (item) =>
            item.slug === entry.entitlementSlug &&
            item.usageSource === 'COMBINED_USAGE',
        )
        ? [
            {
              location: entryAt(index, 'toDecide'),
              message:
                'a combined entitlement is never granted, so it has nothing to decide',
              value: entry.entitlementSlug,
            },
          ]
        : [],
    );
    if (combined.length > 0) {
      throw new LicenseProblem(
        422,
        'UpdateLicenseEntitlementNotes.EntitlementIsCombined',
        'a combined entitlement is never granted, so it cannot be marked to decide',
        combined,
      );
    }
    const granted: ErrorDetail[] = marks.flatMap(({ entry, index }) =>
      this.host.hasGrant(slug, entry.entitlementSlug)
        ? [
            {
              location: entryAt(index, 'toDecide'),
              message: 'the version grants this entitlement',
              value: entry.entitlementSlug,
            },
          ]
        : [],
    );
    if (granted.length > 0) {
      throw new LicenseProblem(
        409,
        'UpdateLicenseEntitlementNotes.EntitlementGranted',
        `License "${slug}" grants an entitlement marked to decide`,
        granted,
      );
    }
    for (const entry of entries) this.write(slug, entry);
    return this.list(slug);
  }

  /** A grant made decides its cell: its mark goes, and a mark alone with it. */
  clearMark(slug: string, entitlementSlug: string) {
    const current = this.find(slug, entitlementSlug);
    if (!current?.toDecide) return;
    this.write(slug, { entitlementSlug, note: current.note, toDecide: false });
  }

  /** A version deleted takes its notes with it. */
  forget(slug: string) {
    this.notes.delete(slug);
  }

  private refuseUnknownOrRepeated(
    entries: LicenseEntitlementNoteChanges['entries'],
  ) {
    const known = new Set(this.host.entitlements().map((item) => item.slug));
    const seen = new Set<string>();
    entries.forEach((entry, index) => {
      if (!known.has(entry.entitlementSlug)) {
        throw new LicenseProblem(
          404,
          'UpdateLicenseEntitlementNotes.EntitlementNotFound',
          `entitlement "${entry.entitlementSlug}" not found`,
        );
      }
      if (seen.has(entry.entitlementSlug)) {
        throw new LicenseProblem(
          422,
          'UpdateLicenseEntitlementNotes.DuplicateEntitlement',
          'an entitlement is listed more than once: list each one once',
          [
            {
              location: entryAt(index, 'entitlementSlug'),
              message: 'this entitlement is already listed',
              value: entry.entitlementSlug,
            },
          ],
        );
      }
      seen.add(entry.entitlementSlug);
    });
  }

  private find(slug: string, entitlementSlug: string) {
    return this.notes
      .get(slug)
      ?.find((note) => note.entitlementSlug === entitlementSlug);
  }

  /** One cell replaced; an unchanged one keeps its times, as the API does. */
  private write(slug: string, entry: SeedEntitlementNote) {
    const others = (this.notes.get(slug) ?? []).filter(
      (note) => note.entitlementSlug !== entry.entitlementSlug,
    );
    const current = this.find(slug, entry.entitlementSlug);
    if (entry.note === '' && !entry.toDecide) {
      this.notes.set(slug, others);
      return;
    }
    if (current?.note === entry.note && current.toDecide === entry.toDecide) {
      return;
    }
    this.notes.set(slug, [...others, this.stamp(entry, current)]);
  }

  private stamp(
    entry: SeedEntitlementNote,
    current: LicenseEntitlementNote | undefined,
  ): LicenseEntitlementNote {
    const now = this.host.nextTimestamp();
    return {
      createdAt: current?.createdAt ?? now,
      createdBy: current?.createdBy ?? AUTHOR,
      entitlementSlug: entry.entitlementSlug,
      note: entry.note,
      toDecide: entry.toDecide,
      updatedAt: now,
      updatedBy: AUTHOR,
    };
  }
}
