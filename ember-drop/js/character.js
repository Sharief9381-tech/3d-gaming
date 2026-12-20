import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { SKINS, WEAPONS } from './config.js';

const SOLDIER_GLB_URLS = [
  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/models/gltf/Soldier.glb',
  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@master/examples/models/gltf/Soldier.glb',
  'https://threejs.org/examples/models/gltf/Soldier.glb',
  'https://raw.githubusercontent.com/mrdoob/three.js/r160/examples/models/gltf/Soldier.glb',
];

let soldierProto = null; // { scene, animations }
let soldierLoadPromise = null;
const upgradeQueue = [];
const statusListeners = [];

export function preloadRealSoldier(onLoaded) {
  if (onLoaded) statusListeners.push(onLoaded);
  if (soldierProto) {
    onLoaded?.('HUMAN: 3D READY');
    return Promise.resolve(soldierProto);
  }
  if (soldierLoadPromise) return soldierLoadPromise;

  const loader = new GLTFLoader();
  loader.setCrossOrigin('anonymous');

  const notify = (msg) => {
    for (const fn of statusListeners) {
      try { fn(msg); } catch {}
    }
  };

  soldierLoadPromise = (async () => {
    for (const url of SOLDIER_GLB_URLS) {
      try {
        notify('HUMAN: LOADING...');
        const gltf = await new Promise((res, rej) => loader.load(url, res, undefined, rej));
        soldierProto = { scene: gltf.scene, animations: gltf.animations || [] };
        while (upgradeQueue.length > 0) {
          const item = upgradeQueue.shift();
          if (item && item.root && item.root.userData) {
            attachRealSoldierModel(item.root, item.skinId);
          }
        }
        notify('HUMAN: 3D READY');
        return soldierProto;
      } catch {
        // Try next mirror
      }
    }
    notify('HUMAN: FALLBACK');
    return null;
  })();

  return soldierLoadPromise;
}

function attachRealSoldierModel(root, skinId) {
  if (!soldierProto || !root.userData || root.userData.isRealSoldier) return;
  const skin = SKINS.find((s) => s.id === skinId) || SKINS[0];
  const u = root.userData;

  const model = cloneSkinned(soldierProto.scene);
  model.scale.setScalar(1.06);
  model.rotation.y = 0;

  // Preserve the REAL human's authentic face, skin, helmet, boots & uniform textures cleanly!
  // Only apply a VERY subtle tint for non-default outfits so the real human is NEVER darkened to black.
  const applyTint = skinId !== 'urban';
  const tint = applyTint ? new THREE.Color(skin.primary).lerp(new THREE.Color(0xffffff), 0.78) : new THREE.Color(0xffffff);
  const realMats = [];
  model.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      if (obj.material) {
        const cloned = obj.material.clone();
        if (cloned.color) {
          cloned.color.setHex(0xffffff);
          if (applyTint) cloned.color.multiply(tint);
        }
        cloned.metalness = Math.min(0.25, cloned.metalness ?? 0.1);
        cloned.roughness = Math.max(0.45, Math.min(0.82, cloned.roughness ?? 0.65));
        obj.material = cloned;
        realMats.push({ mat: cloned, origColor: cloned.color.clone() });
      }
    }
  });

  // Hide procedural placeholder body cleanly
  if (u.proceduralBody) u.proceduralBody.visible = false;

  const realHolder = new THREE.Group();
  realHolder.add(model);
  u.bodyPivot.add(realHolder);

  // Skeletal animation mixer (Idle / Walk / Run)
  const mixer = new THREE.AnimationMixer(model);
  const findClip = (name) => THREE.AnimationClip.findByName(soldierProto.animations, name);
  const idleClip = findClip('Idle') || soldierProto.animations[0];
  const walkClip = findClip('Walk') || idleClip;
  const runClip = findClip('Run') || walkClip;

  const actions = {
    idle: idleClip ? mixer.clipAction(idleClip) : null,
    walk: walkClip ? mixer.clipAction(walkClip) : null,
    run: runClip ? mixer.clipAction(runClip) : null,
  };
  if (actions.idle) actions.idle.play();

  u.isRealSoldier = true;
  u.realHolder = realHolder;
  u.realMats = realMats;
  u.mixer = mixer;
  u.actions = actions;
  u.activeAnim = 'idle';

  // Position weapon naturally near right hip/chest ready stance
  u.weaponMount.position.set(0.32, 1.18, -0.44);
  u.weaponMount.scale.setScalar(1.18);
}

