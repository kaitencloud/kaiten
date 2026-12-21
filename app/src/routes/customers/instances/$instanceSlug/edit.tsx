import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/customers/instances/$instanceSlug/edit')(
  {
    // An old link to edit an instance: its fields are edited in place on its
    // page, which this leads to.
    beforeLoad: ({ params: { instanceSlug } }) => {
      throw redirect({
        to: '/customers/instances/$instanceSlug',
        params: { instanceSlug },
        replace: true,
      });
    },
  },
);
