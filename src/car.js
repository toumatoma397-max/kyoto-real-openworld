// GT-R運転物理＋バイク⇔GT-R乗り換え状態機械。
// 車両物理の実体は car-physics.js（ChatGPT作成、統合時に調整）。
// ここは公開APIの中継と乗り換え状態機械だけを持つ。
// heading: 度、0=北(-Z)、左旋回で増加。steer入力: 左=+1、右=-1（バイクと同一）。
import { createCarPhysics, CAR, maxSteerDeg } from './car-physics.js?v=gtrphysics1';

export { createCarPhysics, CAR, maxSteerDeg };

// ---- 乗り換え状態機械（純粋ロジック。main側の表示・入力と分離してテスト可能に） ----
// mode: 'bike' | 'car'。bikePark / carPark は {x,z,y,heading}。
export function createRideSwitch(bikePark, carPark) {
  const st = {
    mode: 'bike',
    bikePark: { ...bikePark },
    carPark: { ...carPark },
  };
  return {
    state: st,
    // バイクで車に近づいたか（ボタン表示条件）
    nearCar(x, z) {
      return st.mode === 'bike'
        && Math.hypot(x - st.carPark.x, z - st.carPark.z) <= CAR.boardRadius;
    },
    // 乗る: 現在のバイク位置を駐車位置として保存し、車の駐車状態を返す
    board(bikePose) {
      if (st.mode !== 'bike') return null;
      st.bikePark = { ...bikePose };
      st.mode = 'car';
      return { ...st.carPark };
    },
    // 降りる: 停車中のみ。車の現在位置を駐車位置として保存し、バイク駐車状態を返す
    alight(carPose, speed) {
      if (st.mode !== 'car' || Math.abs(speed) > CAR.alightMaxSpeed) return null;
      st.carPark = { ...carPose };
      st.mode = 'bike';
      return { ...st.bikePark };
    },
  };
}