function createWeaponMesh(weaponId = 'ar') {
  const w = WEAPONS[weaponId] || WEAPONS.ar;
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: w.color, roughness: 0.3, metalness: 0.82 });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.6, metalness: 0.28 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x623b20, roughness: 0.78, metalness: 0.05 });
  const accent = new THREE.MeshStandardMaterial({ color: new THREE.Color(w.rarity), roughness: 0.35, metalness: 0.45 });
  const lens = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.08, metalness: 0.92, emissive: 0x0ea5e9, emissiveIntensity: 0.32 });

  if (w.type === 'pistol') {
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.075, 0.24), steel);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.045, 0.21), polymer);
    frame.position.set(0, -0.045, 0.01);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.13, 0.072), polymer);
    grip.position.set(0, -0.1, 0.065);
    grip.rotation.x = 0.22;
    g.add(slide, frame, grip);
  } else if (w.type === 'sniper') {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.1, 0.78), steel);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.12, 0.32), polymer);
    stock.position.set(0, -0.02, 0.48);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.022, 0.68, 10), polymer);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.68);
    const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.036, 0.08), polymer);
    muzzleBrake.position.set(0, 0.02, -1.03);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.32, 12), polymer);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.1, -0.06);
    const scopeLens = new THREE.Mesh(new THREE.CircleGeometry(0.029, 12), lens);
    scopeLens.position.set(0, 0.1, -0.225);
    scopeLens.rotation.y = Math.PI;
    g.add(chassis, stock, barrel, muzzleBrake, scope, scopeLens);
  } else if (w.type === 'shotgun') {
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.105, 0.4), steel);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.11, 0.3), wood);
    stock.position.set(0, -0.03, 0.32);
    stock.rotation.x = 0.12;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.56, 10), steel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.025, -0.42);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.065, 0.22), wood);
    pump.position.set(0, -0.035, -0.32);
    g.add(receiver, stock, barrel, pump);
  } else if (w.type === 'smg') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.105, 0.44), steel);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.02, 0.22, 10), polymer);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.015, -0.32);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.22, 0.068), polymer);
    mag.position.set(0, -0.14, -0.06);
    mag.rotation.x = -0.18;
    g.add(body, barrel, mag);
  } else {
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.095, 0.42), steel);
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.08, 0.34), polymer);
    handguard.position.set(0, 0, -0.36);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.28, 10), steel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.01, -0.64);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, 0.26), polymer);
    stock.position.set(0, -0.01, 0.33);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.2, 0.075), accent);
    mag.position.set(0, -0.14, -0.07);
    mag.rotation.x = -0.2;
    const opticLens = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.028, 0.01), lens);
    opticLens.position.set(0, 0.078, -0.036);
    g.add(upper, handguard, barrel, stock, mag, opticLens);
  }
  return g;
}

