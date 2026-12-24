// Response shapes for GET /api/demo/status and POST /api/demo/seed. A hosted
// layer answers those paths behind the shared /api origin; they are absent from
// kaiten's own OpenAPI document, which is why these are hand-written rather
// than generated. A deployment that does not serve them leaves the feature off
// (see lib/feature-flags: every platform flag is false with no metering
// deployment configured).

export type DemoOperation = 'seed' | 'reset';

export interface DemoStatus {
  is_demo: boolean;
  /** The whole dataset is there. */
  seeded: boolean;
  /** A run is in progress, whichever it is: `operation` tells. */
  seeding: boolean;
  /** Absent when nothing runs, and from a service older than this field. */
  operation?: DemoOperation;
  /** There is demo data to remove, whole or not. Absent from an older service. */
  resettable?: boolean;
  /** The last run, when it did not finish. */
  failure?: DemoRunFailure;
  /**
   * Part of the dataset was deleted by hand since it was seeded, and the
   * organization is back on the free plan. Absent otherwise.
   */
  data_removed?: boolean;
  /**
   * The organization's customer asked for this demo and nothing was ever seeded
   * in it: whoever opens it starts the seed, without a click. Absent otherwise.
   */
  seed_on_open?: boolean;
}

export interface DemoRunFailure {
  operation: DemoOperation;
  /** One of the reasons `demoFailureReasonKey` words, or a newer one. */
  reason: string;
}

export interface DemoSeedResult {
  status: string;
}

export interface DemoResetResult {
  status: string;
}
