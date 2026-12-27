import { createFileRoute, notFound } from '@tanstack/react-router';
import { z } from 'zod';
import {
  AddonFormDialog,
  AddonsPageContent,
  addonFamiliesQueryOptions,
} from '@/features/addons';
import { BillingNotFound, requireBillingCapability } from '@/domains/billing';
import { useRouteDialog } from '@/hooks/use-route-dialog';
import i18n from '@/lib/i18n/config';
import { searchValueAsText } from '@/lib/search-param';

// `?family=<slug>` makes the dialog the next version of that family; without it, it
// opens a new family.
const newAddonSearchSchema = z.object({
  family: z.preprocess(searchValueAsText, z.string().optional()),
});

export const Route = createFileRoute('/catalog/addons/new/')({
  component: NewAddonRoute,
  notFoundComponent: BillingNotFound,
  pendingComponent: () => null,
  validateSearch: (search) => newAddonSearchSchema.parse(search),
  beforeLoad: async ({ context, search }) => {
    await requireBillingCapability(context.queryClient, 'addons');
    const families = await context.queryClient.ensureQueryData(
      addonFamiliesQueryOptions,
    );
    const family = search.family
      ? families.items.find((candidate) => candidate.slug === search.family)
      : undefined;
    if (search.family && !family) {
      throw notFound();
    }

    return {
      family,
      getTitle: () =>
        family
          ? i18n.t('Pages.Addons.Form.titleNewVersion', {
              name: family.currentVersion?.name ?? family.slug,
            })
          : i18n.t('Pages.Addons.Form.titleNew'),
    };
  },
});

function NewAddonRoute() {
  const { family } = Route.useRouteContext();
  // The path of this route, not the router's current one: the dialog is still drawn while the page
  // the person went back to loads, and it must not take that page for its own address.
  const dialog = useRouteDialog({ pathname: Route.fullPath });

  return (
    <AddonsPageContent>
      <AddonFormDialog
        family={family}
        // The list is the page beneath the dialog, which drops the family it was opened for.
        onClose={() => {
          dialog.leave({ to: '/catalog/addons' });
        }}
        // Lands on the version that was just made, in the place of the dialog's entry: a draft is
        // for giving it its entitlements, its prices and the licenses it fits.
        onSaved={(created) => {
          dialog.replaceWith({
            params: { addonSlug: created.slug },
            to: '/catalog/addons/$addonSlug',
          });
        }}
      />
    </AddonsPageContent>
  );
}
