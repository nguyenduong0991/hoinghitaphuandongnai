const express = require("express");
const pool = require("../config/database");
const { requireRole } = require("../auth");
const { MapFilterError, buildConferenceMapQuery, normalizeLocationUpdate } = require("../services/conference-map");

function createGisRouters(database = pool) {
    const publicRouter = express.Router();
    const adminRouter = express.Router();

    const listConferences = publicOnly => async (req, res) => {
        try {
            const query = buildConferenceMapQuery({ publicOnly, filters: req.query });
            const result = await database.query(query.text, query.values);
            const total = Number(result.rows[0]?.total_count || 0);
            const data = result.rows.map(({ total_count: _totalCount, ...row }) => row);
            res.json({ success: true, data, total, truncated: total > data.length });
        } catch (error) {
            if (error instanceof MapFilterError) return res.status(400).json({ success: false, message: error.message });
            console.error("Conference map query failed:", error);
            res.status(500).json({ success: false, message: "Không tải được dữ liệu bản đồ." });
        }
    };

    publicRouter.get("/conferences", listConferences(true));
    adminRouter.get("/conferences", requireRole("ADMIN"), listConferences(false));
    adminRouter.patch("/conferences/:id/location", requireRole("ADMIN"), async (req, res) => {
        try {
            const location = normalizeLocationUpdate(req.body);
            const result = await database.query(`UPDATE conferences SET
                    location_latitude=$1,location_longitude=$2,location_map_status=$3,
                    location_verification_source=$4,location_verified_at=$5::date,updated_at=NOW()
                WHERE id=$6::uuid
                RETURNING id,code,location_latitude,location_longitude,location_map_status,
                    location_verification_source,location_verified_at`,
            [location.latitude, location.longitude, location.status, location.source, location.verifiedAt, req.params.id]);
            if (!result.rowCount) return res.status(404).json({ success: false, message: "Không tìm thấy hội nghị." });
            res.json({ success: true, data: result.rows[0] });
        } catch (error) {
            if (error instanceof MapFilterError) return res.status(400).json({ success: false, message: error.message });
            if (error.code === "22P02") return res.status(400).json({ success: false, message: "Mã hội nghị không hợp lệ." });
            console.error("Conference map location update failed:", error);
            res.status(500).json({ success: false, message: "Không lưu được tọa độ hội nghị." });
        }
    });

    return { publicRouter, adminRouter };
}

const routers = createGisRouters();
module.exports = { ...routers, createGisRouters };
