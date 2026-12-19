import * as THREE from 'three';
import { WORLD_SIZE, HALF_WORLD, POIS, WATER_LEVEL, ULSOOR_LAKE } from './config.js';
import { createTextures, createSignTexture } from './textures.js';

// Deterministic city terrain heightfield with flat urban plateau & Ulsoor Lake basin
export function getTerrainHeight(x, z) {
  // Ulsoor Lake elliptical basin
  const lx = (x - ULSOOR_LAKE.cx) / ULSOOR_LAKE.rx;
  const lz = (z - ULSOOR_LAKE.cz) / ULSOOR_LAKE.rz;
  const lDist = Math.sqrt(lx * lx + lz * lz);
  if (lDist < 1.18) {
    if (lDist < 0.28) return 1.15; // Central landscaped lake island
    if (lDist < 0.92) return -1.8; // Lake water bed
    const t = (lDist - 0.92) / 0.26;
    return -1.8 + t * 3.2; // Smooth bank slope
  }

  // Outer city boundary subtle hills
  const edge = Math.max(0, (Math.max(Math.abs(x), Math.abs(z)) - 118) / 22);
  const hills = edge * edge * 4.5;

  // Flat Bengaluru plateau (y = 1.4) so roads, buildings, buses & autos sit flush
  return 1.4 + hills + Math.sin(x * 0.018) * Math.cos(z * 0.018) * 0.08;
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
  grad.addColorStop(0, 'rgba(30, 170, 255, 0.06)');
  grad.addColorStop(0.7, 'rgba(46, 196, 241, 0.25)');
  grad.addColorStop(1, 'rgba(130, 235, 255, 0.62)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(190, 245, 255, 0.3)';
  ctx.lineWidth = 2;
  for (let y = 0; y < 256; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
  }
  for (let x = 0; x < 256; x += 32) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 2);
  return tex;
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.tex = createTextures();
    this.colliders = [];
    this.glooWalls = [];
    this.lootSpawns = [];
    this.buildingFootprints = [];
    this.roads = []; // for minimap
    this.metroLine = { x: 64, z1: -32, z2: 60 }; // for minimap
    this.waterMesh = null;
    this.zoneWall = null;
    this.nextZoneRing = null;
    this.planeGroup = null;
    this.metroTrain = null;
    this.flagMesh = null;
    this.zoneTex = null;
    this.nextGlooId = 1;

    this.buildSkyAndLights();
    this.buildTerrain();
    this.buildUlsoorLake();
    this.buildRoads();
    this.buildVidhanaSoudha();
    this.buildCubbonPark();
    this.buildMGRoadMetro();
    this.buildUBCity();
    this.buildElectronicCity();
    this.buildKRMarket();
    this.buildVehiclesAndCover();
    this.buildCityTrees();
    this.buildZoneVisuals();
    this.buildDropPlane();
  }

  buildSkyAndLights() {
    this.scene.background = new THREE.Color(0xa6cbe3);
    this.scene.fog = new THREE.FogExp2(0xd5dee6, 0.0036);

    // Sky dome gradient
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(360, 24, 16),
      new THREE.MeshBasicMaterial({ map: this.tex.skyTex, side: THREE.BackSide, fog: false })
    );
    this.scene.add(skyDome);

    // Warm golden-afternoon Bengaluru hemisphere + directional sunlight
    const hemi = new THREE.HemisphereLight(0xdceeff, 0x615e52, 1.0);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffedd2, 2.0);
    sun.position.set(105, 118, 72);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 340;
    const sc = 132;
    sun.shadow.camera.left = -sc;
    sun.shadow.camera.right = sc;
    sun.shadow.camera.top = sc;
    sun.shadow.camera.bottom = -sc;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    // Soft glowing sun disc
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(9, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xfff3c8, fog: false })
    );
    sunDisc.position.set(210, 160, 120);
    this.scene.add(sunDisc);

    // Soft realistic clouds
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.68, fog: false });
    const rand = makeSeededRandom(55);
    for (let i = 0; i < 18; i++) {
      const cloud = new THREE.Group();
      const parts = 3 + Math.floor(rand() * 3);
      for (let p = 0; p < parts; p++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(7 + rand() * 5, 8, 6), cloudMat);
        puff.position.set((p - 1.2) * 8, rand() * 1.8, (rand() - 0.5) * 5);
        puff.scale.set(1.3, 0.34, 0.9);
        cloud.add(puff);
      }
      cloud.position.set((rand() - 0.5) * 340, 82 + rand() * 24, (rand() - 0.5) * 340);
      this.scene.add(cloud);
    }
  }

  buildTerrain() {
    const segs = 120;
    const geo = new THREE.PlaneGeometry(WORLD_SIZE + 80, WORLD_SIZE + 80, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, getTerrainHeight(pos.getX(i), pos.getZ(i)));
    }
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: this.tex.grass,
      roughness: 0.95,
      metalness: 0.02,
    });

    const terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    this.scene.add(terrain);
  }

  buildUlsoorLake() {
    // Realistic shimmering lake water
    const waterGeo = new THREE.CircleGeometry(1, 48);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      map: this.tex.water,
      color: 0x1a7294,
      roughness: 0.16,
      metalness: 0.55,
      transparent: true,
      opacity: 0.9,
    });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.set(ULSOOR_LAKE.cx, WATER_LEVEL + 0.65, ULSOOR_LAKE.cz);
    water.scale.set(ULSOOR_LAKE.rx * 0.98, 1, ULSOOR_LAKE.rz * 0.98);
    water.receiveShadow = true;
    this.waterMesh = water;
    this.scene.add(water);

    // Concrete lakeside promenade ring & railings
    const rimCount = 28;
    const postMat = new THREE.MeshStandardMaterial({ color: 0xbcb6aa, roughness: 0.85 });
    for (let i = 0; i < rimCount; i++) {
      const a = (i / rimCount) * Math.PI * 2;
      const rx = ULSOOR_LAKE.cx + Math.cos(a) * (ULSOOR_LAKE.rx * 1.05);
      const rz = ULSOOR_LAKE.cz + Math.sin(a) * (ULSOOR_LAKE.rz * 1.05);
      const bollard = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 0.7), postMat);
      bollard.position.set(rx, 1.7, rz);
      bollard.rotation.y = -a;
      bollard.castShadow = true;
      this.scene.add(bollard);
    }

    // Small landscaped island in the center of Ulsoor Lake
    this.addTree(ULSOOR_LAKE.cx - 2, ULSOOR_LAKE.cz, true);
    this.addTree(ULSOOR_LAKE.cx + 3, ULSOOR_LAKE.cz + 2, false);
    this.lootSpawns.push({ x: ULSOOR_LAKE.cx + 1, z: ULSOOR_LAKE.cz - 2 });
    this.lootSpawns.push({ x: ULSOOR_LAKE.cx - 32, z: ULSOOR_LAKE.cz + 26 });
  }

  addRoad(cx, cz, w, d) {
    const y = 1.44;
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.tex.asphalt,
      bumpMap: this.tex.asphaltBump,
      bumpScale: 0.05,
      roughness: 0.86,
      metalness: 0.04,
    });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), roadMat);
    slab.position.set(cx, y, cz);
    slab.receiveShadow = true;
    this.scene.add(slab);

    // Sidewalks
    const swMat = new THREE.MeshStandardMaterial({ map: this.tex.concrete, roughness: 0.9 });
    const isHorizontal = w > d;
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xf0ead6 });
    const medMat = new THREE.MeshBasicMaterial({ color: 0xe6b830 });

    if (isHorizontal) {
      const sw1 = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, 1.8), swMat);
      sw1.position.set(cx, y + 0.05, cz - d / 2 - 0.9);
      sw1.receiveShadow = true;
      const sw2 = sw1.clone();
      sw2.position.z = cz + d / 2 + 0.9;
      this.scene.add(sw1, sw2);

      // Center yellow divider
      const med = new THREE.Mesh(new THREE.PlaneGeometry(w - 2, 0.22), medMat);
      med.rotation.x = -Math.PI / 2;
      med.position.set(cx, y + 0.08, cz);
      this.scene.add(med);

      // Dashed white lane lines
      for (let x = cx - w / 2 + 6; x < cx + w / 2 - 4; x += 9) {
        for (const off of [-d * 0.26, d * 0.26]) {
          const dash = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.16), dashMat);
          dash.rotation.x = -Math.PI / 2;
          dash.position.set(x, y + 0.08, cz + off);
          this.scene.add(dash);
        }
      }
      // Street lamps
      for (let x = cx - w / 2 + 16; x < cx + w / 2 - 12; x += 28) {
        this.addStreetLamp(x, cz - d / 2 - 1.2);
        this.addStreetLamp(x + 14, cz + d / 2 + 1.2);
      }
    } else {
      const sw1 = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.24, d), swMat);
      sw1.position.set(cx - w / 2 - 0.9, y + 0.05, cz);
      sw1.receiveShadow = true;
      const sw2 = sw1.clone();
      sw2.position.x = cx + w / 2 + 0.9;
      this.scene.add(sw1, sw2);

      const med = new THREE.Mesh(new THREE.PlaneGeometry(0.22, d - 2), medMat);
      med.rotation.x = -Math.PI / 2;
      med.position.set(cx, y + 0.08, cz);
      this.scene.add(med);

      for (let z = cz - d / 2 + 6; z < cz + d / 2 - 4; z += 9) {
        for (const off of [-w * 0.26, w * 0.26]) {
          const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 3.8), dashMat);
          dash.rotation.x = -Math.PI / 2;
          dash.position.set(cx + off, y + 0.08, z);
          this.scene.add(dash);
        }
      }
    }

    this.roads.push({ x: cx, z: cz, w, d });
  }

  addStreetLamp(x, z) {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c3238, roughness: 0.4, metalness: 0.7 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff0c2 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.8, 6), poleMat);
    pole.position.set(x, 4.3, z);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.09, 0.12), poleMat);
    arm.position.set(x + 0.5, 7.1, z);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, 0.2), bulbMat);
    bulb.position.set(x + 0.95, 7.02, z);
    this.scene.add(pole, arm, bulb);
  }

  buildRoads() {
    // Major Bengaluru arterial roads
    this.addRoad(0, 26, 224, 11);      // Kasturba / MG Road East-West
    this.addRoad(-20, -18, 178, 10.5); // Ambedkar Veedhi (in front of Vidhana Soudha)
    this.addRoad(-28, 12, 10.5, 200);  // KR Market / UB City North-South Avenue
    this.addRoad(34, 14, 10.5, 204);   // Brigade / E-City Corridor
  }

  addSolidBox(x, y, z, w, h, d, materialOrColor, opts = {}) {
    const mat = (materialOrColor && materialOrColor.isMaterial)
      ? materialOrColor
      : new THREE.MeshStandardMaterial({
          color: materialOrColor,
          roughness: opts.roughness ?? 0.78,
          metalness: opts.metalness ?? 0.08,
        });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = opts.castShadow !== false;
    mesh.receiveShadow = true;
    if (opts.rotY) mesh.rotation.y = opts.rotY;
    this.scene.add(mesh);

    if (!opts.noCollide) {
      this.colliders.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minZ: z - d / 2,
        maxZ: z + d / 2,
        minY: y,
        maxY: y + h,
        kind: opts.kind || 'solid',
        destructible: false,
        mesh,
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

  addEnterableBuilding(cx, cz, w, d, h, facadeTex, roofColor = 0x5d6065, addWaterTank = true) {
    const gy = 1.4;
    const t = 0.55;
    const doorW = 3.2;
    const wallMat = new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.78, metalness: 0.05 });

    this.addSolidBox(cx, gy, cz, w, 0.16, d, 0x8f8a80, { noCollide: true, castShadow: false });
    this.addSolidBox(cx, gy + 0.16, cz - d / 2 + t / 2, w, h, t, wallMat);
    this.addSolidBox(cx + w / 2 - t / 2, gy + 0.16, cz, t, h, d - t * 2, wallMat);

    const sideLen = Math.max(1.2, (d - doorW) / 2);
    this.addSolidBox(cx - w / 2 + t / 2, gy + 0.16, cz - doorW / 2 - sideLen / 2, t, h, sideLen, wallMat);
    this.addSolidBox(cx - w / 2 + t / 2, gy + 0.16, cz + doorW / 2 + sideLen / 2, t, h, sideLen, wallMat);

    const frontLen = Math.max(1.2, (w - doorW) / 2);
    this.addSolidBox(cx - doorW / 2 - frontLen / 2, gy + 0.16, cz + d / 2 - t / 2, frontLen, h, t, wallMat);
    this.addSolidBox(cx + doorW / 2 + frontLen / 2, gy + 0.16, cz + d / 2 - t / 2, frontLen, h, t, wallMat);

    // Flat Bengaluru terrace roof with parapet
    this.addSolidBox(cx, gy + h + 0.16, cz, w + 0.8, 0.42, d + 0.8, roofColor, { kind: 'roof' });

    if (addWaterTank) {
      // Iconic black rooftop Sintex-style water tank
      const tank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.65, 0.65, 1.15, 12),
        new THREE.MeshStandardMaterial({ color: 0x1e2124, roughness: 0.45 })
      );
      tank.position.set(cx + w * 0.25, gy + h + 1.15, cz - d * 0.2);
      this.scene.add(tank);
    }

    this.buildingFootprints.push({ x: cx, z: cz, w, d, color: '#cbd5e1' });
    this.lootSpawns.push({ x: cx - w * 0.18, z: cz - d * 0.15 });
    this.lootSpawns.push({ x: cx + w * 0.2, z: cz + d * 0.16 });
  }

  // 1. ICONIC VIDHANA SOUDHA (Neo-Dravidian Granite Monument)
  buildVidhanaSoudha() {
    const cx = 0;
    const cz = -52;
    const gy = 1.4;
    const granite = new THREE.MeshStandardMaterial({ map: this.tex.vidhanaFacade, roughness: 0.72, metalness: 0.08 });
    const stoneTrim = new THREE.MeshStandardMaterial({ color: 0xcbbda6, roughness: 0.76, metalness: 0.06 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xdccfb8, roughness: 0.6, metalness: 0.12 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4a438, roughness: 0.28, metalness: 0.85 });

    // Paved granite ceremonial plaza
    this.addSolidBox(cx, gy, cz + 14, 56, 0.14, 24, this.tex.concrete ? new THREE.MeshStandardMaterial({ map: this.tex.concrete, roughness: 0.88 }) : 0xbcb6aa, { noCollide: true, castShadow: false });

    // Main grand legislative block
    this.addSolidBox(cx, gy, cz, 44, 12.5, 16, granite);
    this.addSolidBox(cx - 19, gy, cz + 3, 8, 13.5, 18, granite);
    this.addSolidBox(cx + 19, gy, cz + 3, 8, 13.5, 18, granite);

    // Sweeping front staircase steps
    for (let s = 0; s < 4; s++) {
      this.addSolidBox(cx, gy + s * 0.25, cz + 9.2 + (3 - s) * 0.8, 18, 0.35, 1.0, stoneTrim, { noCollide: true });
    }

    // Tall fluted colonnade pillars across the front portico
    for (let i = -3; i <= 3; i++) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 10.5, 10), stoneTrim);
      col.position.set(cx + i * 2.4, gy + 5.8, cz + 8.5);
      col.castShadow = true;
      this.scene.add(col);
    }

    // Cornice ledge
    this.addSolidBox(cx, gy + 12.4, cz, 46.5, 0.95, 17.5, stoneTrim, { noCollide: true });

    // Grand Central Dome + Spire + Ashoka Finial
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.2, 4.2, 20), stoneTrim);
    drum.position.set(cx, gy + 15.2, cz);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(5.5, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
    dome.position.set(cx, gy + 17.1, cz);
    dome.castShadow = true;
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.7, 3.8, 8), goldMat);
    finial.position.set(cx, gy + 24.2, cz);
    this.scene.add(drum, dome, finial);

    // 4 Corner Cupolas (Chhatris)
    for (const [dx, dz] of [[-19, 3], [19, 3], [-19, -4], [19, -4]]) {
      const cDrum = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.3, 2.2, 12), stoneTrim);
      cDrum.position.set(cx + dx, gy + 14.6, cz + dz);
      const cDome = new THREE.Mesh(new THREE.SphereGeometry(2.1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
      cDome.position.set(cx + dx, gy + 15.6, cz + dz);
      this.scene.add(cDrum, cDome);
    }

    // Flagpole in front of Vidhana Soudha
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 15, 8), new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.7 }));
    pole.position.set(cx, gy + 7.5, cz + 21);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 2.2),
      new THREE.MeshBasicMaterial({ color: 0xff8c1a, side: THREE.DoubleSide })
    );
    flag.position.set(cx + 1.9, gy + 13.7, cz + 21);
    this.flagMesh = flag;
    this.scene.add(pole, flag);

    // Signage
    this.addSignBoard(cx, gy + 11.4, cz + 8.12, 14, 2.1, 0, 'VIDHANA SOUDHA', 'GOVERNMENT WORK IS GOD\'S WORK', '#4c3e2f', '#ffd166');

    this.buildingFootprints.push({ x: cx, z: cz, w: 46, d: 18, color: '#e6d8c3' });
    this.lootSpawns.push({ x: -12, z: cz + 15 }, { x: 12, z: cz + 15 }, { x: 0, z: cz + 19 }, { x: -24, z: cz + 14 }, { x: 24, z: cz + 14 });
  }

  // 2. CUBBON PARK (Central Library, Fountain, Bandstand, Pink Tabebuia Trees!)
  buildCubbonPark() {
    const cx = 0;
    const cz = 4;
    const gy = 1.4;

    // Paved cobblestone park plaza
    const pathMat = new THREE.MeshStandardMaterial({ color: 0xb79f87, roughness: 0.92 });
    this.addSolidBox(cx, gy, cz, 4, 0.08, 30, pathMat, { noCollide: true, castShadow: false });
    this.addSolidBox(cx, gy, cz, 32, 0.08, 4, pathMat, { noCollide: true, castShadow: false });

    // Iconic Red State Central Library (Sheshadri Iyer Memorial Hall)
    this.addEnterableBuilding(-14, 5, 11, 9, 4.3, this.tex.facadeLibraryRed, 0x6e201d, false);
    this.addSignBoard(-14, gy + 4.3, 9.7, 6.2, 1.1, 0, 'CENTRAL LIBRARY', 'CUBBON PARK', '#6e201d', '#fde047');

    // Stone Fountain in the middle of Cubbon Park
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.5, 0.75, 20),
      new THREE.MeshStandardMaterial({ color: 0xa59f94, roughness: 0.8 })
    );
    rim.position.set(cx, gy + 0.37, cz);
    rim.castShadow = true;
    const waterPool = new THREE.Mesh(
      new THREE.CylinderGeometry(2.75, 2.75, 0.65, 20),
      new THREE.MeshStandardMaterial({ color: 0x2299cc, roughness: 0.15, metalness: 0.5 })
    );
    waterPool.position.set(cx, gy + 0.45, cz);
    const spout = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.45, 2.4, 10),
      new THREE.MeshStandardMaterial({ color: 0xb5afa3, roughness: 0.65 })
    );
    spout.position.set(cx, gy + 1.3, cz);
    this.scene.add(rim, waterPool, spout);
    this.colliders.push({
      minX: cx - 3.2, maxX: cx + 3.2, minZ: cz - 3.2, maxZ: cz + 3.2,
      minY: gy, maxY: gy + 1.2, kind: 'solid', destructible: false,
    });

    // Octagonal Bandstand Gazebo
    const bx = 14;
    const bz = 5;
    const gBase = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.6, 8), new THREE.MeshStandardMaterial({ color: 0xc8c0b4, roughness: 0.85 }));
    gBase.position.set(bx, gy + 0.3, bz);
    const gRoof = new THREE.Mesh(new THREE.ConeGeometry(4.0, 2.2, 8), new THREE.MeshStandardMaterial({ color: 0x2f5e41, roughness: 0.65 }));
    gRoof.position.set(bx, gy + 4.4, bz);
    this.scene.add(gBase, gRoof);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.1, 8), new THREE.MeshStandardMaterial({ color: 0xffffff }));
      p.position.set(bx + Math.cos(a) * 2.8, gy + 2.0, bz + Math.sin(a) * 2.8);
      this.scene.add(p);
    }

    // Lush Cubbon Park pink Tabebuia & rain trees
    const parkTrees = [
      [-8, -7, true], [8, -7, false], [10, 14, true], [-9, 14, false],
      [-21, 14, true], [22, -4, true], [-18, -6, false], [21, 15, false],
    ];
    for (const [tx, tz, pink] of parkTrees) this.addTree(tx, tz, pink);

    this.lootSpawns.push({ x: cx + 4, z: cz + 4 }, { x: bx, z: bz }, { x: -4, z: cz + 12 });
  }

  // 3. MG ROAD & ELEVATED NAMMA METRO (Viaduct + Station + Purple Line Train!)
  buildMGRoadMetro() {
    const mx = 64;
    const gy = 1.4;
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x8f9499, roughness: 0.82 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x767c82, roughness: 0.8 });

    // Concrete elevated viaduct spanning MG Road
    const deck = this.addSolidBox(mx, gy + 7.2, 14, 7.2, 1.4, 92, deckMat, { noCollide: true });
    deck.receiveShadow = true;

    // Viaduct concrete support piers (solid tactical cover!)
    for (let z = -26; z <= 54; z += 16) {
      this.addSolidBox(mx, gy, z, 2.2, 7.4, 2.2, pierMat, { roughness: 0.85 });
    }

    // Elevated MG Road Metro Station Canopy
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x1e4f8c, roughness: 0.35, metalness: 0.4 });
    this.addSolidBox(mx, gy + 11.4, 8, 12.5, 0.7, 26, canopyMat, { noCollide: true });
    this.addSignBoard(mx - 6.35, gy + 10.6, 8, 11, 2.0, -Math.PI / 2, 'MG ROAD METRO', 'NAMMA METRO · PURPLE LINE', '#4c1d73', '#22c55e');

    // Animated Purple Line Metro Train gliding on viaduct!
    const train = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xdbe2e8, roughness: 0.25, metalness: 0.6 });
    const purpleMat = new THREE.MeshStandardMaterial({ color: 0x6b21a8, roughness: 0.35, metalness: 0.35 });
    const winMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.9 });
    for (let car = -1; car <= 1; car++) {
      const carG = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(3.1, 2.7, 10.2), bodyMat);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.18, 0.55, 10.25), purpleMat);
      stripe.position.y = -0.35;
      const win = new THREE.Mesh(new THREE.BoxGeometry(3.16, 0.9, 9.2), winMat);
      win.position.y = 0.4;
      carG.add(body, stripe, win);
      carG.position.z = car * 10.9;
      train.add(carG);
    }
    train.position.set(mx, gy + 10.0, 8);
    this.metroTrain = train;
    this.scene.add(train);

    // Commercial buildings along MG Road
    this.addEnterableBuilding(82, 0, 12, 11, 4.8, this.tex.facadeCream, 0x4b5563);
    this.addSignBoard(75.8, gy + 4.4, 0, 5.5, 1.1, -Math.PI / 2, 'BLR DARSHINI', 'FILTER COFFEE', '#14532d', '#fbbf24');
    this.addEnterableBuilding(50, -8, 10, 9, 4.4, this.tex.facadeMustard, 0x374151);
    this.addEnterableBuilding(82, 39, 13, 10, 5.0, this.tex.facadeTerracotta, 0x3f3f46);

    this.lootSpawns.push({ x: mx + 5, z: 8 }, { x: mx - 5, z: 18 }, { x: 74, z: 16 });
  }

  // 4. UB CITY (Reflective Glass Skyscraper & Luxury Plaza)
  buildUBCity() {
    const cx = -56;
    const cz = 46;
    const gy = 1.4;
    const glassMat = new THREE.MeshStandardMaterial({
      map: this.tex.glassTower,
      roughness: 0.14,
      metalness: 0.78,
    });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xd0d7de, roughness: 0.3, metalness: 0.75 });

    // Marble courtyard plaza
    this.addSolidBox(cx, gy, cz, 42, 0.14, 34, 0xcac6be, { noCollide: true, castShadow: false });

    // Soaring stepped UB Tower
    this.addSolidBox(cx - 10, gy, cz - 2, 14, 34, 14, glassMat);
    this.addSolidBox(cx - 10, gy + 34, cz - 2, 10, 7, 10, glassMat, { noCollide: true });
    this.addSolidBox(cx - 10, gy + 41, cz - 2, 11, 1.2, 11, steelMat, { noCollide: true });
    // Annex Tower + Glass Skybridge
    this.addSolidBox(cx + 10, gy, cz + 3, 12, 22, 12, glassMat);
    this.addSolidBox(cx, gy + 14, cz + 1, 11, 3.2, 4.2, glassMat, { noCollide: true });

    // Enterable luxury retail ground floor
    this.addEnterableBuilding(cx + 12, cz + 15, 11, 8, 4.0, this.tex.facadeCream, 0x334155, false);
    this.addSignBoard(cx - 10, gy + 6.5, cz + 5.2, 9.5, 2.0, 0, 'UB CITY', 'BENGALURU LUXURY', '#0f172a', '#38bdf8');

    this.buildingFootprints.push({ x: cx - 10, z: cz - 2, w: 14, d: 14, color: '#38bdf8' });
    this.buildingFootprints.push({ x: cx + 10, z: cz + 3, w: 12, d: 12, color: '#38bdf8' });
    this.lootSpawns.push({ x: cx, z: cz + 8 }, { x: cx - 2, z: cz - 8 }, { x: cx - 18, z: cz + 10 });
  }

  // 5. ELECTRONIC CITY (Modern Twin Glass IT Campus)
  buildElectronicCity() {
    const cx = 64;
    const cz = 74;
    const gy = 1.4;
    const glassMat = new THREE.MeshStandardMaterial({
      map: this.tex.glassTower,
      color: 0xaadfff,
      roughness: 0.16,
      metalness: 0.72,
    });

    this.addSolidBox(cx, gy, cz, 44, 0.14, 34, 0x9aa2a8, { noCollide: true, castShadow: false });
    this.addSolidBox(cx - 11, gy, cz - 4, 15, 20, 12, glassMat);
    this.addSolidBox(cx + 11, gy, cz - 4, 15, 26, 12, glassMat);
    this.addEnterableBuilding(cx, cz + 12, 14, 9, 4.2, this.tex.facadeCream, 0x1e293b);
    this.addSignBoard(cx - 11, gy + 5.6, cz + 2.2, 11, 2.0, 0, 'ELECTRONIC CITY', 'TECH CAMPUS · PHASE 1', '#0c4a6e', '#22d3ee');

    this.buildingFootprints.push({ x: cx - 11, z: cz - 4, w: 15, d: 12, color: '#0ea5e9' });
    this.buildingFootprints.push({ x: cx + 11, z: cz - 4, w: 15, d: 12, color: '#0ea5e9' });
    this.lootSpawns.push({ x: cx, z: cz - 1 }, { x: cx - 16, z: cz + 9 }, { x: cx + 16, z: cz + 9 });
  }

  // 6. KR MARKET (Historic Bazaar, Tarp Stalls & Close-Quarters Lanes)
  buildKRMarket() {
    const cx = -64;
    const cz = -38;
    const gy = 1.4;

    this.addEnterableBuilding(cx - 10, cz - 8, 12, 10, 4.6, this.tex.facadeTerracotta, 0x4b3b30);
    this.addEnterableBuilding(cx + 10, cz + 4, 11, 10, 4.2, this.tex.facadeMustard, 0x52463a);
    this.addSignBoard(cx - 10, gy + 4.9, cz - 2.8, 7.6, 1.5, 0, 'KR MARKET', 'CITY MARKET · EST. 1928', '#7c2d12', '#fde047');

    // Colorful bazaar tarp market stalls (cover + iconic Bangalore market vibe)
    const tarpColors = [0x1d4ed8, 0xea580c, 0x15803d, 0xca8a04];
    const stalls = [
      [cx - 4, cz + 6], [cx + 2, cz + 6], [cx - 4, cz - 1], [cx - 18, cz + 6],
    ];
    stalls.forEach(([sx, sz], i) => {
      const tarp = new THREE.MeshStandardMaterial({ color: tarpColors[i % tarpColors.length], roughness: 0.85 });
      this.addSolidBox(sx, gy + 2.4, sz, 4.2, 0.16, 3.4, tarp, { noCollide: true });
      this.addSolidBox(sx, gy, sz, 3.6, 1.05, 1.6, 0x7c5c3e, { roughness: 0.88 }); // crate counter
    });

    this.lootSpawns.push({ x: cx, z: cz + 2 }, { x: cx - 10, z: cz + 6 }, { x: cx + 8, z: cz - 6 });
  }

  // Realistic Bengaluru Green/Yellow Auto-Rickshaw!
  addAutoRickshaw(x, z, rotY = 0) {
    const gy = 1.48;
    const g = new THREE.Group();
    const green = new THREE.MeshStandardMaterial({ color: 0x0f7a38, roughness: 0.42, metalness: 0.35 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.25 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.7 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.1, metalness: 0.9 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.85, 2.55), green);
    base.position.y = 0.62;
    base.castShadow = true;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.78, 1.65), yellow);
    hood.position.set(0, 1.4, 0.25);
    hood.castShadow = true;
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.56, 0.12), glass);
    windshield.position.set(0, 1.32, -0.62);
    // 3 wheels
    const wGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.18, 10);
    wGeo.rotateZ(Math.PI / 2);
    const wf = new THREE.Mesh(wGeo, dark); wf.position.set(0, 0.24, -0.95);
    const wbl = new THREE.Mesh(wGeo, dark); wbl.position.set(-0.66, 0.24, 0.78);
    const wbr = new THREE.Mesh(wGeo, dark); wbr.position.set(0.66, 0.24, 0.78);
    g.add(base, hood, windshield, wf, wbl, wbr);
    g.position.set(x, gy, z);
    g.rotation.y = rotY;
    this.scene.add(g);

    const hw = Math.abs(Math.cos(rotY)) * 0.75 + Math.abs(Math.sin(rotY)) * 1.3;
    const hd = Math.abs(Math.sin(rotY)) * 0.75 + Math.abs(Math.cos(rotY)) * 1.3;
    this.colliders.push({
      minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd,
      minY: gy, maxY: gy + 1.8, kind: 'solid', destructible: false,
    });
  }

  // Realistic BMTC Bengaluru City Bus (awesome mid-road tactical cover!)
  addBMTCBus(x, z, rotY = 0) {
    const gy = 1.48;
    const g = new THREE.Group();
    const blue = new THREE.MeshStandardMaterial({ color: 0x0b5cab, roughness: 0.35, metalness: 0.4 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.25 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x111418, roughness: 0.8 });

    const lower = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.35, 9.6), blue);
    lower.position.y = 1.1;
    lower.castShadow = true;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(2.58, 1.55, 9.56), white);
    upper.position.y = 2.55;
    upper.castShadow = true;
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
    g.position.set(x, gy, z);
    g.rotation.y = rotY;
    this.scene.add(g);

    const hw = Math.abs(Math.cos(rotY)) * 1.35 + Math.abs(Math.sin(rotY)) * 4.85;
    const hd = Math.abs(Math.sin(rotY)) * 1.35 + Math.abs(Math.cos(rotY)) * 4.85;
    this.colliders.push({
      minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd,
      minY: gy, maxY: gy + 3.4, kind: 'solid', destructible: false,
    });
  }

  addSedan(x, z, rotY = 0, color = 0xcbd5e1) {
    const gy = 1.48;
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.72 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.92 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x111418, roughness: 0.8 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.7, 4.1), bodyMat);
    chassis.position.y = 0.62;
    chassis.castShadow = true;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.62, 2.05), glass);
    cabin.position.set(0, 1.25, 0.15);
    const wGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.22, 10);
    wGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [[-0.92, -1.25], [0.92, -1.25], [-0.92, 1.25], [0.92, 1.25]]) {
      const w = new THREE.Mesh(wGeo, dark);
      w.position.set(wx, 0.3, wz);
      g.add(w);
    }
    g.add(chassis, cabin);
    g.position.set(x, gy, z);
    g.rotation.y = rotY;
    this.scene.add(g);

    const hw = Math.abs(Math.cos(rotY)) * 0.95 + Math.abs(Math.sin(rotY)) * 2.05;
    const hd = Math.abs(Math.sin(rotY)) * 0.95 + Math.abs(Math.cos(rotY)) * 2.05;
    this.colliders.push({
      minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd,
      minY: gy, maxY: gy + 1.6, kind: 'solid', destructible: false,
    });
  }

  buildVehiclesAndCover() {
    // BMTC Buses parked across major roads
    this.addBMTCBus(18, 28, Math.PI / 2);
    this.addBMTCBus(-46, -20, Math.PI / 2);
    this.addBMTCBus(36, 56, 0.08);

    // Classic Bengaluru Auto-Rickshaws
    this.addAutoRickshaw(-16, 23, 1.4);
    this.addAutoRickshaw(48, 24, 1.7);
    this.addAutoRickshaw(-30, -2, 0.1);
    this.addAutoRickshaw(-50, -26, 2.2);
    this.addAutoRickshaw(52, 62, 0.6);

    // Parked Sedans
    this.addSedan(-38, 28, Math.PI / 2, 0xb91c1c);
    this.addSedan(12, -20, Math.PI / 2, 0xe2e8f0);
    this.addSedan(-26, 48, 0.05, 0x334155);
    this.addSedan(72, 24, Math.PI / 2, 0x475569);

    // Concrete Jersey Barriers for tactical lane cover
    const barriers = [
      [-6, 26], [28, 26], [22, -18], [-28, -32], [34, -8], [46, 38],
    ];
    for (const [bx, bz] of barriers) {
      this.addSolidBox(bx, 1.46, bz, 3.2, 1.15, 0.75, 0xb0aba2, { roughness: 0.9 });
      this.lootSpawns.push({ x: bx, z: bz + 1.6 });
    }
  }

  addTree(x, z, isPinkTabebuia = false) {
    const gy = getTerrainHeight(x, z);
    if (gy < WATER_LEVEL + 0.5) return;

    const g = new THREE.Group();
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4e3927, roughness: 0.94 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 4.0, 7), trunkMat);
    trunk.position.y = 2.0;
    trunk.castShadow = true;
    g.add(trunk);

    const leafColor = isPinkTabebuia ? 0xee85ac : 0x2f6831;
    const leafMat = new THREE.MeshStandardMaterial({ color: leafColor, roughness: 0.85 });
    const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(2.8, 1), leafMat);
    c1.position.set(0, 4.8, 0);
    c1.scale.y = 0.65;
    c1.castShadow = true;
    const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1, 1), leafMat);
    c2.position.set(1.2, 5.2, 0.6);
    c2.scale.y = 0.62;
    g.add(c1, c2);

    g.position.set(x, gy - 0.15, z);
    this.scene.add(g);

    this.colliders.push({
      minX: x - 0.45, maxX: x + 0.45, minZ: z - 0.45, maxZ: z + 0.45,
      minY: gy, maxY: gy + 4.0, kind: 'tree', destructible: false,
    });
  }

  buildCityTrees() {
    const rand = makeSeededRandom(3008);
    let placed = 0;
    for (let attempt = 0; attempt < 240 && placed < 56; attempt++) {
      const x = (rand() - 0.5) * 230;
      const z = (rand() - 0.5) * 230;
      if (getTerrainHeight(x, z) < 1.2) continue;
      // Avoid roads & POIs
      if (this.roads.some((r) => Math.abs(x - r.x) < r.w / 2 + 4 && Math.abs(z - r.z) < r.d / 2 + 4)) continue;
      if (POIS.some((p) => Math.hypot(x - p.x, z - p.z) < 22)) continue;
      this.addTree(x, z, rand() > 0.68);
      placed++;
    }

    // Extra field loot spots across Bengaluru
    for (let i = 0; i < 32; i++) {
      const x = (rand() - 0.5) * 190;
      const z = (rand() - 0.5) * 190;
      if (getTerrainHeight(x, z) > 1.0) this.lootSpawns.push({ x, z });
    }
  }

  buildZoneVisuals() {
    this.zoneTex = makeZoneTexture();
    const wallGeo = new THREE.CylinderGeometry(1, 1, 78, 64, 1, true);
    const wallMat = new THREE.MeshBasicMaterial({
      map: this.zoneTex,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.zoneWall = new THREE.Mesh(wallGeo, wallMat);
    this.zoneWall.position.y = 32;
    this.scene.add(this.zoneWall);

    const ringGeo = new THREE.RingGeometry(0.985, 1.0, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.nextZoneRing = new THREE.Mesh(ringGeo, ringMat);
    this.nextZoneRing.position.y = 2.6;
    this.scene.add(this.nextZoneRing);
  }

  updateZoneVisuals(dt, zone) {
    if (this.zoneTex) {
      this.zoneTex.offset.x += dt * 0.04;
      this.zoneTex.offset.y -= dt * 0.08;
    }
    const r = Math.max(0.5, zone.currentRadius);
    this.zoneWall.position.set(zone.cx, 32, zone.cz);
    this.zoneWall.scale.set(r, 1, r);

    const nr = Math.max(0.5, zone.nextRadius);
    this.nextZoneRing.position.set(zone.nextCx, 2.6, zone.nextCz);
    this.nextZoneRing.scale.set(nr, 1, nr);
    this.nextZoneRing.visible = zone.nextRadius > 1;
  }

  buildDropPlane() {
    const g = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x3b4856, roughness: 0.35, metalness: 0.65 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.0, 17), hullMat);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(2.0, 4.2, 10), stripeMat);
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -10.6;
    const wings = new THREE.Mesh(new THREE.BoxGeometry(27, 0.45, 4.2), hullMat);
    wings.position.set(0, 0.4, -1.2);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(9, 0.35, 2.6), stripeMat);
    tail.position.set(0, 0.9, 7.6);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.8, 2.8), stripeMat);
    fin.position.set(0, 2.4, 7.4);
    g.add(body, nose, wings, tail, fin);
    g.visible = false;
    this.planeGroup = g;
    this.scene.add(g);
  }

  spawnGlooWall(x, z, yaw, idOverride = null) {
    const id = idOverride || this.nextGlooId++;
    const y = getTerrainHeight(x, z) - 0.05;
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
    mesh.position.set(x, y + h / 2, z);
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
      minY: y, maxY: y + h,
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

  update(dt, time) {
    if (this.tex.water) {
      this.tex.water.offset.x = (time * 0.015) % 1;
      this.tex.water.offset.y = (time * 0.01) % 1;
    }
    if (this.metroTrain) {
      this.metroTrain.position.z = 12 + Math.sin(time * 0.24) * 32;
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
    const bound = HALF_WORLD - 6;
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

    const step = 1.6;
    for (let t = step; t < bestT; t += step) {
      const px = origin.x + dir.x * t;
      const py = origin.y + dir.y * t;
      const pz = origin.z + dir.z * t;
      if (py <= getTerrainHeight(px, pz)) {
        bestT = t;
        bestCol = null;
        break;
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
