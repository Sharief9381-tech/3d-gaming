import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { SKINS, WEAPONS } from './config.js?v=11';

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

// Shared math temporaries (zero per-frame allocations inside animateCharacter)
const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpModelQ = new THREE.Quaternion();
const _tmpDeltaQ = new THREE.Quaternion();
const _tmpTargetQ = new THREE.Quaternion();

// Canonical model-space Aim Pose offsets (YXZ order) used BOTH in animateCharacter
// and attachWeaponToHand so any rifle/pistol barrel aligns dead forward (-Z) on ADS/fire.
const AIM_POSE = {
  rightShoulder: [0.04, 0.08, 0],
  rightArm: [0.70, 0.14, -0.22],
  rightForeArm: [0.62, 0.10, 0],
};

function getMuzzleZForWeapon(weaponId = 'ar') {
  const type = WEAPONS[weaponId]?.type || 'ar';
  if (type === 'pistol') return -0.15;
  if (type === 'smg') return -0.49;
  if (type === 'shotgun') return -0.71;
  if (type === 'sniper') return -0.96;
  return -0.69;
}

const RIG_BONE_KEYS = [
  'hips', 'spine', 'spine1', 'spine2', 'neck', 'head',
  'leftshoulder', 'leftarm', 'leftforearm', 'lefthand',
  'rightshoulder', 'rightarm', 'rightforearm', 'righthand',
  'leftupleg', 'leftleg', 'leftfoot', 'lefttoebase',
  'rightupleg', 'rightleg', 'rightfoot', 'righttoebase',
];

function collectBoneRig(charRoot) {
  charRoot.updateMatrixWorld(true);
  const invCharWorldQ = charRoot.getWorldQuaternion(new THREE.Quaternion()).invert();
  const boneWorldQ = new THREE.Quaternion();
  const rig = {};

  charRoot.traverse((obj) => {
    if (!obj.isBone) return;
    const key = (obj.name || '').replace(/^mixamorig:?/i, '').toLowerCase();
    if (!RIG_BONE_KEYS.includes(key) || rig[key]) return;
    obj.getWorldQuaternion(boneWorldQ);
    // Express rest bone frame inside charRoot (-Z forward, +X right, +Y up) regardless of model.rotation.y!
    const restModelQ = invCharWorldQ.clone().multiply(boneWorldQ);
    rig[key] = {
      bone: obj,
      restLocalQ: obj.quaternion.clone(),
      restModelQ,
      restModelQInv: restModelQ.clone().invert(),
    };
  });

  return rig;
}

