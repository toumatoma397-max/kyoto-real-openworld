/**
 * src/building-facade-detail.js
 * KYOTO REAL OPEN WORLD
 * PlayCanvas Engine 2.7.4 / WebGL2
 *
 * Adds facade details to existing building shells. This module does not create
 * building footprints, walls, roofs, signage, or building placement.
 *
 * Coordinate convention: X east+, Y up+, Z south+, metres.
 * Project origin: Kameoka Station south-exit T-junction centre.
 *
 * Evidence rules:
 * - A building must reference an existing building ID and verified footprint.
 * - Explicit openings/details require verified === true and evidenceRef.
 * - Generated facade patterns (windows/doors/balconies) are estimates.
 *   They are disabled by default and render only when showEstimated is true.
 * - PLATEAU use/floors/structure/year are metadata, not proof of window
 *   locations, facade colours, balconies, or shop signs.
 * - No signage, logos, people, furniture, or invented shop text is generated.
 */

export const BUILDING_FACADE_DETAIL_VERSION = "1.0.0";

export const FACADE_DETAIL_TYPES = Object.freeze({
    WINDOW: "window",
    DOOR: "door",
    BALCONY: "balcony",
    SHUTTER: "shutter",
    VENT: "vent"
});

const DEFAULTS = Object.freeze({
    showEstimated: false,
    surfaceOffset: 0.035,
    maxBuildings: 2000,
    maxDetailsPerBuilding: 500,
    maxTotalDetails: 12000,
    castShadows: false,
    receiveShadows: false,
    frameDepth: 0.08,
    glassDepth: 0.035,
    balconyDepth: 0.85,
    balconyRailHeight: 1.0,
    estimatedWindowWidth: 1.15,
    estimatedWindowHeight: 1.25,
    estimatedWindowSpacing: 2.8,
    estimatedFloorHeight: 2.9
});

const finite = (v) => typeof v === "number" && Number.isFinite(v);
const vec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(finite);

function hasEvidence(value) {
    return value?.verified === true &&
        typeof value.evidenceRef === "string" &&
        value.evidenceRef.trim().length > 0;
}

function validateFootprint(building) {
    if (!building || building.verifiedFootprint !== true) return false;
    if (typeof building.id !== "string" || !building.id.trim()) return false;
    if (typeof building.evidenceRef !== "string" || !building.evidenceRef.trim()) return false;
    if (!Array.isArray(building.footprint) || building.footprint.length < 3) return false;
    return building.footprint.every((p) => p && finite(p.x) && finite(p.z));
}

function validateDetail(detail) {
    const errors = [];
    if (!detail || typeof detail !== "object") return { valid: false, errors: ["not_object"] };
    if (!hasEvidence(detail)) errors.push("missing_verified_evidence");
    if (typeof detail.id !== "string" || !detail.id.trim()) errors.push("missing_id");
    if (!Object.values(FACADE_DETAIL_TYPES).includes(detail.type)) errors.push("unsupported_type");
    if (!vec3(detail.center)) errors.push("invalid_center");
    if (!finite(detail.width) || detail.width <= 0) errors.push("invalid_width");
    if (!finite(detail.height) || detail.height <= 0) errors.push("invalid_height");
    if (detail.depth !== undefined && (!finite(detail.depth) || detail.depth <= 0)) {
        errors.push("invalid_depth");
    }
    if (detail.directionDeg !== undefined && !finite(detail.directionDeg)) {
        errors.push("invalid_direction");
    }
    return { valid: errors.length === 0, errors };
}

export function collectVerifiedFacadeDetails(buildings = [], options = {}) {
    const accepted = [];
    const rejected = [];

    for (const building of buildings) {
        if (!validateFootprint(building)) {
            rejected.push({
                id: building?.id || null,
                errors: ["invalid_or_unverified_building_footprint"]
            });
            continue;
        }

        const explicit = [];
        const sourceDetails = building.facade?.details || [];

        for (const detail of sourceDetails) {
            const result = validateDetail(detail);
            if (!result.valid) {
                rejected.push({
                    id: `${building.id}:${detail?.id || "unknown"}`,
                    errors: result.errors
                });
            } else {
                explicit.push({ ...detail, estimated: false });
            }
        }

        const estimated = Array.isArray(building.facade?.estimatedDetails)
            ? building.facade.estimatedDetails.map((d) => ({ ...d, estimated: true }))
            : [];

        const details = options.showEstimated === true
            ? explicit.concat(estimated)
            : explicit;

        accepted.push({
            ...building,
            facade: { ...(building.facade || {}), details }
        });
    }

    return { accepted, rejected };
}

function makeMaterial(pc, color, gloss = 25) {
    const material = new pc.StandardMaterial();
    material.diffuse.set(color[0], color[1], color[2]);
    material.useLighting = true;
    material.gloss = gloss;
    material.update();
    return material;
}

