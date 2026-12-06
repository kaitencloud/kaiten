import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import env from '@/env';
import {
  notificationsFeedQueryOptions,
  notificationsUnreadCountQueryOptions,
} from '../../queries';
import type { Notification, NotificationListResponse } from '../../types';
import { useNotificationStream } from '../use-notification-stream';

const RECONNECT_DELAY_MS = 5_000;

/**
 * Stands in for the browser's `EventSource`: it opens nothing, and a test plays
 * the server by calling `open`, `emit` and `fail` on the sources the hook made.
 */
class FakeEventSource {
  static instances: FakeEventSource[] = [];

  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, Array<(event: MessageEvent) => void>>();

  constructor(
    readonly url: string,
    readonly init?: EventSourceInit,
  ) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.closed = true;
  }

  open() {
    this.onopen?.();
  }

  fail() {
    this.onerror?.();
  }

  emit(type: string, data: string) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(new MessageEvent(type, { data }));
    }
  }
}

const notification: Notification = {
  id: 'n1',
  eventName: 'INSTANCE_CREATED',
  eventType: 'com.kaiten.instance.v1.created',
  objectType: 'instance',
  title: 'Instance created',
  createdAt: '2026-10-07T10:00:00.000Z',
};

const unreadPage = (unreadCount: number): NotificationListResponse => ({
  data: [],
  nextCursor: null,
  unreadCount,
});

const unreadKey = notificationsUnreadCountQueryOptions.queryKey;
const feedKey = notificationsFeedQueryOptions('all').queryKey;

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function renderStream() {
  return renderHook(() => useNotificationStream(), { wrapper });
}

function unreadCount() {
  return queryClient.getQueryData<NotificationListResponse>(unreadKey)
    ?.unreadCount;
}

function isInvalidated(key: readonly unknown[]) {
  return queryClient.getQueryState(key)?.isInvalidated;
}

/** Sources the hook has opened so far, the latest last. */
function sources() {
  return FakeEventSource.instances;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', FakeEventSource);
  FakeEventSource.instances = [];
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // What the badge and the feed have cached when the stream starts.
  queryClient.setQueryData(unreadKey, unreadPage(2));
  queryClient.setQueryData(feedKey, { pages: [], pageParams: [] });
});

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useNotificationStream, opening', () => {
  it('opens the stream of the API with the session cookie', () => {
    renderStream();

    expect(sources()).toHaveLength(1);
    expect(sources()[0].url).toBe(`${env.API_URL}/v1/notifications/stream`);
    expect(sources()[0].init).toEqual({ withCredentials: true });
  });
});

describe('useNotificationStream, frames', () => {
  it.each([
    ['connected', {}],
    ['notification', { notification }],
    ['read', {}],
  ])(
    'takes the unread count of a %s frame and refreshes the feed',
    (type, extra) => {
      renderStream();
      expect(isInvalidated(feedKey)).toBe(false);
      expect(isInvalidated(unreadKey)).toBe(false);

      sources()[0].emit(type, JSON.stringify({ ...extra, unreadCount: 7 }));

      expect(unreadCount()).toBe(7);
      expect(isInvalidated(feedKey)).toBe(true);
      expect(isInvalidated(unreadKey)).toBe(true);
    },
  );

  it.each([
    ['connected'],
    ['notification'],
    ['read'],
  ])('ignores a %s frame that is not JSON', (type) => {
    renderStream();

    sources()[0].emit(type, 'not json {');

    expect(unreadCount()).toBe(2);
    expect(isInvalidated(feedKey)).toBe(false);
    expect(isInvalidated(unreadKey)).toBe(false);
  });

  it.each([
    ['connected', { unreadCount: 'seven' }],
    ['connected', { unreadCount: 1.5 }],
    ['read', {}],
    ['notification', { unreadCount: 7 }],
    ['notification', { notification: { id: 'n1' }, unreadCount: 7 }],
  ])('ignores a %s frame that fails its schema: %j', (type, body) => {
    renderStream();

    sources()[0].emit(type, JSON.stringify(body));

    expect(unreadCount()).toBe(2);
    expect(isInvalidated(feedKey)).toBe(false);
    expect(isInvalidated(unreadKey)).toBe(false);
  });

  it('keeps taking frames after one it ignored', () => {
    renderStream();

    sources()[0].emit('read', 'not json {');
    sources()[0].emit('read', JSON.stringify({ unreadCount: 0 }));

    expect(unreadCount()).toBe(0);
    expect(isInvalidated(feedKey)).toBe(true);
  });
});

describe('useNotificationStream, reconnecting', () => {
  it('opens a new source only after the delay', () => {
    renderStream();

    sources()[0].fail();

    expect(sources()[0].closed).toBe(true);
    vi.advanceTimersByTime(RECONNECT_DELAY_MS - 1);
    expect(sources()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sources()).toHaveLength(2);
    expect(sources()[1].closed).toBe(false);
  });

  it('stops after three errors in a row', () => {
    renderStream();

    sources()[0].fail();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    sources()[1].fail();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    expect(sources()).toHaveLength(3);

    sources()[2].fail();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS * 10);

    expect(sources()).toHaveLength(3);
    expect(sources()[2].closed).toBe(true);
  });

  it('starts counting again once a source has opened', () => {
    renderStream();

    sources()[0].fail();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    sources()[1].fail();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    // The third source gets through: the two errors before it no longer count.
    sources()[2].open();
    sources()[2].fail();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    expect(sources()).toHaveLength(4);

    sources()[3].fail();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    expect(sources()).toHaveLength(5);

    sources()[4].fail();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS * 10);
    expect(sources()).toHaveLength(5);
  });

  it('retries when the browser cannot make the source at all', () => {
    const real = FakeEventSource;
    let attempts = 0;
    vi.stubGlobal(
      'EventSource',
      class extends real {
        constructor(url: string, init?: EventSourceInit) {
          attempts += 1;
          if (attempts === 1) {
            throw new Error('blocked');
          }
          super(url, init);
        }
      },
    );

    renderStream();
    expect(sources()).toHaveLength(0);

    vi.advanceTimersByTime(RECONNECT_DELAY_MS);

    expect(sources()).toHaveLength(1);
  });
});

describe('useNotificationStream, unmounting', () => {
  it('closes the source it holds', () => {
    const { unmount } = renderStream();

    unmount();

    expect(sources()[0].closed).toBe(true);
  });

  it('cancels a reconnection that is waiting', () => {
    const setTimer = vi.spyOn(window, 'setTimeout');
    const clearTimer = vi.spyOn(window, 'clearTimeout');
    const { unmount } = renderStream();
    sources()[0].fail();
    const reconnection = setTimer.mock.calls.findIndex(
      ([, delay]) => delay === RECONNECT_DELAY_MS,
    );
    expect(reconnection).toBeGreaterThanOrEqual(0);

    unmount();

    expect(clearTimer).toHaveBeenCalledWith(
      setTimer.mock.results[reconnection].value,
    );
    vi.advanceTimersByTime(RECONNECT_DELAY_MS * 2);
    expect(sources()).toHaveLength(1);
  });

  it('does not reconnect on an error that arrives after it', () => {
    const { unmount } = renderStream();

    unmount();
    sources()[0].fail();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS * 2);

    expect(sources()).toHaveLength(1);
  });
});