function poseRigBone(entry, rx, ry, rz, alpha = 1) {
  if (!entry) return;
  _tmpEuler.set(rx, ry, rz, 'YXZ');
  _tmpModelQ.setFromEuler(_tmpEuler);
  _tmpDeltaQ.copy(entry.restModelQInv).multiply(_tmpModelQ).multiply(entry.restModelQ);
  _tmpTargetQ.copy(entry.restLocalQ).multiply(_tmpDeltaQ);
  if (alpha >= 0.999) {
    entry.bone.quaternion.copy(_tmpTargetQ);
  } else {
    entry.bone.quaternion.slerp(_tmpTargetQ, alpha);
  }
}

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
    const humanGltf = await loadFirstWorkingGLB(loader, HUMAN_GLB_URLS);

    if (humanGltf) {
      humanProto = {
        scene: humanGltf.scene,
        kind: 'human',
        animations: humanGltf.animations || [],
      };
      flushUpgradeQueue();
      notify('HUMAN: REAL 3D');
      return humanProto;
    }

    const soldierGltf = await loadFirstWorkingGLB(loader, SOLDIER_GLB_URLS);
    if (soldierGltf) {
      animSourceProto = { scene: soldierGltf.scene, animations: soldierGltf.animations || [] };
      humanProto = {
        scene: soldierGltf.scene,
        kind: 'soldier',
        animations: soldierGltf.animations || [],
      };
      flushUpgradeQueue();
      notify('HUMAN: ARMOR FALLBACK');
      return humanProto;
    }

    // All CDN mirrors failed — reveal procedural fallback cleanly (with BHAI vest if selected)
    while (upgradeQueue.length > 0) {
      const item = upgradeQueue.shift();
      if (item && item.root && item.root.userData) {
        if (item.root.userData.proceduralBody) item.root.userData.proceduralBody.visible = true;
        if (item.root.userData.weaponMount) item.root.userData.weaponMount.visible = true;
        if (item.root.userData.shadowDisc) item.root.userData.shadowDisc.visible = true;
        if (item.root.userData.skinId === 'bhai') applyBhaiMode(item.root, true);
      }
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

function findRightHandBone(root) {
  let found = null;
  root.traverse((obj) => {
    if (found || !obj.isBone) return;
    if (/^(mixamorig:?|)RightHand$/i.test(obj.name)) found = obj;
  });
  return found;
}

function isNonTintableHumanPart(name = '') {
  return /head|eye|teeth|hair|skin|beard|lash|brow|tongue|face/i.test(name);
}

function attachWeaponToHand(u, model, boneRig, isHuman) {
  const handBone = boneRig?.righthand?.bone || findRightHandBone(model);
  if (!handBone || !u.weaponMount) return;

  // Measure world scale of the right-hand bone so the rifle stays exact real-world size!
  model.updateMatrixWorld(true);
  const wScale = new THREE.Vector3();
  handBone.getWorldScale(wScale);
  const invScale = wScale.x > 0.0001 ? (1 / wScale.x) : 1;

  if (u.weaponMount.parent) u.weaponMount.parent.remove(u.weaponMount);
  handBone.add(u.weaponMount);

  u.weaponMount.scale.setScalar(invScale * 1.0);

  // Align weapon mathematically via rest-pose RightHand quaternion inverse of AIM_POSE:
  // when RightShoulder/RightArm/RightForeArm reach AIM_POSE, barrel (-Z) points level forward & sights point +Y!
  if (boneRig?.righthand) {
    const qS = new THREE.Quaternion().setFromEuler(new THREE.Euler(...AIM_POSE.rightShoulder, 'YXZ'));
    const qA = new THREE.Quaternion().setFromEuler(new THREE.Euler(...AIM_POSE.rightArm, 'YXZ'));
    const qF = new THREE.Quaternion().setFromEuler(new THREE.Euler(...AIM_POSE.rightForeArm, 'YXZ'));
    const aimChainInv = qS.multiply(qA).multiply(qF).invert();

    // Seat the pistol grip (0, -0.05, +0.05 in weapon space) cleanly inside the closed right palm
    u.weaponMount.quaternion.copy(boneRig.righthand.restModelQInv).multiply(aimChainInv);

    const fingerChild = handBone.children.find((c) => /middle1|index1|ring1/i.test(c.name));
    const palmLocal = fingerChild
      ? fingerChild.position.clone().multiplyScalar(0.55)
      : new THREE.Vector3(0.015, -0.072, -0.012).applyQuaternion(boneRig.righthand.restModelQInv).multiplyScalar(invScale);
    const gripOffsetInHand = new THREE.Vector3(0, -0.052, 0.052).applyQuaternion(u.weaponMount.quaternion).multiplyScalar(invScale);
    u.weaponMount.position.copy(palmLocal).sub(gripOffsetInHand);
  } else if (isHuman) {
    u.weaponMount.position.set(0.01 * invScale, 0.08 * invScale, 0.02 * invScale);
    u.weaponMount.rotation.set(Math.PI * 0.44, 0.04, -0.04);
  } else {
    u.weaponMount.position.set(0.01 * invScale, 0.1 * invScale, 0.03 * invScale);
    u.weaponMount.rotation.set(Math.PI * 0.45, 0.1, 0);
  }
  if (u.muzzleFlash) {
    u.muzzleFlash.position.set(0, 0.026, getMuzzleZForWeapon(u.currentWeaponId));
  }
  u.weaponMount.visible = true;
  u.weaponAttachedToBone = true;
}

function attachRealSoldierModel(root, skinId) {
  if (!humanProto || !root.userData || root.userData.isRealSoldier) return;
  const skin = SKINS.find((s) => s.id === skinId) || SKINS[0];
  const u = root.userData;
  const isHuman = humanProto.kind === 'human';

  const model = cloneSkinned(humanProto.scene);
  // Ready Player Me natively faces +Z -> flip Math.PI so character faces gameplay forward -Z; Soldier.glb already faces -Z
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
          // DoubleSide prevents suit coat / trouser cuffs from ever disappearing!
          cloned.side = THREE.DoubleSide;
          cloned.metalness = Math.min(0.22, cloned.metalness ?? 0.08);
          cloned.roughness = Math.max(0.45, Math.min(0.85, cloned.roughness ?? 0.68));
        }
        obj.material = cloned;
        realMats.push({
          mat: cloned,
          mesh: obj,
          meshName: (obj.name || '').toLowerCase(),
          matName: (cloned.name || '').toLowerCase(),
          origColor: cloned.color.clone(),
          origMetalness: cloned.metalness,
          origRoughness: cloned.roughness,
          origVisible: obj.visible,
          isSkinOrFace,
        });
      }
    }
  });

  if (u.proceduralBody) u.proceduralBody.visible = false;
  if (u.shadowDisc) u.shadowDisc.visible = true;
  u.bodyPivot.position.set(0, 0, 0);
  u.bodyPivot.rotation.set(0, 0, 0);

  const realHolder = new THREE.Group();
  realHolder.add(model);

  let mixer = null;
  let actions = null;

  // Use each model's OWN native clips so limbs, waist & ankles never tear or detach!
  if (humanProto.animations && humanProto.animations.length > 0) {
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

  // Collect bone rig BEFORE attaching realHolder to bodyPivot so charRoot matrixWorld is exact identity (-Z forward)
  const boneRig = collectBoneRig(realHolder);

  // Grip weapon inside the actual RightHand bone so it NEVER floats in mid-air!
  attachWeaponToHand(u, realHolder, boneRig, isHuman);
  u.weaponMount.visible = true;
  u.bodyPivot.add(realHolder);

  u.isRealSoldier = true;
  u.isTrueHuman = isHuman;
  u.realHolder = realHolder;
  u.realMats = realMats;
  u.boneRig = boneRig;
  u.mixer = mixer;
  u.actions = actions;
  u.activeAnim = 'idle';
  u.animState = { speed: 0, sprint: 0, aim: 0, crouch: 0, air: 0, drop: 0, reload: 0, recoil: 0 };

  if (u.skinId === 'bhai') {
    applyBhaiMode(root, true);
  }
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

let cachedBhaiLabelTex = null;

function makeBhaiNameplateTexture() {
  if (cachedBhaiLabelTex) return cachedBhaiLabelTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 72;
  const ctx = c.getContext('2d');
  ctx.beginPath();
  ctx.roundRect(12, 10, 232, 52, 26);
  ctx.fillStyle = 'rgba(28, 12, 6, 0.92)';
  ctx.fill();
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.font = '700 32px "Chakra Petch", system-ui, sans-serif';
  ctx.fillStyle = '#fde68a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BHAI', 128, 37);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedBhaiLabelTex = tex;
  return tex;
}

