import * as THREE from 'three';
import { WORLD_SIZE, HALF_WORLD, POIS } from './config.js';
import { createTextures, createSignTexture } from './textures.js?v=10';
import { latLonToWorld, loadRealMapTiles, fetchBengaluruOSMData } from './geo.js';

// Real Central Bengaluru sits on a flat Deccan plateau (~920m ASL) so y = 0 keeps satellite tiles & real OSM buildings perfectly flush!
export function getTerrainHeight() {
  return 0;
}

export function getNearestPOI(x, z) {
  let best = POIS[0];
  let bestD = Infinity;
  for (const p of POIS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best.name;
}

function makeSeededRandom(seed = 8080) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeZoneTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, 'rgba(0, 145, 255, 0.0)');
  grad.addColorStop(0.45, 'rgba(0, 155, 255, 0.14)');
  grad.addColorStop(0.86, 'rgba(14, 165, 233, 0.34)');
  grad.addColorStop(1.0, 'rgba(125, 211, 252, 0.68)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.18)';
  ctx.lineWidth = 2;
  for (let y = 128; y < 256; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(18, 1);
  return tex;
}

export class World {
  constructor(scene, onMapStatus) {
    this.scene = scene;
    this.onMapStatus = onMapStatus;
    this.tex = createTextures();
    this.colliders = [];
    this.glooWalls = [];
    this.lootSpawns = [];
    this.buildingFootprints = [];
    this.roads = [];
    this.zoneWall = null;
    this.nextZoneRing = null;
    this.planeGroup = null;
    this.metroTrain = null;
    this.flagMesh = null;
    this.zoneTex = null;
    this.detailGround = null;
    this.landmarkPins = [];
    this.nextGlooId = 1;
    this.mapLayer = 'satellite';
    this.osmLoaded = false;

    this.buildSkyAndLights();
    this.buildBaseGround();
    this.mapTiles = loadRealMapTiles(this.scene, HALF_WORLD, (s) => this.onMapStatus?.(s));
    this.roadSegments = [];
    this.cityBlocks = [];
    this.buildCubbonParkGround();
    this.buildGuaranteedRoadNetwork();
    this.buildHeroLandmarks();
    this.buildGuaranteedCityBlocks();
    this.buildCubbonParkTrees();
    this.buildStreetLampsAndCover();
    this.buildVehiclesAndCover();
    this.buildLootGrid();
    this.buildZoneVisuals();
    this.buildDropPlane();
    this.onMapStatus?.(`BLR CITY · ${this.cityBlocks.length} BLDG · ${this.roadSegments.length} RDS`);

    // Optionally enrich with extra live OpenStreetMap 3D buildings if Overpass responds
    this.loadRealOSMBuildings();
  }

  setMapLayer(layer) {
    this.mapLayer = layer === 'street' ? 'street' : 'satellite';
    if (this.mapTiles) {
      this.mapTiles.satGroup.visible = this.mapLayer === 'satellite';
      this.mapTiles.streetGroup.visible = this.mapLayer === 'street';
    }
  }

  buildSkyAndLights() {
    this.scene.background = new THREE.Color(0x9fc7e4);
    this.scene.fog = new THREE.FogExp2(0xcbdbe8, 0.00142);

    // Oversized smooth sky dome (well inside camera.far = 2400 so zero clipping polygons!)
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(1250, 48, 24),
      new THREE.MeshBasicMaterial({ map: this.tex.skyTex, side: THREE.BackSide, fog: false, depthWrite: false })
    );
    this.scene.add(skyDome);

    const hemi = new THREE.HemisphereLight(0xe6f2ff, 0x6c6658, 1.15);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 2.05);
    sun.position.set(190, 240, 150);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 850;
    const sc = 360;
    sun.shadow.camera.left = -sc;
    sun.shadow.camera.right = sc;
    sun.shadow.camera.top = sc;
    sun.shadow.camera.bottom = -sc;
    sun.shadow.bias = -0.00045;
    this.scene.add(sun);

    // Soft realistic cumulus cloud sprites instead of flat oval spheres!
    const cloudMat = new THREE.SpriteMaterial({
      map: this.tex.cloudTex,
      transparent: true,
      opacity: 0.82,
      fog: false,
      depthWrite: false,
    });
    const rand = makeSeededRandom(55);
    for (let i = 0; i < 28; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = 240 + rand() * 540;
      const sp = new THREE.Sprite(cloudMat);
      const cw = 110 + rand() * 95;
      sp.scale.set(cw, cw * 0.44, 1);
      sp.position.set(Math.cos(ang) * dist, 165 + rand() * 65, Math.sin(ang) * dist);
      this.scene.add(sp);
    }
  }

  buildBaseGround() {
    // Wide surrounding base plane matching Bengaluru urban tone so horizon blends seamlessly
    const base = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, 2400),
      new THREE.MeshStandardMaterial({ color: 0x6f776a, roughness: 0.98 })
    );
    base.rotation.x = -Math.PI / 2;
    base.position.y = -0.06;
    base.receiveShadow = true;
    this.scene.add(base);

    // Altitude-adaptive crisp urban ground overlay:
    // Fades down in the air so real Esri satellite imagery shines; fades UP at eye level so zero blurry smeared pixels!
    const detailMat = new THREE.MeshStandardMaterial({
      map: this.tex.urbanGround,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const detail = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE + 40, WORLD_SIZE + 40), detailMat);
    detail.rotation.x = -Math.PI / 2;
    detail.position.y = 0.026;
    detail.receiveShadow = true;
    this.detailGround = detail;
    this.scene.add(detail);
  }

  // Scale BoxGeometry UVs to physical meters so wide buildings NEVER stretch windows!
  scaleBoxUVs(geo, w, h, d, tileSize = 11.5) {
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      if (ny > 0.5) {
        uv.setXY(i, (pos.getX(i) + w * 0.5) / tileSize, (pos.getZ(i) + d * 0.5) / tileSize);
      } else if (nx > 0.5) {
        uv.setXY(i, (pos.getZ(i) + d * 0.5) / tileSize, (pos.getY(i) + h * 0.5) / tileSize);
      } else {
        uv.setXY(i, (pos.getX(i) + w * 0.5) / tileSize, (pos.getY(i) + h * 0.5) / tileSize);
      }
    }
    uv.needsUpdate = true;
    return geo;
  }

  addSolidBox(x, y, z, w, h, d, materialOrColor, opts = {}) {
    const mat = (materialOrColor && materialOrColor.isMaterial)
      ? materialOrColor
      : new THREE.MeshStandardMaterial({
          color: materialOrColor,
          roughness: opts.roughness ?? 0.78,
          metalness: opts.metalness ?? 0.08,
        });
    const geo = new THREE.BoxGeometry(w, h, d);
    if (opts.scaleUV) this.scaleBoxUVs(geo, w, h, d, opts.tileSize || 11.5);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = opts.castShadow !== false;
    mesh.receiveShadow = true;
    if (opts.rotY) mesh.rotation.y = opts.rotY;
    this.scene.add(mesh);

    if (!opts.noCollide) {
      this.colliders.push({
        minX: x - w / 2, maxX: x + w / 2,
        minZ: z - d / 2, maxZ: z + d / 2,
        minY: y, maxY: y + h,
        kind: opts.kind || 'solid', destructible: false, mesh,
      });
    }
    return mesh;
  }

  addSignBoard(x, y, z, w, h, rotY, title, subtitle = '', bg = '#132a4a', accent = '#ffbf3f') {
    const tex = createSignTexture(title, subtitle, bg, '#ffffff', accent);
    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.scene.add(mesh);
  }

  poiById(id) {
    return POIS.find((p) => p.id === id);
  }

  // Exact GPS-placed hero Bengaluru landmarks matching the satellite imagery beneath them!
  // Lush crisp feathered ground over Cubbon Park & Vidhana Soudha gardens
  buildCubbonParkGround() {
    const lawnMat = new THREE.MeshStandardMaterial({
      map: this.tex.grass,
      alphaMap: this.tex.parkMask,
      transparent: true,
      depthWrite: false,
      roughness: 0.96,
      metalness: 0.0,
    });
    const plazaMat = new THREE.MeshStandardMaterial({ map: this.tex.concrete, roughness: 0.9, metalness: 0.02 });
    const cp = this.poiById('cubbon');
    const lawn = new THREE.Mesh(new THREE.PlaneGeometry(225, 225), lawnMat);
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(cp.x - 10, 0.036, cp.z + 8);
    lawn.receiveShadow = true;
    this.scene.add(lawn);

    const vs = this.poiById('vidhana');
    const vsPlaza = new THREE.Mesh(new THREE.PlaneGeometry(86, 56), plazaMat);
    vsPlaza.rotation.x = -Math.PI / 2;
    vsPlaza.position.set(vs.x, 0.04, vs.z + 18);
    vsPlaza.receiveShadow = true;
    this.scene.add(vsPlaza);
  }

  distToRoad(x, z) {
    let minD = Infinity;
    for (const s of this.roadSegments) {
      const vx = s.bx - s.ax;
      const vz = s.bz - s.az;
      const lenSq = vx * vx + vz * vz;
      const t = lenSq > 1e-4 ? Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / lenSq)) : 0;
      const px = s.ax + vx * t;
      const pz = s.az + vz * t;
      const d = Math.hypot(x - px, z - pz) - s.w * 0.5;
      if (d < minD) minD = d;
    }
    return minD;
  }

  // Real GPS-anchored Central Bengaluru Road Network — GUARANTEED instant asphalt roads, sidewalks & crosswalks!
  buildGuaranteedRoadNetwork() {
    const roadDefs = [
      // [lat1, lon1, lat2, lon2, width, major]
      [12.9756, 77.5968, 12.9755, 77.6068, 11.5, true],  // MG Road (west half)
      [12.9755, 77.6068, 12.9754, 77.6105, 11.5, true],  // MG Road (east)
      [12.9755, 77.6066, 12.9708, 77.6067, 8.6, true],   // Brigade Road
      [12.9766, 77.6004, 12.9763, 77.6085, 6.2, false],  // Church Street
      [12.9720, 77.5988, 12.9718, 77.6098, 9.2, true],   // Residency Road
      [12.9809, 77.5968, 12.9714, 77.5968, 10.5, true],  // Kasturba Road
      [12.9718, 77.5914, 12.9718, 77.5992, 9.0, true],   // Vittal Mallya Road
      [12.9755, 77.5992, 12.9718, 77.5992, 7.6, false],  // Lavelle Road
      [12.9755, 77.6020, 12.9710, 77.6020, 7.8, false],  // St. Marks Road
      [12.9755, 77.6042, 12.9712, 77.6042, 6.2, false],  // Rest House / Museum Rd link
      [12.9808, 77.5892, 12.9746, 77.5944, 9.2, true],   // Ambedkar Veedhi (Vidhana Soudha / High Court)
      [12.9810, 77.5968, 12.9788, 77.6052, 8.8, true],   // Queen's Road (North of Chinnaswamy)
      [12.9790, 77.6026, 12.9755, 77.6026, 7.6, false],  // Anil Kumble Circle east link
      [12.9792, 77.6056, 12.9754, 77.6056, 7.0, false],  // Dickenson / Ulsoor connector
      [12.9741, 77.6020, 12.9741, 77.6095, 6.4, false],  // Brigade cross / Rest House Crescent
      [12.9776, 77.5892, 12.9776, 77.5968, 7.2, false],  // High Court cross road
    ];

    const roadMat = new THREE.MeshStandardMaterial({
      map: this.tex.asphalt,
      bumpMap: this.tex.asphaltBump,
      bumpScale: 0.04,
      roughness: 0.9,
      metalness: 0.03,
    });
    const walkMat = new THREE.MeshStandardMaterial({ map: this.tex.concrete, roughness: 0.92, metalness: 0.02 });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf4efe1 });
    const curbMat = new THREE.MeshStandardMaterial({ color: 0xd9a738, roughness: 0.85 });

    for (const [lat1, lon1, lat2, lon2, w, major] of roadDefs) {
      const a = latLonToWorld(lat1, lon1);
      const b = latLonToWorld(lat2, lon2);
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const ang = Math.atan2(dx, dz);
      const cx = (a.x + b.x) * 0.5;
      const cz = (a.z + b.z) * 0.5;

      this.roadSegments.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, w: w + 3.4, ang, len, cx, cz, major });

      // Sidewalk base underneath road
      const walk = new THREE.Mesh(new THREE.PlaneGeometry(w + 4.2, len + 5), walkMat);
      walk.rotation.order = 'YXZ';
      walk.rotation.x = -Math.PI / 2;
      walk.rotation.y = ang;
      walk.position.set(cx, 0.048, cz);
      walk.receiveShadow = true;
      this.scene.add(walk);

      // Sharp asphalt surface
      const seg = new THREE.Mesh(new THREE.PlaneGeometry(w, len + 2.8), roadMat);
      seg.rotation.order = 'YXZ';
      seg.rotation.x = -Math.PI / 2;
      seg.rotation.y = ang;
      seg.position.set(cx, 0.068, cz);
      seg.receiveShadow = true;
      this.scene.add(seg);

      // Dashed white center markings
      if (major) {
        const dashCount = Math.floor(len / 9);
        for (let i = 0; i < dashCount; i++) {
          const t = (i + 0.5) / dashCount;
          const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 3.6), lineMat);
          dash.rotation.order = 'YXZ';
          dash.rotation.x = -Math.PI / 2;
          dash.rotation.y = ang;
          dash.position.set(a.x + dx * t, 0.082, a.z + dz * t);
          this.scene.add(dash);
        }
        // Subtle yellow median curb strips at intersections
        const edgeL = new THREE.Mesh(new THREE.PlaneGeometry(0.18, len), curbMat);
        edgeL.rotation.order = 'YXZ';
        edgeL.rotation.x = -Math.PI / 2;
        edgeL.rotation.y = ang;
        const nx = Math.cos(ang) * (w * 0.5 + 0.05);
        const nz = -Math.sin(ang) * (w * 0.5 + 0.05);
        edgeL.position.set(cx + nx, 0.078, cz + nz);
        const edgeR = edgeL.clone();
        edgeR.position.set(cx - nx, 0.078, cz - nz);
        this.scene.add(edgeL, edgeR);
      }

      // Zebra crossing near each endpoint
      for (const endT of [0.06, 0.94]) {
        const zx = a.x + dx * endT;
        const zz = a.z + dz * endT;
        const strips = Math.max(4, Math.floor(w / 1.5));
        for (let s = 0; s < strips; s++) {
          const off = (s - (strips - 1) * 0.5) * 1.3;
          const zMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 2.4), lineMat);
          zMesh.rotation.order = 'YXZ';
          zMesh.rotation.x = -Math.PI / 2;
          zMesh.rotation.y = ang;
          zMesh.position.set(zx + Math.cos(ang) * off, 0.084, zz - Math.sin(ang) * off);
          this.scene.add(zMesh);
        }
      }
    }
  }

  // Dense, realistic Central Bengaluru buildings lining EVERY street — ZERO waiting on Overpass!
  buildGuaranteedCityBlocks() {
    const rand = makeSeededRandom(2026);
    const matGlass = new THREE.MeshStandardMaterial({ map: this.tex.glassTower, roughness: 0.14, metalness: 0.78 });
    const matModern = new THREE.MeshStandardMaterial({ map: this.tex.facadeModern, bumpMap: this.tex.facadeBump, bumpScale: 0.06, roughness: 0.52, metalness: 0.25 });
    const matCream = new THREE.MeshStandardMaterial({ map: this.tex.facadeCream, bumpMap: this.tex.facadeBump, bumpScale: 0.08, roughness: 0.82 });
    const matTerra = new THREE.MeshStandardMaterial({ map: this.tex.facadeTerracotta, bumpMap: this.tex.facadeBump, bumpScale: 0.08, roughness: 0.84 });
    const matMustard = new THREE.MeshStandardMaterial({ map: this.tex.facadeMustard, bumpMap: this.tex.facadeBump, bumpScale: 0.08, roughness: 0.82 });
    const matRoofs = [
      new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0x827d75, roughness: 0.92 }),
      new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.88 }),
      new THREE.MeshStandardMaterial({ color: 0x7c5345, roughness: 0.9 }),
    ];
    const matTank = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.65, metalness: 0.2 });
    const matPlinth = new THREE.MeshStandardMaterial({ map: this.tex.concrete, roughness: 0.92, metalness: 0.02 });
    const matSkirt = new THREE.MeshStandardMaterial({ color: 0x33373d, roughness: 0.88, metalness: 0.08 });
    const matLedge = new THREE.MeshStandardMaterial({ color: 0xaeb0b2, roughness: 0.84, metalness: 0.04 });
    const matAwnings = [
      new THREE.MeshStandardMaterial({ color: 0x7c2d26, roughness: 0.78 }),
      new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.78 }),
      new THREE.MeshStandardMaterial({ color: 0x1f4d36, roughness: 0.78 }),
      new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.78 }),
    ];

    const facadeMats = [matModern, matCream, matTerra, matMustard, matGlass];
    const shopSigns = [
      ['BRIGADE CAFE', 'COFFEE & BAKES', '#3b1d1d', '#fde047'],
      ['CHURCH ST BOOKS', 'ESTABLISHED 1962', '#143122', '#bbf7d0'],
      ['MTR EXPRESS', 'SOUTH INDIAN', '#5e1a1a', '#ffd166'],
      ['BLR TECH HUB', 'ELECTRONICS', '#0f2544', '#38bdf8'],
      ['METRO FASHION', 'BOUTIQUE', '#3f1b52', '#f472b6'],
      ['CORNER HOUSE', 'ICE CREAM', '#1e3a5f', '#fde68a'],
      ['MG PLAZA', 'COMMERCIAL', '#1f2937', '#fbbf24'],
      ['LAVELLE TOWERS', 'OFFICES', '#112233', '#7dd3fc'],
    ];

    const cp = this.poiById('cubbon');
    const heroClear = [
      { x: this.poiById('vidhana').x, z: this.poiById('vidhana').z, r: 46 },
      { x: this.poiById('highcourt').x, z: this.poiById('highcourt').z, r: 30 },
      { x: this.poiById('chinnaswamy').x, z: this.poiById('chinnaswamy').z, r: 48 },
      { x: this.poiById('ubcity').x, z: this.poiById('ubcity').z, r: 32 },
      { x: this.poiById('mgmetro').x, z: this.poiById('mgmetro').z, r: 22 },
      { x: cp.x - 10, z: cp.z + 8, r: 80 }, // Keep Cubbon Park green & open!
    ];

    const canPlace = (x, z, w, d) => {
      if (Math.abs(x) > HALF_WORLD - 22 || Math.abs(z) > HALF_WORLD - 22) return false;
      const rad = Math.hypot(w, d) * 0.45;
      if (heroClear.some((h) => Math.hypot(x - h.x, z - h.z) < h.r + rad * 0.35)) return false;
      if (this.distToRoad(x, z) < Math.max(w, d) * 0.45 + 1.8) return false;
      for (const b of this.cityBlocks) {
        if (Math.abs(x - b.x) < (w + b.w) * 0.5 + 3.2 && Math.abs(z - b.z) < (d + b.d) * 0.5 + 3.2) {
          return false;
        }
      }
      return true;
    };

    const placeBuilding = (x, z, w, h, d, isCommercial = false) => {
      const mat = (h > 21) ? matGlass : facadeMats[Math.floor(rand() * facadeMats.length)];
      // Grounded concrete sidewalk plinth connecting building cleanly to the earth!
      this.addSolidBox(x, 0, z, w + 3.0, 0.18, d + 3.0, matPlinth, { noCollide: true, castShadow: false });
      // Dark granite base foundation skirting
      this.addSolidBox(x, 0.16, z, w + 0.18, 1.15, d + 0.18, matSkirt, { noCollide: true, castShadow: false });
      // Main building body with meter-scaled UVs (no stretched windows!)
      this.addSolidBox(x, 0, z, w, h, d, mat, { scaleUV: true, tileSize: mat === matGlass ? 10 : 12 });
      // Real 3D horizontal floor slab ledges / cornices for architectural depth!
      for (let fy = 4.6; fy < h - 1.2; fy += 4.6) {
        this.addSolidBox(x, fy, z, w + 0.36, 0.24, d + 0.36, matLedge, { noCollide: true, castShadow: false });
      }
      // Rooftop parapet trim + realistic water tank / HVAC box
      const rMat = matRoofs[Math.floor(rand() * matRoofs.length)];
      this.addSolidBox(x, h, z, w + 0.55, 0.58, d + 0.55, rMat, { noCollide: true, castShadow: false });
      if (rand() > 0.32) {
        const tw = 2.4 + rand() * 3.0;
        const td = 2.4 + rand() * 3.0;
        this.addSolidBox(x + (rand() - 0.5) * w * 0.35, h + 0.58, z + (rand() - 0.5) * d * 0.35, tw, 1.8 + rand() * 1.6, td, matTank, { noCollide: true, castShadow: false });
      }
      // Ground-floor projecting shop awning + sign board on commercial streets
      if (isCommercial && rand() > 0.28) {
        const awMat = matAwnings[Math.floor(rand() * matAwnings.length)];
        const side = Math.floor(rand() * 4);
        if (side === 0) this.addSolidBox(x, 3.0, z + d * 0.5 + 0.8, w * 0.72, 0.22, 1.6, awMat, { noCollide: true, castShadow: true });
        else if (side === 1) this.addSolidBox(x, 3.0, z - d * 0.5 - 0.8, w * 0.72, 0.22, 1.6, awMat, { noCollide: true, castShadow: true });
        else if (side === 2) this.addSolidBox(x + w * 0.5 + 0.8, 3.0, z, 1.6, 0.22, d * 0.72, awMat, { noCollide: true, castShadow: true });
        else this.addSolidBox(x - w * 0.5 - 0.8, 3.0, z, 1.6, 0.22, d * 0.72, awMat, { noCollide: true, castShadow: true });

        if (rand() > 0.35) {
          const [t, st, bg, ac] = shopSigns[Math.floor(rand() * shopSigns.length)];
          const sy = 3.9 + rand() * 0.5;
          if (side === 0) this.addSignBoard(x, sy, z + d * 0.5 + 0.22, Math.min(w * 0.72, 8.2), 1.45, 0, t, st, bg, ac);
          else if (side === 1) this.addSignBoard(x, sy, z - d * 0.5 - 0.22, Math.min(w * 0.72, 8.2), 1.45, Math.PI, t, st, bg, ac);
          else if (side === 2) this.addSignBoard(x + w * 0.5 + 0.22, sy, z, Math.min(d * 0.72, 8.2), 1.45, Math.PI / 2, t, st, bg, ac);
          else this.addSignBoard(x - w * 0.5 - 0.22, sy, z, Math.min(d * 0.72, 8.2), 1.45, -Math.PI / 2, t, st, bg, ac);
        }
      }
      this.cityBlocks.push({ x, z, w, d });
      this.buildingFootprints.push({ x, z, w, d });
      if (rand() > 0.68) this.lootSpawns.push({ x: x + (w * 0.5 + 2.8) * (rand() > 0.5 ? 1 : -1), z });
    };

    // 1. Line BOTH sides of every major street (especially Brigade Rd, MG Rd, Church St, Residency Rd!)
    for (const seg of this.roadSegments) {
      const steps = Math.max(2, Math.floor(seg.len / 24));
      const nx = Math.cos(seg.ang);
      const nz = -Math.sin(seg.ang);
      for (let i = 0; i <= steps; i++) {
        const t = (i + 0.5) / (steps + 1);
        const rx = seg.ax + (seg.bx - seg.ax) * t;
        const rz = seg.az + (seg.bz - seg.az) * t;
        for (const side of [-1, 1]) {
          const w = 11 + rand() * 11;
          const d = 10 + rand() * 10;
          const off = seg.w * 0.5 + Math.max(w, d) * 0.5 + 2.8;
          const bx = rx + nx * side * off;
          const bz = rz + nz * side * off;
          if (!canPlace(bx, bz, w, d)) continue;
          const h = seg.major ? 9 + rand() * 20 : 6 + rand() * 12;
          placeBuilding(bx, bz, w, h, d, true);
        }
      }
    }

    // 2. Fill remaining Central Bengaluru urban grid blocks with apartments & corporate towers
    for (let gx = -335; gx <= 335; gx += 34) {
      for (let gz = -335; gz <= 335; gz += 34) {
        const bx = gx + (rand() - 0.5) * 10;
        const bz = gz + (rand() - 0.5) * 10;
        const w = 12 + rand() * 12;
        const d = 12 + rand() * 12;
        if (!canPlace(bx, bz, w, d)) continue;
        const distCenter = Math.hypot(bx, bz);
        const h = distCenter < 200 ? 8 + rand() * 18 : 7 + rand() * 14;
        placeBuilding(bx, bz, w, h, d, distCenter < 220 && rand() > 0.55);
      }
    }
  }

  // Street lamps, bus stops & concrete tactical barriers along Bengaluru avenues!
  buildStreetLampsAndCover() {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.35 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0xbcb8ae, roughness: 0.9 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.65 });

    for (const seg of this.roadSegments) {
      const count = Math.max(2, Math.floor(seg.len / 28));
      const nx = Math.cos(seg.ang);
      const nz = -Math.sin(seg.ang);
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const side = i % 2 === 0 ? 1 : -1;
        const px = seg.ax + (seg.bx - seg.ax) * t + nx * side * (seg.w * 0.5 - 0.4);
        const pz = seg.az + (seg.bz - seg.az) * t + nz * side * (seg.w * 0.5 - 0.4);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 6.2, 6), poleMat);
        pole.position.set(px, 3.1, pz);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 0.12), poleMat);
        arm.position.set(px - nx * side * 0.65, 6.1, pz - nz * side * 0.65);
        arm.rotation.y = seg.ang;
        const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.24), bulbMat);
        bulb.position.set(px - nx * side * 1.15, 5.98, pz - nz * side * 1.15);
        bulb.rotation.y = seg.ang;
        this.scene.add(pole, arm, bulb);

        // Tactical concrete jersey barrier cover near major junctions
        if (seg.major && i % 3 === 1) {
          const bx = seg.ax + (seg.bx - seg.ax) * t + nx * (-side) * (seg.w * 0.22);
          const bz = seg.az + (seg.bz - seg.az) * t + nz * (-side) * (seg.w * 0.22);
          this.addSolidBox(bx, 0, bz, 3.6, 1.15, 0.65, barrierMat, { rotY: seg.ang + Math.PI / 2, castShadow: true });
          this.addSolidBox(bx, 0.92, bz, 3.64, 0.16, 0.68, stripeMat, { rotY: seg.ang + Math.PI / 2, noCollide: true, castShadow: false });
        }
      }
    }
  }

  addSedan(x, z, rotY = 0, bodyHex = 0xdbe4ee) {
    const g = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.28, metalness: 0.58 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.92 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.72, 4.3), paint);
    body.position.y = 0.64; body.castShadow = true;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.58, 2.2), paint);
    cabin.position.set(0, 1.24, 0.12); cabin.castShadow = true;
    const wind = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.44, 1.9), glass);
    wind.position.set(0, 1.22, 0.12);
    const wGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 10);
    wGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [[-0.92, -1.35], [0.92, -1.35], [-0.92, 1.35], [0.92, 1.35]]) {
      const w = new THREE.Mesh(wGeo, dark);
      w.position.set(wx, 0.32, wz);
      g.add(w);
    }
    g.add(body, cabin, wind);
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    this.scene.add(g);
    const hw = Math.abs(Math.cos(rotY)) * 1.0 + Math.abs(Math.sin(rotY)) * 2.15;
    const hd = Math.abs(Math.sin(rotY)) * 1.0 + Math.abs(Math.cos(rotY)) * 2.15;
    this.colliders.push({
      minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd,
      minY: 0, maxY: 1.6, kind: 'solid', destructible: false,
    });
  }

  addLandmarkPin(p, color = '#ff3b30') {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 140;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 512, 140);
    // Frosted Apple-Maps-style rounded label pill
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    const rx = 28, ry = 18, rw = 456, rh = 76, rad = 38;
    ctx.beginPath();
    ctx.moveTo(rx + rad, ry);
    ctx.lineTo(rx + rw - rad, ry);
    ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rad);
    ctx.lineTo(rx + rw, ry + rh - rad);
    ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rad, ry + rh);
    ctx.lineTo(rx + rad, ry + rh);
    ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rad);
    ctx.lineTo(rx, ry + rad);
    ctx.quadraticCurveTo(rx, ry, rx + rad, ry);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Pin dot
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(rx + 42, ry + rh / 2, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(rx + 42, ry + rh / 2, 6, 0, Math.PI * 2);
    ctx.fill();

    // Text
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.name, rx + 76, ry + rh / 2 + 1);

    // Pin triangle tail
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(240, ry + rh);
    ctx.lineTo(272, ry + rh);
    ctx.lineTo(256, 134);
    ctx.closePath();
    ctx.fill();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    // Respect depthTest so distant landmark pins don't pierce right through close buildings!
    const mat = new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true, opacity: 0.92 });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(p.x, p.id === 'ubcity' ? 58 : p.id === 'vidhana' ? 38 : p.id === 'chinnaswamy' ? 44 : 26, p.z);
    sprite.scale.set(44, 12, 1);
    sprite.renderOrder = 20;
    this.landmarkPins.push(sprite);
    this.scene.add(sprite);
  }

  buildHeroLandmarks() {
    this.buildVidhanaSoudha(this.poiById('vidhana'));
    this.buildHighCourt(this.poiById('highcourt'));
    this.buildChinnaswamyStadium(this.poiById('chinnaswamy'));
    this.buildUBCity(this.poiById('ubcity'));
    this.buildMGRoadMetro(this.poiById('mgmetro'));

    const pinColors = {
      vidhana: '#d97706',
      highcourt: '#dc2626',
      chinnaswamy: '#16a34a',
      cubbon: '#15803d',
      ubcity: '#0284c7',
      mgmetro: '#7c3aed',
      brigade: '#ea580c',
    };
    for (const p of POIS) this.addLandmarkPin(p, pinColors[p.id] || '#ff3b30');
  }

  // 1. Vidhana Soudha (12.9796, 77.5906)
  buildVidhanaSoudha(p) {
    const { x: cx, z: cz } = p;
    const granite = new THREE.MeshStandardMaterial({ map: this.tex.vidhanaFacade, roughness: 0.72, metalness: 0.08 });
    const stoneTrim = new THREE.MeshStandardMaterial({ color: 0xcbbda6, roughness: 0.76, metalness: 0.06 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xdccfb8, roughness: 0.6, metalness: 0.12 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4a438, roughness: 0.28, metalness: 0.85 });

    this.addSolidBox(cx, 0, cz, 48, 12.5, 22, granite);
    this.addSolidBox(cx - 21, 0, cz + 2, 9, 13.5, 24, granite);
    this.addSolidBox(cx + 21, 0, cz + 2, 9, 13.5, 24, granite);
    this.addSolidBox(cx, 12.4, cz, 50, 1.0, 24, stoneTrim, { noCollide: true });

    for (let i = -3; i <= 3; i++) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.58, 10.5, 10), stoneTrim);
      col.position.set(cx + i * 2.5, 5.5, cz + 11.4);
      col.castShadow = true;
      this.scene.add(col);
    }

    const drum = new THREE.Mesh(new THREE.CylinderGeometry(6.0, 6.6, 4.4, 20), stoneTrim);
    drum.position.set(cx, 15.2, cz);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(5.8, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
    dome.position.set(cx, 17.2, cz);
    dome.castShadow = true;
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.75, 4.2, 8), goldMat);
    finial.position.set(cx, 24.6, cz);
    this.scene.add(drum, dome, finial);

    for (const [dx, dz] of [[-21, 2], [21, 2], [-21, -5], [21, -5]]) {
      const cDrum = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.4, 2.2, 12), stoneTrim);
      cDrum.position.set(cx + dx, 14.6, cz + dz);
      const cDome = new THREE.Mesh(new THREE.SphereGeometry(2.2, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
      cDome.position.set(cx + dx, 15.6, cz + dz);
      this.scene.add(cDrum, cDome);
    }

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 16, 8), new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.7 }));
    pole.position.set(cx, 8, cz + 22);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.5), new THREE.MeshBasicMaterial({ color: 0xff8c1a, side: THREE.DoubleSide }));
    flag.position.set(cx + 2.1, 14.6, cz + 22);
    this.flagMesh = flag;
    this.scene.add(pole, flag);

    this.addSignBoard(cx, 11.4, cz + 11.2, 14, 2.1, 0, 'VIDHANA SOUDHA', 'BENGALURU · 12.9796°N', '#4c3e2f', '#ffd166');
    this.lootSpawns.push({ x: cx - 12, z: cz + 16 }, { x: cx + 12, z: cz + 16 }, { x: cx, z: cz + 19 });
  }

  // 2. Karnataka High Court / Attara Kacheri (12.9779, 77.5926)
  buildHighCourt(p) {
    const { x: cx, z: cz } = p;
    const redMat = new THREE.MeshStandardMaterial({ map: this.tex.facadeLibraryRed, roughness: 0.78 });
    this.addSolidBox(cx, 0, cz, 34, 9.2, 14, redMat);
    this.addSolidBox(cx, 9.1, cz, 36, 0.8, 15.5, 0xcabca6, { noCollide: true });
    this.addSignBoard(cx, 8.2, cz + 7.2, 12, 1.8, 0, 'HIGH COURT', 'ATTARA KACHERI', '#6e201d', '#fde047');
    this.lootSpawns.push({ x: cx - 10, z: cz + 10 }, { x: cx + 10, z: cz + 10 });
  }

  // 3. M. Chinnaswamy Stadium (12.9788, 77.5996) — iconic RCB Cricket Ground + 4 Floodlight Towers!
  buildChinnaswamyStadium(p) {
    const { x: cx, z: cz } = p;
    const rOuter = 38;
    const rInner = 25;

    // Outer stadium concrete bowl (ring segments for solid tactical cover!)
    const standMat = new THREE.MeshStandardMaterial({ color: 0x3b4858, roughness: 0.72, metalness: 0.25 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 });
    const segs = 20;
    for (let i = 0; i < segs; i++) {
      // Leave 2 wide entry gates (North & South) so players can fight inside the pitch!
      if (i === 4 || i === 5 || i === 14 || i === 15) continue;
      const a = (i / segs) * Math.PI * 2;
      const sx = cx + Math.cos(a) * ((rOuter + rInner) * 0.5);
      const sz = cz + Math.sin(a) * ((rOuter + rInner) * 0.5);
      this.addSolidBox(sx, 0, sz, 11.5, 11.0, 9.5, standMat, { rotY: -a + Math.PI / 2, noCollide: true });
      this.addSolidBox(sx, 11.2, sz, 13.5, 0.75, 11.5, canopyMat, { rotY: -a + Math.PI / 2, noCollide: true });
      // Register compact collision pillar inside each stand segment
      this.colliders.push({
        minX: sx - 4.2, maxX: sx + 4.2, minZ: sz - 4.2, maxZ: sz + 4.2,
        minY: 0, maxY: 11.0, kind: 'solid', destructible: false,
      });
    }

    // Lush cricket outfield + 22-yard pitch strip
    const turf = new THREE.Mesh(
      new THREE.CircleGeometry(rInner + 2, 40),
      new THREE.MeshStandardMaterial({ color: 0x2f8a3e, roughness: 0.9 })
    );
    turf.rotation.x = -Math.PI / 2;
    turf.position.set(cx, 0.08, cz);
    turf.receiveShadow = true;
    const pitch = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 11.5),
      new THREE.MeshStandardMaterial({ color: 0xd4c298, roughness: 0.92 })
    );
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.set(cx, 0.1, cz);
    this.scene.add(turf, pitch);

    // 4 Towering Chinnaswamy Floodlight Pylons
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.75, roughness: 0.35 });
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
    for (const [dx, dz] of [[-29, -29], [29, -29], [-29, 29], [29, 29]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 34, 8), pylonMat);
      pole.position.set(cx + dx, 17, cz + dz);
      pole.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(6.5, 4.2, 1.1), lightMat);
      head.position.set(cx + dx, 34, cz + dz);
      head.lookAt(cx, 8, cz);
      this.scene.add(pole, head);
    }

    this.addSignBoard(cx, 12.8, cz + rOuter - 2, 16, 2.2, 0, 'CHINNASWAMY STADIUM', 'HOME OF BENGALURU CRICKET', '#7f1d1d', '#fde047');
    this.lootSpawns.push({ x: cx, z: cz }, { x: cx - 10, z: cz + 8 }, { x: cx + 10, z: cz - 8 }, { x: cx + 8, z: cz + 12 });
  }

  // 4. UB City (12.9718, 77.5958)
  buildUBCity(p) {
    const { x: cx, z: cz } = p;
    const glassMat = new THREE.MeshStandardMaterial({
      map: this.tex.glassTower,
      roughness: 0.14,
      metalness: 0.8,
    });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xd0d7de, roughness: 0.3, metalness: 0.75 });

    this.addSolidBox(cx - 12, 0, cz - 2, 16, 38, 16, glassMat);
    this.addSolidBox(cx - 12, 38, cz - 2, 12, 8, 12, glassMat, { noCollide: true });
    this.addSolidBox(cx - 12, 46, cz - 2, 13, 1.4, 13, steelMat, { noCollide: true });
    this.addSolidBox(cx + 12, 0, cz + 3, 14, 24, 14, glassMat);
    this.addSolidBox(cx, 16, cz + 1, 13, 3.6, 4.8, glassMat, { noCollide: true });

    this.addSignBoard(cx - 12, 7.2, cz + 6.4, 10, 2.0, 0, 'UB CITY', 'VITTAL MALLYA RD', '#0f172a', '#38bdf8');
    this.lootSpawns.push({ x: cx, z: cz + 10 }, { x: cx - 4, z: cz - 14 }, { x: cx + 18, z: cz + 14 });
  }

  // 5. MG Road Metro Station & Animated Namma Metro Purple Line (12.9755, 77.6068)
  buildMGRoadMetro(p) {
    const { x: mx, z: mz } = p;
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x8f9499, roughness: 0.82 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x767c82, roughness: 0.8 });

    // Elevated MG Road viaduct oriented slightly West-East matching real MG Road bearing
    const deck = this.addSolidBox(mx - 40, 7.6, mz, 145, 1.5, 7.2, deckMat, { noCollide: true });
    deck.receiveShadow = true;

    for (let x = mx - 104; x <= mx + 24; x += 22) {
      this.addSolidBox(x, 0, mz, 2.4, 7.8, 2.4, pierMat, { roughness: 0.85 });
    }

    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x1e4f8c, roughness: 0.35, metalness: 0.45 });
    this.addSolidBox(mx, 11.8, mz, 30, 0.8, 12.5, canopyMat, { noCollide: true });
    this.addSignBoard(mx, 10.6, mz + 6.5, 12, 2.0, 0, 'MG ROAD METRO', 'NAMMA METRO · PURPLE LINE', '#4c1d73', '#22c55e');

    // Animated Purple Line Metro Train
    const train = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xdbe2e8, roughness: 0.25, metalness: 0.65 });
    const purpleMat = new THREE.MeshStandardMaterial({ color: 0x6b21a8, roughness: 0.35, metalness: 0.35 });
    const winMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.92 });
    for (let car = -1; car <= 1; car++) {
      const carG = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(10.8, 2.8, 3.2), bodyMat);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(10.85, 0.55, 3.26), purpleMat);
      stripe.position.y = -0.35;
      const win = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.95, 3.24), winMat);
      win.position.y = 0.4;
      carG.add(body, stripe, win);
      carG.position.x = car * 11.5;
      train.add(carG);
    }
    train.position.set(mx - 35, 10.5, mz);
    this.metroTrain = train;
    this.scene.add(train);

    this.lootSpawns.push({ x: mx - 12, z: mz + 8 }, { x: mx + 12, z: mz + 8 }, { x: mx - 50, z: mz + 9 });
  }

  // Real OpenStreetMap 3D Building Extruder + Real 3D Asphalt Roads!
  async loadRealOSMBuildings() {
    this.onMapStatus?.(`BLR CITY · ${this.cityBlocks.length} BLDG · ${this.roadSegments.length} RDS`);
    const { buildings: elements, roads: roadWays } = await fetchBengaluruOSMData(HALF_WORLD);
    if (!elements || elements.length === 0) {
      this.onMapStatus?.(`BLR CITY · ${this.cityBlocks.length} BLDG · ${this.roadSegments.length} RDS`);
      return;
    }

    // 1. Render real curved 3D asphalt roads with bump maps & white lane markings
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.tex.asphalt,
      bumpMap: this.tex.asphaltBump,
      bumpScale: 0.04,
      roughness: 0.88,
      metalness: 0.04,
    });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf4efe1 });
    let roadCount = 0;
    for (const rw of roadWays.slice(0, 260)) {
      const geom = rw.geometry;
      if (!geom || geom.length < 2) continue;
      const hwType = rw.tags?.highway || 'residential';
      const width = hwType === 'primary' || hwType === 'trunk' || hwType === 'motorway' ? 6.2
        : hwType === 'secondary' ? 5.0
        : hwType === 'tertiary' ? 4.2 : 3.2;
      const major = width >= 5.0;

      for (let i = 0; i < geom.length - 1; i++) {
        const a = latLonToWorld(geom[i].lat, geom[i].lon);
        const b = latLonToWorld(geom[i + 1].lat, geom[i + 1].lon);
        if (Math.abs(a.x) > HALF_WORLD && Math.abs(b.x) > HALF_WORLD) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 0.8) continue;
        const ang = Math.atan2(dx, dz);
        const seg = new THREE.Mesh(new THREE.PlaneGeometry(width, segLen + 0.6), roadMat);
        seg.rotation.order = 'YXZ';
        seg.rotation.x = -Math.PI / 2;
        seg.rotation.y = ang;
        seg.position.set((a.x + b.x) * 0.5, 0.06, (a.z + b.z) * 0.5);
        seg.receiveShadow = true;
        this.scene.add(seg);

        if (major && segLen > 4) {
          const line = new THREE.Mesh(new THREE.PlaneGeometry(0.18, segLen * 0.55), lineMat);
          line.rotation.order = 'YXZ';
          line.rotation.x = -Math.PI / 2;
          line.rotation.y = ang;
          line.position.set((a.x + b.x) * 0.5, 0.075, (a.z + b.z) * 0.5);
          this.scene.add(line);
        }
      }
      roadCount++;
    }

    // 2. Render extra real extruded 3D buildings that don't overlap our guaranteed city blocks!
    const matGlass = new THREE.MeshStandardMaterial({ map: this.tex.glassTower, roughness: 0.16, metalness: 0.78 });
    const matCream = new THREE.MeshStandardMaterial({ map: this.tex.facadeCream, bumpMap: this.tex.facadeBump, bumpScale: 0.08, roughness: 0.82 });
    const matTerra = new THREE.MeshStandardMaterial({ map: this.tex.facadeTerracotta, bumpMap: this.tex.facadeBump, bumpScale: 0.08, roughness: 0.84 });
    const matRoof = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.86 });

    const heroAreas = [
      this.poiById('vidhana'),
      this.poiById('highcourt'),
      this.poiById('chinnaswamy'),
      this.poiById('ubcity'),
    ];

    let count = 0;
    for (const el of elements) {
      if (count >= 260) break;
      const geom = el.geometry;
      if (!geom || geom.length < 3) continue;

      // Compute centroid & skip buildings overlapping our hand-crafted hero monuments or guaranteed blocks
      let cx = 0;
      let cz = 0;
      const pts = geom.map((pt) => {
        const w = latLonToWorld(pt.lat, pt.lon);
        cx += w.x;
        cz += w.z;
        return w;
      });
      cx /= pts.length;
      cz /= pts.length;

      if (Math.abs(cx) > HALF_WORLD - 16 || Math.abs(cz) > HALF_WORLD - 16) continue;
      if (heroAreas.some((h) => h && Math.hypot(cx - h.x, cz - h.z) < (h.id === 'chinnaswamy' ? 48 : 30))) continue;
      if (this.cityBlocks.some((b) => Math.abs(cx - b.x) < b.w * 0.65 && Math.abs(cz - b.z) < b.d * 0.65)) continue;
      if (this.distToRoad(cx, cz) < 4.5) continue;

      const tags = el.tags || {};
      const levels = parseFloat(tags['building:levels']) || 0;
      const rawH = parseFloat(tags.height) || (levels > 0 ? levels * 3.4 : (3.8 + (count % 5) * 1.4));
      const h = Math.max(3.5, Math.min(34, rawH * 0.65)); // Realistic playable scale

      // Extrude real building footprint shape directly onto its satellite roof!
      const shape = new THREE.Shape();
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      pts.forEach((p, idx) => {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
        if (idx === 0) shape.moveTo(p.x, -p.z);
        else shape.lineTo(p.x, -p.z);
      });

      const wSpan = maxX - minX;
      const dSpan = maxZ - minZ;
      if (wSpan < 2.2 || dSpan < 2.2 || wSpan > 110 || dSpan > 110) continue;

      const extrudeGeo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      extrudeGeo.rotateX(-Math.PI / 2);

      const wallMat = h > 15 ? matGlass : (count % 3 === 0 ? matTerra : matCream);
      const mesh = new THREE.Mesh(extrudeGeo, [matRoof, wallMat]);
      mesh.castShadow = h < 22;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      // Register compact AABB collider so real Bengaluru buildings provide real cover!
      this.colliders.push({
        minX: cx - wSpan * 0.42, maxX: cx + wSpan * 0.42,
        minZ: cz - dSpan * 0.42, maxZ: cz + dSpan * 0.42,
        minY: 0, maxY: h,
        kind: 'osm', destructible: false,
      });

      this.buildingFootprints.push({ x: cx, z: cz, w: wSpan, d: dSpan });
      count++;
    }

    this.osmLoaded = true;
    this.onMapStatus?.(`REAL BLR · ${this.cityBlocks.length + count} BLDG · ${this.roadSegments.length + roadCount} RDS`);
  }

  // Organic multi-branch botanical tree with bark texture & alpha-cutout leafy clusters!
  addTree(x, z, isPink = false) {
    if (!this.sharedBarkMat) {
      this.sharedBarkMat = new THREE.MeshStandardMaterial({ map: this.tex.bark, roughness: 0.94 });
      this.sharedLeafGreenMat = new THREE.MeshStandardMaterial({
        map: this.tex.leafGreen, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85,
      });
      this.sharedLeafPinkMat = new THREE.MeshStandardMaterial({
        map: this.tex.leafPink, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85,
      });
      this.sharedTrunkGeo = new THREE.CylinderGeometry(0.2, 0.42, 4.4, 8);
      this.sharedBranchGeo = new THREE.CylinderGeometry(0.08, 0.16, 2.4, 6);
      this.sharedCardGeo = new THREE.PlaneGeometry(4.8, 4.2);
      this.sharedTopCardGeo = new THREE.PlaneGeometry(5.6, 5.6);
    }

    const g = new THREE.Group();
    const trunk = new THREE.Mesh(this.sharedTrunkGeo, this.sharedBarkMat);
    trunk.position.y = 2.2;
    trunk.castShadow = true;
    g.add(trunk);

    const leafMat = isPink ? this.sharedLeafPinkMat : this.sharedLeafGreenMat;

    // 3 splayed wooden branches + layered botanical leaf cards forming a realistic rounded canopy
    const branchAngles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
    branchAngles.forEach((ang, i) => {
      const br = new THREE.Mesh(this.sharedBranchGeo, this.sharedBarkMat);
      br.position.set(Math.cos(ang) * 0.7, 3.8 + i * 0.15, Math.sin(ang) * 0.7);
      br.rotation.z = -Math.cos(ang) * 0.55;
      br.rotation.x = Math.sin(ang) * 0.55;
      g.add(br);

      const card1 = new THREE.Mesh(this.sharedCardGeo, leafMat);
      card1.position.set(Math.cos(ang) * 1.4, 5.1 + (i % 2) * 0.4, Math.sin(ang) * 1.4);
      card1.rotation.y = ang + 0.3;
      card1.castShadow = true;
      const card2 = card1.clone();
      card2.rotation.y = ang + Math.PI / 2;
      g.add(card1, card2);
    });

    // Top canopy crown card for aerial/flyover realism
    const topCard = new THREE.Mesh(this.sharedTopCardGeo, leafMat);
    topCard.rotation.x = -Math.PI / 2;
    topCard.position.y = 6.2;
    g.add(topCard);

    // Grounded low shrubs/bushes around the trunk base so trees sit organically in soil!
    if (!this.sharedShrubGeo) this.sharedShrubGeo = new THREE.PlaneGeometry(1.9, 1.3);
    for (let s = 0; s < 2; s++) {
      const sh = new THREE.Mesh(this.sharedShrubGeo, this.sharedLeafGreenMat);
      sh.position.set(Math.cos(s * 2.1) * 0.6, 0.55, Math.sin(s * 2.1) * 0.6);
      sh.rotation.y = s * 1.45;
      g.add(sh);
    }

    g.position.set(x, 0, z);
    const treeScale = 0.92 + ((Math.abs(Math.sin(x * 12.9898 + z * 78.233)) * 43758.5453) % 1) * 0.72;
    g.scale.setScalar(treeScale);
    g.rotation.y = (x * 0.7 + z * 1.1) % (Math.PI * 2);
    this.scene.add(g);

    this.colliders.push({
      minX: x - 0.42, maxX: x + 0.42, minZ: z - 0.42, maxZ: z + 0.42,
      minY: 0, maxY: 4.2, kind: 'tree', destructible: false,
    });
  }

  buildCubbonParkTrees() {
    const cp = this.poiById('cubbon');
    const rand = makeSeededRandom(1297);
    // Dense lush canopy across Cubbon Park (mostly rich green rain trees + scattered pink Tabebuia!)
    for (let i = 0; i < 125; i++) {
      const a = rand() * Math.PI * 2;
      const r = 6 + Math.sqrt(rand()) * 90;
      const tx = cp.x - 10 + Math.cos(a) * r;
      const tz = cp.z + 8 + Math.sin(a) * r;
      if (POIS.some((p) => p.id !== 'cubbon' && Math.hypot(tx - p.x, tz - p.z) < 28)) continue;
      if (this.distToRoad(tx, tz) < 3.6) continue;
      this.addTree(tx, tz, rand() > 0.76);
    }

    // Bengaluru "Garden City" avenue trees lining MG Road, Brigade Rd, Kasturba Rd & Residency Rd!
    const vs = this.poiById('vidhana');
    for (const seg of this.roadSegments) {
      const steps = Math.max(2, Math.floor(seg.len / 24));
      const nx = Math.cos(seg.ang);
      const nz = -Math.sin(seg.ang);
      for (let i = 0; i <= steps; i++) {
        const t = (i + 0.35) / (steps + 1);
        for (const side of [-1, 1]) {
          if (rand() > 0.58) continue;
          const tx = seg.ax + (seg.bx - seg.ax) * t + nx * side * (seg.w * 0.5 + 1.0);
          const tz = seg.az + (seg.bz - seg.az) * t + nz * side * (seg.w * 0.5 + 1.0);
          if (vs && Math.hypot(tx - vs.x, tz - (vs.z + 18)) < 34) continue;
          if (this.cityBlocks.some((b) => Math.abs(tx - b.x) < b.w * 0.5 + 1.5 && Math.abs(tz - b.z) < b.d * 0.5 + 1.5)) continue;
          this.addTree(tx, tz, rand() > 0.72);
        }
      }
    }
  }

  addAutoRickshaw(x, z, rotY = 0) {
    const g = new THREE.Group();
    const green = new THREE.MeshStandardMaterial({ color: 0x0f7a38, roughness: 0.42, metalness: 0.35 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.25 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.7 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.1, metalness: 0.9 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.88, 2.6), green);
    base.position.y = 0.64;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.8, 1.65), yellow);
    hood.position.set(0, 1.42, 0.25);
    const wind = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.56, 0.12), glass);
    wind.position.set(0, 1.32, -0.62);
    const wGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.18, 10);
    wGeo.rotateZ(Math.PI / 2);
    const wf = new THREE.Mesh(wGeo, dark); wf.position.set(0, 0.24, -0.95);
    const wbl = new THREE.Mesh(wGeo, dark); wbl.position.set(-0.66, 0.24, 0.78);
    const wbr = new THREE.Mesh(wGeo, dark); wbr.position.set(0.66, 0.24, 0.78);
    g.add(base, hood, wind, wf, wbl, wbr);
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    this.scene.add(g);
    this.colliders.push({
      minX: x - 1.0, maxX: x + 1.0, minZ: z - 1.3, maxZ: z + 1.3,
      minY: 0, maxY: 1.85, kind: 'solid', destructible: false,
    });
  }

  addBMTCBus(x, z, rotY = 0) {
    const g = new THREE.Group();
    const blue = new THREE.MeshStandardMaterial({ color: 0x0b5cab, roughness: 0.35, metalness: 0.42 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.25 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x111418, roughness: 0.8 });
    const lower = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.35, 9.6), blue);
    lower.position.y = 1.1; lower.castShadow = true;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(2.58, 1.55, 9.56), white);
    upper.position.y = 2.55; upper.castShadow = true;
    const wins = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.95, 8.6), glass);
    wins.position.y = 2.55;
    const wGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.3, 12);
    wGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [[-1.26, -2.9], [1.26, -2.9], [-1.26, 2.8], [1.26, 2.8]]) {
      const w = new THREE.Mesh(wGeo, dark);
      w.position.set(wx, 0.46, wz);
      g.add(w);
    }
    g.add(lower, upper, wins);
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    this.scene.add(g);
    const hw = Math.abs(Math.cos(rotY)) * 1.4 + Math.abs(Math.sin(rotY)) * 4.8;
    const hd = Math.abs(Math.sin(rotY)) * 1.4 + Math.abs(Math.cos(rotY)) * 4.8;
    this.colliders.push({
      minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd,
      minY: 0, maxY: 3.4, kind: 'solid', destructible: false,
    });
  }

  buildVehiclesAndCover() {
    const rand = makeSeededRandom(777);
    const carColors = [0xf8fafc, 0x1e293b, 0xb91c1c, 0x1d4ed8, 0x64748b, 0xd97706, 0x0f766e];

    // Parked along ALL real Central Bengaluru avenues (guaranteed traffic feel!)
    const busCoords = [
      [12.9766, 77.5968, 0.0],   // Kasturba Rd
      [12.9755, 77.6032, 1.57],  // MG Road near Metro
      [12.9718, 77.5972, 1.57],  // Vittal Mallya Rd near UB City
      [12.9735, 77.6066, 0.02],  // Brigade Rd
      [12.9719, 77.6040, 1.57],  // Residency Rd
      [12.9792, 77.6008, 1.1],   // Queen's Rd near Chinnaswamy
    ];
    for (const [lat, lon, rot] of busCoords) {
      const p = latLonToWorld(lat, lon);
      this.addBMTCBus(p.x, p.z, rot);
    }

    for (const seg of this.roadSegments) {
      const count = Math.max(1, Math.floor(seg.len / 38));
      const nx = Math.cos(seg.ang);
      const nz = -Math.sin(seg.ang);
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const side = i % 2 === 0 ? 1 : -1;
        const vx = seg.ax + (seg.bx - seg.ax) * t + nx * side * (seg.w * 0.28);
        const vz = seg.az + (seg.bz - seg.az) * t + nz * side * (seg.w * 0.28);
        const roll = rand();
        if (roll < 0.42) {
          this.addAutoRickshaw(vx, vz, seg.ang);
        } else {
          this.addSedan(vx, vz, seg.ang, carColors[Math.floor(rand() * carColors.length)]);
        }
      }
    }
  }

  buildLootGrid() {
    const rand = makeSeededRandom(404);
    for (const poi of POIS) {
      for (let i = 0; i < 6; i++) {
        const a = rand() * Math.PI * 2;
        const r = 10 + rand() * 34;
        this.lootSpawns.push({ x: poi.x + Math.cos(a) * r, z: poi.z + Math.sin(a) * r });
      }
    }
    for (let i = 0; i < 42; i++) {
      this.lootSpawns.push({
        x: (rand() - 0.5) * WORLD_SIZE * 0.78,
        z: (rand() - 0.5) * WORLD_SIZE * 0.78,
      });
    }
  }

  buildZoneVisuals() {
    this.zoneTex = makeZoneTexture();
    const wallGeo = new THREE.CylinderGeometry(1, 1, 48, 72, 1, true);
    const wallMat = new THREE.MeshBasicMaterial({
      map: this.zoneTex,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.zoneWall = new THREE.Mesh(wallGeo, wallMat);
    this.zoneWall.position.y = 24;
    this.scene.add(this.zoneWall);

    const ringGeo = new THREE.RingGeometry(0.992, 1.0, 72);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.nextZoneRing = new THREE.Mesh(ringGeo, ringMat);
    this.nextZoneRing.position.y = 0.25;
    this.scene.add(this.nextZoneRing);
  }

  updateZoneVisuals(dt, zone) {
    if (this.zoneTex) {
      this.zoneTex.offset.x += dt * 0.03;
    }
    const r = Math.max(0.5, zone.currentRadius);
    this.zoneWall.position.set(zone.cx, 24, zone.cz);
    this.zoneWall.scale.set(r, 1, r);

    const nr = Math.max(0.5, zone.nextRadius);
    this.nextZoneRing.position.set(zone.nextCx, 0.25, zone.nextCz);
    this.nextZoneRing.scale.set(nr, 1, nr);
    this.nextZoneRing.visible = zone.nextRadius > 1;
  }

  buildDropPlane() {
    const g = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.34, metalness: 0.68 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.4, metalness: 0.55 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.38, metalness: 0.35 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.95 });
    const propMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.58 });

    // Rounded C-130 cylindrical fuselage aligned along Z (nose points -Z)
    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 22, 16), hullMat);
    fuselage.rotation.x = Math.PI / 2;
    const nose = new THREE.Mesh(new THREE.SphereGeometry(2.3, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), bellyMat);
    nose.rotation.x = -Math.PI / 2;
    nose.scale.set(1, 1.55, 0.92);
    nose.position.set(0, -0.1, -11);
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.95, 1.8), glassMat);
    cockpit.position.set(0, 1.15, -11.4);
    cockpit.rotation.x = 0.25;

    // Tapered tail boom & ramp
    const tailCone = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 2.3, 8.5, 14), hullMat);
    tailCone.rotation.x = Math.PI / 2;
    tailCone.position.set(0, 0.4, 15.2);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(2.34, 2.34, 2.6, 16), accentMat);
    stripe.rotation.x = Math.PI / 2;
    stripe.position.set(0, 0, 6);

    // High-mounted swept wings
    const wing = new THREE.Mesh(new THREE.BoxGeometry(36, 0.55, 4.6), bellyMat);
    wing.position.set(0, 1.85, -1.2);
    const hStab = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.42, 2.8), hullMat);
    hStab.position.set(0, 1.2, 17.6);
    const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 6.2, 3.8), accentMat);
    vFin.position.set(0, 4.2, 17.2);

    // 4 Turboprop engine nacelles + spinning propeller discs
    this.planeProps = [];
    for (const ex of [-11.5, -5.8, 5.8, 11.5]) {
      const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.52, 3.4, 10), hullMat);
      nac.rotation.x = Math.PI / 2;
      nac.position.set(ex, 1.4, -2.2);
      const disc = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.16, 0.1), propMat);
      disc.position.set(ex, 1.4, -4.05);
      const disc2 = disc.clone();
      disc2.rotation.z = Math.PI / 2;
      const hub = new THREE.Group();
      hub.position.copy(disc.position);
      disc.position.set(0, 0, 0);
      disc2.position.set(0, 0, 0);
      hub.add(disc, disc2);
      this.planeProps.push(hub);
      g.add(nac, hub);
    }

    // Port (red) / Starboard (green) wingtip nav lights
    const navL = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
    navL.position.set(-18.1, 1.85, -1.2);
    const navR = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), new THREE.MeshBasicMaterial({ color: 0x22c55e }));
    navR.position.set(18.1, 1.85, -1.2);

    g.add(fuselage, nose, cockpit, tailCone, stripe, wing, hStab, vFin, navL, navR);
    g.visible = false;
    this.planeGroup = g;
    this.scene.add(g);
  }

  spawnGlooWall(x, z, yaw, idOverride = null) {
    const id = idOverride || this.nextGlooId++;
    const w = 4.6;
    const h = 2.65;
    const thick = 0.55;

    const mat = new THREE.MeshStandardMaterial({
      map: this.tex.glooHex,
      color: 0x5be0ff,
      emissive: 0x0b4f6c,
      emissiveIntensity: 0.42,
      roughness: 0.18,
      metalness: 0.35,
      transparent: true,
      opacity: 0.92,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, thick), mat);
    mesh.position.set(x, h / 2, z);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    const absCos = Math.abs(Math.cos(yaw));
    const absSin = Math.abs(Math.sin(yaw));
    const halfX = (w * absCos + thick * absSin) * 0.5;
    const halfZ = (w * absSin + thick * absCos) * 0.5;

    const col = {
      minX: x - halfX, maxX: x + halfX,
      minZ: z - halfZ, maxZ: z + halfZ,
      minY: 0, maxY: h,
      kind: 'gloo', destructible: true,
      hp: 260, maxHp: 260, mesh, id, life: 32,
    };
    this.colliders.push(col);
    this.glooWalls.push(col);
    return col;
  }

  damageGlooWall(col, amount) {
    if (!col || !col.destructible) return false;
    col.hp -= amount;
    if (col.mesh) {
      const ratio = Math.max(0.1, col.hp / col.maxHp);
      col.mesh.material.opacity = 0.42 + 0.5 * ratio;
      col.mesh.material.color.setHex(ratio < 0.4 ? 0xb4f3ff : 0x5be0ff);
    }
    if (col.hp <= 0) {
      this.removeGlooWall(col);
      return true;
    }
    return false;
  }

  removeGlooWall(col) {
    if (col.mesh) {
      this.scene.remove(col.mesh);
      col.mesh.geometry.dispose();
      col.mesh.material.dispose();
      col.mesh = null;
    }
    this.colliders = this.colliders.filter((c) => c !== col);
    this.glooWalls = this.glooWalls.filter((c) => c !== col);
  }

  clearGlooWalls() {
    for (const gw of [...this.glooWalls]) this.removeGlooWall(gw);
  }

  update(dt, time, camY = 12) {
    // Altitude-adaptive ground clarity: real satellite from air, razor-sharp urban paving at eye level!
    if (this.detailGround) {
      const targetOp = camY > 36 ? 0.14 : camY > 14 ? THREE.MathUtils.lerp(0.88, 0.14, (camY - 14) / 22) : 0.88;
      this.detailGround.material.opacity = THREE.MathUtils.lerp(this.detailGround.material.opacity, targetOp, Math.min(1, dt * 6));
    }
    // Keep landmark pins crisp from the sky, subtle and unobtrusive while fighting on foot
    if (this.landmarkPins && this.landmarkPins.length > 0) {
      const targetPinOp = camY < 16 ? 0.45 : 0.94;
      const targetScale = camY < 16 ? 30 : 44;
      for (const sp of this.landmarkPins) {
        sp.material.opacity = targetPinOp;
        sp.scale.set(targetScale, targetScale * (12 / 44), 1);
      }
    }
    if (this.metroTrain) {
      const mg = this.poiById('mgmetro');
      this.metroTrain.position.x = mg.x - 40 + Math.sin(time * 0.22) * 52;
    }
    if (this.planeProps) {
      for (const p of this.planeProps) p.rotation.z += dt * 32;
    }
    if (this.flagMesh) {
      this.flagMesh.rotation.y = Math.sin(time * 2.2) * 0.2;
    }
    for (const gw of [...this.glooWalls]) {
      gw.life -= dt;
      if (gw.life <= 0) this.removeGlooWall(gw);
    }
  }

  resolveMovement(pos, radius, height) {
    const bound = HALF_WORLD - 12;
    pos.x = Math.max(-bound, Math.min(bound, pos.x));
    pos.z = Math.max(-bound, Math.min(bound, pos.z));

    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (c.kind === 'roof') continue;
      if (pos.y >= c.maxY - 0.1 || pos.y + height <= c.minY + 0.05) continue;

      const closestX = Math.max(c.minX, Math.min(pos.x, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          const left = pos.x - c.minX;
          const right = c.maxX - pos.x;
          const back = pos.z - c.minZ;
          const front = c.maxZ - pos.z;
          const minEdge = Math.min(left, right, back, front);
          if (minEdge === left) pos.x = c.minX - radius;
          else if (minEdge === right) pos.x = c.maxX + radius;
          else if (minEdge === back) pos.z = c.minZ - radius;
          else pos.z = c.maxZ + radius;
        }
      }
    }
  }

  raycastColliders(origin, dir, maxDist) {
    let bestT = maxDist;
    let bestCol = null;
    const invX = Math.abs(dir.x) > 1e-6 ? 1 / dir.x : 1e9;
    const invY = Math.abs(dir.y) > 1e-6 ? 1 / dir.y : 1e9;
    const invZ = Math.abs(dir.z) > 1e-6 ? 1 / dir.z : 1e9;

    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      const t1 = (c.minX - origin.x) * invX;
      const t2 = (c.maxX - origin.x) * invX;
      const t3 = (c.minY - origin.y) * invY;
      const t4 = (c.maxY - origin.y) * invY;
      const t5 = (c.minZ - origin.z) * invZ;
      const t6 = (c.maxZ - origin.z) * invZ;

      const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4), Math.min(t5, t6));
      const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4), Math.max(t5, t6));

      if (tmax >= 0 && tmin <= tmax && tmin >= 0 && tmin < bestT) {
        bestT = tmin;
        bestCol = c;
      }
    }

    // Flat y=0 ground intersection
    if (dir.y < -1e-5 && origin.y > 0) {
      const tg = -origin.y / dir.y;
      if (tg > 0 && tg < bestT) {
        bestT = tg;
        bestCol = null;
      }
    }

    return {
      hit: bestT < maxDist,
      dist: bestT,
      collider: bestCol,
      point: new THREE.Vector3(
        origin.x + dir.x * bestT,
        origin.y + dir.y * bestT,
        origin.z + dir.z * bestT
      ),
    };
  }
}