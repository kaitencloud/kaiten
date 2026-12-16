// What the summary says needs attention, per view: the Customers builder, the
// Offer builder, the Integration builder, the Billing builder and what they share (the line type, the paths a line
// leads to, the labels of the checks).
export { billingQuietChecks, buildBillingAttention } from './attention-billing';
export { buildCustomersAttention } from './attention-customers';
export { buildOfferAttention, offerQuietChecks } from './attention-offer';
export { buildIntegrationAttention } from './attention-integration';
export {
  type AttentionAction,
  type AttentionLine,
  type AttentionTone,
  type BillingStatusKey,
  billingStatusKey,
  billingStatusLabel,
  CUSTOMERS_CHECKS,
  INTEGRATION_CHECKS,
  quietChecks,
  instanceEntitlementsPath,
  instancePath,
  licensesEndingAtRisk,
} from './attention-shared';
