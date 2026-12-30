/**
 * src/roadside-curbs.js
 * KYOTO REAL OPEN WORLD
 * Version: 1.0.0
 *
 * Visual-only rendering for verified curb and sidewalk-edge segments.
 * Does not modify road meshes, collision, vehicle physics or navigation.
 *
 * Coordinates: X east+, Y up+, Z south+, units: metres.
 *
 * Records require verified:true and evidenceRef.
 * Estimated records are OFF by default.
 */

export const ROADSIDE_CURBS_VERSION = "1.0.0";

export const CURB_TYPES = Object.freeze({
    CURB: "curb",
    LOW_CURB: "low_curb",
    RAISED_EDGE: "raised_edge",
    SIDEWALK_EDGE: "sidewalk_edge"
});

const DEFAULTS = Object.freeze({
    showEstimated: false,
    maxRecords: 10000,
    maxPointsPerRecord: 512,
    defaultHeight: 0.14,
    defaultWidth: 0.18,
    yOffset: 0.008,
    maxHeight: 0.6,
    maxWidth: 1.2,
    maxSegmentLength: 30
});

function finite(v) {
    return Number.isFinite(Number(v));
}

function point3(value) {
    if (
        Array.isArray(value) &&
        value.length >= 3 &&
        value.slice(0, 3).every(finite)
    ) {
        return [
            Number(value[0]),
            Number(value[1]),
            Number(value[2])
        ];
    }

    if (
        value &&
        finite(value.x) &&
        finite(value.y) &&
        finite(value.z)
    ) {
        return [
            Number(value.x),
            Number(value.y),
            Number(value.z)
        ];
    }

    return null;
}

function normalizeRecord(record, cfg) {
    if (
        !record ||
        typeof record !== "object" ||
        !Object.values(CURB_TYPES).includes(record.type)
    ) {
        return null;
    }

    const estimated =
        record.estimated === true ||
        record.verified === false;

    if (estimated && !cfg.showEstimated) return null;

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

    if (
        !Array.isArray(record.points) ||
        record.points.length < 2 ||
        record.points.length > cfg.maxPointsPerRecord
    ) {
        return null;
    }

    const points = [];

    for (const raw of record.points) {
        const p = point3(raw);

        if (!p) return null;

        const previous = points[points.length - 1];

        if (
            !previous ||
            Math.hypot(
                p[0] - previous[0],
                p[1] - previous[1],
                p[2] - previous[2]
            ) > 0.005
        ) {
            points.push(p);
        }
    }

    if (points.length < 2) return null;

    const height = finite(record.height)
        ? Number(record.height)
        : cfg.defaultHeight;

    const width = finite(record.width)
        ? Number(record.width)
        : cfg.defaultWidth;

    if (
        height <= 0 ||
        height > cfg.maxHeight ||
        width <= 0 ||
        width > cfg.maxWidth
    ) {
        return null;
    }

    return {
        type: record.type,
        points,
        height,
        width,
        estimated,
        evidenceRef: record.evidenceRef || null,
        color:
            Array.isArray(record.color) &&
            record.color.length === 3 &&
            record.color.every(finite)
                ? record.color.map(
                    value => Math.max(0, Math.min(1, Number(value)))
                )
                : null
    };
}