function addBox(app, pc, parent, name, material, center, scale, yaw, options) {
    const entity = new pc.Entity(name);
    entity.addComponent("render", { type: "box" });
    entity.setLocalPosition(center[0], center[1], center[2]);
    entity.setLocalEulerAngles(0, yaw || 0, 0);
    entity.setLocalScale(scale[0], scale[1], scale[2]);

    for (const mi of (entity.render?.meshInstances || [])) {
        mi.material = material;
        mi.castShadow = options.castShadows;
        mi.receiveShadow = options.receiveShadows;
    }

    entity.tags.add("building-facade-detail");
    parent.addChild(entity);
    return entity;
}

function detailParts(detail, options) {
    const d = detail.depth || options.frameDepth;
    const yaw = detail.directionDeg || 0;
    const [x, y, z] = detail.center;
    const parts = [];

    if (detail.type === FACADE_DETAIL_TYPES.WINDOW) {
        parts.push({
            name: "window-frame",
            center: [x, y, z],
            scale: [detail.width, detail.height, d],
            material: "frame"
        });
        parts.push({
            name: "window-glass",
            center: [x, y, z + d * 0.53],
            scale: [
                Math.max(0.05, detail.width - 0.12),
                Math.max(0.05, detail.height - 0.12),
                options.glassDepth
            ],
            material: "glass"
        });
    } else if (detail.type === FACADE_DETAIL_TYPES.DOOR) {
        parts.push({
            name: "door-leaf",
            center: [x, y, z],
            scale: [detail.width, detail.height, d],
            material: "door"
        });
        if (detail.glazing === true) {
            parts.push({
                name: "door-glazing",
                center: [x, y + detail.height * 0.2, z + d * 0.55],
                scale: [detail.width * 0.55, detail.height * 0.3, options.glassDepth],
                material: "glass"
            });
        }
    } else if (detail.type === FACADE_DETAIL_TYPES.BALCONY) {
        const depth = detail.balconyDepth || options.balconyDepth;
        const railHeight = detail.railHeight || options.balconyRailHeight;

        parts.push({
            name: "balcony-slab",
            center: [x, y - detail.height * 0.45, z + depth * 0.5],
            scale: [detail.width, 0.12, depth],
            material: "concrete"
        });
        parts.push({
            name: "balcony-front-rail",
            center: [x, y - detail.height * 0.45 + railHeight * 0.5, z + depth],
            scale: [detail.width, railHeight, 0.055],
            material: "rail"
        });
        parts.push({
            name: "balcony-left-rail",
            center: [x - detail.width * 0.5, y - detail.height * 0.45 + railHeight * 0.5, z + depth * 0.5],
            scale: [0.055, railHeight, depth],
            material: "rail"
        });
        parts.push({
            name: "balcony-right-rail",
            center: [x + detail.width * 0.5, y - detail.height * 0.45 + railHeight * 0.5, z + depth * 0.5],
            scale: [0.055, railHeight, depth],
            material: "rail"
        });
    } else if (detail.type === FACADE_DETAIL_TYPES.SHUTTER) {
        parts.push({
            name: "shutter",
            center: [x, y, z],
            scale: [detail.width, detail.height, d],
            material: "shutter"
        });
    } else if (detail.type === FACADE_DETAIL_TYPES.VENT) {
        parts.push({
            name: "vent",
            center: [x, y, z],
            scale: [detail.width, detail.height, d],
            material: "vent"
        });
    }

    return parts.map((part) => ({ ...part, yaw }));
}

function makeEstimatedWindowRecords(building, options) {
    if (options.showEstimated !== true) return [];
    if (!finite(building.floors) || building.floors < 1) return [];
    if (!finite(building.height) || building.height <= 0) return [];

    const points = building.footprint;
    const records = [];
    const floorHeight = building.floorHeight || options.estimatedFloorHeight;
    const width = options.estimatedWindowWidth;
    const spacing = options.estimatedWindowSpacing;

    for (let edge = 0; edge < points.length; edge++) {
        const a = points[edge];
        const b = points[(edge + 1) % points.length];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const length = Math.hypot(dx, dz);

        if (length < width * 1.5) continue;

        const yaw = Math.atan2(dx, dz) * 180 / Math.PI;
        const count = Math.max(1, Math.floor(length / spacing));

        for (let floor = 0; floor < building.floors; floor++) {
            const centerY = (building.baseY || 0) +
                floorHeight * floor + floorHeight * 0.58;

            for (let i = 0; i < count; i++) {
                const t = (i + 0.5) / count;
                records.push({
                    id: `estimated-${building.id}-e${edge}-f${floor}-w${i}`,
                    type: FACADE_DETAIL_TYPES.WINDOW,
                    center: [
                        a.x + dx * t,
                        centerY,
                        a.z + dz * t
                    ],
                    width,
                    height: options.estimatedWindowHeight,
                    depth: options.frameDepth,
                    directionDeg: yaw,
                    verified: false,
                    estimated: true,
                    evidenceRef: `generated facade pattern from footprint/floors: ${building.id}`
                });
            }
        }
    }

    return records;
}

