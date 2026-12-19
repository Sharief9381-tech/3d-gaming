import * as THREE from 'three';
import { WORLD_SIZE, HALF_WORLD, POIS } from './config.js';
import { createTextures, createSignTexture } from './textures.js';
import { latLonToWorld, loadRealMapTiles, fetchBengaluruOSMData } from './geo.js';

export function getTerrainHeight() { return 0; }

export function getNearestPOI(x, z) {
  let best = POIS[0], bestD = Infinity;
  for (const p of POIS) { const d = Math.hypot(x - p.x, z - p.z); if (d < bestD) { bestD = d; best = p; } }
  return best.name;
}

function makeSeededRandom(seed = 8080) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function makeZoneTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(30, 170, 255, 0.06)'); grad.addColorStop(0.7, 'rgba(46, 196, 241, 0.25)'); grad.addColorStop(1, 'rgba(130, 235, 255, 0.62)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(190, 245, 255, 0.3)'; ctx.lineWidth = 2;
  for (let y = 0; y < 256; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
  for (let x = 0; x < 256; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke(); }
  const tex = new THREE.CanvasTexture(c); tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(24, 2); return tex;
}

export class World {
  constructor(scene, onMapStatus) {
    this.scene = scene; this.onMapStatus = onMapStatus; this.tex = createTextures();
    this.colliders = []; this.glooWalls = []; this.lootSpawns = []; this.buildingFootprints = []; this.roads = [];
    this.zoneWall = null; this.nextZoneRing = null; this.planeGroup = null; this.metroTrain = null;
    this.flagMesh = null; this.zoneTex = null; this.nextGlooId = 1; this.mapLayer = 'satellite'; this.osmLoaded = false;

    this.buildSkyAndLights();
    this.buildBaseGround();
    this.mapTiles = loadRealMapTiles(this.scene, HALF_WORLD, (s) => this.onMapStatus?.(s));
    this.buildHeroLandmarks();
    this.buildCubbonParkTrees();
    this.buildVehiclesAndCover();
    this.buildLootGrid();
    this.buildZoneVisuals();
    this.buildDropPlane();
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
    this.scene.background = new THREE.Color(0xa6cbe3);
    this.scene.fog = new THREE.FogExp2(0xd5dee6, 0.0012);
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(780, 24, 16), new THREE.MeshBasicMaterial({ map: this.tex.skyTex, side: THREE.BackSide, fog: false })));
    this.scene.add(new THREE.HemisphereLight(0xe8f3ff, 0x625e52, 1.1));
    const sun = new THREE.DirectionalLight(0xfff0d4, 2.0);
    sun.position.set(180, 220, 140); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 20; sun.shadow.camera.far = 760;
    sun.shadow.camera.left = -340; sun.shadow.camera.right = 340; sun.shadow.camera.top = 340; sun.shadow.camera.bottom = -340; sun.shadow.bias = -0.0004;
    this.scene.add(sun);

    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.65, fog: false });
    const rand = makeSeededRandom(55);
    for (let i = 0; i < 24; i++) {
      const cloud = new THREE.Group();
      for (let p = 0; p < 4; p++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(14 + rand() * 8, 8, 6), cloudMat);
        puff.position.set((p - 1.5) * 16, rand() * 3, (rand() - 0.5) * 10); puff.scale.set(1.3, 0.3, 0.9); cloud.add(puff);
      }
      cloud.position.set((rand() - 0.5) * 760, 165 + rand() * 38, (rand() - 0.5) * 760);
      this.scene.add(cloud);
    }
  }

  buildBaseGround() {
    const base = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), new THREE.MeshBasicMaterial({ color: 0x3b4d3e }));
    base.rotation.x = -Math.PI / 2; base.position.y = -0.08; this.scene.add(base);
  }

  addSolidBox(x, y, z, w, h, d, materialOrColor, opts = {}) {
    const mat = (materialOrColor && materialOrColor.isMaterial) ? materialOrColor : new THREE.MeshStandardMaterial({ color: materialOrColor, roughness: opts.roughness ?? 0.78, metalness: opts.metalness ?? 0.08 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z); mesh.castShadow = opts.castShadow !== false; mesh.receiveShadow = true;
    if (opts.rotY) mesh.rotation.y = opts.rotY;
    this.scene.add(mesh);
    if (!opts.noCollide) this.colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, minY: y, maxY: y + h, kind: opts.kind || 'solid', destructible: false, mesh });
    return mesh;
  }

  addSignBoard(x, y, z, w, h, rotY, title, subtitle = '', bg = '#132a4a', accent = '#ffbf3f') {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: createSignTexture(title, subtitle, bg, '#ffffff', accent), side: THREE.DoubleSide }));
    mesh.position.set(x, y, z); mesh.rotation.y = rotY; this.scene.add(mesh);
  }

  addLandmarkPin(p, color = '#ff3b30') {
    const c = document.createElement('canvas'); c.width = 512; c.height = 140;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'; ctx.strokeStyle = color; ctx.lineWidth = 6;
    const rx = 28, ry = 18, rw = 456, rh = 76, rad = 38;
    ctx.beginPath(); ctx.moveTo(rx + rad, ry); ctx.lineTo(rx + rw - rad, ry);
    ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rad); ctx.lineTo(rx + rw, ry + rh - rad);
    ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rad, ry + rh); ctx.lineTo(rx + rad, ry + rh);
    ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rad); ctx.lineTo(rx, ry + rad);
    ctx.quadraticCurveTo(rx, ry, rx + rad, ry); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(rx + 42, ry + rh / 2, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(rx + 42, ry + rh / 2, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111827'; ctx.font = 'bold 28px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(p.name, rx + 76, ry + rh / 2 + 1);
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(240, ry + rh); ctx.lineTo(272, ry + rh); ctx.lineTo(256, 134); ctx.closePath(); ctx.fill();
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sprite.position.set(p.x, p.id === 'ubcity' ? 58 : p.id === 'vidhana' ? 38 : p.id === 'chinnaswamy' ? 44 : 26, p.z);
    sprite.scale.set(44, 12, 1); sprite.renderOrder = 20; this.scene.add(sprite);
  }

  poiById(id) { return POIS.find((p) => p.id === id); }

  buildHeroLandmarks() {
    this.buildVidhanaSoudha(this.poiById('vidhana'));
    this.buildHighCourt(this.poiById('highcourt'));
    this.buildChinnaswamyStadium(this.poiById('chinnaswamy'));
    this.buildUBCity(this.poiById('ubcity'));
    this.buildMGRoadMetro(this.poiById('mgmetro'));
    const pinColors = { vidhana: '#d97706', highcourt: '#dc2626', chinnaswamy: '#16a34a', cubbon: '#15803d', ubcity: '#0284c7', mgmetro: '#7c3aed', brigade: '#ea580c' };
    for (const p of POIS) this.addLandmarkPin(p, pinColors[p.id] || '#ff3b30');
  }

  buildVidhanaSoudha(p) {
    const { x: cx, z: cz } = p;
    const granite = new THREE.MeshStandardMaterial({ map: this.tex.vidhanaFacade, bumpMap: this.tex.facadeBump, bumpScale: 0.06, roughness: 0.72, metalness: 0.08 });
    const stoneTrim = new THREE.MeshStandardMaterial({ color: 0xcbbda6, roughness: 0.76, metalness: 0.06 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xdccfb8, roughness: 0.6, metalness: 0.12 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4a438, roughness: 0.28, metalness: 0.85 });
    this.addSolidBox(cx, 0, cz, 48, 12.5, 22, granite);
    this.addSolidBox(cx - 21, 0, cz + 2, 9, 13.5, 24, granite);
    this.addSolidBox(cx + 21, 0, cz + 2, 9, 13.5, 24, granite);
    this.addSolidBox(cx, 12.4, cz, 50, 1.0, 24, stoneTrim, { noCollide: true });
    for (let i = -3; i <= 3; i++) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.58, 10.5, 10), stoneTrim);
      col.position.set(cx + i * 2.5, 5.5, cz + 11.4); col.castShadow = true; this.scene.add(col);
    }
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(6.0, 6.6, 4.4, 20), stoneTrim); drum.position.set(cx, 15.2, cz);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(5.8, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat); dome.position.set(cx, 17.2, cz); dome.castShadow = true;
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.75, 4.2, 8), goldMat); finial.position.set(cx, 24.6, cz);
    this.scene.add(drum, dome, finial);
    for (const [dx, dz] of [[-21, 2], [21, 2], [-21, -5], [21, -5]]) {
      const cDrum = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.4, 2.2, 12), stoneTrim); cDrum.position.set(cx + dx, 14.6, cz + dz);
      const cDome = new THREE.Mesh(new THREE.SphereGeometry(2.2, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat); cDome.position.set(cx + dx, 15.6, cz + dz);
      this.scene.add(cDrum, cDome);
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 16, 8), new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.7 })); pole.position.set(cx, 8, cz + 22);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.5), new THREE.MeshBasicMaterial({ color: 0xff8c1a, side: THREE.DoubleSide })); flag.position.set(cx + 2.1, 14.6, cz + 22);
    this.flagMesh = flag; this.scene.add(pole, flag);
    this.addSignBoard(cx, 11.4, cz + 11.2, 14, 2.1, 0, 'VIDHANA SOUDHA', 'BENGALURU · 12.9796°N', '#4c3e2f', '#ffd166');
    this.lootSpawns.push({ x: cx - 12, z: cz + 16 }, { x: cx + 12, z: cz + 16 }, { x: cx, z: cz + 19 });
  }

  buildHighCourt(p) {
    const { x: cx, z: cz } = p;
    this.addSolidBox(cx, 0, cz, 34, 9.2, 14, new THREE.MeshStandardMaterial({ map: this.tex.facadeLibraryRed, bumpMap: this.tex.facadeBump, bumpScale: 0.06, roughness: 0.78 }));
    this.addSolidBox(cx, 9.1, cz, 36, 0.8, 15.5, 0xcabca6, { noCollide: true });
    this.addSignBoard(cx, 8.2, cz + 7.2, 12, 1.8, 0, 'HIGH COURT', 'ATTARA KACHERI', '#6e201d', '#fde047');
    this.lootSpawns.push({ x: cx - 10, z: cz + 10 }, { x: cx + 10, z: cz + 10 });
  }

  buildChinnaswamyStadium(p) {
    const { x: cx, z: cz } = p, rOuter = 38, rInner = 25;
    const standMat = new THREE.MeshStandardMaterial({ color: 0x3b4858, roughness: 0.72, metalness: 0.25 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 });
    for (let i = 0; i < 20; i++) {
      if (i === 4 || i === 5 || i === 14 || i === 15) continue;
      const a = (i / 20) * Math.PI * 2;
      const sx = cx + Math.cos(a) * ((rOuter + rInner) * 0.5), sz = cz + Math.sin(a) * ((rOuter + rInner) * 0.5);
      this.addSolidBox(sx, 0, sz, 11.5, 11.0, 9.5, standMat, { rotY: -a + Math.PI / 2, noCollide: true });
      this.addSolidBox(sx, 11.2, sz, 13.5, 0.75, 11.5, canopyMat, { rotY: -a + Math.PI / 2, noCollide: true });
      this.colliders.push({ minX: sx - 4.2, maxX: sx + 4.2, minZ: sz - 4.2, maxZ: sz + 4.2, minY: 0, maxY: 11.0, kind: 'solid', destructible: false });
    }
    const turf = new THREE.Mesh(new THREE.CircleGeometry(rInner + 2, 40), new THREE.MeshStandardMaterial({ color: 0x2f8a3e, roughness: 0.9 }));
    turf.rotation.x = -Math.PI / 2; turf.position.set(cx, 0.08, cz); turf.receiveShadow = true;
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 11.5), new THREE.MeshStandardMaterial({ color: 0xd4c298, roughness: 0.92 }));
    pitch.rotation.x = -Math.PI / 2; pitch.position.set(cx, 0.1, cz); this.scene.add(turf, pitch);
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.75, roughness: 0.35 });
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
    for (const [dx, dz] of [[-29, -29], [29, -29], [-29, 29], [29, 29]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 34, 8), pylonMat); pole.position.set(cx + dx, 17, cz + dz); pole.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(6.5, 4.2, 1.1), lightMat); head.position.set(cx + dx, 34, cz + dz); head.lookAt(cx, 8, cz);
      this.scene.add(pole, head);
    }
    this.addSignBoard(cx, 12.8, cz + rOuter - 2, 16, 2.2, 0, 'CHINNASWAMY STADIUM', 'HOME OF BENGALURU CRICKET', '#7f1d1d', '#fde047');
    this.lootSpawns.push({ x: cx, z: cz }, { x: cx - 10, z: cz + 8 }, { x: cx + 10, z: cz - 8 }, { x: cx + 8, z: cz + 12 });
  }

  buildUBCity(p) {
    const { x: cx, z: cz } = p;
    const glassMat = new THREE.MeshStandardMaterial({ map: this.tex.glassTower, roughness: 0.14, metalness: 0.8 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xd0d7de, roughness: 0.3, metalness: 0.75 });
    this.addSolidBox(cx - 12, 0, cz - 2, 16, 38, 16, glassMat);
    this.addSolidBox(cx - 12, 38, cz - 2, 12, 8, 12, glassMat, { noCollide: true });
    this.addSolidBox(cx - 12, 46, cz - 2, 13, 1.4, 13, steelMat, { noCollide: true });
    this.addSolidBox(cx + 12, 0, cz + 3, 14, 24, 14, glassMat);
    this.addSolidBox(cx, 16, cz + 1, 13, 3.6, 4.8, glassMat, { noCollide: true });
    this.addSignBoard(cx - 12, 7.2, cz + 6.4, 10, 2.0, 0, 'UB CITY', 'VITTAL MALLYA RD', '#0f172a', '#38bdf8');
    this.lootSpawns.push({ x: cx, z: cz + 10 }, { x: cx - 4, z: cz - 14 }, { x: cx + 18, z: cz + 14 });
  }

  buildMGRoadMetro(p) {
    const { x: mx, z: mz } = p;
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x8f9499, roughness: 0.82 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x767c82, roughness: 0.8 });
    this.addSolidBox(mx - 40, 7.6, mz, 145, 1.5, 7.2, deckMat, { noCollide: true }).receiveShadow = true;
    for (let x = mx - 104; x <= mx + 24; x += 22) this.addSolidBox(x, 0, mz, 2.4, 7.8, 2.4, pierMat, { roughness: 0.85 });
    this.addSolidBox(mx, 11.8, mz, 30, 0.8, 12.5, new THREE.MeshStandardMaterial({ color: 0x1e4f8c, roughness: 0.35, metalness: 0.45 }), { noCollide: true });
    this.addSignBoard(mx, 10.6, mz + 6.5, 12, 2.0, 0, 'MG ROAD METRO', 'NAMMA METRO · PURPLE LINE', '#4c1d73', '#22c55e');

    const train = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xdbe2e8, roughness: 0.25, metalness: 0.65 });
    const purpleMat = new THREE.MeshStandardMaterial({ color: 0x6b21a8, roughness: 0.35, metalness: 0.35 });
    const winMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.92 });
    for (let car = -1; car <= 1; car++) {
      const carG = new THREE.Group();
      carG.add(new THREE.Mesh(new THREE.BoxGeometry(10.8, 2.8, 3.2), bodyMat));
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(10.85, 0.55, 3.26), purpleMat); stripe.position.y = -0.35; carG.add(stripe);
      const win = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.95, 3.24), winMat); win.position.y = 0.4; carG.add(win);
      carG.position.x = car * 11.5; train.add(carG);
    }
    train.position.set(mx - 35, 10.5, mz); this.metroTrain = train; this.scene.add(train);
    this.lootSpawns.push({ x: mx - 12, z: mz + 8 }, { x: mx + 12, z: mz + 8 }, { x: mx - 50, z: mz + 9 });
  }

  async loadRealOSMBuildings() {
    this.onMapStatus?.('LOADING OSM 3D...');
    const { buildings: elements, roads: roadWays } = await fetchBengaluruOSMData(HALF_WORLD);
    if (!elements || elements.length === 0) { this.onMapStatus?.('REAL MAP + LANDMARKS'); return; }

    // 1. Real curved 3D asphalt roads with bump maps & lane markings
    const roadMat = new THREE.MeshStandardMaterial({ map: this.tex.asphalt, bumpMap: this.tex.asphaltBump, bumpScale: 0.04, roughness: 0.88, metalness: 0.04 });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf4efe1 });
    let roadCount = 0;
    for (const rw of roadWays.slice(0, 260)) {
      const geom = rw.geometry; if (!geom || geom.length < 2) continue;
      const hwType = rw.tags?.highway || 'residential';
      const width = hwType === 'primary' || hwType === 'trunk' || hwType === 'motorway' ? 6.2 : hwType === 'secondary' ? 5.0 : hwType === 'tertiary' ? 4.2 : 3.2;
      const major = width >= 5.0;
      for (let i = 0; i < geom.length - 1; i++) {
        const a = latLonToWorld(geom[i].lat, geom[i].lon), b = latLonToWorld(geom[i + 1].lat, geom[i + 1].lon);
        if (Math.abs(a.x) > HALF_WORLD && Math.abs(b.x) > HALF_WORLD) continue;
        const dx = b.x - a.x, dz = b.z - a.z, segLen = Math.hypot(dx, dz);
        if (segLen < 0.8) continue;
        const ang = Math.atan2(dx, dz);
        const seg = new THREE.Mesh(new THREE.PlaneGeometry(width, segLen + 0.6), roadMat);
        seg.rotation.order = 'YXZ'; seg.rotation.x = -Math.PI / 2; seg.rotation.y = ang;
        seg.position.set((a.x + b.x) * 0.5, 0.06, (a.z + b.z) * 0.5); seg.receiveShadow = true; this.scene.add(seg);
        if (major && segLen > 4) {
          const line = new THREE.Mesh(new THREE.PlaneGeometry(0.18, segLen * 0.55), lineMat);
          line.rotation.order = 'YXZ'; line.rotation.x = -Math.PI / 2; line.rotation.y = ang;
          line.position.set((a.x + b.x) * 0.5, 0.075, (a.z + b.z) * 0.5); this.scene.add(line);
        }
      }
      roadCount++;
    }

    // 2. Real extruded 3D buildings with bump-mapped PBR facades!
    const matGlass = new THREE.MeshStandardMaterial({ map: this.tex.glassTower, roughness: 0.16, metalness: 0.78 });
    const matCream = new THREE.MeshStandardMaterial({ map: this.tex.facadeCream, bumpMap: this.tex.facadeBump, bumpScale: 0.08, roughness: 0.82 });
    const matTerra = new THREE.MeshStandardMaterial({ map: this.tex.facadeTerracotta, bumpMap: this.tex.facadeBump, bumpScale: 0.08, roughness: 0.84 });
    const matRoof = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.86 });
    const heroAreas = [this.poiById('vidhana'), this.poiById('highcourt'), this.poiById('chinnaswamy'), this.poiById('ubcity')];

    let count = 0;
    for (const el of elements) {
      if (count >= 420) break;
      const geom = el.geometry; if (!geom || geom.length < 3) continue;
      let cx = 0, cz = 0;
      const pts = geom.map((pt) => { const w = latLonToWorld(pt.lat, pt.lon); cx += w.x; cz += w.z; return w; });
      cx /= pts.length; cz /= pts.length;
      if (Math.abs(cx) > HALF_WORLD - 12 || Math.abs(cz) > HALF_WORLD - 12) continue;
      if (heroAreas.some((h) => h && Math.hypot(cx - h.x, cz - h.z) < (h.id === 'chinnaswamy' ? 44 : 28))) continue;
      const tags = el.tags || {}, levels = parseFloat(tags['building:levels']) || 0;
      const rawH = parseFloat(tags.height) || (levels > 0 ? levels * 3.4 : (3.8 + (count % 5) * 1.4));
      const h = Math.max(3.5, Math.min(34, rawH * 0.65));
      const shape = new THREE.Shape();
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      pts.forEach((p, idx) => {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
        if (idx === 0) shape.moveTo(p.x, -p.z); else shape.lineTo(p.x, -p.z);
      });
      const wSpan = maxX - minX, dSpan = maxZ - minZ;
      if (wSpan < 2.2 || dSpan < 2.2 || wSpan > 110 || dSpan > 110) continue;
      const extrudeGeo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      extrudeGeo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(extrudeGeo, [matRoof, h > 15 ? matGlass : (count % 3 === 0 ? matTerra : matCream)]);
      mesh.castShadow = h < 22; mesh.receiveShadow = true; this.scene.add(mesh);
      this.colliders.push({ minX: cx - wSpan * 0.42, maxX: cx + wSpan * 0.42, minZ: cz - dSpan * 0.42, maxZ: cz + dSpan * 0.42, minY: 0, maxY: h, kind: 'osm', destructible: false });
      this.buildingFootprints.push({ x: cx, z: cz, w: wSpan, d: dSpan });
      count++;
    }
    this.osmLoaded = true;
    this.onMapStatus?.(`REAL BLR · ${count} BLDG · ${roadCount} ROADS`);
  }

  // Organic multi-branch botanical tree with bark texture & alpha-cutout leafy clusters!
  addTree(x, z, isPink = false) {
    const g = new THREE.Group();
    const barkMat = new THREE.MeshStandardMaterial({ map: this.tex.bark, roughness: 0.94 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.42, 4.4, 8), barkMat);
    trunk.position.y = 2.2; trunk.castShadow = true; g.add(trunk);

    const leafMat = new THREE.MeshStandardMaterial({ map: isPink ? this.tex.leafPink : this.tex.leafGreen, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85 });
    [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3].forEach((ang, i) => {
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 2.4, 6), barkMat);
      br.position.set(Math.cos(ang) * 0.7, 3.8 + i * 0.15, Math.sin(ang) * 0.7);
      br.rotation.z = -Math.cos(ang) * 0.55; br.rotation.x = Math.sin(ang) * 0.55; g.add(br);
      const card1 = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.2), leafMat);
      card1.position.set(Math.cos(ang) * 1.4, 5.1 + (i % 2) * 0.4, Math.sin(ang) * 1.4); card1.rotation.y = ang + 0.3; card1.castShadow = true;
      const card2 = card1.clone(); card2.rotation.y = ang + Math.PI / 2; g.add(card1, card2);
    });
    const topCard = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 5.6), leafMat);
    topCard.rotation.x = -Math.PI / 2; topCard.position.y = 6.2; g.add(topCard);
    g.position.set(x, 0, z); this.scene.add(g);
    this.colliders.push({ minX: x - 0.42, maxX: x + 0.42, minZ: z - 0.42, maxZ: z + 0.42, minY: 0, maxY: 4.2, kind: 'tree', destructible: false });
  }

  buildCubbonParkTrees() {
    const cp = this.poiById('cubbon'), rand = makeSeededRandom(1297);
    for (let i = 0; i < 42; i++) {
      const a = rand() * Math.PI * 2, r = 10 + rand() * 54;
      const tx = cp.x + Math.cos(a) * r, tz = cp.z + Math.sin(a) * r;
      if (POIS.some((p) => p.id !== 'cubbon' && Math.hypot(tx - p.x, tz - p.z) < 28)) continue;
      this.addTree(tx, tz, rand() > 0.62);
    }
  }

  addAutoRickshaw(x, z, rotY = 0) {
    const g = new THREE.Group();
    const green = new THREE.MeshStandardMaterial({ color: 0x0f7a38, roughness: 0.42, metalness: 0.35 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.25 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.7 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.1, metalness: 0.9 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.88, 2.6), green); base.position.y = 0.64;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.8, 1.65), yellow); hood.position.set(0, 1.42, 0.25);
    const wind = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.56, 0.12), glass); wind.position.set(0, 1.32, -0.62);
    const wGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.18, 10); wGeo.rotateZ(Math.PI / 2);
    const wf = new THREE.Mesh(wGeo, dark); wf.position.set(0, 0.24, -0.95);
    const wbl = new THREE.Mesh(wGeo, dark); wbl.position.set(-0.66, 0.24, 0.78);
    const wbr = new THREE.Mesh(wGeo, dark); wbr.position.set(0.66, 0.24, 0.78);
    g.add(base, hood, wind, wf, wbl, wbr); g.position.set(x, 0, z); g.rotation.y = rotY; this.scene.add(g);
    this.colliders.push({ minX: x - 1.0, maxX: x + 1.0, minZ: z - 1.3, maxZ: z + 1.3, minY: 0, maxY: 1.85, kind: 'solid', destructible: false });
  }

  addBMTCBus(x, z, rotY = 0) {
    const g = new THREE.Group();
    const blue = new THREE.MeshStandardMaterial({ color: 0x0b5cab, roughness: 0.35, metalness: 0.42 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.25 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x111418, roughness: 0.8 });
    const lower = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.35, 9.6), blue); lower.position.y = 1.1; lower.castShadow = true;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(2.58, 1.55, 9.56), white); upper.position.y = 2.55; upper.castShadow = true;
    const wins = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.95, 8.6), glass); wins.position.y = 2.55;
    const wGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.3, 12); wGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [[-1.26, -2.9], [1.26, -2.9], [-1.26, 2.8], [1.26, 2.8]]) { const w = new THREE.Mesh(wGeo, dark); w.position.set(wx, 0.46, wz); g.add(w); }
    g.add(lower, upper, wins); g.position.set(x, 0, z); g.rotation.y = rotY; this.scene.add(g);
    const hw = Math.abs(Math.cos(rotY)) * 1.4 + Math.abs(Math.sin(rotY)) * 4.8, hd = Math.abs(Math.sin(rotY)) * 1.4 + Math.abs(Math.cos(rotY)) * 4.8;
    this.colliders.push({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd, minY: 0, maxY: 3.4, kind: 'solid', destructible: false });
  }

  buildVehiclesAndCover() {
    for (const [lat, lon, rot] of [[12.9766, 77.5994, 0.1], [12.9752, 77.6032, 1.5], [12.9722, 77.5972, 1.52], [12.9735, 77.6064, 0.12]]) { const p = latLonToWorld(lat, lon); this.addBMTCBus(p.x, p.z, rot); }
    for (const [lat, lon, rot] of [[12.9782, 77.5968, 0.4], [12.9758, 77.5978, 1.2], [12.9746, 77.6012, 1.6], [12.9729, 77.5948, 0.8], [12.9742, 77.6062, 0.2], [12.9788, 77.5920, 2.0]]) { const p = latLonToWorld(lat, lon); this.addAutoRickshaw(p.x, p.z, rot); }
  }

  buildLootGrid() {
    const rand = makeSeededRandom(404);
    for (const poi of POIS) for (let i = 0; i < 6; i++) { const a = rand() * Math.PI * 2, r = 10 + rand() * 34; this.lootSpawns.push({ x: poi.x + Math.cos(a) * r, z: poi.z + Math.sin(a) * r }); }
    for (let i = 0; i < 42; i++) this.lootSpawns.push({ x: (rand() - 0.5) * WORLD_SIZE * 0.78, z: (rand() - 0.5) * WORLD_SIZE * 0.78 });
  }

  buildZoneVisuals() {
    this.zoneTex = makeZoneTexture();
    this.zoneWall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 95, 64, 1, true), new THREE.MeshBasicMaterial({ map: this.zoneTex, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.zoneWall.position.y = 40; this.scene.add(this.zoneWall);
    const ringGeo = new THREE.RingGeometry(0.988, 1.0, 64); ringGeo.rotateX(-Math.PI / 2);
    this.nextZoneRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false }));
    this.nextZoneRing.position.y = 1.6; this.scene.add(this.nextZoneRing);
  }

  updateZoneVisuals(dt, zone) {
    if (this.zoneTex) { this.zoneTex.offset.x += dt * 0.04; this.zoneTex.offset.y -= dt * 0.08; }
    this.zoneWall.position.set(zone.cx, 40, zone.cz); this.zoneWall.scale.set(Math.max(0.5, zone.currentRadius), 1, Math.max(0.5, zone.currentRadius));
    this.nextZoneRing.position.set(zone.nextCx, 1.6, zone.nextCz); this.nextZoneRing.scale.set(Math.max(0.5, zone.nextRadius), 1, Math.max(0.5, zone.nextRadius));
    this.nextZoneRing.visible = zone.nextRadius > 1;
  }

  buildDropPlane() {
    const g = new THREE.Group(), hull = new THREE.MeshStandardMaterial({ color: 0x3b4856, roughness: 0.35, metalness: 0.65 }), stripe = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(5.2, 4.0, 22), hull));
    const nose = new THREE.Mesh(new THREE.ConeGeometry(2.6, 5.2, 10), stripe); nose.rotation.x = -Math.PI / 2; nose.position.z = -13.6; g.add(nose);
    const wings = new THREE.Mesh(new THREE.BoxGeometry(36, 0.6, 5.4), hull); wings.position.set(0, 0.5, -1.5); g.add(wings);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(12, 0.45, 3.2), stripe); tail.position.set(0, 1.1, 10); g.add(tail);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.5, 5.0, 3.4), stripe); fin.position.set(0, 3.0, 9.6); g.add(fin);
    g.visible = false; this.planeGroup = g; this.scene.add(g);
  }

  spawnGlooWall(x, z, yaw, idOverride = null) {
    const id = idOverride || this.nextGlooId++, w = 4.6, h = 2.65, thick = 0.55;
    const mat = new THREE.MeshStandardMaterial({ map: this.tex.glooHex, color: 0x5be0ff, emissive: 0x0b4f6c, emissiveIntensity: 0.42, roughness: 0.18, metalness: 0.35, transparent: true, opacity: 0.92 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, thick), mat);
    mesh.position.set(x, h / 2, z); mesh.rotation.y = yaw; mesh.castShadow = true; mesh.receiveShadow = true; this.scene.add(mesh);
    const halfX = (w * Math.abs(Math.cos(yaw)) + thick * Math.abs(Math.sin(yaw))) * 0.5, halfZ = (w * Math.abs(Math.sin(yaw)) + thick * Math.abs(Math.cos(yaw))) * 0.5;
    const col = { minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ, minY: 0, maxY: h, kind: 'gloo', destructible: true, hp: 260, maxHp: 260, mesh, id, life: 32 };
    this.colliders.push(col); this.glooWalls.push(col); return col;
  }

  damageGlooWall(col, amount) {
    if (!col || !col.destructible) return false;
    col.hp -= amount;
    if (col.mesh) { const ratio = Math.max(0.1, col.hp / col.maxHp); col.mesh.material.opacity = 0.42 + 0.5 * ratio; col.mesh.material.color.setHex(ratio < 0.4 ? 0xb4f3ff : 0x5be0ff); }
    if (col.hp <= 0) { this.removeGlooWall(col); return true; } return false;
  }

  removeGlooWall(col) {
    if (col.mesh) { this.scene.remove(col.mesh); col.mesh.geometry.dispose(); col.mesh.material.dispose(); col.mesh = null; }
    this.colliders = this.colliders.filter((c) => c !== col); this.glooWalls = this.glooWalls.filter((c) => c !== col);
  }
  clearGlooWalls() { for (const gw of [...this.glooWalls]) this.removeGlooWall(gw); }

  update(dt, time) {
    if (this.metroTrain) { const mg = this.poiById('mgmetro'); this.metroTrain.position.x = mg.x - 40 + Math.sin(time * 0.22) * 52; }
    if (this.flagMesh) this.flagMesh.rotation.y = Math.sin(time * 2.2) * 0.2;
    for (const gw of [...this.glooWalls]) { gw.life -= dt; if (gw.life <= 0) this.removeGlooWall(gw); }
  }

  resolveMovement(pos, radius, height) {
    const bound = HALF_WORLD - 12;
    pos.x = Math.max(-bound, Math.min(bound, pos.x)); pos.z = Math.max(-bound, Math.min(bound, pos.z));
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (c.kind === 'roof' || pos.y >= c.maxY - 0.1 || pos.y + height <= c.minY + 0.05) continue;
      const closestX = Math.max(c.minX, Math.min(pos.x, c.maxX)), closestZ = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      const dx = pos.x - closestX, dz = pos.z - closestZ, distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) { const push = radius - dist; pos.x += (dx / dist) * push; pos.z += (dz / dist) * push; }
        else {
          const left = pos.x - c.minX, right = c.maxX - pos.x, back = pos.z - c.minZ, front = c.maxZ - pos.z, m = Math.min(left, right, back, front);
          if (m === left) pos.x = c.minX - radius; else if (m === right) pos.x = c.maxX + radius; else if (m === back) pos.z = c.minZ - radius; else pos.z = c.maxZ + radius;
        }
      }
    }
  }

  raycastColliders(origin, dir, maxDist) {
    let bestT = maxDist, bestCol = null;
    const invX = Math.abs(dir.x) > 1e-6 ? 1 / dir.x : 1e9, invY = Math.abs(dir.y) > 1e-6 ? 1 / dir.y : 1e9, invZ = Math.abs(dir.z) > 1e-6 ? 1 / dir.z : 1e9;
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      const t1 = (c.minX - origin.x) * invX, t2 = (c.maxX - origin.x) * invX;
      const t3 = (c.minY - origin.y) * invY, t4 = (c.maxY - origin.y) * invY;
      const t5 = (c.minZ - origin.z) * invZ, t6 = (c.maxZ - origin.z) * invZ;
      const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4), Math.min(t5, t6));
      const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4), Math.max(t5, t6));
      if (tmax >= 0 && tmin <= tmax && tmin >= 0 && tmin < bestT) { bestT = tmin; bestCol = c; }
    }
    if (dir.y < -1e-5 && origin.y > 0) { const tg = -origin.y / dir.y; if (tg > 0 && tg < bestT) { bestT = tg; bestCol = null; } }
    return { hit: bestT < maxDist, dist: bestT, collider: bestCol, point: new THREE.Vector3(origin.x + dir.x * bestT, origin.y + dir.y * bestT, origin.z + dir.z * bestT) };
  }
}
