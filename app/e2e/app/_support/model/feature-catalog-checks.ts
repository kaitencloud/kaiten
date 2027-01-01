import { z } from 'zod';
import type {
  ErrorDetail,
  FeatureFlagLinkChange,
  FeatureStageChange,
  FeatureWritable,
} from '@/api-client';
import {
  zFeatureFlagLinkChange,
  zFeatureStageChange,
  zFeatureWritable,
  zUser,
} from '@/api-client/zod.gen';
import { BillingProblem } from './billing-problem';

/**
 * What the schema of a request refuses, worded and placed as the API's own
 * validation words and places it (Huma, api/internal/infrastructure/http/huma):
 * a 422 with the generic code UNPROCESSABLE and one `errors` entry per member
 * at fault, located as `body.tags[0]` or `query.limit`. The bounds are the
 * generated Zod schemas', so they follow the contract.
 */

type Issue = z.core.$ZodIssue;
type Path = readonly PropertyKey[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const locationOf = (root: string, path: Path) =>
  path.reduce<string>(
    (at, key) =>
      typeof key === 'number' ? `${at}[${key}]` : `${at}.${String(key)}`,
    root,
  );

const valueAt = (input: unknown, path: Path): unknown =>
  path.reduce<unknown>(
    (value, key) =>
      isRecord(value) || Array.isArray(value)
        ? (value as Record<PropertyKey, unknown>)[key]
        : undefined,
    input,
  );

function messageOf(issue: Issue, value: unknown): string {
  switch (issue.code) {
    case 'invalid_type':
      return issue.expected === 'int'
        ? 'expected integer'
        : `expected ${issue.expected}`;
    case 'too_small':
      return issue.origin === 'string'
        ? `expected length >= ${issue.minimum}`
        : issue.origin === 'array'
          ? `expected array length >= ${issue.minimum}`
          : `expected number >= ${issue.minimum}`;
    case 'too_big':
      return issue.origin === 'string'
        ? `expected length <= ${issue.maximum}`
        : issue.origin === 'array'
          ? `expected array length <= ${issue.maximum}`
          : `expected number <= ${issue.maximum}`;
    case 'invalid_format':
      return issue.format === 'datetime'
        ? 'expected string to be RFC 3339 date-time'
        : `expected string to match pattern ${(issue.pattern ?? '').replace(/^\/|\/$/g, '')}`;
    case 'invalid_value':
      // The type is checked before the enum is.
      return typeof value === 'string'
        ? `expected value to be one of "${issue.values.join(', ')}"`
        : 'expected string';
    default:
      return issue.message;
  }
}

/**
 * A member that is missing is reported at its parent, which is echoed back;
 * any other refusal is at the member, whose value is echoed back.
 */
function detailOf(root: string, input: unknown, issue: Issue): ErrorDetail {
  const name = issue.path.at(-1);
  if (name !== undefined && valueAt(input, issue.path) === undefined) {
    const parent = issue.path.slice(0, -1);

    return {
      location: locationOf(root, parent),
      message: `expected required property ${String(name)} to be present`,
      value: valueAt(input, parent),
    };
  }

  const value = valueAt(input, issue.path);

  return {
    location: locationOf(root, issue.path),
    message: messageOf(issue, value),
    value,
  };
}

export const detailsOf = (error: z.ZodError, input: unknown, root: string) =>
  error.issues.map((issue) => detailOf(root, input, issue));

export function refuse(details: ErrorDetail[], code = 'UNPROCESSABLE'): never {
  throw new BillingProblem(422, code, 'validation failed', { errors: details });
}

const FEATURE_MEMBERS = new Set([
  'createdAt',
  'createdBy',
  'deletable',
  'description',
  'id',
  'name',
  'slug',
  'stage',
  'stageSince',
  'tags',
  'target',
  'updatedAt',
  'updatedBy',
]);
const TARGET_MEMBERS = new Set(['period', 'stage']);
const STAGE_CHANGE_MEMBERS = new Set(['note', 'releaseSlug', 'stage']);
const FLAG_LINK_MEMBERS = new Set(['role']);

const dateTime = z.iso.datetime({ offset: true });

/**
 * The members the server writes. The schema of a body leaves them out, and
 * the API reads a body that carries them, which a round trip sends back, as
 * long as each is of its type.
 */
const zServerWritten = z
  .object({
    createdAt: dateTime,
    createdBy: zUser,
    deletable: z.boolean(),
    id: z.string(),
    stageSince: dateTime,
    updatedAt: dateTime,
    updatedBy: zUser,
  })
  .partial();

/** A null for a member the schema does not require is read as the member left out. */
function withoutNulls(body: unknown, optional: readonly string[]): unknown {
  if (!isRecord(body)) {
    return body;
  }

  return Object.fromEntries(
    Object.entries(body).filter(
      ([key, value]) => value !== null || !optional.includes(key),
    ),
  );
}

/** A member of an object the schema does not have, each located under `location`. */
function unexpectedMembers(
  object: unknown,
  members: ReadonlySet<string>,
  location: string,
): ErrorDetail[] {
  if (!isRecord(object)) {
    return [];
  }

  return Object.keys(object)
    .filter((key) => !members.has(key))
    .map((key) => ({
      location: `${location}.${key}`,
      message: 'unexpected property',
      value: object,
    }));
}

/** The body of a create or an update, checked as the API's schema checks it. */
export function checkFeatureBody(body: unknown): FeatureWritable {
  const input = withoutNulls(body, ['description', 'stage', 'tags', 'target']);
  const parsed = zFeatureWritable.safeParse(input);
  const written = isRecord(input) ? zServerWritten.safeParse(input) : parsed;
  const details = [
    ...(parsed.success ? [] : detailsOf(parsed.error, input, 'body')),
    ...(written === parsed || written.success
      ? []
      : detailsOf(written.error, input, 'body')),
    ...unexpectedMembers(input, FEATURE_MEMBERS, 'body'),
    ...unexpectedMembers(
      isRecord(input) ? input.target : undefined,
      TARGET_MEMBERS,
      'body.target',
    ),
  ];

  return details.length > 0 ? refuse(details) : (input as FeatureWritable);
}

/**
 * The body of a change of stage. A refusal at the note is answered with the
 * code of the operation, `ChangeFeatureStage.InvalidNote`, and keeps its
 * details.
 */
export function checkStageChangeBody(body: unknown): FeatureStageChange {
  const input = withoutNulls(body, ['note', 'releaseSlug']);
  const parsed = zFeatureStageChange.safeParse(input);
  const details = [
    ...(parsed.success ? [] : detailsOf(parsed.error, input, 'body')),
    ...unexpectedMembers(input, STAGE_CHANGE_MEMBERS, 'body'),
  ];
  if (details.length === 0) {
    return input as FeatureStageChange;
  }

  return refuse(
    details,
    details.some((detail) => detail.location === 'body.note')
      ? 'ChangeFeatureStage.InvalidNote'
      : 'UNPROCESSABLE',
  );
}

/**
 * The body of a link to a feature flag, which may be left out or empty: the
 * link then has no role. A refusal at the role is answered with the code of the
 * operation, `LinkFeatureToFlag.InvalidRole`, whatever it is that is wrong with
 * it, and keeps its details.
 */
export function checkFlagLinkBody(body: unknown): FeatureFlagLinkChange {
  if (body === undefined) {
    return {};
  }
  const input = withoutNulls(body, ['role']);
  const parsed = zFeatureFlagLinkChange.safeParse(input);
  const details = [
    ...(parsed.success ? [] : detailsOf(parsed.error, input, 'body')),
    ...unexpectedMembers(input, FLAG_LINK_MEMBERS, 'body'),
  ];
  if (details.length === 0) {
    return input as FeatureFlagLinkChange;
  }

  return refuse(
    details,
    details.some((detail) => detail.location === 'body.role')
      ? 'LinkFeatureToFlag.InvalidRole'
      : 'UNPROCESSABLE',
  );
}
