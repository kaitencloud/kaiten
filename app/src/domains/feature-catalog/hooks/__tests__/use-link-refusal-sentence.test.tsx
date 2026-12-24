import { renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import { handleListFeatures } from '@/api-client/msw.gen';
import { ApiError, type ProblemCode } from '@/lib/errors';
import {
  createTestClient,
  refusal,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { refusalSaying } from '../../logic/feature-link-refusals';
import { featuresLinkedToFlagQueryOptions } from '../../queries';
import { useLinkRefusalSentence } from '../use-link-refusal-sentence';

useBillingTexts();

afterEach(async () => {
  await testI18n.changeLanguage('en');
});

function sentenceHook(client = createTestClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useLinkRefusalSentence(), { wrapper });

  return result;
}

const refused = (code: string, detail = 'Feature "a" says so', status = 404) =>
  new ApiError({ data: { code, detail, status }, status });

const ELSEWHERE = refused(
  'LinkFeatureToFlag.FlagLinkedElsewhere',
  'Feature flag "new-dashboard" is already linked to Feature "pdf-export"',
  409,
);

/** Serves the Features a flag serves, and counts the reads. */
function serveHolder(...names: string[]) {
  const reads = { count: 0, flags: [] as Array<string | null> };
  server.use(
    handleListFeatures(({ request }) => {
      reads.count += 1;
      reads.flags.push(new URL(request.url).searchParams.get('flag'));

      return HttpResponse.json({
        hasMore: false,
        items: names.map((name) => buildFeature({ name, slug: 'pdf-export' })),
      });
    }),
  );

  return reads;
}

const SENTENCES: Array<[ProblemCode, string, string]> = [
  [
    'LinkFeatureToFlag.NotFound',
    'This feature no longer exists.',
    'Cette fonctionnalité n’existe plus.',
  ],
  [
    'UnlinkFeatureFromFlag.NotFound',
    'This feature no longer exists.',
    'Cette fonctionnalité n’existe plus.',
  ],
  [
    'LinkFeatureToEntitlement.NotFound',
    'This feature no longer exists.',
    'Cette fonctionnalité n’existe plus.',
  ],
  [
    'UnlinkFeatureFromEntitlement.NotFound',
    'This feature no longer exists.',
    'Cette fonctionnalité n’existe plus.',
  ],
  [
    'LinkFeatureToFlag.FlagNotFound',
    'This flag no longer exists.',
    'Ce flag n’existe plus.',
  ],
  [
    'UnlinkFeatureFromFlag.FlagNotFound',
    'This flag no longer exists.',
    'Ce flag n’existe plus.',
  ],
  [
    'LinkFeatureToEntitlement.EntitlementNotFound',
    'This entitlement no longer exists.',
    'Ce droit n’existe plus.',
  ],
  [
    'UnlinkFeatureFromEntitlement.EntitlementNotFound',
    'This entitlement no longer exists.',
    'Ce droit n’existe plus.',
  ],
  [
    'UnlinkFeatureFromFlag.NotLinked',
    'This flag is no longer linked to this feature.',
    'Ce flag n’est plus lié à cette fonctionnalité.',
  ],
  [
    'UnlinkFeatureFromEntitlement.NotLinked',
    'This entitlement is no longer linked to this feature.',
    'Ce droit n’est plus lié à cette fonctionnalité.',
  ],
  [
    'LinkFeatureToEntitlement.EntitlementIsCombined',
    'This entitlement is combined: it is never granted, so link the entitlements it sums.',
    'Ce droit est combiné : il n’est jamais accordé, liez les droits qu’il additionne.',
  ],
  [
    'LinkFeatureToFlag.InvalidRole',
    'A feature cannot give a flag this role.',
    'Une fonctionnalité ne peut pas donner ce rôle à un flag.',
  ],
  [
    'AIUsage.Disabled',
    'AI functionality is currently unavailable.',
    'Les fonctionnalités IA sont actuellement indisponibles.',
  ],
  [
    'LinkFeatureToRelease.NotFound',
    'This feature no longer exists.',
    'Cette fonctionnalité n’existe plus.',
  ],
  [
    'LinkFeatureToRelease.ReleaseNotFound',
    'This release no longer exists.',
    'Cette release n’existe plus.',
  ],
  [
    'UnlinkFeatureFromRelease.NotFound',
    'This feature no longer exists.',
    'Cette fonctionnalité n’existe plus.',
  ],
  [
    'UnlinkFeatureFromRelease.ReleaseNotFound',
    'This release no longer exists.',
    'Cette release n’existe plus.',
  ],
  [
    'UnlinkFeatureFromRelease.NotLinked',
    'This release is no longer linked to this feature.',
    'Cette release n’est plus liée à cette fonctionnalité.',
  ],
];

describe('what the console says of a refusal of a link', () => {
  it.each(SENTENCES)('words %s in English and in French', async (code, en, fr) => {
    const reads = serveHolder('PDF export');

    await expect(sentenceHook().current(refused(code), 'a')).resolves.toBe(en);
    await testI18n.changeLanguage('fr');
    await expect(sentenceHook().current(refused(code), 'a')).resolves.toBe(fr);
    expect(reads.count).toBe(0);
  });

  // The page of a flag, of an entitlement or of a Release, where "this feature" would name nothing.
  it.each([
    [
      'LinkFeatureToFlag.NotFound',
      'The feature “PDF export” no longer exists.',
      'La fonctionnalité « PDF export » n’existe plus.',
    ],
    [
      'UnlinkFeatureFromFlag.NotFound',
      'The feature “PDF export” no longer exists.',
      'La fonctionnalité « PDF export » n’existe plus.',
    ],
    [
      'UnlinkFeatureFromFlag.NotLinked',
      'This flag is no longer linked to the feature “PDF export”.',
      'Ce flag n’est plus lié à la fonctionnalité « PDF export ».',
    ],
    [
      'UnlinkFeatureFromFlag.FlagNotFound',
      'This flag no longer exists.',
      'Ce flag n’existe plus.',
    ],
    [
      'LinkFeatureToEntitlement.NotFound',
      'The feature “PDF export” no longer exists.',
      'La fonctionnalité « PDF export » n’existe plus.',
    ],
    [
      'UnlinkFeatureFromEntitlement.NotFound',
      'The feature “PDF export” no longer exists.',
      'La fonctionnalité « PDF export » n’existe plus.',
    ],
    [
      'UnlinkFeatureFromEntitlement.NotLinked',
      'This entitlement is no longer linked to the feature “PDF export”.',
      'Ce droit n’est plus lié à la fonctionnalité « PDF export ».',
    ],
    [
      'LinkFeatureToRelease.NotFound',
      'The feature “PDF export” no longer exists.',
      'La fonctionnalité « PDF export » n’existe plus.',
    ],
    [
      'LinkFeatureToRelease.ReleaseNotFound',
      'This release no longer exists.',
      'Cette release n’existe plus.',
    ],
    [
      'UnlinkFeatureFromRelease.NotFound',
      'The feature “PDF export” no longer exists.',
      'La fonctionnalité « PDF export » n’existe plus.',
    ],
    [
      'UnlinkFeatureFromRelease.NotLinked',
      'This release is no longer linked to the feature “PDF export”.',
      'Cette release n’est plus liée à la fonctionnalité « PDF export ».',
    ],
    [
      'UnlinkFeatureFromRelease.ReleaseNotFound',
      'This release no longer exists.',
      'Cette release n’existe plus.',
    ],
  ] as const)(
    'names the Feature, for a screen that is not its page, when %s speaks of it',
    async (code, en, fr) => {
      const say = sentenceHook();

      await expect(
        say.current(refused(code), 'a', 'PDF export'),
      ).resolves.toBe(en);
      await testI18n.changeLanguage('fr');
      await expect(
        say.current(refused(code), 'a', 'PDF export'),
      ).resolves.toBe(fr);
    },
  );

  it('names the Feature that has the flag, read from the Features the flag serves', async () => {
    const reads = serveHolder('PDF export');

    await expect(
      sentenceHook().current(ELSEWHERE, 'new-dashboard'),
    ).resolves.toBe('This flag already serves the feature “PDF export”.');
    expect(reads.flags).toEqual(['new-dashboard']);

    await testI18n.changeLanguage('fr');
    await expect(
      sentenceHook().current(ELSEWHERE, 'new-dashboard'),
    ).resolves.toBe('Ce flag sert déjà la fonctionnalité « PDF export ».');
  });

  it('reads the name again when the read of the flag was marked stale by the refusal', async () => {
    const client = createTestClient();
    serveHolder('Old name');
    await client.fetchQuery(featuresLinkedToFlagQueryOptions('new-dashboard'));
    await client.invalidateQueries({
      queryKey: featuresLinkedToFlagQueryOptions('new-dashboard').queryKey,
      refetchType: 'none',
    });
    serveHolder('PDF export');

    await expect(
      sentenceHook(client).current(ELSEWHERE, 'new-dashboard'),
    ).resolves.toBe('This flag already serves the feature “PDF export”.');
  });

  it('gives up on a name that does not come within ten seconds, and aborts the read', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const client = createTestClient();
      server.use(
        handleListFeatures(() => new Promise<never>(() => undefined)),
      );
      let sentence: string | undefined;
      void sentenceHook(client)
        .current(ELSEWHERE, 'new-dashboard')
        .then((said) => {
          sentence = said;
        });

      await vi.advanceTimersByTimeAsync(9_999);
      expect(sentence).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);

      expect(sentence).toBe('This flag already serves another feature.');
      expect(
        client.getQueryState(
          featuresLinkedToFlagQueryOptions('new-dashboard').queryKey,
        )?.fetchStatus,
      ).toBe('idle');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['the read fails', () => handleListFeatures(() => refusal(403, { detail: 'x' }))],
    [
      'no Feature has the flag any more',
      () =>
        handleListFeatures(() =>
          HttpResponse.json({ hasMore: false, items: [] }),
        ),
    ],
  ])('names none when %s', async (_why, read) => {
    server.use(read());

    await expect(
      sentenceHook().current(ELSEWHERE, 'new-dashboard'),
    ).resolves.toBe('This flag already serves another feature.');
    await testI18n.changeLanguage('fr');
    await expect(
      sentenceHook().current(ELSEWHERE, 'new-dashboard'),
    ).resolves.toBe('Ce flag sert déjà une autre fonctionnalité.');
  });

  it.each([
    ['a failure of the API', refused('CurrentUser.NotInOrganization')],
    ['a network failure', new ApiError({ data: new TypeError('offline') })],
    ['anything else', new Error('nope')],
  ])('has no words for %s, which is shown as any other error', async (_what, error) => {
    await expect(sentenceHook().current(error, 'a')).resolves.toBeUndefined();
    expect(refusalSaying(error, undefined)).toBe(error);
  });

  it('hands what shows a problem the same problem, saying the sentence', () => {
    const error = refused('LinkFeatureToFlag.NotFound');

    expect(refusalSaying(error, 'This feature no longer exists.')).toEqual({
      code: 'LinkFeatureToFlag.NotFound',
      detail: 'This feature no longer exists.',
      status: 404,
    });
  });
});
