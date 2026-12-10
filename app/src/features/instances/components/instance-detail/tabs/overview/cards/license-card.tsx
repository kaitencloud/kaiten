import { Badge } from '@/components/ui/badge';
import { useTranslation } from 'react-i18next';
import type { Instance, License } from '@/api-client';
import { DetailCard } from '@/functionals/detail-card';
import {
  InlineDateRange,
  type InlineDateRangeValue,
  InlineSelect,
} from '@/functionals/inline-edit';
import { dataModelIcons } from '@/lib/data-model-icons';
import { capitalizeFromUpperCase } from '@/lib/utils';
import type { SaveInstanceFields } from '../../../../../hooks/use-instance-detail-view-model';
import { formatDate } from '../../../../../utils/instance-detail-overview.utils';
import {
  formatLicenseOptionLabel,
  getAssignableLicenses,
} from '../../../../../utils/instance-license-options.utils';
import { InstanceRelatedLink } from './instance-related-link';

const LicenseIcon = dataModelIcons.license;

type InstanceLicenseCardProps = {
  instance: Instance;
  license?: License | null;
  licenses: License[];
  isLoadingLicenses: boolean;
  licenseProgress: number;
  onSaveFields: SaveInstanceFields;
  /** The license and its period are plain text: a session that may not update the instance. */
  readOnly: boolean;
};

function getLicenseId(license: License) {
  return license.id;
}

function renderPeriod({ from, to }: InlineDateRangeValue) {
  return (
    <span className="tabular-nums">
      {formatDate(from.toISOString())} - {formatDate(to.toISOString())}
    </span>
  );
}

type LicensePlanFieldProps = Pick<
  InstanceLicenseCardProps,
  'instance' | 'license' | 'licenses' | 'isLoadingLicenses' | 'onSaveFields'
> & { disabled: boolean };

/**
 * The plan stays a link to the license; the pencil beside it changes the
 * license. The API refuses an archived version and, while a subscription bills
 * the instance, any other version: the editor shows its words.
 */
function LicensePlanField({
  instance,
  license,
  licenses,
  isLoadingLicenses,
  onSaveFields,
  disabled,
}: LicensePlanFieldProps) {
  const { t } = useTranslation();
  const options = getAssignableLicenses(licenses, instance.licenseSlug);
  const findLicense = (licenseId: string | null | undefined) =>
    licenseId === license?.id
      ? license
      : licenses.find((option) => option.id === licenseId);

  // While a new license saves, it is drawn from the options.
  function renderLicense(licenseId: string | null | undefined) {
    const shown = findLicense(licenseId);
    const name =
      shown?.name ??
      t('Pages.Customers.Instances.Detail.fallback.unknownLicense');

    return shown?.slug ? (
      <InstanceRelatedLink
        to="/catalog/licenses/$licenseSlug"
        params={{ licenseSlug: shown.slug }}
        className="text-sm"
      >
        {name}
      </InstanceRelatedLink>
    ) : (
      name
    );
  }

  return (
    <InlineSelect
      variant="icon"
      disabled={disabled}
      label={t('Pages.Customers.Instances.Detail.inlineEdit.editLicense')}
      fieldLabel={t('Pages.Customers.Instances.Detail.license.plan')}
      searchPlaceholder={t(
        'Pages.Customers.Instances.Detail.inlineEdit.searchLicense',
      )}
      hint={t('Pages.Customers.Instances.Detail.inlineEdit.licenseChangeHint')}
      contentClassName="w-80"
      value={instance.licenseId}
      options={options}
      isLoading={isLoadingLicenses}
      getOptionValue={getLicenseId}
      getOptionLabel={(option) => formatLicenseOptionLabel(option, t)}
      renderValue={renderLicense}
      onSave={(licenseId) =>
        onSaveFields(
          { licenseId },
          { licenseSlug: findLicense(licenseId)?.slug },
        )
      }
    />
  );
}

type LicensePeriodFieldProps = Pick<
  InstanceLicenseCardProps,
  'instance' | 'onSaveFields'
> & { disabled: boolean };

function LicensePeriodField({
  instance,
  onSaveFields,
  disabled,
}: LicensePeriodFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineDateRange
      disabled={disabled}
      align="start"
      iconPosition="end"
      showExtendShortcuts
      label={t('Pages.Customers.Instances.Detail.inlineEdit.editLicensePeriod')}
      fieldLabel={t('Pages.Customers.Instances.Detail.license.period')}
      startLabel={t('Pages.Customers.Instances.Detail.inlineEdit.licenseStart')}
      endLabel={t('Pages.Customers.Instances.Detail.inlineEdit.licenseEnd')}
      className="text-sm"
      value={{
        from: new Date(instance.startLicenseDate),
        to: new Date(instance.endLicenseDate),
      }}
      renderValue={renderPeriod}
      onSave={({ from, to }) =>
        onSaveFields({
          startLicenseDate: from.toISOString(),
          endLicenseDate: to.toISOString(),
        })
      }
    />
  );
}

export const InstanceLicenseCard = ({
  instance,
  license,
  licenses,
  isLoadingLicenses,
  licenseProgress,
  onSaveFields,
  readOnly,
}: InstanceLicenseCardProps) => {
  const { t } = useTranslation();

  return (
    <DetailCard>
      <DetailCard.Header>
        <DetailCard.Title className="text-base flex items-center gap-2">
          <LicenseIcon className="size-4 text-primary-subtle-foreground" />
          {t('Pages.Customers.Instances.Detail.license.title')}
        </DetailCard.Title>
      </DetailCard.Header>
      <DetailCard.Content>
        <DetailCard.Rows>
          <DetailCard.Row
            label={t('Pages.Customers.Instances.Detail.license.plan')}
            value={
              <LicensePlanField
                instance={instance}
                license={license}
                licenses={licenses}
                isLoadingLicenses={isLoadingLicenses}
                onSaveFields={onSaveFields}
                disabled={readOnly}
              />
            }
          />
          <DetailCard.Row
            label={t('Pages.Customers.Instances.Detail.license.type')}
            value={
              <Badge variant="outline">
                {license?.type
                  ? t(
                      `Pages.Licenses.Mutation.Form.Types.${capitalizeFromUpperCase(license.type)}`,
                    )
                  : '-'}
              </Badge>
            }
          />
          <DetailCard.Row
            label={t('Pages.Customers.Instances.Detail.license.version')}
            value={license?.version ?? '-'}
          />
        </DetailCard.Rows>

        <DetailCard.Divider />

        {/* `group/detail-row`: the pencil of the period shows on hover, as a row's does. */}
        <div className="group/detail-row space-y-2">
          <p className="text-xs text-muted-foreground">
            {t('Pages.Customers.Instances.Detail.license.period')}
          </p>
          <LicensePeriodField
            instance={instance}
            onSaveFields={onSaveFields}
            disabled={readOnly}
          />
          <div className="h-2 w-full rounded-full bg-muted">
            <div
              className="h-2 rounded-full bg-primary"
              style={{ width: `${licenseProgress}%` }}
            />
          </div>
        </div>
      </DetailCard.Content>
    </DetailCard>
  );
};
