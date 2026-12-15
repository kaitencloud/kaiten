import type { FeatureFlag, Voucher } from '@/api-client';
import type { FlagEvaluation } from '../hooks/use-flag-evaluations';
import {
  rolloutStateAt,
  variantsServedBy,
} from '../rollout/logic/flag-serving';

export type SignalKind =
  | 'never-evaluated'
  | 'rollout-complete'
  | 'names-license-version'
  | 'unused-variant'
  | 'disabled'
  | 'rollout-running'
  | 'rollout-scheduled'
  | 'voucher-grant'
  | 'no-rule';
export type SignalFilter =
  | 'rollout'
  | 'cleanup'
  | 'never-evaluated'
  | 'disabled'
  | 'no-rule'
  | 'voucher';
export type SignalContext = {
  flag: FeatureFlag;
  now: Date;
  evaluation?: FlagEvaluation;
  vouchers: readonly Voucher[];
};

/** A reading of text, not a CEL parse: literals/comments can also name this key. */
export const namesLicenseVersion = (context: SignalContext) =>
  licenseVersionRuleNames(context).length > 0;
export const isDisabled = ({ flag }: SignalContext) => !flag.enabled;
export const hasNoRule = ({ flag }: SignalContext) =>
  (flag.targetings?.length ?? 0) === 0;
export const isNeverEvaluated = ({ flag, evaluation }: SignalContext) =>
  flag.enabled && evaluation?.count === 0;

export function grantingVouchers(
  flag: FeatureFlag,
  vouchers: readonly Voucher[],
) {
  return vouchers.filter((voucher) =>
    voucher.flagGrants.some((grant) => grant.flagSlug === flag.slug),
  );
}
export function activeVariantGrants(
  flag: FeatureFlag,
  vouchers: readonly Voucher[],
) {
  if (!flag.enabled) return [];
  const variants = new Set(
    (flag.variants ?? []).map((variant) => variant.name),
  );
  return grantingVouchers(flag, vouchers)
    .filter((voucher) => voucher.status === 'ACTIVE')
    .flatMap((voucher) =>
      voucher.flagGrants.filter(
        (grant) => grant.flagSlug === flag.slug && variants.has(grant.variant),
      ),
    );
}
export const isVoucherGranted = ({ flag, vouchers }: SignalContext) =>
  flag.enabled && activeVariantGrants(flag, vouchers).length > 0;
export function unusedVariants({ flag, vouchers }: SignalContext) {
  const served = new Set(
    [flag.default_variant, ...(flag.targetings ?? [])].flatMap(
      variantsServedBy,
    ),
  );
  activeVariantGrants(flag, vouchers).forEach((grant) =>
    served.add(grant.variant),
  );
  return (flag.variants ?? []).filter((variant) => !served.has(variant.name));
}
export const hasUnusedVariant = (context: SignalContext) =>
  unusedVariants(context).length > 0;
function hasRollout(
  context: SignalContext,
  state: 'running' | 'scheduled' | 'complete',
) {
  return (
    context.flag.enabled &&
    (context.flag.targetings ?? []).some(
      (rule) =>
        rule.type === 'rollout_date' &&
        rolloutStateAt(rule, context.now) === state,
    )
  );
}
export const isRolloutComplete = (context: SignalContext) =>
  hasRollout(context, 'complete');
export const isRolloutRunning = (context: SignalContext) =>
  hasRollout(context, 'running');
export const isRolloutScheduled = (context: SignalContext) =>
  hasRollout(context, 'scheduled');

/** Product policy in one place: each named predicate and its attention weight. */
export const SIGNALS: Record<
  SignalKind,
  { weight: number; predicate: (context: SignalContext) => boolean }
