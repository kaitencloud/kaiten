import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { Customer, DeploymentZone, Instance, License } from '@/api-client';
import { metadataFieldsActiveQueryOptions } from '@/domains/metadata-fields';
import {
  allCustomersOptions,
  allDeploymentZonesOptions,
  allLicensesOptions,
} from '@/lib/api/all-pages-query-options';
import type { MetadataFieldDescriptor } from '@/functionals/metadata-fields';
import type { FormRecovery } from '@/functionals/form-recovery';
import { StackedFormDialogDirtyState } from '@/functionals/stacked-form-dialog';
import { StepStack, type StepStackOrientation } from '@/functionals/step-stack';
import { createFormSubmitHandler, useAppForm } from '@/hooks/form';
import { getApiErrorMessage } from '@/lib/errors';
import {
  initialInstanceFormValues,
  instanceFormSchema,
  instanceFormValuesToInstanceInput,
  instanceLifecycleStageToPatchBody,
  type InstanceFormValues,
} from '../../utils/instance-form.shared';
import {
  InstanceFormRecovery,
  InstanceRecoveryProvider,
} from './instance-form-recovery';
import { InstanceFormSteps } from './instance-form-steps';
import { useInstanceFormMutations } from './use-instance-form-mutations';

export type LockedCustomer = Pick<Customer, 'id' | 'name'>;
type InstanceCustomerOption = Pick<Customer, 'id' | 'name'>;

type InstanceFormProps = {
  lockedCustomer?: LockedCustomer;
  onSuccess?: (instance: Instance) => void;
  /**
   * The recovery of the creation, opened by the dialog outside this form: the form
   * starts from its values and on its step, and the creation is sent through it.
   */
  recovery?: FormRecovery<InstanceFormValues>;
  stackOrientation?: StepStackOrientation;
};

type InstanceFormContentProps = InstanceFormProps & {
  customers: InstanceCustomerOption[];
  deploymentZones: DeploymentZone[];
  licenses: License[];
};

/** The values a creation opens with: the customer's, when it is opened for one. */
export const getInstanceFormDefaults = (
  lockedCustomer?: LockedCustomer,
): InstanceFormValues =>
  lockedCustomer
    ? {
        ...initialInstanceFormValues,
        customerId: lockedCustomer.id,
      }
    : initialInstanceFormValues;

/**
 * Sends a creation: the instance, through the recovery when there is one, then its
 * lifecycle stage, which the API takes in a PATCH once the instance exists. An
 * instance created whose stage was then refused is kept, so that sending the form
 * again finishes it and does not create it a second time.
 */
const useInstanceCreation = (
  licenses: License[],
  recovery: FormRecovery<InstanceFormValues> | undefined,
) => {
  const { createMutation, lifecycleMutation } = useInstanceFormMutations();
  const createdRef = useRef<Instance | undefined>(undefined);

  return async (value: InstanceFormValues): Promise<Instance> => {
    const nextLifecycleStage = (value.lifecycleStage ?? '').trim();
    // The body is built before the request, outside `send`: an error while
    // building it is not an answer that never came. The stage, when there is
    // one, is the follow-up the recovery waits for.
    const body = instanceFormValuesToInstanceInput(value, licenses);
    const create = () => createMutation.mutateAsync({ body });
    const alreadyCreated = createdRef.current;
    const savedInstance =
      alreadyCreated ??
      (await (recovery
        ? recovery.send(create, {
            created: (created) => ({
              id: created.slug ?? created.id ?? '',
              label: created.slug ?? '',
            }),
            followUp: Boolean(nextLifecycleStage),
          })
        : create()));

    // Only a non-empty stage is sent: PATCH rejects an empty one.
    if (nextLifecycleStage && savedInstance?.slug) {
      createdRef.current = savedInstance;
      await lifecycleMutation.mutateAsync({
        path: { instanceSlug: savedInstance.slug },
        body: instanceLifecycleStageToPatchBody(nextLifecycleStage),
      });
      recovery?.complete();
    } else if (alreadyCreated) {
      // The stage was emptied before sending again: nothing is owed any more.
      recovery?.complete();
    }
    createdRef.current = undefined;

    return savedInstance;
  };
};

