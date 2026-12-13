const YEAR_RE = /^\d{4}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES = new Set(["PENDING", "APPROVED", "COMPLETED", "REJECTED", "CANCELLED", "RESCHEDULED"]);
const MAP_COLUMNS = `c.id,c.code,c.title,c.start_time,c.end_time,c.status,
    c.conference_type,c.is_public,c.location_name,c.location_address,
    c.location_latitude,c.location_longitude,c.location_map_status,
    c.location_verification_source,c.location_verified_at,o.id AS organization_id,o.name AS organization_name`;

class MapFilterError extends Error {}

function buildConferenceMapQuery({ publicOnly = false, filters = {} } = {}) {
    const clauses = [];
    const params = [];
    const bind = value => { params.push(value); return `$${params.length}`; };
    if (publicOnly) clauses.push("c.conference_type='PUBLIC'", "c.is_public=TRUE", "c.status='APPROVED'");
    if (filters.year) {
        const year = String(filters.year).trim();
        if (!YEAR_RE.test(year) || Number(year) < 1900 || Number(year) > 2200) throw new MapFilterError("Năm lọc không hợp lệ.");
        clauses.push(`c.start_time >= ${bind(`${year}-01-01 00:00:00+07:00`)}::timestamptz AND c.start_time < ${bind(`${Number(year) + 1}-01-01 00:00:00+07:00`)}::timestamptz`);
    }
    if (filters.organization_id) {
        const organizationId = String(filters.organization_id).trim();
        if (!UUID_RE.test(organizationId)) throw new MapFilterError("Địa bàn lọc không hợp lệ.");
        clauses.push(`c.organization_id=${bind(organizationId)}::uuid`);
    }
    if (filters.status) {
        const status = String(filters.status).trim().toUpperCase();
        if (!STATUSES.has(status)) throw new MapFilterError("Trạng thái lọc không hợp lệ.");
        clauses.push(publicOnly ? (status === "APPROVED" ? "c.status='APPROVED'" : "FALSE") : `c.status=${bind(status)}`);
    }
    if (filters.q) {
        const query = String(filters.q).normalize("NFKC").trim();
        if (query.length > 120) throw new MapFilterError("Từ khóa tìm kiếm tối đa 120 ký tự.");
        if (query) {
            const escaped = query.replace(/!/g, "!!").replace(/%/g, "!%").replace(/_/g, "!_");
            const value = bind(`%${escaped}%`);
            clauses.push(`(c.code ILIKE ${value} ESCAPE '!' OR c.title ILIKE ${value} ESCAPE '!' OR COALESCE(c.location_name,'') ILIKE ${value} ESCAPE '!' OR COALESCE(c.location_address,'') ILIKE ${value} ESCAPE '!' OR o.name ILIKE ${value} ESCAPE '!')`);
        }
    }
    const where = clauses.length ? clauses.join(" AND ") : "TRUE";
    return {
        text: `SELECT ${MAP_COLUMNS},COUNT(*) OVER()::int AS total_count
            FROM conferences c JOIN organizations o ON o.id=c.organization_id
            WHERE ${where}
            ORDER BY c.start_time DESC NULLS LAST,c.code
            LIMIT 5000`,
        values: params,
        publicOnly
    };
}

function normalizeLocationUpdate(body = {}) {
    const latRaw = body.latitude;
    const lngRaw = body.longitude;
    const coordinate = value => {
        if (value == null || (typeof value === "string" && !value.trim())) return null;
        if (!["string", "number"].includes(typeof value)) throw new MapFilterError("Tọa độ không hợp lệ.");
        return Number(value);
    };
    const latitude = coordinate(latRaw);
    const longitude = coordinate(lngRaw);
    const status = String(body.status || "UNVERIFIED").trim().toUpperCase();
    const source = String(body.source || "").normalize("NFKC").trim();
    const verifiedAt = String(body.verified_at || "").trim() || null;
    if ((latitude === null) !== (longitude === null)) throw new MapFilterError("Cần nhập đồng thời cả vĩ độ và kinh độ.");
    if (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) throw new MapFilterError("Vĩ độ phải từ -90 đến 90.");
    if (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) throw new MapFilterError("Kinh độ phải từ -180 đến 180.");
    if (!["UNVERIFIED", "VERIFIED"].includes(status)) throw new MapFilterError("Trạng thái xác minh tọa độ không hợp lệ.");
    if (source.length > 300) throw new MapFilterError("Nguồn xác minh tối đa 300 ký tự.");
    if (verifiedAt) {
        const match = verifiedAt.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) throw new MapFilterError("Ngày xác minh không hợp lệ.");
        const [year, month, day] = match.slice(1).map(Number);
        const date = new Date(Date.UTC(year, month - 1, day));
        if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new MapFilterError("Ngày xác minh không hợp lệ.");
    }
    if (status === "VERIFIED" && (latitude === null || !source || !verifiedAt)) throw new MapFilterError("Tọa độ đã xác minh cần đủ vĩ độ, kinh độ, nguồn và ngày xác minh.");
    return { latitude, longitude, status, source: source || null, verifiedAt };
}

module.exports = { MAP_COLUMNS, MapFilterError, buildConferenceMapQuery, normalizeLocationUpdate };
