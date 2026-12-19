import * as THREE from 'three';
import { SKINS, WEAPONS } from './config.js';

function createWeaponMesh(weaponId = 'ar') {
  const w = WEAPONS[weaponId] || WEAPONS.ar;
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: w.color, roughness: 0.34, metalness: 0.78 });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.65, metalness: 0.25 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5d3921, roughness: 0.78, metalness: 0.05 });
  const accent = new THREE.MeshStandardMaterial({ color: new THREE.Color(w.rarity), roughness: 0.35, metalness: 0.4 });
  const lens = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.1, metalness: 0.9, emissive: 0x0ea5e9, emissiveIntensity: 0.3 });

  if (w.type === 'pistol') {
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.075, 0.24), steel);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.045, 0.21), polymer);
    frame.position.set(0, -0.045, 0.01);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.13, 0.072), polymer);
    grip.position.set(0, -0.1, 0.065);
    grip.rotation.x = 0.22;
    g.add(slide, frame, grip);
  } else if (w.type === 'sniper') {
    // Olive-drab AWM chassis with glass scope & bipod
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
    const bipodL = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 6), polymer);
    bipodL.position.set(-0.06, -0.08, -0.45);
    bipodL.rotation.z = -0.35;
    const bipodR = bipodL.clone();
    bipodR.position.x = 0.06;
    bipodR.rotation.z = 0.35;
    g.add(chassis, stock, barrel, muzzleBrake, scope, scopeLens, bipodL, bipodR);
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
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.12, 0.065), polymer);
    grip.position.set(0, -0.1, 0.14);
    grip.rotation.x = 0.22;
    g.add(body, barrel, mag, grip);
  } else {
    // M4A1 Tactical Rifle with red-dot, rail, stock & suppressor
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
    const opticBase = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.045, 0.11), polymer);
    opticBase.position.set(0, 0.072, 0.02);
    const opticLens = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.028, 0.01), lens);
    opticLens.position.set(0, 0.078, -0.036);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.06), polymer);
    grip.position.set(0, -0.1, 0.14);
    grip.rotation.x = 0.25;
    g.add(upper, handguard, barrel, stock, mag, opticBase, opticLens, grip);
  }
  return g;
}

