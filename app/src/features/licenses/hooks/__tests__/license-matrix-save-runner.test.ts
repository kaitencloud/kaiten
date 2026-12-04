import { describe, expect, it } from 'vite-plus/test';
import type { License, LicenseWritable } from '@/api-client';
import type { MatrixGrant } from '../../queries/license-matrix-query-options';
import {
  createLicenseMatrixBufferStore,
  selectMatrixEditCount,
  selectMatrixEdits,
} from '../../store';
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
import { findCopyConflicts } from '../../utils/license-matrix-conflicts.utils';
import { runMatrixSave } from '../license-matrix-save-runner';

/**
 * A server of licences in memory: what the runner creates and writes, with
 * one write armed to fail.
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
  let failOnWrite: number | undefined;

  return {
    created,
    /** Puts a version on the server, as another tab would have. */
    seed: (slug: string, state: License, cells: MatrixGrant[]) => {
      licenses.set(slug, state);
      grants.set(slug, new Map(cells.map((cell) => [cell.entitlementSlug, cell])));
    },
    failNext: (count: number) => {
      failOnWrite = written.length + count;
    },
    read: (slug: string): MatrixVersionState => ({
      grants: grantMapOf([...(grants.get(slug)?.values() ?? [])]),
      license: licenses.get(slug)!,
    }),
    createLicense: async (body: LicenseWritable) => {
      created.push(body);
      const slug = `pro-v${licenses.size + 1}`;
      const draft = { ...license(slug, String(licenses.size + 1), 'DRAFT') };
      licenses.set(slug, draft);
      grants.set(slug, new Map());
      return { ...draft, slug };
    },
    writeGrant: async (slug: string, op: MatrixGrantOp) => {
      if (failOnWrite !== undefined && written.length + 1 === failOnWrite) {
        failOnWrite = undefined;
        throw new Error('refused');
      }
      written.push(`${op.kind} ${slug} ${op.entitlementSlug}`);
      const cells = grants.get(slug)!;
      if (op.kind === 'remove') cells.delete(op.entitlementSlug);
      else cells.set(op.entitlementSlug, op.grant);
    },
    written,
  };
}

type Server = ReturnType<typeof createServer>;

/** What a save does: read the touched versions again, plan, run. */
async function save(
  server: Server,
  buffer: ReturnType<typeof createLicenseMatrixBufferStore>,
  draftOf: (familyKey: string) => string | undefined = () => undefined,
) {
  const touches = touchedColumns(
    selectMatrixEdits(buffer.store.state),
    buffer.store.state.copies,
    draftOf,
  );
  const fresh = new Map(
    versionsToRead(touches).map((slug) => [slug, server.read(slug)]),
  );
  const plans = planMatrixSave(touches, fresh, new Map(), {
    aiAvailable: true,
    catalogue,
  });
  return runMatrixSave(plans, {
    actions: buffer.actions,
    catalogue,
    createLicense: server.createLicense,
    writeGrant: server.writeGrant,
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
    expect(server.written.every((write) => write.includes('pro-v2'))).toBe(
      true,
    );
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
        writeGrant: server.writeGrant,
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

    const second = await save(server, buffer, () => 'pro-v2');

    expect(second.failure).toBeUndefined();
    expect(server.read('pro-v2').grants.get('seats')?.value).toEqual({
      type: 'number',
      value: 80,
    });
    expect(server.read('pro-v2').grants.has('sso')).toBe(false);
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);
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
