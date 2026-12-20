import * as THREE from 'three';

// Exact real-world center of Central Bengaluru (Vidhana Soudha, Cubbon Park, Chinnaswamy, UB City & MG Road)
export const ORIGIN_LAT = 12.9762;
export const ORIGIN_LON = 77.5978;
export const MAP_SCALE = 0.34;
export const TILE_ZOOM = 16;

const METERS_PER_DEG_LAT = 111320;
const METERS_PER_DEG_LON = 111320 * Math.cos((ORIGIN_LAT * Math.PI) / 180);

export function latLonToWorld(lat, lon) {
  const eastMeters = (lon - ORIGIN_LON) * METERS_PER_DEG_LON;
  const northMeters = (lat - ORIGIN_LAT) * METERS_PER_DEG_LAT;
  return {
    x: eastMeters * MAP_SCALE,
    z: -northMeters * MAP_SCALE,
  };
}

export function worldToLatLon(x, z) {
  const eastMeters = x / MAP_SCALE;
  const northMeters = -z / MAP_SCALE;
  return {
    lat: ORIGIN_LAT + northMeters / METERS_PER_DEG_LAT,
    lon: ORIGIN_LON + eastMeters / METERS_PER_DEG_LON,
  };
}

export function latLonToTile(lat, lon, zoom = TILE_ZOOM) {
  const n = Math.pow(2, zoom);
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x, y };
}

export function tileBoundsLatLon(tx, ty, zoom = TILE_ZOOM) {
  const n = Math.pow(2, zoom);
  const west = (tx / n) * 360 - 180;
  const east = ((tx + 1) / n) * 360 - 180;
  const north = (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  const south = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + 1)) / n))) * 180) / Math.PI;
  return { north, south, east, west };
}

// Both Esri endpoints are FREE, NO API key required, and support CORS (*) for WebGL!
export function getSatelliteTileUrl(tx, ty, zoom = TILE_ZOOM) {
  return `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`;
}

export function getStreetTileUrl(tx, ty, zoom = TILE_ZOOM) {
  return `https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ty}/${tx}`;
}

