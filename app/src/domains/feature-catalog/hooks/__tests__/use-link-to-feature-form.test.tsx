import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { ApiError, type ProblemCode } from '@/lib/errors';
import {
  createTestClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { useLinkToFeatureForm } from '../use-link-to-feature-form';

// The form of a link to a Feature, apart from its fields: what it sends, what it says once the
// link is made, and where each refusal goes.

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

const refused = (code: ProblemCode, status = 404) =>
  new ApiError({ data: { code, detail: 'the API says', status }, status });

type Link = Parameters<typeof useLinkToFeatureForm>[0]['link'];

function formHook(link: Link) {
  const client = createTestClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const onClose = vi.fn();
  const view = renderHook(
    () =>
      useLinkToFeatureForm({
        link,
        linkedText: (name) => `Linked to ${name}`,
        nameOf: (slug) => (slug === 'new-checkout' ? 'New checkout' : slug),
        onClose,
      }),
    { wrapper },
  );
  const choose = () =>
    act(() => {
      view.result.current.form.setFieldValue('featureSlug', 'new-checkout');
    });
  const send = () => act(() => view.result.current.form.handleSubmit());
  // What the field a refusal is about says.
  const errorOf = (field: 'featureSlug' | 'role') =>
    (
      view.result.current.form.getFieldMeta(field)?.errorMap as
        | { onServer?: unknown }
        | undefined
    )?.onServer;

  return { ...view, choose, errorOf, onClose, send };
}

describe('the form of a link to a Feature', () => {
  it('sends the Feature chosen with the role, says it is linked by its name, and closes', async () => {
    const link = vi.fn(async () => undefined);
    const { choose, onClose, send } = formHook(link);

    await choose();
    await send();

    expect(link).toHaveBeenCalledWith({
      featureSlug: 'new-checkout',
      role: 'none',
    });
    expect(toast.success).toHaveBeenCalledWith('Linked to New checkout');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('sends nothing until a Feature is chosen', async () => {
    const link = vi.fn(async () => undefined);
    const { send } = formHook(link);

    await send();

    expect(link).not.toHaveBeenCalled();
  });

  it('puts a refusal about the Feature on its field, in the console words with its name', async () => {
    const { choose, errorOf, onClose, result, send } = formHook(async () => {
      throw refused('LinkFeatureToEntitlement.NotFound');
    });

    await choose();
    await send();

    expect(errorOf('featureSlug')).toEqual(
      expect.objectContaining({
        message: 'The feature “New checkout” no longer exists.',
      }),
    );
    expect(result.current.problem).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('puts the Feature that is gone on its field for a Release too, by its name', async () => {
    const { choose, errorOf, result, send } = formHook(async () => {
      throw refused('LinkFeatureToRelease.NotFound');
    });

    await choose();
    await send();

    expect(errorOf('featureSlug')).toEqual(
      expect.objectContaining({
        message: 'The feature “New checkout” no longer exists.',
      }),
    );
    expect(result.current.problem).toBeNull();
  });

  it('shows above the buttons that the Release is gone, which no choice can change', async () => {
    const { choose, errorOf, result, send } = formHook(async () => {
      throw refused('LinkFeatureToRelease.ReleaseNotFound');
    });

    await choose();
    await send();

    expect(errorOf('featureSlug')).toBeUndefined();
    expect(result.current.problem).toEqual(
      expect.objectContaining({ detail: 'This release no longer exists.' }),
    );
  });

  it('keeps a refusal no field is to blame for, for the dialog to show', async () => {
    const { choose, result, send } = formHook(async () => {
      throw refused('LinkFeatureToEntitlement.EntitlementNotFound');
    });

    await choose();
    await send();

    expect(result.current.problem).toEqual(
      expect.objectContaining({ detail: 'This entitlement no longer exists.' }),
    );
  });

  it('drops a refusal about a Feature that was changed before it came', async () => {
    let refuse: () => void = () => undefined;
    const { choose, errorOf, result } = formHook(
      () =>
        new Promise((_resolve, reject) => {
          refuse = () => reject(refused('LinkFeatureToEntitlement.NotFound'));
        }),
    );
    await choose();
    let sent: Promise<void> | undefined;
    await act(async () => {
      sent = result.current.form.handleSubmit();
    });
    await act(async () => {
      result.current.form.setFieldValue('featureSlug', 'report-exports');
    });

    await act(async () => {
      refuse();
      await sent;
    });

    expect(errorOf('featureSlug')).toBeUndefined();
    expect(result.current.problem).toBeNull();
  });

  it('tells by a toast of a refusal that comes once the form is gone', async () => {
    let refuse: () => void = () => undefined;
    const { choose, result, unmount } = formHook(
      () =>
        new Promise((_resolve, reject) => {
          refuse = () => reject(refused('LinkFeatureToEntitlement.NotFound'));
        }),
    );
    await choose();
    let sent: Promise<void> | undefined;
    await act(async () => {
      sent = result.current.form.handleSubmit();
    });

    unmount();
    await act(async () => {
      refuse();
      await sent;
    });

    expect(toast.error).toHaveBeenCalledWith(
      'The feature “New checkout” no longer exists.',
    );
  });

  it('sends once, however many times it is submitted before the answer', async () => {
    const link = vi.fn(async () => undefined);
    const { choose, result } = formHook(link);
    await choose();

    await act(async () => {
      await Promise.all([
        result.current.form.handleSubmit(),
        result.current.form.handleSubmit(),
      ]);
    });

    expect(link).toHaveBeenCalledOnce();
  });
});
