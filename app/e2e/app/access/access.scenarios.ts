import type { ManagedUser, Role } from '@/api-client';
import { AccessAppModel } from '../_support/model/access-app-model';
import { accessUserId } from './access.ids';

// The users and the roles of one organization, as the API holds them. A user is
// found by the name on their row, never by an id, unless a spec needs the id to
// read an address.

const person = (
  key: string,
  name: string,
  roles: string[],
  { enabled = true, id = accessUserId(key) } = {},
): ManagedUser => ({
  authorization: { enabled, permissions: [], roles },
  createdAt: '2026-03-02T09:00:00Z',
  email: `${key}@example.com`,
  externalId: `provider|${key}`,
  id,
  name,
});

const support: Role = {
  builtIn: false,
  description: 'Answers customers',
  isAdministrator: false,
  name: 'Support',
  permissions: ['read:customers'],
  slug: 'support',
};
const auditor: Role = {
  builtIn: false,
  description: 'Reads the audit trail',
  isAdministrator: false,
  name: 'Auditor',
  permissions: ['read:customers', 'read:organizations'],
  slug: 'auditor',
};
/** A role whose identifier reads as a number, like the user `2024` of the world below. */
const yearRole: Role = {
  ...support,
  description: 'Reads the licenses of the year',
  name: 'Year role',
  permissions: ['read:licenses'],
  slug: '2024',
};
/** What a reader of the directory holds: the lists, and nothing to change them with. */
const directoryReader: Role = {
  builtIn: false,
  description: 'Reads the users and the roles',
  isAdministrator: false,
  name: 'Directory reader',
  permissions: ['read:users'],
  slug: 'directory-reader',
};

/**
 * The organization of an administrator who manages its users and its roles, for the
 * specs that leave an editor of the page. One of the users and one of the roles have an
 * identifier that reads as a number, which the router reads back as a number when it
 * stands unquoted in a search parameter, and the users have the identifiers an address
 * names them by. The Support role is assigned and cannot be deleted; the Year role is
 * assigned to no one.
 */
export function createAccessModel() {
  return new AccessAppModel({
    actorId: 'user-ada',
    customRoles: [support, yearRole],
    users: [
      person('ada', 'Ada Lovelace', ['administrator'], { id: 'user-ada' }),
      person('grace', 'Grace Hopper', ['support'], { id: 'user-grace' }),
      person('nick', 'Numeric Nick', ['support'], { id: '2024' }),
    ],
  });
}

/**
 * Two administrators, a user with the Support role, and a disabled one. The
 * Support role is assigned and cannot be deleted; the Auditor role is assigned to
 * no one. The session is Ada Admin's, who holds everything.
 */
export function createAccessAdministratorModel() {
  return new AccessAppModel({
    actorId: accessUserId('ada'),
    customRoles: [support, auditor],
    users: [
      person('ada', 'Ada Admin', ['administrator']),
      person('bob', 'Bob Boss', ['administrator']),
      person('taylor', 'Taylor Target', ['support']),
      person('dana', 'Dana Departed', ['support'], { enabled: false }),
    ],
  });
}

/**
 * A session that reads the directory and writes nothing: Max Reader holds the
 * Directory reader role, which is `read:users` alone.
 */
export function createAccessReaderModel() {
  return new AccessAppModel({
    actorId: accessUserId('max'),
    customRoles: [support, directoryReader],
    users: [
      person('max', 'Max Reader', ['directory-reader']),
      person('ada', 'Ada Admin', ['administrator']),
      person('taylor', 'Taylor Target', ['support']),
    ],
  });
}