export function collectVerifiedCurbs(records, options = {}) {
    const cfg = { ...DEFAULTS, ...options };

    const accepted = [];
    const rejected = [];

    if (!Array.isArray(records)) {
        return {
            records: accepted,
            rejected: ["records-not-array"]
        };
    }

    const count = Math.min(
        records.length,
        cfg.maxRecords
    );

    for (let i = 0; i < count; i++) {
        const item = normalizeRecord(records[i], cfg);

        if (item) {
            accepted.push(item);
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

function createMaterial(pc, color) {
    const material = new pc.StandardMaterial();

    material.diffuse = new pc.Color(
        color[0],
        color[1],
        color[2]
    );

    material.useLighting = true;
    material.metalness = 0;
    material.roughness = 0.92;
    material.cull = pc.CULLFACE_NONE;

    material.update();

    return material;
}

function addSegment(
    app,
    pc,
    parent,
    a,
    b,
    width,
    height,
    yOffset,
    material,
    name
) {
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];

    const length = Math.hypot(dx, dz);

    if (length < 0.01) return null;

    const yaw = Math.atan2(dx, dz) * 180 / Math.PI;

    const entity = new app.Entity(name);

    entity.addComponent("render", {
        type: "box"
    });

    entity.setLocalPosition(
        (a[0] + b[0]) * 0.5,
        (a[1] + b[1]) * 0.5 + yOffset + height * 0.5,
        (a[2] + b[2]) * 0.5
    );

    entity.setLocalScale(
        width,
        height,
        length
    );

    entity.setLocalEulerAngles(
        0,
        yaw,
        0
    );

    entity.render.material = material;

    parent.addChild(entity);

    return entity;
}

export function createRoadsideCurbs(
    app,
    pc,
    inputRecords,
    options = {}
) {
    if (!app || !pc) {
        throw new Error(
            "app and PlayCanvas namespace are required"
        );
    }

    const cfg = { ...DEFAULTS, ...options };

    const collected = collectVerifiedCurbs(
        inputRecords,
        cfg
    );

    const root = new app.Entity("RoadsideCurbs");

    app.root.addChild(root);

    const entities = [];
    const materials = new Map();

    let segmentCount = 0;
    let skippedLongSegments = 0;

    for (let i = 0; i < collected.records.length; i++) {
        const record = collected.records[i];

        const defaultColor =
            record.type === CURB_TYPES.SIDEWALK_EDGE
                ? [0.48, 0.48, 0.45]
                : record.type === CURB_TYPES.LOW_CURB
                    ? [0.53, 0.53, 0.50]
                    : [0.58, 0.58, 0.55];

        const color = record.color || defaultColor;
        const key = color.join(",");

        if (!materials.has(key)) {
            materials.set(
                key,
                createMaterial(pc, color)
            );
        }

        const material = materials.get(key);

        for (let j = 0; j < record.points.length - 1; j++) {
            const a = record.points[j];
            const b = record.points[j + 1];

            const length = Math.hypot(
                b[0] - a[0],
                b[2] - a[2]
            );

            if (length > cfg.maxSegmentLength) {
                skippedLongSegments++;
                continue;
            }

            const entity = addSegment(
                app,
                pc,
                root,
                a,
                b,
                record.width,
                record.height,
                cfg.yOffset,
                material,
                `curb-${i}-${j}`
            );

            if (entity) {
                entities.push(entity);
                segmentCount++;
            }
        }
    }

    let enabled = true;

    return {
        root,
        entities,

        stats: {
            acceptedRecords: collected.records.length,
            renderedSegments: segmentCount,
            estimatedRecords: collected.records.filter(
                record => record.estimated
            ).length,
            rejectedRecords: collected.rejected.length,
            skippedLongSegments,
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
                entity.destroy();
            }

            for (const material of materials.values()) {
                material.destroy();
            }

            root.destroy();
        }
    };
}

export function summarizeCurbs(records, options = {}) {
    const result = collectVerifiedCurbs(
        records,
        options
    );

    const counts = Object.fromEntries(
        Object.values(CURB_TYPES).map(
            type => [type, 0]
        )
    );

    for (const record of result.records) {
        counts[record.type]++;
    }

    return {
        total: result.records.length,
        counts,
        estimated: result.records.filter(
            record => record.estimated
        ).length,
        rejected: result.rejected.length,
        truncated: !!result.truncated
    };
}

export function runRoadsideCurbTests() {
    const evidence = {
        verified: true,
        evidenceRef: "survey:curb-test"
    };

    const sample = [
        {
            ...evidence,
            type: "curb",
            points: [
                [0, 0, 0],
                [0, 0, 5]
            ],
            height: 0.15,
            width: 0.2
        },
        {
            ...evidence,
            type: "low_curb",
            points: [
                [1, 0, 0],
                [1, 0, 3]
            ]
        },
        {
            ...evidence,
            type: "sidewalk_edge",
            points: [
                [2, 0, 0],
                [2, 0, 2]
            ],
            height: 0.12
        },
        {
            type: "curb",
            points: [
                [3, 0, 0],
                [3, 0, 2]
            ],
            estimated: true
        },
        {
            verified: true,
            type: "curb",
            points: [
                [4, 0, 0],
                [4, 0, 2]
            ]
        }
    ];

    const standard = collectVerifiedCurbs(sample);

    const estimated = collectVerifiedCurbs(
        sample,
        { showEstimated: true }
    );

    return {
        passed:
            standard.records.length === 3 &&
            estimated.records.length === 4,

        checks: {
            verifiedRecordsAccepted: standard.records.length === 3,
            estimatedDefaultOff: standard.records.length === 3,
            estimatedOptIn: estimated.records.length === 4,
            evidenceRequired: standard.rejected.length === 2
        }
    };
}

export default createRoadsideCurbs;
