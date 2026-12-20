import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned, retargetClip } from 'three/addons/utils/SkeletonUtils.js';
import { SKINS, WEAPONS } from './config.js';

// Real human avatar with face, skin, hair, eyes & casual clothes (official Three.js repo, 1.8 MB!)
const HUMAN_GLB_URLS = [
  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@dev/examples/models/gltf/readyplayer.me.glb',
  'https://threejs.org/examples/models/gltf/readyplayer.me.glb',
  'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/readyplayer.me.glb',
  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@70e9e3f67b3028ef259900bab16381e265e7b07d/examples/models/gltf/readyplayer.me.glb',
];

// Used for Mixamo Idle/Walk/Run animation clips (and emergency fallback only if human fails to load)
const SOLDIER_GLB_URLS = [
  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/models/gltf/Soldier.glb',
  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@master/examples/models/gltf/Soldier.glb',
  'https://threejs.org/examples/models/gltf/Soldier.glb',
  'https://raw.githubusercontent.com/mrdoob/three.js/r160/examples/models/gltf/Soldier.glb',
];

let humanProto = null;   // { scene, kind: 'human' | 'soldier', animations, retargetedClips: null }
let animSourceProto = null; // Soldier.glb { scene, animations }
let characterLoadPromise = null;
const upgradeQueue = [];
const statusListeners = [];

async function loadFirstWorkingGLB(loader, urls) {
  for (const url of urls) {
    try {
      return await new Promise((res, rej) => loader.load(url, res, undefined, rej));
    } catch {
      // Try next mirror
    }
  }
  return null;
}

export function preloadRealSoldier(onLoaded) {
  if (onLoaded) statusListeners.push(onLoaded);
  if (humanProto) {
    onLoaded?.(humanProto.kind === 'human' ? 'HUMAN: REAL 3D' : 'HUMAN: FALLBACK 3D');
    return Promise.resolve(humanProto);
  }
  if (characterLoadPromise) return characterLoadPromise;

  const loader = new GLTFLoader();
  loader.setCrossOrigin('anonymous');

  const notify = (msg) => {
    for (const fn of statusListeners) {
      try { fn(msg); } catch {}
    }
  };

  characterLoadPromise = (async () => {
    notify('HUMAN: LOADING...');
    const [humanGltf, soldierGltf] = await Promise.all([
      loadFirstWorkingGLB(loader, HUMAN_GLB_URLS),
      loadFirstWorkingGLB(loader, SOLDIER_GLB_URLS),
    ]);

    if (soldierGltf) {
      animSourceProto = { scene: soldierGltf.scene, animations: soldierGltf.animations || [] };
    }

    if (humanGltf) {
      const retargetedClips = buildRetargetedClips(humanGltf.scene, animSourceProto);
      humanProto = {
        scene: humanGltf.scene,
        kind: 'human',
        animations: humanGltf.animations || [],
        retargetedClips,
      };
      flushUpgradeQueue();
      notify('HUMAN: REAL 3D');
      return humanProto;
    }

    if (soldierGltf) {
      humanProto = {
        scene: soldierGltf.scene,
        kind: 'soldier',
        animations: soldierGltf.animations || [],
        retargetedClips: null,
      };
      flushUpgradeQueue();
      notify('HUMAN: ARMOR FALLBACK');
      return humanProto;
    }

    notify('HUMAN: FALLBACK');
    return null;
  })();

  return characterLoadPromise;
}

function flushUpgradeQueue() {
  while (upgradeQueue.length > 0) {
    const item = upgradeQueue.shift();
    if (item && item.root && item.root.userData) {
      attachRealSoldierModel(item.root, item.skinId);
    }
  }
}

function findPrimarySkinnedMesh(root) {
  let best = null;
  let bestBones = 0;
  root.traverse((obj) => {
    if (obj.isSkinnedMesh && obj.skeleton && obj.skeleton.bones.length > bestBones) {
      best = obj;
      bestBones = obj.skeleton.bones.length;
    }
  });
  return best;
}

function findRightHandBone(root) {
  let found = null;
  root.traverse((obj) => {
    if (found || !obj.isBone) return;
    if (/^(mixamorig:?|)RightHand$/i.test(obj.name)) found = obj;
  });
  return found;
}

