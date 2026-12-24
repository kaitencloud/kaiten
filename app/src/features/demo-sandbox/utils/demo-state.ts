import type { DemoOperation, DemoRunFailure, DemoStatus } from '../types';

/** What the banner and the Settings card show, and offer, for a status. */
export interface DemoState {
  /** The run in progress, or the one just asked for. */
  running?: DemoOperation;
  /** The last run, when it did not finish and nothing runs since. */
  failure?: DemoRunFailure;
  /** Demo data was deleted by hand: seeding again restores it, and the plan. */
  dataRemoved: boolean;
  canSeed: boolean;
  canReset: boolean;
}

/**
 * Reads the status. `asked` is the operation this page has just requested,
 * which the status does not show yet.
 *
 * A service older than `operation`, `resettable` and `failure` answers without
 * them: then a run is taken for a seed, and only a whole dataset can be reset.
 */
export function demoStateOf(
  status: DemoStatus,
  asked?: DemoOperation,
): DemoState {
  const running =
    asked ?? (status.seeding ? (status.operation ?? 'seed') : undefined);

  return {
    running,
    failure: running ? undefined : status.failure,
    dataRemoved: !running && status.data_removed === true,
    canSeed: !status.seeded,
    canReset: status.resettable ?? status.seeded,
  };
}

const FAILURE_REASON_KEYS: Readonly<Record<string, string>> = {
  interrupted: 'Features.DemoSandbox.FailureReasons.interrupted',
  session_expired: 'Features.DemoSandbox.FailureReasons.session_expired',
  forbidden: 'Features.DemoSandbox.FailureReasons.forbidden',
  limit_reached: 'Features.DemoSandbox.FailureReasons.limit_reached',
  conflict: 'Features.DemoSandbox.FailureReasons.conflict',
  unavailable: 'Features.DemoSandbox.FailureReasons.unavailable',
};

/** The key of the sentence that says why a run stopped. */
export function demoFailureReasonKey(reason: string): string {
  return Object.hasOwn(FAILURE_REASON_KEYS, reason)
    ? FAILURE_REASON_KEYS[reason]
    : 'Features.DemoSandbox.FailureReasons.unknown';
}