function attachToRigBone(child, entry, offsetModel = [0, 0, 0]) {
  if (!entry?.bone) return;
  const wScale = new THREE.Vector3();
  entry.bone.getWorldScale(wScale);
  const invScale = wScale.x > 0.0001 ? (1 / wScale.x) : 1;
  if (child.parent !== entry.bone) {
    child.parent?.remove(child);
    entry.bone.add(child);
  }
  child.scale.setScalar(invScale);
  child.quaternion.copy(entry.restModelQInv);
  const localOffset = new THREE.Vector3(offsetModel[0], offsetModel[1], offsetModel[2])
    .applyQuaternion(entry.restModelQInv)
    .multiplyScalar(invScale);
  child.position.copy(localOffset);
}

function createBhaiHeadLook() {
  // Sculpted Pushpa/BHAI look: thick swept-back wavy dark hair, full rugged beard & mustache,
  // and iconic retro round red-tinted sunglasses with thin gold rims.
  const g = new THREE.Group();
  g.name = 'BHAI_HEAD_LOOK';

  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1c120d, roughness: 0.78, metalness: 0.06 });
  const beardMat = new THREE.MeshStandardMaterial({ color: 0x140d0a, roughness: 0.88, metalness: 0.04 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.24, metalness: 0.92 });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x7c1712,
    emissive: 0x2b0503,
    roughness: 0.08,
    metalness: 0.35,
    transparent: true,
    opacity: 0.86,
  });

  // Voluminous swept-back wavy crown hair (covers hat area cleanly)
  const hairCrown = new THREE.Mesh(new THREE.SphereGeometry(0.142, 16, 12), hairMat);
  hairCrown.scale.set(1.06, 0.78, 1.18);
  hairCrown.position.set(0, 0.175, 0.015);
  hairCrown.castShadow = true;

  const pompadour = new THREE.Mesh(new THREE.SphereGeometry(0.118, 14, 10), hairMat);
  pompadour.scale.set(1.12, 0.66, 0.92);
  pompadour.position.set(0, 0.215, -0.055);
  pompadour.rotation.x = -0.28;

  const waveGeo = new THREE.SphereGeometry(0.068, 10, 8);
  const waveL = new THREE.Mesh(waveGeo, hairMat);
  waveL.scale.set(0.85, 1.35, 1.18);
  waveL.position.set(-0.118, 0.115, 0.015);
  const waveR = new THREE.Mesh(waveGeo, hairMat);
  waveR.scale.set(0.85, 1.35, 1.18);
  waveR.position.set(0.118, 0.115, 0.015);

  const backHair = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), hairMat);
  backHair.scale.set(1.02, 1.05, 0.85);
  backHair.position.set(0, 0.095, 0.082);

  // Full thick dark beard & chin volume + sculpted mustache
  const chinBeard = new THREE.Mesh(new THREE.SphereGeometry(0.096, 14, 10), beardMat);
  chinBeard.scale.set(1.02, 0.72, 0.82);
  chinBeard.position.set(0, -0.018, -0.062);

  const jawGeo = new THREE.SphereGeometry(0.062, 10, 8);
  const jawL = new THREE.Mesh(jawGeo, beardMat);
  jawL.scale.set(0.75, 1.18, 1.1);
  jawL.position.set(-0.072, 0.025, -0.032);
  const jawR = new THREE.Mesh(jawGeo, beardMat);
  jawR.scale.set(0.75, 1.18, 1.1);
  jawR.position.set(0.072, 0.025, -0.032);

  const mustache = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.022, 0.032), beardMat);
  mustache.position.set(0, 0.042, -0.105);

  // Iconic round red/amber-tinted sunglasses with gold frames
  const rimGeo = new THREE.TorusGeometry(0.032, 0.0045, 8, 20);
  const lensGeo = new THREE.CircleGeometry(0.031, 20);

  const shades = new THREE.Group();
  shades.position.set(0, 0.094, -0.118);

  const lRim = new THREE.Mesh(rimGeo, goldMat);
  lRim.position.set(-0.04, 0, 0);
  const lLens = new THREE.Mesh(lensGeo, lensMat);
  lLens.position.set(-0.04, 0, -0.001);
  lLens.rotation.y = Math.PI;
  const lLensBack = new THREE.Mesh(lensGeo, lensMat);
  lLensBack.position.set(-0.04, 0, 0.001);

  const rRim = new THREE.Mesh(rimGeo, goldMat);
  rRim.position.set(0.04, 0, 0);
  const rLens = new THREE.Mesh(lensGeo, lensMat);
  rLens.position.set(0.04, 0, -0.001);
  rLens.rotation.y = Math.PI;
  const rLensBack = new THREE.Mesh(lensGeo, lensMat);
  rLensBack.position.set(0.04, 0, 0.001);

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.006, 0.006), goldMat);
  bridge.position.set(0, 0.008, 0);

  const templeGeo = new THREE.BoxGeometry(0.005, 0.005, 0.125);
  const lTemple = new THREE.Mesh(templeGeo, goldMat);
  lTemple.position.set(-0.072, 0.008, 0.062);
  const rTemple = new THREE.Mesh(templeGeo, goldMat);
  rTemple.position.set(0.072, 0.008, 0.062);

  shades.add(lRim, lLens, lLensBack, rRim, rLens, rLensBack, bridge, lTemple, rTemple);

  g.add(hairCrown, pompadour, waveL, waveR, backHair, chinBeard, jawL, jawR, mustache, shades);
  return g;
}