> = {
  'never-evaluated': { weight: 90, predicate: isNeverEvaluated },
  'rollout-complete': { weight: 80, predicate: isRolloutComplete },
  'names-license-version': { weight: 70, predicate: namesLicenseVersion },
  'unused-variant': { weight: 60, predicate: hasUnusedVariant },
  disabled: { weight: 50, predicate: isDisabled },
  'rollout-running': { weight: 40, predicate: isRolloutRunning },
  'rollout-scheduled': { weight: 30, predicate: isRolloutScheduled },
  'voucher-grant': { weight: 20, predicate: isVoucherGranted },
  'no-rule': { weight: 10, predicate: hasNoRule },
};
export function flagSignals(context: SignalContext): SignalKind[] {
  return (Object.keys(SIGNALS) as SignalKind[]).flatMap((kind) => {
    if (!SIGNALS[kind].predicate(context)) return [];
    switch (kind) {
      case 'names-license-version':
        return licenseVersionRuleNames(context).map(() => kind);
      case 'rollout-running':
        return rolloutRuleNames(context, 'running').map(() => kind);
      case 'rollout-scheduled':
        return rolloutRuleNames(context, 'scheduled').map(() => kind);
      case 'rollout-complete':
        return rolloutRuleNames(context, 'complete').map(() => kind);
      case 'voucher-grant':
        return activeVariantGrants(context.flag, context.vouchers).map(
          () => kind,
        );
      default:
        return [kind];
    }
  });
}
export function attentionRank(signals: readonly SignalKind[]) {
  return signals.length
    ? Math.max(...signals.map((kind) => SIGNALS[kind].weight)) +
        (signals.length - 1) / 100
    : 0;
}
export type FlagReading = {
  flag: FeatureFlag;
  signals: SignalKind[];
  attention: number;
  evaluation?: FlagEvaluation;
  reasons: Partial<Record<SignalKind, string[]>>;
};
export function readFlag(context: SignalContext): FlagReading {
  const signals = flagSignals(context);
  return {
    flag: context.flag,
    signals,
    attention: attentionRank(signals),
    evaluation: context.evaluation,
    reasons: {
      'unused-variant': unusedVariants(context).map((variant) => variant.name),
      'names-license-version': licenseVersionRuleNames(context),
      'rollout-running': rolloutRuleNames(context, 'running'),
      'rollout-scheduled': rolloutRuleNames(context, 'scheduled'),
      'rollout-complete': rolloutRuleNames(context, 'complete'),
      'voucher-grant': grantingVouchers(context.flag, context.vouchers)
        .filter(
          (voucher) => activeVariantGrants(context.flag, [voucher]).length > 0,
        )
        .map((voucher) => voucher.name),
    },
  };
}
function licenseVersionRuleNames(context: SignalContext) {
  return (context.flag.targetings ?? [])
    .filter((rule) => /__kaiten\s*\.\s*license\s*\.\s*slug\b/.test(rule.rule))
    .map((rule) => rule.name);
}

function rolloutRuleNames(
  context: SignalContext,
  state: 'running' | 'scheduled' | 'complete',
) {
  return (context.flag.targetings ?? [])
    .filter(
      (rule) =>
        rule.type === 'rollout_date' &&
        rolloutStateAt(rule, context.now) === state,
    )
    .map((rule) => rule.name);
}

export const SIGNAL_FILTERS: SignalFilter[] = [
  'rollout',
  'cleanup',
  'never-evaluated',
  'disabled',
  'no-rule',
  'voucher',
];
export const SIGNAL_PREDICATES: Record<
  SignalFilter,
  (row: FlagReading) => boolean
> = {
  rollout: (row) => row.signals.includes('rollout-running'),
  cleanup: (row) =>
    row.signals.includes('rollout-complete') ||
    row.signals.includes('unused-variant'),
  'never-evaluated': (row) => row.signals.includes('never-evaluated'),
  disabled: (row) => row.signals.includes('disabled'),
  'no-rule': (row) => row.signals.includes('no-rule'),
  voucher: (row) => row.signals.includes('voucher-grant'),
};
export const countSignal = (
  rows: readonly FlagReading[],
  signal: SignalFilter,
) => rows.filter(SIGNAL_PREDICATES[signal]).length;
/** Highest attention first, names break ties in the app's language. */
export function compareAttention(
  a: FlagReading,
  b: FlagReading,
  locale: string,
) {
  return (
    b.attention - a.attention ||
    a.flag.name.localeCompare(b.flag.name, locale, { sensitivity: 'base' })
  );
}
