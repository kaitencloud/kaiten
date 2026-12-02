-- OFFLINE SQLC REVIEW FIXTURE ONLY. Not a migration, prepared-schema
-- certificate, or permission to prepare or enable writers anywhere.
-- An independent operator would have to approve a virgin organization and
-- assign a never-reused generation only after proving exclusive ownership.
CREATE TABLE public.demo_seed_continuation (
    external_organization_id text PRIMARY KEY CHECK (external_organization_id <> ''),
    organization_id uuid NOT NULL UNIQUE CHECK (organization_id <> '00000000-0000-0000-0000-000000000000'),
    generation_id uuid NOT NULL UNIQUE CHECK (generation_id <> '00000000-0000-0000-0000-000000000000'),
    prepared_until timestamptz NOT NULL,
    actor_id uuid CHECK (actor_id <> '00000000-0000-0000-0000-000000000000'),
    attempt_id uuid UNIQUE CHECK (attempt_id <> '00000000-0000-0000-0000-000000000000'),
    valid_until timestamptz,
    claimed_at timestamptz,
    dispatched_at timestamptz,
    CHECK (
        (attempt_id IS NULL AND actor_id IS NULL AND valid_until IS NULL AND claimed_at IS NULL AND dispatched_at IS NULL)
        OR (attempt_id IS NOT NULL AND actor_id IS NOT NULL AND valid_until IS NOT NULL AND claimed_at IS NOT NULL
            AND claimed_at < valid_until AND valid_until <= prepared_until
            AND (dispatched_at IS NULL OR (claimed_at <= dispatched_at AND dispatched_at < valid_until)))
    )
);