function createBhaiChain() {
  // Bold gold chain & pendant hanging at the open brown safari shirt collar
  const g = new THREE.Group();
  g.name = 'BHAI_CHAIN';
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xe5b93c, roughness: 0.2, metalness: 0.94 });

  const chainLoop = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.009, 8, 20, Math.PI * 1.15), goldMat);
  chainLoop.position.set(0, 0.145, -0.088);
  chainLoop.rotation.set(0.55, 0, Math.PI * 0.925);

  const dropGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.11, 8);
  const dL = new THREE.Mesh(dropGeo, goldMat);
  dL.position.set(-0.025, 0.055, -0.142);
  dL.rotation.z = 0.22;
  const dR = new THREE.Mesh(dropGeo, goldMat);
  dR.position.set(0.025, 0.055, -0.142);
  dR.rotation.z = -0.22;

  const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.026, 0), goldMat);
  pendant.scale.set(0.95, 1.15, 0.45);
  pendant.position.set(0, -0.002, -0.148);

  g.add(chainLoop, dL, dR, pendant);
  return g;
}

function createBhaiBracelets(side = 'left') {
  // Gold kada + chunky stacked wrist bracelets matching the photo
  const g = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.22, metalness: 0.92 });
  const darkBandMat = new THREE.MeshStandardMaterial({ color: 0x2a140c, roughness: 0.52, metalness: 0.35 });

  const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 8, 16), goldMat);
  r1.rotation.y = Math.PI / 2;
  r1.position.x = side === 'left' ? 0.032 : -0.032;
  g.add(r1);

  if (side === 'left') {
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.008, 8, 16), darkBandMat);
    r2.rotation.y = Math.PI / 2;
    r2.position.x = 0.048;
    const r3 = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.006, 8, 16), goldMat);
    r3.rotation.y = Math.PI / 2;
    r3.position.x = 0.064;
    const kada = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.007, 8, 16), goldMat);
    kada.rotation.y = Math.PI / 2;
    kada.position.x = 0.145;
    g.add(r2, r3, kada);
  }
  return g;
}

function createBhaiNameplate() {
  const labelTex = makeBhaiNameplateTexture();
  const labelMat = new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(labelMat);
  sprite.name = 'BHAI_LABEL';
  sprite.position.set(0, 2.08, 0);
  sprite.scale.set(0.76, 0.21, 1);
  return sprite;
}

function isHiddenOnBhaiMesh(name = '') {
  return /headwear|hat|fedora|cap|glasses|bowtie|bow_tie|rose|flower|lapel|tie\b/i.test(name);
}

