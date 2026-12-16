import {
  buildInvoice,
  buildInvoiceLine,
  type InvoiceIdentity,
} from '../_support/fixtures/build-invoice';
import { buildSubscription } from '../_support/fixtures/build-subscription';
import { e2eNow } from '../_support/clock';
import { BillingAppModel } from '../_support/model/billing-app-model';
import { billingCapabilitiesProfiles } from '../_support/model/billing-capabilities';
import { DashboardAppModel } from '../_support/model/dashboard-app-model';
import {
  buildCalmDashboardSummary,
  buildDashboardSummary,
  buildEmptyDashboardSummary,
} from '../_support/model/dashboard-summary';

/** The Kaiten Sushi Shop on a busy day: every check has something to say. */
export function createDashboardReadModel() {
  return new DashboardAppModel(buildDashboardSummary());
}

/** The same organization on a quiet day: every check ran and found nothing. */
export function createCalmDashboardModel() {
  return new DashboardAppModel(buildCalmDashboardSummary());
}

/**
 * The busy day, read over 30 days by an organization whose retention keeps a
 * week of activity: the API reads the activity from where it starts.
 */
export function createRetentionCutDashboardModel() {
  return new DashboardAppModel(buildDashboardSummary(), { auditTrailDays: 7 });
}

/** A brand-new organization: nothing recorded yet. */
export function createEmptyDashboardModel() {
  return new DashboardAppModel(buildEmptyDashboardSummary());
}

const daysFromNow = (days: number) =>
  new Date(e2eNow() + days * 86_400_000).toISOString();

const KAPPA: InvoiceIdentity = {
  customerName: 'Kappa Kyoto',
  customerSlug: 'kappa-kyoto',
  instanceName: 'Kappa Kyoto Production',
  instanceSlug: 'kappa-kyoto-prod',
  licenseId: 'license-premium',
  licenseSlug: 'premium',
};
const NINJA: InvoiceIdentity = {
  customerName: 'Ninja Osaka',
  customerSlug: 'ninja-osaka',
  instanceName: 'Ninja Osaka Production',
  instanceSlug: 'ninja-osaka-prod',
  licenseId: 'license-starter',
  licenseSlug: 'starter',
};

const monthlyLine = (invoiceId: string, amount: number, from: number) =>
  buildInvoiceLine({
    amount,
    description: 'One month',
    invoiceId,
    label: 'Monthly',
    seq: 1,
    serviceFrom: daysFromNow(from),
    serviceTo: daysFromNow(from + 30),
    type: 'BASE',
  });

/**
 * The billing of the same shop: Ninja Osaka's invoice is twelve days late and its
 * subscription past due, Kappa Kyoto's is held, and the trial of Demo Restaurant ends
 * in nine days. Every date moves with the day, as the summary's do.
 */
export function createDashboardBillingModel() {
  return new BillingAppModel({
    capabilities: billingCapabilitiesProfiles.stack(),
    invoices: [
      buildInvoice({
        boundaryAt: daysFromNow(-42),
        currency: 'EUR',
        id: 'inv-ninja-late',
        identity: NINJA,
        lines: [monthlyLine('inv-ninja-late', 4900, -42)],
      }),
      buildInvoice({
        boundaryAt: daysFromNow(-3),
        currency: 'EUR',
        holdReason: 'LEDGER_SEQUENCE_GAP',
        id: 'inv-kappa-held',
        identity: KAPPA,
        lines: [monthlyLine('inv-kappa-held', 49_900, -33)],
        status: 'DRAFT',
      }),
    ],
    subscriptions: [
      buildSubscription({
        anchorAt: daysFromNow(-12),
        customerName: 'Ninja Osaka',
        customerSlug: 'ninja-osaka',
        instanceName: 'Ninja Osaka Production',
        instanceSlug: 'ninja-osaka-prod',
        pastDueSince: daysFromNow(-12),
        status: 'PAST_DUE',
      }),
      buildSubscription({
        anchorAt: daysFromNow(-5),
        currentPeriodEnd: daysFromNow(9),
        customerName: 'Demo Restaurant',
        customerSlug: 'demo-restaurant',
        instanceName: 'Demo Restaurant Production',
        instanceSlug: 'demo-restaurant-prod',
        status: 'TRIAL',
        trialEndsAt: daysFromNow(9),
      }),
    ],
  });
}
