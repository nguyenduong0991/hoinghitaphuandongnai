BEGIN;

ALTER TABLE conferences
    ADD COLUMN IF NOT EXISTS conference_type VARCHAR(20) NOT NULL DEFAULT 'INTERNAL',
    ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_conferences_conference_type') THEN
        ALTER TABLE conferences ADD CONSTRAINT chk_conferences_conference_type
            CHECK (conference_type IN ('INTERNAL','STAFF_TRAINING','PUBLIC'));
    END IF;
END $$;

-- Preserve an explicit legacy publication choice, but do not infer PUBLIC from approval status.
-- All rows without that flag keep the safe INTERNAL/FALSE defaults.
UPDATE conferences SET conference_type='PUBLIC'
WHERE is_public=TRUE AND conference_type='INTERNAL';

CREATE INDEX IF NOT EXISTS idx_conferences_public_start
    ON conferences (start_time)
    WHERE is_public=TRUE AND status='APPROVED' AND conference_type='PUBLIC';

CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(40) PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO schema_migrations(version) VALUES ('v25_conference_publication_type') ON CONFLICT DO NOTHING;

-- Preserve publication classifications across an operator rollback/re-apply.
DO $$
BEGIN
    IF to_regclass('public.conference_publication_v25_rollback') IS NOT NULL THEN
        UPDATE conferences c SET conference_type=b.conference_type,is_public=b.is_public
        FROM public.conference_publication_v25_rollback b WHERE b.conference_id=c.id;
    END IF;
END $$;

COMMIT;
