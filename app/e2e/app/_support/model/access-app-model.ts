import type {
  CreateRole,
  ManagedUser,
  Me,
  PageManagedUser,
  Role,
  RoleDefinition,
  UserAuthorization,
} from '@/api-client';
import { zManagedUser, zRole } from '@/api-client/zod.gen';
import { API_SCOPES } from '@/lib/api/scopes.gen';
import { parseContract } from '../contracts/openapi-contract';
import { ArmedProblems, type ArmedBillingProblem } from './armed-problems';
import { BillingProblem } from './billing-problem';

const clone = <T>(value: T): T => structuredClone(value);

/** What the mocks arm: the operations of the access page. */
export type AccessOperation =
  | 'createRole'
  | 'deleteRole'
  | 'getMe'
  | 'listRoles'
  | 'listUsers'
  | 'setUserEnabled'
  | 'updateRole';

export type AccessAppModelSeed = {
  /** The user the session signs in as: the one `GET /me` describes. */
  actorId: string;
  /** The roles of the organization, apart from the three built-in ones every organization has. */
  customRoles?: Role[];
  organizationId?: string;
  users: ManagedUser[];
};

export type SerializedAccessAppModel = {
  actorId: string;
  armedProblems?: Array<[AccessOperation, ArmedBillingProblem]>;
  customRoles: Role[];
  organizationId: string;
  users: ManagedUser[];
};

/**
 * The refusals of the access operations, as the API words them. Where each comes
 * from is in `api/internal/modules/users`:
 * - `management/handler.go` `managementError`: the user and permission refusals;
 * - `management/roles.go` `roleError`: the role refusals.
 * The last administrator is a refusal the console meets only through a change made
 * elsewhere: the API raises it for a user it finds to be the last enabled
 * administrator when it writes, and only an administrator may write to one, so
 * the other administrator, the caller, would be enabled too, unless the caller
 * targets themselves, which the console does not offer. A spec arms it with
 * `refuseNext` to show what the console does with it.
 */
export const ACCESS_REFUSALS = {
  cannotDelegate: {
    code: 'Users.CannotDelegate',
    detail: 'Cannot manage or delegate permissions not held',
    status: 403,
  },
  lastAdministrator: {
    code: 'Users.LastAdministrator',
    detail: 'The last administrator cannot be demoted or disabled',
    status: 409,
  },
  missingPermission: {
    code: 'Users.MissingPermission',
    detail: 'Missing required stored user-management permission',
    status: 403,
  },
  roleInUse: {
    code: 'Users.RoleInUse',
    detail: 'Role is assigned to users',
    status: 409,
  },
} as const satisfies Record<string, ArmedBillingProblem>;

export type AccessRefusal = keyof typeof ACCESS_REFUSALS;

const refuse = (refusal: ArmedBillingProblem): never => {
  throw new BillingProblem(refusal.status, refusal.code, refusal.detail);
};

const refuseInvalidRole = (reason: string): never =>
  refuse({
    code: 'Users.InvalidRole',
    detail: `invalid stored or requested authorization: ${reason}`,
    status: 400,
  });

const ADMINISTRATOR = 'administrator';
// api/internal/modules/users/schema/role.go, `roleSlug` and `ValidRoleSlug`.
const ROLE_SLUG = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const validRoleSlug = (slug: string) =>
  slug.length <= 64 && ROLE_SLUG.test(slug);

/**
 * api/internal/modules/users/schema/role.go `RoleTemplates`: the three built-in
 * roles, which are not stored and cannot be changed. The viewer holds every read
 * scope and the editor every write scope, as the API builds them.
 */
function roleTemplates(): Role[] {
  return [
    {
      builtIn: true,
      description: 'Full organization access and user/role administration',
      isAdministrator: true,
      name: 'Administrator',
      permissions: ['write:*'],
      slug: ADMINISTRATOR,
    },
    {
      builtIn: true,
      description: 'Read organization resources',
      isAdministrator: false,
      name: 'Viewer',
      permissions: API_SCOPES.filter((scope) => scope.startsWith('read:')),
      slug: 'viewer',
    },
    {
      builtIn: true,
      description: 'Read and write organization resources',
      isAdministrator: false,
      name: 'Editor',
      permissions: API_SCOPES.filter((scope) => scope.startsWith('write:')),
      slug: 'editor',
    },
  ];
}
const BUILT_IN_SLUGS = roleTemplates().map((role) => role.slug);

