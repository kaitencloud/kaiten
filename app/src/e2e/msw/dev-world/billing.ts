import type {
  BillingCapabilities,
  Customer,
  Instance,
  Invoice,
  License,
  UsageReport,
} from '@/api-client';
import {
  buildInvoice,
  buildInvoiceLine,
  buildUsageReport,
  type InvoiceIdentity,
} from '../../../../e2e/app/_support/fixtures/build-invoice';
import {
  billingCapabilitiesProfiles,
  type StripeStanding,
} from '../../../../e2e/app/_support/model/billing-capabilities';
import type { StripeConnectorState } from '../../../../e2e/app/_support/model/connector-app-model';
import { STRIPE_CONNECTOR_NAME } from '@/domains/billing';
import { bySlug } from './by-slug';
import { createAgreementDiscountLine } from './vouchers';
import { stableUuid as uuidFor } from '../../../../e2e/app/_support/model/stable-uuid';

/**
 * What the mocked console reads of billing: on, with NoOp and Stripe to collect
 * invoices, and the parts of the release the console has screens for: the
 * lifecycle, the trials, the add-ons and the vouchers (docker/config/api.yaml turns
 * billing on). Stripe is connected to a test account unless the console is started
 * with another standing for it (see `dev.ts`). The invoices of the world are
 * attached to its customers, instances and licenses by slug.
 */
export const createBillingCapabilities = (
  stripe: StripeStanding = 'connected',
): BillingCapabilities => billingCapabilitiesProfiles.stackWithStripe(stripe);

const STRIPE_OPTIONS = {
  autoFinalize: true,
  automaticTax: false,
  taxBehavior: 'EXCLUSIVE',
} as const;

/**
 * What the Stripe connector stores for a standing: a restricted key, or what the
 * connector records of a connection made through Kaiten Cloud's Stripe App (no key,
 * the account it reaches), which a lost connection keeps. Nothing where it is not
 * connected.
 */
export const storedStripeConnection = (
  stripe: StripeStanding,
): StripeConnectorState | undefined => {
  const settings = (stored: Record<string, unknown>) => ({
    configured: true,
    connector_name: STRIPE_CONNECTOR_NAME,
    settings: { ...STRIPE_OPTIONS, ...stored },
  });
  switch (stripe) {
    case 'connected':
    case 'connectedLive':
    case 'keyConnectedAppOffered':
      return {
        activated: true,
        livemode: stripe === 'connectedLive',
        settings: settings({ stripeSecretKey: '***' }),
      };
    case 'appConnected':
    case 'appLost':
      return {
        activated: true,
        livemode: false,
        settings: settings({
          connectionKind: 'OAUTH',
          livemode: false,
          stripeAccountId: 'acct_1KaitenDemoTest',
        }),
      };
    default:
      return undefined;
  }
};

// A usage report names the records it was made for by UUID. The world refers to
// itself by slug, so the id of a record in a report is derived from it, the same
// each time and distinct for each (the mocks' reports are written the same way).
export { uuidFor };

type BillingWorld = {
  customers: Customer[];
  instances: Instance[];
  licenses: License[];
};

export const identityOf = (
  { customers, instances, licenses }: BillingWorld,
  instanceSlug: string,
): InvoiceIdentity => {
  const instance = bySlug(instances, instanceSlug);
  const customer = bySlug(customers, instance.customerSlug ?? '');
  const license = bySlug(licenses, instance.licenseSlug ?? '');

  return {
    customerName: customer.name,
    customerSlug: customer.slug ?? customer.id,
    instanceName: instance.name,
    instanceSlug,
    licenseId: license.id,
    licenseSlug: license.slug ?? license.id,
  };
};

export type Period = { from: string; to: string };

// Billing periods start at midnight UTC, as a subscription anchored on a day
// does, so that a period reads `Sep 1 – Oct 1, 2026 (UTC)` and not with a time.
export const dayStart = (daysBefore: number, months = 0): string => {
  const now = new Date();

  return new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth() + months,
      now.getUTCDate() - daysBefore,
    ),
  ).toISOString();
};

