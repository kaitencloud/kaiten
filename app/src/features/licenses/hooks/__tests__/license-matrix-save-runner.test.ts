import { describe, expect, it, vi } from 'vite-plus/test';
import type { License, LicenseWritable } from '@/api-client';
import type { MatrixGrant } from '../../queries/license-matrix-query-options';
import {
  createLicenseMatrixBufferStore,
  selectMatrixEditCount,
  selectMatrixEdits,
  selectMatrixNoteEdits,
} from '../../store';
import type {
  MatrixNote,
  MatrixNoteEntry,
} from '../../utils/license-matrix-notes.utils';
import {
  grantMapOf,
  type MatrixGrantOp,
} from '../../utils/license-matrix-grants.utils';
import {
  planMatrixSave,
  touchedColumns,
  type MatrixVersionState,
  versionsToRead,
} from '../../utils/license-matrix-save.utils';
import {
  catalogue,
  falseGrant,
  grant,
  included,
  license,
  limit,
  notIncluded,
} from '../../utils/__tests__/license-matrix-save.fixtures';
import {
  findCopyConflicts,
  findNoteConflicts,
} from '../../utils/license-matrix-conflicts.utils';
import {
  MatrixVersionNotDraftError,
  runMatrixSave,
} from '../license-matrix-save-runner';
import { matrixBaseCopy } from '../matrix-base-copy';

/**
 * A server of licences in memory: what the runner creates and writes, with
 * one write armed to fail. Like the API, it takes a grant on a published
 * version; unlike it, it records that write apart and fails it, so that a
 * test would see the runner write where the matrix never does.
 */
function createServer() {
  const licenses = new Map<string, License>([
    ['pro', license('pro', '1', 'PUBLISHED')],
  ]);
  const grants = new Map<string, Map<string, MatrixGrant>>([
    [
      'pro',
      new Map([
        ['seats', grant('seats', limit(50))],
        ['sso', grant('sso', included)],
      ]),
    ],
  ]);
  const created: LicenseWritable[] = [];
  const written: string[] = [];
  const notes = new Map<string, Map<string, MatrixNote>>();
  const onPublished: string[] = [];
  let failOnWrite: number | undefined;
  let failNotes = false;
  let beforeWrite: (() => void) | undefined;
  const notesOf = (slug: string) => {
    const held = notes.get(slug) ?? new Map<string, MatrixNote>();
    notes.set(slug, held);
    return held;
  };

  return {
    created,
    /** Writes the runner sent to a version that was not a draft. */
    onPublished,
    /** Publishes a version, as its licence page in another tab would. */
    publish: (slug: string) => {
      licenses.set(slug, { ...licenses.get(slug)!, lifecycleState: 'PUBLISHED' });
    },
    /** Runs once, as the next grant write arrives: what the person does meanwhile. */
    meanwhile: (action: () => void) => {
      beforeWrite = action;
    },
    isDraft: async (slug: string) =>
      licenses.get(slug)?.lifecycleState === 'DRAFT',
    /** Puts a version on the server, as another tab would have. */
    seed: (slug: string, state: License, cells: MatrixGrant[]) => {
      licenses.set(slug, state);
      grants.set(slug, new Map(cells.map((cell) => [cell.entitlementSlug, cell])));
    },
    failNext: (count: number) => {
      failOnWrite = written.length + count;
    },
    /** The next write of notes is refused. */
    failNotes: () => {
      failNotes = true;
    },
    seedNotes: (slug: string, cells: Record<string, MatrixNote>) => {
      notes.set(slug, new Map(Object.entries(cells)));
    },
    read: (slug: string): MatrixVersionState => ({
      grants: grantMapOf([...(grants.get(slug)?.values() ?? [])]),
      license: licenses.get(slug)!,
      notes: new Map(notesOf(slug)),
    }),
    /** As the API: a mark on a draft only, never on a granted cell. */
    writeNotes: async (slug: string, entries: MatrixNoteEntry[]) => {
      if (failNotes) {
        failNotes = false;
        throw new Error('notes refused');
      }
      for (const entry of entries) {
        if (!entry.toDecide) continue;
        if (licenses.get(slug)?.lifecycleState !== 'DRAFT') {
          throw new Error('ToDecideOnDraftOnly');
        }
        if (grants.get(slug)?.has(entry.entitlementSlug)) {
          throw new Error('EntitlementGranted');
        }
      }
      written.push(
        `notes ${slug} ${entries.map((entry) => entry.entitlementSlug).join(',')}`,
      );
      const held = notesOf(slug);
      for (const { entitlementSlug, ...note } of entries) {
        if (note.note === '' && !note.toDecide) held.delete(entitlementSlug);
        else held.set(entitlementSlug, note);
      }
    },
    createLicense: async (body: LicenseWritable) => {
      created.push(body);
      const slug = `pro-v${licenses.size + 1}`;
      const draft = { ...license(slug, String(licenses.size + 1), 'DRAFT') };
      licenses.set(slug, draft);
      grants.set(slug, new Map());
      return { ...draft, slug };
    },
    writeGrant: async (slug: string, op: MatrixGrantOp) => {
      const action = beforeWrite;
      beforeWrite = undefined;
      action?.();
      if (licenses.get(slug)?.lifecycleState !== 'DRAFT') {
        onPublished.push(`${op.kind} ${slug} ${op.entitlementSlug}`);
        throw new Error(`written on ${slug}, which is not a draft`);
      }
      if (failOnWrite !== undefined && written.length + 1 === failOnWrite) {
        failOnWrite = undefined;
        throw new Error('refused');
      }
      written.push(`${op.kind} ${slug} ${op.entitlementSlug}`);
      const cells = grants.get(slug)!;
      if (op.kind === 'remove') cells.delete(op.entitlementSlug);
      else cells.set(op.entitlementSlug, op.grant);
      // A grant made clears its cell's mark, as the API does.
      const note = notesOf(slug).get(op.entitlementSlug);
      if (op.kind === 'add' && note?.toDecide) {
        if (note.note === '') notesOf(slug).delete(op.entitlementSlug);
        else notesOf(slug).set(op.entitlementSlug, { ...note, toDecide: false });
      }
    },
    written,
  };
}

