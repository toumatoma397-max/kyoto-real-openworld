/**
 * src/street-surface-detail.js
 * KYOTO REAL OPEN WORLD
 * Version: 1.0.0
 *
 * Visual-only details for surveyed road-surface patches, joints and cracks.
 * Does not alter road geometry, collision, physics, navigation or road markings.
 *
 * Coordinate convention: X east+, Y up+, Z south+, units: metres.
 *
 * Input records must carry verified:true and a non-empty evidenceRef.
 * Estimated records are excluded unless showEstimated:true is explicitly set.
 * Integration fix 2026-12-30: makeEntity referenced pc out of scope; pc is
 * now passed explicitly (was a ReferenceError on first render).
 */

export const STREET_SURFACE_DETAIL_VERSION = "1.0.0";

export const STREET_SURFACE_TYPES = Object.freeze({
    PATCH: "surface_patch",
    JOINT: "joint_line",
    CRACK: "crack_line"
});

const DEFAULTS = Object.freeze({
    showEstimated: false,
    maxRecords: 12000,
    maxPointsPerRecord: 512,
    yOffset: 0.012,
    patchThickness: 0.008,
    lineWidth: 0.018,
    chunkSize: 128,
    maxDistance: 260
});

function finite(n) {
    return Number.isFinite(Number(n));
}

function vec3(v) {
    if (Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every(finite)) {
        return [Number(v[0]), Number(v[1]), Number(v[2])];
    }
    if (v && finite(v.x) && finite(v.y) && finite(v.z)) {
        return [Number(v.x), Number(v.y), Number(v.z)];
    }
    return null;
}

function cleanPoints(points, maxPoints) {
    if (!Array.isArray(points) || points.length < 2 || points.length > maxPoints) return null;

    const out = [];

    for (const point of points) {
        const p = vec3(point);
        if (!p) return null;

        if (
            !out.length ||
            Math.hypot(
                p[0] - out[out.length - 1][0],
                p[1] - out[out.length - 1][1],
                p[2] - out[out.length - 1][2]
            ) > 0.001
        ) {
            out.push(p);
        }
    }

    return out.length >= 2 ? out : null;
}

function polygonAreaXZ(points) {
    let area = 0;

    for (let i = 0; i < points.length; i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];

        area += a[0] * b[2] - b[0] * a[2];
    }

    return Math.abs(area) * 0.5;
}

function normalizeRecord(record, options) {
    if (!record || typeof record !== "object") return null;

    const type = record.type;

    if (![
        STREET_SURFACE_TYPES.PATCH,
        STREET_SURFACE_TYPES.JOINT,
        STREET_SURFACE_TYPES.CRACK
    ].includes(type)) {
        return null;
    }

    const estimated = record.estimated === true || record.verified === false;

    if (estimated && !options.showEstimated) return null;

    if (
        !estimated &&
        (
            record.verified !== true ||
            typeof record.evidenceRef !== "string" ||
            !record.evidenceRef.trim()
        )
    ) {
        return null;
    }

    if (type === STREET_SURFACE_TYPES.PATCH) {
        if (
            !Array.isArray(record.polygon) ||
            record.polygon.length < 3 ||
            record.polygon.length > options.maxPointsPerRecord
        ) {
            return null;
        }

        const polygon = record.polygon.map(vec3);

        if (polygon.some(p => !p) || polygonAreaXZ(polygon) < 0.015) {
            return null;
        }

        return {
            type,
            polygon,
            estimated,
            evidenceRef: record.evidenceRef || null,
            material: record.material || "asphalt-patch",
            opacity: Number.isFinite(record.opacity)
                ? Math.max(0.15, Math.min(1, Number(record.opacity)))
                : 0.9
        };
    }

    const points = cleanPoints(record.points, options.maxPointsPerRecord);

    if (!points) return null;

    const width = finite(record.width)
        ? Number(record.width)
        : options.lineWidth;

    if (width <= 0 || width > 0.5) return null;

    return {
        type,
        points,
        width,
        estimated,
        evidenceRef: record.evidenceRef || null,
        material: type === STREET_SURFACE_TYPES.JOINT
            ? "asphalt-joint"
            : "asphalt-crack",
        opacity: Number.isFinite(record.opacity)
            ? Math.max(0.15, Math.min(1, Number(record.opacity)))
            : 0.85
    };
}

