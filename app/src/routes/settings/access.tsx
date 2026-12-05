import { createFileRoute, useRouterState } from '@tanstack/react-router';
import {
  AccessPage,
  parseAccessSearch,
  type AccessSearch,
} from '@/features/user-management';
import { useRouteDialog } from '@/hooks/use-route-dialog';
import i18n from '@/lib/i18n/config';

export const Route = createFileRoute('/settings/access')({
  component: AccessRoute,
  validateSearch: parseAccessSearch,
  beforeLoad: () => ({ getTitle: () => i18n.t('Pages.Access.title') }),
});

/**
 * The parameters that open an editor, as text: the user or the role as the route's search holds
 * it, and `'true'` for the creation of a role. With no editor open it names a user with no text:
 * an absent parameter never matches, so no location is taken for an editor's.
 */
function editorParameters(search: AccessSearch) {
  const open = {
    ...(search.manageUser ? { manageUser: search.manageUser } : {}),
    ...(search.manageRole ? { manageRole: search.manageRole } : {}),
    ...(search.createRole ? { createRole: 'true' } : {}),
  };

  return Object.keys(open).length > 0 ? open : { manageUser: '' };
}

function AccessRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // The editors stand over whichever tab of the page the person is on, so the path is the one
  // they are on and the parameters are what tell an editor open.
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const dialog = useRouteDialog({
    pathname,
    search: editorParameters(search),
  });
  function changeSearch(next: AccessSearch) {
    const editorChanged =
      next.manageUser !== search.manageUser ||
      next.manageRole !== search.manageRole ||
      next.createRole !== search.createRole;
    void navigate({ search: next, replace: !editorChanged });
  }
  // The page without its editor, on the same tab and with the same filters, is the page beneath.
  // A change of tab that drops the editor is not a close: `changeSearch` writes it.
  function closeEditor() {
    dialog.leave({
      search: (previous) => ({
        ...previous,
        createRole: undefined,
        manageRole: undefined,
        manageUser: undefined,
      }),
      to: '.',
    });
  }
  return (
    <AccessPage
      search={search}
      onCloseEditor={closeEditor}
      onSearchChange={changeSearch}
    />
  );
}
