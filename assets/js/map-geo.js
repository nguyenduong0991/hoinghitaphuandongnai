(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.TGPLMapGeo = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    const EARTH_RADIUS_KM = 6371.0088;

    function coordinatePair(row) {
        if (!row || row.location_latitude == null || row.location_longitude == null) return null;
        if (![row.location_latitude, row.location_longitude].every(value => ["number", "string"].includes(typeof value))) return null;
        if (String(row.location_latitude).trim() === "" || String(row.location_longitude).trim() === "") return null;
        const latitude = Number(row.location_latitude), longitude = Number(row.location_longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
        return { latitude, longitude };
    }

    function verifiedPoint(row) {
        return row?.location_map_status === "VERIFIED" ? coordinatePair(row) : null;
    }

    function distanceKm(first, second) {
        const a = verifiedPoint(first), b = verifiedPoint(second);
        if (!a || !b) return null;
        const rad = degrees => degrees * Math.PI / 180;
        const latDelta = rad(b.latitude - a.latitude), lonDelta = rad(b.longitude - a.longitude);
        const h = Math.sin(latDelta / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(lonDelta / 2) ** 2;
        return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
    }

    function nearestConferences(selected, rows, limit = 5) {
        if (!verifiedPoint(selected)) return [];
        const safeLimit = Math.max(0, Math.min(20, Number.isInteger(limit) ? limit : 5));
        return (Array.isArray(rows) ? rows : [])
            .filter(row => verifiedPoint(row) && String(row.id) !== String(selected.id))
            .map(row => ({ row, distance_km: distanceKm(selected, row) }))
            .filter(item => Number.isFinite(item.distance_km))
            .sort((a, b) => a.distance_km - b.distance_km || String(a.row.code || "").localeCompare(String(b.row.code || "")))
            .slice(0, safeLimit);
    }

    function heatPoints(rows) {
        const buckets = new Map();
        for (const row of Array.isArray(rows) ? rows : []) {
            const point = verifiedPoint(row);
            if (!point) continue;
            const key = `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}`;
            const bucket = buckets.get(key) || { ...point, count: 0 };
            bucket.count++;
            buckets.set(key, bucket);
        }
        return [...buckets.values()].map(({ latitude, longitude, count }) => [latitude, longitude, Math.min(1, 0.2 + (count - 1) * 0.2)]);
    }

    function speakerSuggestions(plan) {
        const assignments = Array.isArray(plan?.speakers) ? plan.speakers : [];
        const staffing = [plan?.staffing_plan?.speakers?.primary, plan?.staffing_plan?.speakers?.backup].filter(Boolean);
        return assignments.map(assignment => {
            const candidate = staffing.find(person => String(person.id) === String(assignment.speaker_user_id));
            return { ...assignment, full_name: candidate?.full_name || "Chưa xác định tên", monthly_count: candidate?.monthly_count ?? null,
                monthly_limit: plan?.staffing_plan?.speakers?.monthly_limit ?? null, weekly_count: candidate?.weekly_count ?? null,
                weekly_limit: plan?.staffing_plan?.speakers?.weekly_limit ?? null };
        });
    }

    return { coordinatePair, verifiedPoint, distanceKm, nearestConferences, heatPoints, speakerSuggestions };
});