/** api/pkg/scope/scope.go `HasScope`: a wildcard, the scope itself, or the write that implies a read. */
function hasScope(held: readonly string[], required: string) {
  return held.some(
    (scope) =>
      scope === required ||
      scope === 'write:*' ||
      (scope === 'read:*' && required.startsWith('read:')) ||
      (required.startsWith('read:') &&
        scope === `write:${required.slice('read:'.length)}`),
  );
}
const hasAllScopes = (held: readonly string[], required: readonly string[]) =>
  required.every((scope) => hasScope(held, scope));

/** The reason a set of permissions is not valid, as `validatePermissions` words it; nothing when it is. */
const invalidPermission = (permissions: readonly string[]) => {
  const unknown = permissions.find(
    (permission) => !API_SCOPES.includes(permission as never),
  );

  return unknown === undefined
    ? undefined
    : `invalid organization permission: ${JSON.stringify(unknown)}`;
};

/** `RoleDefinition.Validate`: the reason a name, a description and permissions are not a role; nothing when they are. */
const invalidRoleDefinition = (definition: RoleDefinition) =>
  definition.name.trim() === '' ||
  Array.from(definition.name).length > 200 ||
  Array.from(definition.description).length > 1000
    ? 'a role name (1-200 characters) and description (up to 1000 characters) are required'
    : invalidPermission(definition.permissions);

/** `UserAuthorization.Validate`: the syntax of an assignment. */
function invalidAssignment(assignment: UserAuthorization) {
  const slug = assignment.roles.find((role) => !validRoleSlug(role));

  return slug === undefined
    ? invalidPermission(assignment.permissions)
    : `invalid role slug: ${JSON.stringify(slug)}`;
}

/** `UserAuthorization.EffectiveScopes`: what an assignment grants; nothing when it is disabled or invalid. */
function effectiveScopes(assignment: UserAuthorization, roles: Role[]) {
  if (!assignment.enabled || invalidAssignment(assignment) !== undefined) {
    return [];
  }
  const grants = ['read:profile', ...assignment.permissions];
  for (const slug of assignment.roles) {
    const role = roles.find((candidate) => candidate.slug === slug);
    if (
      !role ||
      (!role.builtIn &&
        (role.isAdministrator || invalidPermission(role.permissions)))
    ) {
      return [];
    }
    grants.push(...role.permissions);
  }
  if (assignment.roles.includes(ADMINISTRATOR)) {
    return ['write:*'];
  }

  return [...new Set(grants)].sort();
}

const encodeCursor = (id: string) =>
  btoa(JSON.stringify({ id }))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