export function loadRealMapTiles(scene, halfWorld, onStatus, isMobile = false) {
  const centerTile = latLonToTile(ORIGIN_LAT, ORIGIN_LON, TILE_ZOOM);
  const radius = isMobile ? 2 : 2; // 5x5 = 25 crisp real Bengaluru tiles (cuts downloads & VRAM in half!)
  const aniso = isMobile ? 1 : 2;

  const satGroup = new THREE.Group();
  const streetGroup = new THREE.Group();
  satGroup.visible = true;
  streetGroup.visible = false;
  scene.add(satGroup, streetGroup);

  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');

  const satMinimapCanvas = document.createElement('canvas');
  satMinimapCanvas.width = 512;
  satMinimapCanvas.height = 512;
  const satCtx = satMinimapCanvas.getContext('2d');
  satCtx.fillStyle = '#2d3b2f';
  satCtx.fillRect(0, 0, 512, 512);

  const streetMinimapCanvas = document.createElement('canvas');
  streetMinimapCanvas.width = 512;
  streetMinimapCanvas.height = 512;
  const stCtx = streetMinimapCanvas.getContext('2d');
  stCtx.fillStyle = '#ebe6dc';
  stCtx.fillRect(0, 0, 512, 512);

  let loadedSat = 0;
  let failedSat = 0;
  let loadedStreet = 0;
  let streetStarted = false;
  const streetEntries = [];
  const total = (radius * 2 + 1) * (radius * 2 + 1);
  const worldToMM = (wx, wz) => ({
    x: ((wx + halfWorld) / (halfWorld * 2)) * 512,
    y: ((wz + halfWorld) / (halfWorld * 2)) * 512,
  });

  const reportTileProgress = () => {
    if (loadedSat + failedSat === total) {
      if (loadedSat > 0) onStatus?.(`REAL MAP · ${loadedSat}/${total} TILES`);
      else onStatus?.('TILE LOAD BLOCKED');
    }
  };

  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = centerTile.x + dx;
      const ty = centerTile.y + dy;
      const b = tileBoundsLatLon(tx, ty, TILE_ZOOM);
      const nw = latLonToWorld(b.north, b.west);
      const se = latLonToWorld(b.south, b.east);
      const w = Math.abs(se.x - nw.x);
      const d = Math.abs(se.z - nw.z);
      const cx = (nw.x + se.x) * 0.5;
      const cz = (nw.z + se.z) * 0.5;

      // Satellite tile (Esri World Imagery)
      const satGeo = new THREE.PlaneGeometry(w + 0.2, d + 0.2);
      satGeo.rotateX(-Math.PI / 2);
      const satMat = new THREE.MeshBasicMaterial({ color: 0x3b4d3e });
      const satMesh = new THREE.Mesh(satGeo, satMat);
      satMesh.position.set(cx, 0.02, cz);
      satGroup.add(satMesh);

      loader.load(
        getSatelliteTileUrl(tx, ty, TILE_ZOOM),
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = aniso;
          satMat.color.setHex(0xffffff);
          satMat.map = tex;
          satMat.needsUpdate = true;
          const p1 = worldToMM(nw.x, nw.z);
          const p2 = worldToMM(se.x, se.z);
          if (tex.image) {
            satCtx.drawImage(tex.image, p1.x, p1.y, p2.x - p1.x + 1, p2.y - p1.y + 1);
          }
          loadedSat++;
          reportTileProgress();
        },
        undefined,
        () => {
          failedSat++;
          reportTileProgress();
        }
      );

      // Street tile placeholder — only download when the user switches to Street Map!
      const stGeo = new THREE.PlaneGeometry(w + 0.2, d + 0.2);
      stGeo.rotateX(-Math.PI / 2);
      const stMat = new THREE.MeshBasicMaterial({ color: 0xe6e2d8 });
      const stMesh = new THREE.Mesh(stGeo, stMat);
      stMesh.position.set(cx, 0.02, cz);
      streetGroup.add(stMesh);
      streetEntries.push({ tx, ty, nw, se, stMat });
    }
  }

  const ensureStreetTilesLoaded = () => {
    if (streetStarted) return;
    streetStarted = true;
    for (const entry of streetEntries) {
      loader.load(
        getStreetTileUrl(entry.tx, entry.ty, TILE_ZOOM),
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = aniso;
          entry.stMat.color.setHex(0xffffff);
          entry.stMat.map = tex;
          entry.stMat.needsUpdate = true;
          const p1 = worldToMM(entry.nw.x, entry.nw.z);
          const p2 = worldToMM(entry.se.x, entry.se.z);
          if (tex.image) {
            stCtx.drawImage(tex.image, p1.x, p1.y, p2.x - p1.x + 1, p2.y - p1.y + 1);
          }
          loadedStreet++;
          if (loadedStreet === total && loadedSat === 0) {
            onStatus?.('STREET MAP READY');
          }
        },
        undefined,
        () => {}
      );
    }
  };

  return { satGroup, streetGroup, satMinimapCanvas, streetMinimapCanvas, ensureStreetTilesLoaded };
}

export async function fetchBengaluruOSMData(halfWorld) {
  const nw = worldToLatLon(-halfWorld * 0.92, -halfWorld * 0.92);
  const se = worldToLatLon(halfWorld * 0.92, halfWorld * 0.92);
  const south = Math.min(nw.lat, se.lat).toFixed(5);
  const north = Math.max(nw.lat, se.lat).toFixed(5);
  const west = Math.min(nw.lon, se.lon).toFixed(5);
  const east = Math.max(nw.lon, se.lon).toFixed(5);

  const query = `[out:json][timeout:20];(way["building"](${south},${west},${north},${east});way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"](${south},${west},${north},${east}););out geom;`;
  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  for (const url of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 16000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const json = await res.json();
      if (json && Array.isArray(json.elements) && json.elements.length > 0) {
        const buildings = [];
        const roads = [];
        for (const el of json.elements) {
          if (el.tags?.building) buildings.push(el);
          else if (el.tags?.highway) roads.push(el);
        }
        return { buildings, roads };
      }
    } catch {
      // Try next mirror
    }
  }
  return { buildings: [], roads: [] };
}

export async function fetchBengaluruOSMBuildings(halfWorld) {
  const data = await fetchBengaluruOSMData(halfWorld);
  return data.buildings;
}