import { useStore } from '@tanstack/react-form';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  handleBillingProblem,
  InvoicePreviewDialog,
  InvoicePreviewResult,
  ProblemAlert,
} from '@/domains/billing';
import { createFormSubmitHandler } from '@/hooks/form';
import type { useLicensePricing } from '../../hooks/use-license-pricing';
import {
  getDefaultBase,
  getInitialBase,
} from '../../utils/license-price-preview.utils';
import { PreviewFields } from './preview-fields';
import { useLicensePreviewForm } from './use-license-preview-form';
import { usePreviewFieldOptions } from './use-preview-field-options';
import { usePreviewReferences } from './use-preview-references';
import { type ProblemCode } from '@/lib/errors';

const INVALID_SAMPLE_USAGE =
  'PreviewLicenseInvoice.InvalidSampleUsage' satisfies ProblemCode;

type LicenseInvoicePreviewDialogProps = {
  licenseSlug: string;
  onClose: () => void;
  pricing: ReturnType<typeof useLicensePricing>;
};

/**
 * The invoice a subscription to the version would be billed, composed by the API
 * from a base price and what the person gives: the usage, a sample per entitlement a
 * price meters or the usage of an instance; the add-ons to price in, with their units; and
 * the code of a voucher to apply. It works on a draft as on a published version,
 * which is how a price is checked before it goes on sale, and it writes nothing.
 * The lines, their arithmetic and the totals are the API's, shown as they came: the fee
 * of an add-on and a discount among them, with the components of every invoice.
 */
export function LicenseInvoicePreviewDialog({
  licenseSlug,
  onClose,
  pricing,
}: LicenseInvoicePreviewDialogProps) {
  const { t } = useTranslation();
  const { license, prices } = pricing;
  const { baseOptions, meters, sampleFields } = usePreviewFieldOptions(pricing);
  const { failure, form, placed, preview } = useLicensePreviewForm({
    defaultBasePriceId: getDefaultBase(prices)?.id,
    initialBasePriceId: getInitialBase(prices)?.id ?? '',
    licenseSlug,
    meters,
  });
  const addOnRows = useStore(form.store, (state) => state.values.addOns);
  const references = usePreviewReferences(
    pricing,
    addOnRows.map((row) => row.addonSlug),
  );

  // The invoice comes in under a form that may fill the dialog: bring it into
  // view, since the totals at its end are what was asked for.
  const outcome = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (preview) {
      outcome.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [preview]);

  // The refusal of a sample is about what was typed in the usage, and is shown
  // on it; any other is shown under the form.
  const problem = failure ? handleBillingProblem(failure) : null;
  const sampleError =
    problem?.code === INVALID_SAMPLE_USAGE ? problem.detail : undefined;

  return (
    <InvoicePreviewDialog
      description={t('Pages.Licenses.Prices.Preview.description', {
        name: license.name,
        version: license.version,
      })}
      onOpenChange={(open) => !open && onClose()}
      open
      title={t('Pages.Licenses.Prices.Preview.title')}
    >
      <form
        className="space-y-5"
        onSubmit={createFormSubmitHandler(form.handleSubmit)}
      >
        <form.AppForm>
          <PreviewFields
            addOns={
              references.offersAddons
                ? {
                    choices: references.addonChoices,
                    error: references.addons.error,
                    isError: references.addons.isError,
                    retry: () => void references.addons.refetch(),
                  }
                : undefined
            }
            bases={baseOptions}
            form={form}
            instances={
              references.offersInstances
                ? {
                    choices: references.instanceChoices,
                    error: references.instances.error,
                    isError: references.instances.isError,
                    isPending: references.instances.isPending,
                    retry: () => void references.instances.refetch(),
                  }
                : undefined
            }
            sampleError={sampleError}
            samples={[...sampleFields, ...references.addonSamples]}
            vouchers={references.offersVouchers}
          />
          <div className="flex justify-end">
            {/* The dialog stays open once the invoice is composed, so the button
                keeps the focus while it works: a disabled one would drop it on the
                page, and the next key would start from nowhere. It stays clickable
                on an invalid form: an instance or an add-on never chosen says so
                once Run is pressed. */}
            <form.SubmitButton
              allowInvalid
              allowPristine
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              focusableWhenDisabled
              label={t('Pages.Licenses.Prices.Preview.run')}
            />
          </div>
        </form.AppForm>
      </form>
      {failure && !sampleError && !placed ? (
        <ProblemAlert error={failure} />
      ) : null}
      <div aria-live="polite" ref={outcome}>
        {preview ? (
          <InvoicePreviewResult preview={preview} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Licenses.Prices.Preview.hint')}
          </p>
        )}
      </div>
    </InvoicePreviewDialog>
  );
}
