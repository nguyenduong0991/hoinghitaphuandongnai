const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
process.env.JWT_SECRET ||= "test-only-secret-that-is-never-used-in-production-987654321";
const express = require("express");
const { authenticate } = require("../auth");
const { buildConferenceMapQuery, normalizeLocationUpdate, MapFilterError } = require("./conference-map");
const { createGisRouters } = require("../routes/gis.routes");
const secret = process.env.JWT_SECRET;
const roles = ["ADMIN", "COMMUNE", "TASK_ASSIGNEE", "SPEAKER"];
const ids = Object.fromEntries(roles.map((role, index) => [role, `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`]));

function roleToken(role) {
    const payload = Buffer.from(JSON.stringify({ sub:ids[role], iat:Math.floor(Date.now()/1000), exp:Math.floor(Date.now()/1000)+60 })).toString("base64url");
    return `Bearer ${payload}.${crypto.createHmac("sha256",secret).update(payload).digest("base64url")}`;
}

test("public map SQL is permanently limited to approved, admin-published PUBLIC conferences", () => {
    const query = buildConferenceMapQuery({ publicOnly: true });
    assert.match(query.text, /c\.conference_type='PUBLIC'/);
    assert.match(query.text, /c\.is_public=TRUE/);
    assert.match(query.text, /c\.status='APPROVED'/);
    assert.doesNotMatch(query.text, /STAFF_TRAINING|INTERNAL/);
    assert.doesNotMatch(query.text, /created_by|attendee|phone|email|assignment|speaker_user_id/i);
});

test("year, locality and status filters are validated and bound, and search wildcards are escaped", () => {
    const query = buildConferenceMapQuery({ filters: {
        year: "2026", organization_id: "123e4567-e89b-42d3-a456-426614174000", status: "APPROVED", q: "HN_%"
    } });
    assert.match(query.text, /c\.start_time >= \$1::timestamptz/);
    assert.match(query.text, /c\.organization_id=\$3::uuid/);
    assert.match(query.text, /c\.status=\$4/);
    assert.deepEqual(query.values, ["2026-01-01 00:00:00+07:00", "2027-01-01 00:00:00+07:00", "123e4567-e89b-42d3-a456-426614174000", "APPROVED", "%HN!_!%%"]);
    assert.throws(() => buildConferenceMapQuery({ filters: { year: "20x6" } }), MapFilterError);
    assert.throws(() => buildConferenceMapQuery({ filters: { organization_id: "not-a-uuid" } }), MapFilterError);
    assert.match(buildConferenceMapQuery({ publicOnly: true, filters: { status: "COMPLETED" } }).text, /AND FALSE/);
});

test("coordinates require a complete valid pair and verification evidence", () => {
    assert.deepEqual(normalizeLocationUpdate({ latitude: "10.8", longitude: "106.6", status: "UNVERIFIED" }), {
        latitude: 10.8, longitude: 106.6, status: "UNVERIFIED", source: null, verifiedAt: null
    });
    assert.throws(() => normalizeLocationUpdate({ latitude: "10.8", longitude: "", status: "UNVERIFIED" }), /đồng thời/);
    assert.throws(() => normalizeLocationUpdate({ latitude: "91", longitude: "106", status: "UNVERIFIED" }), /Vĩ độ/);
    assert.throws(() => normalizeLocationUpdate({ latitude: "10", longitude: "106", status: "VERIFIED" }), /nguồn và ngày/);
    assert.throws(() => normalizeLocationUpdate({ latitude: "10", longitude: "106", status: "VERIFIED", source: "Hồ sơ địa điểm", verified_at: "2026-02-31" }), /Ngày xác minh/);
    assert.deepEqual(normalizeLocationUpdate({ latitude: "10", longitude: "106", status: "VERIFIED", source: "Bản đồ địa chính", verified_at: "2026-12-05" }), {
        latitude: 10, longitude: 106, status: "VERIFIED", source: "Bản đồ địa chính", verifiedAt: "2026-12-05"
    });
});

