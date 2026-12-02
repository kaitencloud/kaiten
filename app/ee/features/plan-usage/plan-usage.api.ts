// Unselected transport candidate for the Cloud Console. Its one input is the
// in-flight signal; the tenant API client (supplied by a future composition)
// owns the current Core session and origin. It must not use the vendor SDK.
const path = '/cloud/account/plan-usage';

type Request = {
  url: typeof path;
  cache: 'no-store';
  signal: AbortSignal;
  redirect: 'error';
};

type ReadOwnPlanUsage = (request: Request) => Promise<{
  status: number;
  body: unknown;
}>;

const statuses = ['INCOMPLETE', 'TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELED'] as const;
type SubscriptionStatus = (typeof statuses)[number];

type Metric = {
  slug: string;
  limit: number | null; // Null means unlimited.
  used: number | null; // Null means unobserved.
};

export type PlanUsage = {
  licenseSlug: string;
  subscriptionStatus: SubscriptionStatus | null;
  metrics: Metric[];
};

export type PlanUsageResult =
  | { kind: 'ok'; data: PlanUsage }
  | { kind: 'signed-out' | 'denied' | 'no-binding' | 'unavailable' };

export function createPlanUsageReader(get: ReadOwnPlanUsage) {
  return async function readPlanUsage(signal: AbortSignal): Promise<PlanUsageResult> {
    checkAbort(signal);
    try {
      const { status, body } = await get({
        url: path,
        cache: 'no-store',
        signal,
        redirect: 'error',
      });
      checkAbort(signal);
      if (status === 401) return { kind: 'signed-out' };
      if (status === 403) return { kind: 'denied' };
      // A route missing during coexistence is not authoritative absence.
      if (status === 404 && record(body) && body.code === 'PlanUsage.NoBinding') {
        return { kind: 'no-binding' };
      }
      if (status === 200) {
        const data = decode(body);
        if (data) return { kind: 'ok', data };
      }
    } catch {
      checkAbort(signal);
      // Never pass through upstream errors or retry using the legacy bearer.
    }
    return { kind: 'unavailable' };
  };
}

function checkAbort(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Plan usage read aborted', 'AbortError');
}

function decode(value: unknown): PlanUsage | undefined {
  if (!record(value)) return;
  const { licenseSlug, subscriptionStatus, metrics } = value;
  if (
    !slug(licenseSlug) ||
    !(subscriptionStatus === null || isSubscriptionStatus(subscriptionStatus)) ||
    !Array.isArray(metrics) ||
    metrics.length > 64
  ) return;

  const seen = new Set<string>();
  const rows: Metric[] = [];
  for (const metric of metrics as unknown[]) {
    if (!record(metric)) return;
    const { slug: key, limit, used } = metric;
    if (!slug(key) || seen.has(key) || !quantity(limit) || !quantity(used)) return;
    seen.add(key);
    rows.push({ slug: key, limit, used });
  }
  // No spread of upstream fields: retain only the display projection.
  return { licenseSlug, subscriptionStatus, metrics: rows };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function slug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 100 &&
    /^[a-z0-9]/.test(value) && !/[^a-z0-9_-]/.test(value);
}

function isSubscriptionStatus(value: unknown): value is SubscriptionStatus {
  return statuses.some((status) => value === status);
}

function quantity(value: unknown): value is number | null {
  return value === null || (
    typeof value === 'number' && value >= 0 && value <= Number.MAX_SAFE_INTEGER
  );
}