export function createBuildingFacadeDetail(app, pc, buildingRecords = [], userOptions = {}) {
    if (!app || !pc || !app.root) {
        throw new Error("createBuildingFacadeDetail requires app, pc and app.root");
    }

    const options = { ...DEFAULTS, ...userOptions };
    const parent = options.parent || app.root;
    const collection = collectVerifiedFacadeDetails(buildingRecords, options);

    const materials = {
        frame: makeMaterial(pc, [0.22, 0.23, 0.22]),
        glass: makeMaterial(pc, [0.10, 0.20, 0.24], 80),
        door: makeMaterial(pc, [0.34, 0.25, 0.18]),
        concrete: makeMaterial(pc, [0.48, 0.47, 0.44]),
        rail: makeMaterial(pc, [0.22, 0.23, 0.23]),
        shutter: makeMaterial(pc, [0.38, 0.39, 0.38]),
        vent: makeMaterial(pc, [0.30, 0.31, 0.30])
    };

    const entities = [];
    const skipped = [];
    let estimatedDetailCount = 0;
    let renderedDetailCount = 0;

    const buildings = collection.accepted.slice(0, options.maxBuildings);

    for (const building of buildings) {
        let details = building.facade.details || [];

        if (options.showEstimated === true) {
            details = details.concat(makeEstimatedWindowRecords(building, options));
        }

        if (details.length > options.maxDetailsPerBuilding) {
            skipped.push({
                id: building.id,
                reason: "max_details_per_building_exceeded",
                count: details.length
            });
            details = details.slice(0, options.maxDetailsPerBuilding);
        }

        for (const detail of details) {
            if (entities.length >= options.maxTotalDetails * 4) {
                skipped.push({
                    id: building.id,
                    reason: "max_total_entities_exceeded"
                });
                break;
            }

            const validation = validateDetail(detail);
            const isEstimated = detail.estimated === true;

            if (!validation.valid && !isEstimated) {
                skipped.push({
                    id: `${building.id}:${detail.id || "unknown"}`,
                    reason: "invalid_detail_record",
                    errors: validation.errors
                });
                continue;
            }

            const parts = detailParts(detail, options);
            if (!parts.length) continue;

            for (const part of parts) {
                const material = materials[part.material];
                if (!material) continue;

                entities.push(addBox(
                    app,
                    pc,
                    parent,
                    `Facade_${building.id}_${detail.id}_${part.name}`,
                    material,
                    part.center,
                    part.scale,
                    part.yaw,
                    options
                ));
            }

            renderedDetailCount++;
            if (isEstimated) estimatedDetailCount++;
        }
    }

    let destroyed = false;

    return {
        version: BUILDING_FACADE_DETAIL_VERSION,
        entities,
        acceptedBuildingCount: buildings.length,
        renderedDetailCount,
        estimatedDetailCount,
        renderedEntityCount: entities.length,
        rejected: collection.rejected,
        skipped,

        destroy() {
            if (destroyed) return;
            destroyed = true;
            for (const entity of entities) entity.destroy();
            for (const material of Object.values(materials)) material.destroy();
            entities.length = 0;
        }
    };
}

export function summarizeBuildingFacadeDetail(result) {
    return {
        version: result?.version || BUILDING_FACADE_DETAIL_VERSION,
        acceptedBuildingCount: result?.acceptedBuildingCount || 0,
        renderedDetailCount: result?.renderedDetailCount || 0,
        estimatedDetailCount: result?.estimatedDetailCount || 0,
        renderedEntityCount: result?.renderedEntityCount || 0,
        rejectedCount: result?.rejected?.length || 0,
        skippedCount: result?.skipped?.length || 0
    };
}

export function runBuildingFacadeDetailTests() {
    const building = {
        id: "bldg-001",
        verifiedFootprint: true,
        evidenceRef: "PLATEAU building 001",
        footprint: [
            { x: 0, z: 0 },
            { x: 10, z: 0 },
            { x: 10, z: 8 },
            { x: 0, z: 8 }
        ]
    };

    const windowDetail = {
        id: "window-001",
        type: FACADE_DETAIL_TYPES.WINDOW,
        center: [2, 2, 0],
        width: 1.2,
        height: 1.4,
        verified: true,
        evidenceRef: "photo-001"
    };

    const checks = [
        ["accepts_verified_footprint", validateFootprint(building)],
        ["rejects_unverified_footprint", !validateFootprint({ ...building, verifiedFootprint: false })],
        ["accepts_verified_window", validateDetail(windowDetail).valid],
        ["rejects_window_without_evidence", !validateDetail({ ...windowDetail, evidenceRef: "" }).valid],
        ["rejects_invalid_dimensions", !validateDetail({ ...windowDetail, width: 0 }).valid]
    ];

    return {
        passed: checks.filter((entry) => entry[1]).length,
        total: checks.length,
        checks: checks.map(([name, passed]) => ({ name, passed }))
    };
}

export default createBuildingFacadeDetail;