type Server = ReturnType<typeof createServer>;

/**
 * What a save does: read the touched versions again, plan, run. `afterRead`
 * happens between the read and the first write.
 */
async function save(
  server: Server,
  buffer: ReturnType<typeof createLicenseMatrixBufferStore>,
  draftOf: (familyKey: string) => string | undefined = () => undefined,
  afterRead?: () => void,
) {
  const touches = touchedColumns(
    selectMatrixEdits(buffer.store.state),
    buffer.store.state.copies,
    draftOf,
    selectMatrixNoteEdits(buffer.store.state),
  );
  const fresh = new Map(
    versionsToRead(touches).map((slug) => [slug, server.read(slug)]),
  );
  const plans = planMatrixSave(touches, fresh, new Map(), {
    aiAvailable: true,
    catalogue,
  });
  afterRead?.();
  return runMatrixSave(plans, {
    actions: buffer.actions,
    catalogue,
    createLicense: server.createLicense,
    isDraft: server.isDraft,
    writeGrant: server.writeGrant,
    writeNotes: server.writeNotes,
  });
}

function editPro(buffer: ReturnType<typeof createLicenseMatrixBufferStore>) {
  const cell = {
    destination: 'newDraft' as const,
    familyKey: 'pro',
    versionSlug: 'pro',
  };
  buffer.actions.setEdit({
    ...cell,
    entitlementSlug: 'seats',
    loaded: limit(50),
    value: limit(80),
  });
  buffer.actions.setEdit({
    ...cell,
    entitlementSlug: 'exports',
    loaded: notIncluded,
    value: included,
  });
}

