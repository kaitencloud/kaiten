import { Eye, Table2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GradientButton } from '@/components/gradient-button';
import { ViewSwitch } from '@/components/view-switch';
import { useCanPerform } from '@/domains/billing';
import { FilterTableLayout } from '@/functionals/table';
import type { CustomersView } from '../schemas/customers-search.schema';

type CustomersToolbarActionsProps = {
  onViewChange: (view: CustomersView) => void;
  view: CustomersView;
};

/**
 * The actions at the right of the toolbar of the Customers page, the same in the table
 * and in the customers to watch so that they stay where they are when the view changes:
 * the switch of the views, then the button that creates a customer.
 */
export function CustomersToolbarActions({
  onViewChange,
  view,
}: CustomersToolbarActionsProps) {
  const { t } = useTranslation();
  const mayCreate = useCanPerform('customers.create');

  return (
    <FilterTableLayout.Actions className="gap-2">
      <ViewSwitch
        label={t('Pages.Customers.Views.label')}
        onChange={onViewChange}
        value={view}
        views={[
          {
            icon: Table2,
            id: 'table',
            label: t('Pages.Customers.Views.table'),
          },
          { icon: Eye, id: 'watch', label: t('Pages.Customers.Views.watch') },
        ]}
      />
      {mayCreate ? (
        <GradientButton
          to="/customers/new"
          label={t('Pages.Customers.Mutation.titleNew')}
        />
      ) : null}
    </FilterTableLayout.Actions>
  );
}