// Retarget Soldier.glb's Idle / Walk / Run Mixamo clips cleanly onto readyplayer.me.glb!
function buildRetargetedClips(targetScene, sourceProto) {
  if (!sourceProto || !sourceProto.animations || sourceProto.animations.length === 0) return null;
  try {
    const targetClone = cloneSkinned(targetScene);
    const targetSkin = findPrimarySkinnedMesh(targetClone);
    if (!targetSkin) return null;

    const sourceClone = cloneSkinned(sourceProto.scene);
    sourceClone.updateMatrixWorld(true);
    const sourceSkin = findPrimarySkinnedMesh(sourceClone);
    if (!sourceSkin) return null;

    const sourceBones = sourceSkin.skeleton.bones;
    const prefix = sourceBones.some((b) => b.name.startsWith('mixamorig:')) ? 'mixamorig:' : 'mixamorig';
    const hipName = prefix + 'Hips';
    const sourceHip = sourceBones.find((b) => b.name === hipName);
    const targetHip = targetSkin.skeleton.bones.find((b) => b.name === 'Hips' || b.name === hipName);
    if (!sourceHip || !targetHip) return null;

    targetClone.updateMatrixWorld(true);
    const sHipPos = new THREE.Vector3();
    const tHipPos = new THREE.Vector3();
    sourceHip.getWorldPosition(sHipPos);
    targetHip.getWorldPosition(tHipPos);
    const hipScale = sHipPos.y > 0.01 ? (tHipPos.y / sHipPos.y) : 1;

    const sourceHelper = new THREE.SkeletonHelper(sourceClone);
    const sourceSkeleton = new THREE.Skeleton(sourceHelper.bones);

    const out = {};
    for (const clipName of ['Idle', 'Walk', 'Run']) {
      const srcClip = THREE.AnimationClip.findByName(sourceProto.animations, clipName);
      if (!srcClip) continue;
      const ret = retargetClip(targetSkin, sourceSkeleton, srcClip, {
        hip: hipName,
        scale: hipScale,
        hipInfluence: new THREE.Vector3(0, 1, 0),
        preserveBonePositions: true,
        getBoneName: (bone) => bone.name.startsWith(prefix) ? bone.name : (prefix + bone.name),
      });
      if (ret && ret.tracks.length > 0) out[clipName.toLowerCase()] = ret;
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch (err) {
    console.warn('Animation retarget skipped:', err);
    return null;
  }
}

function isNonTintableHumanPart(name = '') {
  return /head|eye|teeth|hair|skin|beard|lash|brow|tongue|face/i.test(name);
}

function attachWeaponToHand(u, model, isHuman) {
  const handBone = findRightHandBone(model);
  if (!handBone || !u.weaponMount) return;

  // Measure world scale of the right-hand bone so the rifle stays exact real-world size!
  model.updateMatrixWorld(true);
  const wScale = new THREE.Vector3();
  handBone.getWorldScale(wScale);
  const invScale = wScale.x > 0.0001 ? (1 / wScale.x) : 1;

  if (u.weaponMount.parent) u.weaponMount.parent.remove(u.weaponMount);
  handBone.add(u.weaponMount);

  // Align pistol grip snugly inside the right palm pointing naturally forward/down-ready
  u.weaponMount.scale.setScalar(invScale * 1.0);
  if (isHuman) {
    u.weaponMount.position.set(0.015 * invScale, 0.095 * invScale, 0.025 * invScale);
    u.weaponMount.rotation.set(Math.PI * 0.42, 0.08, -0.05);
  } else {
    u.weaponMount.position.set(0.01 * invScale, 0.1 * invScale, 0.03 * invScale);
    u.weaponMount.rotation.set(Math.PI * 0.45, 0.1, 0);
  }
  u.weaponAttachedToBone = true;
}

function attachRealSoldierModel(root, skinId) {
  if (!humanProto || !root.userData || root.userData.isRealSoldier) return;
  const skin = SKINS.find((s) => s.id === skinId) || SKINS[0];
  const u = root.userData;
  const isHuman = humanProto.kind === 'human';

  const model = cloneSkinned(humanProto.scene);
  // Ready Player Me faces +Z (flip to -Z so character faces forward along gameplay yaw=0); Soldier.glb already faces -Z
  model.scale.setScalar(isHuman ? 1.02 : 1.06);
  model.rotation.y = isHuman ? Math.PI : 0;

  // Keep authentic face, eyes, hair, skin & teeth completely untouched!
  const applyTint = skinId !== 'urban';
  const tint = applyTint ? new THREE.Color(skin.primary).lerp(new THREE.Color(0xffffff), 0.72) : new THREE.Color(0xffffff);
  const realMats = [];
  model.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      if (obj.material) {
        const cloned = obj.material.clone();
        const isSkinOrFace = isHuman && (isNonTintableHumanPart(obj.name) || isNonTintableHumanPart(cloned.name));
        if (cloned.color && !isSkinOrFace) {
          cloned.color.setHex(0xffffff);
          if (applyTint) cloned.color.multiply(tint);
        }
        if (isHuman && isSkinOrFace) {
          cloned.metalness = 0.0;
          cloned.roughness = Math.max(0.58, Math.min(0.85, cloned.roughness ?? 0.68));
        } else {
          cloned.metalness = Math.min(0.22, cloned.metalness ?? 0.08);
          cloned.roughness = Math.max(0.45, Math.min(0.85, cloned.roughness ?? 0.68));
        }
        obj.material = cloned;
        realMats.push({ mat: cloned, origColor: cloned.color.clone(), isSkinOrFace });
      }
    }
  });

  if (u.proceduralBody) u.proceduralBody.visible = false;

  const realHolder = new THREE.Group();
  realHolder.add(model);
  u.bodyPivot.add(realHolder);

  let mixer = null;
  let actions = null;

  if (isHuman && humanProto.retargetedClips) {
    const primarySkin = findPrimarySkinnedMesh(model);
    if (primarySkin) {
      mixer = new THREE.AnimationMixer(primarySkin);
      actions = {
        idle: humanProto.retargetedClips.idle ? mixer.clipAction(humanProto.retargetedClips.idle) : null,
        walk: humanProto.retargetedClips.walk ? mixer.clipAction(humanProto.retargetedClips.walk) : null,
        run: humanProto.retargetedClips.run ? mixer.clipAction(humanProto.retargetedClips.run) : null,
      };
      const startAct = actions.idle || actions.walk || actions.run;
      if (startAct) startAct.play();
    }
  } else if (humanProto.animations && humanProto.animations.length > 0) {
    mixer = new THREE.AnimationMixer(model);
    const findClip = (name) => THREE.AnimationClip.findByName(humanProto.animations, name);
    const idleClip = findClip('Idle') || humanProto.animations[0];
    const walkClip = findClip('Walk') || idleClip;
    const runClip = findClip('Run') || walkClip;
    actions = {
      idle: idleClip ? mixer.clipAction(idleClip) : null,
      walk: walkClip ? mixer.clipAction(walkClip) : null,
      run: runClip ? mixer.clipAction(runClip) : null,
    };
    if (actions.idle) actions.idle.play();
  }

  // Grip weapon inside the actual RightHand bone so it NEVER floats in mid-air!
  attachWeaponToHand(u, model, isHuman);

  u.isRealSoldier = true;
  u.isTrueHuman = isHuman;
  u.realHolder = realHolder;
  u.realMats = realMats;
  u.mixer = mixer;
  u.actions = actions;
  u.activeAnim = 'idle';
}