export function collectVerifiedStreetSurfaceDetails(records, options = {}) {
    const cfg = { ...DEFAULTS, ...options };
    const accepted = [];
    const rejected = [];

    if (!Array.isArray(records)) {
        return {
            records: accepted,
            rejected: ["records-not-array"]
        };
    }

    for (let i = 0; i < Math.min(records.length, cfg.maxRecords); i++) {
        const normalized = normalizeRecord(records[i], cfg);

        if (normalized) {
            accepted.push(normalized);
        } else {
            rejected.push(i);
        }
    }

    return {
        records: accepted,
        rejected,
        truncated: records.length > cfg.maxRecords
    };
}

function makeMaterial(pc, kind, opacity) {
    const colors = {
        "asphalt-patch": [0.19, 0.20, 0.21],
        "asphalt-joint": [0.10, 0.105, 0.11],
        "asphalt-crack": [0.075, 0.078, 0.08]
    };

    const color = colors[kind] || colors["asphalt-patch"];

    const material = new pc.StandardMaterial();

    material.diffuse = new pc.Color(
        color[0],
        color[1],
        color[2]
    );

    material.opacity = opacity;
    material.blendType = opacity < 1 ? pc.BLEND_NORMAL : pc.BLEND_NONE;
    material.depthWrite = opacity >= 1;
    material.useLighting = false;
    material.cull = pc.CULLFACE_NONE;

    material.update();

    return material;
}

function makePatchMesh(pc, polygon, yOffset, thickness) {
    // Fan triangulation is intended for simple, convex surveyed patches.
    // Complex/concave polygons require pre-triangulated geometry.

    const center = [0, 0, 0];

    for (const point of polygon) {
        center[0] += point[0] / polygon.length;
        center[1] += point[1] / polygon.length;
        center[2] += point[2] / polygon.length;
    }

    const positions = [];
    const indices = [];

    const y = center[1] + yOffset;

    positions.push(
        center[0],
        y,
        center[2]
    );

    for (const point of polygon) {
        positions.push(
            point[0],
            point[1] + yOffset,
            point[2]
        );
    }

    for (let i = 0; i < polygon.length; i++) {
        indices.push(
            0,
            i + 1,
            ((i + 1) % polygon.length) + 1
        );
    }

    const mesh = new pc.Mesh(pc);

    mesh.setPositions(positions);
    mesh.setIndices(indices);
    mesh.update();

    return mesh;
}

function makeLineMesh(pc, points, width, yOffset) {
    const positions = [];
    const indices = [];

    for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];

        const dx = b[0] - a[0];
        const dz = b[2] - a[2];

        const length = Math.hypot(dx, dz);

        if (length < 0.001) continue;

        const nx = -dz / length * width * 0.5;
        const nz = dx / length * width * 0.5;

        const base = positions.length / 3;

        positions.push(
            a[0] + nx, a[1] + yOffset, a[2] + nz,
            a[0] - nx, a[1] + yOffset, a[2] - nz,
            b[0] + nx, b[1] + yOffset, b[2] + nz,
            b[0] - nx, b[1] + yOffset, b[2] - nz
        );

        indices.push(
            base,
            base + 2,
            base + 1,
            base + 1,
            base + 2,
            base + 3
        );
    }

    if (!positions.length) return null;

    const mesh = new pc.Mesh(pc);

    mesh.setPositions(positions);
    mesh.setIndices(indices);
    mesh.update();

    return mesh;
}

function makeEntity(app, pc, name, mesh, material, parent) {
    const entity = new app.Entity(name);

    entity.addComponent("render", {
        meshInstances: [
            new pc.MeshInstance(mesh, material)
        ]
    });

    parent.addChild(entity);

    return entity;
}

