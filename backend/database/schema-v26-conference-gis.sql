BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='conferences' AND column_name='conference_type')
       OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='conferences' AND column_name='is_public') THEN
        RAISE EXCEPTION 'GIS v26 requires the conference publication classification migration to be applied first.';
    END IF;
END $$;

ALTER TABLE conferences
    ADD COLUMN IF NOT EXISTS location_latitude NUMERIC(9,6),
    ADD COLUMN IF NOT EXISTS location_longitude NUMERIC(9,6),
    ADD COLUMN IF NOT EXISTS location_map_status VARCHAR(20) NOT NULL DEFAULT 'UNVERIFIED',
    ADD COLUMN IF NOT EXISTS location_verification_source VARCHAR(300),
    ADD COLUMN IF NOT EXISTS location_verified_at DATE;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_conferences_location_latitude') THEN
        ALTER TABLE conferences ADD CONSTRAINT chk_conferences_location_latitude
            CHECK (location_latitude IS NULL OR location_latitude BETWEEN -90 AND 90);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_conferences_location_longitude') THEN
        ALTER TABLE conferences ADD CONSTRAINT chk_conferences_location_longitude
            CHECK (location_longitude IS NULL OR location_longitude BETWEEN -180 AND 180);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_conferences_location_coordinates_pair') THEN
        ALTER TABLE conferences ADD CONSTRAINT chk_conferences_location_coordinates_pair
            CHECK ((location_latitude IS NULL) = (location_longitude IS NULL));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_conferences_location_map_status') THEN
        ALTER TABLE conferences ADD CONSTRAINT chk_conferences_location_map_status
            CHECK (location_map_status IN ('UNVERIFIED','VERIFIED'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_conferences_verified_location_has_evidence') THEN
        ALTER TABLE conferences ADD CONSTRAINT chk_conferences_verified_location_has_evidence
            CHECK (location_map_status <> 'VERIFIED' OR
                (location_latitude IS NOT NULL AND location_longitude IS NOT NULL
                 AND NULLIF(BTRIM(location_verification_source),'') IS NOT NULL
                 AND location_verified_at IS NOT NULL));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_conferences_map_filters
    ON conferences (start_time, organization_id, status);

CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(40) PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO schema_migrations(version) VALUES ('v26_conference_gis') ON CONFLICT DO NOTHING;

-- Restore previously entered GIS values after an operator rollback/re-apply.
DO $$
BEGIN
    IF to_regclass('public.conference_location_gis_v26_rollback') IS NOT NULL THEN
        UPDATE conferences c SET
            location_latitude=b.location_latitude,
            location_longitude=b.location_longitude,
            location_map_status=b.location_map_status,
            location_verification_source=b.location_verification_source,
            location_verified_at=b.location_verified_at
        FROM public.conference_location_gis_v26_rollback b
        WHERE b.conference_id=c.id;
    END IF;
END $$;

COMMIT;