describe('runMatrixSave', () => {
  it('makes the draft of a published column, writes its grants, and empties the buffer', async () => {
    const server = createServer();
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);

    const outcome = await save(server, buffer);

    expect(outcome.failure).toBeUndefined();
    expect(outcome.written).toEqual([
      { familyKey: 'pro', slug: 'pro-v2', sourceSlug: 'pro' },
    ]);
    expect(server.created).toHaveLength(1);
    expect(server.created[0]?.lifecycleState).toBe('DRAFT');
    expect(server.read('pro-v2').grants.get('seats')?.value).toEqual({
      type: 'number',
      value: 80,
    });
    expect(server.read('pro-v2').grants.has('sso')).toBe(true);
    // The published version is never written.
    expect(server.onPublished).toEqual([]);
    expect(server.written).toEqual(['add pro-v2 seats', 'add pro-v2 sso']);
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);
  });

  it('after a failure half-way, keeps what is left on the draft, and a second save completes it without a second draft', async () => {
    const server = createServer();
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    server.failNext(2);

    const first = await save(server, buffer);

    expect(first.failure?.error).toEqual(new Error('refused'));
    expect(first.written).toEqual([
      { familyKey: 'pro', slug: 'pro-v2', sourceSlug: 'pro' },
    ]);
    expect(server.written).toEqual(['add pro-v2 seats']);
    // What is left is on the draft, from what it holds to what it gets. The
    // edit of an entitlement the catalogue no longer knows is not kept.
    const left = selectMatrixEdits(buffer.store.state);
    expect(left.map((item) => [item.versionSlug, item.entitlementSlug])).toEqual(
      [['pro-v2', 'sso']],
    );
    expect(left[0]?.before).toEqual(notIncluded);

    const second = await save(server, buffer);

    expect(second.failure).toBeUndefined();
    expect(server.created).toHaveLength(1);
    expect(server.written).toEqual(['add pro-v2 seats', 'add pro-v2 sso']);
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);
  });

  it('copies the prices of the base after the grants, and finishes a copy that stopped on the next save', async () => {
    const server = createServer();
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    const copies: string[] = [];
    let refuse = true;
    const copy = {
      check: async () => undefined,
      run: async (base: string, draft: string) => {
        if (refuse) {
          refuse = false;
          throw new Error('price refused');
        }
        copies.push(`${base} -> ${draft} after ${server.written.length}`);
      },
    };
    const deps = (plans: Parameters<typeof runMatrixSave>[0]) =>
      runMatrixSave(plans, {
        actions: buffer.actions,
        catalogue,
        copy,
        createLicense: server.createLicense,
        isDraft: server.isDraft,
        writeGrant: server.writeGrant,
        writeNotes: server.writeNotes,
      });
    const plansOf = () => {
      const touches = touchedColumns(
        selectMatrixEdits(buffer.store.state),
        buffer.store.state.copies,
        () => undefined,
      );
      return planMatrixSave(
        touches,
        new Map(touches.map((t) => [t.sourceSlug, server.read(t.sourceSlug)])),
        new Map(),
        { aiAvailable: true, catalogue },
      );
    };

    const first = await deps(plansOf());
    expect(first.failure?.error).toEqual(new Error('price refused'));
    expect(buffer.store.state.copies.get('pro-v2')?.baseSlug).toBe('pro');
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);

    await deps(plansOf());
    expect(copies).toEqual(['pro -> pro-v2 after 2']);
    expect(server.created).toHaveLength(1);
    expect(buffer.store.state.copies.size).toBe(0);
  });
  it('fails the copy on an AI access it could not read, and completes the conversion rules on the next save', async () => {
    const server = createServer();
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    const copied: string[] = [];
    let outage = true;
    const copy = matrixBaseCopy({
      hasBilling: true,
      mayCopyRules: true,
      readAiAccess: async () => {
        if (outage) {
          outage = false;
          throw new Error('AI access unreadable');
        }
        return true;
      },
      checkPrices: async () => undefined,
      copyPrices: async (base, draft) => {
        if (!copied.includes(`prices ${base} -> ${draft}`)) {
          copied.push(`prices ${base} -> ${draft}`);
        }
      },
      copyRules: async (base, draft) => {
        copied.push(`rules ${base} -> ${draft}`);
      },
    });
    const run = () => {
      const touches = touchedColumns(
        selectMatrixEdits(buffer.store.state),
        buffer.store.state.copies,
        () => undefined,
      );
      return runMatrixSave(
        planMatrixSave(
          touches,
          new Map(touches.map((t) => [t.sourceSlug, server.read(t.sourceSlug)])),
          new Map(),
          { aiAvailable: true, catalogue },
        ),
        {
          actions: buffer.actions,
          catalogue,
          copy,
          createLicense: server.createLicense,
          isDraft: server.isDraft,
          writeGrant: server.writeGrant,
          writeNotes: server.writeNotes,
        },
      );
    };

    const first = await run();
    // Not read as "AI off": the save stops, and the draft stays unfinished.
    expect(first.failure?.error).toEqual(new Error('AI access unreadable'));
    expect(copied).toEqual(['prices pro -> pro-v2']);
    expect(buffer.store.state.copies.get('pro-v2')?.baseSlug).toBe('pro');

    const second = await run();
    expect(second.failure).toBeUndefined();
    expect(copied).toEqual(['prices pro -> pro-v2', 'rules pro -> pro-v2']);
    expect(server.created).toHaveLength(1);
    expect(buffer.store.state.copies.size).toBe(0);
  });

  it('leaves the conversion rules out when AI is off, and finishes the copy', async () => {
    const server = createServer();
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    const copyRules = vi.fn(async () => undefined);
    const touches = touchedColumns(
      selectMatrixEdits(buffer.store.state),
      buffer.store.state.copies,
      () => undefined,
    );

    const outcome = await runMatrixSave(
      planMatrixSave(
        touches,
        new Map(touches.map((t) => [t.sourceSlug, server.read(t.sourceSlug)])),
        new Map(),
        { aiAvailable: true, catalogue },
      ),
      {
        actions: buffer.actions,
        catalogue,
        copy: matrixBaseCopy({
          hasBilling: false,
          mayCopyRules: true,
          readAiAccess: async () => false,
          checkPrices: async () => undefined,
          copyPrices: async () => undefined,
          copyRules,
        }),
        createLicense: server.createLicense,
        isDraft: server.isDraft,
        writeGrant: server.writeGrant,
        writeNotes: server.writeNotes,
      },
    );

    expect(outcome.failure).toBeUndefined();
    expect(copyRules).not.toHaveBeenCalled();
    expect(buffer.store.state.copies.size).toBe(0);
  });

  it('keeps the draft’s own edits when a published column continuing it fails half-way, and completes both', async () => {
    const server = createServer();
    server.seed('pro-v2', license('pro-v2', '2', 'DRAFT'), [
      grant('seats', limit(50)),
      grant('sso', included),
    ]);
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    buffer.actions.setEdit({
      destination: 'version',
      entitlementSlug: 'sso',
      familyKey: 'pro',
      loaded: included,
      value: notIncluded,
      versionSlug: 'pro-v2',
    });
    server.failNext(2);

    const first = await save(server, buffer, () => 'pro-v2');

    expect(first.failure).toBeDefined();
    expect(server.created).toHaveLength(0);
    // Seats went through; the draft's own edit, not yet written, is kept.
    expect(server.written).toEqual(['update pro-v2 seats']);
    const left = selectMatrixEdits(buffer.store.state);
    expect(left.map((item) => [item.versionSlug, item.entitlementSlug])).toEqual(
      [['pro-v2', 'sso']],
    );
    // The draft holds part of the changes: what Discard would leave there.
    expect([...buffer.store.state.partlyWritten]).toEqual(['pro-v2']);
    expect(buffer.store.state.copies.size).toBe(0);

    const second = await save(server, buffer, () => 'pro-v2');

    expect(second.failure).toBeUndefined();
    expect(server.read('pro-v2').grants.get('seats')?.value).toEqual({
      type: 'number',
      value: 80,
    });
    expect(server.read('pro-v2').grants.has('sso')).toBe(false);
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);
    expect(buffer.store.state.partlyWritten.size).toBe(0);
  });

  it('records no draft as partly written when its first write fails, nor a new draft, remembered as unfinished', async () => {
    const server = createServer();
    server.seed('pro-v2', license('pro-v2', '2', 'DRAFT'), [
      grant('seats', limit(50)),
    ]);
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    server.failNext(1);

    await save(server, buffer, () => 'pro-v2');

    expect(server.written).toEqual([]);
    expect(buffer.store.state.partlyWritten.size).toBe(0);

    const fresh = createServer();
    const other = createLicenseMatrixBufferStore();
    editPro(other);
    fresh.failNext(2);

    await save(fresh, other);

    expect(fresh.written).toEqual(['add pro-v2 seats']);
    expect(other.store.state.partlyWritten.size).toBe(0);
    expect(other.store.state.copies.has('pro-v2')).toBe(true);
  });

  it('writes on the next save what a failure left of a new draft, a BOOLEAN at false included', async () => {
    const server = createServer();
    server.seed('pro', license('pro', '1', 'PUBLISHED'), [
      grant('seats', limit(50)),
      falseGrant('sso'),
    ]);
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    server.failNext(2);

    await save(server, buffer);
    expect(server.written).toEqual(['add pro-v2 seats']);
    // The false grant reads like no grant: it is not marked, and is still written.
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);
    expect(buffer.store.state.copies.has('pro-v2')).toBe(true);

    const second = await save(server, buffer);

    expect(second.failure).toBeUndefined();
    expect(server.created).toHaveLength(1);
    expect(server.read('pro-v2').grants.get('sso')).toEqual(falseGrant('sso'));
    expect(buffer.store.state.copies.size).toBe(0);
  });

  it('does not write a cell of an unfinished draft the person put back after a failure', async () => {
    const server = createServer();
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    server.failNext(2);

    await save(server, buffer);
    expect(server.written).toEqual(['add pro-v2 seats']);
    // SSO, copied from v1, is marked on the draft; the person undoes it.
    buffer.actions.revert('pro-v2', 'sso');

    const second = await save(server, buffer);

    expect(second.failure).toBeUndefined();
    expect(server.written).toEqual(['add pro-v2 seats']);
    expect(server.read('pro-v2').grants.has('sso')).toBe(false);
    expect(buffer.store.state.copies.size).toBe(0);
  });

  it('does not write again over a grant of an unfinished draft saved by someone else since', async () => {
    const server = createServer();
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    server.failNext(2);

    await save(server, buffer);
    // Seats went through; someone sets it to 60 on the License page.
    server.seed('pro-v2', server.read('pro-v2').license, [
      grant('seats', limit(60)),
    ]);

    const second = await save(server, buffer);

    expect(second.failure).toBeUndefined();
    expect(server.written).toEqual(['add pro-v2 seats', 'add pro-v2 sso']);
    expect(server.read('pro-v2').grants.get('seats')).toEqual(
      grant('seats', limit(60)),
    );
  });

  it('lists a grant no cell marks that someone saved otherwise since, and writes it only once the person overwrites', async () => {
    const server = createServer();
    server.seed('pro', license('pro', '1', 'PUBLISHED'), [
      grant('seats', limit(50)),
      falseGrant('sso'),
    ]);
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    server.failNext(2);

    await save(server, buffer);
    server.seed('pro-v2', server.read('pro-v2').license, [
      grant('seats', limit(80)),
      grant('sso', included),
    ]);
    const conflicts = () =>
      findCopyConflicts(
        buffer.store.state.copies,
        new Map([['pro-v2', server.read('pro-v2').grants]]),
        catalogue,
      );

    expect(conflicts().map(({ edit, now }) => [edit.entitlementSlug, now])).toEqual(
      [['sso', included]],
    );
    // "Reload" takes theirs: the copy no longer writes it.
    for (const { edit } of conflicts()) {
      buffer.actions.revert(edit.versionSlug, edit.entitlementSlug);
    }
    expect(conflicts()).toEqual([]);

    await save(server, buffer);

    expect(server.written).toEqual(['add pro-v2 seats']);
    expect(server.read('pro-v2').grants.get('sso')).toEqual(
      grant('sso', included),
    );
    expect(buffer.store.state.copies.size).toBe(0);
  });

  it('forgets an unfinished draft published since, and makes no draft of it', async () => {
    const server = createServer();
    server.seed('pro-v2', license('pro-v2', '2', 'PUBLISHED'), []);
    const buffer = createLicenseMatrixBufferStore();
    buffer.actions.startCopy('pro-v2', {
      baseSlug: 'pro',
      familyKey: 'pro',
      unmarked: new Map([['seats', grant('seats', limit(80))]]),
    });

    const outcome = await save(server, buffer);

    expect(outcome.failure).toBeUndefined();
    expect(server.created).toHaveLength(0);
    expect(server.written).toEqual([]);
    expect(buffer.store.state.copies.size).toBe(0);
  });
});

