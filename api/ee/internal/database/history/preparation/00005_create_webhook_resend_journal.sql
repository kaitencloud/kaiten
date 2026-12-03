-- Local preparation candidate only, after 00004. Not in the embedded Goose history.
-- +goose Up

-- Separate from the initial-send pool of reservations, but all runtime
-- operations lock the same store/generation control row first. No default grant.
CREATE TABLE kaiten_ee_delivery.resend_budget (
    singleton     boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    max_rows      integer NOT NULL CHECK (max_rows > 0),
    reserved_rows integer NOT NULL DEFAULT 0 CHECK (reserved_rows BETWEEN 0 AND max_rows)
);

-- Owner-written positive evidence for this exact keyed request, including
-- aliases and immutable canonical target. A new client key alone is not proof.
CREATE TABLE kaiten_ee_delivery.resend_admission (
    request_id             uuid NOT NULL,
    organization_id        uuid NOT NULL,
    actor_id               uuid NOT NULL,
    request_endpoint       text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(request_endpoint) BETWEEN 1 AND 255),
    request_message        text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(request_message) BETWEEN 1 AND 255),
    vendor_organization_id uuid NOT NULL,
    instance_id            uuid NOT NULL,
    deployment_id          uuid NOT NULL,
    entitlement_id         uuid NOT NULL,
    provider_app           text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(provider_app) BETWEEN 1 AND 255),
    endpoint_id            text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(endpoint_id) BETWEEN 1 AND 255),
    message_id             text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(message_id) BETWEEN 1 AND 255),
    writer_generation      uuid NOT NULL,
    basis                  text NOT NULL CHECK (basis IN ('new_after_fence', 'verified_never_started')),
    PRIMARY KEY (request_id, writer_generation)
);

-- Unresolved old split/keyless effects have no trustworthy request key. Hold
-- the original provider delivery, not an invented actor/request/generation.
CREATE TABLE kaiten_ee_delivery.resend_legacy_hold (
    provider_app text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(provider_app) BETWEEN 1 AND 255),
    endpoint_id  text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(endpoint_id) BETWEEN 1 AND 255),
    message_id   text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(message_id) BETWEEN 1 AND 255),
    PRIMARY KEY (provider_app, endpoint_id, message_id)
);

CREATE TABLE kaiten_ee_delivery.resend_attempt (
    request_id             uuid PRIMARY KEY,
    organization_id        uuid NOT NULL,
    actor_id               uuid NOT NULL,
    request_endpoint       text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(request_endpoint) BETWEEN 1 AND 255),
    request_message        text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(request_message) BETWEEN 1 AND 255),
    vendor_organization_id uuid NOT NULL,
    instance_id            uuid NOT NULL,
    deployment_id          uuid NOT NULL,
    entitlement_id         uuid NOT NULL,
    provider_app           text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(provider_app) BETWEEN 1 AND 255),
    endpoint_id            text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(endpoint_id) BETWEEN 1 AND 255),
    message_id             text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(message_id) BETWEEN 1 AND 255),
    writer_generation      uuid NOT NULL,
    attempt_id             uuid NOT NULL UNIQUE,
    phase                  text NOT NULL DEFAULT 'claimed',
    outcome                text NOT NULL DEFAULT '',
    claimed_at             timestamptz NOT NULL DEFAULT statement_timestamp(),
    intent_at              timestamptz,
    finished_at            timestamptz,
    CHECK ((phase = 'intent') = (intent_at IS NOT NULL)),
    CHECK ((outcome = '') = (finished_at IS NULL)),
    CHECK ((phase = 'claimed' AND outcome IN ('', 'webhook_not_found', 'message_not_found',
               'not_delivered_to_endpoint', 'payload_unavailable', 'rate_limited', 'precheck_unavailable'))
        OR (phase = 'intent' AND outcome IN ('', 'queued', 'not_delivered_to_endpoint',
               'refused', 'rate_limited', 'ineligible', 'precheck_unavailable', 'held')))
);

-- An unfinished or held attempt has no expiry or generation bypass. The
-- canonical guard is independent of tenant/actor, aliases and other binding
-- fields. Also pin the old alias pair while pending, in case of a remap.
CREATE UNIQUE INDEX resend_attempt_pending_delivery
    ON kaiten_ee_delivery.resend_attempt (provider_app, endpoint_id, message_id)
    WHERE outcome IN ('', 'held');
CREATE UNIQUE INDEX resend_attempt_pending_alias
    ON kaiten_ee_delivery.resend_attempt (organization_id, request_endpoint, request_message)
    WHERE outcome IN ('', 'held');

REVOKE ALL ON kaiten_ee_delivery.resend_budget, kaiten_ee_delivery.resend_admission,
    kaiten_ee_delivery.resend_legacy_hold, kaiten_ee_delivery.resend_attempt FROM PUBLIC;