function createWeaponMesh(weaponId = 'ar') {
  const w = WEAPONS[weaponId] || WEAPONS.ar;
  const g = new THREE.Group();
  const gunmetal = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.34, metalness: 0.84 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x171a1f, roughness: 0.28, metalness: 0.88 });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.68, metalness: 0.14 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5c3820, roughness: 0.78, metalness: 0.04 });
  const accent = new THREE.MeshStandardMaterial({ color: 0x3b424d, roughness: 0.42, metalness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.94 });

  if (w.type === 'pistol') {
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.042, 0.19), gunmetal);
    slide.position.set(0, 0.03, -0.02);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.028, 0.17), polymer);
    frame.position.set(0, 0.002, -0.01);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.11, 0.046), polymer);
    grip.position.set(0, -0.045, 0.045);
    grip.rotation.x = 0.24;
    const barrelTip = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.03, 10), darkSteel);
    barrelTip.rotation.x = Math.PI / 2;
    barrelTip.position.set(0, 0.03, -0.125);
    g.add(slide, frame, grip, barrelTip);
  } else if (w.type === 'sniper') {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.068, 0.56), new THREE.MeshStandardMaterial({ color: 0x3d4838, roughness: 0.62, metalness: 0.22 }));
    chassis.position.set(0, 0.01, -0.06);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.095, 0.28), new THREE.MeshStandardMaterial({ color: 0x3d4838, roughness: 0.68, metalness: 0.18 }));
    stock.position.set(0, 0.0, 0.31);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.11, 0.048), polymer);
    grip.position.set(0, -0.055, 0.11);
    grip.rotation.x = 0.22;
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.11, 0.08), darkSteel);
    mag.position.set(0, -0.055, -0.06);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.62, 12), darkSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.024, -0.58);
    const brake = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.028, 0.075), gunmetal);
    brake.position.set(0, 0.024, -0.9);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 0.29, 14), darkSteel);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.088, -0.04);
    const mount1 = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.038, 0.024), gunmetal);
    mount1.position.set(0, 0.058, -0.1);
    const mount2 = mount1.clone();
    mount2.position.z = 0.02;
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.021, 14), glass);
    lens.position.set(0, 0.088, -0.188);
    lens.rotation.y = Math.PI;
    g.add(chassis, stock, grip, mag, barrel, brake, scope, mount1, mount2, lens);
  } else if (w.type === 'shotgun') {
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.074, 0.28), gunmetal);
    receiver.position.set(0, 0.015, 0);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.092, 0.26), wood);
    stock.position.set(0, -0.02, 0.24);
    stock.rotation.x = 0.14;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.56, 12), darkSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, -0.4);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.42, 10), gunmetal);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.002, -0.34);
    const pump = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.17, 10), wood);
    pump.rotation.x = Math.PI / 2;
    pump.position.set(0, 0.002, -0.28);
    g.add(receiver, stock, barrel, tube, pump);
  } else if (w.type === 'smg') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.38, 12), darkSteel);
    body.rotation.x = Math.PI / 2;
    body.position.set(0, 0.02, -0.08);
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.22, 10), gunmetal);
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(0, 0.02, -0.36);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.11, 0.046), polymer);
    grip.position.set(0, -0.045, 0.06);
    grip.rotation.x = 0.2;
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.18, 0.044), darkSteel);
    mag.position.set(0, -0.085, -0.1);
    mag.rotation.x = -0.12;
    g.add(body, shroud, grip, mag);
  } else {
    // Sleek tactical M4A1 carbine (matte gunmetal, slim curved mag, rail, stock, real silhouette!)
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.056, 0.28), gunmetal);
    upper.position.set(0, 0.03, -0.02);
    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.04, 0.24), polymer);
    lower.position.set(0, -0.012, -0.01);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.014, 0.44), darkSteel);
    rail.position.set(0, 0.062, -0.12);
    const handguard = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.27, 8), polymer);
    handguard.rotation.x = Math.PI / 2;
    handguard.position.set(0, 0.024, -0.28);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.28, 12), darkSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.026, -0.52);
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.055, 10), gunmetal);
    muzzle.rotation.x = Math.PI / 2;
    muzzle.position.set(0, 0.026, -0.66);
    const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.048, 0.024), darkSteel);
    frontSight.position.set(0, 0.06, -0.45);
    const bufferTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.19, 10), accent);
    bufferTube.rotation.x = Math.PI / 2;
    bufferTube.position.set(0, 0.024, 0.2);
    const buttstock = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.105, 0.11), polymer);
    buttstock.position.set(0, 0.004, 0.31);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.11, 0.048), polymer);
    grip.position.set(0, -0.06, 0.065);
    grip.rotation.x = 0.26;
    const magTop = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.085, 0.058), darkSteel);
    magTop.position.set(0, -0.058, -0.095);
    magTop.rotation.x = -0.14;
    const magBot = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.085, 0.056), darkSteel);
    magBot.position.set(0, -0.128, -0.118);
    magBot.rotation.x = -0.34;
    const optic = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.078), darkSteel);
    optic.position.set(0, 0.085, -0.01);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.014, 12), glass);
    lens.position.set(0, 0.085, -0.05);
    lens.rotation.y = Math.PI;
    g.add(upper, lower, rail, handguard, barrel, muzzle, frontSight, bufferTube, buttstock, grip, magTop, magBot, optic, lens);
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

  // Instant procedural fallback soldier (replaced automatically when real human GLB loads!)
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
    new THREE.SphereGeometry(0.09, 7, 7),
    new THREE.MeshBasicMaterial({ color: 0xffe484, transparent: true, opacity: 0.95 })
  );
  muzzleFlash.position.set(0, 0.026, -0.69);
  muzzleFlash.scale.set(0.85, 0.85, 1.9);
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
    isRealSoldier: false, isTrueHuman: false, weaponAttachedToBone: false, realMats: [], mixer: null, actions: null, activeAnim: 'idle',
  };

  // Attach real human GLB immediately if ready, or queue for hot-swap!
  if (humanProto) {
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
    const tint = applyTint ? new THREE.Color(skin.primary).lerp(new THREE.Color(0xffffff), 0.72) : new THREE.Color(0xffffff);
    for (const item of u.realMats) {
      if (item.isSkinOrFace) continue;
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
  } else if (u.isRealSoldier) {
    // Graceful procedural breathing / stride bob if animation retarget wasn't available
    u.animPhase += dt * (speed > 0.5 ? Math.min(12, 4.5 + speed * 0.85) : 2.1);
    const bob = speed > 0.5 ? Math.abs(Math.sin(u.animPhase)) * 0.045 : Math.sin(u.animPhase) * 0.012;
    u.bodyPivot.position.y = THREE.MathUtils.lerp(u.bodyPivot.position.y, (crouch ? -0.28 : 0) + bob, Math.min(1, dt * 10));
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

  // Only adjust mount Y manually when using the procedural fallback body (hand-bone mount moves automatically!)
  if (!u.weaponAttachedToBone) {
    u.weaponMount.position.y = crouch ? 0.94 : 1.16;
  }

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