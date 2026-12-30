/**
 * Roadside Guardrails Module
 * Version: 1.0.0
 *
 * Visual-only guardrail / safety-barrier renderer.
 * Does not create collision, alter road geometry, or affect vehicle physics.
 *
 * Coordinates: X east+, Y up+, Z south+, units: metres.
 * Requires verified:true and evidenceRef. Estimated data is OFF by default.
 */

export const ROADSIDE_GUARDRAILS_VERSION = "1.0.0";

export const GUARDRAIL_TYPES = Object.freeze({
    W_BEAM: "w_beam",
    TUBE: "tube_barrier",
    PEDESTRIAN: "pedestrian_rail",
    CONCRETE: "concrete_barrier"
});

const DEFAULTS = Object.freeze({
    showEstimated: false,
    maxRecords: 6000,
    maxPointsPerRecord: 256,
    postSpacing: 2.0,
    postWidth: 0.075,
    postDepth: 0.075,
    railHeight: 0.62,
    railThickness: 0.055,
    maxHeight: 2.0,
    maxSegmentLength: 18,
    yOffset: 0.015
});

function finite(v) {
    return Number.isFinite(Number(v));
}

function point3(v) {
    if (Array.isArray(v) && v.length >= 3 &&
        v.slice(0, 3).every(finite)) {
        return [
            Number(v[0]),
            Number(v[1]),
            Number(v[2])
        ];
    }

    if (v && finite(v.x) && finite(v.y) && finite(v.z)) {
        return [
            Number(v.x),
            Number(v.y),
            Number(v.z)
        ];
    }

    return null;
}

function normalize(record, cfg) {
    if (!record || typeof record !== "object" ||
        !Object.values(GUARDRAIL_TYPES).includes(record.type)) {
        return null;
    }

    const estimated =
        record.estimated === true ||
        record.verified === false;

    if (estimated && !cfg.showEstimated) {
        return null;
    }

    if (!estimated && (
        record.verified !== true ||
        typeof record.evidenceRef !== "string" ||
        !record.evidenceRef.trim()
    )) {
        return null;
    }

    if (!Array.isArray(record.points) ||
        record.points.length < 2 ||
        record.points.length > cfg.maxPointsPerRecord) {
        return null;
    }

    const points = [];

    for (const raw of record.points) {
        const p = point3(raw);

        if (!p) return null;

        const prev = points[points.length - 1];

        if (
            !prev ||
            Math.hypot(
                p[0] - prev[0],
                p[1] - prev[1],
                p[2] - prev[2]
            ) > 0.01
        ) {
            points.push(p);
        }
    }

    if (points.length < 2) return null;

    const height = finite(record.height)
        ? Number(record.height)
        : cfg.railHeight;

    const spacing = finite(record.postSpacing)
        ? Number(record.postSpacing)
        : cfg.postSpacing;

    if (
        height <= 0 ||
        height > cfg.maxHeight ||
        spacing < 0.5 ||
        spacing > 6
    ) {
        return null;
    }

    return {
        type: record.type,
        points,
        height,
        postSpacing: spacing,
        estimated,
        evidenceRef: record.evidenceRef || null,
        railCount: finite(record.railCount)
            ? Math.max(
                1,
                Math.min(4, Math.floor(Number(record.railCount)))
            )
            : 1
    };
}

