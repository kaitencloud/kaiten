import type { ErrorDetail, Problem } from '@/api-client';
import {
  getErrorMessage,
  hasProblemReason,
  isApiError,
  isProblem,
  isProblemCode,
  mapApiError,
} from '@/lib/errors';

/**
 * How the console reads what billing refuses with. The API answers a problem
 * document with a stable `code` (`SubscribeInstance.StartAtTooEarly`) and a
 * `detail` in its own words. The console shows the `detail` and keeps no
 * translation per code: only the few codes below, which change what a screen
 * does and not just what it says, are recognised.
 */

export type BillingProblemKind =
  /** 403 `Billing.Disabled` or `Billing.NotEntitled`: billing is off, not broken. */
  | 'unavailable'
  /** 403 `Auth.MissingScope`: the token lacks the scope the action needs. */
  | 'missing-scope'
  /** 503: nothing was changed, and asking again may work, after `retryAfterMs` when the API names it. */
  | 'transient'
  /** 409 `*.BoundaryPending`: the period is closing; try again after `retryAfterMs`. */
  | 'boundary-pending'
  /** 429 `*.RateLimited`: too many requests for now, which the wait of `retryAfterMs` settles; nothing was changed. */
  | 'rate-limited'
  /** 422 `*.OutsideRetention`: the usage asked for is no longer kept. */
  | 'outside-retention'
  /** Anything else: the `detail` says it. */
  | 'generic';

export type BillingProblem = {
  kind: BillingProblemKind;
  /** The stable machine-readable code, when the API sent a problem document. */
  code?: string;
  /**
   * The API's explanation, to show as it is. Absent when a problem document came
   * back without one: the title ("Unprocessable Entity") explains nothing, so a
   * screen shows its generic text and the `code`. A failure that is not a
   * problem document carries a message of the console's own instead: the one of
   * its status, or of the network. What a gateway answered with (a plain text or
   * an HTML page) is never shown.
   */
  detail?: string;
  /** Per-field details (`errors` of the problem), never null. */
  errors: ErrorDetail[];
  /** The HTTP status, absent when no response came back. */
  status?: number;
  title?: string;
  /** The correlation id of the server-side log entry (`errorId`). */
  traceId?: string;
  /** For `unavailable`: which of the two it is. */
  unavailableReason?: 'DEPLOYMENT_DISABLED' | 'NOT_ENTITLED';
  /** For `missing-scope`: the scope the API names. */
  missingScope?: string;
  /** For `transient`: the payment provider is the one that cannot be reached. */
  providerUnavailable?: boolean;
  /**
   * How long to wait before asking again, from the `Retry-After` of the response. A
   * `boundary-pending` or `rate-limited` refusal always has one, a minute when the
   * response names none. A `transient` one has it only when the response names it, since
   * nothing waits on a 503 by itself: its retry is the person's.
   */
  retryAfterMs?: number;
  /**
   * When the payment provider is what refused: `not-connected` (it is not connected, or
   * refused the organization's credentials) and `rejected` (it refused the request, and
   * `provider` says with what). Both are mended at the connector, and the screen leads there.
   */
  providerIssue?: 'not-connected' | 'rejected';
  /** For `rejected`: what the provider answered, as the API relays it. */
  provider?: { code?: string; param?: string; requestId?: string };
  /** For `outside-retention`: where the usage that is kept begins. */
  retentionStart?: string;
};

/**
 * The wait when a refusal that is retried carries no `Retry-After`: a minute, which is also
 * what the API itself names for a period being closed. The API sends the header on a
 * boundary being closed, on a limit on the requests and on a payment provider that could not
 * be reached, and the gateway lets a browser read it, so this is the fallback for an answer
 * that lost it (a proxy, a client that does not expose it) and not the usual case.
 */
export const DEFAULT_RETRY_AFTER_MS = 60_000;
const MAX_RETRY_AFTER_MS = 5 * 60_000;