function applyBhaiMode(root, active) {
  const u = root.userData;
  u.isBhai = Boolean(active);

  if (u.realHolder) {
    u.realHolder.visible = true;
    if (u.proceduralBody) u.proceduralBody.visible = false;
  }

  if (active) {
    // Style the real 3D human's clothing to match the photo:
    // mahogany-brown satin safari shirt, dark chocolate pants, glossy black loafers
    if (u.realMats) {
      const shirtColor = new THREE.Color('#5a2614');
      const pantsColor = new THREE.Color('#3a180d');
      const shoeColor = new THREE.Color('#111113');
      const warmSkinTint = new THREE.Color('#edd0ba');
      for (const item of u.realMats) {
        const tag = `${item.meshName} ${item.matName}`;
        if (item.mesh && isHiddenOnBhaiMesh(tag)) {
          item.mesh.visible = false;
          continue;
        }
        if (/eye|teeth|lash|cornea|tongue/i.test(tag)) {
          continue;
        }
        if (item.isSkinOrFace) {
          if (/hair|beard|brow/i.test(tag)) {
            item.mat.color.setHex(0x1b120d);
            item.origColor.setHex(0x1b120d);
          } else {
            item.mat.color.copy(warmSkinTint);
            item.origColor.copy(warmSkinTint);
          }
          continue;
        }
        if (/shoe|boot|footwear|foot/i.test(tag)) {
          item.mat.color.copy(shoeColor);
          item.origColor.copy(shoeColor);
          item.mat.metalness = 0.35;
          item.mat.roughness = 0.28;
        } else if (/bottom|pant|trouser|leg|jean/i.test(tag)) {
          item.mat.color.copy(pantsColor);
          item.origColor.copy(pantsColor);
          item.mat.metalness = 0.14;
          item.mat.roughness = 0.44;
        } else {
          // Safari shirt / jacket / vest -> glossy mahogany brown
          item.mat.color.copy(shirtColor);
          item.origColor.copy(shirtColor);
          item.mat.metalness = 0.18;
          item.mat.roughness = 0.42;
        }
      }
    }

    // Attach hair + full beard + red round sunglasses to head bone
    if (u.boneRig?.head?.bone) {
      if (!u.bhaiHeadLook) u.bhaiHeadLook = createBhaiHeadLook();
      attachToRigBone(u.bhaiHeadLook, u.boneRig.head, [0, 0, 0]);
      u.bhaiHeadLook.visible = true;
    }

    // Attach gold chain & medallion to chest (spine2)
    if (u.boneRig?.spine2?.bone) {
      if (!u.bhaiChain) u.bhaiChain = createBhaiChain();
      attachToRigBone(u.bhaiChain, u.boneRig.spine2, [0, 0, 0]);
      u.bhaiChain.visible = true;
    }

    // Attach gold kada & stacked bracelets to left/right wrists
    if (u.boneRig?.lefthand?.bone) {
      if (!u.bhaiWristL) u.bhaiWristL = createBhaiBracelets('left');
      attachToRigBone(u.bhaiWristL, u.boneRig.lefthand, [0, 0, 0]);
      u.bhaiWristL.visible = true;
    }
    if (u.boneRig?.righthand?.bone) {
      if (!u.bhaiWristR) u.bhaiWristR = createBhaiBracelets('right');
      attachToRigBone(u.bhaiWristR, u.boneRig.righthand, [0, 0, 0]);
      u.bhaiWristR.visible = true;
    }

    // Floating BHAI nameplate badge cleanly above the head
    if (!u.bhaiLabel) {
      u.bhaiLabel = createBhaiNameplate();
      u.bodyPivot.add(u.bhaiLabel);
    }
    u.bhaiLabel.visible = true;
  } else {
    if (u.bhaiHeadLook) u.bhaiHeadLook.visible = false;
    if (u.bhaiChain) u.bhaiChain.visible = false;
    if (u.bhaiWristL) u.bhaiWristL.visible = false;
    if (u.bhaiWristR) u.bhaiWristR.visible = false;
    if (u.bhaiLabel) u.bhaiLabel.visible = false;
    if (u.realMats) {
      for (const item of u.realMats) {
        if (item.mesh && item.origVisible !== undefined) item.mesh.visible = item.origVisible;
        if (item.origMetalness !== undefined) item.mat.metalness = item.origMetalness;
        if (item.origRoughness !== undefined) item.mat.roughness = item.origRoughness;
      }
    }
  }
}

export function createCharacterMesh(skinId = 'urban', showHpBar = false) {
  const skin = SKINS.find((s) => s.id === skinId) || SKINS[0];
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: skin.primary, roughness: 0.78, metalness: 0.08 });
  const secMat = new THREE.MeshStandardMaterial({ color: skin.secondary, roughness: 0.62, metalness: 0.2 });
  const accMat = new THREE.MeshStandardMaterial({ color: skin.accent, roughness: 0.42, metalness: 0.35 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc9946b, roughness: 0.85 });
  const visorMat = new THREE.MeshStandardMaterial({ color: skin.visor, roughness: 0.08, metalness: 0.92 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.55, metalness: 0.35 });

  // Soft feathered radial contact shadow (hidden until 3D human loads so zero empty shadow/robot flash!)
  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.55),
    new THREE.MeshBasicMaterial({ map: SOFT_SHADOW_TEX, transparent: true, depthWrite: false })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.055;
  shadowDisc.visible = false;
  root.add(shadowDisc);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Emergency procedural fallback soldier (ONLY shown if all GLB CDN mirrors fail — never flashes during load!)
  const proceduralBody = new THREE.Group();
  proceduralBody.visible = false;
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

  // Weapon mount (revealed once real human GLB or emergency fallback is active!)
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.32, 1.18, -0.44);
  weaponMount.scale.setScalar(1.18);
  weaponMount.visible = false;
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
    skinId,
    currentWeaponId: 'ar', flashTimer: 0,
    origPrimary: new THREE.Color(skin.primary),
    animPhase: Math.random() * Math.PI * 2,
    isRealSoldier: false, isTrueHuman: false, isBhai: false, bhaiHeadLook: null, bhaiChain: null, bhaiWristL: null, bhaiWristR: null, bhaiLabel: null, weaponAttachedToBone: false, realMats: [], mixer: null, actions: null, activeAnim: 'idle',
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
  u.skinId = skinId;
  u.bodyMat.color.set(skin.primary);
  u.secMat.color.set(skin.secondary);
  u.accMat.color.set(skin.accent);
  u.visorMat.color.set(skin.visor);
  u.origPrimary.set(skin.primary);
  if (skinId === 'bhai') {
    applyBhaiMode(root, true);
    return;
  }
  if (u.isBhai) {
    applyBhaiMode(root, false);
  }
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
  if (u.muzzleFlash) {
    u.muzzleFlash.position.set(0, 0.026, getMuzzleZForWeapon(weaponId));
  }
}

