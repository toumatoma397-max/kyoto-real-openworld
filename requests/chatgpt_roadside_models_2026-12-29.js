// ChatGPT「PlayCanvasゲーム作成」作成の道路脇モデルコード（2026-12-29受領）
// 分担：ChatGPT=モデル生成コード、Muse=実データ調査・統合・検証・GitHub反映。
// 注意（統合時の接続修正が必要な点、モデルの形はChatGPT版を尊重する）：
// - beam() は既存実装では配列 [x,y,z] 引数（このコードはオブジェクト形式）
// - p.h は地面高ではなく高さタグ。地面高は world.tri(x,z) で取得する gy を使う
// - getMesh(kind) は存在しない。既存は get(x,z) が区画チャンクを返し c[kind] へ追加する
// - code 9001/9002 は提案値。データ側はカーブミラー=6 を使用中
// - 三角形数は概算（ミラー約100〜160、自販機約40〜80）。実測して記録する

// =====================================
// Curve Mirror
// =====================================

// 鏡面の円形ポリゴンを作る
function addMirrorFace(m, cx, cy, cz, fx, fz, radius) {
    const segments = 12;

    // 鏡面の右方向
    const rx = fz;
    const rz = -fx;

    const centerIndex = m.positions.length / 3;

    function addVertex(x, y, z, u, v) {
        m.positions.push(x, y, z);
        m.normals.push(fx, 0, fz);
        m.uvs.push(u, v);
    }

    addVertex(cx, cy, cz, 0.5, 0.5);

    for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        const x = cx + rx * Math.cos(a) * radius;
        const y = cy + Math.sin(a) * radius;
        const z = cz + rz * Math.cos(a) * radius;

        addVertex(
            x, y, z,
            0.5 + Math.cos(a) * 0.5,
            0.5 + Math.sin(a) * 0.5
        );
    }

    for (let i = 0; i < segments; i++) {
        const a = centerIndex;
        const b = centerIndex + 1 + i;
        const c = centerIndex + 1 + ((i + 1) % segments);

        // 表面の向きを統一
        m.indices.push(a, b, c);
    }
}

function buildCurveMirror(p, getMesh, nearestRoadSeg, addCircle) {
    const road = nearestRoadSeg(p.x, p.z);

    if (!road || !Number.isFinite(road.d) ||
        !Number.isFinite(road.px) ||
        !Number.isFinite(road.pz)) {
        return false;
    }

    const vx = road.px - p.x;
    const vz = road.pz - p.z;
    const len = Math.hypot(vx, vz);

    // 道路側が特定できない場合は推測して置かない
    if (len < 0.25 || len > 15) return false;

    const fx = vx / len;
    const fz = vz / len;

    const frame = getMesh("mirrorFrame");
    const face = getMesh("mirrorFace");
    const sign = getMesh("mirrorSupport");

    const gy = p.h;

    // 支柱
    prism(
        sign,
        p.x, p.z,
        gy - 0.2,
        gy + 2.65,
        0.055, 0.045,
        8, 0
    );

    // 鏡の中心
    const cx = p.x + fx * 0.12;
    const cz = p.z + fz * 0.12;
    const cy = gy + 3.0;

    // 支柱から鏡までの支持アーム
    beam(
        sign,
        { x: p.x, y: gy + 2.55, z: p.z },
        { x: cx, y: cy, z: cz },
        0.045
    );

    // 鏡の右方向
    const rx = fz;
    const rz = -fx;

    const radius = 0.40;
    const segments = 12;
    const rim = [];

    // 橙色の円形フレーム
    for (let i = 0; i < segments; i++) {
        const a = i / segments * Math.PI * 2;

        rim.push({
            x: cx + rx * Math.cos(a) * radius,
            y: cy + Math.sin(a) * radius,
            z: cz + rz * Math.cos(a) * radius
        });
    }

    for (let i = 0; i < segments; i++) {
        beam(
            frame,
            rim[i],
            rim[(i + 1) % segments],
            0.065
        );
    }

    // 鏡面
    addMirrorFace(
        face,
        cx + fx * 0.025,
        cy,
        cz + fz * 0.025,
        fx, fz,
        0.32
    );

    // 支柱のみ衝突判定
    addCircle(p.x, p.z, 0.12, "mirror");

    return true;
}

// =====================================
// Vending Machine
// =====================================

function buildVendingMachine(p, getMesh, nearestRoadSeg, addCircle) {
    const road = nearestRoadSeg(p.x, p.z);

    if (!road ||
        !Number.isFinite(road.px) ||
        !Number.isFinite(road.pz)) {
        return false;
    }

    // 最寄り道路への方向を正面とする
    const vx = road.px - p.x;
    const vz = road.pz - p.z;
    const len = Math.hypot(vx, vz);

    // 向きが判断できない場合は配置しない
    if (len < 0.25 || len > 15) return false;

    const fx = vx / len;
    const fz = vz / len;

    // ローカル+Zを道路方向へ向ける
    const yaw = Math.atan2(fx, fz);

    const body = getMesh("vending");
    const light = getMesh("lamp");

    const gy = p.h;

    // 本体中心
    const cx = p.x;
    const cz = p.z;
    const cy = gy + 0.925;

    // 本体
    box(
        body,
        cx, cy, cz,
        1.0, 1.85, 0.80,
        yaw
    );

    // 前面の商品表示窓
    // 道路方向へ少しだけ出す
    const front = 0.415;

    box(
        light,
        cx + fx * front,
        gy + 1.28,
        cz + fz * front,
        0.78, 0.82, 0.025,
        yaw
    );

    // 上部の照明・表示部分
    box(
        light,
        cx + fx * front,
        gy + 1.73,
        cz + fz * front,
        0.82, 0.13, 0.025,
        yaw
    );

    // 取り出し口（本体色で表現）
    box(
        body,
        cx + fx * front,
        gy + 0.30,
        cz + fz * front,
        0.36, 0.18, 0.025,
        yaw
    );

    // 硬貨・ボタン周辺の表示
    box(
        light,
        cx + fx * front,
        gy + 0.88,
        cz + fz * front,
        0.12, 0.18, 0.025,
        yaw
    );

    // 本体の衝突判定
    addCircle(p.x, p.z, 0.52, "vending");

    return true;
}

// 素材提案：
// mirrorFrame 橙色枠 RGB 0.95, 0.30, 0.045
// mirrorFace 鏡面 0.72, 0.78, 0.82（反射シェーダーなしの銀色表現）
// mirrorSupport 支柱・支持アーム（既存pole素材推奨）
// vending 本体 0.12, 0.20, 0.27、metalness 0.25〜0.4
// lamp 商品窓・照明（既存淡黄・発光素材）
