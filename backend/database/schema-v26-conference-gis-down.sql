BEGIN;

-- Preserve any coordinates/evidence entered since v26 before removing columns.
CREATE TABLE IF NOT EXISTS conference_location_gis_v26_rollback (
    conference_id UUID PRIMARY KEY,
    location_latitude NUMERIC(9,6),
    location_longitude NUMERIC(9,6),
    location_map_status VARCHAR(20) NOT NULL,
    location_verification_source VARCHAR(300),
    location_verified_at DATE,
    preserved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO conference_location_gis_v26_rollback
    (conference_id,location_latitude,location_longitude,location_map_status,location_verification_source,location_verified_at,preserved_at)
SELECT id,location_latitude,location_longitude,location_map_status,location_verification_source,location_verified_at,NOW()
FROM conferences
ON CONFLICT (conference_id) DO UPDATE SET
    location_latitude=EXCLUDED.location_latitude,
    location_longitude=EXCLUDED.location_longitude,
    location_map_status=EXCLUDED.location_map_status,
    location_verification_source=EXCLUDED.location_verification_source,
    location_verified_at=EXCLUDED.location_verified_at,
    preserved_at=EXCLUDED.preserved_at;

DROP INDEX IF EXISTS idx_conferences_map_filters;
ALTER TABLE conferences
    DROP CONSTRAINT IF EXISTS chk_conferences_verified_location_has_evidence,
    DROP CONSTRAINT IF EXISTS chk_conferences_location_map_status,
    DROP CONSTRAINT IF EXISTS chk_conferences_location_coordinates_pair,
    DROP CONSTRAINT IF EXISTS chk_conferences_location_longitude,
    DROP CONSTRAINT IF EXISTS chk_conferences_location_latitude,
    DROP COLUMN IF EXISTS location_verified_at,
    DROP COLUMN IF EXISTS location_verification_source,
    DROP COLUMN IF EXISTS location_map_status,
    DROP COLUMN IF EXISTS location_longitude,
    DROP COLUMN IF EXISTS location_latitude;
DELETE FROM schema_migrations WHERE version='v26_conference_gis';

COMMIT;
