-- Local Compose sandbox only, via scripts/local-edition.sh. Never point at an
-- external socket, load a user DSN, or use these passwords outside development.
SELECT 'CREATE ROLE kaiten_dev_saas_owner LOGIN PASSWORD ''local-owner'''
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'kaiten_dev_saas_owner') \gexec
SELECT 'CREATE ROLE kaiten_dev_saas_reader LOGIN PASSWORD ''local-reader'''
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'kaiten_dev_saas_reader') \gexec

SELECT 'CREATE DATABASE kaiten_dev_saas OWNER kaiten_dev_saas_owner'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'kaiten_dev_saas') \gexec
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT FROM pg_database WHERE datname = 'kaiten_dev_saas'
        AND datdba = 'kaiten_dev_saas_owner'::regrole
    ) THEN
        RAISE EXCEPTION 'existing local SaaS database has an unexpected owner';
    END IF;
    IF EXISTS (
        SELECT FROM pg_roles WHERE rolname IN ('kaiten_dev_saas_owner', 'kaiten_dev_saas_reader')
        AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls OR NOT rolcanlogin)
    ) OR EXISTS (
        SELECT FROM pg_auth_members
        WHERE member IN ('kaiten_dev_saas_owner'::regrole, 'kaiten_dev_saas_reader'::regrole)
    ) THEN
        RAISE EXCEPTION 'existing local SaaS login has unexpected privileges';
    END IF;
END $$;

\connect kaiten_dev_saas
GRANT CONNECT ON DATABASE kaiten_dev_saas TO kaiten_dev_saas_reader;
GRANT USAGE ON SCHEMA public TO kaiten_dev_saas_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE kaiten_dev_saas_owner IN SCHEMA public
    GRANT SELECT ON TABLES TO kaiten_dev_saas_reader;
-- Keep the existing status projection readable if the local store is v3.
SELECT 'GRANT SELECT ON TABLE public.demo_seed_run TO kaiten_dev_saas_reader'
WHERE to_regclass('public.demo_seed_run') IS NOT NULL \gexec