/** The problem document a failure carries, from an `ApiError` or a bare body. */
export function getProblem(error: unknown): Problem | undefined {
  if (isApiError(error)) {
    return isProblem(error.data) ? error.data : undefined;
  }

  return isProblem(error) ? error : undefined;
}

export function getProblemCode(error: unknown): string | undefined {
  return getProblem(error)?.code;
}

function parseRetryAfter(header: string | null | undefined, now: number) {
  const value = header?.trim();
  if (!value) {
    return undefined;
  }
  if (/^\d+$/.test(value)) {
    return Number(value) * 1000;
  }
  const date = Date.parse(value);

  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/**
 * What the `Retry-After` header of the response says (seconds, or an HTTP date), or nothing
 * when the response has none or it is not one. Capped, so that a wrong header cannot park a
 * screen for an hour.
 */
function readRetryAfterMs(error: unknown, now: number): number | undefined {
  const header = isApiError(error)
    ? error.response?.headers.get('Retry-After')
    : null;
  const milliseconds = parseRetryAfter(header, now);

  return milliseconds === undefined
    ? undefined
    : Math.min(milliseconds, MAX_RETRY_AFTER_MS);
}

/**
 * How long to wait before retrying, from the `Retry-After` header of the response, and a
 * minute when it has none (`DEFAULT_RETRY_AFTER_MS`).
 */
export function getRetryAfterMs(error: unknown, now = Date.now()): number {
  return readRetryAfterMs(error, now) ?? DEFAULT_RETRY_AFTER_MS;
}

/** A wait as a screen says it: the text to translate, and how many of it. */
export type RetryWait = {
  count: number;
  /** `Features.Billing.Problems.Wait.seconds` or `.minutes`, plural by `count`. */
  labelKey:
    | 'Features.Billing.Problems.Wait.minutes'
    | 'Features.Billing.Problems.Wait.seconds';
};

/**
 * A wait in the unit a person reads it in: whole seconds under a minute and whole minutes
 * from one up, rounded up so that the retry is never announced earlier than it can work.
 * 30 s is thirty seconds, 60 s a minute, 90 s two.
 */
export function getRetryWait(milliseconds: number): RetryWait {
  const seconds = Math.max(1, Math.ceil(milliseconds / 1000));

  return seconds < 60
    ? { count: seconds, labelKey: 'Features.Billing.Problems.Wait.seconds' }
    : {
        count: Math.ceil(seconds / 60),
        labelKey: 'Features.Billing.Problems.Wait.minutes',
      };
}

const MISSING_SCOPE = /missing required scope:\s*([a-z]+:[a-z0-9_*]+)/i;

/**
 * A text member of the `value` of the first error of a problem: where the API
 * puts what a refusal is about (`retentionStart` of a usage that is no longer
 * kept, `replacementInvoiceId` of an invoice that was already recomposed).
 */
export function getProblemValueMember(
  errors: readonly ErrorDetail[],
  member: string,
): string | undefined {
  const value = errors[0]?.value;
  const found =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)[member]
      : undefined;

  return typeof found === 'string' ? found : undefined;
}

/**
 * Where the usage that is kept begins, from the refusal of a history that reaches
 * before it. Every such refusal names it as the bare `value` of an error located at
 * `retentionStart` (`"2027-01-01T00:00:00Z"`): the first one, and after the line's
 * metering for the refusal of an invoice line, whose first error is the metering.
 * An object that carries it as a member is read too. Only a date is read as one.
 */
function getRetentionStart(errors: readonly ErrorDetail[]): string | undefined {
  const member = getProblemValueMember(errors, 'retentionStart');
  if (member !== undefined) {
    return member;
  }
  const value = (
    errors.find(({ location }) => location === 'retentionStart') ?? errors[0]
  )?.value;

  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
    ? value
    : undefined;
}

