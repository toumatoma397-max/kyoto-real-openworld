// 現在地名表示: ゲーム座標(EPSG:6674原点=亀岡駅南口) <-> 緯度経度変換と
// OpenStreetMap Nominatim 逆ジオコーディング。
// 公開Nominatimの利用条件に合わせ、1回/5秒以下・120m以上動いた時だけ問い合わせ、
// 結果は約100m格子でキャッシュする（同じ場所を繰り返し聞かない）。
const ORIGIN_LAT = 35.0162453, ORIGIN_LON = 135.5823578;
const E0 = -38114.560, N0 = -109056.878;
// EPSG:6674 transverse Mercator (GRS80, lat0=36, lon0=136, k0=0.9999)
const A = 6378137.0, F = 1 / 298.257222101, E2 = F * (2 - F);
const LAT0 = 36 * Math.PI / 180, LON0 = 136 * Math.PI / 180, K0 = 0.9999;

function merid(phi) {
  const e4 = E2 ** 2, e6 = E2 ** 3;
  return A * ((1 - E2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi
    - (3 * E2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * phi)
    + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * phi)
    - (35 * e6 / 3072) * Math.sin(6 * phi));
}
function fwd(lat, lon) {
  const phi = lat * Math.PI / 180, lam = lon * Math.PI / 180;
  const ep2 = E2 / (1 - E2);
  const n = A / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
  const t = Math.tan(phi) ** 2, c = ep2 * Math.cos(phi) ** 2;
  const a = (lam - LON0) * Math.cos(phi);
  const x = K0 * n * (a + (1 - t + c) * a ** 3 / 6
    + (5 - 18 * t + t * t + 72 * c - 58 * ep2) * a ** 5 / 120);
  const y = K0 * (merid(phi) - merid(LAT0) + n * Math.tan(phi) *
    (a * a / 2 + (5 - t + 9 * c + 4 * c * c) * a ** 4 / 24
      + (61 - 58 * t + t * t + 600 * c - 330 * ep2) * a ** 6 / 720));
  return [x, y];
}
export function latLonToXz(lat, lon) {
  const [e, n] = fwd(lat, lon);
  return { x: e - E0, z: -(n - N0) };
}
export function xzToLatLon(x, z) {
  const ex = E0 + x, ny = N0 - z;
  let lat = ORIGIN_LAT, lon = ORIGIN_LON;
  for (let i = 0; i < 8; i++) {
    const [cx, cy] = fwd(lat, lon);
    const dx = ex - cx, dy = ny - cy;
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) break;
    lat += dy / 111000;
    lon += dx / (111000 * Math.cos(lat * Math.PI / 180));
  }
  return { lat, lon };
}

// Nominatim address -> 「亀岡市 余部町」「京都市下京区 東塩小路町」形式
export function formatPlace(data) {
  const a = data?.address || {};
  const city = a.city || a.town || a.village || a.county || '';
  const ward = a.city_district || a.ward || a.borough || '';
  const local = a.quarter || a.neighbourhood || a.suburb || a.hamlet || a.village || '';
  const parts = [];
  if (city) parts.push(city + (ward && ward !== city ? ward : ''));
  else if (ward) parts.push(ward);
  if (local && local !== city && local !== ward) parts.push(local);
  if (!parts.length && a.road) parts.push(a.road);
  if (!parts.length && data?.name) parts.push(data.name);
  return parts.join(' ') || null;
}

export function createPlaceLookup({ fetchFn, storage, now = () => Date.now() } = {}) {
  const doFetch = fetchFn || ((url) => fetch(url));
  const store = storage !== undefined ? storage
    : (typeof localStorage !== 'undefined' ? localStorage : null);
  const mem = new Map();
  let lastAt = -Infinity, lastX = null, lastZ = null, pending = false, failUntil = 0;

  const keyFor = (lat, lon) => `place:${lat.toFixed(3)},${lon.toFixed(3)}`;
  function cached(key) {
    if (mem.has(key)) return mem.get(key);
    try {
      const v = store?.getItem(key);
      if (v) { mem.set(key, v); return v; }
    } catch { /* private mode等では無視 */ }
    return null;
  }
  function save(key, value) {
    mem.set(key, value);
    try { store?.setItem(key, value); } catch { /* 容量超過等は無視 */ }
  }

  // 問い合わせが必要なら地名(またはPromise)を返し、不要ならnull。
  // 呼び出し側は返った地名を表示し続ける（常時表示）。
  function update(x, z, onPlace) {
    if (pending) return null;
    const moved = lastX === null ? Infinity : Math.hypot(x - lastX, z - lastZ);
    if (moved < 120) return null;
    const { lat, lon } = xzToLatLon(x, z);
    const key = keyFor(lat, lon);
    const hit = cached(key);
    if (hit) { lastX = x; lastZ = z; onPlace(hit); return hit; }
    const t = now();
    if (t - lastAt < 5000 || t < failUntil) return null;
    lastAt = t; lastX = x; lastZ = z; pending = true;
    const url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2'
      + `&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&zoom=16&addressdetails=1&accept-language=ja`;
    doFetch(url)
      .then((res) => { if (!res.ok) throw new Error(String(res.status)); return res.json(); })
      .then((data) => {
        const name = formatPlace(data);
        if (name) { save(key, name); onPlace(name); }
      })
      .catch(() => { failUntil = now() + 30000; lastX = null; lastZ = null; })
      .finally(() => { pending = false; });
    return null;
  }
  return { update };
}
