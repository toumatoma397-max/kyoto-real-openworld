// 京都探索スポット一覧 (Phase 6)。実在名所・スポットの発見対象。
// 座標はすべて既存の実位置データから取った代表点 (ゲーム座標
// x=東+, z=南+, 原点=亀岡駅南口、単位m):
//   source 'landmarks'  … docs/LANDMARKS_RESEARCH_2026-12-30.md
//                         (OSM主要建物の代表点、EPSG:6674変換済み)
//   source 'stations'   … src/stations.js (OSM駅位置・公開駅座標)
//   source 'facilities' … data/facilities/ (OSM明示タグ施設の代表点。
//                         寺社の駐車場・駅・社務所等の点を含むため、
//                         発見半径を広めに取り代表点のずれを吸収する)
//   source 'garage'     … src/garage.js の実在駐車場中心
// 発見半径 radius [m] と格 tier (S/A/B/C、Phase 7報酬の格付け) は
// ゲーム上の推定。スポット追加はこの表へ1行足すだけでよい
// (id はセーブに残るため変更・再利用しない)。
//
// 形式: [id, 名前, region, category, x, z, radius, tier, source, hint]
const ROWS = [
  // ---- 亀岡市 ----
  ['kameoka-station', '亀岡駅', 'kameoka', 'station', 0, 8, 80, 'C', 'stations', '探索の出発点'],
  ['sanga-stadium', 'サンガスタジアム', 'kameoka', 'landmark', 232, -99, 200, 'A', 'landmarks', '亀岡駅の北'],
  ['my-garage', 'ワールドタワー駐車場（マイガレージ）', 'kameoka', 'facility', 25, 102, 70, 'C', 'garage', '亀岡駅南'],
  ['kameoka-cityhall', '亀岡市役所', 'kameoka', 'facility', -788, 304, 90, 'C', 'facilities', '亀岡の中心部'],
  ['galleria-kameoka', 'ガレリアかめおか', 'kameoka', 'facility', -1432, 194, 100, 'C', 'facilities', '亀岡駅の西'],
  ['kameoka-library', '亀岡市立図書館', 'kameoka', 'facility', -364, 278, 70, 'C', 'facilities', '亀岡駅の西'],
  ['anaoji', '穴太寺', 'kameoka', 'temple', -3039, 1143, 140, 'B', 'facilities', '亀岡の南西'],
  ['kuas-kameoka', '京都先端科学大学 亀岡キャンパス', 'kameoka', 'facility', -2734, 2526, 180, 'C', 'facilities', '亀岡の南'],
  ['namikawa-station', '並河駅', 'kameoka', 'station', -2482, -1788, 70, 'C', 'facilities', '亀岡駅の北西'],
  ['chiyokawa-station', '千代川駅', 'kameoka', 'station', -3101, -3601, 70, 'C', 'stations', '亀岡の北'],
  ['mabori-station', '馬堀駅', 'kameoka', 'station', 1820, 636, 70, 'C', 'stations', '亀岡駅の東'],
  ['torokko-kameoka', 'トロッコ亀岡駅', 'kameoka', 'station', 2229, 350, 90, 'B', 'stations', '保津川のほとり'],
  ['hozukyo-station', '保津峡駅', 'kameoka', 'nature', 5162, -746, 120, 'B', 'stations', '渓谷の中の駅'],

  // ---- 京都市 ----
  ['togetsukyo', '嵐山 渡月橋', 'kyoto', 'bridge', 8706, 407, 140, 'S', 'landmarks', '桂川にかかる橋'],
  ['tenryuji', '天龍寺', 'kyoto', 'temple', 8412, 164, 140, 'A', 'facilities', '嵐山'],
  ['daikakuji', '大覚寺', 'kyoto', 'temple', 8738, -1161, 150, 'A', 'facilities', '嵯峨野の北'],
  ['saga-arashiyama', '嵯峨嵐山駅', 'kyoto', 'station', 9031, -244, 80, 'B', 'stations', '嵐山の玄関'],
  ['torokko-saga', 'トロッコ嵯峨駅', 'kyoto', 'station', 8979, -225, 70, 'C', 'stations', '嵯峨野'],
  ['fukuda-museum', '福田美術館', 'kyoto', 'facility', 8562, 304, 80, 'C', 'facilities', '渡月橋の近く'],
  ['matsuo-taisha', '松尾大社', 'kyoto', 'shrine', 9658, 1802, 130, 'B', 'stations', '桂川の西岸'],
  ['katsura-station', '阪急桂駅', 'kyoto', 'station', 11022, 4123, 80, 'C', 'stations', '京都の南西'],
  ['nishikyogoku', '阪急西京極駅', 'kyoto', 'station', 12405, 2680, 80, 'C', 'stations', '西京極'],
  ['ninnaji', '仁和寺', 'kyoto', 'temple', 12211, -1340, 150, 'A', 'facilities', '御室'],
  ['ryoanji', '龍安寺', 'kyoto', 'temple', 12674, -1247, 140, 'A', 'facilities', '衣笠の西'],
  ['kinkakuji', '金閣寺（鹿苑寺）', 'kyoto', 'temple', 13340, -2535, 150, 'S', 'landmarks', '金色の舎利殿'],
  ['ritsumeikan', '立命館大学 衣笠キャンパス前', 'kyoto', 'facility', 12922, -1242, 110, 'C', 'facilities', '衣笠'],
  ['kitano-tenmangu', '北野天満宮', 'kyoto', 'shrine', 14018, -1560, 150, 'A', 'facilities', '北野'],
  ['bukkyo-univ', '佛教大学', 'kyoto', 'facility', 14145, -2930, 130, 'C', 'facilities', '紫野'],
  ['nijo-castle', '二条城', 'kyoto', 'landmark', 15272, 355, 280, 'S', 'landmarks', '徳川の城'],
  ['kyoto-aquarium', '京都水族館', 'kyoto', 'facility', 15080, 3233, 120, 'B', 'facilities', '梅小路'],
  ['umekoji', '梅小路京都西駅', 'kyoto', 'station', 14672, 3141, 80, 'C', 'stations', '梅小路'],
  ['toji', '東寺 五重塔', 'kyoto', 'temple', 15173, 4086, 160, 'A', 'landmarks', '木造の塔'],
  ['kyoto-tower', '京都タワー', 'kyoto', 'landmark', 16143, 3236, 120, 'A', 'landmarks', '京都駅前'],
  ['kyoto-station', '京都駅', 'kyoto', 'station', 16075, 3492, 220, 'A', 'landmarks', '京都の玄関'],
  ['doshisha', '同志社大学', 'kyoto', 'facility', 16218, -1861, 130, 'C', 'facilities', '今出川'],
  ['kyoto-cityhall', '京都市役所', 'kyoto', 'facility', 16958, 566, 100, 'C', 'facilities', '河原町御池'],
  ['pontocho', '先斗町', 'kyoto', 'landmark', 17212, 1001, 110, 'B', 'facilities', '鴨川沿いの路地'],
  ['shijo-kawaramachi', '四条河原町', 'kyoto', 'landmark', 17005, 1441, 110, 'B', 'stations', '京都の繁華街'],
  ['gion', '祇園四条', 'kyoto', 'landmark', 17317, 1417, 110, 'B', 'stations', '鴨川の東'],
  ['sanjo-ohashi', '三条大橋', 'kyoto', 'bridge', 17442, 964, 110, 'B', 'facilities', '鴨川にかかる橋'],
  ['kenninji', '建仁寺', 'kyoto', 'temple', 17523, 1737, 130, 'B', 'facilities', '祇園'],
  ['kodaiji', '高台寺', 'kyoto', 'temple', 18099, 1900, 130, 'B', 'facilities', '東山'],
  ['chionin', '知恩院', 'kyoto', 'temple', 18147, 1276, 150, 'B', 'facilities', '東山'],
  ['kiyomizudera', '清水寺', 'kyoto', 'temple', 18487, 2434, 170, 'S', 'landmarks', '清水の舞台'],
  ['heian-jingu', '平安神宮', 'kyoto', 'shrine', 18258, 27, 200, 'S', 'landmarks', '朱色の大極殿'],
  ['okazaki-park', '岡崎公園', 'kyoto', 'nature', 18325, 336, 160, 'B', 'facilities', '平安神宮の近く'],
  ['nanzenji', '南禅寺', 'kyoto', 'temple', 19186, 609, 160, 'A', 'landmarks', '三門と水路閣'],
  ['ginkakuji', '銀閣寺（慈照寺）', 'kyoto', 'temple', 19686, -1081, 150, 'S', 'landmarks', '東山の北'],
  ['kyoto-univ', '京都大学', 'kyoto', 'facility', 18022, -742, 160, 'B', 'facilities', '吉田'],
  ['kamigamo', '上賀茂神社', 'kyoto', 'shrine', 15440, -4892, 160, 'A', 'facilities', '賀茂川の上流'],
  ['kyoto-sangyo', '京都産業大学', 'kyoto', 'facility', 16386, -6494, 180, 'C', 'facilities', '上賀茂の北'],
  ['kokusai-kaikan', '京都国際会館', 'kyoto', 'facility', 18524, -5121, 150, 'B', 'stations', '宝ヶ池の近く'],
  ['takaragaike', '宝ヶ池駅', 'kyoto', 'station', 19173, -4591, 90, 'B', 'facilities', '洛北'],
  ['yase-hieizanguchi', '八瀬比叡山口駅', 'kyoto', 'station', 20645, -5374, 90, 'C', 'stations', '比叡山の麓'],
  ['hieizan-cho', '比叡山頂', 'kyoto', 'nature', 22405, -5279, 200, 'B', 'facilities', '京都と滋賀の境'],
  ['sanzenin', '大原 三千院', 'kyoto', 'temple', 22703, -11091, 160, 'A', 'facilities', '大原の里'],
  ['kuramadera', '鞍馬寺', 'kyoto', 'temple', 17176, -11230, 160, 'A', 'facilities', '鞍馬山'],
  ['kibune', '貴船', 'kyoto', 'nature', 16581, -11841, 160, 'B', 'facilities', '貴船川沿い'],
  ['kurama-onsen', 'くらま温泉', 'kyoto', 'nature', 17747, -11370, 110, 'C', 'facilities', '鞍馬'],
  ['keihoku-michinoeki', '道の駅ウッディー京北', 'kyoto', 'roadside', 4694, -15491, 110, 'B', 'facilities', '京北'],
  ['tofukuji', '東福寺駅', 'kyoto', 'station', 17121, 3961, 90, 'B', 'stations', '東山の南'],
  ['sennyuji', '泉涌寺', 'kyoto', 'temple', 17237, 3778, 140, 'C', 'facilities', '東山の南'],
  ['fushimi-inari', '伏見稲荷大社', 'kyoto', 'shrine', 17354, 5504, 170, 'S', 'landmarks', '千本鳥居'],
  ['momoyama', '桃山御陵前', 'kyoto', 'station', 16695, 9239, 90, 'C', 'facilities', '伏見桃山'],
  ['yamashina', '山科駅', 'kyoto', 'station', 21417, 2717, 90, 'C', 'stations', '京都の東'],
  ['daigoji', '醍醐寺', 'kyoto', 'temple', 21584, 7124, 170, 'A', 'facilities', '醍醐'],

  // ---- 南丹市 ----
  ['yagi-station', '八木駅', 'nantan', 'station', -4571, -5888, 80, 'C', 'stations', '南丹の南'],
  ['yagi-branch', '南丹市役所 八木支所', 'nantan', 'facility', -4540, -6025, 90, 'C', 'facilities', '八木'],
  ['yoshitomi-station', '吉富駅', 'nantan', 'station', -7613, -8447, 80, 'C', 'stations', '園部の南'],
  ['sonobe-station', '園部駅', 'nantan', 'station', -9005, -9609, 90, 'B', 'stations', '南丹の中心'],
  ['nantan-cityhall', '南丹市役所', 'nantan', 'facility', -10197, -10167, 110, 'C', 'facilities', '園部'],
  ['shinkoetsu-michinoeki', '道の駅 京都新光悦村', 'nantan', 'roadside', -9071, -11988, 110, 'B', 'facilities', '園部の北'],
  ['funaoka-station', '船岡駅', 'nantan', 'station', -8179, -13067, 80, 'C', 'stations', '園部の北'],
  ['hiyoshi-station', '日吉駅', 'nantan', 'station', -7145, -16298, 90, 'B', 'stations', '日吉'],
  ['hiyoshi-branch', '南丹市 日吉支所', 'nantan', 'facility', -7281, -16456, 90, 'C', 'facilities', '日吉'],
  ['goma-station', '胡麻駅', 'nantan', 'station', -10128, -19928, 80, 'C', 'stations', '日吉の北'],
  ['ruri-onsen', 'るり渓温泉', 'nantan', 'nature', -16807, -1944, 160, 'A', 'facilities', '亀岡の西の山あい'],
  ['miyama-kayabuki', '美山 かやぶきの里', 'nantan', 'landmark', 3817, -32837, 200, 'A', 'facilities', '美山の里'],

  // ---- 京丹波町 ----
  ['ajimu-michinoeki', '道の駅 京丹波 味夢の里', 'kyotanba', 'roadside', -15060, -15565, 120, 'B', 'facilities', '京丹波の南'],
  ['kyotanba-townhall', '京丹波町役場', 'kyotanba', 'facility', -14426, -16502, 100, 'C', 'facilities', '須知'],
  ['mizuho-branch', '京丹波町 瑞穂支所', 'kyotanba', 'facility', -18856, -18058, 100, 'C', 'facilities', '瑞穂'],
  ['shitsumi', '質美', 'kyotanba', 'landmark', -17415, -21385, 130, 'C', 'facilities', '瑞穂の北'],
  ['shimoyama-station', '下山駅', 'kyotanba', 'station', -14463, -21841, 80, 'C', 'stations', '京丹波の北'],
  ['wachi-station', '和知駅', 'kyotanba', 'station', -16585, -27255, 90, 'B', 'stations', '和知'],
  ['wachi-michinoeki', '道の駅 和', 'kyotanba', 'roadside', -16694, -28264, 110, 'B', 'facilities', '和知の南'],
  ['anseri-station', '安栖里駅', 'kyotanba', 'station', -17844, -27811, 80, 'C', 'stations', '由良川沿い'],
  ['tateki-station', '立木駅', 'kyotanba', 'station', -22158, -28740, 90, 'B', 'stations', 'マップの北西端'],
];

export const SPOT_REGIONS = {
  kameoka: '亀岡市', kyoto: '京都市', nantan: '南丹市', kyotanba: '京丹波町',
};
export const SPOT_CATEGORIES = {
  landmark: '名所', temple: '寺院', shrine: '神社', bridge: '橋',
  station: '駅', nature: '自然・温泉', facility: '施設', roadside: '道の駅',
};

export const SPOTS = ROWS.map(([id, name, region, category, x, z, radius,
  tier, source, hint]) => ({ id, name, region, category, x, z, radius,
  tier, source, hint }));
export const SPOT_BY_ID = new Map(SPOTS.map((s) => [s.id, s]));
export const spotById = (id) => SPOT_BY_ID.get(id) || null;
export const spotsInRegion = (region) => SPOTS.filter((s) => s.region === region);
