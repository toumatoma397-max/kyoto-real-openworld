/**
 * src/utility-poles.js
 * KYOTO REAL OPEN WORLD
 * PlayCanvas Engine 2.7.4 / WebGL2
 *
 * Renders only explicitly verified utility-pole records and explicitly
 * surveyed wire spans. It does not generate roadside pole positions.
 *
 * Coordinate convention: X east+, Y up+, Z south+, metres.
 * Project origin: Kameoka Station south-exit T-junction centre.
 *
 * Pole record:
 * {
 *   id: "survey-pole-001",
 *   x: 10, z: 20, y: 0,
 *   height: 9.0,
 *   radius: 0.12,
 *   directionDeg: -1,
 *   verified: true,
 *   evidenceRef: "survey/photo reference",
 *   estimatedDimensions: false
 * }
 *
 * Wire span record:
 * {
 *   id: "survey-wire-001",
 *   fromPoleId: "survey-pole-001",
 *   toPoleId: "survey-pole-002",
 *   startOffset: [0.2, 7.8, 0],
 *   endOffset: [0.2, 7.8, 0],
 *   sag: 0.25,
 *   radius: 0.012,
 *   verified: true,
 *   evidenceRef: "survey/photo reference"
 * }
 */

export const UTILITY_POLES_VERSION = "1.0.0";

const DEFAULTS = Object.freeze({
    surfaceOffset: 0.02,
    poleRadius: 0.12,
    crossArmRadius: 0.055,
    insulatorRadius: 0.045,
    wireRadius: 0.012,
    maxPoles: 500,
    maxWireSpans: 1000,
    maxVertices: 60000,
    showEstimated: false,
    castShadows: false,
    receiveShadows: false
});

const finite = (v) => typeof v === "number" && Number.isFinite(v);

function hasEvidence(record) {
    return record?.verified === true &&
        typeof record.evidenceRef === "string" &&
        record.evidenceRef.trim().length > 0;
}

function validatePole(pole) {
    const errors = [];
    if (!pole || typeof pole !== "object") return { valid: false, errors: ["not_object"] };
    if (!hasEvidence(pole)) errors.push("missing_verified_evidence");
    if (typeof pole.id !== "string" || !pole.id.trim()) errors.push("missing_id");
    if (!finite(pole.x)) errors.push("invalid_x");
    if (!finite(pole.z)) errors.push("invalid_z");
    if (pole.y !== undefined && !finite(pole.y)) errors.push("invalid_y");
    if (!finite(pole.height) || pole.height <= 0) errors.push("missing_verified_height");
    if (pole.radius !== undefined && (!finite(pole.radius) || pole.radius <= 0)) {
        errors.push("invalid_radius");
    }
    if (pole.directionDeg !== undefined && !finite(pole.directionDeg)) {
        errors.push("invalid_direction");
    }
    return { valid: errors.length === 0, errors };
}

function validateWire(wire) {
    const errors = [];
    if (!wire || typeof wire !== "object") return { valid: false, errors: ["not_object"] };
    if (!hasEvidence(wire)) errors.push("missing_verified_evidence");
    if (typeof wire.id !== "string" || !wire.id.trim()) errors.push("missing_id");
    if (typeof wire.fromPoleId !== "string" || !wire.fromPoleId.trim()) errors.push("missing_fromPoleId");
    if (typeof wire.toPoleId !== "string" || !wire.toPoleId.trim()) errors.push("missing_toPoleId");
    if (!Array.isArray(wire.startOffset) || wire.startOffset.length !== 3 ||
        wire.startOffset.some((v) => !finite(v))) errors.push("invalid_startOffset");
    if (!Array.isArray(wire.endOffset) || wire.endOffset.length !== 3 ||
        wire.endOffset.some((v) => !finite(v))) errors.push("invalid_endOffset");
    if (!finite(wire.sag) || wire.sag < 0) errors.push("missing_verified_sag");
    if (wire.radius !== undefined && (!finite(wire.radius) || wire.radius <= 0)) {
        errors.push("invalid_wire_radius");
    }
    return { valid: errors.length === 0, errors };
}

export function collectVerifiedUtilityPoles(poles = [], wires = [], options = {}) {
    const acceptedPoles = [];
    const acceptedWires = [];
    const rejectedPoles = [];
    const rejectedWires = [];

    for (const pole of poles) {
        const result = validatePole(pole);
        if (!result.valid) {
            rejectedPoles.push({ id: pole?.id || null, errors: result.errors });
        } else if (pole.estimated === true && options.showEstimated !== true) {
            rejectedPoles.push({ id: pole.id, errors: ["estimated_record_disabled"] });
        } else {
            acceptedPoles.push({ ...pole });
        }
    }

    const poleIds = new Set(acceptedPoles.map((p) => p.id));
    for (const wire of wires) {
        const result = validateWire(wire);
        if (!result.valid) {
            rejectedWires.push({ id: wire?.id || null, errors: result.errors });
            continue;
        }
        if (!poleIds.has(wire.fromPoleId) || !poleIds.has(wire.toPoleId)) {
            rejectedWires.push({ id: wire.id, errors: ["endpoint_pole_missing"] });
            continue;
        }
        if (wire.estimated === true && options.showEstimated !== true) {
            rejectedWires.push({ id: wire.id, errors: ["estimated_record_disabled"] });
            continue;
        }
        acceptedWires.push({ ...wire });
    }

    return { acceptedPoles, acceptedWires, rejectedPoles, rejectedWires };
}