test("HTTP API confines admin map and coordinate editing to ADMIN across all four roles", async () => {
    const calls = [];
    const database = { query: async (sql, values) => {
        calls.push({ sql, values });
        if (/UPDATE conferences/.test(sql)) return { rowCount: 1, rows: [{ id: "conf-1", code: "HN-0001", location_map_status: "VERIFIED" }] };
        return { rowCount: 1, rows: [{ id: "conf-public", code: "HN-PUB", title: "Public", status: "APPROVED", conference_type: "PUBLIC", is_public: true, total_count: 1 }] };
    } };
    const { publicRouter, adminRouter } = createGisRouters(database);
    const app = express();
    app.use(express.json());
    app.use("/api/public/map", publicRouter);
    app.locals.authUserLookup = async id => ({ rows:[{ id,username:"gis-test",full_name:"GIS Test",role:roles.find(role=>ids[role]===id),is_active:true,organization_id:null }] });
    app.use("/api",authenticate);
    app.use("/api/map", adminRouter);
    const server = await new Promise(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const origin = `http://127.0.0.1:${server.address().port}`;
    try {
        const publicResult = await fetch(`${origin}/api/public/map/conferences`).then(response => response.json());
        assert.equal(publicResult.data.length, 1);
        assert.match(calls.at(-1).sql, /c\.conference_type='PUBLIC'.*c\.is_public=TRUE.*c\.status='APPROVED'/s);
        assert.equal((await fetch(`${origin}/api/map/conferences`)).status, 401, "admin map requires a valid login");
        for (const role of ["COMMUNE", "TASK_ASSIGNEE", "SPEAKER"]) {
            const authorization = roleToken(role);
            const response = await fetch(`${origin}/api/map/conferences`, { headers:{ authorization } });
            assert.equal(response.status, 403, `${role} admin map access`);
            const edit = await fetch(`${origin}/api/map/conferences/conf-1/location`, {
                method: "PATCH", headers:{ "content-type":"application/json", authorization },
                body: JSON.stringify({ latitude: 10, longitude: 106, status: "UNVERIFIED" })
            });
            assert.equal(edit.status, 403, `${role} coordinate edit`);
        }
        const adminAuthorization = roleToken("ADMIN");
        const adminRead = await fetch(`${origin}/api/map/conferences`, { headers:{ authorization:adminAuthorization } });
        assert.equal(adminRead.status, 200);
        const adminEdit = await fetch(`${origin}/api/map/conferences/conf-1/location`, {
            method: "PATCH", headers:{ "content-type":"application/json", authorization:adminAuthorization },
            body: JSON.stringify({ latitude: 10, longitude: 106, status: "VERIFIED", source: "Sổ địa chính", verified_at: "2026-12-05" })
        });
        assert.equal(adminEdit.status, 200);
        assert.deepEqual(calls.at(-1).values, [10, 106, "VERIFIED", "Sổ địa chính", "2026-12-05", "conf-1"]);
        const durations = [];
        for (let i = 0; i < 20; i++) {
            const start = performance.now();
            await fetch(`${origin}/api/public/map/conferences?year=2026`).then(response => response.arrayBuffer());
            durations.push(performance.now() - start);
        }
        durations.sort((a, b) => a - b);
        assert.ok(Number.isFinite(durations[19]));
        process.stdout.write(`GIS MOCK HTTP 20x: mean=${(durations.reduce((sum, value) => sum + value, 0) / durations.length).toFixed(2)}ms p95=${durations[Math.ceil(durations.length * 0.95) - 1].toFixed(2)}ms\n`);
    } finally { await new Promise(resolve => server.close(resolve)); }
});

test("migration adds nullable coordinates without inventing values and rollback preserves captured GIS data", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const up = fs.readFileSync(path.resolve(__dirname, "../../database/schema-v26-conference-gis.sql"), "utf8");
    const down = fs.readFileSync(path.resolve(__dirname, "../../database/schema-v26-conference-gis-down.sql"), "utf8");
    assert.match(up, /location_latitude NUMERIC\(9,6\)/);
    assert.match(up, /location_longitude NUMERIC\(9,6\)/);
    assert.match(up, /DEFAULT 'UNVERIFIED'/);
    assert.doesNotMatch(up, /UPDATE conferences SET location_(?:latitude|longitude)\s*=/i);
    assert.match(up, /location_verification_source VARCHAR\(300\)/);
    assert.match(up, /location_verified_at DATE/);
    assert.match(down, /INSERT INTO conference_location_gis_v26_rollback/);
    assert.match(down, /DROP COLUMN IF EXISTS location_latitude/);
});

test("admin and public map pages include the shared map controls and required libraries", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    for (const [file, mode] of [["map-public.html", "public"], ["admin-map.html", "admin"]]) {
        const html = fs.readFileSync(path.resolve(__dirname, "../../../", file), "utf8");
        assert.match(html, new RegExp(`data-map-mode="${mode}"`));
        for (const id of ["mapStatus", "filterForm", "filterYear", "filterOrganization", "filterStatus", "filterSearch", "eventList", "eventCount", "mapCanvas", "selectedDetails", "toggleHeat"]) {
            assert.ok(html.includes(`id="${id}"`), `${file} missing #${id}`);
        }
        assert.match(html, /leaflet@1\.9\.4/);
        assert.match(html, /leaflet\.markercluster@1\.5\.3/);
        assert.match(html, /leaflet\.heat@0\.2\.0/);
        assert.match(html, /map-geo\.js/);
        assert.match(html, /conference-map\.js/);
        assert.match(html, /OpenStreetMap/);
    }
    assert.match(fs.readFileSync(path.resolve(__dirname, "../../../", "index.html"), "utf8"), /href="map-public\.html"/);
    const authScript = fs.readFileSync(path.resolve(__dirname, "../../..", "assets/js/auth.js"), "utf8");
    assert.match(authScript, /href = "admin-map\.html"/);
    const mapScript = fs.readFileSync(path.resolve(__dirname, "../../..", "assets/js/conference-map.js"), "utf8");
    assert.match(mapScript, /TGPLMapGeo\.coordinatePair\(row\)/);
    assert.match(mapScript, /function markerFor\(row\) \{\s*if \(!hasCoordinatePair\(row\)\) return null;/);
    assert.match(mapScript, /setView\(\[0, 0\], 2\)/);
    assert.doesNotMatch(mapScript, /setView\(\[11\.05,\s*107\.15\]/);
});
