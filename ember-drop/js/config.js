export const WORLD_SIZE = 280;
export const HALF_WORLD = WORLD_SIZE / 2;
export const MAX_PLAYERS = 20;
export const PLAYER_MAX_HP = 200;
export const PLAYER_MAX_ARMOR = 100;
export const PLAYER_RADIUS = 0.55;
export const PLAYER_HEIGHT = 1.82;
export const CROUCH_HEIGHT = 1.24;
export const GRAVITY = 26;
export const WATER_LEVEL = -0.35;

export const ULSOOR_LAKE = { cx: 66, cz: -66, rx: 38, rz: 28 };

export const SKINS = [
  { id: 'urban', name: 'Urban Ops', primary: '#3d4552', secondary: '#1c2026', accent: '#d97706', visor: '#0a0f18' },
  { id: 'olive', name: 'Ranger', primary: '#4b5a3c', secondary: '#262b20', accent: '#c2a878', visor: '#0d120b' },
  { id: 'sand', name: 'Desert', primary: '#a68b64', secondary: '#3a3126', accent: '#e5d3b3', visor: '#1c1813' },
  { id: 'blackops', name: 'Ghost', primary: '#1e242e', secondary: '#0d1016', accent: '#38bdf8', visor: '#05080d' },
  { id: 'metro', name: 'Metro Guard', primary: '#5b2d7a', secondary: '#1f1626', accent: '#22c55e', visor: '#0d0912' },
  { id: 'crimson', name: 'Strike', primary: '#8f2626', secondary: '#201516', accent: '#f59e0b', visor: '#120809' },
  { id: 'navy', name: 'MARCOS', primary: '#243c5a', secondary: '#101824', accent: '#94a3b8', visor: '#060c14' },
  { id: 'ember', name: 'Apex', primary: '#b45309', secondary: '#1f1a17', accent: '#fde047', visor: '#0c0a08' },
];

export const WEAPONS = {
  pistol: {
    id: 'pistol',
    name: 'G18',
    type: 'pistol',
    rarity: '#94a3b8',
    damage: 22,
    headshotMult: 2.0,
    fireRate: 5.6,
    magSize: 15,
    reserveStart: 60,
    reloadTime: 1.25,
    spread: 0.02,
    adsSpread: 0.009,
    range: 75,
    pellets: 1,
    auto: true,
    recoil: 0.007,
    adsFov: 56,
    color: 0x2a2f36,
  },
  smg: {
    id: 'smg',
    name: 'MP40',
    type: 'smg',
    rarity: '#38bdf8',
    damage: 24,
    headshotMult: 2.1,
    fireRate: 11.5,
    magSize: 28,
    reserveStart: 96,
    reloadTime: 1.55,
    spread: 0.032,
    adsSpread: 0.014,
    range: 68,
    pellets: 1,
    auto: true,
    recoil: 0.006,
    adsFov: 52,
    color: 0x262c34,
  },
  ar: {
    id: 'ar',
    name: 'M4A1',
    type: 'ar',
    rarity: '#ffbf3f',
    damage: 32,
    headshotMult: 2.25,
    fireRate: 7.9,
    magSize: 30,
    reserveStart: 120,
    reloadTime: 1.85,
    spread: 0.021,
    adsSpread: 0.006,
    range: 140,
    pellets: 1,
    auto: true,
    recoil: 0.01,
    adsFov: 44,
    color: 0x2b2d2f,
  },
  shotgun: {
    id: 'shotgun',
    name: 'M1887',
    type: 'shotgun',
    rarity: '#ff6b35',
    damage: 19,
    headshotMult: 1.85,
    fireRate: 1.5,
    magSize: 6,
    reserveStart: 24,
    reloadTime: 2.0,
    spread: 0.072,
    adsSpread: 0.048,
    range: 36,
    pellets: 7,
    auto: false,
    recoil: 0.036,
    adsFov: 56,
    color: 0x3b2a20,
  },
  sniper: {
    id: 'sniper',
    name: 'AWM',
    type: 'sniper',
    rarity: '#e879f9',
    damage: 122,
    headshotMult: 2.5,
    fireRate: 0.85,
    magSize: 5,
    reserveStart: 20,
    reloadTime: 2.35,
    spread: 0.038,
    adsSpread: 0.001,
    range: 240,
    pellets: 1,
    auto: false,
    recoil: 0.042,
    adsFov: 17,
    scoped: true,
    color: 0x3b4938,
  },
};

// Iconic Real-World Bengaluru POIs in true geographic orientation
export const POIS = [
  { name: 'VIDHANA SOUDHA', x: 0, z: -48, radius: 34 },
  { name: 'CUBBON PARK', x: 0, z: 8, radius: 30 },
  { name: 'MG ROAD', x: 64, z: 6, radius: 26 },
  { name: 'UB CITY', x: -56, z: 42, radius: 26 },
  { name: 'ULSOOR LAKE', x: 66, z: -66, radius: 34 },
  { name: 'ELECTRONIC CITY', x: 62, z: 72, radius: 28 },
  { name: 'KR MARKET', x: -64, z: -36, radius: 28 },
];

export const ZONE_PHASES = [
  { wait: 30, shrink: 24, targetRadius: 96, dps: 2 },
  { wait: 22, shrink: 22, targetRadius: 62, dps: 5 },
  { wait: 18, shrink: 20, targetRadius: 34, dps: 9 },
  { wait: 14, shrink: 16, targetRadius: 14, dps: 15 },
  { wait: 10, shrink: 14, targetRadius: 0, dps: 26 },
];

export const BOT_NAMES = [
  'DARSHAN_BLR', 'KORAMANGALA', 'INDIRANAGAR', 'SILKBOARD', 'MARCO_BLR',
  'VIPER_KA01', 'METRO_PRO', 'NAMMA_X', 'WHITEFIELD', 'JAYANAGAR',
  'MALLESHWARAM', 'HEBBAL_99', 'TITAN_BLR', 'SHADOW_KA', 'APEX_GHOST',
  'PHOENIX_080', 'STORM_KA03', 'RYZEN_BLR', 'FALCON_X', 'SPECTRE',
];
