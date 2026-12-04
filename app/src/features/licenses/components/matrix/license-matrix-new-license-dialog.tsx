import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  StackedFormDialog,
  StackedFormDialogFooter,
  StackedFormDialogPanel,
} from '@/functionals/stacked-form-dialog';
import { createFormSubmitHandler, useAppForm } from '@/hooks/form';
import { useCreateMatrixLicense } from '../../hooks/use-create-matrix-license';
import {
  initialMatrixNewLicenseValues,
  matrixNewLicenseSchema,
  START_EMPTY,
} from '../../schemas/license-matrix-new-license.schema';
import type { MatrixColumn } from '../../utils/license-matrix-columns.utils';

type LicenseMatrixNewLicenseDialogProps = {
  /** The columns shown: a new licence may start with the grants of one of them. */
  columns: MatrixColumn[];
  /** Closes the dialog: the URL drops `newLicense`. */
  onClose: () => void;
  /** Shows the new family, by the key the matrix names it by, and closes the dialog. */
  onCreated: (familyKey: string) => void;
};

const NEW = 'Pages.Licenses.Matrix.NewLicense';
const TYPES = ['DEVELOPMENT', 'TRIAL', 'PAID', 'COMMUNITY'] as const;
const TYPE_KEYS: Record<(typeof TYPES)[number], string> = {
  COMMUNITY: 'Pages.Licenses.Mutation.Form.Types.Community',
  DEVELOPMENT: 'Pages.Licenses.Mutation.Form.Types.Development',
  PAID: 'Pages.Licenses.Mutation.Form.Types.Paid',
  TRIAL: 'Pages.Licenses.Mutation.Form.Types.Trial',
};

/**
 * The dialog a new licence is added in, as a column of the matrix, which the
 * URL opens (`?newLicense=true`): a name, a type, and what it starts with.
 * It is created as a draft; nothing is published.
 */
export function LicenseMatrixNewLicenseDialog({
  columns,
  onClose,
  onCreated,
}: LicenseMatrixNewLicenseDialogProps) {
  const { t } = useTranslation();
  const formId = useId();
  const create = useCreateMatrixLicense(onCreated);
  const form = useAppForm({
    defaultValues: initialMatrixNewLicenseValues,
    validators: { onChange: matrixNewLicenseSchema },
    onSubmit: async ({ value }) => {
      // A refusal is shown by the mutation, and the dialog stays open; once
      // created, `onCreated` shows the family and closes it, in one navigation.
      await create.mutateAsync(value).catch(() => undefined);
    },
  });
  const starts = [START_EMPTY, ...columns.map((column) => column.license.slug)];

  function startLabel(option: unknown) {
    if (option === START_EMPTY) return t(`${NEW}.startEmpty`);
    const column = columns.find((item) => item.license.slug === option);
    return t(`${NEW}.startFrom`, {
      name: column?.family.name,
      number: column?.license.version,
    });
  }

  function typeLabel(option: unknown) {
    return t(TYPE_KEYS[option as (typeof TYPES)[number]]);
  }

  return (
    <StackedFormDialog
      confirmOnClose={false}
      description={t(`${NEW}.description`)}
      onOpenChange={(open) => !open && onClose()}
      open
      title={t(`${NEW}.title`)}
    >
      <form id={formId} onSubmit={createFormSubmitHandler(form.handleSubmit)}>
        <form.AppForm>
          <StackedFormDialogFooter>
            <Button onClick={onClose} type="button" variant="outline">
              {t('Common.cancel')}
            </Button>
            <form.SubmitButton form={formId} label={t(`${NEW}.create`)} />
          </StackedFormDialogFooter>
          <StackedFormDialogPanel>
            <div className="flex flex-col gap-4">
              <form.AppField name="name">
                {(field) => (
                  <field.TextField label={t(`${NEW}.name`)} required />
                )}
              </form.AppField>
              <form.AppField name="type">
                {(field) => (
                  <field.SelectField
                    getOptionLabel={typeLabel}
                    label={t('Pages.Licenses.Mutation.Form.Labels.type')}
                    options={[...TYPES]}
                  />
                )}
              </form.AppField>
              <form.AppField name="from">
                {(field) => (
                  <field.SelectField
                    getOptionLabel={startLabel}
                    label={t(`${NEW}.start`)}
                    options={starts}
                  />
                )}
              </form.AppField>
            </div>
          </StackedFormDialogPanel>
        </form.AppForm>
      </form>
    </StackedFormDialog>
  );
}