function makeMaterial(pc, color, gloss = 12) {
    const m = new pc.StandardMaterial();
    m.diffuse.set(color[0], color[1], color[2]);
    m.useLighting = true;
    m.gloss = gloss;
    m.update();
    return m;
}

function resolveGroundY(pole, options) {
    if (finite(pole.y)) return pole.y;
    if (typeof options.getHeight === "function") {
        const y = options.getHeight(pole.x, pole.z);
        if (finite(y)) return y;
    }
    return null;
}

function addCylinder(app, pc, parent, name, material, position, radius, height, options) {
    const entity = new pc.Entity(name);
    entity.addComponent("render", { type: "cylinder" });
    entity.setLocalPosition(position.x, position.y, position.z);
    entity.setLocalScale(radius * 2, height, radius * 2);
    for (const mi of (entity.render?.meshInstances || [])) {
        mi.material = material;
        mi.castShadow = options.castShadows;
        mi.receiveShadow = options.receiveShadows;
    }
    entity.tags.add("utility-pole");
    parent.addChild(entity);
    return entity;
}

function addBox(app, pc, parent, name, material, position, scale, yaw, options) {
    const entity = new pc.Entity(name);
    entity.addComponent("render", { type: "box" });
    entity.setLocalPosition(position.x, position.y, position.z);
    entity.setLocalEulerAngles(0, yaw || 0, 0);
    entity.setLocalScale(scale.x, scale.y, scale.z);
    for (const mi of (entity.render?.meshInstances || [])) {
        mi.material = material;
        mi.castShadow = options.castShadows;
        mi.receiveShadow = options.receiveShadows;
    }
    entity.tags.add("utility-pole");
    parent.addChild(entity);
    return entity;
}

function addWireSegment(app, pc, parent, name, material, a, b, radius, options) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dy, dz);
    if (length <= 0.001) return null;

    const entity = new pc.Entity(name);
    entity.addComponent("render", { type: "cylinder" });
    entity.setLocalPosition(
        (a.x + b.x) / 2,
        (a.y + b.y) / 2,
        (a.z + b.z) / 2
    );

    const direction = new pc.Vec3(dx / length, dy / length, dz / length);
    const up = new pc.Vec3(0, 1, 0);
    const rotation = new pc.Quat();
    rotation.setFromDirections(up, direction);
    entity.setLocalRotation(rotation);
    entity.setLocalScale(radius * 2, length, radius * 2);

    for (const mi of (entity.render?.meshInstances || [])) {
        mi.material = material;
        mi.castShadow = options.castShadows;
        mi.receiveShadow = options.receiveShadows;
    }
    entity.tags.add("utility-wire");
    parent.addChild(entity);
    return entity;
}