function makeParachuteTexture(primaryHex = '#d97706', secondaryHex = '#1e293b') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  // Bold Free Fire-style striped tactical parafoil canopy
  const cols = 8;
  for (let i = 0; i < cols; i++) {
    ctx.fillStyle = (i === 0 || i === cols - 1 || i % 2 === 0) ? primaryHex : '#f8fafc';
    if (i === 3 || i === 4) ctx.fillStyle = '#ea580c';
    ctx.fillRect((i * 256) / cols, 0, 256 / cols + 1, 128);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect((i * 256) / cols, 0, 3, 128);
  }
  // Subtle dark border trim along front & rear edges
  ctx.fillStyle = secondaryHex;
  ctx.fillRect(0, 0, 256, 10);
  ctx.fillRect(0, 118, 256, 10);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSoftShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0.0, 'rgba(0, 0, 0, 0.48)');
  g.addColorStop(0.45, 'rgba(0, 0, 0, 0.24)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

const SOFT_SHADOW_TEX = makeSoftShadowTexture();

export function createCharacterMesh(skinId = 'urban', showHpBar = false) {
  const skin = SKINS.find((s) => s.id === skinId) || SKINS[0];
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: skin.primary, roughness: 0.78, metalness: 0.08 });
  const secMat = new THREE.MeshStandardMaterial({ color: skin.secondary, roughness: 0.62, metalness: 0.2 });
  const accMat = new THREE.MeshStandardMaterial({ color: skin.accent, roughness: 0.42, metalness: 0.35 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc9946b, roughness: 0.85 });
  const visorMat = new THREE.MeshStandardMaterial({ color: skin.visor, roughness: 0.08, metalness: 0.92 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.55, metalness: 0.35 });

  // Soft feathered radial contact shadow (replaces harsh solid black oval!)
  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.55),
    new THREE.MeshBasicMaterial({ map: SOFT_SHADOW_TEX, transparent: true, depthWrite: false })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.055;
  root.add(shadowDisc);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Instant procedural fallback soldier (replaced automatically when Soldier.glb loads!)
  const proceduralBody = new THREE.Group();
  const buildLeg = (sideX) => {
    const leg = new THREE.Group();
    leg.position.set(sideX, 0.74, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.098, 0.36, 10), bodyMat);
    thigh.position.y = -0.18;
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.078, 0.32, 10), secMat);
    shin.position.y = -0.52;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.29), padMat);
    boot.position.set(0, -0.68, -0.04);
    leg.add(thigh, shin, boot);
    return leg;
  };
  const leftLeg = buildLeg(-0.14);
  const rightLeg = buildLeg(0.14);
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.56, 0.28), bodyMat);
  torso.position.set(0, 1.09, 0);
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.42, 0.34), secMat);
  vest.position.set(0, 1.1, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.175, 14, 12), skinMat);
  head.position.set(0, 1.56, 0);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.205, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), secMat);
  helmet.position.set(0, 1.58, 0.01);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.095, 0.08), visorMat);
  visor.position.set(0, 1.56, -0.16);
  const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.068, 0.56, 8), bodyMat);
  leftArm.position.set(-0.34, 1.08, -0.14);
  leftArm.rotation.x = 0.85;
  const rightArm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.068, 0.56, 8), bodyMat);
  rightArm.position.set(0.34, 1.08, -0.18);
  rightArm.rotation.x = 1.25;
  proceduralBody.add(leftLeg, rightLeg, torso, vest, head, helmet, visor, leftArm, rightArm);
  bodyPivot.add(proceduralBody);

  // Weapon mount
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.32, 1.18, -0.44);
  weaponMount.scale.setScalar(1.18);
  const gunMesh = createWeaponMesh('ar');
  weaponMount.add(gunMesh);

  const muzzleFlash = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 7, 7),
    new THREE.MeshBasicMaterial({ color: 0xffe484, transparent: true, opacity: 0.95 })
  );
  muzzleFlash.position.set(0, 0.02, -0.78);
  muzzleFlash.scale.set(1, 1, 2.2);
  muzzleFlash.visible = false;
  weaponMount.add(muzzleFlash);

  // Tactical Striped Ram-Air Parachute Canopy
  const parachute = new THREE.Group();
  parachute.position.set(0, 3.05, 0);
  const paraTex = makeParachuteTexture(skin.accent || '#f59e0b', '#111827');
  const canopyMat = new THREE.MeshStandardMaterial({
    map: paraTex,
    roughness: 0.62,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  // Curved rectangular wing-style parafoil arched overhead along +Y, wingspan along X!
  const canopyGeo = new THREE.CylinderGeometry(2.35, 2.35, 4.9, 16, 1, true, -0.78, 1.56);
  canopyGeo.rotateX(-Math.PI / 2);
  canopyGeo.rotateY(Math.PI / 2);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, -1.75, 0);
  canopy.scale.set(1.0, 1.0, 0.72);
  parachute.add(canopy);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.8 });
  [
    [-2.35, -0.08, -1.18], [-0.8, -0.08, -1.18], [0.8, -0.08, -1.18], [2.35, -0.08, -1.18],
    [-2.35, -0.08, 1.18], [-0.8, -0.08, 1.18], [0.8, -0.08, 1.18], [2.35, -0.08, 1.18],
  ].forEach(([lx, ly, lz]) => {
    parachute.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(lx, ly, lz),
      new THREE.Vector3(lx > 0 ? 0.24 : -0.24, -1.75, 0.08),
    ]), lineMat));
  });
  parachute.visible = false;

  bodyPivot.add(weaponMount, parachute);

  // Overhead HP bar for enemies
  let hpFill = null;
  let hpGroup = null;
  if (showHpBar) {
    hpGroup = new THREE.Group();
    hpGroup.position.set(0, 2.2, 0);
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.11),
      new THREE.MeshBasicMaterial({ color: 0x0b0e14, side: THREE.DoubleSide, transparent: true, opacity: 0.82 })
    );
    hpFill = new THREE.Mesh(
      new THREE.PlaneGeometry(0.89, 0.065),
      new THREE.MeshBasicMaterial({ color: 0xff3b4e, side: THREE.DoubleSide })
    );
    hpFill.position.z = 0.01;
    hpGroup.add(bg, hpFill);
    hpGroup.visible = false;
    root.add(hpGroup);
  }

  root.userData = {
    bodyPivot, proceduralBody, leftLeg, rightLeg, leftArm, rightArm,
    weaponMount, muzzleFlash, gunMesh, parachute, shadowDisc,
    bodyMat, secMat, accMat, visorMat,
    hpGroup, hpFill,
    currentWeaponId: 'ar', flashTimer: 0,
    origPrimary: new THREE.Color(skin.primary),
    animPhase: Math.random() * Math.PI * 2,
    isRealSoldier: false, realMats: [], mixer: null, actions: null, activeAnim: 'idle',
  };

  // Attach real rigged Soldier.glb immediately if ready, or queue for hot-swap!
  if (soldierProto) {
    attachRealSoldierModel(root, skinId);
  } else {
    upgradeQueue.push({ root, skinId });
    preloadRealSoldier();
  }

  return root;
}

