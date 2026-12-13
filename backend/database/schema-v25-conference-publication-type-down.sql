BEGIN;

CREATE TABLE IF NOT EXISTS public.conference_publication_v25_rollback (
    conference_id UUID PRIMARY KEY,
    conference_type VARCHAR(20) NOT NULL,
    is_public BOOLEAN NOT NULL
);

INSERT INTO public.conference_publication_v25_rollback(conference_id,conference_type,is_public)
SELECT id,conference_type,is_public FROM public.conferences
ON CONFLICT (conference_id) DO UPDATE SET
    conference_type=EXCLUDED.conference_type,
    is_public=EXCLUDED.is_public;

DROP INDEX IF EXISTS public.idx_conferences_public_start;
ALTER TABLE public.conferences
    DROP COLUMN IF EXISTS is_public,
    DROP COLUMN IF EXISTS conference_type;
DELETE FROM public.schema_migrations WHERE version='v25_conference_publication_type';

COMMIT;