describe('runMatrixSave, against what happens meanwhile', () => {
  const continuing = () => {
    const server = createServer();
    server.seed('pro-v2', license('pro-v2', '2', 'DRAFT'), [
      grant('seats', limit(50)),
      grant('sso', included),
    ]);
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    return { buffer, server };
  };

  it('writes nothing on a draft published between the read and the writes, and keeps every edit', async () => {
    const { buffer, server } = continuing();
    const before = selectMatrixEdits(buffer.store.state);

    const outcome = await save(server, buffer, () => 'pro-v2', () =>
      server.publish('pro-v2'),
    );

    expect(outcome.failure?.error).toBeInstanceOf(MatrixVersionNotDraftError);
    expect((outcome.failure?.error as MatrixVersionNotDraftError).version).toBe(
      '2',
    );
    expect(outcome.written).toEqual([]);
    expect(server.onPublished).toEqual([]);
    expect(server.written).toEqual([]);
    expect(selectMatrixEdits(buffer.store.state)).toEqual(before);

    // The next save reads v2 as published, and makes a new draft instead.
    const second = await save(server, buffer, () => undefined);

    expect(second.failure).toBeUndefined();
    expect(server.created).toHaveLength(1);
    expect(server.onPublished).toEqual([]);
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);
  });

  it('removes only the edits its plan carried: one made while it runs stays, on its version', async () => {
    const { buffer, server } = continuing();
    server.meanwhile(() => {
      // Seats set again on Pro v1, SSO set on the draft itself, a note on v1.
      buffer.actions.setEdit({
        destination: 'newDraft',
        entitlementSlug: 'seats',
        familyKey: 'pro',
        loaded: limit(50),
        value: limit(90),
        versionSlug: 'pro',
      });
      buffer.actions.setEdit({
        destination: 'version',
        entitlementSlug: 'sso',
        familyKey: 'pro',
        loaded: included,
        value: notIncluded,
        versionSlug: 'pro-v2',
      });
      buffer.actions.setNote({
        entitlementSlug: 'seats',
        familyKey: 'pro',
        loaded: { note: '', toDecide: false },
        value: { note: 'Per seat', toDecide: false },
        versionSlug: 'pro',
      });
    });

    const outcome = await save(server, buffer, () => 'pro-v2');

    expect(outcome.failure).toBeUndefined();
    // What was planned went out: Seats at 80 on the draft.
    expect(server.written).toEqual(['update pro-v2 seats']);
    expect(server.read('pro-v2').grants.get('seats')).toEqual(
      grant('seats', limit(80)),
    );
    // What came meanwhile is still to save, where it was made.
    expect(
      selectMatrixEdits(buffer.store.state).map((item) => [
        item.versionSlug,
        item.entitlementSlug,
        item.after,
      ]),
    ).toEqual([
      ['pro-v2', 'sso', notIncluded],
      ['pro', 'seats', limit(90)],
    ]);
    expect(
      selectMatrixNoteEdits(buffer.store.state).map((item) => [
        item.versionSlug,
        item.after.note,
      ]),
    ).toEqual([['pro', 'Per seat']]);

    // The next save writes them.
    const second = await save(server, buffer, () => 'pro-v2');
    expect(second.failure).toBeUndefined();
    expect(server.read('pro-v2').grants.get('seats')).toEqual(
      grant('seats', limit(90)),
    );
    expect(server.read('pro-v2').grants.has('sso')).toBe(false);
    expect(server.read('pro').notes.get('seats')?.note).toBe('Per seat');
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);
  });

  it('keeps an edit made on a new draft while the save writes it', async () => {
    const server = createServer();
    const buffer = createLicenseMatrixBufferStore();
    editPro(buffer);
    server.meanwhile(() =>
      buffer.actions.setEdit({
        destination: 'version',
        entitlementSlug: 'seats',
        familyKey: 'pro',
        loaded: limit(80),
        value: limit(120),
        versionSlug: 'pro-v2',
      }),
    );

    const outcome = await save(server, buffer);

    expect(outcome.failure).toBeUndefined();
    expect(server.written).toEqual(['add pro-v2 seats', 'add pro-v2 sso']);
    expect(
      selectMatrixEdits(buffer.store.state).map((item) => [
        item.versionSlug,
        item.entitlementSlug,
        item.after,
      ]),
    ).toEqual([['pro-v2', 'seats', limit(120)]]);
  });
});

