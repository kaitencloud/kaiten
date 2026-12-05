import type { ManagedUser, Role } from '@/api-client';
import { AccessAppModel } from '../_support/model/access-app-model';

const AVAILABLE_PERMISSIONS = [
  'read:customers',
  'write:customers',
  'read:licenses',
  'write:licenses',
  'read:users',
  'write:users',
];

const user = (
  id: string,
  name: string,
  roles: string[],
  email = `${id}@acme.test`,
): ManagedUser => ({
  authorization: { enabled: true, permissions: [], roles },
  createdAt: '2026-09-01T09:00:00Z',
  email,
  externalId: `idp|${id}`,
  id,
  name,
});

const ADMINISTRATOR: Role = {
  builtIn: true,
  description: 'Full access to the organization',
  isAdministrator: true,
  name: 'Administrator',
  permissions: ['write:*'],
  slug: 'administrator',
};

const SUPPORT: Role = {
  builtIn: false,
  description: 'Reads the customers to answer them',
  isAdministrator: false,
  name: 'Support',
  permissions: ['read:customers'],
  slug: 'support',
};

/**
 * The organization of an administrator who manages its users and its roles. One of the users
 * and one of the roles have an identifier that reads as a number, which the router reads back as
 * a number when it stands unquoted in a search parameter.
 */
export function createAccessModel() {
  const ada = user('user-ada', 'Ada Lovelace', ['administrator']);

  return new AccessAppModel({
    availablePermissions: AVAILABLE_PERMISSIONS,
    me: ada,
    roles: [
      ADMINISTRATOR,
      SUPPORT,
      {
        ...SUPPORT,
        description: 'Reads the licenses of the year',
        name: 'Year role',
        permissions: ['read:licenses'],
        slug: '2024',
      },
    ],
    scopes: ['write:*'],
    users: [
      ada,
      user('user-grace', 'Grace Hopper', ['support']),
      user('2024', 'Numeric Nick', ['support']),
    ],
  });
}
