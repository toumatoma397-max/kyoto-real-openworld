/**
 * src/roadside-drainage.js
 * KYOTO REAL OPEN WORLD
 * Version: 1.0.0
 *
 * Visual-only roadside drainage details:
 * - Open drainage channels
 * - Covered drains
 * - Catch basins
 * - Drain grates
 *
 * Does not modify road geometry, collision, vehicle physics or navigation.
 *
 * Coordinates: X east+, Y up+, Z south+, metres.
 *
 * All records require verified:true and evidenceRef.
 * Estimated records are excluded by default.
 */

export const ROADSIDE_DRAINAGE_VERSION = "1.0.0";

export const DRAINAGE_TYPES = Object.freeze({
    CHANNEL: "drainage_channel",
    COVERED: "covered_drain",
    INLET: "catch_basin",
    GRATE: "drain_grate"
});

const DEFAULTS = Object.freeze({
    showEstimated: false,
    maxRecords: 8000,
    maxPointsPerRecord: 512,
    yOffset: 0.018,
    defaultWidth: 0.28,
    defaultDepth: 0.12,
    maxWidth: 2.5,
    maxDepth: 1.5
});

function isFiniteNumber(value) {
    return Number.isFinite(Number(value));
}

function toPoint(value) {
    if (
        Array.isArray(value) &&
        value.length >= 3 &&
        value.slice(0, 3).every(isFiniteNumber)
    ) {
        return [
            Number(value[0]),
            Number(value[1]),
            Number(value[2])
        ];
    }

    if (
        value &&
        isFiniteNumber(value.x) &&
        isFiniteNumber(value.y) &&
        isFiniteNumber(value.z)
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
    if (!record || typeof record !== "object") return null;

    const allowed = Object.values(DRAINAGE_TYPES);

    if (!allowed.includes(record.type)) return null;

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

    const width = isFiniteNumber(record.width)
        ? Number(record.width)
        : cfg.defaultWidth;

    const depth = isFiniteNumber(record.depth)
        ? Number(record.depth)
        : cfg.defaultDepth;

    if (
        width <= 0 ||
        width > cfg.maxWidth ||
        depth < 0 ||
        depth > cfg.maxDepth
    ) {
        return null;
    }

    if (
        record.type === DRAINAGE_TYPES.INLET ||
        record.type === DRAINAGE_TYPES.GRATE
    ) {
        const center = toPoint(record.center);

        const length = isFiniteNumber(record.length)
            ? Number(record.length)
            : width;

        if (!center || length <= 0 || length > 5) return null;

        return {
            type: record.type,
            center,
            width,
            length,
            depth,
            yaw: isFiniteNumber(record.yaw)
                ? Number(record.yaw)
                : 0,
            estimated,
            evidenceRef: record.evidenceRef || null
        };
    }

    if (
        !Array.isArray(record.points) ||
        record.points.length < 2 ||
        record.points.length > cfg.maxPointsPerRecord
    ) {
        return null;
    }

    const points = record.points.map(toPoint);

    if (points.some(point => !point)) return null;

    const compact = [];

    for (const point of points) {
        const previous = compact[compact.length - 1];

        if (
            !previous ||
            Math.hypot(
                point[0] - previous[0],
                point[1] - previous[1],
                point[2] - previous[2]
            ) > 0.005
        ) {
            compact.push(point);
        }
    }

    if (compact.length < 2) return null;

    return {
        type: record.type,
        points: compact,
        width,
        depth,
        estimated,
        evidenceRef: record.evidenceRef || null
    };
}

export function collectVerifiedDrainage(records, options = {}) {
    const cfg = { ...DEFAULTS, ...options };

    const accepted = [];
    const rejected = [];

    if (!Array.isArray(records)) {
        return {
            records: accepted,
            rejected: ["records-not-array"]
        };
    }

    const count = Math.min(records.length, cfg.maxRecords);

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

function materialFor(pc, color, opacity = 1) {
    const material = new pc.StandardMaterial();

    material.diffuse = new pc.Color(
        color[0],
        color[1],
        color[2]
    );

    material.opacity = opacity;
    material.blendType = opacity < 1
        ? pc.BLEND_NORMAL
        : pc.BLEND_NONE;

    material.depthWrite = opacity >= 1;
    material.useLighting = false;
    material.cull = pc.CULLFACE_NONE;

    material.update();

    return material;
}

function addBox(
    app,
    pc,
    parent,
    name,
    center,
    size,
    yaw,
    material
) {
    const entity = new app.Entity(name);

    entity.addComponent("render", {
        type: "box"
    });

    entity.setLocalPosition(
        center[0],
        center[1],
        center[2]
    );

    entity.setLocalScale(
        size[0],
        size[1],
        size[2]
    );

    entity.setLocalEulerAngles(0, yaw, 0);

    entity.render.material = material;

    parent.addChild(entity);

    return entity;
}

function addChannelSegment(
    app,
    pc,
    parent,
    a,
    b,
    width,
    depth,
    yOffset,
    material,
    name
) {
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];

    const length = Math.hypot(dx, dz);

    if (length < 0.01) return null;

    const yaw = Math.atan2(dx, dz) * 180 / Math.PI;

    const center = [
        (a[0] + b[0]) * 0.5,
        (a[1] + b[1]) * 0.5 + yOffset,
        (a[2] + b[2]) * 0.5
    ];

    return addBox(
        app,
        pc,
        parent,
        name,
        center,
        [
            width,
            Math.max(0.025, depth),
            length
        ],
        yaw,
        material
    );
}

export function createRoadsideDrainage(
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

    const result = collectVerifiedDrainage(
        inputRecords,
        cfg
    );

    const root = new app.Entity("RoadsideDrainage");

    app.root.addChild(root);

    const materials = {
        concrete: materialFor(pc, [0.43, 0.44, 0.43]),
        dark: materialFor(pc, [0.12, 0.13, 0.13]),
        grate: materialFor(pc, [0.27, 0.29, 0.30])
    };

    const entities = [];

    let segmentCount = 0;

    for (let i = 0; i < result.records.length; i++) {
        const record = result.records[i];

        if (
            record.type === DRAINAGE_TYPES.CHANNEL ||
            record.type === DRAINAGE_TYPES.COVERED
        ) {
            const material =
                record.type === DRAINAGE_TYPES.CHANNEL
                    ? materials.concrete
                    : materials.dark;

            for (let j = 0; j < record.points.length - 1; j++) {
                const entity = addChannelSegment(
                    app,
                    pc,
                    root,
                    record.points[j],
                    record.points[j + 1],
                    record.width,
                    record.depth,
                    cfg.yOffset,
                    material,
                    `drain-${i}-${j}`
                );

                if (entity) {
                    entities.push(entity);
                    segmentCount++;
                }
            }
        } else {
            const material =
                record.type === DRAINAGE_TYPES.GRATE
                    ? materials.grate
                    : materials.concrete;

            const y = record.center[1] + cfg.yOffset;

            const entity = addBox(
                app,
                pc,
                root,
                `drain-structure-${i}`,
                [
                    record.center[0],
                    y,
                    record.center[2]
                ],
                [
                    record.width,
                    0.035,
                    record.length
                ],
                record.yaw,
                material
            );

            entities.push(entity);

            if (record.type === DRAINAGE_TYPES.GRATE) {
                const bars = Math.max(
                    2,
                    Math.min(
                        8,
                        Math.floor(record.length / 0.12)
                    )
                );

                for (let b = 0; b < bars; b++) {
                    const offset =
                        -record.length * 0.5 +
                        (b + 0.5) * record.length / bars;

                    const rad = record.yaw * Math.PI / 180;

                    const bx =
                        record.center[0] +
                        Math.sin(rad) * offset;

                    const bz =
                        record.center[2] +
                        Math.cos(rad) * offset;

                    const bar = addBox(
                        app,
                        pc,
                        root,
                        `drain-grate-bar-${i}-${b}`,
                        [
                            bx,
                            y + 0.021,
                            bz
                        ],
                        [
                            record.width * 0.92,
                            0.012,
                            0.018
                        ],
                        record.yaw + 90,
                        materials.dark
                    );

                    entities.push(bar);
                }
            }
        }
    }

    let enabled = true;

    return {
        root,
        entities,

        stats: {
            acceptedRecords: result.records.length,
            renderedEntities: entities.length,
            channelSegments: segmentCount,
            estimatedRecords: result.records.filter(
                record => record.estimated
            ).length,
            rejectedRecords: result.rejected.length,
            truncated: !!result.truncated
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

            for (const material of Object.values(materials)) {
                material.destroy();
            }

            root.destroy();
        }
    };
}

export function summarizeDrainage(records, options = {}) {
    const result = collectVerifiedDrainage(
        records,
        options
    );

    const counts = Object.fromEntries(
        Object.values(DRAINAGE_TYPES).map(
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

export function runDrainageTests() {
    const verified = {
        verified: true,
        evidenceRef: "survey:drainage-test"
    };

    const sample = [
        {
            ...verified,
            type: "drainage_channel",
            points: [
                [0, 0, 0],
                [0, 0, 4]
            ],
            width: 0.3,
            depth: 0.15
        },
        {
            ...verified,
            type: "covered_drain",
            points: [
                [1, 0, 0],
                [1, 0, 4]
            ]
        },
        {
            ...verified,
            type: "catch_basin",
            center: [2, 0, 2],
            width: 0.5,
            length: 0.5
        },
        {
            ...verified,
            type: "drain_grate",
            center: [3, 0, 2],
            width: 0.35,
            length: 0.8
        },
        {
            type: "drainage_channel",
            points: [
                [0, 0, 0],
                [1, 0, 0]
            ],
            estimated: true
        }
    ];

    const standard = collectVerifiedDrainage(sample);

    const optIn = collectVerifiedDrainage(
        sample,
        { showEstimated: true }
    );

    const noEvidence = collectVerifiedDrainage([
        {
            verified: true,
            type: "catch_basin",
            center: [0, 0, 0]
        }
    ]);

    return {
        passed:
            standard.records.length === 4 &&
            optIn.records.length === 5 &&
            noEvidence.records.length === 0,

        checks: {
            verifiedTypesAccepted: standard.records.length === 4,
            estimatedDefaultOff: standard.records.length === 4,
            estimatedOptIn: optIn.records.length === 5,
            evidenceRequired: noEvidence.records.length === 0
        }
    };
}

export default createRoadsideDrainage;