function animateRealHumanRig(u, dt, { speed = 0, sprint = false, aim = false, firing = false, reloading = false, crouch = false, grounded = true, dropping = false, aimPitch = 0 } = {}) {
  const rig = u.boneRig;
  if (!rig) return;

  const st = u.animState || (u.animState = { speed: 0, sprint: 0, aim: 0, crouch: 0, air: 0, drop: 0, reload: 0, recoil: 0 });
  const blend = Math.min(1, dt * 12);
  const slowBlend = Math.min(1, dt * 8);

  const wantAir = !grounded && !dropping ? 1 : 0;
  const wantDrop = dropping ? 1 : 0;
  const wantCrouch = crouch && !dropping && !wantAir ? 1 : 0;
  const wantAim = (aim || firing) && !dropping ? 1 : 0;
  const wantReload = reloading && !dropping && !wantAim ? 1 : 0;
  const wantSprint = (!wantAim && !wantCrouch && !wantAir && !wantDrop && (sprint || speed > 10.6)) ? 1 : 0;

  st.speed = THREE.MathUtils.lerp(st.speed, dropping ? 0 : speed, blend);
  st.sprint = THREE.MathUtils.lerp(st.sprint, wantSprint, blend);
  st.aim = THREE.MathUtils.lerp(st.aim, wantAim, Math.min(1, dt * 16));
  st.crouch = THREE.MathUtils.lerp(st.crouch, wantCrouch, blend);
  st.air = THREE.MathUtils.lerp(st.air, wantAir, Math.min(1, dt * 14));
  st.drop = THREE.MathUtils.lerp(st.drop, wantDrop, slowBlend);
  st.reload = THREE.MathUtils.lerp(st.reload, wantReload, blend);
  if (u.muzzleFlash?.visible) {
    st.recoil = 1;
  } else {
    st.recoil = Math.max(0, st.recoil - dt * 9);
  }

  const moveBlend = THREE.MathUtils.clamp(st.speed / 4.2, 0, 1);
  const onGroundMove = moveBlend * (1 - st.air) * (1 - st.drop);
  const cycleFreq = st.speed > 0.45 ? THREE.MathUtils.clamp(6.2 + st.speed * 0.56, 6.5, 14.5) : 2.1;
  u.animPhase += dt * cycleFreq;

  const ph = u.animPhase;
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  const breath = Math.sin(ph * 0.9);
  const wType = WEAPONS[u.currentWeaponId]?.type || 'ar';
  const isPistol = wType === 'pistol';
  const smooth = Math.min(1, dt * 18);

  // Pelvis vertical offset: double-step bounce while running + hip drop in crouch so feet keep ground contact
  const strideBob = onGroundMove > 0.05 ? Math.abs(c) * THREE.MathUtils.lerp(0.044, 0.068, st.sprint) * onGroundMove : breath * 0.008;
  const targetPivotY = strideBob - st.crouch * 0.28 + st.air * 0.08;
  u.bodyPivot.position.y = THREE.MathUtils.lerp(u.bodyPivot.position.y, targetPivotY, blend);

  // 1. HIPS & SPINE & HEAD
  const hipYaw = -s * onGroundMove * THREE.MathUtils.lerp(0.07, 0.12, st.sprint);
  const hipRoll = c * onGroundMove * st.sprint * 0.038;
  poseRigBone(rig.hips, 0, hipYaw, hipRoll, smooth);

  const forwardLean = -(st.sprint * onGroundMove * 0.20 + onGroundMove * 0.08 + st.crouch * 0.14 * (1 - st.aim * 0.85));
  const upperTwist = s * onGroundMove * THREE.MathUtils.lerp(0.05, 0.10, st.sprint) * (1 - st.aim * 0.75);
  const pitchShare = st.aim * THREE.MathUtils.clamp(aimPitch, -0.7, 0.65);

  poseRigBone(rig.spine, forwardLean * 0.45 + pitchShare * 0.12, upperTwist * 0.4, 0, smooth);
  poseRigBone(rig.spine1, forwardLean * 0.45 + pitchShare * 0.18 + (1 - moveBlend) * breath * 0.015, upperTwist * 0.6, 0, smooth);
  poseRigBone(rig.spine2, forwardLean * 0.10 + pitchShare * 0.25 + (1 - moveBlend) * breath * 0.02, -st.aim * 0.10, 0, smooth);
  poseRigBone(rig.neck, -forwardLean * 0.45 + pitchShare * 0.18, 0, 0, smooth);
  poseRigBone(rig.head, -forwardLean * 0.45 + pitchShare * 0.25 + (1 - moveBlend) * Math.sin(ph * 0.5) * 0.025, (1 - moveBlend) * (1 - st.aim) * Math.sin(ph * 0.35) * 0.06, 0, smooth);

  // 2. LEGS (Thighs +X forward, Knees ALWAYS <= 0 backward bend, Feet angled cleanly with stride)
  const swingAmp = onGroundMove * THREE.MathUtils.lerp(0.58, 0.88, st.sprint) * (1 - 0.34 * st.crouch);
  const thighBase = st.crouch * 0.64 + st.air * 0.32 - st.drop * 0.06;

  let lThighX = thighBase + s * swingAmp + (1 - onGroundMove) * 0.04;
  let rThighX = thighBase - s * swingAmp - (1 - onGroundMove) * 0.04;

  // Knee bends peak during each leg's forward swing (when derivative cos > 0 for Left, -cos > 0 for Right)
  const lSwingKnee = Math.max(0, c * 0.88 + s * 0.28);
  const rSwingKnee = Math.max(0, -c * 0.88 - s * 0.28);
  const kneeAmp = THREE.MathUtils.lerp(0.76, 1.15, st.sprint) * onGroundMove;
  let lKneeX = -(0.06 + st.crouch * 1.18 + st.air * 0.72 + lSwingKnee * kneeAmp);
  let rKneeX = -(0.06 + st.crouch * 1.18 + st.air * 0.46 + rSwingKnee * kneeAmp);

  if (st.drop > 0.02) {
    const sway = Math.sin(ph * 1.15) * 0.09;
    lThighX = THREE.MathUtils.lerp(lThighX, -0.16 + sway, st.drop);
    rThighX = THREE.MathUtils.lerp(rThighX, 0.08 - sway, st.drop);
    lKneeX = THREE.MathUtils.lerp(lKneeX, -0.42, st.drop);
    rKneeX = THREE.MathUtils.lerp(rKneeX, -0.56, st.drop);
  }

  lKneeX = THREE.MathUtils.clamp(lKneeX, -1.65, -0.04);
  rKneeX = THREE.MathUtils.clamp(rKneeX, -1.65, -0.04);

  poseRigBone(rig.leftupleg, lThighX, 0, -0.03 * (1 - st.crouch), smooth);
  poseRigBone(rig.rightupleg, rThighX, 0, 0.03 * (1 - st.crouch), smooth);
  poseRigBone(rig.leftleg, lKneeX, 0, 0, smooth);
  poseRigBone(rig.rightleg, rKneeX, 0, 0, smooth);

  const lFootX = THREE.MathUtils.clamp(st.crouch * 0.56 + onGroundMove * (c * 0.28 - Math.abs(s) * 0.20) - st.air * 0.22 - st.drop * 0.22, -0.55, 0.65);
  const rFootX = THREE.MathUtils.clamp(st.crouch * 0.56 + onGroundMove * (-c * 0.28 - Math.abs(s) * 0.20) - st.air * 0.18 - st.drop * 0.22, -0.55, 0.65);
  poseRigBone(rig.leftfoot, lFootX, 0, 0, smooth);
  poseRigBone(rig.rightfoot, rFootX, 0, 0, smooth);

  // 3. RIGHT ARM & WEAPON GRIP (Ready -> Sprint -> Aim/Shoot -> Reload -> Parachute)
  const armBob = s * onGroundMove * 0.14;
  const rShReady = [0.02, 0.06, 0];
  const rArmReady = [0.24 + onGroundMove * 0.12 + armBob, 0.30, -0.22];
  const rForeReady = [0.80 + Math.abs(s) * onGroundMove * 0.08, 0.26, 0];

  const sprintSwingR = isPistol ? s * 0.64 : s * 0.22;
  const rArmSprint = [0.20 + sprintSwingR, isPistol ? 0.08 : 0.46, -0.24];
  const rForeSprint = [0.92, isPistol ? 0.06 : 0.34, 0];

  let rSx = THREE.MathUtils.lerp(rShReady[0], AIM_POSE.rightShoulder[0], st.aim);
  let rSy = THREE.MathUtils.lerp(rShReady[1], AIM_POSE.rightShoulder[1], st.aim);
  let rSz = 0;

  let rAx = THREE.MathUtils.lerp(THREE.MathUtils.lerp(rArmReady[0], rArmSprint[0], st.sprint), AIM_POSE.rightArm[0] + st.recoil * 0.14 + pitchShare * 0.48, st.aim);
  let rAy = THREE.MathUtils.lerp(THREE.MathUtils.lerp(rArmReady[1], rArmSprint[1], st.sprint), AIM_POSE.rightArm[1], st.aim);
  let rAz = THREE.MathUtils.lerp(THREE.MathUtils.lerp(rArmReady[2], rArmSprint[2], st.sprint), AIM_POSE.rightArm[2], st.aim);

  let rFx = THREE.MathUtils.lerp(THREE.MathUtils.lerp(rForeReady[0], rForeSprint[0], st.sprint), AIM_POSE.rightForeArm[0] - st.recoil * 0.18, st.aim) + st.reload * 0.22;
  let rFy = THREE.MathUtils.lerp(THREE.MathUtils.lerp(rForeReady[1], rForeSprint[1], st.sprint), AIM_POSE.rightForeArm[1], st.aim) + st.reload * 0.26;
  const rFz = 0;

  // 4. LEFT ARM (Support forend for rifles, sprinter arm pump during Sprint, risers on Parachute!)
  const lArmIdle = isPistol
    ? [0.06 - s * onGroundMove * 0.34, -0.04, 0.18]
    : [THREE.MathUtils.lerp(0.18, 0.44, moveBlend) - s * onGroundMove * 0.14, THREE.MathUtils.lerp(-0.18, -0.44, moveBlend), 0.22];
  const lForeIdle = isPistol
    ? [0.34 + Math.max(0, -s) * onGroundMove * 0.32, 0, 0]
    : [THREE.MathUtils.lerp(0.46, 0.84, moveBlend), THREE.MathUtils.lerp(-0.08, -0.20, moveBlend), 0];

  const lArmSprint = [0.16 - s * 0.72, -0.08, 0.24];
  const lForeSprint = [0.96 + Math.max(0, -s) * 0.30, -0.10, 0];

  const lArmAim = [0.68 + pitchShare * 0.48, isPistol ? -0.44 : -0.54, 0.28];
  const lForeAim = [isPistol ? 0.74 : 0.88 - st.recoil * 0.10, isPistol ? -0.28 : -0.24, 0];

  let lAx = THREE.MathUtils.lerp(THREE.MathUtils.lerp(lArmIdle[0], lArmSprint[0], st.sprint), lArmAim[0], st.aim) + st.reload * 0.36;
  let lAy = THREE.MathUtils.lerp(THREE.MathUtils.lerp(lArmIdle[1], lArmSprint[1], st.sprint), lArmAim[1], st.aim) - st.reload * 0.28;
  let lAz = THREE.MathUtils.lerp(THREE.MathUtils.lerp(lArmIdle[2], lArmSprint[2], st.sprint), lArmAim[2], st.aim);

  let lFx = THREE.MathUtils.lerp(THREE.MathUtils.lerp(lForeIdle[0], lForeSprint[0], st.sprint), lForeAim[0], st.aim) + st.reload * 0.42;
  let lFy = THREE.MathUtils.lerp(THREE.MathUtils.lerp(lForeIdle[1], lForeSprint[1], st.sprint), lForeAim[1], st.aim);
  let lLz = 0;

  if (st.drop > 0.02) {
    rSx = THREE.MathUtils.lerp(rSx, 0, st.drop);
    rSy = THREE.MathUtils.lerp(rSy, 0, st.drop);
    rSz = THREE.MathUtils.lerp(rSz, 0.15, st.drop);
    rAx = THREE.MathUtils.lerp(rAx, 0.28, st.drop);
    rAy = THREE.MathUtils.lerp(rAy, 0.05, st.drop);
    rAz = THREE.MathUtils.lerp(rAz, 1.52, st.drop);
    rFx = THREE.MathUtils.lerp(rFx, 0.72, st.drop);
    rFy = THREE.MathUtils.lerp(rFy, 0.18, st.drop);

    lAx = THREE.MathUtils.lerp(lAx, 0.28, st.drop);
    lAy = THREE.MathUtils.lerp(lAy, -0.05, st.drop);
    lAz = THREE.MathUtils.lerp(lAz, -1.52, st.drop);
    lFx = THREE.MathUtils.lerp(lFx, 0.72, st.drop);
    lFy = THREE.MathUtils.lerp(lFy, -0.18, st.drop);
    lLz = THREE.MathUtils.lerp(lLz, 0, st.drop);
  }

  poseRigBone(rig.rightshoulder, rSx, rSy, rSz, smooth);
  poseRigBone(rig.rightarm, rAx, rAy, rAz, smooth);
  poseRigBone(rig.rightforearm, rFx, rFy, rFz, smooth);

  poseRigBone(rig.leftshoulder, 0.02, -0.08 * st.aim, 0, smooth);
  poseRigBone(rig.leftarm, lAx, lAy, lAz, smooth);
  poseRigBone(rig.leftforearm, lFx, lFy, lLz, smooth);
}

export function animateCharacter(root, dt, { speed = 0, sprint = false, aim = false, firing = false, reloading = false, crouch = false, grounded = true, dropping = false, aimPitch = 0, camera = null, hpRatio = 1, showBar = false } = {}) {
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
  if (u.shadowDisc) u.shadowDisc.visible = !dropping && grounded && (u.isRealSoldier || u.proceduralBody?.visible);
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
  } else if (u.isRealSoldier && u.boneRig) {
    animateRealHumanRig(u, dt, { speed, sprint, aim, firing, reloading, crouch, grounded, dropping, aimPitch });
  } else if (u.isRealSoldier) {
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