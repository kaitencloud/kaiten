import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Customer, Price, StartedSubscription } from '@/api-client';
import { Button } from '@/components/ui/button';
import {
  billingSettingsQueryOptions,
  ProblemAlert,
  useBillingCapabilities,
  useCanPerform,
} from '@/domains/billing';
import {
  StackedFormDialogFooter,
  StackedFormDialogPanel,
} from '@/functionals/stacked-form-dialog';
import { createFormSubmitHandler } from '@/hooks/form';
import { useSubscribeAddons } from '../../../../../hooks/use-subscribe-addons';
import { useSubscribeInstanceForm } from '../../../../../hooks/use-subscribe-instance-form';
import { useSubscribeVoucherCheck } from '../../../../../hooks/use-subscribe-voucher-check';
import { useInstanceDetail } from '../../../instance-detail-context';
import { BillingEmailNotice } from './billing-email-notice';
import { AddonsReadNotice } from '../addons/addons-read-notice';
import { SubscribeAddonsField } from './subscribe-addons-field';
import { SubscribeFields } from './subscribe-fields';
import { SubscribeSummary } from './subscribe-summary';

type SubscribeInstanceFormProps = {
  /** When the subscription this one replaces was canceled; none for an instance never subscribed. */
  canceledAt?: string | null;
  customer: Customer;
  /** The family the license of the instance belongs to: the add-ons offered fit it. */
  familyId?: string;
  /** The trial the license of the instance carries, in days. */
  defaultTrialDays?: number;
  instanceSlug: string;
  onCancel: () => void;
  onSubscribed: (started: StartedSubscription) => void;
  /** The prices the instance can be subscribed on, default first. */
  prices: Price[];
};

/**
 * The form that subscribes an instance. It asks only what this release takes: the
 * price to pin the subscription to, the payment terms when they are not the
 * organization's, the trial where the release has trials, when billing starts
 * when it is not now, and the add-ons to start with where the release has them
 * and the session can read them. It sends one request
 * however often it is pressed, and a refusal leaves the dialog open with what was
 * typed, since nothing was started and it can be sent again: the refusal is shown
 * on its field when it is about one, above the buttons otherwise.
 */
export function SubscribeInstanceForm({
  canceledAt,
  customer,
  defaultTrialDays,
  familyId,
  instanceSlug,
  onCancel,
  onSubscribed,
  prices,
}: SubscribeInstanceFormProps) {
  const { t } = useTranslation();
  const formId = useId();
  const settings = useQuery(billingSettingsQueryOptions);
  const trials = useBillingCapabilities().has('trials');
  // A code is redeemed with the subscription where the release has vouchers and the
  // session may redeem one: the subscription is refused as a whole when it cannot be.
  const vouchersOn = useBillingCapabilities().has('vouchers');
  const mayRedeem = useCanPerform('instance.vouchers.redeem');
  const vouchers = vouchersOn && mayRedeem;
  const { addons, readError, refetch } = useSubscribeAddons({
    familyId,
    instanceSlug,
  });
  const { entitlements } = useInstanceDetail();
  const voucherChecker = useSubscribeVoucherCheck(instanceSlug, entitlements);
  const { failure, form, refusedAddonSlug } = useSubscribeInstanceForm({
    assertVoucherAllowed: voucherChecker.assertCodeAllowed,
    addons,
    canceledAt,
    defaultTrialDays,
    instanceSlug,
    onSubscribed,
    prices,
    trials,
  });

  return (
    <form.AppForm>
      <form id={formId} onSubmit={createFormSubmitHandler(form.handleSubmit)}>
        <StackedFormDialogFooter>
          <Button onClick={onCancel} type="button" variant="outline">
            {t('Common.cancel')}
          </Button>
          <form.SubmitButton
            allowPristine
            form={formId}
            label={t(
              'Pages.Customers.Instances.Detail.Billing.Subscribe.confirm',
            )}
          />
        </StackedFormDialogFooter>
        <StackedFormDialogPanel>
          <div className="space-y-5">
            <SubscribeFields
              defaultDaysUntilDue={settings.data?.defaultDaysUntilDue}
              form={form}
              prices={prices}
              trials={trials}
              voucherChecker={voucherChecker}
              vouchers={vouchers}
            />
            <form.Subscribe
              selector={(state) =>
                [state.values.voucherCode, state.values.addOns] as const
              }
            >
              {([voucherCode, chosenAddons]) => {
                const unavailableVoucher =
                  !vouchers && voucherCode.trim() !== '';
                const unavailableAddons = Object.keys(chosenAddons).filter(
                  (slug) => !addons.some((addon) => addon.slug === slug),
                );
                if (!unavailableVoucher && unavailableAddons.length === 0) {
                  return null;
                }
                return (
                  <div
                    className="space-y-2 rounded-md border p-3"
                    data-testid="unavailable-subscribe-selections"
                    role="status"
                  >
                    <p className="text-sm">
                      {t(
                        'Pages.Customers.Instances.Detail.Billing.Subscribe.UnavailableSelections.description',
                      )}
                    </p>
                    <ul className="space-y-1 text-sm">
                      {unavailableVoucher ? (
                        <li>
                          {t(
                            'Pages.Customers.Instances.Detail.Billing.Subscribe.Voucher.label',
                          )}
                          : {voucherCode}
                        </li>
                      ) : null}
                      {unavailableAddons.map((slug) => (
                        <li key={slug}>
                          {t(
                            'Pages.Customers.Instances.Detail.Billing.Subscribe.UnavailableSelections.addon',
                            { slug, count: chosenAddons[slug] },
                          )}
                        </li>
                      ))}
                    </ul>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        if (unavailableVoucher) {
                          form.setFieldValue('voucherCode', '');
                        }
                        if (unavailableAddons.length > 0) {
                          form.setFieldValue(
                            'addOns',
                            Object.fromEntries(
                              Object.entries(chosenAddons).filter(
                                ([slug]) => !unavailableAddons.includes(slug),
                              ),
                            ),
                          );
                        }
                      }}
                    >
                      {t(
                        'Pages.Customers.Instances.Detail.Billing.Subscribe.UnavailableSelections.clear',
                      )}
                    </Button>
                  </div>
                );
              }}
            </form.Subscribe>
            {addons.length > 0 ? (
              <SubscribeAddonsField
                addons={addons}
                form={form}
                refusedSlug={refusedAddonSlug}
              />
            ) : null}
            {readError ? (
              <AddonsReadNotice
                error={readError}
                onRetry={refetch}
                partial={addons.length > 0}
              />
            ) : null}
            <form.Subscribe
              selector={(state) =>
                [
                  state.values.basePriceId,
                  state.values.startAt,
                  state.values.trialDays,
                ] as const
              }
            >
              {([basePriceId, startAt, trialDays]) => (
                <SubscribeSummary
                  price={prices.find((price) => price.id === basePriceId)}
                  startAt={startAt}
                  trialDays={trials ? trialDays : 0}
                />
              )}
            </form.Subscribe>
            <BillingEmailNotice customer={customer} />
            {failure ? (
              <ProblemAlert
                autoFocus
                error={failure}
                onRetry={() => void form.handleSubmit()}
              />
            ) : null}
          </div>
        </StackedFormDialogPanel>
      </form>
    </form.AppForm>
  );
}