export function createStreetSurfaceDetails(
    app,
    pc,
    inputRecords,
    options = {}
) {
    if (!app || !pc) {
        throw new Error("app and PlayCanvas namespace are required");
    }

    const cfg = { ...DEFAULTS, ...options };

    const collected = collectVerifiedStreetSurfaceDetails(
        inputRecords,
        cfg
    );

    const root = new app.Entity("StreetSurfaceDetails");

    app.root.addChild(root);

    const materials = new Map();
    const entities = [];

    const getMaterial = (kind, opacity) => {
        const key = `${kind}:${opacity}`;

        if (!materials.has(key)) {
            materials.set(
                key,
                makeMaterial(pc, kind, opacity)
            );
        }

        return materials.get(key);
    };

    let rendered = 0;
    let skipped = 0;

    for (const record of collected.records) {
        let mesh;

        if (record.type === STREET_SURFACE_TYPES.PATCH) {
            mesh = makePatchMesh(
                pc,
                record.polygon,
                cfg.yOffset,
                cfg.patchThickness
            );
        } else {
            mesh = makeLineMesh(
                pc,
                record.points,
                record.width,
                cfg.yOffset
            );
        }

        if (!mesh) {
            skipped++;
            continue;
        }

        const material = getMaterial(
            record.material,
            record.opacity
        );

        const entity = makeEntity(
            app,
            pc,
            `surface-${record.type}-${rendered}`,
            mesh,
            material,
            root
        );

        entities.push(entity);
        rendered++;
    }

    let enabled = true;

    return {
        root,
        entities,

        stats: {
            accepted: collected.records.length,
            rendered,
            skipped,
            rejected: collected.rejected.length,
            estimated: collected.records.filter(r => r.estimated).length,
            truncated: !!collected.truncated
        },

        setEnabled(value) {
            enabled = !!value;
            root.enabled = enabled;
        },

        isEnabled() {
            return enabled;
        },

        destroy() {
            for (const entity of entities) {
                if (entity.render) {
                    for (const meshInstance of entity.render.meshInstances || []) {
                        meshInstance.mesh?.destroy?.();
                    }
                }

                entity.destroy();
            }

            for (const material of materials.values()) {
                material.destroy();
            }

            root.destroy();
        }
    };
}

export function summarizeStreetSurfaceDetails(inputRecords, options = {}) {
    const result = collectVerifiedStreetSurfaceDetails(
        inputRecords,
        options
    );

    const counts = {
        surface_patch: 0,
        joint_line: 0,
        crack_line: 0
    };

    for (const record of result.records) {
        counts[record.type]++;
    }

    return {
        total: result.records.length,
        counts,
        estimated: result.records.filter(r => r.estimated).length,
        rejected: result.rejected.length,
        truncated: !!result.truncated
    };
}

export function runStreetSurfaceDetailTests() {
    const base = {
        verified: true,
        evidenceRef: "survey:sample"
    };

    const sample = [
        {
            ...base,
            type: "surface_patch",
            polygon: [
                [0, 0, 0],
                [2, 0, 0],
                [2, 0, 1],
                [0, 0, 1]
            ]
        },
        {
            ...base,
            type: "joint_line",
            points: [
                [0, 0, 0],
                [3, 0, 0]
            ],
            width: 0.02
        },
        {
            ...base,
            type: "crack_line",
            points: [
                [0, 0, 1],
                [1, 0, 1.2]
            ]
        },
        {
            type: "crack_line",
            points: [
                [0, 0, 0],
                [1, 0, 0]
            ],
            estimated: true
        }
    ];

    const normal = collectVerifiedStreetSurfaceDetails(sample);

    const withEstimated = collectVerifiedStreetSurfaceDetails(
        sample,
        { showEstimated: true }
    );

    const missingEvidence = collectVerifiedStreetSurfaceDetails([
        {
            verified: true,
            type: "joint_line",
            points: [
                [0, 0, 0],
                [1, 0, 0]
            ]
        }
    ]);

    return {
        passed:
            normal.records.length === 3 &&
            withEstimated.records.length === 4 &&
            missingEvidence.records.length === 0,

        checks: {
            verifiedRecordsAccepted: normal.records.length === 3,
            estimatedDefaultOff: normal.records.length === 3,
            estimatedOptIn: withEstimated.records.length === 4,
            evidenceRequired: missingEvidence.records.length === 0
        }
    };
}

export default createStreetSurfaceDetails;
