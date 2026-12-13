const assert = require("node:assert/strict");
const test = require("node:test");
const { verifiedPoint, distanceKm, nearestConferences, heatPoints, speakerSuggestions } = require("../../../assets/js/map-geo");

const point = (id, latitude, longitude, status = "VERIFIED") => ({ id, code: `HN-${id}`, location_latitude: latitude, location_longitude: longitude, location_map_status: status });

test("map distance uses verified coordinate pairs and calculates great-circle distance", () => {
    assert.deepEqual(verifiedPoint(point("a", "0", "0")), { latitude: 0, longitude: 0 });
    assert.equal(verifiedPoint(point("missing", null, null)), null);
    assert.equal(verifiedPoint(point("blank", "", "1")), null);
    assert.equal(verifiedPoint(point("unverified", "0", "0", "UNVERIFIED")), null);
    assert.equal(distanceKm(point("a", 0, 0), point("b", 0, 0)), 0);
    assert.ok(Math.abs(distanceKm(point("a", 0, 0), point("b", 0, 1)) - 111.195) < 0.1);
    assert.equal(distanceKm(point("a", 0, 0), point("bad", 91, 1)), null);
});

test("nearest conference results ignore self and locations without verified coordinates", () => {
    const selected = point("a", 10, 106);
    const rows = [selected, point("b", 10.01, 106), point("c", null, null), point("d", 10.02, 106, "UNVERIFIED")];
    const result = nearestConferences(selected, rows, 5);
    assert.deepEqual(result.map(item => item.row.id), ["b"]);
    assert.ok(result[0].distance_km > 1 && result[0].distance_km < 1.2);
    assert.deepEqual(nearestConferences(point("x", null, null), rows), []);
});

test("heatmap groups only verified positions and never turns missing coordinates into zero", () => {
    const result = heatPoints([point("a", null, null), point("b", "", ""), point("c", 10, 106), point("d", 10, 106)]);
    assert.deepEqual(result, [[10, 106, 0.4]]);
});

test("speaker suggestions resolve names and quota counts from the deterministic staffing plan", () => {
    const plan = {
        speakers: [
            { speaker_user_id: "speaker-a", staffing_role: "PRIMARY", presentation_title: "Chủ đề" },
            { speaker_user_id: "speaker-b", staffing_role: "BACKUP", presentation_title: "Chủ đề" }
        ],
        staffing_plan: { speakers: {
            primary: { id: "speaker-a", full_name: "Báo cáo viên A", monthly_count: 1, weekly_count: 0 },
            backup: { id: "speaker-b", full_name: "Báo cáo viên B", monthly_count: 2, weekly_count: 0 },
            monthly_limit: 3, weekly_limit: 1
        } }
    };
    assert.deepEqual(speakerSuggestions(plan).map(({ full_name, monthly_count, monthly_limit, weekly_count, weekly_limit }) => ({ full_name, monthly_count, monthly_limit, weekly_count, weekly_limit })), [
        { full_name: "Báo cáo viên A", monthly_count: 1, monthly_limit: 3, weekly_count: 0, weekly_limit: 1 },
        { full_name: "Báo cáo viên B", monthly_count: 2, monthly_limit: 3, weekly_count: 0, weekly_limit: 1 }
    ]);
});

test("GIS validates map markers, nearby results and API input consistently", () => {
    const { coordinatePair } = require("../../../assets/js/map-geo");
    const { normalizeLocationUpdate } = require("./conference-map");
    for (const invalid of [true, false, [], [11], {}, 91, -91, "NaN"]) {
        assert.equal(coordinatePair(point("bad", invalid, 107)), null);
        assert.throws(() => normalizeLocationUpdate({latitude:invalid, longitude:107, status:"UNVERIFIED"}));
    }
    assert.equal(coordinatePair(point("bad", 11, 181)), null);
    assert.deepEqual(coordinatePair(point("ok", "11", "107", "UNVERIFIED")), {latitude:11,longitude:107});
    assert.deepEqual(nearestConferences(point("a",11,107),[null,point("b",11,107,"UNVERIFIED")]),[]);
});
