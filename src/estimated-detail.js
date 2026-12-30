// 推定配置モジュール群（ChatGPT制作8モジュールのうち実データが無いもの）の配線。
// 電柱・縁石・側溝・ガードレール・路面パッチ・建物ファサード推定窓・道路標示は
// OSMに実位置データが無い（docs/CITY_DETAIL_DATA_2026-12-30.md）。
// 透摩の推定配置許可は未確認のため既定OFF。設定パネル「推定配置」でONにした
// ときだけ、実道路中心線から規則生成する（位置は推定として分離・明記）。
// 各モジュールの collect* で検証を通したレコードだけを描画側へ渡す。
// 道路標示は既存 roadside.js の生成（左側通行・左半分）と重複させず、
// ここでは左車線符号の検証レコードのみ作る（描画は既存が担当）。
import { collectVerifiedRoadMarkings } from './road-markings.js?v=citymod1';
import { collectVerifiedUtilityPoles } from './utility-poles.js?v=citymod1';
import { collectVerifiedFacadeDetails } from './building-facade-detail.js?v=citymod1';
import { collectVerifiedStreetSurfaceDetails } from './street-surface-detail.js?v=citymod1';
import { collectVerifiedDrainage } from './roadside-drainage.js?v=citymod1';
import { collectVerifiedCurbs } from './roadside-curbs.js?v=citymod1';
import { collectVerifiedGuardrails } from './roadside-guardrails.js?v=citymod1';

export const ESTIMATED_EVIDENCE = 'estimated: generated from real road centreline (no OSM position data)';

// 停止線レコード（左側通行チェック用）。進入方向 (tx,tz) の左ベクトルは
// (tz,-tx)。停止線中心は交差点中心から進入側へ戻り、左半分へ寄せる。
export function stopLineRecord(cx, cz, tx, tz, roadWidth, dist) {
  const lx = tz, lz = -tx; // 左ベクトル
  return {
    id: `est-stop-${Math.round(cx)},${Math.round(cz)}`,
    type: 'stop_line',
    x: cx - tx * dist + lx * roadWidth / 4,
    z: cz - tz * dist + lz * roadWidth / 4,
    headingDeg: Math.atan2(lx, lz) * 180 / Math.PI, // 長軸は車線と直交
    width: 0.42,
    length: roadWidth / 2 - 0.4,
    verified: true,
    estimated: true,
    evidenceRef: ESTIMATED_EVIDENCE,
  };
}

