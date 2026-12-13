(function () {
    const page = document.body.dataset.mapMode;
    const isAdmin = page === "admin";
    const apiBase = String(window.TGPL_API_BASE_URL || "").replace(/\/+$/, "");
    const elements = Object.fromEntries(["mapStatus", "filterForm", "filterYear", "filterOrganization", "filterStatus", "filterSearch", "eventList", "eventCount", "mapCanvas", "selectedDetails", "locationEditor", "locationSaveStatus", "locationLatitude", "locationLongitude", "locationSource", "locationVerifiedAt", "locationStatus"].map(id => [id, document.getElementById(id)]));
    const statusLabels = { PENDING:"Chờ phê duyệt", APPROVED:"Đã phê duyệt", COMPLETED:"Hoàn thành", REJECTED:"Từ chối", CANCELLED:"Đã hủy", RESCHEDULED:"Đề xuất dời lịch" };
    let map = null, clusters = null, heatLayer = null, heatVisible = false, activeRows = [], selectedId = null, allFilterRows = [];

    function setStatus(message, kind = "secondary") {
        elements.mapStatus.className = `alert alert-${kind} mb-3`;
        elements.mapStatus.textContent = message;
    }

    function fmtDate(value) {
        if (!value) return "Chưa ghi nhận";
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("vi-VN", { dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Ho_Chi_Minh" });
    }

    function makeElement(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function initMap() {
        if (!window.L || !window.L.markerClusterGroup) {
            setStatus("Không tải được Leaflet/MarkerCluster. Kiểm tra kết nối tới CDN rồi tải lại trang.", "warning");
            return;
        }
        map = L.map(elements.mapCanvas, { preferCanvas:true }).setView([0, 0], 2);
        map.fitBounds([[10.55,106.35],[12.35,107.65]]);
        const tileUrl = window.TGPL_OSM_TILE_URL || "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
        L.tileLayer(tileUrl, { maxZoom:19, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>' }).addTo(map);
        clusters = L.markerClusterGroup({ chunkedLoading:true, chunkInterval:100, chunkDelay:25 });
        map.addLayer(clusters);
        if (typeof L.heatLayer === "function") heatLayer = L.heatLayer([], { radius:28, blur:22, maxZoom:15, minOpacity:0.28, gradient:{ 0.2:"#2c7bb6", 0.45:"#abd9e9", 0.65:"#ffffbf", 0.82:"#fdae61", 1:"#d7191c" } });
    }

    function hasCoordinatePair(row) {
        return Boolean(window.TGPLMapGeo.coordinatePair(row));
    }

    function coordinateBadge(row) {
        const valid = hasCoordinatePair(row);
        const verified = valid && row.location_map_status === "VERIFIED";
        return makeElement("span", verified ? "gis-pill" : "gis-pill gis-pill--unverified",
            !valid ? "Chưa có tọa độ hợp lệ" : verified ? "Tọa độ đã xác minh" : "Tọa độ chưa xác minh");
    }

    function markerFor(row) {
        if (!hasCoordinatePair(row)) return null;
        const latitude = Number(row.location_latitude), longitude = Number(row.location_longitude);
        const verified = row.location_map_status === "VERIFIED";
        const marker = L.marker([latitude, longitude], {
            icon:L.divIcon({ className:`gis-marker ${verified ? "gis-marker--verified" : ""}`, iconSize:[18,18], iconAnchor:[9,9] }),
            title:`${row.code} · ${row.title}`
        });
        marker.bindTooltip(makeElement("span", "", row.code || "Hội nghị"));
        marker.on("click", () => showDetails(row));
        return marker;
    }

    function renderMarkers(rows) {
        if (!map || !clusters) return;
        clusters.clearLayers();
        const bounds = [];
        rows.forEach(row => {
            const marker = markerFor(row);
            if (marker) { clusters.addLayer(marker); bounds.push([Number(row.location_latitude), Number(row.location_longitude)]); }
        });
        const verifiedHeatPoints = window.TGPLMapGeo?.heatPoints(rows) || [];
        if (heatLayer) {
            heatLayer.setLatLngs(verifiedHeatPoints);
            if (heatVisible && !map.hasLayer(heatLayer)) heatLayer.addTo(map);
            if (!heatVisible && map.hasLayer(heatLayer)) map.removeLayer(heatLayer);
        }
        if (bounds.length) map.fitBounds(bounds, { padding:[28,28], maxZoom:13 });
        else map.setView([0,0],2);
    }

    function showDetails(row, focus = true) {
        selectedId = String(row.id);
        elements.selectedDetails.replaceChildren();
        const title = makeElement("h2", "h5 fw-bold", `${row.code || ""} · ${row.title || "Hội nghị"}`);
        elements.selectedDetails.appendChild(title);
        const badge = coordinateBadge(row);
        elements.selectedDetails.appendChild(badge);
        const list = document.createElement("dl"); list.className = "gis-detail row mt-3 mb-0";
        const details = [
            ["Đơn vị", row.organization_name], ["Trạng thái hội nghị", statusLabels[row.status] || row.status],
            ["Thời gian", `${fmtDate(row.start_time)}${row.end_time ? ` – ${fmtDate(row.end_time)}` : ""}`],
            ["Địa điểm", row.location_name || "Chưa ghi nhận"], ["Địa chỉ hội trường", row.location_address || "Chưa ghi nhận"],
            ["Tọa độ", !hasCoordinatePair(row) ? "Chưa có tọa độ" : `${row.location_latitude}, ${row.location_longitude}`],
            ["Nguồn xác minh", row.location_verification_source || "Chưa ghi nhận"], ["Ngày xác minh", row.location_verified_at ? new Date(row.location_verified_at).toLocaleDateString("vi-VN", { timeZone:"Asia/Ho_Chi_Minh" }) : "Chưa xác minh"]
        ];
        details.forEach(([label,value]) => { list.append(makeElement("dt","col-sm-4",label),makeElement("dd","col-sm-8",String(value || "Chưa ghi nhận"))); });
        elements.selectedDetails.appendChild(list);
        renderDistanceSummary(row);
        if (isAdmin) renderSpeakerPlanner(row);
        document.querySelectorAll(".gis-result").forEach(button => button.setAttribute("aria-current", String(button.dataset.id) === selectedId ? "true" : "false"));
        if (isAdmin) {
            elements.locationEditor.hidden = false;
            elements.locationLatitude.value = row.location_latitude ?? "";
            elements.locationLongitude.value = row.location_longitude ?? "";
            elements.locationSource.value = row.location_verification_source || "";
            elements.locationVerifiedAt.value = row.location_verified_at ? String(row.location_verified_at).slice(0,10) : "";
            elements.locationStatus.value = row.location_map_status || "UNVERIFIED";
            elements.locationSaveStatus.textContent = "Tọa độ trống được giữ nguyên; không tự định vị từ địa chỉ.";
        }
        if (focus && map && hasCoordinatePair(row)) map.setView([Number(row.location_latitude),Number(row.location_longitude)], Math.max(map.getZoom(),13));
    }

    function renderDistanceSummary(row) {
        const section = makeElement("section", "gis-analysis-card mt-3 p-3");
        section.appendChild(makeElement("h3", "h6 fw-bold", "Khoảng cách địa lý đến hội nghị gần nhất"));
        section.appendChild(makeElement("p", "small text-secondary mb-2", "Tính đường chim bay từ các tọa độ đã xác minh; không phải quãng đường đi đường bộ."));
        const nearby = window.TGPLMapGeo?.nearestConferences(row, activeRows, 5) || [];
        if (!nearby.length) section.appendChild(makeElement("p", "small mb-0", "Chưa có đủ tọa độ đã xác minh trong phạm vi kết quả để tính khoảng cách."));
        else {
            const list = document.createElement("ul"); list.className = "small mb-0 ps-3";
            nearby.forEach(({ row: item, distance_km }) => {
                const li = document.createElement("li");
                li.textContent = `${item.code || "Hội nghị"} · ${item.location_name || item.organization_name || "Chưa rõ địa điểm"}: ${distance_km < 1 ? `${Math.round(distance_km * 1000)} m` : `${distance_km.toFixed(1)} km`}`;
                list.appendChild(li);
            });
            section.appendChild(list);
        }
        elements.selectedDetails.appendChild(section);
    }

    function renderSpeakerPlanner(row) {
        const section = makeElement("section", "gis-analysis-card mt-3 p-3");
        section.appendChild(makeElement("h3", "h6 fw-bold", "Gợi ý báo cáo viên"));
        section.appendChild(makeElement("p", "small text-secondary", "Đối chiếu lịch và hạn mức hiện có. Đây là bản nháp; chưa lưu phân công."));
        const status = makeElement("div", "small text-secondary mb-2", "");
        const button = makeElement("button", "btn btn-outline-primary btn-sm", "Lập phương án báo cáo viên");
        button.type = "button";
        const closed = ["COMPLETED", "CANCELLED", "REJECTED"].includes(String(row.status || "").toUpperCase());
        button.disabled = closed;
        if (closed) status.textContent = "Hội nghị đã đóng; không thể lập phương án phân công.";
        button.addEventListener("click", async () => {
            button.disabled = true; status.textContent = "Đang rà lịch và hạn mức báo cáo viên…";
            try {
                const response = await fetch(`${apiBase}/ai/conferences/${encodeURIComponent(row.id)}/plan`, {
                    method:"POST", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${localStorage.getItem("tgpl.accessToken") || ""}` }, body:JSON.stringify({})
                });
                const payload = await response.json().catch(()=>null);
                if (!response.ok) throw new Error(payload?.message || `API trả về HTTP ${response.status}`);
                const plan = payload?.data?.plan;
                const speakers = window.TGPLMapGeo?.speakerSuggestions(plan) || [];
                status.replaceChildren();
                if (!speakers.length) status.textContent = "Chưa có báo cáo viên phù hợp trong phương án; admin cần rà soát lịch hoặc chọn khung khác.";
                else {
                    const list = document.createElement("ul"); list.className = "small mb-2 ps-3";
                    speakers.forEach(person => {
                        const li = document.createElement("li");
                        const load = person.monthly_count == null ? "" : ` · tải ${person.monthly_count}/${person.monthly_limit} lượt tháng, ${person.weekly_count}/${person.weekly_limit} lượt tuần`;
                        li.textContent = `${person.full_name} · ${person.staffing_role === "BACKUP" ? "Dự bị" : "Chính thức"}${load}${person.presentation_title ? ` · ${person.presentation_title}` : ""}`;
                        list.appendChild(li);
                    });
                    status.appendChild(list);
                    status.appendChild(makeElement("span", "small", "Phương án do backend kiểm tra; admin duyệt và lưu tại hồ sơ hội nghị."));
                }
                section.querySelector(".gis-plan-link")?.remove();
                if (speakers.length) {
                    const link = makeElement("a", "btn btn-primary btn-sm mt-2 gis-plan-link", "Mở hồ sơ để xác nhận phân công");
                    link.href = `conference-list.html?id=${encodeURIComponent(row.id)}`;
                    section.appendChild(link);
                }
            } catch (error) { status.textContent = error.message || "Không tải được phương án báo cáo viên."; }
            finally { button.disabled = closed; }
        });
        section.append(button, status);
        elements.selectedDetails.appendChild(section);
    }

    function renderList(rows) {
        activeRows = rows;
        elements.eventList.replaceChildren();
        rows.forEach(row => {
            const button = makeElement("button", "gis-result", "");
            button.type = "button"; button.dataset.id = String(row.id); button.setAttribute("aria-current", "false");
            button.appendChild(makeElement("span", "gis-result-title d-block", `${row.code || ""} · ${row.title || "Hội nghị"}`));
            button.appendChild(makeElement("span", "gis-result-meta d-block mt-1", `${row.organization_name || "Chưa rõ đơn vị"} · ${fmtDate(row.start_time)}`));
            const locationText = row.location_name || row.location_address || "Chưa ghi địa điểm";
            button.appendChild(makeElement("span", "gis-result-meta d-block", `${locationText} · ${statusLabels[row.status] || row.status || "Chưa rõ trạng thái"}`));
            const verify = coordinateBadge(row);
            verify.classList.add("mt-2");
            button.appendChild(verify);
            button.addEventListener("click", () => showDetails(row));
            elements.eventList.appendChild(button);
        });
        elements.eventCount.textContent = `${rows.length} hồ sơ${rows.length >= 5000 ? " · giới hạn hiển thị 5.000" : ""}`;
        renderMarkers(rows);
        const selected = rows.find(row => String(row.id) === selectedId) || rows[0];
        if (selected) showDetails(selected, false);
        else {
            selectedId = null;
            elements.selectedDetails.replaceChildren();
            if (elements.locationEditor) elements.locationEditor.hidden = true;
            elements.eventList.appendChild(makeElement("p", "text-secondary", "Không có hội nghị để hiển thị."));
        }
    }

    function populateFilters(rows) {
        if (allFilterRows.length) return;
        allFilterRows = rows;
        const years = [...new Set(rows.map(row => {
            if (!row.start_time) return null;
            const timestamp = new Date(row.start_time);
            return Number.isNaN(timestamp.getTime()) ? null : Number(new Intl.DateTimeFormat("en", { year:"numeric", timeZone:"Asia/Ho_Chi_Minh" }).format(timestamp));
        }).filter(Number.isFinite))].sort((a,b)=>b-a);
        years.forEach(year => elements.filterYear.appendChild(new Option(String(year),String(year))));
        const organizations = new Map(rows.map(row => [String(row.organization_id ?? ""), row.organization_name]).filter(([id,name])=>id && name));
        [...organizations.entries()].sort((a,b)=>a[1].localeCompare(b[1],"vi")).forEach(([id,name])=>elements.filterOrganization.appendChild(new Option(name,id)));
    }

    let loadVersion = 0;
    async function loadData(event) {
        event?.preventDefault();
        if (!apiBase || (location.hostname.endsWith(".github.io") && apiBase === location.origin + "/api")) { setStatus("Chưa kết nối máy chủ hội nghị. Bạn vẫn có thể xem bản đồ nền, nhưng chưa thể tải các địa điểm.", "warning"); return; }
        const params = new URLSearchParams();
        if (elements.filterYear.value) params.set("year",elements.filterYear.value);
        if (elements.filterOrganization.value) params.set("organization_id",elements.filterOrganization.value);
        if (elements.filterStatus.value) params.set("status",elements.filterStatus.value);
        if (elements.filterSearch.value.trim()) params.set("q",elements.filterSearch.value.trim());
        const prefix = isAdmin ? "/map/conferences" : "/public/map/conferences";
        const version = ++loadVersion;
        const started = performance.now();
        setStatus("Đang tải dữ liệu bản đồ…");
        try {
            const response = await fetch(`${apiBase}${prefix}${params.size ? `?${params}` : ""}`, {
                headers:isAdmin ? { Authorization:`Bearer ${localStorage.getItem("tgpl.accessToken") || ""}` } : {}
            });
            const payload = await response.json().catch(()=>null);
            if (!response.ok) throw new Error(payload?.message || `API trả về HTTP ${response.status}`);
            if (version !== loadVersion) return;
            populateFilters(payload.data || []);
            renderList(payload.data || []);
            const elapsed = Math.round(performance.now()-started);
            setStatus(`${payload.total ?? payload.data?.length ?? 0} hội nghị phù hợp · API trả lời ${elapsed} ms${payload.truncated ? " · dữ liệu bị giới hạn ở 5.000 hồ sơ, hãy thu hẹp bộ lọc" : ""}`, payload.truncated ? "warning" : "success");
            if (!map) setStatus("Đã tải danh sách hội nghị. Không tải được bản đồ nền, hãy kiểm tra kết nối CDN.", "warning");
            if (isAdmin && window.tgplCurrentUser?.role !== "ADMIN") setStatus("Bản đồ quản trị chỉ dành cho ADMIN.","danger");
        } catch (error) {
            if (version !== loadVersion) return;
            renderList([]);
            setStatus(error.message || "Không tải được dữ liệu bản đồ.", "danger");
        }
    }

    async function saveLocation(event) {
        event.preventDefault();
        if (!selectedId || !apiBase) return;
        const body = {
            latitude:elements.locationLatitude.value || null,
            longitude:elements.locationLongitude.value || null,
            source:elements.locationSource.value,
            verified_at:elements.locationVerifiedAt.value,
            status:elements.locationStatus.value
        };
        const button = elements.locationEditor.querySelector("button[type=submit]");
        button.disabled = true; elements.locationSaveStatus.textContent = "Đang lưu…";
        try {
            const response = await fetch(`${apiBase}/map/conferences/${encodeURIComponent(selectedId)}/location`, {
                method:"PATCH", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${localStorage.getItem("tgpl.accessToken") || ""}` }, body:JSON.stringify(body)
            });
            const payload = await response.json().catch(()=>null);
            if (!response.ok) throw new Error(payload?.message || `API trả về HTTP ${response.status}`);
            elements.locationSaveStatus.textContent = "Đã lưu tọa độ và trạng thái xác minh.";
            await loadData();
        } catch (error) { elements.locationSaveStatus.textContent = error.message || "Không lưu được."; }
        finally { button.disabled = false; }
    }

    document.addEventListener("DOMContentLoaded", () => {
        initMap();
        document.getElementById("toggleHeat")?.addEventListener("click", event => {
            if (!heatLayer) { setStatus("Không tải được tiện ích heatmap từ CDN; các chức năng bản đồ khác vẫn dùng được.", "warning"); return; }
            heatVisible = !heatVisible;
            if (heatVisible) heatLayer.addTo(map); else map.removeLayer(heatLayer);
            event.currentTarget.setAttribute("aria-pressed", String(heatVisible));
            event.currentTarget.textContent = heatVisible ? "Ẩn bản đồ nhiệt" : "Hiện bản đồ nhiệt";
        });
        elements.filterForm.addEventListener("submit",loadData);
        [elements.filterYear,elements.filterOrganization,elements.filterStatus].forEach(control => control.addEventListener("change",()=>loadData()));
        elements.locationEditor?.addEventListener("submit",saveLocation);
        document.getElementById("resetMapFilters").addEventListener("click",()=>{ elements.filterForm.reset(); loadData(); });
        if (isAdmin) window.addEventListener("tgpl:authenticated",event=>{
            if (event.detail?.user?.role !== "ADMIN") setStatus("Bản đồ quản trị chỉ dành cho ADMIN.","danger");
        },{once:true});
        loadData();
    });
})();
