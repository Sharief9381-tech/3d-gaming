import * as THREE from 'three';

// Exact real-world center of Central Bengaluru (between Vidhana Soudha, Cubbon Park, Chinnaswamy, UB City & MG Road)
export const ORIGIN_LAT = 12.9762;
export const ORIGIN_LON = 77.5978;
export const MAP_SCALE = 0.34; // 1 game unit ≈ 2.94 real meters (fits Vidhana Soudha -> MG Road Metro in 780x780 playable map)
export const TILE_ZOOM = 16;

const METERS_PER_DEG_LAT = 111320;
const METERS_PER_DEG_LON = 111320 * Math.cos((ORIGIN_LAT * Math.PI) / 180);

// Convert real GPS (lat, lon) -> Three.js world coordinates (x = East, z = South)
export function latLonToWorld(lat, lon) {
  const eastMeters = (lon - ORIGIN_LON) * METERS_PER_DEG_LON;
  const northMeters = (lat - ORIGIN_LAT) * METERS_PER_DEG_LAT;
  return {
    x: eastMeters * MAP_SCALE,
    z: -northMeters * MAP_SCALE,
  };
}

// Convert Three.js world coordinates (x, z) -> real GPS (lat, lon)
export function worldToLatLon(x, z) {
  const eastMeters = x / MAP_SCALE;
  const northMeters = -z / MAP_SCALE;
  return {
    lat: ORIGIN_LAT + northMeters / METERS_PER_DEG_LAT,
    lon: ORIGIN_LON + eastMeters / METERS_PER_DEG_LON,
  };
}

// Standard Web Mercator Slippy Tile math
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

export function getSatelliteTileUrl(tx, ty, zoom = TILE_ZOOM) {
  return `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`;
}

export function getStreetTileUrl(tx, ty, zoom = TILE_ZOOM) {
  const subs = ['a', 'b', 'c'];
  const sub = subs[(tx + ty) % subs.length];
  return `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager/${zoom}/${tx}/${ty}.png`;
}

// Build real tiled ground map using exact Web Mercator corners (satellite + toggleable street layer)
export function loadRealMapTiles(scene, halfWorld, onStatus) {
  const centerTile = latLonToTile(ORIGIN_LAT, ORIGIN_LON, TILE_ZOOM);
  const radius = 2; // 5x5 = 25 high-res tiles covering ~3km x 3km of real Bengaluru

  const satGroup = new THREE.Group();
  const streetGroup = new THREE.Group();
  streetGroup.visible = false;
  scene.add(satGroup, streetGroup);

  const loader = new THREE.TextureLoader();
  loader.crossOrigin = 'anonymous';

  // Also stitch a crisp minimap canvas copy from the exact same tiles
  const minimapCanvas = document.createElement('canvas');
  minimapCanvas.width = 512;
  minimapCanvas.height = 512;
  const mmCtx = minimapCanvas.getContext('2d');
  mmCtx.fillStyle = '#24302a';
  mmCtx.fillRect(0, 0, 512, 512);

  let loadedSat = 0;
  const total = (radius * 2 + 1) * (radius * 2 + 1);
  const worldToMM = (wx, wz) => ({
    x: ((wx + halfWorld) / (halfWorld * 2)) * 512,
    y: ((wz + halfWorld) / (halfWorld * 2)) * 512,
  });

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
      const satGeo = new THREE.PlaneGeometry(w + 0.15, d + 0.15);
      satGeo.rotateX(-Math.PI / 2);
      const satMat = new THREE.MeshStandardMaterial({
        color: 0x3b493d,
        roughness: 0.96,
        metalness: 0.02,
      });
      const satMesh = new THREE.Mesh(satGeo, satMat);
      satMesh.position.set(cx, 0.01, cz);
      satMesh.receiveShadow = true;
      satGroup.add(satMesh);

      loader.load(
        getSatelliteTileUrl(tx, ty, TILE_ZOOM),
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          satMat.color.setHex(0xffffff);
          satMat.map = tex;
          satMat.needsUpdate = true;

          // Draw onto minimap canvas at exact geographic coordinates
          const p1 = worldToMM(nw.x, nw.z);
          const p2 = worldToMM(se.x, se.z);
          if (tex.image) {
            mmCtx.drawImage(tex.image, p1.x, p1.y, p2.x - p1.x + 1, p2.y - p1.y + 1);
          }

          loadedSat++;
          if (loadedSat === total) {
            onStatus?.('SATELLITE READY');
          }
        },
        undefined,
        () => {}
      );

      // Street tile (Carto Voyager — Google/Apple style street view)
      const stGeo = new THREE.PlaneGeometry(w + 0.15, d + 0.15);
      stGeo.rotateX(-Math.PI / 2);
      const stMat = new THREE.MeshStandardMaterial({
        color: 0xd9d5cc,
        roughness: 0.96,
        metalness: 0.02,
      });
      const stMesh = new THREE.Mesh(stGeo, stMat);
      stMesh.position.set(cx, 0.01, cz);
      stMesh.receiveShadow = true;
      streetGroup.add(stMesh);

      loader.load(
        getStreetTileUrl(tx, ty, TILE_ZOOM),
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          stMat.color.setHex(0xffffff);
          stMat.map = tex;
          stMat.needsUpdate = true;
        },
        undefined,
        () => {}
      );
    }
  }

  return { satGroup, streetGroup, minimapCanvas };
}

// Fetch real OpenStreetMap building footprints & heights for Central Bengaluru via Overpass API
export async function fetchBengaluruOSMBuildings(halfWorld) {
  const nw = worldToLatLon(-halfWorld * 0.92, -halfWorld * 0.92);
  const se = worldToLatLon(halfWorld * 0.92, halfWorld * 0.92);
  const south = Math.min(nw.lat, se.lat).toFixed(5);
  const north = Math.max(nw.lat, se.lat).toFixed(5);
  const west = Math.min(nw.lon, se.lon).toFixed(5);
  const east = Math.max(nw.lon, se.lon).toFixed(5);

  const query = `[out:json][timeout:18];way["building"](${south},${west},${north},${east});out geom;`;
  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  for (const url of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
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
        return json.elements;
      }
    } catch {
      // Try next mirror silently
    }
  }
  return [];
}
