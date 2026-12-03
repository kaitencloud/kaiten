import { describe, expect, it } from 'vite-plus/test';
import type { ErrorDetail, LicenseEntitlementNote } from '@/api-client';
import { createMockHandlers, undeclaredApiRequest } from '@/e2e/msw/handlers';
import type { E2EMswConfig } from '../../e2e/app/_support/contracts/msw-slots';
import type { LicenseAppModel } from '../../e2e/app/_support/model/license-app-model';
import {
  createLicenseMatrixAddonsModel,
  createLicenseMatrixAiModel,
  createLicenseMatrixNotesModel,
} from '../../e2e/app/licenses/licenses.scenarios';
import { server } from './msw-server';

// What the mocks standing in for the notes of a licence's cells answer, read
// off the wire: the refusals of a write in the order and shape the API has,
// what AI off hides and holds, and what add-ons grant on a family. The matrix
// reaches few of these refusals, so they are checked here.

const API = 'http://api.test/api';

const install = (model: LicenseAppModel) => {
  const config: E2EMswConfig = { licenses: model.serializeForMsw() };
  server.use(
    ...createMockHandlers(config, 'off', undefined, true),
    undeclaredApiRequest,
  );
};

const send = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(`${API}${path}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
    method,
  });
  return {
    body: (await response.json().catch(() => undefined)) as {
      code?: string;
      errors?: ErrorDetail[];
    },
    status: response.status,
  };
};

const entry = (entitlementSlug: string, note = '', toDecide = false) => ({
  entitlementSlug,
  note,
  toDecide,
});

const writeNotes = (slug: string, entries: ReturnType<typeof entry>[]) =>
  send('PUT', `/licenses/${slug}/entitlement-notes`, { entries });

const refusal = ({ body, status }: Awaited<ReturnType<typeof send>>) => ({
  code: body.code,
  locations: body.errors?.map((error) => error.location),
  status,
});

describe('the notes of a licence, as the mocks serve them', () => {
  it('answers an unknown version with the code of the operation called', async () => {
    install(createLicenseMatrixNotesModel());

    expect(
      refusal(await send('GET', '/licenses/nowhere/entitlement-notes')),
    ).toMatchObject({
      code: 'GetLicenseEntitlementNotes.LicenseNotFound',
      status: 404,
    });
    expect(
      refusal(await writeNotes('nowhere', [entry('seats', 'x')])),
    ).toMatchObject({
      code: 'UpdateLicenseEntitlementNotes.LicenseNotFound',
      status: 404,
    });
  });

  it('refuses a note longer than the contract allows, as sent, before anything else', async () => {
    install(createLicenseMatrixNotesModel());
    const long = 'x'.repeat(501);

    // On an unknown version too: the request's validation comes first.
    expect(
      refusal(
        await writeNotes('nowhere', [
          entry('seats', long),
          entry('seats', 'x'.repeat(500)),
          entry('sso', ` ${'x'.repeat(500)}`),
        ]),
      ),
    ).toEqual({
      code: 'UNPROCESSABLE',
      locations: ['body.entries[0].note', 'body.entries[2].note'],
      status: 422,
    });
  });

  it('refuses repeated entries first, listing every repeat', async () => {
    install(createLicenseMatrixNotesModel());

    expect(
      refusal(
        await writeNotes('nowhere', [
          entry('seats'),
          entry('unknown'),
          entry('seats'),
          entry('seats'),
        ]),
      ),
    ).toEqual({
      code: 'UpdateLicenseEntitlementNotes.DuplicateEntitlement',
      locations: [
        'body.entries[2].entitlementSlug',
        'body.entries[3].entitlementSlug',
      ],
      status: 422,
    });
  });

  it('lists every unknown entitlement in one refusal', async () => {
    install(createLicenseMatrixNotesModel());

    expect(
      refusal(
        await writeNotes('starter', [
          entry('nope', 'a'),
          entry('seats', 'b'),
          entry('nada', 'c'),
        ]),
      ),
    ).toEqual({
      code: 'UpdateLicenseEntitlementNotes.EntitlementNotFound',
      locations: [
        'body.entries[0].entitlementSlug',
        'body.entries[2].entitlementSlug',
      ],
      status: 404,
    });
  });
});

describe('AI off, as the mocks serve it', () => {
  const notesOf = async (slug: string) =>
    (await send('GET', `/licenses/${slug}/entitlement-notes`))
      .body as unknown as LicenseEntitlementNote[];

  it('hides the notes, the grants and the entitlement of an AI credit pool', async () => {
    install(createLicenseMatrixAiModel({ aiDisabled: true }));

    expect(await notesOf('starter')).toEqual([]);
    const grants = (await send('GET', '/licenses/starter/entitlements')).body as {
      items?: Array<{ entitlementSlug: string }>;
    };
    expect(grants.items?.map((grant) => grant.entitlementSlug)).toEqual([
      'seats',
    ]);
    const entitlements = (await send('GET', '/entitlements')).body as {
      items?: Array<{ slug: string }>;
    };
    expect(entitlements.items?.map((item) => item.slug)).not.toContain(
      'ai-credits',
    );
  });

  it('refuses a write naming the pool, and the publication its mark holds, as AI', async () => {
    install(createLicenseMatrixAiModel({ aiDisabled: true }));

    expect(
      refusal(await writeNotes('starter-v2', [entry('ai-credits')])),
    ).toMatchObject({ code: 'AIUsage.Disabled', status: 403 });
    expect(
      refusal(await send('POST', '/licenses/starter-v2/publish')),
    ).toMatchObject({ code: 'AIUsage.Disabled', status: 403 });
  });

  it('shows them, and holds the publication on the cell to decide, while AI is on', async () => {
    install(createLicenseMatrixAiModel());

    expect((await notesOf('starter')).map((note) => note.note)).toEqual([
      'Metered monthly',
    ]);
    expect(
      refusal(await send('POST', '/licenses/starter-v2/publish')),
    ).toEqual({
      code: 'PublishLicense.CellsToDecide',
      locations: ['entitlement'],
      status: 409,
    });
  });
});

describe('what add-ons grant on a family, as the licence mocks serve it', () => {
  const addonGrants = async (licenseSlug: string) => {
    const response = await fetch(`${API}/graphql`, {
      body: JSON.stringify({
        query: 'query LicenseMatrixAddonGrants { _health }',
        variables: { licenseSlug },
      }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    });
    return (await response.json()) as {
      data: {
        license: { addonGrants: Array<{ entitlementSlug: string }> } | null;
      } | null;
      errors?: Array<{ extensions?: { code?: string } }>;
    };
  };

  it('answers the same through every version of a family, and fails the family whose read fails', async () => {
    install(createLicenseMatrixAddonsModel());

    for (const slug of ['starter', 'starter-v2']) {
      expect(
        (await addonGrants(slug)).data?.license?.addonGrants.map(
          (grant) => grant.entitlementSlug,
        ),
      ).toEqual(['sso']);
    }
    expect((await addonGrants('pro')).errors?.[0]?.extensions?.code).toBe(
      'Billing.EntitlementCheckUnavailable',
    );
  });
});
