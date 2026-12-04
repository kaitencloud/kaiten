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
} from '../../utils/license-matrix-save.utils';
import {
  catalogue,
  grant,
  included,
  license,
  limit,
  notIncluded,
} from '../../utils/__tests__/license-matrix-save.fixtures';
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
) {
  const touches = touchedColumns(
    selectMatrixEdits(buffer.store.state),
    buffer.store.state.copies,
    () => undefined,
  );
  const fresh = new Map(
    touches.map((touch) => [touch.sourceSlug, server.read(touch.sourceSlug)]),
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
    expect(buffer.store.state.copies.get('pro-v2')).toBe('pro');
    expect(selectMatrixEditCount(buffer.store.state)).toBe(0);

    await deps(plansOf());
    expect(copies).toEqual(['pro -> pro-v2 after 2']);
    expect(server.created).toHaveLength(1);
    expect(buffer.store.state.copies.size).toBe(0);
  });
});