export function createCharacterMesh(skinId = 'urban', showHpBar = false) {
  const skin = SKINS.find((s) => s.id === skinId) || SKINS[0];
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: skin.primary, roughness: 0.78, metalness: 0.08 });
  const secMat = new THREE.MeshStandardMaterial({ color: skin.secondary, roughness: 0.62, metalness: 0.2 });
  const accMat = new THREE.MeshStandardMaterial({ color: skin.accent, roughness: 0.42, metalness: 0.35 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc9946b, roughness: 0.85, metalness: 0.02 });
  const visorMat = new THREE.MeshStandardMaterial({ color: skin.visor, roughness: 0.08, metalness: 0.92 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.55, metalness: 0.35 });

  // Soft grounded contact shadow blob
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.03;
  root.add(shadowDisc);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Legs with tactical knee pads & boots
  const buildLeg = (sideX) => {
    const leg = new THREE.Group();
    leg.position.set(sideX, 0.74, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.098, 0.36, 10), bodyMat);
    thigh.position.y = -0.18;
    thigh.castShadow = true;
    const knee = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.18), padMat);
    knee.position.set(0, -0.36, -0.04);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.078, 0.32, 10), secMat);
    shin.position.y = -0.52;
    shin.castShadow = true;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.29), padMat);
    boot.position.set(0, -0.68, -0.04);
    boot.castShadow = true;
    leg.add(thigh, knee, shin, boot);
    return leg;
  };
  const leftLeg = buildLeg(-0.14);
  const rightLeg = buildLeg(0.14);

  // Pelvis / Belt
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.28), padMat);
  belt.position.set(0, 0.78, 0);
  const pouchL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.12), secMat);
  pouchL.position.set(-0.24, 0.78, -0.06);
  const pouchR = pouchL.clone();
  pouchR.position.x = 0.24;

  // Athletic Torso + Plate Carrier Vest
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.56, 0.28), bodyMat);
  torso.position.set(0, 1.09, 0);
  torso.castShadow = true;

  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.42, 0.34), secMat);
  vest.position.set(0, 1.1, 0);
  vest.castShadow = true;

  // Magazine pouches on chest
  for (let i = -1; i <= 1; i++) {
    const mp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.08), padMat);
    mp.position.set(i * 0.13, 1.04, -0.18);
    bodyPivot.add(mp);
  }
  const chestStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.045, 0.05), accMat);
  chestStripe.position.set(0, 1.22, -0.17);

  // Backpack with radio antenna
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.4, 0.2), secMat);
  pack.position.set(0, 1.11, 0.23);
  pack.castShadow = true;
  const packStrap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.22), accMat);
  packStrap.position.set(0, 1.2, 0.23);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.012, 0.44, 6), padMat);
  antenna.position.set(-0.14, 1.46, 0.24);

  // Neck + Head + Tactical Ballistic Helmet + Reflective Goggles + NVG Mount
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.1, 10), skinMat);
  neck.position.set(0, 1.41, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.175, 14, 12), skinMat);
  head.position.set(0, 1.56, 0);
  head.castShadow = true;

  const balaclava = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.14, 0.3), secMat);
  balaclava.position.set(0, 1.49, -0.02);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.205, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), secMat);
  helmet.position.set(0, 1.58, 0.01);
  helmet.castShadow = true;

  const helmetBand = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.016, 6, 16), accMat);
  helmetBand.rotation.x = Math.PI / 2;
  helmetBand.position.set(0, 1.59, 0.01);

  const nvgMount = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.06), padMat);
  nvgMount.position.set(0, 1.66, -0.19);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.095, 0.08), visorMat);
  visor.position.set(0, 1.56, -0.16);

  // Rounded shoulder pauldrons & articulated arms
  const buildArm = (sideX, rx) => {
    const arm = new THREE.Group();
    arm.position.set(sideX, 1.29, 0);
    arm.rotation.x = rx;
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), secMat);
    pauldron.scale.set(1, 0.9, 1.15);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.3, 8), bodyMat);
    upper.position.y = -0.15;
    upper.castShadow = true;
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.062, 0.28, 8), secMat);
    forearm.position.set(0, -0.38, -0.04);
    const glove = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.09), padMat);
    glove.position.set(0, -0.54, -0.05);
    arm.add(pauldron, upper, forearm, glove);
    return arm;
  };
  const leftArm = buildArm(-0.32, 0.88);
  const rightArm = buildArm(0.32, 1.28);

  // Weapon mount
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.26, 1.1, -0.44);
  const gunMesh = createWeaponMesh('ar');
  weaponMount.add(gunMesh);

  // Muzzle flash star
  const muzzleFlash = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 7, 7),
    new THREE.MeshBasicMaterial({ color: 0xffe484, transparent: true, opacity: 0.95 })
  );
  muzzleFlash.position.set(0, 0.02, -0.78);
  muzzleFlash.scale.set(1, 1, 2.2);
  muzzleFlash.visible = false;
  weaponMount.add(muzzleFlash);

  // Realistic Tactical Parachute Canopy
  const parachute = new THREE.Group();
  parachute.position.set(0, 3.15, 0);
  const canopyGeo = new THREE.SphereGeometry(2.15, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45);
  const canopy = new THREE.Mesh(
    canopyGeo,
    new THREE.MeshStandardMaterial({ color: skin.primary, roughness: 0.72, side: THREE.DoubleSide })
  );
  canopy.scale.set(1.35, 0.75, 0.85);
  parachute.add(canopy);
  const stripeC = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.25, 3.1),
    new THREE.MeshStandardMaterial({ color: skin.accent, roughness: 0.65 })
  );
  stripeC.position.y = 1.0;
  parachute.add(stripeC);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.75 });
  [[-2.2, -0.1, -0.7], [2.2, -0.1, -0.7], [-2.2, -0.1, 0.7], [2.2, -0.1, 0.7]].forEach(([lx, ly, lz]) => {
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(lx, ly, lz),
      new THREE.Vector3(lx > 0 ? 0.22 : -0.22, -2.0, 0.14),
    ]);
    parachute.add(new THREE.Line(lineGeo, lineMat));
  });
  parachute.visible = false;

  bodyPivot.add(
    leftLeg, rightLeg, belt, pouchL, pouchR, torso, vest, chestStripe,
    pack, packStrap, antenna, neck, head, balaclava, helmet, helmetBand,
    nvgMount, visor, leftArm, rightArm, weaponMount, parachute
  );

  // Floating overhead HP bar for enemies
  let hpFill = null;
  let hpGroup = null;
  if (showHpBar) {
    hpGroup = new THREE.Group();
    hpGroup.position.set(0, 2.15, 0);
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
    bodyPivot,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    weaponMount,
    muzzleFlash,
    gunMesh,
    parachute,
    bodyMat,
    secMat,
    accMat,
    visorMat,
    hpGroup,
    hpFill,
    currentWeaponId: 'ar',
    flashTimer: 0,
    origPrimary: new THREE.Color(skin.primary),
    animPhase: Math.random() * Math.PI * 2,
    breathPhase: Math.random() * Math.PI * 2,
  };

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
}

export function setCharacterWeapon(root, weaponId) {
  const u = root.userData;
  if (u.currentWeaponId === weaponId) return;
  u.currentWeaponId = weaponId;
  if (u.gunMesh) {
    u.weaponMount.remove(u.gunMesh);
  }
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
    }
  }

  if (u.muzzleFlash.visible) {
    u.muzzleFlash.rotation.z += dt * 45;
  }

  u.parachute.visible = dropping;

  if (speed > 0.35 && !dropping) {
    u.animPhase += dt * Math.min(14, 5 + speed * 1.15);
    const swing = Math.sin(u.animPhase) * (crouch ? 0.34 : 0.65);
    u.leftLeg.rotation.x = swing;
    u.rightLeg.rotation.x = -swing;
    u.bodyPivot.position.y = Math.abs(Math.sin(u.animPhase)) * 0.055 + (crouch ? -0.34 : 0);
    u.bodyPivot.rotation.z = Math.sin(u.animPhase) * 0.025;
  } else {
    u.breathPhase += dt * 2.1;
    u.leftLeg.rotation.x *= 0.82;
    u.rightLeg.rotation.x *= 0.82;
    u.bodyPivot.rotation.z *= 0.85;
    u.bodyPivot.position.y = THREE.MathUtils.lerp(
      u.bodyPivot.position.y,
      (crouch ? -0.34 : 0) + Math.sin(u.breathPhase) * 0.015,
      Math.min(1, dt * 10)
    );
  }

  u.weaponMount.position.y = crouch ? 0.92 : 1.1;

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
  u.flashTimer = 0.085;
  u.bodyMat.color.setHex(0xffffff);
  u.bodyMat.emissive.setHex(0xff3322);
}
