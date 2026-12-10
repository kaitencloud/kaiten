import { useTranslation } from 'react-i18next';
import type { Instance } from '@/api-client';
import { DetailCard } from '@/functionals/detail-card';
import type { SaveInstanceFields } from '../../../../../hooks/use-instance-detail-view-model';
import {
  type InstanceCustomerOption,
  InstanceCustomerField,
  InstanceDescriptionField,
  InstanceLifecycleStageField,
  InstanceNameField,
} from './instance-info-fields';

type InstanceInfoCardProps = {
  createdByName: string;
  customerName?: string | null;
  customers: InstanceCustomerOption[];
  isLoadingCustomers: boolean;
  instance: Instance;
  updatedByName: string;
  formatDateTime: (value: string) => string;
  onSaveFields: SaveInstanceFields;
  onSaveLifecycleStage: (lifecycleStage: string) => Promise<void>;
  /** The fields are plain text: a session that may not update the instance. */
  readOnly: boolean;
};

export const InstanceInfoCard = ({
  createdByName,
  customerName,
  customers,
  isLoadingCustomers,
  instance,
  updatedByName,
  formatDateTime,
  onSaveFields,
  onSaveLifecycleStage,
  readOnly,
}: InstanceInfoCardProps) => {
  const { t } = useTranslation();

  return (
    <DetailCard>
      <DetailCard.Header>
        <div>
          <DetailCard.Title className="text-base">
            {t('Pages.Customers.Instances.Detail.instanceDetails.title')}
          </DetailCard.Title>
          <DetailCard.Description>
            {t('Pages.Customers.Instances.Detail.instanceDetails.description')}
          </DetailCard.Description>
        </div>
      </DetailCard.Header>
      <DetailCard.Content>
        <DetailCard.Rows>
          <DetailCard.Row
            label={t('Pages.Customers.Instances.Detail.fields.name')}
            value={
              <InstanceNameField
                instance={instance}
                onSaveFields={onSaveFields}
                disabled={readOnly}
              />
            }
          />
          <DetailCard.Row
            align="start"
            label={t('Pages.Customers.Instances.Detail.fields.description')}
            value={
              <InstanceDescriptionField
                instance={instance}
                onSaveFields={onSaveFields}
                disabled={readOnly}
              />
            }
            valueClassName="max-w-xl"
          />
          <DetailCard.Row
            label={t('Pages.Customers.Instances.Detail.fields.customer')}
            value={
              <InstanceCustomerField
                instance={instance}
                onSaveFields={onSaveFields}
                disabled={readOnly}
                customerName={customerName}
                customers={customers}
                isLoadingCustomers={isLoadingCustomers}
              />
            }
          />
          <DetailCard.Row
            label={t(
              'Pages.Customers.Instances.Detail.lifecycleStageEditor.label',
            )}
            value={
              <InstanceLifecycleStageField
                instance={instance}
                onSaveLifecycleStage={onSaveLifecycleStage}
                disabled={readOnly}
              />
            }
          />
        </DetailCard.Rows>

        <DetailCard.Divider />

        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">
              {t('Pages.Customers.Instances.Detail.audit.createdAt')}
            </p>
            <p className="text-sm">{formatDateTime(instance.createdAt)}</p>
            {createdByName ? (
              <p className="text-xs text-muted-foreground">
                {t('Pages.Customers.Instances.Detail.audit.by')} {createdByName}
              </p>
            ) : null}
          </div>
          <div className="space-y-1 text-right">
            <p className="text-xs text-muted-foreground">
              {t('Pages.Customers.Instances.Detail.audit.updatedAt')}
            </p>
            <p className="text-sm">{formatDateTime(instance.updatedAt)}</p>
            {updatedByName ? (
              <p className="text-xs text-muted-foreground">
                {t('Pages.Customers.Instances.Detail.audit.by')} {updatedByName}
              </p>
            ) : null}
          </div>
        </div>
      </DetailCard.Content>
    </DetailCard>
  );
};
