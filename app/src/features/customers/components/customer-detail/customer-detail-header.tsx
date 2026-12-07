import { Button } from '@/components/ui/button';
import { Link, useNavigate } from '@tanstack/react-router';
import { Pencil, Trash } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Customer } from '@/api-client';
import { DestructiveActionButton } from '@/components/destructive-action-button';
import { useCanPerform } from '@/domains/billing';
import {
  EditableTitle,
  Page,
  PageActionsMenu,
  type PageMenuAction,
} from '@/functionals/page';
import { dataModelIcons } from '@/lib/data-model-icons';
import { getCustomerDetailTarget } from '../../utils/customer-path';
import { useCustomerFormMutations } from '../customer-form.mutations';
import {
  customerFormValuesToUpdateBody,
  customerToFormValues,
} from '../customer-form.shared';

type CustomerDetailHeaderProps = {
  customer: Customer;
  hasActiveInstances: boolean;
  isDeleting: boolean;
  isInstancesLoading: boolean;
  onDelete: () => void;
};

export const CustomerDetailHeader = ({
  customer,
  hasActiveInstances,
  isDeleting,
  isInstancesLoading,
  onDelete,
}: CustomerDetailHeaderProps) => {
  const { t } = useTranslation();
  const { updateMutation } = useCustomerFormMutations(customer);
  const mayUpdate = useCanPerform('customers.update');
  const mayDelete = useCanPerform('customers.delete');
  const navigate = useNavigate();
  const deleteDisabled = isDeleting || isInstancesLoading || hasActiveInstances;
  // The same explanation as the customers list's delete action.
  const deleteDisabledReason = hasActiveInstances
    ? t('Pages.Customers.Table.warningDelete')
    : undefined;
  // On a phone, Edit and Delete sit in a menu beside the title instead of a
  // line of buttons of their own under it.
  const phoneActions: PageMenuAction[] = [
    ...(mayUpdate
      ? [
          {
            id: 'edit',
            label: t('Common.edit'),
            icon: Pencil,
            onSelect: () =>
              void navigate({
                ...getCustomerDetailTarget(customer.slug!),
                search: { mode: 'configure' },
              }),
          },
        ]
      : []),
    ...(mayDelete
      ? [
          {
            id: 'delete',
            label: t('Common.delete'),
            icon: Trash,
            destructive: true,
            disabled: deleteDisabled,
            hint: deleteDisabledReason,
            confirm: {
              title: t('Common.confirmDeleteTitle'),
              description: t('Common.confirmDeleteDescription', {
                name: customer.name,
              }),
              cancelLabel: t('Common.cancel'),
              confirmLabel: t('Common.confirm'),
            },
            onSelect: onDelete,
          },
        ]
      : []),
  ];

  const handleRename = async (name: string) => {
    const values = customerToFormValues(customer);
    await updateMutation.mutateAsync({
      customerSlug: customer.slug!,
      edited: customerFormValuesToUpdateBody({ ...values, name }),
      opened: customerFormValuesToUpdateBody(values),
    });
  };

  return (
    <Page.Header>
      <div className="flex min-w-0 items-center gap-2 max-md:w-full">
        <Page.IconHeading
          className="min-w-0"
          icon={dataModelIcons.customer}
          title={
            <EditableTitle
              value={customer.name}
              onSave={handleRename}
              label={t('Pages.Customers.Detail.editName', 'Edit name')}
              disabled={!mayUpdate}
            />
          }
          size="xl"
        />
        <PageActionsMenu actions={phoneActions} />
      </div>

      <Page.Actions className="max-md:hidden">
        <div className="flex items-center gap-2">
          {mayUpdate ? (
            <Button
              variant="outline"
              className="gap-2"
              nativeButton={false}
              role="link"
              render={
                <Link
                  {...getCustomerDetailTarget(customer.slug!)}
                  search={{ mode: 'configure' }}
                >
                  <Pencil className="size-4" />
                  {t('Common.edit')}
                </Link>
              }
            />
          ) : null}
          {mayDelete ? (
            <DestructiveActionButton
              label={t('Common.delete')}
              title={t('Common.confirmDeleteTitle')}
              description={t('Common.confirmDeleteDescription', {
                name: customer.name,
              })}
              cancelLabel={t('Common.cancel')}
              confirmLabel={t('Common.confirm')}
              onConfirm={onDelete}
              disabled={deleteDisabled}
              disabledReason={deleteDisabledReason}
            />
          ) : null}
        </div>
      </Page.Actions>
    </Page.Header>
  );
};