// What to say of a failure that is not a problem document. Only a problem is the
// API speaking: any other body is the text or the HTML page of a gateway, so the
// message is the generic one of the status (or of the network), as the route
// error page does. Reading it logs nothing, so a component can do it on every
// render.
function messageOfFailure(error: unknown): string | undefined {
  if (isApiError(error)) {
    return getErrorMessage(mapApiError(error));
  }

  return error instanceof Error ? error.message : undefined;
}

function classify(
  code: string | undefined,
  status: number | undefined,
): BillingProblemKind {
  if (isProblemCode(code, 'Auth.MissingScope')) {
    return 'missing-scope';
  }
  if (
    isProblemCode(code, 'Billing.Disabled') ||
    isProblemCode(code, 'Billing.NotEntitled')
  ) {
    return 'unavailable';
  }
  if (
    isProblemCode(code, 'Billing.EntitlementCheckUnavailable') ||
    status === 503
  ) {
    return 'transient';
  }
  if (hasProblemReason(code, 'ProviderUnavailable')) {
    return 'transient';
  }
  if (hasProblemReason(code, 'BoundaryPending')) {
    return 'boundary-pending';
  }
  if (status === 429 || hasProblemReason(code, 'RateLimited')) {
    return 'rate-limited';
  }
  if (hasProblemReason(code, 'OutsideRetention')) {
    return 'outside-retention';
  }

  return 'generic';
}

function getProviderIssue(
  code: string | undefined,
): BillingProblem['providerIssue'] {
  if (hasProblemReason(code, 'ProviderNotConnected')) {
    return 'not-connected';
  }

  return hasProblemReason(code, 'ProviderRejected') ? 'rejected' : undefined;
}

/** What the payment provider answered to a request it refused, from the value of the first error. */
function getProviderAnswer(
  errors: readonly ErrorDetail[],
): BillingProblem['provider'] {
  const code = getProblemValueMember(errors, 'providerCode');
  const param = getProblemValueMember(errors, 'providerParam');
  const requestId = getProblemValueMember(errors, 'providerRequestId');

  // The API sends all three, empty when the provider gave none.
  return {
    code: code || undefined,
    param: param || undefined,
    requestId: requestId || undefined,
  };
}

/**
 * Reads a failure of a billing call. It never throws and writes nothing to the
 * log, so a component can call it on every render. A failure that is not a
 * problem document (a network error, a gateway's page, a bug) is read by its
 * status, `transient` for a 503 and `generic` otherwise, with a message that
 * says no more than the status does.
 */
export function handleBillingProblem(error: unknown): BillingProblem {
  const problem = getProblem(error);
  const status = isApiError(error) ? error.status : problem?.status;
  const code = problem?.code;
  const errors = problem?.errors ?? [];
  const kind = classify(code, status);
  const detail = problem ? problem.detail : messageOfFailure(error);

  const read: BillingProblem = {
    code,
    detail,
    errors,
    kind,
    providerIssue: getProviderIssue(code),
    status,
    title: problem?.title,
    traceId: problem?.errorId,
  };
  if (read.providerIssue === 'rejected') {
    read.provider = getProviderAnswer(errors);
  }

  switch (kind) {
    case 'missing-scope':
      return { ...read, missingScope: MISSING_SCOPE.exec(detail ?? '')?.[1] };
    case 'unavailable':
      return {
        ...read,
        unavailableReason: isProblemCode(code, 'Billing.NotEntitled')
          ? 'NOT_ENTITLED'
          : 'DEPLOYMENT_DISABLED',
      };
    case 'transient':
      return {
        ...read,
        providerUnavailable: hasProblemReason(code, 'ProviderUnavailable'),
        retryAfterMs: readRetryAfterMs(error, Date.now()),
      };
    case 'boundary-pending':
    case 'rate-limited':
      return { ...read, retryAfterMs: getRetryAfterMs(error) };
    case 'outside-retention':
      return {
        ...read,
        retentionStart: getRetentionStart(errors),
      };
    case 'generic':
      return read;
  }
}
