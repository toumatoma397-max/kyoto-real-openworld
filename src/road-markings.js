/**
 * src/road-markings.js
 * PlayCanvas Engine 2.7.4 / WebGL2
 *
 * Coordinates: X east+, Y up+, Z south+.
 * Heading: degrees around +Y; 0 means the marking's length follows +Z.
 *
 * Only explicitly verified features with evidenceRef are rendered.
 *
 * Feature:
 * {
 *   id: "survey-001",
 *   type: "solid_line" | "dashed_line" | "stop_line" | "crosswalk",
 *   x: 10, z: 20, y: 0.1, headingDeg: 90, length: 8,
 *   width: 0.12, verified: true, evidenceRef: "survey/photo/dataset id",
 *   // dashed_line: dashLength: 3, dashGap: 5
 *   // crosswalk: stripeCount: 7, stripeWidth: 0.48, stripeGap: 0.48
 * }
 *
 * Usage:
 * import { createRoadMarkings } from "./road-markings.js";
 * const layer = createRoadMarkings(app, pc, verifiedFeatures, {
 *   getHeight: (x, z) => world.tri(world.grid, x, z)
 * });
 * // chunk unload: layer.destroy();
 */

export const ROAD_MARKINGS_VERSION = "1.0.0";
export const ROAD_MARKING_TYPES = Object.freeze({
    SOLID_LINE: "solid_line",
    DASHED_LINE: "dashed_line",
    STOP_LINE: "stop_line",
    CROSSWALK: "crosswalk"
});

const DEFAULTS = {
    surfaceOffset: 0.025,
    markingThickness: 0.012,
    defaultWidth: 0.12,
    stopLineWidth: 0.45,
    dashLength: 3.0,
    dashGap: 5.0,
    stripeCount: 7,
    stripeWidth: 0.48,
    stripeGap: 0.48,
    maxFeatures: 2000,
    maxPartsPerFeature: 256,
    color: [0.92, 0.92, 0.88],
    stopLineColor: [0.96, 0.96, 0.92],
    crosswalkColor: [0.96, 0.96, 0.92],
    castShadows: false,
    receiveShadows: false
};

const finite = (v) => typeof v === "number" && Number.isFinite(v);

function validateFeature(f) {
    const errors = [];
    if (!f || typeof f !== "object") return { valid: false, errors: ["not_object"] };
    if (f.verified !== true) errors.push("not_verified");
    if (typeof f.evidenceRef !== "string" || !f.evidenceRef.trim()) errors.push("missing_evidenceRef");
    if (typeof f.id !== "string" || !f.id.trim()) errors.push("missing_id");
    if (!Object.values(ROAD_MARKING_TYPES).includes(f.type)) errors.push("unsupported_type");
    if (!finite(f.x)) errors.push("invalid_x");
    if (!finite(f.z)) errors.push("invalid_z");
    if (!finite(f.headingDeg)) errors.push("invalid_headingDeg");
    if (!finite(f.length) || f.length <= 0) errors.push("invalid_length");
    if (f.y !== undefined && !finite(f.y)) errors.push("invalid_y");
    if (f.width !== undefined && (!finite(f.width) || f.width <= 0)) errors.push("invalid_width");
    if (f.type === ROAD_MARKING_TYPES.CROSSWALK &&
        f.stripeCount !== undefined && (!Number.isInteger(f.stripeCount) || f.stripeCount < 1)) {
        errors.push("invalid_stripeCount");
    }
    return { valid: errors.length === 0, errors };
}

export function collectVerifiedRoadMarkings(features = []) {
    const accepted = [];
    const rejected = [];
    for (const feature of features) {
        const result = validateFeature(feature);
        if (result.valid) accepted.push({ ...feature });
        else rejected.push({
            id: feature?.id ? String(feature.id) : null,
            errors: result.errors
        });
    }
    return { accepted, rejected };
}

function makeMaterial(pc, rgb) {
    const m = new pc.StandardMaterial();
    m.diffuse.set(rgb[0], rgb[1], rgb[2]);
    m.useLighting = true;
    m.gloss = 8;
    m.update();
    return m;
}

function getY(feature, options) {
    if (finite(feature.y)) return feature.y;
    if (typeof options.getHeight === "function") {
        const y = options.getHeight(feature.x, feature.z);
        if (finite(y)) return y;
    }
    return null;
}

