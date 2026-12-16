// What needs attention, per view: the builder of each, and what they share (the line
// type, the paths a line leads to, the labels of the checks).
export { billingQuietChecks, buildBillingAttention } from './attention-billing';
export {
  buildCustomersAttention,
  customersQuietChecks,
} from './attention-customers';
export { buildIntegrationAttention } from './attention-integration';
export {
  buildOfferAttention,
  flagsQuietChecks,
  neverEvaluated,
  offerQuietChecks,
} from './attention-offer';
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
} from './attention-shared';
