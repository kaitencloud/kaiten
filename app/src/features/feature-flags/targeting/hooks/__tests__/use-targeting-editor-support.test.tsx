import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { TargetingContext } from '@/api-client';
import {
  handleGetTargetingContext,
  handleLintTargetingRule,
} from '@/api-client/msw.gen';
import {
  ruleVerdictValidator,
  useTargetingEditorSupport,
} from '../use-targeting-editor-support';

const signal = new AbortController().signal;

describe('ruleVerdictValidator', () => {
  const issues = [
    { message: 'unknown entitlement "seatz"', line: 1, column: 12 },
    { message: 'a second problem', line: 1, column: 30 },
  ];

  it('reports the first issue as the message, and keeps every issue', async () => {
    const validate = ruleVerdictValidator(async () => issues);

    await expect(validate({ value: 'rule', signal })).resolves.toEqual({
      message: 'unknown entitlement "seatz"',
      issues,
    });
  });

  it('hands the lint the rule and the abort signal it was given', async () => {
    const lint = vi.fn(async () => issues);

    await ruleVerdictValidator(lint)({ value: 'a == b', signal });

    expect(lint).toHaveBeenCalledWith('a == b', signal);
  });

  it('accepts a rule the lint finds nothing wrong with', async () => {
    const validate = ruleVerdictValidator(async () => []);

    await expect(validate({ value: 'true', signal })).resolves.toBeUndefined();
  });

  // Deliberate for now: "I could not check this" does not block a save, the
  // server checks the rule again when the flag is written. This pins that
  // fail-open choice, so changing it is a decision and not an accident.
  it('lets the rule through when the lint cannot be reached', async () => {
    const validate = ruleVerdictValidator(async () => {
      throw new TypeError('Failed to fetch');
    });

    await expect(validate({ value: 'true', signal })).resolves.toBeUndefined();
  });
});

describe('useTargetingEditorSupport', () => {
  function wrapperOf() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    return function Wrapper({ children }: { children: ReactNode }) {
      return (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      );
    };
  }

  const served: TargetingContext = {
    roots: [
      {
        name: '__kaiten',
        type: 'object',
        description: 'Facts',
        optional: true,
        fields: [
          {
            name: 'license',
            type: 'string',
            knownValues: [{ value: 'scale', label: 'Scale' }],
          },
          {
            name: 'entitlements',
            type: 'map',
            knownKeys: ['seats'],
            values: { name: '', type: 'dyn' },
            entries: [{ name: 'seats', type: 'number' }],
          },
        ],
      },
    ],
  };

  it('hands the editor the context the server serves', async () => {
    server.use(handleGetTargetingContext({ body: served }));
    const { result } = renderHook(() => useTargetingEditorSupport(), {
      wrapper: wrapperOf(),
    });

    await waitFor(() => expect(result.current.contextRoots).toHaveLength(1));

    const [root] = result.current.contextRoots;
    expect(root).toMatchObject({
      name: '__kaiten',
      type: 'object',
      description: 'Facts',
      optional: true,
    });
    expect(root.fields?.[0]).toMatchObject({
      name: 'license',
      knownValues: [{ value: 'scale', label: 'Scale' }],
    });
    expect(root.fields?.[1]).toMatchObject({
      name: 'entitlements',
      knownKeys: ['seats'],
      values: { name: '', type: 'dyn' },
      entries: [{ name: 'seats', type: 'number' }],
    });
  });

  it('has no roots, and no error, for a caller who may not read the context', async () => {
    let asked = false;
    server.use(
      handleGetTargetingContext(() => {
        asked = true;
        return HttpResponse.json(
          { detail: 'missing scope', status: 403 },
          { status: 403 },
        );
      }),
    );
    const { result } = renderHook(() => useTargetingEditorSupport(), {
      wrapper: wrapperOf(),
    });

    await waitFor(() => expect(asked).toBe(true));

    expect(result.current.contextRoots).toEqual([]);
  });

  it('lints a rule through the API and gives back the issues in the server words', async () => {
    server.use(handleGetTargetingContext({ body: served }));
    const bodies: unknown[] = [];
    const issue = { message: 'unknown entitlement', line: 1, column: 3 };
    server.use(
      handleLintTargetingRule(async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ issues: [issue] });
      }),
    );
    const { result } = renderHook(() => useTargetingEditorSupport(), {
      wrapper: wrapperOf(),
    });

    await expect(result.current.lint('seatz > 1', signal)).resolves.toEqual([
      issue,
    ]);
    expect(bodies).toEqual([{ rule: 'seatz > 1' }]);
  });

  it('gives back no issues when the server sends none', async () => {
    server.use(
      handleGetTargetingContext({ body: served }),
      handleLintTargetingRule(() => HttpResponse.json({})),
    );
    const { result } = renderHook(() => useTargetingEditorSupport(), {
      wrapper: wrapperOf(),
    });

    await expect(result.current.lint('true', signal)).resolves.toEqual([]);
  });

  it('keeps one lint function across renders, so a rule is not re-checked for nothing', async () => {
    server.use(handleGetTargetingContext({ body: served }));
    const { result, rerender } = renderHook(() => useTargetingEditorSupport(), {
      wrapper: wrapperOf(),
    });
    const first = result.current.lint;

    await waitFor(() => expect(result.current.contextRoots).toHaveLength(1));
    rerender();

    expect(result.current.lint).toBe(first);
  });
});