describe('runMatrixSave, with notes', () => {
  const note = (text: string, toDecide = false): MatrixNote => ({
    note: text,
    toDecide,
  });
  const setNote = (
    buffer: ReturnType<typeof createLicenseMatrixBufferStore>,
    versionSlug: string,
    entitlementSlug: string,
    loaded: MatrixNote,
    value: MatrixNote,
  ) =>
    buffer.actions.setNote({
      entitlementSlug,
      familyKey: 'pro',
      loaded,
      value,
      versionSlug,
    });

  it('writes a note’s text alone on the published version, in place, and makes no draft', async () => {
    const server = createServer();
    const buffer = createLicenseMatrixBufferStore();
    setNote(buffer, 'pro', 'seats', note(''), note('Ask sales'));

    const outcome = await save(server, buffer);

    expect(outcome.failure).toBeUndefined();
    expect(outcome.notesWritten).toEqual(['pro']);
    expect(server.created).toHaveLength(0);
    expect(server.written).toEqual(['notes pro seats']);
    expect(server.read('pro').notes.get('seats')).toEqual(note('Ask sales'));
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);
  });

  it('takes a mark on a published column to a new draft, with its base’s notes, grants first, then one write of the notes', async () => {
    const server = createServer();
    server.seedNotes('pro', { seats: note('Per seat, yearly') });
    const buffer = createLicenseMatrixBufferStore();
    // "To decide" on a granted cell: no grant on the draft, and the mark.
    buffer.actions.setEdit({
      destination: 'newDraft',
      entitlementSlug: 'sso',
      familyKey: 'pro',
      loaded: included,
      value: notIncluded,
      versionSlug: 'pro',
    });
    setNote(buffer, 'pro', 'sso', note(''), note('Which tier?', true));

    const outcome = await save(server, buffer);

    expect(outcome.failure).toBeUndefined();
    expect(server.created).toHaveLength(1);
    expect(server.written).toEqual(['add pro-v2 seats', 'notes pro-v2 seats,sso']);
    expect(server.read('pro-v2').notes).toEqual(
      new Map([
        ['seats', note('Per seat, yearly')],
        ['sso', note('Which tier?', true)],
      ]),
    );
    // The published version keeps its notes as they were: a mark is a draft's.
    expect(server.read('pro').notes).toEqual(
      new Map([['seats', note('Per seat, yearly')]]),
    );
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);
  });

  it('after a refused write of the notes, keeps them on the new draft, and the next save writes them there, once', async () => {
    const server = createServer();
    server.seedNotes('pro', { seats: note('Per seat, yearly') });
    const buffer = createLicenseMatrixBufferStore();
    setNote(buffer, 'pro', 'exports', note(''), note('', true));
    server.failNotes();

    const first = await save(server, buffer);

    expect(first.failure?.error).toEqual(new Error('notes refused'));
    expect(server.created).toHaveLength(1);
    // The draft has its grants; its notes, its base's included, are its edits now.
    const left = selectMatrixNoteEdits(buffer.store.state);
    expect(left.map((edit) => [edit.versionSlug, edit.entitlementSlug])).toEqual([
      ['pro-v2', 'exports'],
      ['pro-v2', 'seats'],
    ]);

    const second = await save(server, buffer, () => 'pro-v2');

    expect(second.failure).toBeUndefined();
    expect(server.created).toHaveLength(1);
    expect(server.written.filter((write) => write.startsWith('notes'))).toEqual([
      'notes pro-v2 exports,seats',
    ]);
    expect(server.read('pro-v2').notes).toEqual(
      new Map([
        ['exports', note('', true)],
        ['seats', note('Per seat, yearly')],
      ]),
    );
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);

    // Saving again finds nothing to write.
    const third = await save(server, buffer, () => 'pro-v2');
    expect(third.written).toEqual([]);
    expect(server.written.filter((write) => write.startsWith('notes'))).toHaveLength(1);
  });

  it('removes a BOOLEAN at false before marking its cell on a draft, which the server would refuse otherwise', async () => {
    const server = createServer();
    server.seed('pro-v2', license('pro-v2', '2', 'DRAFT'), [falseGrant('sso')]);
    const buffer = createLicenseMatrixBufferStore();
    setNote(buffer, 'pro-v2', 'sso', note(''), note('', true));

    const outcome = await save(server, buffer, () => 'pro-v2');

    expect(outcome.failure).toBeUndefined();
    expect(server.written).toEqual(['remove pro-v2 sso', 'notes pro-v2 sso']);
    expect(server.read('pro-v2').notes.get('sso')).toEqual(note('', true));
  });

  it('clears a draft’s mark when a value is set on its cell: the grant first, then the note', async () => {
    const server = createServer();
    server.seed('pro-v2', license('pro-v2', '2', 'DRAFT'), []);
    server.seedNotes('pro-v2', { sso: note('Which tier?', true) });
    const buffer = createLicenseMatrixBufferStore();
    buffer.actions.setEdit({
      destination: 'version',
      entitlementSlug: 'sso',
      familyKey: 'pro',
      loaded: notIncluded,
      value: included,
      versionSlug: 'pro-v2',
    });
    setNote(buffer, 'pro-v2', 'sso', note('Which tier?', true), note('Which tier?'));

    const outcome = await save(server, buffer, () => 'pro-v2');

    expect(outcome.failure).toBeUndefined();
    expect(server.written).toEqual(['add pro-v2 sso', 'notes pro-v2 sso']);
    expect(server.read('pro-v2').notes.get('sso')).toEqual(note('Which tier?'));
  });

  it('raises no conflict on the next save when the notes’ write failed after the grant that cleared the mark', async () => {
    const server = createServer();
    server.seed('pro-v2', license('pro-v2', '2', 'DRAFT'), []);
    server.seedNotes('pro-v2', {
      seats: note('', true),
      sso: note('Which tier?', true),
    });
    const buffer = createLicenseMatrixBufferStore();
    const values = [
      ['seats', limit(10)],
      ['sso', included],
    ] as const;
    for (const [entitlementSlug, value] of values) {
      buffer.actions.setEdit({
        destination: 'version',
        entitlementSlug,
        familyKey: 'pro',
        loaded: notIncluded,
        value,
        versionSlug: 'pro-v2',
      });
    }
    setNote(buffer, 'pro-v2', 'seats', note('', true), note(''));
    setNote(buffer, 'pro-v2', 'sso', note('Which tier?', true), note('Which tier?'));
    server.failNotes();

    const first = await save(server, buffer, () => 'pro-v2');

    expect(first.failure?.error).toEqual(new Error('notes refused'));
    // The grants went through, and cleared the marks on the server.
    expect(server.read('pro-v2').notes).toEqual(
      new Map([['sso', note('Which tier?')]]),
    );
    const left = selectMatrixNoteEdits(buffer.store.state);
    expect(left).toHaveLength(2);
    // What the review reads before the next save: nothing saved otherwise.
    expect(
      findNoteConflicts(left, new Map([['pro-v2', server.read('pro-v2').notes]])),
    ).toEqual([]);

    const second = await save(server, buffer, () => 'pro-v2');

    expect(second.failure).toBeUndefined();
    expect(server.read('pro-v2').notes).toEqual(
      new Map([['sso', note('Which tier?')]]),
    );
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);
  });
});