export function createUtilityPoles(app, pc, poleRecords = [], wireRecords = [], userOptions = {}) {
    if (!app || !pc || !app.root) {
        throw new Error("createUtilityPoles requires app, pc and app.root");
    }

    const options = { ...DEFAULTS, ...userOptions };
    const parent = options.parent || app.root;
    const collection = collectVerifiedUtilityPoles(poleRecords, wireRecords, options);
    const poles = collection.acceptedPoles.slice(0, options.maxPoles);
    const wires = collection.acceptedWires.slice(0, options.maxWireSpans);

    const materials = {
        pole: makeMaterial(pc, [0.42, 0.43, 0.42]),
        arm: makeMaterial(pc, [0.28, 0.29, 0.28]),
        insulator: makeMaterial(pc, [0.18, 0.23, 0.28]),
        wire: makeMaterial(pc, [0.055, 0.06, 0.065], 4)
    };

    const entities = [];
    const skipped = [];
    const poleMap = new Map();

    for (const pole of poles) {
        const groundY = resolveGroundY(pole, options);
        if (groundY === null) {
            skipped.push({ id: pole.id, reason: "missing_ground_height" });
            continue;
        }

        const radius = pole.radius || options.poleRadius;
        const topY = groundY + pole.height;

        const poleEntity = addCylinder(
            app, pc, parent, `UtilityPole_${pole.id}`,
            materials.pole,
            { x: pole.x, y: groundY + pole.height / 2 + options.surfaceOffset, z: pole.z },
            radius, pole.height, options
        );

        entities.push(poleEntity);
        poleMap.set(pole.id, {
            x: pole.x, y: groundY, z: pole.z,
            height: pole.height, topY
        });

        // Cross-arm geometry is omitted unless explicit arm data is supplied.
        if (Array.isArray(pole.crossArms)) {
            for (let i = 0; i < pole.crossArms.length; i++) {
                const arm = pole.crossArms[i];

                if (!arm || !finite(arm.heightAboveGround) ||
                    !finite(arm.length) || !finite(arm.directionDeg)) {
                    skipped.push({
                        id: pole.id,
                        reason: "invalid_cross_arm_record",
                        index: i
                    });
                    continue;
                }

                const yaw = arm.directionDeg;
                const rad = yaw * Math.PI / 180;

                entities.push(addBox(
                    app, pc, parent, `UtilityPole_${pole.id}_arm_${i}`,
                    materials.arm,
                    {
                        x: pole.x,
                        y: groundY + arm.heightAboveGround,
                        z: pole.z
                    },
                    { x: 0.09, y: 0.09, z: arm.length },
                    yaw,
                    options
                ));

                if (arm.insulatorCount && Number.isInteger(arm.insulatorCount) &&
                    arm.insulatorCount > 0 && arm.insulatorSpacing &&
                    finite(arm.insulatorSpacing)) {
                    for (let j = 0; j < arm.insulatorCount; j++) {
                        const across =
                            (j - (arm.insulatorCount - 1) / 2) * arm.insulatorSpacing;

                        entities.push(addCylinder(
                            app, pc, parent,
                            `UtilityPole_${pole.id}_insulator_${i}_${j}`,
                            materials.insulator,
                            {
                                x: pole.x + Math.sin(rad) * across,
                                y: groundY + arm.heightAboveGround + 0.1,
                                z: pole.z + Math.cos(rad) * across
                            },
                            options.insulatorRadius, 0.2, options
                        ));
                    }
                }
            }
        }
    }

    for (const wire of wires) {
        const from = poleMap.get(wire.fromPoleId);
        const to = poleMap.get(wire.toPoleId);

        if (!from || !to) {
            skipped.push({ id: wire.id, reason: "pole_not_rendered" });
            continue;
        }

        const a = {
            x: from.x + wire.startOffset[0],
            y: from.y + wire.startOffset[1],
            z: from.z + wire.startOffset[2]
        };

        const b = {
            x: to.x + wire.endOffset[0],
            y: to.y + wire.endOffset[1],
            z: to.z + wire.endOffset[2]
        };

        const midpoint = {
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2 - wire.sag,
            z: (a.z + b.z) / 2
        };

        const radius = wire.radius || options.wireRadius;

        const first = addWireSegment(
            app, pc, parent, `UtilityWire_${wire.id}_a`,
            materials.wire, a, midpoint, radius, options
        );

        const second = addWireSegment(
            app, pc, parent, `UtilityWire_${wire.id}_b`,
            materials.wire, midpoint, b, radius, options
        );

        if (first) entities.push(first);
        if (second) entities.push(second);
    }

    let destroyed = false;

    return {
        version: UTILITY_POLES_VERSION,
        entities,
        acceptedPoleCount: poles.length,
        acceptedWireCount: wires.length,
        renderedEntityCount: entities.length,
        rejectedPoles: collection.rejectedPoles,
        rejectedWires: collection.rejectedWires,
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

export function summarizeUtilityPoles(result) {
    return {
        version: result?.version || UTILITY_POLES_VERSION,
        acceptedPoleCount: result?.acceptedPoleCount || 0,
        acceptedWireCount: result?.acceptedWireCount || 0,
        renderedEntityCount: result?.renderedEntityCount || 0,
        rejectedPoleCount: result?.rejectedPoles?.length || 0,
        rejectedWireCount: result?.rejectedWires?.length || 0,
        skippedCount: result?.skipped?.length || 0
    };
}

export function runUtilityPolesTests() {
    const pole = {
        id: "survey-pole-001",
        x: 1,
        z: 2,
        y: 0,
        height: 9,
        verified: true,
        evidenceRef: "survey photo 001"
    };

    const wire = {
        id: "survey-wire-001",
        fromPoleId: "survey-pole-001",
        toPoleId: "survey-pole-002",
        startOffset: [0, 7, 0],
        endOffset: [0, 7, 0],
        sag: 0.3,
        verified: true,
        evidenceRef: "survey photo 002"
    };

    const checks = [
        ["accepts_verified_pole", validatePole(pole).valid],
        ["rejects_pole_without_height", !validatePole({ ...pole, height: undefined }).valid],
        ["rejects_pole_without_evidence", !validatePole({ ...pole, evidenceRef: "" }).valid],
        ["accepts_verified_wire", validateWire(wire).valid],
        ["rejects_wire_without_sag", !validateWire({ ...wire, sag: undefined }).valid],
        ["rejects_wire_without_endpoint", !validateWire({ ...wire, toPoleId: "" }).valid]
    ];

    return {
        passed: checks.filter((entry) => entry[1]).length,
        total: checks.length,
        checks: checks.map(([name, passed]) => ({ name, passed }))
    };
}

export default createUtilityPoles;
