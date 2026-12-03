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
  /** Whether AI usage is on for the organization, as the API's policy says. */
  aiEnabled: () => boolean;
  /** Every entitlement of the organization, AI credits included whatever the policy. */
  entitlements: () => Entitlement[];
  /** A version, or the 404 of the operation `code` names for an unknown one. */
  findLicense: (slug: string, code: string) => License;
  hasGrant: (slug: string, entitlementSlug: string) => boolean;
  nextTimestamp: () => string;
};

/** The most entries one write lists: the contract's `maxItems`. */
const MAX_ENTRIES = 500;
/** The longest note, in characters as sent: the contract's `maxLength`. */
const MAX_NOTE_LENGTH = 500;

/** Who writes in the mocks: one session, always the same person. */
const AUTHOR = { id: 'user-1', name: 'Ada Admin' };

const NOT_FOUND_ON_UPDATE = 'UpdateLicenseEntitlementNotes.LicenseNotFound';

const entryAt = (index: number, field: string) =>
  `body.entries[${index}].${field}`;

/**
 * What the contract refuses before the operation runs, as the API's request
 * validation answers it: 422, the generic code, every failing member listed,
 * in the validator's words. A note longer than 500 characters as sent (the API
 * trims it only afterwards), and a write of more than 500 entries.
 */
function refuseOffContract(entries: LicenseEntitlementNoteChanges['entries']) {
  const failing: ErrorDetail[] = [
    ...(entries.length > MAX_ENTRIES
      ? [
          {
            location: 'body.entries',
            message: `expected array length <= ${MAX_ENTRIES}`,
            value: entries,
          },
        ]
      : []),
    ...entries.flatMap((entry, index) =>
      Array.from(entry.note).length > MAX_NOTE_LENGTH
        ? [
            {
              location: entryAt(index, 'note'),
              message: `expected length <= ${MAX_NOTE_LENGTH}`,
              value: entry.note,
            },
          ]
        : [],
    ),
  ];
  if (failing.length > 0) {
    throw new LicenseProblem(
      422,
      'UNPROCESSABLE',
      'validation failed',
      failing,
    );
  }
}

/** Every repeat of an entitlement already listed, in one refusal, first of all. */
function refuseRepeated(entries: LicenseEntitlementNoteChanges['entries']) {
  const seen = new Set<string>();
  const repeats: ErrorDetail[] = entries.flatMap((entry, index) => {
    if (!seen.has(entry.entitlementSlug)) {
      seen.add(entry.entitlementSlug);
      return [];
    }
    return [
      {
        location: entryAt(index, 'entitlementSlug'),
        message: 'this entitlement is already listed',
        value: entry.entitlementSlug,
      },
    ];
  });
  if (repeats.length > 0) {
    throw new LicenseProblem(
      422,
      'UpdateLicenseEntitlementNotes.DuplicateEntitlement',
      'an entitlement is listed more than once: list each one once',
      repeats,
    );
  }
}

/** Every note holding a NUL character, in one refusal. */
function refuseNulCharacters(
  entries: LicenseEntitlementNoteChanges['entries'],
) {
  const holding: ErrorDetail[] = entries.flatMap((entry, index) =>
    entry.note.includes('\u0000')
      ? [
          {
            location: entryAt(index, 'note'),
            message: 'a note cannot hold a NUL character (U+0000)',
            value: entry.entitlementSlug,
          },
        ]
      : [],
  );
  if (holding.length > 0) {
    throw new LicenseProblem(
      422,
      'UpdateLicenseEntitlementNotes.NulCharacterInNote',
      'a note holds a NUL character (U+0000): remove it',
      holding,
    );
  }
}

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

  /**
   * GET /licenses/{slug}/entitlement-notes, by entitlement slug. While AI is
   * off for the organization, the notes of an AI credit entitlement are hidden.
   */
  list(
    slug: string,
    notFoundCode = 'GetLicenseEntitlementNotes.LicenseNotFound',
  ): LicenseEntitlementNote[] {
    this.host.findLicense(slug, notFoundCode);
    const hidden = this.host.aiEnabled() ? new Set() : this.aiSlugs();
    return structuredClone(
      (this.notes.get(slug) ?? [])
        .filter((note) => !hidden.has(note.entitlementSlug))
        .sort((a, b) => a.entitlementSlug.localeCompare(b.entitlementSlug)),
    );
  }

  /**
   * The entitlements of a version still to decide: what holds its
   * publication. Every mark counts, an AI credit entitlement's too.
   */
  toDecide(slug: string): string[] {
    return (this.notes.get(slug) ?? [])
      .filter((note) => note.toDecide)
      .map((note) => note.entitlementSlug)
      .sort((a, b) => a.localeCompare(b));
  }

  /**
   * Whether the version marks an AI credit entitlement to decide: while AI is
   * off, its publication is refused as AI is, before the cells to decide.
   */
  hasAiMark(slug: string): boolean {
    const ai = this.aiSlugs();
    return this.toDecide(slug).some((entitlement) => ai.has(entitlement));
  }

  /** PUT /licenses/{slug}/entitlement-notes: all of it, or nothing. */
  update(slug: string, changes: LicenseEntitlementNoteChanges) {
    refuseOffContract(changes.entries);
    refuseRepeated(changes.entries);
    refuseNulCharacters(changes.entries);
    // Stored trimmed, as String.prototype.trim trims.
    const entries = changes.entries.map((entry) => ({
      ...entry,
      note: entry.note.trim(),
    }));
    const license = this.host.findLicense(slug, NOT_FOUND_ON_UPDATE);
    this.refuseUnknown(entries);
    this.refuseAi(entries);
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
    return this.list(slug, NOT_FOUND_ON_UPDATE);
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

  /** Every entitlement the organization does not have, in one refusal. */
  private refuseUnknown(entries: LicenseEntitlementNoteChanges['entries']) {
    const known = new Set(this.host.entitlements().map((item) => item.slug));
    const unknown: ErrorDetail[] = entries.flatMap((entry, index) =>
      known.has(entry.entitlementSlug)
        ? []
        : [
            {
              location: entryAt(index, 'entitlementSlug'),
              message: 'no entitlement has this slug',
              value: entry.entitlementSlug,
            },
          ],
    );
    if (unknown.length > 0) {
      throw new LicenseProblem(
        404,
        'UpdateLicenseEntitlementNotes.EntitlementNotFound',
        'an entitlement listed does not exist: list only entitlements of the organization',
        unknown,
      );
    }
  }

  /**
   * While AI is off, an entry naming an AI credit entitlement is refused as the
   * policy refuses it everywhere else, naming nothing hidden.
   */
  private refuseAi(entries: LicenseEntitlementNoteChanges['entries']) {
    if (this.host.aiEnabled()) return;
    const ai = this.aiSlugs();
    if (entries.some((entry) => ai.has(entry.entitlementSlug))) {
      throw new LicenseProblem(
        403,
        'AIUsage.Disabled',
        'AI usage is disabled for this organization',
      );
    }
  }

  private aiSlugs() {
    return new Set(
      this.host
        .entitlements()
        .filter((item) => item.type === 'NUMBER_AI_CREDIT')
        .map((item) => item.slug),
    );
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
