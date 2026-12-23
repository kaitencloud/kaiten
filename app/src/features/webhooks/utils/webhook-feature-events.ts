import type { WebhookEventEntries } from './webhook-event-catalogue';

// The Feature events of the webhook catalogue (webhook-event-catalogue.ts),
// listed apart so that the catalogue stays under the size limit. A Feature
// moves through its stages, ARCHIVED included, with FEATURE_STAGE_CHANGED: no
// event of its own archives one. The catalogue's checks hold here too: each
// entry's type is checked against the contract, a name that leaves it fails
// typecheck, and the catalogue fails while an event is in no file.
export const FEATURE_WEBHOOK_EVENTS = {
  FEATURE_CARRIED_CHANGED: {
    type: 'com.kaiten.feature.v1.carried_changed',
    group: 'feature',
  },
  FEATURE_CREATED: {
    type: 'com.kaiten.feature.v1.created',
    group: 'feature',
  },
  FEATURE_DELETED: {
    type: 'com.kaiten.feature.v1.deleted',
    group: 'feature',
  },
  FEATURE_LINKED_ENTITLEMENTS_CHANGED: {
    type: 'com.kaiten.feature.v1.linked_entitlements_changed',
    group: 'feature',
  },
  FEATURE_LINKED_FLAGS_CHANGED: {
    type: 'com.kaiten.feature.v1.linked_flags_changed',
    group: 'feature',
  },
  FEATURE_STAGE_CHANGED: {
    type: 'com.kaiten.feature.v1.stage_changed',
    group: 'feature',
  },
  FEATURE_TARGET_CHANGED: {
    type: 'com.kaiten.feature.v1.target_changed',
    group: 'feature',
  },
  FEATURE_UPDATED: {
    type: 'com.kaiten.feature.v1.updated',
    group: 'feature',
  },
} as const satisfies Partial<WebhookEventEntries>;