export function setCharacterSkin(root, skinId) {
  const skin = SKINS.find((s) => s.id === skinId) || SKINS[0];
  const u = root.userData;
  u.bodyMat.color.set(skin.primary);
  u.secMat.color.set(skin.secondary);
  u.accMat.color.set(skin.accent);
  u.visorMat.color.set(skin.visor);
  u.origPrimary.set(skin.primary);
  if (u.isRealSoldier && u.realMats) {
    const applyTint = skinId !== 'urban';
    const tint = applyTint ? new THREE.Color(skin.primary).lerp(new THREE.Color(0xffffff), 0.78) : new THREE.Color(0xffffff);
    for (const item of u.realMats) {
      item.mat.color.copy(tint);
      item.origColor.copy(tint);
    }
  }
}

export function setCharacterWeapon(root, weaponId) {
  const u = root.userData;
  if (u.currentWeaponId === weaponId) return;
  u.currentWeaponId = weaponId;
  if (u.gunMesh) u.weaponMount.remove(u.gunMesh);
  const next = createWeaponMesh(weaponId);
  u.gunMesh = next;
  u.weaponMount.add(next);
}

export function animateCharacter(root, dt, { speed = 0, crouch = false, dropping = false, camera = null, hpRatio = 1, showBar = false } = {}) {
  const u = root.userData;

  if (u.flashTimer > 0) {
    u.flashTimer -= dt;
    if (u.flashTimer <= 0) {
      u.bodyMat.color.copy(u.origPrimary);
      u.bodyMat.emissive.setHex(0x000000);
      if (u.realMats) {
        for (const item of u.realMats) {
          item.mat.color.copy(item.origColor);
          if (item.mat.emissive) item.mat.emissive.setHex(0x000000);
        }
      }
    }
  }

  if (u.muzzleFlash.visible) u.muzzleFlash.rotation.z += dt * 45;
  u.parachute.visible = dropping;
  if (u.shadowDisc) u.shadowDisc.visible = !dropping && root.position.y < 0.8;
  u.bodyPivot.rotation.x = THREE.MathUtils.lerp(u.bodyPivot.rotation.x, dropping ? 0.14 : 0, Math.min(1, dt * 8));

  if (u.isRealSoldier && u.mixer && u.actions) {
    const targetAnim = dropping ? 'idle' : speed > 7.2 ? 'run' : speed > 0.5 ? 'walk' : 'idle';
    if (targetAnim !== u.activeAnim && u.actions[targetAnim]) {
      const prev = u.actions[u.activeAnim];
      const next = u.actions[targetAnim];
      next.reset().fadeIn(0.16).play();
      if (prev) prev.fadeOut(0.16);
      u.activeAnim = targetAnim;
    }
    u.mixer.update(dt);
    u.bodyPivot.position.y = THREE.MathUtils.lerp(u.bodyPivot.position.y, crouch ? -0.28 : 0, Math.min(1, dt * 12));
  } else {
    if (speed > 0.35 && !dropping) {
      u.animPhase += dt * Math.min(14, 5 + speed * 1.15);
      const swing = Math.sin(u.animPhase) * (crouch ? 0.34 : 0.65);
      u.leftLeg.rotation.x = swing;
      u.rightLeg.rotation.x = -swing;
      u.bodyPivot.position.y = Math.abs(Math.sin(u.animPhase)) * 0.05 + (crouch ? -0.34 : 0);
    } else {
      u.leftLeg.rotation.x *= 0.82;
      u.rightLeg.rotation.x *= 0.82;
      u.bodyPivot.position.y = THREE.MathUtils.lerp(u.bodyPivot.position.y, crouch ? -0.34 : 0, Math.min(1, dt * 10));
    }
  }

  u.weaponMount.position.y = crouch ? 0.94 : 1.16;

  if (u.hpGroup) {
    u.hpGroup.visible = showBar && hpRatio > 0 && hpRatio < 1;
    if (u.hpGroup.visible && camera) {
      u.hpGroup.lookAt(camera.position);
      const clamped = Math.max(0.01, Math.min(1, hpRatio));
      u.hpFill.scale.x = clamped;
      u.hpFill.position.x = -0.445 * (1 - clamped);
    }
  }
}

export function triggerHitFlash(root) {
  const u = root.userData;
  u.flashTimer = 0.09;
  u.bodyMat.color.setHex(0xffffff);
  u.bodyMat.emissive.setHex(0xff3322);
  if (u.realMats) {
    for (const item of u.realMats) {
      item.mat.color.setHex(0xffffff);
      if (item.mat.emissive) item.mat.emissive.setHex(0x881111);
    }
  }
}