export function collectVerifiedGuardrails(records, options = {}) {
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
        const r = normalize(records[i], cfg);

        if (r) {
            accepted.push(r);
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

function makeMaterial(pc, color, metalness = 0) {
    const m = new pc.StandardMaterial();

    m.diffuse = new pc.Color(
        color[0],
        color[1],
        color[2]
    );

    m.metalness = metalness;
    m.roughness = metalness > 0 ? 0.48 : 0.86;
    m.useLighting = true;
    m.cull = pc.CULLFACE_NONE;

    m.update();

    return m;
}

function addBox(
    app,
    parent,
    name,
    center,
    scale,
    yaw,
    material
) {
    const e = new app.Entity(name);

    e.addComponent("render", {
        type: "box"
    });

    e.setLocalPosition(
        center[0],
        center[1],
        center[2]
    );

    e.setLocalScale(
        scale[0],
        scale[1],
        scale[2]
    );

    e.setLocalEulerAngles(0, yaw, 0);

    e.render.material = material;

    parent.addChild(e);

    return e;
}

function addRail(
    app,
    parent,
    name,
    a,
    b,
    y,
    thickness,
    material
) {
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];

    const length = Math.hypot(dx, dz);

    if (length < 0.02) return null;

    const yaw =
        Math.atan2(dx, dz) * 180 / Math.PI;

    return addBox(
        app,
        parent,
        name,
        [
            (a[0] + b[0]) * 0.5,
            (a[1] + b[1]) * 0.5 + y,
            (a[2] + b[2]) * 0.5
        ],
        [
            thickness,
            thickness,
            length
        ],
        yaw,
        material
    );
}

function buildRecord(
    app,
    parent,
    record,
    index,
    cfg,
    materials
) {
    const created = [];

    const postMaterial =
        record.type === GUARDRAIL_TYPES.CONCRETE
            ? materials.concrete
            : materials.metal;

    const railMaterial =
        record.type === GUARDRAIL_TYPES.CONCRETE
            ? materials.concrete
            : materials.rail;

    let totalLength = 0;
    const lengths = [];

    for (
        let i = 0;
        i < record.points.length - 1;
        i++
    ) {
        const a = record.points[i];
        const b = record.points[i + 1];

        const length = Math.hypot(
            b[0] - a[0],
            b[2] - a[2]
        );

        lengths.push(length);
        totalLength += length;
    }

    if (totalLength < 0.05) {
        return created;
    }

    let distanceToNextPost = 0;
    let globalDistance = 0;
    let postIndex = 0;

    for (
        let s = 0;
        s < record.points.length - 1;
        s++
    ) {
        const a = record.points[s];
        const b = record.points[s + 1];

        const dx = b[0] - a[0];
        const dz = b[2] - a[2];

        const length = lengths[s];

        if (length > cfg.maxSegmentLength) {
            globalDistance += length;
            distanceToNextPost = 0;
            continue;
        }

        // Place posts along the polyline at regular intervals.
        if (
            s === 0 ||
            distanceToNextPost <= 0.0001
        ) {
            const post = addBox(
                app,
                parent,
                `guardrail-post-${index}-${postIndex++}`,
                [
                    a[0],
                    a[1] +
                        cfg.yOffset +
                        record.height * 0.5,
                    a[2]
                ],
                [
                    cfg.postWidth,
                    record.height,
                    cfg.postDepth
                ],
                0,
                postMaterial
            );

            created.push(post);

            distanceToNextPost = record.postSpacing;
        }

        while (distanceToNextPost < length) {
            const t = distanceToNextPost / length;

            const p = [
                a[0] + dx * t,
                a[1] + (b[1] - a[1]) * t,
                a[2] + dz * t
            ];

            created.push(
                addBox(
                    app,
                    parent,
                    `guardrail-post-${index}-${postIndex++}`,
                    [
                        p[0],
                        p[1] +
                            cfg.yOffset +
                            record.height * 0.5,
                        p[2]
                    ],
                    [
                        cfg.postWidth,
                        record.height,
                        cfg.postDepth
                    ],
                    0,
                    postMaterial
                )
            );

            distanceToNextPost += record.postSpacing;
        }

        distanceToNextPost -= length;

        if (record.type === GUARDRAIL_TYPES.CONCRETE) {
            const entity = addRail(
                app,
                parent,
                `guardrail-concrete-${index}-${s}`,
                a,
                b,
                cfg.yOffset + record.height * 0.5,
                Math.max(0.18, record.height),
                railMaterial
            );

            if (entity) created.push(entity);

        } else {
            const count =
                record.type === GUARDRAIL_TYPES.PEDESTRIAN
                    ? record.railCount
                    : 1;

            for (let r = 0; r < count; r++) {
                const fraction =
                    count === 1
                        ? 0.82
                        : 0.25 +
                          (0.65 * r / Math.max(1, count - 1));

                const entity = addRail(
                    app,
                    parent,
                    `guardrail-rail-${index}-${s}-${r}`,
                    a,
                    b,
                    cfg.yOffset +
                        record.height * fraction,
                    cfg.railThickness,
                    railMaterial
                );

                if (entity) created.push(entity);
            }
        }

        globalDistance += length;
    }

    const last =
        record.points[record.points.length - 1];

    created.push(
        addBox(
            app,
            parent,
            `guardrail-end-post-${index}`,
            [
                last[0],
                last[1] +
                    cfg.yOffset +
                    record.height * 0.5,
                last[2]
            ],
            [
                cfg.postWidth,
                record.height,
                cfg.postDepth
            ],
            0,
            postMaterial
        )
    );

    return created;
}

export function createRoadsideGuardrails(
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

    const cfg = {
        ...DEFAULTS,
        ...options
    };

    const collected =
        collectVerifiedGuardrails(inputRecords, cfg);

    const root = new app.Entity(
        "RoadsideGuardrails"
    );

    app.root.addChild(root);

    const materials = {
        metal: makeMaterial(
            pc,
            [0.36, 0.38, 0.39],
            0.65
        ),

        rail: makeMaterial(
            pc,
            [0.48, 0.50, 0.51],
            0.55
        ),

        concrete: makeMaterial(
            pc,
            [0.48, 0.49, 0.47],
            0
        )
    };

    const entities = [];

    for (
        let i = 0;
        i < collected.records.length;
        i++
    ) {
        entities.push(
            ...buildRecord(
                app,
                root,
                collected.records[i],
                i,
                cfg,
                materials
            )
        );
    }

    let enabled = true;

    return {
        root,
        entities,

        stats: {
            acceptedRecords: collected.records.length,
            renderedEntities: entities.length,
            estimatedRecords:
                collected.records.filter(
                    r => r.estimated
                ).length,
            rejectedRecords: collected.rejected.length,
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

            for (const material of Object.values(materials)) {
                material.destroy();
            }

            root.destroy();
        }
    };
}

export function summarizeGuardrails(
    records,
    options = {}
) {
    const result =
        collectVerifiedGuardrails(records, options);

    const counts = Object.fromEntries(
        Object.values(GUARDRAIL_TYPES).map(
            type => [type, 0]
        )
    );

    for (const r of result.records) {
        counts[r.type]++;
    }

    return {
        total: result.records.length,
        counts,

        estimated:
            result.records.filter(
                r => r.estimated
            ).length,

        rejected: result.rejected.length,
        truncated: !!result.truncated
    };
}

export function runGuardrailTests() {
    const proof = {
        verified: true,
        evidenceRef: "survey:guardrail-test"
    };

    const sample = [
        {
            ...proof,
            type: "w_beam",
            points: [
                [0, 0, 0],
                [0, 0, 8]
            ]
        },

        {
            ...proof,
            type: "tube_barrier",
            points: [
                [2, 0, 0],
                [2, 0, 6]
            ],
            height: 0.8
        },

        {
            ...proof,
            type: "pedestrian_rail",
            points: [
                [4, 0, 0],
                [4, 0, 5]
            ],
            railCount: 3
        },

        {
            ...proof,
            type: "concrete_barrier",
            points: [
                [6, 0, 0],
                [6, 0, 4]
            ],
            height: 0.7
        },

        {
            type: "w_beam",
            points: [
                [8, 0, 0],
                [8, 0, 4]
            ],
            estimated: true
        }
    ];

    const normal =
        collectVerifiedGuardrails(sample);

    const optIn =
        collectVerifiedGuardrails(
            sample,
            { showEstimated: true }
        );

    const noProof =
        collectVerifiedGuardrails([
            {
                verified: true,
                type: "w_beam",
                points: [
                    [0, 0, 0],
                    [1, 0, 0]
                ]
            }
        ]);

    return {
        passed:
            normal.records.length === 4 &&
            optIn.records.length === 5 &&
            noProof.records.length === 0,

        checks: {
            verifiedAccepted:
                normal.records.length === 4,

            estimatedOffByDefault:
                normal.records.length === 4,

            estimatedOptIn:
                optIn.records.length === 5,

            evidenceRequired:
                noProof.records.length === 0
        }
    };
}

export default createRoadsideGuardrails;