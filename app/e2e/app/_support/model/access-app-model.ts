import type { ManagedUser, Me, Role } from '@/api-client';
import { zCreateRole, zRoleDefinition } from '@/api-client/zod.gen';
import { parseContract } from '../contracts/openapi-contract';

export type SerializedAccessAppModel = {
  availablePermissions: string[];
  me: Me['user'];
  roles: Role[];
  scopes: string[];
  users: ManagedUser[];
};

export type AccessAppModelSeed = {
  /** What a role can be given: the scopes the actor may delegate. */
  availablePermissions: string[];
  /** The user the session belongs to; it is one of `users`. */
  me: Me['user'];
  roles: Role[];
  /** The scopes of the session. */
  scopes: string[];
  users: ManagedUser[];
};

const clone = <T>(value: T): T => structuredClone(value);

/**
 * The users and the roles of the organization, as the page of access reads them, and the roles a
 * session writes: it creates, changes and deletes a role. A user is read, and changed from its own
 * sheet by writes this model does not serve.
 */
export class AccessAppModel {
  private readonly availablePermissions: string[];
  private readonly me: Me['user'];
  private roles: Role[];
  private readonly scopes: string[];
  private readonly users: ManagedUser[];

  constructor(seed: AccessAppModelSeed) {
    this.availablePermissions = [...seed.availablePermissions];
    this.me = clone(seed.me);
    this.roles = clone(seed.roles);
    this.scopes = [...seed.scopes];
    this.users = clone(seed.users);
  }

  static fromSerialized(state: SerializedAccessAppModel) {
    return new AccessAppModel(state);
  }

  serializeForMsw(): SerializedAccessAppModel {
    return {
      availablePermissions: [...this.availablePermissions],
      me: clone(this.me),
      roles: clone(this.roles),
      scopes: [...this.scopes],
      users: clone(this.users),
    };
  }

  getMe(): Me {
    return {
      availablePermissions: [...this.availablePermissions],
      availableRoles: clone(this.roles),
      organizationId: 'organization-e2e',
      scopes: [...this.scopes],
      user: clone(this.me),
    };
  }

  listUsers(): ManagedUser[] {
    return clone(this.users);
  }

  listRoles(): Role[] {
    return clone(this.roles);
  }

  createRole(body: unknown): Role {
    const input = parseContract(
      zCreateRole,
      body as {
        description: string;
        name: string;
        permissions: string[];
        slug: string;
      },
      'AccessAppModel.createRole body',
    );

    if (this.roles.some((role) => role.slug === input.slug)) {
      throw Object.assign(new Error(`Role "${input.slug}" already exists`), {
        httpStatus: 409,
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

    this.roles.push(role);

    return clone(role);
  }

  updateRole(slug: string, body: unknown): Role {
    const input = parseContract(
      zRoleDefinition,
      body as { description: string; name: string; permissions: string[] },
      'AccessAppModel.updateRole body',
    );
    const role = this.findRole(slug);

    role.description = input.description;
    role.name = input.name;
    role.permissions = [...input.permissions];

    return clone(role);
  }

  deleteRole(slug: string) {
    this.findRole(slug);
    this.roles = this.roles.filter((role) => role.slug !== slug);
  }

  private findRole(slug: string): Role {
    const role = this.roles.find((entry) => entry.slug === slug);

    if (!role) {
      throw new Error(`Role "${slug}" not found`);
    }

    return role;
  }
}