const daysAgo = (days: number) => dayStart(days);
const daysFromNow = (days: number) => dayStart(-days);

/** A month, from `daysBefore` days ago. */
export const monthFrom = (daysBefore: number): Period => ({
  from: dayStart(daysBefore),
  to: dayStart(daysBefore, 1),
});

const flatFee = (
  invoiceId: string,
  seq: number,
  period: Period,
  label: string,
  amount: number,
  description: string,
) =>
  buildInvoiceLine({
    amount,
    description,
    invoiceId,
    label,
    seq,
    serviceFrom: period.from,
    serviceTo: period.to,
    type: 'BASE',
    unitAmountDecimal: String(amount),
  });

/**
 * The calls an instance made in a period: one report a few days apart, each
 * raising the counter, the way the journal of a metered entitlement reads.
 */
function callsJournal(
  instanceSlug: string,
  licenseId: string,
  period: Period,
  steps: number[],
  limit: number,
  firstSeq: number,
  entitlementSlug = 'api-calls',
): UsageReport[] {
  const span = Date.parse(period.to) - Date.parse(period.from);
  let before = 0;

  return steps.map((step, index) => {
    const after = before + step;
    const report = buildUsageReport({
      delta: String(step),
      entitlementId: uuidFor(entitlementSlug),
      instanceId: uuidFor(instanceSlug),
      limitValue: String(limit),
      overageDelta: String(
        Math.max(0, after - limit) - Math.max(0, before - limit),
      ),
      reportSeq: firstSeq + index,
      reportedAt: new Date(
        Date.parse(period.from) +
          Math.round((span * (index + 1)) / (steps.length + 1)),
      ).toISOString(),
      reportedValue: String(step),
      valueAfter: String(after),
      valueBefore: String(before),
      windowEnd: period.to,
      windowStart: period.from,
    });
    before = after;

    return { ...report, licenseId: uuidFor(licenseId) };
  });
}

/**
 * The invoices of the world, one set of stories a finance person meets:
 * Globex Production sells by usage and has an old invoice ready to bill that is
 * long overdue, Globex Staging was invoiced and paid and has a renewal waiting
 * in the handoff queue, Acme US has a renewal held for its usage journal, Acme
 * Production paid its annual fee, and Acme Legacy's invoices were voided,
 * replaced and written off. Dates are measured from now, like the rest of the
 * world.
 */