function makeParts(f, o) {
    const parts = [];
    const yaw = f.headingDeg;
    const width = f.width || o.defaultWidth;

    if (f.type === ROAD_MARKING_TYPES.SOLID_LINE ||
        f.type === ROAD_MARKING_TYPES.STOP_LINE) {
        return [{
            x: f.x, z: f.z, width: f.type === ROAD_MARKING_TYPES.STOP_LINE
                ? (f.width || o.stopLineWidth) : width,
            length: f.length, yaw, type: f.type
        }];
    }

    if (f.type === ROAD_MARKING_TYPES.DASHED_LINE) {
        const dash = f.dashLength || o.dashLength;
        const gap = f.dashGap === undefined ? o.dashGap : f.dashGap;
        if (!finite(dash) || !finite(gap) || dash <= 0 || gap < 0) return null;
        const count = Math.floor((f.length + gap) / (dash + gap));
        if (count < 1 || count > o.maxPartsPerFeature) return null;
        const rad = yaw * Math.PI / 180;
        const start = -f.length / 2 + dash / 2;
        for (let i = 0; i < count; i++) {
            const d = start + i * (dash + gap);
            parts.push({
                x: f.x + Math.sin(rad) * d,
                z: f.z + Math.cos(rad) * d,
                width, length: dash, yaw, type: f.type
            });
        }
        return parts;
    }

    if (f.type === ROAD_MARKING_TYPES.CROSSWALK) {
        const count = f.stripeCount || o.stripeCount;
        const sw = f.stripeWidth || o.stripeWidth;
        const gap = f.stripeGap === undefined ? o.stripeGap : f.stripeGap;
        if (!Number.isInteger(count) || count < 1 || count > o.maxPartsPerFeature ||
            !finite(sw) || sw <= 0 || !finite(gap) || gap < 0) return null;
        const total = count * sw + (count - 1) * gap;
        const first = -total / 2 + sw / 2;
        const rad = yaw * Math.PI / 180;
        for (let i = 0; i < count; i++) {
            const across = first + i * (sw + gap);
            parts.push({
                x: f.x + Math.cos(rad) * across,
                z: f.z - Math.sin(rad) * across,
                width: sw, length: f.length, yaw, type: f.type
            });
        }
        return parts;
    }
    return null;
}

function createPart(app, pc, parent, part, y, feature, material, o, index) {
    const e = new pc.Entity(`RoadMarking_${feature.id}_${index}`);
    e.addComponent("render", { type: "box" });
    e.setLocalPosition(
        part.x,
        y + o.surfaceOffset + o.markingThickness / 2,
        part.z
    );
    e.setLocalEulerAngles(0, part.yaw, 0);
    e.setLocalScale(part.width, o.markingThickness, part.length);

    for (const mi of (e.render?.meshInstances || [])) {
        mi.material = material;
        mi.castShadow = o.castShadows;
        mi.receiveShadow = o.receiveShadows;
    }
    e.tags.add("road-marking");
    e.tags.add(feature.type);
    parent.addChild(e);
    return e;
}

export function createRoadMarkings(app, pc, features = [], userOptions = {}) {
    if (!app || !pc || !app.root) {
        throw new Error("createRoadMarkings requires app, pc and app.root");
    }

    const o = { ...DEFAULTS, ...userOptions };
    const parent = o.parent || app.root;
    const collected = collectVerifiedRoadMarkings(features);
    const accepted = collected.accepted.slice(0, o.maxFeatures);

    const materials = {
        line: makeMaterial(pc, o.color),
        stop: makeMaterial(pc, o.stopLineColor),
        crosswalk: makeMaterial(pc, o.crosswalkColor)
    };
    const entities = [];
    const skipped = [];

    for (const f of accepted) {
        const y = getY(f, o);
        if (y === null) {
            skipped.push({ id: f.id, reason: "no_verified_y_or_height_sampler" });
            continue;
        }

        const parts = makeParts(f, o);
        if (!parts?.length) {
            skipped.push({ id: f.id, reason: "invalid_or_excessive_geometry" });
            continue;
        }

        for (let i = 0; i < parts.length; i++) {
            const p = parts[i];
            const material = p.type === ROAD_MARKING_TYPES.STOP_LINE
                ? materials.stop
                : p.type === ROAD_MARKING_TYPES.CROSSWALK
                    ? materials.crosswalk : materials.line;
            entities.push(createPart(app, pc, parent, p, y, f, material, o, i));
        }
    }

    let destroyed = false;
    return {
        version: ROAD_MARKINGS_VERSION,
        entities,
        acceptedCount: accepted.length,
        renderedPartCount: entities.length,
        rejected: collected.rejected,
        skipped,
        destroy() {
            if (destroyed) return;
            destroyed = true;
            for (const e of entities) e.destroy();
            for (const m of Object.values(materials)) m.destroy();
            entities.length = 0;
        }
    };
}

export function summarizeRoadMarkings(result) {
    return {
        version: result?.version || ROAD_MARKINGS_VERSION,
        acceptedCount: result?.acceptedCount || 0,
        renderedPartCount: result?.renderedPartCount || 0,
        rejectedCount: result?.rejected?.length || 0,
        skippedCount: result?.skipped?.length || 0
    };
}

export function runRoadMarkingsTests() {
    const base = {
        id: "survey-001", type: ROAD_MARKING_TYPES.SOLID_LINE,
        x: 1, z: 2, y: 0, headingDeg: 90, length: 5,
        verified: true, evidenceRef: "field-survey-2026"
    };
    const checks = [
        ["accepts_verified_feature", validateFeature(base).valid],
        ["rejects_missing_evidence", !validateFeature({ ...base, evidenceRef: "" }).valid],
        ["rejects_unverified_feature", !validateFeature({ ...base, verified: false }).valid],
        ["rejects_invalid_position", !validateFeature({ ...base, x: NaN }).valid]
    ];
    return {
        passed: checks.filter((c) => c[1]).length,
        total: checks.length,
        checks: checks.map(([name, passed]) => ({ name, passed }))
    };
}

export default createRoadMarkings;
