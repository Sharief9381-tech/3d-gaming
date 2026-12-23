import { latLonToWorld } from './geo.js';

export const WORLD_SIZE = 780;
export const HALF_WORLD = WORLD_SIZE / 2;
export const MAX_PLAYERS = 20;
export const PLAYER_MAX_HP = 200;
export const PLAYER_MAX_ARMOR = 100;
export const PLAYER_RADIUS = 0.55;
export const PLAYER_HEIGHT = 1.82;
export const CROUCH_HEIGHT = 1.24;
export const GRAVITY = 26;
export const WATER_LEVEL = -0.5;

// Centralized scalability knobs (tune map size, room capacity & network budgets in one place)
export const SCALE_CONFIG = {
  spatialCellSize: 32,
  maxRoomPlayers: MAX_PLAYERS,
  poseSendInterval: 0.065,     // ~15 Hz per client (only when moving/changing state)
  poseHeartbeatInterval: 0.45, // keepalive when standing still
  hostSnapInterval: 0.067,     // ~15 Hz batched O(N) state broadcast instead of O(N^2) relays
  maxDamagePerHit: 400,        // basic anti-tamper clamp on relayed hit packets
  lootCullDistMobile: 115,
  lootCullDistDesktop: 175,
  remoteAnimNearDistSq: 8100,  // 90m^2 full-rate anim
  particlePoolMobile: 24,
  particlePoolDesktop: 56,
  tracerPoolMobile: 16,
  tracerPoolDesktop: 32,
  soloBotCountMobile: 11,      // 12 total (player + 11 pro bots) for smooth mobile FPS
  soloBotCountDesktop: 19,     // 20 total (player + 19 pro bots) full battle royale lobby
};

export const SKINS = [
  { id: 'bhai', name: 'BHAI', model: 'human', primary: '#4a2212', secondary: '#1c0c06', accent: '#d4af37', visor: '#7a1814' },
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
    damage: 28,
    headshotMult: 2.0,
    fireRate: 5.6,
    magSize: 15,
    reserveStart: 60,
    reloadTime: 1.25,
    spread: 0.02,
    adsSpread: 0.009,
    range: 90,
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
    damage: 28,
    headshotMult: 2.1,
    fireRate: 11.5,
    magSize: 28,
    reserveStart: 96,
    reloadTime: 1.55,
    spread: 0.032,
    adsSpread: 0.014,
    range: 80,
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
    damage: 38,
    headshotMult: 2.25,
    fireRate: 7.9,
    magSize: 30,
    reserveStart: 120,
    reloadTime: 1.85,
    spread: 0.021,
    adsSpread: 0.006,
    range: 170,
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
    damage: 23,
    headshotMult: 1.85,
    fireRate: 1.5,
    magSize: 6,
    reserveStart: 24,
    reloadTime: 2.0,
    spread: 0.072,
    adsSpread: 0.048,
    range: 42,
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
    damage: 150,
    headshotMult: 2.5,
    fireRate: 0.85,
    magSize: 5,
    reserveStart: 20,
    reloadTime: 2.35,
    spread: 0.038,
    adsSpread: 0.001,
    range: 320,
    pellets: 1,
    auto: false,
    recoil: 0.042,
    adsFov: 16,
    scoped: true,
    color: 0x3b4938,
  },
};

// EXACT REAL-WORLD GPS COORDINATES of Central Bengaluru landmarks!
export const LANDMARKS = [
  { id: 'vidhana', name: 'VIDHANA SOUDHA', lat: 12.9796, lon: 77.5906, radius: 58 },
  { id: 'highcourt', name: 'HIGH COURT', lat: 12.9779, lon: 77.5926, radius: 42 },
  { id: 'chinnaswamy', name: 'CHINNASWAMY STADIUM', lat: 12.9788, lon: 77.5996, radius: 56 },
  { id: 'cubbon', name: 'CUBBON PARK', lat: 12.9764, lon: 77.5929, radius: 58 },
  { id: 'ubcity', name: 'UB CITY', lat: 12.9718, lon: 77.5958, radius: 46 },
  { id: 'mgmetro', name: 'MG ROAD METRO', lat: 12.9755, lon: 77.6068, radius: 44 },
  { id: 'brigade', name: 'BRIGADE ROAD', lat: 12.9733, lon: 77.6066, radius: 42 },
];

export const POIS = LANDMARKS.map((lm) => {
  const p = latLonToWorld(lm.lat, lm.lon);
  return { ...lm, x: p.x, z: p.z };
});

export const ZONE_PHASES = [
  { wait: 32, shrink: 28, targetRadius: 245, dps: 2 },
  { wait: 24, shrink: 26, targetRadius: 150, dps: 5 },
  { wait: 20, shrink: 24, targetRadius: 82, dps: 9 },
  { wait: 16, shrink: 20, targetRadius: 34, dps: 15 },
  { wait: 12, shrink: 18, targetRadius: 0, dps: 26 },
];

export const BOT_NAMES = [
  'DARSHAN_BLR', 'KORAMANGALA', 'INDIRANAGAR', 'SILKBOARD', 'MARCO_BLR',
  'VIPER_KA01', 'METRO_PRO', 'NAMMA_X', 'WHITEFIELD', 'JAYANAGAR',
  'MALLESHWARAM', 'HEBBAL_99', 'TITAN_BLR', 'SHADOW_KA', 'APEX_GHOST',
  'PHOENIX_080', 'STORM_KA03', 'RYZEN_BLR', 'FALCON_X', 'SPECTRE',
];