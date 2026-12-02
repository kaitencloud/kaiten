-- Local preparation candidate only. Not in the embedded legacy Goose history.
-- +goose Up
CREATE SCHEMA kaiten_ee_delivery;

-- Empty/closed by default. Owner-managed pins and bounds, separate from the
-- runtime role (which can increment the two reservation counters only).
CREATE TABLE kaiten_ee_delivery.control (
    singleton               boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    store_id                uuid NOT NULL,
    evidence_key_tag        bytea NOT NULL CHECK (octet_length(evidence_key_tag) = 32),
    writer_generation       uuid,
    max_rows                integer NOT NULL CHECK (max_rows > 0),
    max_evidence_bytes      bigint NOT NULL CHECK (max_evidence_bytes > 0),
    reserved_rows           integer NOT NULL DEFAULT 0 CHECK (reserved_rows BETWEEN 0 AND max_rows),
    reserved_evidence_bytes bigint NOT NULL DEFAULT 0 CHECK (reserved_evidence_bytes BETWEEN 0 AND max_evidence_bytes)
);

-- Explicit new-generation membership attested by the fence owner, never by
-- the callback. No application writes. These records contain no event bodies.
CREATE TABLE kaiten_ee_delivery.new_work (
    organization_id        text COLLATE pg_catalog."C" NOT NULL CHECK (organization_id = (organization_id::uuid)::text),
    source                 text COLLATE pg_catalog."C" NOT NULL CHECK (source = 'debezium:outbox_events:webhook-delivery'),
    message_id             text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(message_id) BETWEEN 1 AND 255),
    vendor_organization_id uuid NOT NULL,
    instance_id            uuid NOT NULL,
    deployment_id          uuid NOT NULL,
    entitlement_id         uuid NOT NULL,
    provider_app           text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(provider_app) BETWEEN 1 AND 255),
    writer_generation      uuid NOT NULL,
    PRIMARY KEY (organization_id, source, message_id)
);

CREATE TABLE kaiten_ee_delivery.attempt (
    organization_id        text COLLATE pg_catalog."C" NOT NULL CHECK (organization_id = (organization_id::uuid)::text),
    source                 text COLLATE pg_catalog."C" NOT NULL CHECK (source = 'debezium:outbox_events:webhook-delivery'),
    message_id             text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(message_id) BETWEEN 1 AND 255),
    vendor_organization_id uuid NOT NULL,
    instance_id            uuid NOT NULL,
    deployment_id          uuid NOT NULL,
    entitlement_id         uuid NOT NULL,
    provider_app           text COLLATE pg_catalog."C" NOT NULL CHECK (octet_length(provider_app) BETWEEN 1 AND 255),
    writer_generation      uuid NOT NULL,
    attempt_id             uuid NOT NULL UNIQUE,
    evidence_tag           bytea NOT NULL CHECK (octet_length(evidence_tag) = 32),
    sealed_envelope        bytea CHECK (octet_length(sealed_envelope) BETWEEN 29 AND 262172),
    state                  text NOT NULL DEFAULT 'claimed',
    debit_result           text NOT NULL DEFAULT '' CHECK (debit_result IN ('', 'accepted', 'soft_overuse', 'refused', 'unknown')),
    send_result            text NOT NULL DEFAULT '' CHECK (send_result IN ('', 'accepted', 'refused', 'unknown')),
    claimed_at             timestamptz NOT NULL DEFAULT statement_timestamp(),
    debit_intent_at        timestamptz,
    send_intent_at         timestamptz,
    finished_at            timestamptz,
    reason                 text CHECK (reason IN (
        'ineligible', 'authority_unavailable', 'debit_refused', 'debit_unknown',
        'send_accepted', 'send_refused', 'send_unknown', 'send_intent_unconfirmed'
    )),
    PRIMARY KEY (organization_id, source, message_id),
    CHECK (state IN ('claimed', 'debit_intent', 'send_intent', 'delivered', 'suppressed', 'held')),
    CHECK ((state = 'claimed') = (debit_intent_at IS NULL)),
    CHECK (send_intent_at IS NULL OR debit_result IN ('accepted', 'soft_overuse')),
    CHECK (debit_result NOT IN ('accepted', 'soft_overuse') OR send_intent_at IS NOT NULL
           OR (state = 'held' AND reason = 'send_intent_unconfirmed')),
    CHECK (reason IS DISTINCT FROM 'send_intent_unconfirmed'
           OR (state = 'held' AND send_result = '' AND debit_result IN ('accepted', 'soft_overuse'))),
    CHECK ((state IN ('delivered', 'suppressed', 'held')) = (finished_at IS NOT NULL)),
    CHECK ((reason IS NOT NULL) = (finished_at IS NOT NULL)),
    CHECK ((sealed_envelope IS NULL) = (state IN ('delivered', 'suppressed'))),
    CHECK (state NOT IN ('claimed', 'debit_intent') OR (debit_result = '' AND send_result = '')),
    CHECK (state <> 'send_intent' OR (send_intent_at IS NOT NULL AND send_result = '')),
    CHECK (send_result = '' OR send_intent_at IS NOT NULL),
    CHECK ((state = 'delivered') = (send_result = 'accepted')),
    CHECK (state <> 'suppressed' OR debit_result IN ('', 'refused'))
);

REVOKE ALL ON SCHEMA kaiten_ee_delivery FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA kaiten_ee_delivery FROM PUBLIC;