function decodeCursor(cursor: string): string {
  try {
    const key = JSON.parse(
      atob(cursor.replaceAll('-', '+').replaceAll('_', '/')),
    ) as { id?: unknown };
    if (typeof key.id === 'string' && key.id !== '') {
      return key.id;
    }
  } catch {
    // Not a cursor of this endpoint.
  }

  return refuse({
    code: 'Users.InvalidCursor',
    detail: 'Invalid users cursor',
    status: 400,
  });
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/**
 * The access operations of the Core API: who the session is (`GET /me`), the
 * users and the roles of the organization, disabling or re-enabling a user,
 * creating, replacing and deleting a role. Written by hand from
 * `api/internal/modules/users` (the handlers `getme`, `listusers`, `listroles`,
 * `setuserenabled`, `createrole`, `updaterole` and `deleterole`, over
 * `infrastructure/storage` and `management`), and answers as they do:
 * - every operation but `GET /me` reads what the caller holds from the store,
 *   never from the token: `read:users` to list, `write:users` to write, and a
 *   caller who is disabled or has left holds nothing (403 `Users.MissingPermission`);
 * - a write is done on behalf of the caller, who must hold everything the user
 *   or the role they touch holds (403 `Users.CannotDelegate`), which is why only
 *   an administrator may touch one;
 * - a role assigned to a user, disabled or not, is not deleted (409
 *   `Users.RoleInUse`), a built-in role is not touched (409 `Users.BuiltInRole`),
 *   a role is not replaced for a user it would grant more than the caller holds
 *   (403 `Users.CannotDelegate`), and the last enabled administrator is not
 *   disabled (409 `Users.LastAdministrator`).
 *
 * The profile and the assignments of a user are not served: the specs that use
 * this model do not edit them. `assignExternally` stands for another administrator
 * changing the world while a page is open; push it to the running page with
 * `updateMswMocks(page, 'access', model)`.
 */
export class AccessAppModel {
  private readonly actorId: string;
  private customRoles: Role[];
  private readonly organizationId: string;
  private readonly problems = new ArmedProblems<AccessOperation>();
  private users: ManagedUser[];

  constructor(seed: AccessAppModelSeed) {
    this.actorId = seed.actorId;
    this.organizationId =
      seed.organizationId ?? '0c5f2b9e-6d5e-4f43-9c1d-3a7a9d1e2b10';
    this.users = clone(seed.users).map((user) =>
      parseContract(zManagedUser, user, `AccessAppModel user ${user.name}`),
    );
    this.customRoles = clone(seed.customRoles ?? []).map((role) =>
      parseContract(zRole, role, `AccessAppModel role ${role.slug}`),
    );
    if (!this.users.some((user) => user.id === this.actorId)) {
      throw new Error(`AccessAppModel: no user ${this.actorId} to sign in as`);
    }
  }

  static fromSerialized(state: SerializedAccessAppModel) {
    const model = new AccessAppModel(state);
    for (const [operation, problem] of state.armedProblems ?? []) {
      model.problems.arm(operation, problem);
    }

    return model;
  }

  serializeForMsw(): SerializedAccessAppModel {
    return {
      actorId: this.actorId,
      armedProblems: this.problems.serialize(),
      customRoles: clone(this.customRoles),
      organizationId: this.organizationId,
      users: clone(this.users),
    };
  }

  /** The next call of `operation` is refused, as the API refuses it for `refusal`. */
  refuseNext(
    operation: AccessOperation,
    refusal: AccessRefusal | ArmedBillingProblem,
  ) {
    this.problems.arm(
      operation,
      typeof refusal === 'string' ? ACCESS_REFUSALS[refusal] : refusal,
    );
  }

  /**
   * Another administrator gives a user a role while a page is open: a change that
   * is not a write of the page.
   */
  assignExternally(userId: string, roleSlug: string) {
    const user = this.find(userId);
    if (!user) throw new Error(`AccessAppModel: no user ${userId}`);
    user.authorization.roles = [...user.authorization.roles, roleSlug];
  }

  // --- What the API holds ---------------------------------------------------------

  private find(userId: string) {
    return this.users.find((user) => user.id === userId);
  }

  /** `Roles`: the built-in templates, then the organization's own by slug. */
  private roles(): Role[] {
    return [
      ...roleTemplates(),
      ...clone(this.customRoles).sort((a, b) => a.slug.localeCompare(b.slug)),
    ];
  }

  /** The user as `GetOrganizationUser` reads them; the API answers 404 `Users.NotFound` for one it does not find. */
  private target(userId: string): ManagedUser {
    return (
      this.find(userId) ??
      refuse({
        code: 'Users.NotFound',
        detail: 'User not found in this organization',
        status: 404,
      })
    );
  }

  /**
   * `RequirePermission`: the scopes the caller holds, from the store, when they
   * hold `required`. A caller who is disabled holds none.
   */
  private requirePermission(required: string): string[] {
    const actor = this.find(this.actorId);
    const grants = actor
      ? effectiveScopes(actor.authorization, this.roles())
      : [];

    return hasScope(grants, required)
      ? grants
      : refuse(ACCESS_REFUSALS.missingPermission);
  }

  /** `validateAssignment` (infrastructure/storage/role.go): every role named is one of the organization. */
  private requireValidAssignment(assignment: UserAuthorization, roles: Role[]) {
    const reason =
      invalidAssignment(assignment) ??
      assignment.roles
        .map((slug) =>
          roles.some((role) => role.slug === slug)
            ? undefined
            : `unknown organization role ${JSON.stringify(slug)}`,
        )
        .find((message) => message !== undefined);
    if (reason !== undefined) {
      refuse({
        code: 'Users.InvalidAuthorization',
        detail: `invalid stored or requested authorization: ${reason}`,
        status: 400,
      });
    }
  }

  /** `requireAssignmentAuthority`: the caller holds everything the assignment would grant, enabled or not. */
  private requireAssignmentAuthority(
    grants: string[],
    assignment: UserAuthorization,
    roles: Role[],
  ) {
    this.requireValidAssignment(assignment, roles);
    const held = effectiveScopes({ ...assignment, enabled: true }, roles);
    if (!hasAllScopes(grants, held)) {
      refuse(ACCESS_REFUSALS.cannotDelegate);
    }
  }

  // --- The operations -------------------------------------------------------------

  /**
   * `GET /me` (getme, `management.Me`): the caller, the roles and permissions of
   * the organization, and the scopes the caller holds. A caller who is disabled
   * is not found.
   */
  getMe(): Me {
    this.problems.consume('getMe');
    const actor = this.target(this.actorId);
    if (!actor.authorization.enabled) {
      return refuse({
        code: 'Users.NotFound',
        detail: 'User not found in this organization',
        status: 404,
      });
    }
    const roles = this.roles();
    this.requireValidAssignment(actor.authorization, roles);

    return clone({
      availablePermissions: [...API_SCOPES],
      availableRoles: roles,
      organizationId: this.organizationId,
      scopes: effectiveScopes(actor.authorization, roles),
      user: actor,
    });
  }

  /**
   * `GET /users` (listusers, `management.List`): `read:users`, by id, a page at a
   * time: `limit` (50 by default, 200 at most) and the cursor of the last id.
   */
  listUsers({
    cursor,
    limit,
  }: { cursor?: string | null; limit?: number | null } = {}): PageManagedUser {
    this.problems.consume('listUsers');
    this.requirePermission('read:users');
    const after = cursor ? decodeCursor(cursor) : undefined;
    const size = Math.min(Math.max(limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
    const rows = [...this.users]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .filter((user) => after === undefined || user.id > after);
    const items = clone(rows.slice(0, size));
    const hasMore = rows.length > size;
    const last = items.at(-1);

    return hasMore && last
      ? { hasMore, items, nextCursor: encodeCursor(last.id) }
      : { hasMore: false, items };
  }

  /** `GET /roles` (listroles, `management.ListRoles`): `read:users`. */
  listRoles(): Role[] {
    this.problems.consume('listRoles');
    this.requirePermission('read:users');

    return this.roles();
  }

  /**
   * `POST /roles` (createrole, storage `CreateRole`): `write:users`, a slug that is
   * not a built-in role's, a name and permissions that are valid and that the
   * caller holds themselves; a slug already taken is a conflict.
   */
  createRole(input: CreateRole): Role {
    this.problems.consume('createRole');
    const grants = this.requirePermission('write:users');
    if (BUILT_IN_SLUGS.includes(input.slug)) {
      refuse({
        code: 'Users.BuiltInRole',
        detail: 'Built-in roles are immutable',
        status: 409,
      });
    }
    const invalid = validRoleSlug(input.slug)
      ? invalidRoleDefinition(input)
      : 'invalid role slug';
    if (invalid !== undefined) {
      refuseInvalidRole(invalid);
    }
    if (!hasAllScopes(grants, input.permissions)) {
      refuse(ACCESS_REFUSALS.cannotDelegate);
    }
    if (this.customRoles.some((role) => role.slug === input.slug)) {
      refuse({
        code: 'Users.RoleAlreadyExists',
        detail: 'Role slug already exists',
        status: 409,
      });
    }
    const role: Role = {
      builtIn: false,
      description: input.description,
      isAdministrator: false,
      name: input.name,
      permissions: [...input.permissions],
      slug: input.slug,
    };
    this.customRoles.push(role);

    return clone(role);
  }

  /**
   * `PUT /roles/{slug}` (updaterole, storage `UpdateRole`): `write:users`, a role of
   * the organization that is not built in, a name, a description and permissions
   * that are valid. The caller holds the permissions the role has now and the ones
   * it is given, and everything each user who holds the role would be granted
   * before and after, enabled or not.
   */
  updateRole(slug: string, input: RoleDefinition): Role {
    this.problems.consume('updateRole');
    const grants = this.requirePermission('write:users');
    if (BUILT_IN_SLUGS.includes(slug)) {
      refuse({
        code: 'Users.BuiltInRole',
        detail: 'Built-in roles are immutable',
        status: 409,
      });
    }
    const invalid = invalidRoleDefinition(input);
    if (invalid !== undefined) {
      refuseInvalidRole(invalid);
    }
    const role =
      this.customRoles.find((candidate) => candidate.slug === slug) ??
      refuse({
        code: 'Users.RoleNotFound',
        detail: 'Role not found in this organization',
        status: 404,
      });
    if (!hasAllScopes(grants, role.permissions)) {
      refuse(ACCESS_REFUSALS.cannotDelegate);
    }
    if (!hasAllScopes(grants, input.permissions)) {
      refuse(ACCESS_REFUSALS.cannotDelegate);
    }
    const roles = this.roles();
    const proposed = roles.map((candidate) =>
      candidate.slug === slug
        ? { ...candidate, permissions: [...input.permissions] }
        : candidate,
    );
    for (const user of this.users) {
      if (user.authorization.roles.includes(slug)) {
        this.requireAssignmentAuthority(grants, user.authorization, roles);
        this.requireAssignmentAuthority(grants, user.authorization, proposed);
      }
    }
    role.description = input.description;
    role.name = input.name;
    role.permissions = [...input.permissions];

    return clone(role);
  }

  /**
   * `DELETE /roles/{slug}` (deleterole, storage `DeleteRole`): `write:users`, a role
   * of the organization that is not built in, whose permissions the caller holds,
   * and that no user holds, disabled or not.
   */
  deleteRole(slug: string): void {
    this.problems.consume('deleteRole');
    const grants = this.requirePermission('write:users');
    if (BUILT_IN_SLUGS.includes(slug)) {
      refuse({
        code: 'Users.BuiltInRole',
        detail: 'Built-in roles are immutable',
        status: 409,
      });
    }
    const role = this.customRoles.find((candidate) => candidate.slug === slug);
    if (!role) {
      refuse({
        code: 'Users.RoleNotFound',
        detail: 'Role not found in this organization',
        status: 404,
      });
    }
    if (!hasAllScopes(grants, role!.permissions)) {
      refuse(ACCESS_REFUSALS.cannotDelegate);
    }
    if (this.users.some((user) => user.authorization.roles.includes(slug))) {
      refuse(ACCESS_REFUSALS.roleInUse);
    }
    this.customRoles = this.customRoles.filter(
      (candidate) => candidate.slug !== slug,
    );
  }

  /**
   * `PATCH /users/{id}/enabled` (setuserenabled, storage `SetEnabled` then
   * `ReplaceAuthorization`): `write:users`, a user the caller holds everything of,
   * roles and permissions kept as they are. The last enabled administrator is not
   * disabled.
   */
  setUserEnabled(userId: string, enabled: boolean): UserAuthorization {
    this.problems.consume('setUserEnabled');
    const grants = this.requirePermission('write:users');
    const user = this.target(userId);
    const roles = this.roles();
    const next: UserAuthorization = { ...clone(user.authorization), enabled };
    this.requireAssignmentAuthority(grants, user.authorization, roles);
    this.requireAssignmentAuthority(grants, next, roles);
    const administrators = this.users.filter(
      (candidate) =>
        candidate.authorization.enabled &&
        candidate.authorization.roles.includes(ADMINISTRATOR),
    );
    const staysAdministrator =
      next.enabled && next.roles.includes(ADMINISTRATOR);
    if (
      user.authorization.enabled &&
      user.authorization.roles.includes(ADMINISTRATOR) &&
      !staysAdministrator &&
      administrators.length <= 1
    ) {
      refuse(ACCESS_REFUSALS.lastAdministrator);
    }
    user.authorization = next;

    return clone(next);
  }
}