// 実道路ライン群から推定レコードを生成する。inWin(x,z) で窓内判定、
// groundY(x,z) で地表高さ。戻り値は検証済みレコードと件数。
export function buildEstimatedRecords(world, inWin, groundY) {
  const poles = [], wires = [], curbs = [], drainage = [], guardrails = [],
    patches = [], markings = [];
  let poleSeq = 0;
  for (const l of world.lines) {
    if (l.kind !== 'road' || l.passage || l.tunnel || l.bridge) continue;
    // 電柱: 幅7m以上の道路の片側（左側）に40m間隔。電線は隣接柱間。
    if (l.w >= 7) {
      let acc = 13, prevPole = null;
      for (let k = 1; k < l.p.length; k++) {
        const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k];
        const segLen = Math.hypot(bx - ax, bz - az);
        if (segLen < 0.01) continue;
        const dx = (bx - ax) / segLen, dz = (bz - az) / segLen;
        const lx = dz, lz = -dx; // 進行方向の左
        for (let s = 40 - acc; s <= segLen; s += 40) {
          const t = s / segLen;
          const x = ax + (bx - ax) * t + lx * (l.w / 2 + 0.7);
          const z = az + (bz - az) * t + lz * (l.w / 2 + 0.7);
          if (!inWin(x, z, 0)) { prevPole = null; continue; }
          const id = `est-pole-${poleSeq++}`;
          poles.push({
            id, x, z, y: groundY(x, z), height: 9.5, radius: 0.14,
            directionDeg: Math.atan2(dx, dz) * 180 / Math.PI,
            verified: true, estimated: true, evidenceRef: ESTIMATED_EVIDENCE,
            crossArms: [{ heightAboveGround: 8.9, length: 1.8,
              directionDeg: Math.atan2(lx, lz) * 180 / Math.PI }],
          });
          if (prevPole) wires.push({
            id: `est-wire-${id}`, fromPoleId: prevPole, toPoleId: id,
            startOffset: [0, 8.9, 0], endOffset: [0, 8.9, 0],
            sag: 0.5, radius: 0.02,
            verified: true, estimated: true, evidenceRef: ESTIMATED_EVIDENCE,
          });
          prevPole = id;
        }
        acc = (acc + segLen) % 40;
      }
    }
    // 縁石・側溝・ガードレール: 幹線の両端ライン。ガードレールは幹線のみ。
    if (l.w >= 9.5) {
      for (const side of [1, -1]) {
        const pts = [], gpts = [];
        for (let k = 0; k < l.p.length; k++) {
          const a = l.p[Math.max(0, k - 1)], b = l.p[Math.min(l.p.length - 1, k + 1)];
          const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
          const px = -dz / len * side, pz = dx / len * side;
          const x = l.p[k][0] + px * (l.w / 2 + 0.1), z = l.p[k][1] + pz * (l.w / 2 + 0.1);
          if (inWin(x, z, 30)) pts.push([x, groundY(x, z), z]);
          const gx = l.p[k][0] + px * (l.w / 2 + 1.9), gz = l.p[k][1] + pz * (l.w / 2 + 1.9);
          if (inWin(gx, gz, 30)) gpts.push([gx, groundY(gx, gz), gz]);
        }
        if (pts.length >= 2) {
          curbs.push({ type: 'curb', points: pts, height: 0.14, width: 0.18,
            verified: true, estimated: true, evidenceRef: ESTIMATED_EVIDENCE });
          drainage.push({ type: 'covered_drain', points: pts, width: 0.3, depth: 0.1,
            verified: true, estimated: true, evidenceRef: ESTIMATED_EVIDENCE });
        }
        if (gpts.length >= 2) guardrails.push({ type: 'w_beam', points: gpts,
          height: 0.65, postSpacing: 4,
          verified: true, estimated: true, evidenceRef: ESTIMATED_EVIDENCE });
      }
    }
    // 路面パッチ: 幹線の中心付近に90m間隔の補修跡（推定）
    if (l.w >= 9.5) {
      let acc = 31;
      for (let k = 1; k < l.p.length; k++) {
        const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k];
        const segLen = Math.hypot(bx - ax, bz - az);
        if (segLen < 0.01) continue;
        const dx = (bx - ax) / segLen, dz = (bz - az) / segLen;
        for (let s = 90 - acc; s <= segLen; s += 90) {
          const t = s / segLen;
          const cx = ax + (bx - ax) * t - dz * l.w / 5;
          const cz = az + (bz - az) * t + dx * l.w / 5;
          if (!inWin(cx, cz, 0)) continue;
          const y = groundY(cx, cz) + 0.14;
          const hw = 1.1, hl = 1.8;
          patches.push({ type: 'surface_patch', estimated: true,
            evidenceRef: ESTIMATED_EVIDENCE,
            polygon: [
              [cx - dx * hl - -dz * hw, y, cz - dz * hl - dx * hw],
              [cx + dx * hl - -dz * hw, y, cz + dz * hl - dx * hw],
              [cx + dx * hl + -dz * hw, y, cz + dz * hl + dx * hw],
              [cx - dx * hl + -dz * hw, y, cz - dz * hl + dx * hw],
            ] });
        }
        acc = (acc + segLen) % 90;
      }
    }
  }
  // 道路標示の検証レコード（描画は既存生成が担当、重複描画しない）
  markings.push(stopLineRecord(0, 0, 0, -1, 7, 8)); // 北向き進入の符号確認用
  const opts = { showEstimated: true };
  const poleCol = collectVerifiedUtilityPoles(poles, wires, opts);
  const curbCol = collectVerifiedCurbs(curbs, opts);
  const drainCol = collectVerifiedDrainage(drainage, opts);
  const guardCol = collectVerifiedGuardrails(guardrails, opts);
  const patchCol = collectVerifiedStreetSurfaceDetails(patches, opts);
  const markCol = collectVerifiedRoadMarkings(markings);
  // ファサード推定窓は既存citydetail（外壁テクスチャ窓・バルコニー）と
  // 重複するため描画せず、検証口のみ用意する（置換判断は実機比較後）。
  const facadeCol = collectVerifiedFacadeDetails([], opts);
  return {
    poles: poleCol.acceptedPoles, wires: poleCol.acceptedWires,
    curbs: curbCol.records, drainage: drainCol.records,
    guardrails: guardCol.records, patches: patchCol.records,
    markings: markCol.accepted || markCol.records || [],
    facadeAccepted: facadeCol.accepted.length,
    counts: {
      poles: poleCol.acceptedPoles.length, wires: poleCol.acceptedWires.length,
      curbs: curbCol.records.length, drainage: drainCol.records.length,
      guardrails: guardCol.records.length, patches: patchCol.records.length,
      markings: (markCol.accepted || markCol.records || []).length,
    },
  };
}
