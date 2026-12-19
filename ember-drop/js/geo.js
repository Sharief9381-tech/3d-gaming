import * as THREE from 'three';

export const ORIGIN_LAT = 12.9762;
export const ORIGIN_LON = 77.5978;
export const MAP_SCALE = 0.34;
export const TILE_ZOOM = 16;

const METERS_PER_DEG_LAT = 111320;
const METERS_PER_DEG_LON = 111320 * Math.cos((ORIGIN_LAT * Math.PI) / 180);

export function latLonToWorld(lat, lon) {
  return { x: (lon - ORIGIN_LON) * METERS_PER_DEG_LON * MAP_SCALE, z: -(lat - ORIGIN_LAT) * METERS_PER_DEG_LAT * MAP_SCALE };
}
export function worldToLatLon(x, z) {
  return { lat: ORIGIN_LAT - z / MAP_SCALE / METERS_PER_DEG_LAT, lon: ORIGIN_LON + x / MAP_SCALE / METERS_PER_DEG_LON };
}
export function latLonToTile(lat, lon, zoom = TILE_ZOOM) {
  const n = Math.pow(2, zoom), latRad = (lat * Math.PI) / 180;
  return { x: Math.floor(((lon + 180) / 360) * n), y: Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n) };
}
export function tileBoundsLatLon(tx, ty, zoom = TILE_ZOOM) {
  const n = Math.pow(2, zoom);
  return {
    west: (tx / n) * 360 - 180, east: ((tx + 1) / n) * 360 - 180,
    north: (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI,
    south: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + 1)) / n))) * 180) / Math.PI,
  };
}
export function getSatelliteTileUrl(tx, ty, zoom = TILE_ZOOM) {
  return `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`;
}
export function getStreetTileUrl(tx, ty, zoom = TILE_ZOOM) {
  return `https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ty}/${tx}`;
}

export function loadRealMapTiles(scene, halfWorld, onStatus) {
  const centerTile = latLonToTile(ORIGIN_LAT, ORIGIN_LON, TILE_ZOOM), radius = 2;
  const satGroup = new THREE.Group(), streetGroup = new THREE.Group();
  satGroup.visible = true; streetGroup.visible = false;
  scene.add(satGroup, streetGroup);
  const loader = new THREE.TextureLoader(); loader.setCrossOrigin('anonymous');

  const satMinimapCanvas = document.createElement('canvas'); satMinimapCanvas.width = 512; satMinimapCanvas.height = 512;
  const satCtx = satMinimapCanvas.getContext('2d'); satCtx.fillStyle = '#2d3b2f'; satCtx.fillRect(0, 0, 512, 512);
  const streetMinimapCanvas = document.createElement('canvas'); streetMinimapCanvas.width = 512; streetMinimapCanvas.height = 512;
  const stCtx = streetMinimapCanvas.getContext('2d'); stCtx.fillStyle = '#ebe6dc'; stCtx.fillRect(0, 0, 512, 512);

  let loadedSat = 0, failedSat = 0, loadedStreet = 0;
  const total = (radius * 2 + 1) * (radius * 2 + 1);
  const worldToMM = (wx, wz) => ({ x: ((wx + halfWorld) / (halfWorld * 2)) * 512, y: ((wz + halfWorld) / (halfWorld * 2)) * 512 });
  const report = () => { if (loadedSat + failedSat === total) onStatus?.(loadedSat > 0 ? `REAL MAP · ${loadedSat}/${total} TILES` : 'TILE LOAD BLOCKED'); };

  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
    const tx = centerTile.x + dx, ty = centerTile.y + dy, b = tileBoundsLatLon(tx, ty, TILE_ZOOM);
    const nw = latLonToWorld(b.north, b.west), se = latLonToWorld(b.south, b.east);
    const w = Math.abs(se.x - nw.x), d = Math.abs(se.z - nw.z), cx = (nw.x + se.x) * 0.5, cz = (nw.z + se.z) * 0.5;

    const satGeo = new THREE.PlaneGeometry(w + 0.2, d + 0.2); satGeo.rotateX(-Math.PI / 2);
    const satMat = new THREE.MeshBasicMaterial({ color: 0x3b4d3e });
    const satMesh = new THREE.Mesh(satGeo, satMat); satMesh.position.set(cx, 0.02, cz); satGroup.add(satMesh);
    loader.load(getSatelliteTileUrl(tx, ty, TILE_ZOOM), (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; satMat.color.setHex(0xffffff); satMat.map = tex; satMat.needsUpdate = true;
      const p1 = worldToMM(nw.x, nw.z), p2 = worldToMM(se.x, se.z);
      if (tex.image) satCtx.drawImage(tex.image, p1.x, p1.y, p2.x - p1.x + 1, p2.y - p1.y + 1);
      loadedSat++; report();
    }, undefined, () => { failedSat++; report(); });

    const stGeo = new THREE.PlaneGeometry(w + 0.2, d + 0.2); stGeo.rotateX(-Math.PI / 2);
    const stMat = new THREE.MeshBasicMaterial({ color: 0xe6e2d8 });
    const stMesh = new THREE.Mesh(stGeo, stMat); stMesh.position.set(cx, 0.02, cz); streetGroup.add(stMesh);
    loader.load(getStreetTileUrl(tx, ty, TILE_ZOOM), (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; stMat.color.setHex(0xffffff); stMat.map = tex; stMat.needsUpdate = true;
      const p1 = worldToMM(nw.x, nw.z), p2 = worldToMM(se.x, se.z);
      if (tex.image) stCtx.drawImage(tex.image, p1.x, p1.y, p2.x - p1.x + 1, p2.y - p1.y + 1);
      loadedStreet++; if (loadedStreet === total && loadedSat === 0) onStatus?.('STREET MAP READY');
    }, undefined, () => {});
  }
  return { satGroup, streetGroup, satMinimapCanvas, streetMinimapCanvas };
}

export async function fetchBengaluruOSMData(halfWorld) {
  const nw = worldToLatLon(-halfWorld * 0.92, -halfWorld * 0.92);
  const se = worldToLatLon(halfWorld * 0.92, halfWorld * 0.92);
  const south = Math.min(nw.lat, se.lat).toFixed(5), north = Math.max(nw.lat, se.lat).toFixed(5);
  const west = Math.min(nw.lon, se.lon).toFixed(5), east = Math.max(nw.lon, se.lon).toFixed(5);
  const query = `[out:json][timeout:20];(way["building"](${south},${west},${north},${east});way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"](${south},${west},${north},${east}););out geom;`;
  for (const url of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try {
      const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 16000);
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: 'data=' + encodeURIComponent(query), signal: controller.signal });
      clearTimeout(timer); if (!res.ok) continue;
      const json = await res.json();
      if (json && Array.isArray(json.elements) && json.elements.length > 0) {
        const buildings = [], roads = [];
        for (const el of json.elements) { if (el.tags?.building) buildings.push(el); else if (el.tags?.highway) roads.push(el); }
        return { buildings, roads };
      }
    } catch {}
  }
  return { buildings: [], roads: [] };
}

export async function fetchBengaluruOSMBuildings(halfWorld) {
  return (await fetchBengaluruOSMData(halfWorld)).buildings;
}
