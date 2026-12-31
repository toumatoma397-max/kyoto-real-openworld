// 出典クレジット一覧 (garage1、透摩指示「クレジットみたいなので
// 使った出典元の表示ってまとめれる？」)。設定画面の「クレジット」に
// まとめて表示する。最下部の常時表示は短い1行に整理し、CC BY表記は維持。
// 車両の個別出典は vehicles.js の VEHICLE_CREDITS を main.js で合流する。

export const CREDIT_GROUPS = [
  {
    title: '地図・地形・建物',
    lines: [
      '© OpenStreetMap contributors（ODbL）',
      '標高: GSJシームレス標高タイル（京都府・林野庁、CC BY）',
      '標高: 国土地理院 標高タイル',
      '建物高さ一部: Project PLATEAU（国土交通省）京都市LOD1',
      '道路脇: 電柱・信号・街灯・樹木・柵はOSM実位置（先斗町周辺はPLATEAU都市設備も）',
      '地面の色分けはOSM土地利用、遠景地形は国土地理院標高タイル',
      'その他高さ・外観は推定（駅舎・馬像・鐘を含む）',
      '道路標示・枕木・レールは道路/線路形状から生成',
    ],
  },
  {
    title: '人物・木',
    lines: [
      '人物: "Street Runner" by vinish.dev（CC BY 4.0）',
      'NPC: Microsoft Rocketbox（MIT）／Mint Realistic Male（CC0）／"Cool Man" by ardhanaputra（CC BY 4.0）',
      'NPC: Vinish Casual People／People／Premium Casual by vinish.dev（CC BY 4.0）',
      '近距離の木: KYOTO TREE FINAL v8（ChatGPT生成）',
    ],
  },
  {
    title: 'ライブラリ・通信',
    lines: [
      'PlayCanvas Engine（MIT）',
      '通信: Trystero（MIT）',
      'earcut（ISC）',
    ],
  },
];

// 最下部の常時表示 (短縮版)。詳細は設定画面のクレジット一覧へ。
export const CREDIT_LINE = '© OpenStreetMap contributors／3Dモデル各作者（CC BY 4.0）'; // walkstick1: 最小表記（一覧は設定内）