const InstanceFormContent = ({
  lockedCustomer,
  customers,
  deploymentZones,
  licenses,
  onSuccess,
  recovery,
  stackOrientation = 'top',
}: InstanceFormContentProps) => {
  const { t } = useTranslation();
  const router = useRouter();
  const formId = useId();

  // Soft-fetch, as on the instances table: a missing or 403'd response reads as
  // "no schema declared", and the form simply has one step fewer.
  const { data: metadataFieldsData, isSuccess: metadataFieldsRead } = useQuery(
    metadataFieldsActiveQueryOptions('INSTANCE'),
  );
  const metadataFields = useMemo<MetadataFieldDescriptor[]>(
    () => metadataFieldsData ?? [],
    [metadataFieldsData],
  );

  const createInstance = useInstanceCreation(licenses, recovery);
  // The form as it opened: the recovery's starting values, which carry the
  // locked customer, or the defaults when the form is mounted without one.
  const [openedValues] = useState(() =>
    recovery ? recovery.pristine : getInstanceFormDefaults(lockedCustomer),
  );

  const form = useAppForm({
    defaultValues: openedValues,
    validators: {
      onChange: instanceFormSchema,
    },
    onSubmit: async ({ value }) => {
      try {
        const savedInstance = await createInstance(value);

        // Once everything is saved, lifecycle stage included.
        toast.success(
          t('Pages.Customers.Instances.Mutation.Form.createSuccess'),
        );

        if (onSuccess) {
          onSuccess(savedInstance);
        } else {
          router.navigate({ to: '/customers/instances' });
        }
      } catch (e) {
        toast.error(getApiErrorMessage(e));
      }
    },
  });

  return (
    <form id={formId} onSubmit={createFormSubmitHandler(form.handleSubmit)}>
      <form.AppForm>
        <form.Subscribe selector={(state) => state.isDefaultValue}>
          {(isDefaultValue) => (
            <StackedFormDialogDirtyState dirty={!isDefaultValue} />
          )}
        </form.Subscribe>
        <StepStack
          defaultIndex={Math.min(
            recovery?.restored?.stepIndex ?? 0,
            metadataFields.length > 0 ? 3 : 2,
          )}
          embedded
          orientation={stackOrientation}
        >
          {recovery ? (
            <InstanceFormRecovery
              form={form}
              metadataFields={metadataFieldsRead ? metadataFields : undefined}
              recovery={recovery}
            />
          ) : null}
          <InstanceRecoveryProvider value={recovery ?? null}>
            <InstanceFormSteps
              customers={customers}
              deploymentZones={deploymentZones}
              form={form}
              formId={formId}
              licenses={licenses}
              lockedCustomer={lockedCustomer}
              metadataFields={metadataFields}
            />
          </InstanceRecoveryProvider>
        </StepStack>
      </form.AppForm>
    </form>
  );
};

const LockedCustomerInstanceForm = (props: InstanceFormProps) => {
  const { data: licenses } = useSuspenseQuery(allLicensesOptions());
  const { data: deploymentZones } = useSuspenseQuery(
    allDeploymentZonesOptions(),
  );

  return (
    <InstanceFormContent
      {...props}
      customers={props.lockedCustomer ? [props.lockedCustomer] : []}
      deploymentZones={deploymentZones?.items ?? []}
      licenses={licenses?.items ?? []}
    />
  );
};

const UnlockedCustomerInstanceForm = (props: InstanceFormProps) => {
  const { data: customers } = useSuspenseQuery(allCustomersOptions());
  const { data: licenses } = useSuspenseQuery(allLicensesOptions());
  const { data: deploymentZones } = useSuspenseQuery(
    allDeploymentZonesOptions(),
  );

  return (
    <InstanceFormContent
      {...props}
      customers={customers?.items ?? []}
      deploymentZones={deploymentZones?.items ?? []}
      licenses={licenses?.items ?? []}
    />
  );
};

/** The form that creates an instance, in steps: the dialog's content. */
export const InstanceForm = (props: InstanceFormProps) => {
  return props.lockedCustomer ? (
    <LockedCustomerInstanceForm {...props} />
  ) : (
    <UnlockedCustomerInstanceForm {...props} />
  );
};