export function createBillingInvoices(world: BillingWorld): {
  invoices: Invoice[];
  lineReports: Record<string, UsageReport[]>;
} {
  const globexProd = identityOf(world, 'globex-production');
  const globexStaging = identityOf(world, 'globex-staging');
  const acmeProd = identityOf(world, 'acme-production');
  const acmeUs = identityOf(world, 'acme-us');
  const acmeLegacy = identityOf(world, 'acme-legacy');
  const lineReports: Record<string, UsageReport[]> = {};

  // --- Globex Production: $99.00 a month and its calls above the allowance.
  const globexActivationPeriod = monthFrom(40);
  const globexRenewalPeriod = monthFrom(10);
  const globexUsagePeriod = globexActivationPeriod;
  const globexUsageLine = buildInvoiceLine({
    amount: 420,
    description: '4,200 × $0.001 per call',
    entitlementId: uuidFor('api-calls'),
    entitlementSlug: 'api-calls',
    invoiceId: 'inv-globex-production-renewal',
    label: 'API calls, overage',
    metering: {
      ledger: {
        firstSeq: 301,
        instanceId: uuidFor('globex-production'),
        lastSeq: 305,
        rows: 5,
        sumDelta: '104200',
        sumOverage: '4200',
      },
      measuredQuantity: '4200',
      negativeSegmentsFloored: 0,
      saleUnitFactor: '1',
      windows: 1,
    },
    overage: {
      limits: [{ limitValue: '100000', overagePercent: 50, rows: 5 }],
      overageMeasured: '4200',
      usageMeasured: '104200',
    },
    quantity: '4200',
    seq: 1,
    serviceFrom: globexUsagePeriod.from,
    serviceTo: globexUsagePeriod.to,
    type: 'OVERAGE',
    unitAmountDecimal: '0.1',
  });
  lineReports[globexUsageLine.id ?? ''] = callsJournal(
    'globex-production',
    globexProd.licenseId,
    globexUsagePeriod,
    [38_000, 31_500, 12_700, 9_800, 12_200],
    100_000,
    301,
  );

  // The add-ons of Globex Production in the period that closed ten days ago. The Export
  // pack, attached in the middle of it, rates the exports made since: its line bills the
  // window the pack was held and has no license price. The Onboarding pack was taken off
  // two weeks before the boundary, and its fee, billed in arrears, is still on the invoice.
  const exportsWindow = { from: daysAgo(25), to: globexRenewalPeriod.from };
  const globexExportsLine = buildInvoiceLine({
    addonId: 'addon-export-pack',
    addonPriceId: 'export-pack-exports',
    amount: 600,
    description: '24 × $0.25 per export',
    entitlementId: uuidFor('report-exports'),
    entitlementSlug: 'report-exports',
    instanceAddonId: 'instance-addon-globex-production-exports',
    invoiceId: 'inv-globex-production-renewal',
    label: 'Report exports',
    metering: {
      ledger: {
        firstSeq: 71,
        instanceId: uuidFor('globex-production'),
        lastSeq: 73,
        rows: 3,
        sumDelta: '24',
        sumOverage: null,
      },
      measuredQuantity: '24',
      negativeSegmentsFloored: 0,
      saleUnitFactor: '1',
      windows: 1,
    },
    quantity: '24',
    seq: 3,
    serviceFrom: exportsWindow.from,
    serviceTo: exportsWindow.to,
    type: 'USAGE',
    unitAmountDecimal: '25',
  });
  lineReports[globexExportsLine.id ?? ''] = callsJournal(
    'globex-production',
    globexProd.licenseId,
    exportsWindow,
    [9, 8, 7],
    100,
    71,
    'report-exports',
  );
  const globexOnboardingLine = buildInvoiceLine({
    addonId: 'addon-onboarding-pack',
    addonPriceId: 'onboarding-pack-monthly',
    amount: 15000,
    billingTiming: 'ARREARS',
    description: '1 × $150.00 per month, in full: removed before the boundary',
    instanceAddonId: 'instance-addon-globex-production-onboarding',
    invoiceId: 'inv-globex-production-renewal',
    label: 'Onboarding pack, monthly',
    seq: 2,
    serviceFrom: daysAgo(38),
    serviceTo: daysAgo(14),
    type: 'ADDON',
    unitAmountDecimal: '15000',
  });

  // --- Globex Staging: $29.00 a month and its calls, at $0.002 each.
  const stagingFirst = monthFrom(38);
  const stagingRenewal = monthFrom(8);
  const stagingUsageLine = buildInvoiceLine({
    amount: 460,
    description: '2,300 × $0.002 per call',
    entitlementId: uuidFor('api-calls'),
    entitlementSlug: 'api-calls',
    invoiceId: 'inv-globex-staging-renewal',
    label: 'API calls',
    metering: {
      ledger: {
        firstSeq: 12,
        instanceId: uuidFor('globex-staging'),
        lastSeq: 14,
        rows: 3,
        sumDelta: '2300',
        sumOverage: null,
      },
      measuredQuantity: '2300',
      negativeSegmentsFloored: 0,
      saleUnitFactor: '1',
      windows: 1,
    },
    quantity: '2300',
    seq: 1,
    serviceFrom: stagingFirst.from,
    serviceTo: stagingFirst.to,
    type: 'USAGE',
    unitAmountDecimal: '0.2',
  });
  lineReports[stagingUsageLine.id ?? ''] = callsJournal(
    'globex-staging',
    globexStaging.licenseId,
    stagingFirst,
    [900, 700, 700],
    -1,
    12,
  );

  // --- Acme US: a renewal held for its usage journal.
  const acmeUsPeriod = monthFrom(30);
  const heldLine = buildInvoiceLine({
    amount: 1250,
    description: '125,000 × $0.01 per call',
    entitlementId: uuidFor('api-calls'),
    entitlementSlug: 'api-calls',
    invoiceId: 'inv-acme-us-held',
    label: 'API calls, overage',
    metering: {
      ledger: {
        firstSeq: 41,
        instanceId: uuidFor('acme-us'),
        lastSeq: 45,
        rows: 5,
        sumDelta: '245400',
        sumOverage: '125000',
      },
      measuredQuantity: '125000',
      negativeSegmentsFloored: 0,
      saleUnitFactor: '1',
      windows: 1,
    },
    overage: {
      limits: [{ limitValue: '120000', overagePercent: 100, rows: 5 }],
      overageMeasured: '125000',
      usageMeasured: '245400',
    },
    quantity: '125000',
    seq: 1,
    serviceFrom: acmeUsPeriod.from,
    serviceTo: acmeUsPeriod.to,
    type: 'OVERAGE',
    unitAmountDecimal: '1',
  });
  lineReports[heldLine.id ?? ''] = callsJournal(
    'acme-us',
    acmeUs.licenseId,
    acmeUsPeriod,
    [80_000, 60_000, 45_400, 30_000, 30_000],
    120_000,
    41,
  );

  const invoices: Invoice[] = [
    buildInvoice({
      boundaryAt: globexActivationPeriod.from,
      createdAt: globexActivationPeriod.from,
      handoff: {
        claimCount: 1,
        leaseId: 'lease-1',
        leasedUntil: daysAgo(39),
        status: 'PENDING',
      },
      id: 'inv-globex-production-activation',
      identity: globexProd,
      issuedAt: globexActivationPeriod.from,
      kind: 'ACTIVATION',
      lines: [
        flatFee(
          'inv-globex-production-activation',
          1,
          globexActivationPeriod,
          'Business, monthly',
          9900,
          '1 × $99.00 per month',
        ),
      ],
    }),
    buildInvoice({
      boundaryAt: globexRenewalPeriod.from,
      createdAt: globexRenewalPeriod.from,
      handoff: { claimCount: 0, status: 'PENDING' },
      id: 'inv-globex-production-renewal',
      identity: globexProd,
      issuedAt: globexRenewalPeriod.from,
      lines: [
        globexUsageLine,
        globexOnboardingLine,
        globexExportsLine,
        flatFee(
          'inv-globex-production-renewal',
          4,
          globexRenewalPeriod,
          'Business, monthly',
          9900,
          '1 × $99.00 per month',
        ),
      ],
    }),
    buildInvoice({
      boundaryAt: stagingFirst.from,
      createdAt: stagingFirst.from,
      handoff: {
        acknowledgedAt: daysAgo(36),
        claimCount: 1,
        externalReference: 'ERP-2044',
        status: 'ACKNOWLEDGED',
      },
      id: 'inv-globex-staging-activation',
      identity: globexStaging,
      issuedAt: stagingFirst.from,
      kind: 'ACTIVATION',
      lines: [
        flatFee(
          'inv-globex-staging-activation',
          1,
          stagingFirst,
          'Starter, monthly',
          2900,
          '1 × $29.00 per month',
        ),
      ],
      paidAt: daysAgo(30),
      status: 'PAID',
    }),
    buildInvoice({
      boundaryAt: stagingRenewal.from,
      createdAt: stagingRenewal.from,
      handoff: { claimCount: 0, status: 'PENDING' },
      id: 'inv-globex-staging-renewal',
      identity: globexStaging,
      issuedAt: stagingRenewal.from,
      lines: [
        stagingUsageLine,
        flatFee(
          'inv-globex-staging-renewal',
          2,
          stagingRenewal,
          'Starter, monthly',
          2900,
          '1 × $29.00 per month',
        ),
      ],
    }),
    buildInvoice({
      boundaryAt: acmeUsPeriod.to,
      createdAt: daysAgo(1),
      hold: {
        heldAt: daysAgo(1),
        releaseReason: null,
        releasedAt: null,
        releasedBy: null,
      },
      holdDetail: {
        pairs: [
          {
            counterReportSeq: 45,
            detail: 'the reports should go on at 42, and the next one is 43',
            entitlementId: uuidFor('api-calls'),
            expected: '42',
            firstSeq: 41,
            found: '43',
            instanceId: uuidFor('acme-us'),
            invariant: 'LEDGER_SEQUENCE_GAP',
            lastSeq: 45,
            reportSeq: 43,
          },
        ],
      },
      holdReason: 'LEDGER_SEQUENCE_GAP',
      id: 'inv-acme-us-held',
      identity: acmeUs,
      lines: [
        heldLine,
        flatFee(
          'inv-acme-us-held',
          2,
          monthFrom(0),
          'Enterprise, monthly',
          25000,
          '1 × $250.00 per month',
        ),
      ],
      status: 'DRAFT',
    }),
    buildInvoice({
      boundaryAt: daysAgo(180),
      createdAt: daysAgo(180),
      currency: 'USD',
      daysUntilDue: 45,
      handoff: {
        acknowledgedAt: daysAgo(175),
        claimCount: 2,
        externalReference: 'ERP-1001',
        status: 'ACKNOWLEDGED',
      },
      id: 'inv-acme-production-activation',
      identity: acmeProd,
      issuedAt: daysAgo(180),
      kind: 'ACTIVATION',
      lines: [
        buildInvoiceLine({
          amount: 4800000,
          description: '1 × $48,000.00 per year',
          invoiceId: 'inv-acme-production-activation',
          label: 'Enterprise, annual',
          seq: 1,
          serviceFrom: daysAgo(180),
          serviceTo: daysFromNow(185),
          type: 'BASE',
          unitAmountDecimal: '4800000',
        }),
        // The agreement of Acme took a tenth off the base price of its first year.
        createAgreementDiscountLine(
          'inv-acme-production-activation',
          2,
          daysAgo(180),
          daysFromNow(185),
        ),
      ],
      paidAt: daysAgo(160),
      status: 'PAID',
    }),
    buildInvoice({
      boundaryAt: daysAgo(150),
      createdAt: daysAgo(150),
      id: 'inv-acme-legacy-voided',
      identity: acmeLegacy,
      issuedAt: daysAgo(150),
      lines: [
        flatFee(
          'inv-acme-legacy-voided',
          1,
          monthFrom(150),
          'Enterprise, monthly',
          25000,
          '1 × $250.00 per month',
        ),
      ],
      replacedByInvoiceId: 'inv-acme-legacy-replacement',
      status: 'VOID',
      voidReason: 'The invoice went to a former billing contact',
      voidedAt: daysAgo(148),
    }),
    buildInvoice({
      boundaryAt: daysAgo(150),
      createdAt: daysAgo(148),
      handoff: {
        claimCount: 1,
        leaseId: 'lease-2',
        leasedUntil: daysAgo(147),
        status: 'PENDING',
      },
      id: 'inv-acme-legacy-replacement',
      identity: acmeLegacy,
      issuedAt: daysAgo(148),
      lines: [
        flatFee(
          'inv-acme-legacy-replacement',
          1,
          monthFrom(150),
          'Enterprise, monthly',
          25000,
          '1 × $250.00 per month',
        ),
      ],
      replacesInvoiceId: 'inv-acme-legacy-voided',
    }),
    buildInvoice({
      boundaryAt: daysAgo(120),
      createdAt: daysAgo(120),
      handoff: {
        acknowledgedAt: daysAgo(118),
        claimCount: 1,
        externalReference: 'ERP-1090',
        status: 'ACKNOWLEDGED',
      },
      id: 'inv-acme-legacy-written-off',
      identity: acmeLegacy,
      issuedAt: daysAgo(120),
      lines: [
        flatFee(
          'inv-acme-legacy-written-off',
          1,
          monthFrom(120),
          'Enterprise, monthly',
          25000,
          '1 × $250.00 per month',
        ),
      ],
      status: 'UNCOLLECTIBLE',
      uncollectibleAt: daysAgo(30),
    }),
  ];

  return { invoices, lineReports };
}
