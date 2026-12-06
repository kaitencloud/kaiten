# Users and roles

`/settings/access` manages active human memberships in the current organization.
Users and Roles tabs, filters and editors are URL-backed (`tab`, `q`, `status`,
`manageUser`, `manageRole`, `createRole`) so navigation and browser back keep context.

Core's current stored scopes control this console: `read:users` opens the directory
and read-only details; `write:users` enables management. Both can come from custom
role groups. No JWT claims are read. Editing and delegation require the caller
to hold the target's current and requested authority; higher-privilege targets
and unowned grants are read-only/unavailable. The protected Administrator role
still grants full access. Loading, errors and missing editor targets are explicit.

Users have locally managed global name/email, assigned named roles, additive direct
scopes and separate organization enablement. The role matrix shows None/Read/Read &
write; None removes only the direct grant, not inherited access. Role definitions
are editable scope groups; built-in system templates are read-only. Deleting an
assigned role and demoting/disabling the last administrator are refused server-side.

Generated REST operations and schemas own the contract. The users directory
refetches on entry/remount and every 30 seconds while observed and the page is
visible; it does not poll in the background. Mutations invalidate users,
roles and `/me`, including failed attempts, to refresh the server's current state.
Enablement and assignment edits each use atomic PATCH. Status changes preserve roles, and role edits preserve current enablement, so concurrent administrator changes cannot silently re-enable a disabled member.
Local development shows a current Core-verified Administrator/Member header badge,
not a role label inferred from the development token file.

The editors (a user's sheet, a role's dialog and the creation of a role) are left by
going back to where they were opened from, or, when the address was opened directly, by
the same tab and filters without the editor's parameters taking its place
([dialog via route](../../../docs/03-patterns/dialog-via-route.md#leaving-the-dialog)).
`routes/settings/access.tsx` gives `useRouteDialog` the path the person is on and the
parameters of the open editor, and hands `AccessPage` the `onCloseEditor` that leaves;
a change of tab, which also drops the editor, is a navigation of its own
(`onSearchChange`) and not a close.

Tests cover route normalization, permission inheritance/matrix transformations,
contract validation, filtering, conflict explanations and query invalidation.
`components/access-page.requests.test.tsx` renders the real page against Mock Service
Worker: disabling a user, deleting a role, the 409 refusals that keep an editor open,
what a directory reader or a limited manager can and cannot change, and the page asking
the route to leave once when an editor, or the notice of a user that does not exist, is
closed. `app/src/routes/settings/-access.test.tsx` proves how the route then leaves the
editors, and `app/e2e/app/access/access.editors.dialog-leaving.spec.ts` does it end to end.

## Form refinements

Role details show the immutable identifier below Name as read-only metadata; new
roles use an aligned full-width identifier input. User profile email is explicitly
required and uses email keyboard/autocomplete semantics. Editors protect dirty
changes on Close, Escape and backdrop dismissal, and wait for access mutations
to finish. Saving access leaves the drawer open and preserves unsaved profile
changes. Confirmation labels name their action and distinguish deletion from
ordinary access updates; role/direct-scope changes are summarized before saving.

The profile (name and e-mail) is replaced as a whole by `PUT /users/{id}`, so saving it
goes through `saveProfileOnFresh` (`user-management.api.ts`): the user is read again and
only the field the form changed is put on top of it (see
[forms](../../../docs/03-patterns/forms.md#updating-an-object-the-api-replaces-as-a-whole)).
The form compares with what it opened with, then with what it saved.

Effective access is shown by resource, including role/direct provenance;
administrator authority is described as full access rather than one wildcard
scope. Error summaries receive focus, lazy form fields reserve loading space,
and editor motion honors reduced-motion preferences. Permission controls keep
compact desktop sizing while increasing coarse-pointer targets.

## Administrator continuity

The first administrator can assign the built-in Administrator role to any other
enabled human member. Every delegated administrator can manage users and roles,
appoint further administrators and manage the original administrator. Bootstrap
only chooses the first administrator; it does not reserve exclusive authority.
The last-administrator guard refuses removing the final enabled administrator,
not adding another one. The console warns when only one administrator remains
and offers Grant administrator access in another user's access editor.
