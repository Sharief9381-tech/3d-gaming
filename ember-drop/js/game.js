import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  SKINS, WEAPONS, POIS, ZONE_PHASES, BOT_NAMES, MAX_PLAYERS,
  PLAYER_MAX_HP, PLAYER_MAX_ARMOR, PLAYER_RADIUS, PLAYER_HEIGHT,
  CROUCH_HEIGHT, GRAVITY, HALF_WORLD, SCALE_CONFIG,
} from './config.js?v=12';
import { latLonToWorld } from './geo.js';
import { sound } from './audio.js';
import {
  createCharacterMesh, setCharacterSkin, setCharacterWeapon,
  animateCharacter, triggerHitFlash, preloadRealSoldier,
} from './character.js?v=18';
import { World, getTerrainHeight, getNearestPOI } from './world.js?v=19';
import { NetManager, quantize } from './net.js?v=20';

const $ = (id) => document.getElementById(id);

const ui = {
  canvas: $('game-canvas'),
  lobby: $('lobby-overlay'),
  hud: $('hud'),
  pause: $('pause-overlay'),
  result: $('result-overlay'),
  nameInput: $('player-name'),
  skinPicker: $('skin-picker'),
  netPill: $('net-status-pill'),
  mapStatus: $('map-status-pill'),
  humanStatus: $('human-status-pill'),
  mapLayerBtn: $('btn-map-layer'),
  lobbyCamBtn: $('btn-lobby-cam'),
  lobbyRotateHint: $('lobby-rotate-hint'),
  gameRoot: $('game-root'),
  rotateOverlay: $('rotate-overlay'),
  rotateBtn: $('btn-rotate-fullscreen'),
  fullMapBtn: $('btn-full-map'),
  fullMapOverlay: $('full-map-overlay'),
  fullMapCanvas: $('full-map-canvas'),
  closeFullMap: $('btn-close-full-map'),
  fullMapToggleLayer: $('btn-full-map-layer'),
  muteLobby: $('btn-mute-lobby'),
  mutePause: $('btn-pause-mute'),
  playSolo: $('btn-play-solo'),
  hostBtn: $('btn-host-room'),
  joinBtn: $('btn-join-room'),
  roomCodeInput: $('room-code-input'),
  roomPanel: $('room-panel'),
  roomCodeDisplay: $('room-code-display'),
  roomRoster: $('room-roster'),
  copyLink: $('btn-copy-link'),
  startOnline: $('btn-start-online'),
  leaveRoom: $('btn-leave-room'),
  roomMsg: $('room-message'),
  minimap: $('minimap'),
  poiLabel: $('poi-label'),
  alive: $('hud-alive'),
  kills: $('hud-kills'),
  zoneChip: $('zone-chip'),
  zoneLabel: $('hud-zone-label'),
  zoneTimer: $('hud-zone-timer'),
  killFeed: $('kill-feed'),
  crosshair: $('crosshair'),
  hitMarker: $('hit-marker'),
  planePrompt: $('plane-prompt'),
  planeAlt: $('plane-altitude'),
  lootPrompt: $('loot-prompt'),
  zoneAlert: $('zone-alert'),
  actionProg: $('action-progress'),
  actionLabel: $('action-progress-label'),
  actionFill: $('action-progress-fill'),
  medkits: $('hud-medkits'),
  gloo: $('hud-gloo'),
  helmet: $('hud-helmet'),
  vest: $('hud-vest'),
  hpFill: $('hud-hp-fill'),
  hpNum: $('hud-hp-num'),
  armorFill: $('hud-armor-fill'),
  armorNum: $('hud-armor-num'),
  sprintBtn: $('btn-hud-sprint'),
  weaponSlots: $('weapon-slots'),
  ammoMag: $('hud-ammo-mag'),
  ammoReserve: $('hud-ammo-reserve'),
  dmgNums: $('damage-numbers'),
  killBanner: $('kill-banner'),
  killBannerTarget: $('kill-banner-target'),
  dmgVig: $('damage-vignette'),
  zoneVig: $('zone-vignette'),
  healVig: $('heal-vignette'),
  scope: $('sniper-scope'),
  touch: $('touch-controls'),
  touchMove: $('touch-move-zone'),
  touchKnob: $('touch-move-knob'),
  touchAim: $('touch-aim-zone'),
  tbtnDrop: $('tbtn-drop'),
  tbtnSprint: $('tbtn-sprint'),
  resBanner: $('result-banner'),
  resRank: $('result-rank'),
  resKiller: $('result-killer'),
  resKills: $('res-kills'),
  resHeadshots: $('res-headshots'),
  resDamage: $('res-damage'),
  resTime: $('res-time'),
};

const minimapCtx = ui.minimap.getContext('2d');

class EmberDropGame {
  constructor() {
    this.state = 'LOBBY'; // LOBBY | PLANE | DROPPING | PLAYING | RESULT
    this.selectedSkin = SKINS[0].id;
    this.playerName = 'STRIKER';
    const coarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches;
    this.isTouch = Boolean(coarsePointer || (('ontouchstart' in window) && Math.min(window.innerWidth, window.innerHeight) <= 900));

    // Renderer & Scene (adaptive quality for smooth FPS on both mobile & desktop!)
    this.renderer = new THREE.WebGLRenderer({
      canvas: ui.canvas,
      antialias: !this.isTouch,
      powerPreference: 'high-performance',
    });
    this.targetPixelRatio = this.isTouch ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.25);
    this.currentPixelRatio = this.targetPixelRatio;
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isTouch;
    if (!this.isTouch) {
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
    }
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    // Skip expensive PMREM shader bake on mobile GPUs for instant startup & higher FPS
    if (!this.isTouch) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    }

    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.2, 1800);
    this.world = new World(this.scene, (status) => {
      if (ui.mapStatus) ui.mapStatus.textContent = status;
    }, this.isTouch);

    // Dynamic muzzle flash light for realistic weapon fire illumination
    this.muzzleLight = new THREE.PointLight(0xffcb66, 0, 14);
    this.scene.add(this.muzzleLight);
    this.muzzleLightTimer = 0;

    // Lobby showcase avatar: REAL rigged 3D human soldier standing south of Vidhana Soudha!
    this.lobbyCamMode = 'hero'; // 'hero' | 'flyover'
    this.lobbyAvatarYaw = 0; // interactive 360° user turntable rotation
    this.lobbySpinVel = 0;
    this.lobbyDragging = false;
    this.lobbyDragLastX = 0;
    this.lobbyTouchId = null;
    this.lobbyAvatar = createCharacterMesh(this.selectedSkin, false);
    const lobbyPt = latLonToWorld(12.9786, 77.5906);
    this.lobbyAvatar.position.set(lobbyPt.x, 0, lobbyPt.z);
    this.lobbyAvatar.rotation.y = Math.PI; // face south toward camera, framing Vidhana Soudha behind!
    this.scene.add(this.lobbyAvatar);
    ui.gameRoot?.classList.add('lobby-grab');
    ui.gameRoot?.classList.toggle('is-touch', this.isTouch);
    this.updateOrientationUI();
    preloadRealSoldier((msg) => {
      if (ui.humanStatus) {
        ui.humanStatus.textContent = this.selectedSkin === 'bhai' ? 'BHAI: REAL 3D HUMAN' : msg;
      }
    });
    this.lastWeaponSig = '';

    // Entities & match state
    this.actors = new Map(); // id -> actor
    this.loot = []; // { id, x, y, z, kind, value, weaponId, mesh }
    this.tracers = [];
    this.particles = [];
    this.gunBlips = []; // { x, z, life }
    this.zone = this.makeInitialZone();
    this.plane = { startX: -135, startZ: -45, endX: 135, endZ: 45, t: 0, dur: 22 };
    this.matchTime = 0;
    this.myKills = 0;
    this.myHeadshots = 0;
    this.myDamage = 0;
    this.killerName = '';
    this.myRank = MAX_PLAYERS;
    this.paused = false;
    this.pointerLocked = false;
    this.snapTimer = 0;
    this.poseTimer = 0;
    this.lastSentPose = { x: NaN, y: NaN, z: NaN, yaw: NaN, c: false, d: false, ip: true, w: '' };
    this.lastPoseSentAt = 0;
    this.hudTimer = 0;
    this.frameCount = 0;
    this.nextLootId = 1;
    this.particleGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    this.lootWeaponGeo = new THREE.BoxGeometry(0.9, 0.28, 0.34);
    this.lootItemGeo = new THREE.BoxGeometry(0.55, 0.45, 0.55);
    this.lootRingGeo = new THREE.RingGeometry(0.45, 0.62, 14);
    this.lootMatCache = new Map();
    this.initPools();
    this.lastTime = performance.now();
    this.elapsed = 0;

    // Feedback timers
    this.hitMarkerTimer = 0;
    this.dmgVigTimer = 0;
    this.healVigTimer = 0;
    this.killBannerTimer = 0;
    this.footstepTimer = 0;
    this.recoilPitch = 0;
    this.crosshairBloom = 0;

    // Input state
    this.keys = new Set();
    this.firing = false;
    this.ads = false;
    this.autoRun = false;
    this.lastWTap = 0;
    this.isSprinting = false;
    this.camEyeY = null;
    this.camOrbitOffset = 0; // 0 = rear/opposite side, Math.PI = front side of character
    this.camOrbitTarget = 0;
    this.yaw = 0;
    this.pitch = -0.06;
    this.touchMoveVec = { x: 0, y: 0 };
    this.touchMoveId = null;
    this.touchAimId = null;
    this.touchAimLast = { x: 0, y: 0 };

    // Reusable vectors (zero per-frame GC churn!)
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this._v4 = new THREE.Vector3();
    this._v5 = new THREE.Vector3();
    this._v6 = new THREE.Vector3();
    this._camDir = new THREE.Vector3();
    this._botOrigin = new THREE.Vector3();
    this._botAim = new THREE.Vector3();
    this._botDir = new THREE.Vector3();

    // Multiplayer
    this.net = new NetManager({
      onStatus: (text) => {
        ui.netPill.textContent = text;
        ui.netPill.className = 'pill ' + (this.net.isOnline ? 'pill-online' : 'pill-offline');
      },
      onRoomReady: (code, roster) => {
        ui.roomPanel.classList.remove('hidden');
        ui.roomCodeDisplay.textContent = code;
        ui.startOnline.classList.toggle('hidden', !this.net.isHost);
        ui.roomMsg.textContent = this.net.isHost
          ? `${roster.length} player(s) in room — share code or link, then click START MATCH!`
          : 'Waiting for host to start match...';
        this.renderRoster(roster);
      },
      onRoster: (roster) => {
        this.renderRoster(roster);
        if (this.net.isHost && this.state === 'LOBBY') {
          ui.roomMsg.textContent = `${roster.length} player(s) in room — share code or link, then click START MATCH!`;
        }
      },
      onError: (msg) => {
        ui.roomPanel.classList.remove('hidden');
        ui.roomMsg.textContent = msg;
      },
      onLeave: () => {
        ui.roomPanel.classList.add('hidden');
        ui.roomMsg.textContent = '';
      },
      onPeerLeave: (peerId) => {
        const actor = this.actors.get(peerId);
        if (actor && actor.alive) {
          this.eliminateActor(actor, null, 'LEFT', false);
        }
      },
      onMessage: (msg, fromId) => this.handleNetMessage(msg, fromId),
    });

    this.buildSkinPicker();
    this.bindEvents();
    this.checkUrlRoom();
    this.animate = this.animate.bind(this);
    requestAnimationFrame(this.animate);
  }

  makeInitialZone() {
    const cx = (Math.random() - 0.5) * 90;
    const cz = (Math.random() - 0.5) * 90;
    return {
      phase: 0,
      shrinking: false,
      timer: ZONE_PHASES[0].wait,
      cx: 0,
      cz: 0,
      currentRadius: 365,
      startCx: 0,
      startCz: 0,
      startRadius: 365,
      nextCx: cx,
      nextCz: cz,
      nextRadius: ZONE_PHASES[0].targetRadius,
      dps: ZONE_PHASES[0].dps,
    };
  }

  buildSkinPicker() {
    ui.skinPicker.innerHTML = '';
    SKINS.forEach((s) => {
      const btn = document.createElement('button');
      const isBhai = s.id === 'bhai';
      btn.className = 'skin-swatch' + (isBhai ? ' skin-swatch-bhai' : '') + (s.id === this.selectedSkin ? ' active' : '');
      btn.style.background = isBhai
        ? 'linear-gradient(135deg, #5a2614 0%, #2a1006 60%, #d4af37 100%)'
        : `linear-gradient(135deg, ${s.primary} 55%, ${s.secondary} 100%)`;
      if (isBhai) btn.textContent = 'BHAI';
      btn.title = s.name;
      btn.addEventListener('click', () => {
        sound.unlock();
        sound.playClick();
        this.selectedSkin = s.id;
        ui.skinPicker.querySelectorAll('.skin-swatch').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        setCharacterSkin(this.lobbyAvatar, s.id);
        if (ui.humanStatus) {
          ui.humanStatus.textContent = s.id === 'bhai' ? 'BHAI: REAL 3D HUMAN' : 'HUMAN: REAL 3D';
        }
      });
      ui.skinPicker.appendChild(btn);
    });
  }

  renderRoster(list) {
    ui.roomRoster.innerHTML = '';
    list.forEach((p) => {
      const chip = document.createElement('div');
      chip.className = 'roster-chip';
      chip.textContent = p.name + (p.isHost ? ' ★' : '');
      ui.roomRoster.appendChild(chip);
    });
  }

  checkUrlRoom() {
    const params = new URLSearchParams(window.location.search);
    const r = params.get('room');
    if (r) {
      ui.roomCodeInput.value = r.toUpperCase().slice(0, 6);
      ui.roomPanel.classList.remove('hidden');
      ui.roomMsg.textContent = `Room ${r.toUpperCase()} detected — click JOIN!`;
    }
  }

  bindEvents() {
    const handleResize = () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.updateOrientationUI();
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', () => setTimeout(handleResize, 120));
    screen.orientation?.addEventListener?.('change', () => setTimeout(handleResize, 120));
    ui.rotateBtn?.addEventListener('click', () => {
      sound.unlock();
      this.tryLockLandscape();
    });

    const toggleMute = () => {
      sound.unlock();
      const m = sound.toggleMute();
      const txt = m ? 'SFX: OFF' : 'SFX: ON';
      ui.muteLobby.textContent = txt;
      ui.mutePause.textContent = txt;
    };
    ui.muteLobby.addEventListener('click', toggleMute);
    ui.mutePause.addEventListener('click', toggleMute);

    if (ui.mapLayerBtn) {
      ui.mapLayerBtn.addEventListener('click', () => {
        sound.unlock();
        sound.playClick();
        const next = this.world.mapLayer === 'satellite' ? 'street' : 'satellite';
        this.world.setMapLayer(next);
        const label = next === 'satellite' ? 'MAP: SAT' : 'MAP: STREET';
        ui.mapLayerBtn.textContent = label;
        if (ui.fullMapToggleLayer) ui.fullMapToggleLayer.textContent = label;
        this.drawFullMap();
      });
    }

    const openFullMap = (show) => {
      if (!ui.fullMapOverlay) return;
      ui.fullMapOverlay.classList.toggle('hidden', !show);
      if (show) {
        this.firing = false;
        this.ads = false;
        document.exitPointerLock?.();
        this.drawFullMap();
      }
    };
    ui.fullMapBtn?.addEventListener('click', () => openFullMap(true));
    ui.closeFullMap?.addEventListener('click', () => openFullMap(false));
    ui.fullMapToggleLayer?.addEventListener('click', () => ui.mapLayerBtn?.click());
    ui.lobbyCamBtn?.addEventListener('click', () => {
      sound.unlock(); sound.playClick();
      this.lobbyCamMode = this.lobbyCamMode === 'hero' ? 'flyover' : 'hero';
      ui.lobbyCamBtn.textContent = this.lobbyCamMode === 'hero' ? 'VIEW: HERO' : 'VIEW: MAP';
      const inHero = this.lobbyCamMode === 'hero';
      ui.lobbyRotateHint?.classList.toggle('hidden', !inHero);
      ui.gameRoot?.classList.toggle('lobby-grab', inHero && this.state === 'LOBBY');
      if (inHero) this.lobbyAvatarYaw = 0;
    });

    // Interactive 360° drag/swipe to inspect lobby character from every angle
    const beginLobbyDrag = (clientX) => {
      if (this.state !== 'LOBBY' || this.lobbyCamMode !== 'hero') return false;
      this.lobbyDragging = true;
      this.lobbyDragLastX = clientX;
      this.lobbySpinVel = 0;
      ui.gameRoot?.classList.add('lobby-grabbing');
      ui.lobbyRotateHint?.classList.add('faded');
      return true;
    };
    const moveLobbyDrag = (clientX) => {
      if (!this.lobbyDragging || this.state !== 'LOBBY') return;
      const dx = clientX - this.lobbyDragLastX;
      this.lobbyDragLastX = clientX;
      const delta = dx * 0.011;
      this.lobbyAvatarYaw += delta;
      this.lobbySpinVel = delta * 50;
    };
    const endLobbyDrag = () => {
      if (!this.lobbyDragging) return;
      this.lobbyDragging = false;
      ui.gameRoot?.classList.remove('lobby-grabbing');
    };
    ui.canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0 && beginLobbyDrag(e.clientX)) return;
    });
    window.addEventListener('mousemove', (e) => moveLobbyDrag(e.clientX));
    window.addEventListener('mouseup', endLobbyDrag);
    ui.canvas.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      if (t && beginLobbyDrag(t.clientX)) this.lobbyTouchId = t.identifier;
    }, { passive: true });
    ui.canvas.addEventListener('touchmove', (e) => {
      if (!this.lobbyDragging) return;
      for (const t of e.changedTouches) {
        if (t.identifier === this.lobbyTouchId) moveLobbyDrag(t.clientX);
      }
    }, { passive: true });
    window.addEventListener('touchend', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.lobbyTouchId) {
          this.lobbyTouchId = null;
          endLobbyDrag();
        }
      }
    });
    window.addEventListener('touchcancel', endLobbyDrag);

    ui.playSolo.addEventListener('click', () => {
      sound.unlock();
      sound.playClick();
      if (this.isTouch) this.tryLockLandscape();
      if (this.net.isOnline) this.net.leave();
      this.playerName = (ui.nameInput.value.trim() || 'STRIKER').toUpperCase();
      this.startMatch(false);
    });

    ui.hostBtn.addEventListener('click', () => {
      sound.unlock();
      sound.playClick();
      this.playerName = (ui.nameInput.value.trim() || 'STRIKER').toUpperCase();
      this.net.hostRoom(this.playerName, this.selectedSkin);
    });

    ui.joinBtn.addEventListener('click', () => {
      sound.unlock();
      sound.playClick();
      this.playerName = (ui.nameInput.value.trim() || 'STRIKER').toUpperCase();
      this.net.joinRoom(ui.roomCodeInput.value, this.playerName, this.selectedSkin);
    });

    ui.copyLink.addEventListener('click', () => {
      const url = this.net.getShareUrl();
      navigator.clipboard?.writeText(url).then(() => {
        ui.roomMsg.textContent = 'Invite link copied! Send it to friends.';
      }).catch(() => {
        ui.roomMsg.textContent = url;
      });
    });

    ui.startOnline.addEventListener('click', () => {
      if (!this.net.isHost) return;
      sound.unlock();
      sound.playClick();
      if (this.isTouch) this.tryLockLandscape();
      this.startMatch(true);
    });

    ui.leaveRoom.addEventListener('click', () => this.net.leave());

    // Pause / Result buttons
    $('btn-hud-pause').addEventListener('click', () => this.setPaused(true));
    $('btn-resume').addEventListener('click', () => this.setPaused(false));
    $('btn-quit-match').addEventListener('click', () => this.returnToLobby());
    $('btn-play-again').addEventListener('click', () => {
      if (this.net.isOnline && !this.net.isHost) {
        this.returnToLobby();
      } else {
        this.startMatch(this.net.isHost);
      }
    });
    $('btn-back-lobby').addEventListener('click', () => this.returnToLobby());

    // Utility click buttons
    $('btn-util-heal').addEventListener('click', () => this.tryHeal());
    $('btn-util-gloo').addEventListener('click', () => this.tryGlooWall());
    ui.sprintBtn?.addEventListener('click', () => {
      this.autoRun = !this.autoRun;
      ui.sprintBtn.blur();
    });

    // Keyboard
    window.addEventListener('keydown', (e) => {
      if (document.activeElement === ui.nameInput || document.activeElement === ui.roomCodeInput) return;
      const k = e.code;
      this.keys.add(k);

      if (k === 'KeyM') { toggleMute(); return; }
      if (k === 'Tab') {
        e.preventDefault();
        if (ui.fullMapOverlay) {
          const isOpen = !ui.fullMapOverlay.classList.contains('hidden');
          ui.fullMapOverlay.classList.toggle('hidden', isOpen);
          if (!isOpen) {
            this.firing = false; this.ads = false;
            document.exitPointerLock?.();
            this.drawFullMap();
          }
        }
        return;
      }
      if (this.state === 'PLANE' && (k === 'KeyF' || k === 'Space')) {
        e.preventDefault();
        this.jumpFromPlane();
        return;
      }
      if (this.state !== 'PLAYING' && this.state !== 'DROPPING') return;

      if (k === 'Space') e.preventDefault();
      if (k === 'KeyW' && !e.repeat) {
        const now = performance.now();
        if (now - this.lastWTap < 280) this.autoRun = true;
        this.lastWTap = now;
      }
      if (k === 'KeyS' || k === 'ArrowDown') this.autoRun = false;
      if ((k === 'Equal' || k === 'Backquote') && !e.repeat) this.autoRun = !this.autoRun;

      if (k === 'KeyR') this.startReload();
      if (k === 'KeyG' || k === 'KeyQ') this.tryGlooWall();
      if (k === 'KeyH' || k === 'KeyB') this.tryHeal();
      if (k === 'KeyC') {
        const me = this.getMe();
        if (me) {
          me.crouch = !me.crouch;
          if (me.crouch) this.autoRun = false;
        }
      }
      if (k === 'Digit1') this.switchSlot(0);
      if (k === 'Digit2') this.switchSlot(1);
      if (k === 'Digit3') this.switchSlot(2);
      if (k === 'KeyE' || k === 'KeyF') this.tryManualPickup();
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // Pointer Lock & Mouse
    ui.canvas.addEventListener('mousedown', (e) => {
      if (this.state !== 'PLAYING' && this.state !== 'DROPPING' && this.state !== 'PLANE') return;
      sound.unlock();
      if (!this.isTouch && !this.pointerLocked && !this.paused) {
        ui.canvas.requestPointerLock?.();
      }
      if (e.button === 0) this.firing = true;
      if (e.button === 2) this.ads = true;
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.firing = false;
      if (e.button === 2) this.ads = false;
    });

    window.addEventListener('contextmenu', (e) => {
      if (this.state === 'PLAYING' || this.state === 'DROPPING') e.preventDefault();
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === ui.canvas;
      if (!this.pointerLocked && (this.state === 'PLAYING' || this.state === 'DROPPING') && !this.isTouch && !this.paused) {
        // Keep seamless play unless user paused intentionally
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.state === 'LOBBY' || this.state === 'RESULT' || this.paused) return;
      if (this.pointerLocked || e.buttons & 1 || e.buttons & 2) {
        const sens = this.ads ? 0.0014 : 0.0024;
        this.yaw -= e.movementX * sens;
        this.pitch = Math.max(-0.95, Math.min(0.68, this.pitch - e.movementY * sens));
      }
    });

    window.addEventListener('wheel', (e) => {
      if (this.state !== 'PLAYING') return;
      const me = this.getMe();
      if (!me) return;
      const dir = e.deltaY > 0 ? 1 : -1;
      for (let step = 1; step <= 3; step++) {
        const idx = (me.activeSlot + dir * step + 3) % 3;
        if (me.slots[idx]) {
          this.switchSlot(idx);
          break;
        }
      }
    }, { passive: true });

    this.bindTouchControls();
  }

  bindTouchControls() {
    if (!this.isTouch) return;

    ui.touchMove.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      this.touchMoveId = t.identifier;
      this.updateTouchMove(t);
    }, { passive: false });

    ui.touchMove.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this.touchMoveId) this.updateTouchMove(t);
      }
    }, { passive: false });

    const endMove = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touchMoveId) {
          this.touchMoveId = null;
          this.touchMoveVec = { x: 0, y: 0 };
          ui.touchKnob.style.transform = 'translate(0px, 0px)';
        }
      }
    };
    ui.touchMove.addEventListener('touchend', endMove);
    ui.touchMove.addEventListener('touchcancel', endMove);

    ui.touchAim.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      this.touchAimId = t.identifier;
      this.touchAimLast = { x: t.clientX, y: t.clientY };
    }, { passive: false });

    ui.touchAim.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this.touchAimId) {
          const dx = t.clientX - this.touchAimLast.x;
          const dy = t.clientY - this.touchAimLast.y;
          this.touchAimLast = { x: t.clientX, y: t.clientY };
          const sens = this.ads ? 0.003 : 0.0052;
          this.yaw -= dx * sens;
          this.pitch = Math.max(-0.95, Math.min(0.68, this.pitch - dy * sens));
        }
      }
    }, { passive: false });

    const endAim = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touchAimId) this.touchAimId = null;
      }
    };
    ui.touchAim.addEventListener('touchend', endAim);
    ui.touchAim.addEventListener('touchcancel', endAim);

    const bindHold = (id, down, up) => {
      const el = $(id);
      el.addEventListener('touchstart', (e) => { e.preventDefault(); sound.unlock(); down(); }, { passive: false });
      el.addEventListener('touchend', (e) => { e.preventDefault(); up?.(); }, { passive: false });
      el.addEventListener('touchcancel', () => up?.());
    };
    bindHold('tbtn-fire', () => { this.firing = true; }, () => { this.firing = false; });
    bindHold('tbtn-ads', () => { this.ads = !this.ads; });
    bindHold('tbtn-jump', () => this.keys.add('Space'), () => this.keys.delete('Space'));
    bindHold('tbtn-crouch', () => { const me = this.getMe(); if (me) me.crouch = !me.crouch; });
    bindHold('tbtn-reload', () => this.startReload());
    bindHold('tbtn-gloo', () => this.tryGlooWall());
    bindHold('tbtn-heal', () => this.tryHeal());
    bindHold('tbtn-drop', () => this.jumpFromPlane());
    bindHold('tbtn-sprint', () => { this.autoRun = !this.autoRun; });
  }

  updateTouchMove(t) {
    const rect = ui.touchMove.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = 38;
    let dx = t.clientX - cx;
    let dy = t.clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
    ui.touchKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.touchMoveVec = { x: dx / maxR, y: dy / maxR };
  }

  updateOrientationUI() {
    if (!ui.rotateOverlay) return;
    const isPortrait = window.innerHeight > window.innerWidth;
    const showRotate = this.isTouch && isPortrait;
    ui.rotateOverlay.classList.toggle('hidden', !showRotate);
    if (showRotate) {
      this.firing = false;
      this.touchMoveId = null;
      this.touchAimId = null;
      this.touchMoveVec = { x: 0, y: 0 };
      if (ui.touchKnob) ui.touchKnob.style.transform = 'translate(0px, 0px)';
    }
  }

  async tryLockLandscape() {
    if (!this.isTouch) return;
    try {
      const root = ui.gameRoot || document.documentElement;
      if (!document.fullscreenElement && root.requestFullscreen) {
        await root.requestFullscreen().catch(() => {});
      }
    } catch {}
    try {
      if (screen.orientation?.lock) {
        await screen.orientation.lock('landscape');
      }
    } catch {}
    this.updateOrientationUI();
  }

  setPaused(flag) {
    if (this.state === 'LOBBY' || this.state === 'RESULT') return;
    this.paused = flag;
    ui.pause.classList.toggle('hidden', !flag);
    if (flag) {
      this.firing = false;
      this.ads = false;
      document.exitPointerLock?.();
    } else if (!this.isTouch) {
      ui.canvas.requestPointerLock?.();
    }
  }

  clearMatchObjects() {
    for (const a of this.actors.values()) {
      this.scene.remove(a.mesh);
    }
    this.actors.clear();
    for (const l of this.loot) this.scene.remove(l.mesh);
    this.loot = [];
    for (const tr of this.tracers) { tr.line.visible = false; tr.active = false; }
    for (const p of this.particles) { p.mesh.visible = false; p.active = false; }
    this.world.clearGlooWalls();
    ui.killFeed.innerHTML = '';
    ui.dmgNums.innerHTML = '';
    this.gunBlips = [];
  }

  createActor({ id, name, skin, isBot = false, isMe = false, isRemote = false, x = 0, y = 78, z = 0 }) {
    const mesh = createCharacterMesh(skin, !isMe);
    mesh.position.set(x, y, z);
    mesh.visible = false; // hidden while in plane
    this.scene.add(mesh);

    const starterPistol = { weaponId: 'pistol', mag: WEAPONS.pistol.magSize, reserve: WEAPONS.pistol.reserveStart };
    const starterAR = { weaponId: 'ar', mag: WEAPONS.ar.magSize, reserve: WEAPONS.ar.reserveStart };
    const actor = {
      id, name, skin, isBot, isMe, isRemote,
      mesh,
      pos: new THREE.Vector3(x, y, z),
      targetPos: new THREE.Vector3(x, y, z),
      vel: new THREE.Vector3(),
      yaw: Math.random() * Math.PI * 2,
      targetYaw: 0,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      armor: 0,
      helmetLv: 0,
      vestLv: 0,
      alive: true,
      inPlane: true,
      dropping: false,
      crouch: false,
      grounded: false,
      slots: [starterAR, null, starterPistol],
      activeSlot: 0,
      medkits: 2,
      gloo: 3,
      fireCd: 0,
      reloadTimer: 0,
      reloadTotal: 0,
      healTimer: 0,
      muzzleTimer: 0,
      kills: 0,
      // Pro AI state (matches real player capabilities)
      aiDropAt: 0.1 + Math.random() * 0.76,
      aiDropTarget: new THREE.Vector3(
        (POIS[Math.floor(Math.random() * POIS.length)]?.x || 0) + (Math.random() - 0.5) * 48,
        0,
        (POIS[Math.floor(Math.random() * POIS.length)]?.z || 0) + (Math.random() - 0.5) * 48
      ),
      aiTargetId: null,
      aiGoal: new THREE.Vector3(),
      aiLootGoal: new THREE.Vector3(),
      aiHasLootGoal: false,
      aiDecisionTimer: 0,
      aiStrafeDir: Math.random() > 0.5 ? 1 : -1,
      aiStrafeTimer: 0.4 + Math.random() * 0.6,
      aiSkill: 0.82 + Math.random() * 0.16,
      aiGlooCd: 0,
      aiJumpCd: 0.8 + Math.random() * 1.4,
      aiCrouchTimer: 0,
      aiBurstLeft: 0,
      aiBurstPause: 0,
      aiReactionTimer: 0,
      aiLastHp: PLAYER_MAX_HP,
      aiStuckTimer: 0,
      aiLastPos: new THREE.Vector3(x, y, z),
      aiLastTargetPos: new THREE.Vector3(),
      aiLastTargetId: null,
    };

    if (actor.slots[actor.activeSlot]) {
      setCharacterWeapon(mesh, actor.slots[actor.activeSlot].weaponId);
    }

    this.actors.set(id, actor);
    return actor;
  }

  startMatch(online = false, seedPacket = null) {
    this.clearMatchObjects();
    this.lobbyAvatar.visible = false;
    this.paused = false;
    this.matchTime = 0;
    this.myKills = 0;
    this.myHeadshots = 0;
    this.myDamage = 0;
    this.killerName = '';
    this.firing = false;
    this.ads = false;
    this.recoilPitch = 0;
    this.crosshairBloom = 0;

    // Flight path across real Central Bengaluru
    if (seedPacket?.plane) {
      this.plane = seedPacket.plane;
    } else {
      const ang = Math.random() * Math.PI * 2;
      const r = 350;
      this.plane = {
        startX: Math.cos(ang) * r,
        startZ: Math.sin(ang) * r,
        endX: -Math.cos(ang) * r,
        endZ: -Math.sin(ang) * r,
        t: 0,
        dur: 22,
      };
    }

    this.zone = seedPacket?.zone || this.makeInitialZone();
    this.world.planeGroup.visible = true;

    const myId = online ? this.net.myId : 'local';

    if (online && this.net.isHost) {
      // Friends-only room: NO bots added!
      const roster = this.net.getRoster();
      const playerDefs = roster.map((p) => ({
        id: p.id, name: p.name, skin: p.skin, isBot: false,
      }));
      this.net.broadcast({
        t: 'start',
        plane: this.plane,
        zone: this.zone,
        players: playerDefs,
      });
      for (const p of playerDefs) {
        this.createActor({
          id: p.id,
          name: p.name,
          skin: p.skin,
          isBot: false,
          isMe: p.id === myId,
          isRemote: p.id !== myId,
          x: this.plane.startX,
          y: 78,
          z: this.plane.startZ,
        });
      }
    } else if (online && seedPacket?.players) {
      for (const p of seedPacket.players) {
        if (p.isBot) continue;
        this.createActor({
          id: p.id,
          name: p.name,
          skin: p.skin,
          isBot: false,
          isMe: p.id === myId,
          isRemote: p.id !== myId,
          x: this.plane.startX,
          y: 78,
          z: this.plane.startZ,
        });
      }
    } else {
      // Solo Battle Royale with player-parity Pro Bots (online rooms stay friends-only!)
      this.createActor({
        id: 'local',
        name: this.playerName,
        skin: this.selectedSkin,
        isMe: true,
        x: this.plane.startX,
        y: 78,
        z: this.plane.startZ,
      });

      const botCount = this.isTouch ? SCALE_CONFIG.soloBotCountMobile : SCALE_CONFIG.soloBotCountDesktop;
      const shuffledNames = [...BOT_NAMES].sort(() => Math.random() - 0.5);
      for (let i = 0; i < botCount; i++) {
        const skin = SKINS[Math.floor(Math.random() * SKINS.length)].id;
        this.createActor({
          id: `bot-${i + 1}`,
          name: shuffledNames[i % shuffledNames.length],
          skin,
          isBot: true,
          isMe: false,
          isRemote: false,
          x: this.plane.startX,
          y: 78,
          z: this.plane.startZ,
        });
      }
    }

    this.spawnInitialLoot();

    // Update UI
    this.state = 'PLANE';
    this.autoRun = false;
    this.isSprinting = false;
    this.camEyeY = null;
    this.camOrbitOffset = 0;
    this.camOrbitTarget = 0;
    this.lobbyDragging = false;
    ui.gameRoot?.classList.remove('lobby-grab', 'lobby-grabbing');
    ui.lobbyRotateHint?.classList.add('hidden');
    ui.lobby.classList.add('hidden');
    ui.result.classList.add('hidden');
    ui.pause.classList.add('hidden');
    ui.hud.classList.remove('hidden');
    ui.planePrompt.classList.remove('hidden');
    ui.touch.classList.toggle('hidden', !this.isTouch);
    ui.tbtnDrop.classList.remove('hidden');
    this.yaw = Math.atan2(-(this.plane.endX - this.plane.startX), -(this.plane.endZ - this.plane.startZ));
    this.pitch = -0.35;
    this.updateHUD();
  }

  returnToLobby() {
    this.clearMatchObjects();
    this.world.planeGroup.visible = false;
    this.lobbyAvatar.visible = true;
    this.state = 'LOBBY';
    this.paused = false;
    this.firing = false;
    this.ads = false;
    this.autoRun = false;
    this.isSprinting = false;
    this.camEyeY = null;
    this.camOrbitOffset = 0;
    this.camOrbitTarget = 0;
    document.exitPointerLock?.();
    ui.hud.classList.add('hidden');
    ui.pause.classList.add('hidden');
    ui.result.classList.add('hidden');
    ui.scope.classList.add('hidden');
    ui.zoneVig.classList.add('hidden');
    ui.dmgVig.classList.add('hidden');
    ui.healVig.classList.add('hidden');
    ui.zoneAlert.classList.add('hidden');
    ui.planePrompt.classList.add('hidden');
    ui.lobby.classList.remove('hidden');
    const inHero = this.lobbyCamMode === 'hero';
    ui.gameRoot?.classList.toggle('lobby-grab', inHero);
    ui.lobbyRotateHint?.classList.toggle('hidden', !inHero);
    ui.lobbyRotateHint?.classList.remove('faded');
  }

  spawnInitialLoot() {
    const gunPool = ['ar', 'smg', 'ar', 'shotgun', 'smg', 'sniper'];
    const spots = this.world.lootSpawns;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const roll = Math.random();
      let kind = 'weapon';
      let weaponId = gunPool[Math.floor(Math.random() * gunPool.length)];
      let value = 1;
      if (roll > 0.62 && roll <= 0.76) {
        kind = 'medkit';
      } else if (roll > 0.76 && roll <= 0.88) {
        kind = 'gloo';
        value = 2;
      } else if (roll > 0.88) {
        kind = Math.random() > 0.4 ? 'vest' : 'helmet';
        value = 1 + Math.floor(Math.random() * 3);
      }
      this.addLootItem(s.x, s.z, kind, weaponId, value);
    }
  }

  initPools() {
    const tCount = this.isTouch ? SCALE_CONFIG.tracerPoolMobile : SCALE_CONFIG.tracerPoolDesktop;
    for (let i = 0; i < tCount; i++) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const mat = new THREE.LineBasicMaterial({ color: 0xffe48f, transparent: true, opacity: 0.9 });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      this.scene.add(line);
      this.tracers.push({ line, life: 0, maxLife: 0.085, active: false });
    }
    this.tracerCursor = 0;

    const pCount = this.isTouch ? SCALE_CONFIG.particlePoolMobile : SCALE_CONFIG.particlePoolDesktop;
    for (let i = 0; i < pCount; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.particles.push({ mesh, vel: new THREE.Vector3(), life: 0, maxLife: 0.45, active: false });
    }
    this.particleCursor = 0;
  }

  _getLootMaterials(colorHex) {
    let pair = this.lootMatCache.get(colorHex);
    if (!pair) {
      pair = {
        box: new THREE.MeshStandardMaterial({ color: colorHex, emissive: colorHex, emissiveIntensity: 0.35, roughness: 0.35 }),
        ring: new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.65, side: THREE.DoubleSide }),
      };
      this.lootMatCache.set(colorHex, pair);
    }
    return pair;
  }

  addLootItem(x, z, kind, weaponId = 'ar', value = 1) {
    const y = getTerrainHeight(x, z) + 0.42;
    let color = 0xffbf3f;
    if (kind === 'medkit') color = 0x22e58b;
    else if (kind === 'gloo') color = 0x38bdf8;
    else if (kind === 'vest' || kind === 'helmet') color = 0x60a5fa;
    else color = new THREE.Color(WEAPONS[weaponId].rarity).getHex();

    const mats = this._getLootMaterials(color);
    const g = new THREE.Group();
    const box = new THREE.Mesh(kind === 'weapon' ? this.lootWeaponGeo : this.lootItemGeo, mats.box);
    const ring = new THREE.Mesh(this.lootRingGeo, mats.ring);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.3;
    g.add(box, ring);
    g.position.set(x, y, z);
    this.scene.add(g);

    this.loot.push({ id: this.nextLootId++, x, y, z, kind, weaponId, value, mesh: g });
  }

  getMe() {
    return this.actors.get(this.net.isOnline ? this.net.myId : 'local') || null;
  }

  getActiveWeapon(actor) {
    if (!actor) return null;
    return actor.slots[actor.activeSlot] || null;
  }

  jumpFromPlane() {
    if (this.state !== 'PLANE') return;
    const me = this.getMe();
    if (!me) return;
    me.inPlane = false;
    me.dropping = true;
    me.mesh.visible = true;
    me.pos.copy(this.world.planeGroup.position);
    me.pos.y -= 2.5;
    me.vel.set(0, -5, 0);
    this.state = 'DROPPING';
    ui.planePrompt.classList.add('hidden');
    ui.tbtnDrop.classList.add('hidden');
    sound.playClick();
    if (!this.isTouch) ui.canvas.requestPointerLock?.();
    if (this.net.isOnline) {
      this.net.send({ t: 'drop', id: me.id, x: me.pos.x, y: me.pos.y, z: me.pos.z });
    }
  }

  switchSlot(idx) {
    const me = this.getMe();
    if (!me || !me.alive || !me.slots[idx] || me.activeSlot === idx) return;
    me.activeSlot = idx;
    me.reloadTimer = 0;
    setCharacterWeapon(me.mesh, me.slots[idx].weaponId);
    sound.playClick();
    this.updateHUD();
  }

  startReload() {
    const me = this.getMe();
    if (!me || !me.alive || me.dropping || me.inPlane) return;
    const slot = this.getActiveWeapon(me);
    if (!slot) return;
    const def = WEAPONS[slot.weaponId];
    if (me.reloadTimer > 0 || slot.mag >= def.magSize || slot.reserve <= 0) return;
    me.reloadTimer = def.reloadTime;
    me.reloadTotal = def.reloadTime;
    me.healTimer = 0;
    sound.playReload();
  }

  tryHeal() {
    const me = this.getMe();
    if (!me || !me.alive || me.dropping || me.inPlane) return;
    if (me.medkits <= 0 || me.hp >= PLAYER_MAX_HP || me.healTimer > 0) return;
    me.healTimer = 2.6;
    me.reloadTimer = 0;
    sound.playClick();
  }

  tryGlooWall() {
    const me = this.getMe();
    if (!me || !me.alive || me.dropping || me.inPlane) return;
    if (me.gloo <= 0) return;
    me.gloo--;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const gx = me.pos.x + fx * 3.8;
    const gz = me.pos.z + fz * 3.8;
    this.world.spawnGlooWall(gx, gz, this.yaw);
    sound.playGloo();
    this.spawnBurst(new THREE.Vector3(gx, getTerrainHeight(gx, gz) + 1.2, gz), 0x45d7ff, 12);
    if (this.net.isOnline) {
      this.net.send({ t: 'gloo', x: gx, z: gz, yaw: this.yaw });
    }
    this.updateHUD();
  }

  tryManualPickup() {
    const me = this.getMe();
    if (!me || !me.alive || me.dropping || me.inPlane) return;
    let nearest = null;
    let bestD = 3.2;
    for (const item of this.loot) {
      if (item.kind !== 'weapon') continue;
      const d = Math.hypot(item.x - me.pos.x, item.z - me.pos.z);
      if (d < bestD) { bestD = d; nearest = item; }
    }
    if (!nearest) return;
    const def = WEAPONS[nearest.weaponId];
    const targetSlot = !me.slots[0] ? 0 : !me.slots[1] ? 1 : (me.activeSlot < 2 ? me.activeSlot : 0);
    me.slots[targetSlot] = { weaponId: def.id, mag: def.magSize, reserve: def.reserveStart };
    me.activeSlot = targetSlot;
    me.reloadTimer = 0;
    setCharacterWeapon(me.mesh, def.id);
    this.removeLoot(nearest);
    sound.playPickup();
    this.updateHUD();
  }

  removeLoot(item) {
    this.scene.remove(item.mesh);
    this.loot = this.loot.filter((l) => l !== item);
  }

  spawnTracer(from, to, color = 0xffe48f) {
    if (this.tracers.length === 0) return;
    const tr = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    const posAttr = tr.line.geometry.attributes.position;
    posAttr.setXYZ(0, from.x, from.y, from.z);
    posAttr.setXYZ(1, to.x, to.y, to.z);
    posAttr.needsUpdate = true;
    tr.line.material.color.setHex(color);
    tr.line.material.opacity = 0.9;
    tr.line.visible = true;
    tr.life = 0.085;
    tr.maxLife = 0.085;
    tr.active = true;
  }

  spawnBurst(pos, color = 0xffb347, count = 7) {
    if (this.particles.length === 0) return;
    const n = this.isTouch ? Math.min(4, count) : count;
    for (let i = 0; i < n; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particles.length;
      p.mesh.position.copy(pos);
      p.mesh.material.color.setHex(color);
      p.mesh.material.opacity = 1;
      p.mesh.visible = true;
      p.vel.set((Math.random() - 0.5) * 7, 2 + Math.random() * 5, (Math.random() - 0.5) * 7);
      p.life = 0.25 + Math.random() * 0.25;
      p.maxLife = p.life;
      p.active = true;
    }
  }

  spawnDamageNumber(worldPos, amount, isHeadshot) {
    const p = worldPos.clone().project(this.camera);
    if (p.z > 1) return;
    const x = (p.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-p.y * 0.5 + 0.5) * window.innerHeight;
    const el = document.createElement('div');
    el.className = 'dmg-num' + (isHeadshot ? ' hs' : '');
    el.textContent = isHeadshot ? `${Math.round(amount)}!` : `${Math.round(amount)}`;
    el.style.left = `${x + (Math.random() - 0.5) * 18}px`;
    el.style.top = `${y}px`;
    ui.dmgNums.appendChild(el);
    setTimeout(() => el.remove(), 750);
  }

  addKillFeed(killer, victim, weaponName, isHeadshot, involvesMe) {
    const item = document.createElement('div');
    item.className = 'feed-item' + (involvesMe ? ' feed-me' : '') + (isHeadshot ? ' feed-hs' : '');
    item.innerHTML = `<span>${killer}</span><span class="feed-weapon">[${weaponName}${isHeadshot ? ' ★' : ''}]</span><span>${victim}</span>`;
    ui.killFeed.prepend(item);
    while (ui.killFeed.children.length > 5) ui.killFeed.lastChild.remove();
    setTimeout(() => item.remove(), 6500);
  }

  // Test ray against living enemy hitboxes (Head sphere checked FIRST!)
  raycastActors(origin, dir, maxDist, ignoreId) {
    let best = null;
    for (const a of this.actors.values()) {
      if (!a.alive || a.inPlane || a.id === ignoreId) continue;
      const headY = a.pos.y + (a.crouch ? 1.05 : 1.52);
      const headR = 0.38;

      // Head sphere
      const hx = a.pos.x - origin.x;
      const hy = headY - origin.y;
      const hz = a.pos.z - origin.z;
      const tProj = hx * dir.x + hy * dir.y + hz * dir.z;
      if (tProj > 0 && tProj < maxDist) {
        const dSq = (hx * hx + hy * hy + hz * hz) - tProj * tProj;
        if (dSq <= headR * headR) {
          if (!best || tProj < best.dist) {
            best = {
              actor: a,
              dist: tProj,
              headshot: true,
              point: new THREE.Vector3(origin.x + dir.x * tProj, origin.y + dir.y * tProj, origin.z + dir.z * tProj),
            };
          }
          continue;
        }
      }

      // Body cylinder approx via sphere-like check along vertical segment
      const bodyTop = a.pos.y + (a.crouch ? 0.92 : 1.32);
      const bodyBot = a.pos.y + 0.25;
      const bx = a.pos.x - origin.x;
      const bz = a.pos.z - origin.z;
      const flatLenSq = dir.x * dir.x + dir.z * dir.z;
      if (flatLenSq > 1e-5) {
        const t = (bx * dir.x + bz * dir.z) / flatLenSq;
        if (t > 0 && t < maxDist) {
          const px = origin.x + dir.x * t;
          const py = origin.y + dir.y * t;
          const pz = origin.z + dir.z * t;
          const distXZ = Math.hypot(px - a.pos.x, pz - a.pos.z);
          if (distXZ <= 0.62 && py >= bodyBot && py <= bodyTop + 0.1) {
            if (!best || t < best.dist) {
              best = { actor: a, dist: t, headshot: false, point: new THREE.Vector3(px, py, pz) };
            }
          }
        }
      }
    }
    return best;
  }

  fireWeapon(shooter, origin, dir, weaponId, fromRemote = false) {
    const def = WEAPONS[weaponId] || WEAPONS.ar;
    const me = this.getMe();
    const dToMe = me ? shooter.pos.distanceTo(me.pos) : 10;
    const volScale = shooter.isMe ? 1 : Math.max(0, 1 - dToMe / 110);
    sound.playShot(def.type, volScale);

    // Muzzle flash & dynamic point light illumination
    shooter.mesh.userData.muzzleFlash.visible = true;
    shooter.muzzleTimer = 0.05;
    if (dToMe < 55) {
      this.muzzleLight.position.set(shooter.pos.x, shooter.pos.y + 1.3, shooter.pos.z);
      this.muzzleLight.intensity = shooter.isMe ? 5.5 : 3.0;
      this.muzzleLightTimer = 0.055;
    }

    // Minimap gunfire blip for enemies
    if (!shooter.isMe && dToMe < 95) {
      this.gunBlips.push({ x: shooter.pos.x, z: shooter.pos.z, life: 1.4 });
    }

    const muzzlePos = new THREE.Vector3(shooter.pos.x, shooter.pos.y + (shooter.crouch ? 0.92 : 1.25), shooter.pos.z);
    const spread = shooter.isMe
      ? (this.ads ? def.adsSpread : def.spread)
      : THREE.MathUtils.lerp(def.spread, def.adsSpread, Math.min(1, shooter.aiSkill * 0.88));

    for (let p = 0; p < def.pellets; p++) {
      const sd = dir.clone();
      sd.x += (Math.random() - 0.5) * spread * 2;
      sd.y += (Math.random() - 0.5) * spread * 2;
      sd.z += (Math.random() - 0.5) * spread * 2;
      sd.normalize();

      const worldHit = this.world.raycastColliders(origin, sd, def.range);
      const actorHit = this.raycastActors(origin, sd, worldHit.dist, shooter.id);

      let endPoint = worldHit.point;
      if (actorHit && (!worldHit.hit || actorHit.dist <= worldHit.dist)) {
        endPoint = actorHit.point;
        const dmgRaw = def.damage * (actorHit.headshot ? def.headshotMult : 1);
        this.spawnBurst(actorHit.point, actorHit.headshot ? 0xff4757 : 0xffb347, actorHit.headshot ? 9 : 4);

        if (!fromRemote) {
          this.applyDamage(actorHit.actor, dmgRaw, shooter, def.name, actorHit.headshot);
          if (this.net.isOnline && shooter.isMe && actorHit.actor.isRemote) {
            this.net.send({
              t: 'hit',
              attackerId: shooter.id,
              targetId: actorHit.actor.id,
              dmg: dmgRaw,
              hs: actorHit.headshot,
              weapon: def.name,
            });
          }
        }
      } else if (worldHit.collider && worldHit.collider.destructible) {
        const broke = this.world.damageGlooWall(worldHit.collider, def.damage * 1.35);
        this.spawnBurst(worldHit.point, 0x45d7ff, broke ? 14 : 4);
        if (broke) sound.playGlooBreak();
      } else if (worldHit.hit) {
        this.spawnBurst(worldHit.point, 0xd8c8a8, 3);
      }

      this.spawnTracer(muzzlePos, endPoint, shooter.isMe ? 0xffe48f : 0xffa066);
    }
  }

  applyDamage(victim, rawDmg, attacker, weaponName, isHeadshot) {
    if (!victim.alive) return;
    // Armor/helmet mitigation
    let dmg = rawDmg;
    if (isHeadshot && victim.helmetLv > 0) {
      dmg *= 1 - victim.helmetLv * 0.14;
    } else if (!isHeadshot && victim.armor > 0) {
      const absorbed = Math.min(victim.armor, dmg * 0.38);
      victim.armor = Math.max(0, victim.armor - absorbed);
      dmg -= absorbed;
    }

    victim.hp = Math.max(0, victim.hp - dmg);
    triggerHitFlash(victim.mesh);

    if (victim.isMe) {
      this.dmgVigTimer = 0.25;
      sound.playHurt();
    }

    if (attacker && attacker.isMe) {
      this.myDamage += Math.round(dmg);
      this.hitMarkerTimer = 0.16;
      ui.hitMarker.classList.toggle('hs', isHeadshot);
      sound.playHit(isHeadshot);
      const numPos = victim.pos.clone();
      numPos.y += isHeadshot ? 2.1 : 1.5;
      this.spawnDamageNumber(numPos, dmg, isHeadshot);
    }

    if (victim.hp <= 0) {
      this.eliminateActor(victim, attacker, weaponName, isHeadshot);
    }
  }

  eliminateActor(victim, attacker, weaponName, isHeadshot) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.mesh.visible = false;

    const aliveLeft = this.countAlive();
    // Drop a loot box where they fell
    if (!victim.inPlane) {
      this.addLootItem(victim.pos.x + 0.6, victim.pos.z, 'medkit', '', 1);
      this.addLootItem(victim.pos.x - 0.6, victim.pos.z, 'gloo', '', 2);
      const bestSlot = victim.slots[0] || victim.slots[1];
      if (bestSlot) {
        this.addLootItem(victim.pos.x, victim.pos.z + 0.7, 'weapon', bestSlot.weaponId, 1);
      }
    }

    const killerName = attacker ? attacker.name : (weaponName === 'ZONE' ? 'SAFE ZONE' : 'ELIMINATED');
    if (attacker) attacker.kills++;
    const involvesMe = Boolean(victim.isMe || (attacker && attacker.isMe));
    this.addKillFeed(killerName, victim.name, weaponName, isHeadshot, involvesMe);

    if (attacker && attacker.isMe) {
      this.myKills++;
      if (isHeadshot) this.myHeadshots++;
      sound.playKill();
      ui.killBannerTarget.textContent = victim.name + (isHeadshot ? ' · HEADSHOT!' : '');
      ui.killBanner.classList.remove('hidden');
      this.killBannerTimer = 2.0;
    }

    if (this.net.isHost) {
      this.net.broadcast({
        t: 'kill',
        victimId: victim.id,
        killerName,
        weaponName,
        isHeadshot,
      });
    }

    if (victim.isMe) {
      this.myRank = aliveLeft + 1;
      this.killerName = killerName;
      this.endMatch(false);
    } else if (aliveLeft <= 1) {
      const me = this.getMe();
      if (me && me.alive) {
        this.myRank = 1;
        this.endMatch(true);
      }
    }
  }

  endMatch(won) {
    this.state = 'RESULT';
    this.firing = false;
    this.ads = false;
    document.exitPointerLock?.();
    ui.scope.classList.add('hidden');
    ui.planePrompt.classList.add('hidden');
    ui.zoneAlert.classList.add('hidden');
    ui.actionProg.classList.add('hidden');
    ui.lootPrompt.classList.add('hidden');
    ui.result.classList.remove('hidden');
    ui.resBanner.textContent = won ? 'BOOYAH!' : 'ELIMINATED';
    ui.resBanner.classList.toggle('lost', !won);
    ui.resRank.textContent = `#${this.myRank} OF ${this.actors.size}`;
    ui.resKiller.textContent = won ? 'Last Survivor Standing!' : `Eliminated by ${this.killerName}`;
    ui.resKills.textContent = this.myKills;
    ui.resHeadshots.textContent = this.myHeadshots;
    ui.resDamage.textContent = this.myDamage;
    ui.resTime.textContent = this.formatTime(this.matchTime);
    if (won) sound.playBooyah();
    else sound.playDefeat();
  }

  countAlive() {
    let n = 0;
    for (const a of this.actors.values()) if (a.alive) n++;
    return n;
  }

  formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? '0' : ''}${r}`;
  }

  updateZone(dt) {
    const z = this.zone;
    const p = ZONE_PHASES[Math.min(z.phase, ZONE_PHASES.length - 1)];
    z.dps = p.dps;

    if (!z.shrinking) {
      z.timer -= dt;
      if (z.timer <= 0) {
        z.shrinking = true;
        z.timer = p.shrink;
        z.startCx = z.cx;
        z.startCz = z.cz;
        z.startRadius = z.currentRadius;
      }
    } else {
      z.timer -= dt;
      const frac = 1 - Math.max(0, z.timer) / p.shrink;
      z.cx = THREE.MathUtils.lerp(z.startCx, z.nextCx, frac);
      z.cz = THREE.MathUtils.lerp(z.startCz, z.nextCz, frac);
      z.currentRadius = THREE.MathUtils.lerp(z.startRadius, z.nextRadius, frac);
      if (z.timer <= 0) {
        z.phase = Math.min(z.phase + 1, ZONE_PHASES.length - 1);
        const np = ZONE_PHASES[z.phase];
        z.shrinking = false;
        z.timer = np.wait;
        const shiftMax = Math.max(0, z.currentRadius - np.targetRadius) * 0.45;
        const ang = Math.random() * Math.PI * 2;
        z.nextCx = z.cx + Math.cos(ang) * shiftMax * Math.random();
        z.nextCz = z.cz + Math.sin(ang) * shiftMax * Math.random();
        z.nextRadius = np.targetRadius;
      }
    }

    this.world.updateZoneVisuals(dt, z);

    // Apply zone DPS (host/solo authoritative)
    const isAuth = !this.net.isOnline || this.net.isHost;
    for (const a of this.actors.values()) {
      if (!a.alive || a.inPlane || a.dropping) continue;
      const dist = Math.hypot(a.pos.x - z.cx, a.pos.z - z.cz);
      const outside = dist > z.currentRadius;
      if (a.isMe) {
        ui.zoneVig.classList.toggle('hidden', !outside);
        ui.zoneAlert.classList.toggle('hidden', !outside);
      }
      if (outside && (isAuth || a.isMe)) {
        a.hp = Math.max(0, a.hp - z.dps * dt);
        if (a.hp <= 0) this.eliminateActor(a, null, 'ZONE', false);
      }
    }
  }

  updatePlane(dt) {
    this.plane.t += dt / this.plane.dur;
    const t = Math.min(1, this.plane.t);
    const px = THREE.MathUtils.lerp(this.plane.startX, this.plane.endX, t);
    const pz = THREE.MathUtils.lerp(this.plane.startZ, this.plane.endZ, t);
    const py = 132;
    this.world.planeGroup.position.set(px, py, pz);
    const heading = Math.atan2(-(this.plane.endX - this.plane.startX), -(this.plane.endZ - this.plane.startZ));
    this.world.planeGroup.rotation.y = heading;

    // Auto-drop bots at their planned moment toward real Bengaluru POIs
    const isAuth = !this.net.isOnline || this.net.isHost;
    if (isAuth) {
      for (const a of this.actors.values()) {
        if (a.isBot && a.inPlane && t >= a.aiDropAt) {
          a.inPlane = false;
          a.dropping = true;
          a.mesh.visible = true;
          a.pos.set(px + (Math.random() - 0.5) * 6, py - 2, pz + (Math.random() - 0.5) * 6);
          a.vel.set(0, -18, 0);
        }
      }
    }

    // Force-drop player at end of flight
    if (this.state === 'PLANE') {
      ui.planeAlt.textContent = `ALT: ${Math.round(py)}m · OVER ${getNearestPOI(px, pz)}`;
      if (t >= 0.96) this.jumpFromPlane();
    }

    if (t >= 1) {
      this.world.planeGroup.visible = false;
    }
  }

  updatePlayer(dt) {
    const me = this.getMe();
    if (!me || !me.alive || me.inPlane) return;

    // Movement input
    let ix = this.touchMoveVec.x;
    let iz = this.touchMoveVec.y;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) { iz += 1; this.autoRun = false; }
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;
    if (this.autoRun && Math.abs(iz) < 0.05 && Math.abs(ix) < 0.05 && !this.touchMoveId) {
      iz = -1;
    }

    const len = Math.hypot(ix, iz);
    if (len > 1) { ix /= len; iz /= len; }

    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const moveX = rightX * ix - fwdX * iz;
    const moveZ = rightZ * ix - fwdZ * iz;

    if (me.dropping) {
      if (iz < -0.1) this.camOrbitTarget = 0;
      else if (iz > 0.1) this.camOrbitTarget = Math.PI;
      me.pos.x += moveX * 32 * dt;
      me.pos.z += moveZ * 32 * dt;
      me.pos.y -= 20 * dt;
      me.yaw = this.yaw;
      const gy = getTerrainHeight(me.pos.x, me.pos.z);
      if (me.pos.y <= gy) {
        me.pos.y = gy;
        me.vel.y = 0;
        me.dropping = false;
        me.grounded = true;
        this.state = 'PLAYING';
        this.pitch = -0.05;
        this.world.resolveMovement(me.pos, PLAYER_RADIUS, PLAYER_HEIGHT);
        sound.playFootstep();
      }
      me.mesh.position.copy(me.pos);
      me.mesh.rotation.y = me.yaw;
      animateCharacter(me.mesh, dt, { dropping: true, grounded: false, aimPitch: this.pitch });
      return;
    }

    const shiftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const joySprint = Boolean(this.touchMoveId && len > 0.78 && iz < -0.62);
    const sprinting = (shiftHeld || this.autoRun || joySprint) && !this.ads && !this.firing && !me.crouch && me.healTimer <= 0 && iz < -0.15;
    this.isSprinting = sprinting && me.grounded;
    ui.sprintBtn?.classList.toggle('active', this.isSprinting || this.autoRun);
    ui.tbtnSprint?.classList.toggle('active', this.isSprinting || this.autoRun);

    const baseSpeed = me.healTimer > 0 ? 3.8 : me.crouch ? 5.2 : this.ads ? 6.0 : sprinting ? 13.6 : 9.8;

    me.pos.x += moveX * baseSpeed * dt;
    me.pos.z += moveZ * baseSpeed * dt;

    // Jump
    if (this.keys.has('Space') && me.grounded) {
      me.vel.y = 9.4;
      me.grounded = false;
      me.crouch = false;
    }

    // Gravity & terrain grounding
    me.vel.y -= GRAVITY * dt;
    me.pos.y += me.vel.y * dt;

    const gy = getTerrainHeight(me.pos.x, me.pos.z);
    if (me.pos.y <= gy) {
      me.pos.y = gy;
      me.vel.y = 0;
      me.grounded = true;
    } else if (me.pos.y > gy + 0.08) {
      me.grounded = false;
    }

    this.world.resolveMovement(me.pos, PLAYER_RADIUS, me.crouch ? CROUCH_HEIGHT : PLAYER_HEIGHT);

    // Battle Royale camera: moving forward keeps camera behind you looking ahead at enemies (0);
    // moving backward swings camera to the opposite side (Math.PI) so you see behind you as you backpedal.
    const isAimingOrFiring = Boolean(this.ads || this.firing || me.muzzleTimer > 0);
    if (isAimingOrFiring) {
      this.camOrbitTarget = 0;
    } else if (iz < -0.1) {
      this.camOrbitTarget = 0;
    } else if (iz > 0.1) {
      this.camOrbitTarget = Math.PI;
    }

    // Free Fire third-person body turn: face movement when advancing/strafing, backpedal cleanly when moving back, snap on ADS/Fire
    const moveMag = Math.hypot(moveX, moveZ);
    if (isAimingOrFiring) {
      me.yaw = this.yaw;
    } else if (iz > 0.1) {
      const diff = Math.atan2(Math.sin(this.yaw - me.yaw), Math.cos(this.yaw - me.yaw));
      me.yaw += diff * Math.min(1, dt * 14);
    } else if (moveMag > 0.08) {
      const moveYaw = Math.atan2(-moveX, -moveZ);
      const diff = Math.atan2(Math.sin(moveYaw - me.yaw), Math.cos(moveYaw - me.yaw));
      me.yaw += diff * Math.min(1, dt * 14);
    } else {
      const diff = Math.atan2(Math.sin(this.yaw - me.yaw), Math.cos(this.yaw - me.yaw));
      me.yaw += diff * Math.min(1, dt * 10);
    }

    me.mesh.position.copy(me.pos);
    me.mesh.rotation.y = me.yaw;

    const speed = moveMag * baseSpeed;
    animateCharacter(me.mesh, dt, {
      speed,
      sprint: sprinting,
      aim: this.ads || me.muzzleTimer > 0,
      firing: this.firing,
      reloading: me.reloadTimer > 0,
      crouch: me.crouch,
      grounded: me.grounded,
      aimPitch: this.pitch,
    });

    // Footstep SFX
    if (me.grounded && speed > 2) {
      this.footstepTimer -= dt * (sprinting ? 1.35 : 1);
      if (this.footstepTimer <= 0) {
        sound.playFootstep();
        this.footstepTimer = 0.34;
      }
    }

    // Auto-loot (ammo, medkits, gloo, armor, empty gun slot)
    let promptTxt = '';
    for (const item of [...this.loot]) {
      const d = Math.hypot(item.x - me.pos.x, item.z - me.pos.z);
      if (d < 2.2) {
        if (item.kind === 'medkit' && me.medkits < 8) {
          me.medkits++;
          this.removeLoot(item);
          sound.playPickup();
        } else if (item.kind === 'gloo' && me.gloo < 10) {
          me.gloo += item.value;
          this.removeLoot(item);
          sound.playPickup();
        } else if (item.kind === 'vest' && item.value > me.vestLv) {
          me.vestLv = item.value;
          me.armor = Math.min(PLAYER_MAX_ARMOR, 35 * item.value);
          this.removeLoot(item);
          sound.playPickup();
        } else if (item.kind === 'helmet' && item.value > me.helmetLv) {
          me.helmetLv = item.value;
          this.removeLoot(item);
          sound.playPickup();
        } else if (item.kind === 'weapon') {
          if (!me.slots[0] || !me.slots[1]) {
            const idx = !me.slots[0] ? 0 : 1;
            const def = WEAPONS[item.weaponId];
            me.slots[idx] = { weaponId: def.id, mag: def.magSize, reserve: def.reserveStart };
            if (me.activeSlot === 2) {
              me.activeSlot = idx;
              setCharacterWeapon(me.mesh, def.id);
            }
            this.removeLoot(item);
            sound.playPickup();
          } else {
            promptTxt = `Press [E] to swap → ${WEAPONS[item.weaponId].name}`;
          }
        }
      }
    }
    ui.lootPrompt.textContent = promptTxt;
    ui.lootPrompt.classList.toggle('hidden', !promptTxt);

    // Reload timer
    if (me.reloadTimer > 0) {
      me.reloadTimer -= dt;
      const pct = 100 * (1 - Math.max(0, me.reloadTimer) / me.reloadTotal);
      ui.actionProg.classList.remove('hidden');
      ui.actionLabel.textContent = 'RELOADING...';
      ui.actionFill.style.width = `${pct}%`;
      if (me.reloadTimer <= 0) {
        const slot = this.getActiveWeapon(me);
        if (slot) {
          const def = WEAPONS[slot.weaponId];
          const need = def.magSize - slot.mag;
          const take = Math.min(need, slot.reserve);
          slot.mag += take;
          slot.reserve -= take;
        }
        ui.actionProg.classList.add('hidden');
      }
    } else if (me.healTimer > 0) {
      me.healTimer -= dt;
      const pct = 100 * (1 - Math.max(0, me.healTimer) / 2.6);
      ui.actionProg.classList.remove('hidden');
      ui.actionLabel.textContent = 'USING MEDKIT...';
      ui.actionFill.style.width = `${pct}%`;
      if (me.healTimer <= 0) {
        me.medkits = Math.max(0, me.medkits - 1);
        me.hp = Math.min(PLAYER_MAX_HP, me.hp + 95);
        this.healVigTimer = 0.5;
        sound.playHeal();
        ui.actionProg.classList.add('hidden');
      }
    } else {
      ui.actionProg.classList.add('hidden');
    }

    // Firing
    me.fireCd = Math.max(0, me.fireCd - dt);
    const active = this.getActiveWeapon(me);
    if (this.firing && active && me.fireCd <= 0 && me.reloadTimer <= 0) {
      const def = WEAPONS[active.weaponId];
      if (active.mag > 0) {
        active.mag--;
        me.fireCd = 1 / def.fireRate;
        me.healTimer = 0;

        // Third-person parallax fix: raycast from camera when behind shoulder, or straight down yaw/pitch while orbiting back from front-side
        const shotOrigin = new THREE.Vector3(me.pos.x, me.pos.y + (me.crouch ? 0.98 : 1.38), me.pos.z);
        let shotDir;
        if (Math.abs(this.camOrbitOffset) > 0.35) {
          shotDir = new THREE.Vector3(
            -Math.sin(this.yaw) * Math.cos(this.pitch),
            Math.sin(this.pitch),
            -Math.cos(this.yaw) * Math.cos(this.pitch)
          ).normalize();
        } else {
          this.camera.getWorldDirection(this._camDir);
          const camOrigin = this.camera.position.clone();
          const worldCheck = this.world.raycastColliders(camOrigin, this._camDir, def.range);
          const actorCheck = this.raycastActors(camOrigin, this._camDir, worldCheck.dist, me.id);
          const aimPt = actorCheck ? actorCheck.point : worldCheck.point;
          shotDir = aimPt.clone().sub(shotOrigin).normalize();
        }

        this.fireWeapon(me, shotOrigin, shotDir, active.weaponId, false);
        if (this.net.isOnline) {
          this.net.send({
            t: 'shoot', id: me.id,
            ox: shotOrigin.x, oy: shotOrigin.y, oz: shotOrigin.z,
            dx: shotDir.x, dy: shotDir.y, dz: shotDir.z,
            w: active.weaponId,
          });
        }

        this.recoilPitch += def.recoil;
        this.pitch = Math.min(0.68, this.pitch + def.recoil * 0.65);
        this.crosshairBloom = Math.min(18, this.crosshairBloom + 5);

        if (active.mag === 0) this.startReload();
        if (!def.auto) this.firing = false;
      } else {
        this.startReload();
      }
    }

    // Muzzle flash timer
    if (me.muzzleTimer > 0) {
      me.muzzleTimer -= dt;
      if (me.muzzleTimer <= 0) me.mesh.userData.muzzleFlash.visible = false;
    }

    // Sniper scope overlay
    const scoped = Boolean(this.ads && active && WEAPONS[active.weaponId].scoped);
    ui.scope.classList.toggle('hidden', !scoped);
    ui.crosshair.classList.toggle('hidden', scoped);
  }

  _botWeaponScore(weaponId, dist) {
    if (dist < 16) {
      if (weaponId === 'shotgun') return 5;
      if (weaponId === 'smg') return 4;
      if (weaponId === 'ar') return 3;
      if (weaponId === 'pistol') return 2;
      return 1;
    }
    if (dist > 65) {
      if (weaponId === 'sniper') return 5;
      if (weaponId === 'ar') return 4;
      if (weaponId === 'smg') return 2;
      if (weaponId === 'pistol') return 1;
      return 0;
    }
    if (weaponId === 'ar') return 5;
    if (weaponId === 'smg') return 3.5;
    if (weaponId === 'sniper') return 3;
    if (weaponId === 'pistol') return 1.5;
    return 1;
  }

  _botSelectBestSlot(bot, dist) {
    let bestIdx = bot.activeSlot;
    let bestScore = -1;
    for (let i = 0; i < bot.slots.length; i++) {
      const s = bot.slots[i];
      if (!s || (s.mag <= 0 && s.reserve <= 0)) continue;
      const sc = this._botWeaponScore(s.weaponId, dist);
      if (sc > bestScore) {
        bestScore = sc;
        bestIdx = i;
      }
    }
    if (bestIdx !== bot.activeSlot && bot.slots[bestIdx]) {
      bot.activeSlot = bestIdx;
      bot.reloadTimer = 0;
      setCharacterWeapon(bot.mesh, bot.slots[bestIdx].weaponId);
    }
  }

  _botPickupNearbyLoot(bot) {
    for (let i = this.loot.length - 1; i >= 0; i--) {
      const item = this.loot[i];
      const dx = item.x - bot.pos.x;
      const dz = item.z - bot.pos.z;
      if (dx * dx + dz * dz > 6.25) continue; // 2.5m pickup radius

      if (item.kind === 'medkit' && bot.medkits < 8) {
        bot.medkits++;
        this.removeLoot(item);
        return;
      }
      if (item.kind === 'gloo' && bot.gloo < 10) {
        bot.gloo = Math.min(10, bot.gloo + item.value);
        this.removeLoot(item);
        return;
      }
      if (item.kind === 'vest' && item.value > bot.vestLv) {
        bot.vestLv = item.value;
        bot.armor = Math.min(PLAYER_MAX_ARMOR, 35 * item.value);
        this.removeLoot(item);
        return;
      }
      if (item.kind === 'helmet' && item.value > bot.helmetLv) {
        bot.helmetLv = item.value;
        this.removeLoot(item);
        return;
      }
      if (item.kind === 'weapon') {
        const def = WEAPONS[item.weaponId];
        if (!def) continue;
        const alreadyHas = bot.slots.some((s) => s && s.weaponId === def.id);
        if (!bot.slots[0] || !bot.slots[1]) {
          const idx = !bot.slots[0] ? 0 : 1;
          bot.slots[idx] = { weaponId: def.id, mag: def.magSize, reserve: def.reserveStart };
          this.removeLoot(item);
          return;
        }
        if (!alreadyHas && (def.id === 'sniper' || def.id === 'shotgun' || def.id === 'smg' || def.id === 'ar')) {
          // Upgrade secondary slot for versatile close + mid/long loadout
          bot.slots[1] = { weaponId: def.id, mag: def.magSize, reserve: def.reserveStart };
          this.removeLoot(item);
          return;
        }
      }
    }
  }

  _botPlaceGloo(bot, aimYaw) {
    if (bot.gloo <= 0 || bot.aiGlooCd > 0) return false;
    bot.gloo--;
    bot.aiGlooCd = 2.8;
    const gx = bot.pos.x + (-Math.sin(aimYaw)) * 3.6;
    const gz = bot.pos.z + (-Math.cos(aimYaw)) * 3.6;
    this.world.spawnGlooWall(gx, gz, aimYaw);
    this.spawnBurst(this._botAim.set(gx, getTerrainHeight(gx, gz) + 1.2, gz), 0x45d7ff, 8);
    if (this.net.isHost) this.net.broadcast({ t: 'gloo', x: gx, z: gz, yaw: aimYaw });
    return true;
  }

  updateBots(dt) {
    if (this.net.isOnline && !this.net.isHost) return;
    const z = this.zone;

    for (const bot of this.actors.values()) {
      if (!bot.isBot || !bot.alive || bot.inPlane) continue;

      if (bot.dropping) {
        const dx = bot.aiDropTarget.x - bot.pos.x;
        const dz = bot.aiDropTarget.z - bot.pos.z;
        const dGoal = Math.hypot(dx, dz);
        if (dGoal > 3) {
          bot.pos.x += (dx / dGoal) * 28 * dt;
          bot.pos.z += (dz / dGoal) * 28 * dt;
          bot.yaw = Math.atan2(-dx, -dz);
        }
        bot.pos.y -= 18 * dt;
        const gy = getTerrainHeight(bot.pos.x, bot.pos.z);
        if (bot.pos.y <= gy) {
          bot.pos.y = gy;
          bot.dropping = false;
          bot.grounded = true;
          bot.vel.set(0, 0, 0);
          bot.aiLastPos.copy(bot.pos);
          this.world.resolveMovement(bot.pos, PLAYER_RADIUS, PLAYER_HEIGHT);
        }
        bot.mesh.position.copy(bot.pos);
        bot.mesh.rotation.y = bot.yaw;
        animateCharacter(bot.mesh, dt, { dropping: true, grounded: false });
        continue;
      }

      // Cooldowns & muzzle flash
      bot.fireCd = Math.max(0, bot.fireCd - dt);
      bot.aiGlooCd = Math.max(0, bot.aiGlooCd - dt);
      bot.aiJumpCd = Math.max(0, bot.aiJumpCd - dt);
      bot.aiBurstPause = Math.max(0, bot.aiBurstPause - dt);
      bot.aiReactionTimer = Math.max(0, bot.aiReactionTimer - dt);
      if (bot.aiCrouchTimer > 0) {
        bot.aiCrouchTimer -= dt;
        if (bot.aiCrouchTimer <= 0 && bot.healTimer <= 0) bot.crouch = false;
      }
      if (bot.muzzleTimer > 0) {
        bot.muzzleTimer -= dt;
        if (bot.muzzleTimer <= 0) bot.mesh.userData.muzzleFlash.visible = false;
      }

      // Detect newly taken damage -> react like a pro player with instant re-target & gloo cover!
      const tookDamage = bot.hp < bot.aiLastHp - 0.5;
      bot.aiLastHp = bot.hp;
      if (tookDamage) {
        bot.aiDecisionTimer = 0;
        bot.aiHasLootGoal = false;
      }

      // Real reload progress (same timing & mag/reserve rules as human players)
      if (bot.reloadTimer > 0) {
        bot.reloadTimer -= dt;
        if (bot.reloadTimer <= 0) {
          const slot = this.getActiveWeapon(bot);
          if (slot) {
            const def = WEAPONS[slot.weaponId];
            const take = Math.min(def.magSize - slot.mag, slot.reserve);
            slot.mag += take;
            slot.reserve -= take;
          }
        }
      }

      // Real medkit channel (2.6s -> +95 HP, same as human players!)
      if (bot.healTimer > 0) {
        bot.healTimer -= dt;
        bot.crouch = true;
        if (bot.healTimer <= 0) {
          bot.medkits = Math.max(0, bot.medkits - 1);
          bot.hp = Math.min(bot.maxHp, bot.hp + 95);
          bot.aiLastHp = bot.hp;
          bot.crouch = false;
        }
      }

      // Auto-loot nearby weapons, armor, helmets, medkits, gloo walls
      this._botPickupNearbyLoot(bot);

      // Decision tick: acquire threats, loot needs & zone rotation
      bot.aiDecisionTimer -= dt;
      let target = bot.aiTargetId ? this.actors.get(bot.aiTargetId) : null;
      if (!target || !target.alive || target.inPlane || target.dropping) {
        target = null;
        bot.aiTargetId = null;
      }

      if (bot.aiDecisionTimer <= 0) {
        bot.aiDecisionTimer = 0.36 + Math.random() * 0.24;

        let best = null;
        let bestD = 165;
        for (const other of this.actors.values()) {
          if (!other.alive || other.inPlane || other.dropping || other.id === bot.id) continue;
          const d = bot.pos.distanceTo(other.pos);
          if (d < bestD) { bestD = d; best = other; }
        }
        if (best && best.id !== bot.aiTargetId) {
          bot.aiReactionTimer = 0.14 + (1 - bot.aiSkill) * 0.32;
          bot.aiLastTargetId = best.id;
          bot.aiLastTargetPos.copy(best.pos);
        }
        bot.aiTargetId = best ? best.id : null;
        target = best;

        // Zone survival goal
        const dToNext = Math.hypot(bot.pos.x - z.nextCx, bot.pos.z - z.nextCz);
        const outsideCurrent = Math.hypot(bot.pos.x - z.cx, bot.pos.z - z.cz) > Math.max(12, z.currentRadius - 10);
        if (outsideCurrent || dToNext > Math.max(10, z.nextRadius * 0.85)) {
          const ang = Math.atan2(z.nextCz - bot.pos.z, z.nextCx - bot.pos.x) + (Math.random() - 0.5) * 0.35;
          bot.aiGoal.set(bot.pos.x + Math.cos(ang) * 32, 0, bot.pos.z + Math.sin(ang) * 32);
        } else {
          const ang = Math.random() * Math.PI * 2;
          const rr = Math.random() * Math.max(10, z.nextRadius * 0.7);
          bot.aiGoal.set(z.nextCx + Math.cos(ang) * rr, 0, z.nextCz + Math.sin(ang) * rr);
        }

        // Actively seek nearby loot when missing armor/utility/secondary gun
        bot.aiHasLootGoal = false;
        const needsLoot = !bot.slots[1] || bot.vestLv < 2 || bot.helmetLv < 2 || bot.medkits < 2 || bot.gloo < 3;
        if (!outsideCurrent && needsLoot && (!target || bestD > 32)) {
          let bestLootD = 42;
          let chosen = null;
          for (let i = 0; i < this.loot.length; i++) {
            const it = this.loot[i];
            const wanted =
              (it.kind === 'vest' && it.value > bot.vestLv) ||
              (it.kind === 'helmet' && it.value > bot.helmetLv) ||
              (it.kind === 'medkit' && bot.medkits < 4) ||
              (it.kind === 'gloo' && bot.gloo < 6) ||
              (it.kind === 'weapon' && !bot.slots[1]);
            if (!wanted) continue;
            const d = Math.hypot(it.x - bot.pos.x, it.z - bot.pos.z);
            if (d < bestLootD) { bestLootD = d; chosen = it; }
          }
          if (chosen) {
            bot.aiLootGoal.set(chosen.x, 0, chosen.z);
            bot.aiHasLootGoal = true;
          }
        }
      }

      // Track target movement for lead aiming
      let targetVx = 0;
      let targetVz = 0;
      if (target) {
        if (bot.aiLastTargetId === target.id && dt > 0.001) {
          targetVx = Math.max(-14, Math.min(14, (target.pos.x - bot.aiLastTargetPos.x) / dt));
          targetVz = Math.max(-14, Math.min(14, (target.pos.z - bot.aiLastTargetPos.z) / dt));
        } else {
          bot.aiLastTargetId = target.id;
        }
        bot.aiLastTargetPos.copy(target.pos);
      }

      let moveX = 0;
      let moveZ = 0;
      let moveSpeed = 0;
      let sprinting = false;
      const distToZone = Math.hypot(bot.pos.x - z.cx, bot.pos.z - z.cz);
      const mustRotateZone = distToZone > Math.max(12, z.currentRadius - 6);

      if (target) {
        const dx = target.pos.x - bot.pos.x;
        const dz = target.pos.z - bot.pos.z;
        const dist = Math.hypot(dx, dz);
        const targetYaw = Math.atan2(-dx, -dz);
        bot.yaw = targetYaw;

        // Swap to optimal gun for engagement distance
        if (bot.reloadTimer <= 0 && bot.healTimer <= 0) {
          this._botSelectBestSlot(bot, dist);
        }

        // Reactive Gloo Wall when hit (not from zone), low HP, reloading in danger, or prepping to heal!
        const wantsDefense = (!mustRotateZone && tookDamage && dist < 85) || (bot.hp < 130 && dist < 68) || (bot.reloadTimer > 0.3 && dist < 48);
        if (wantsDefense && bot.gloo > 0 && bot.aiGlooCd <= 0 && dist < 85) {
          this._botPlaceGloo(bot, targetYaw);
        }

        // Smart medkit usage (real 2.6s channel behind cover or safe distance)
        if (bot.hp < 125 && bot.medkits > 0 && bot.healTimer <= 0 && bot.reloadTimer <= 0) {
          const safeDist = dist > 26 || bot.aiGlooCd > 1.5;
          if (safeDist) {
            bot.healTimer = 2.6;
            bot.crouch = true;
          }
        }
        // Cancel heal if enemy rushes too close
        if (bot.healTimer > 0 && dist < 11) {
          bot.healTimer = 0;
          bot.crouch = false;
        }

        // Pro erratic strafing + optimal range control
        bot.aiStrafeTimer -= dt;
        if (bot.aiStrafeTimer <= 0) {
          bot.aiStrafeTimer = 0.42 + Math.random() * 0.58;
          bot.aiStrafeDir = -bot.aiStrafeDir;
        }
        const dirX = dx / Math.max(0.1, dist);
        const dirZ = dz / Math.max(0.1, dist);
        const rx = -dirZ;
        const rz = dirX;
        let adv = 0;
        if (mustRotateZone) {
          const zx = z.nextCx - bot.pos.x;
          const zz = z.nextCz - bot.pos.z;
          const zd = Math.max(0.1, Math.hypot(zx, zz));
          moveX = zx / zd;
          moveZ = zz / zd;
          sprinting = true;
          moveSpeed = 13.6;
        } else {
          const slot = this.getActiveWeapon(bot);
          const prefRange = slot?.weaponId === 'shotgun' ? 8 : slot?.weaponId === 'smg' ? 16 : slot?.weaponId === 'sniper' ? 58 : 28;
          if (dist > prefRange + 7) adv = 0.65;
          else if (dist < prefRange - 6) adv = -0.55;
          moveX = rx * bot.aiStrafeDir * 0.92 + dirX * adv;
          moveZ = rz * bot.aiStrafeDir * 0.92 + dirZ * adv;
          const ml = Math.hypot(moveX, moveZ) || 1;
          moveX /= ml;
          moveZ /= ml;
          if (bot.healTimer > 0) moveSpeed = 3.8;
          else if (bot.crouch) moveSpeed = 5.2;
          else if (dist > 45 && bot.reloadTimer <= 0) { moveSpeed = 9.8; sprinting = true; }
          else moveSpeed = bot.reloadTimer > 0 ? 8.6 : 7.4;
        }

        // Jump-strafe in close/mid fights (same jump velocity as players!)
        if (bot.grounded && bot.healTimer <= 0 && bot.aiJumpCd <= 0 && dist < 34 && Math.random() < 0.08) {
          bot.vel.y = 9.4;
          bot.grounded = false;
          bot.crouch = false;
          bot.aiJumpCd = 1.6 + Math.random() * 1.8;
        }

        // Crouch-peek at mid/long range to shrink hitbox & mimic real players
        if (!bot.crouch && bot.grounded && bot.healTimer <= 0 && dist > 26 && bot.aiCrouchTimer <= 0 && Math.random() < 0.025) {
          bot.crouch = true;
          bot.aiCrouchTimer = 0.8 + Math.random() * 0.9;
        }

        // Fire with real magazine, reload, fireRate & target-lead aiming!
        const activeSlot = this.getActiveWeapon(bot);
        if (activeSlot && bot.healTimer <= 0 && bot.reloadTimer <= 0) {
          if (activeSlot.mag <= 0) {
            if (activeSlot.reserve > 0) {
              const def = WEAPONS[activeSlot.weaponId];
              bot.reloadTimer = def.reloadTime;
              bot.reloadTotal = def.reloadTime;
              if (bot.gloo > 0 && bot.aiGlooCd <= 0 && dist < 50) {
                this._botPlaceGloo(bot, targetYaw);
              }
            } else {
              this._botSelectBestSlot(bot, dist);
            }
          } else if (
            bot.fireCd <= 0 &&
            bot.aiBurstPause <= 0 &&
            bot.aiReactionTimer <= 0 &&
            dist < WEAPONS[activeSlot.weaponId].range
          ) {
            const def = WEAPONS[activeSlot.weaponId];
            this._botOrigin.set(bot.pos.x, bot.pos.y + (bot.crouch ? 0.98 : 1.38), bot.pos.z);

            // Lead target slightly + aim for head on skilled bursts
            const leadT = Math.min(0.22, dist / 240);
            const headshotChance = 0.2 + Math.max(0, bot.aiSkill - 0.78) * 0.85;
            const aimHead = Math.random() < headshotChance;
            const aimH = target.crouch ? (aimHead ? 1.05 : 0.78) : (aimHead ? 1.52 : 1.15);
            this._botAim.set(
              target.pos.x + targetVx * leadT * bot.aiSkill,
              target.pos.y + aimH,
              target.pos.z + targetVz * leadT * bot.aiSkill
            );
            this._botDir.copy(this._botAim).sub(this._botOrigin).normalize();

            const los = this.world.raycastColliders(this._botOrigin, this._botDir, Math.max(0.5, dist - 0.6));
            if (!los.hit) {
              activeSlot.mag--;
              bot.fireCd = (1 / def.fireRate) * (1.28 - bot.aiSkill * 0.26);
              if (def.auto) {
                if (bot.aiBurstLeft <= 0) bot.aiBurstLeft = 4 + Math.floor(Math.random() * 5);
                bot.aiBurstLeft--;
                if (bot.aiBurstLeft <= 0) bot.aiBurstPause = 0.16 + Math.random() * 0.24;
              }
              this.fireWeapon(bot, this._botOrigin, this._botDir, activeSlot.weaponId, false);
              if (this.net.isHost) {
                this.net.broadcast({
                  t: 'shoot', id: bot.id,
                  ox: this._botOrigin.x, oy: this._botOrigin.y, oz: this._botOrigin.z,
                  dx: this._botDir.x, dy: this._botDir.y, dz: this._botDir.z, w: activeSlot.weaponId,
                });
              }
            }
          }
        }
      } else {
        // Out of combat: heal if wounded, reload empty guns, loot & sprint into zone
        if (bot.hp < 155 && bot.medkits > 0 && bot.healTimer <= 0 && bot.reloadTimer <= 0) {
          bot.healTimer = 2.6;
          bot.crouch = true;
        }
        const activeSlot = this.getActiveWeapon(bot);
        if (activeSlot && activeSlot.mag < WEAPONS[activeSlot.weaponId].magSize && activeSlot.reserve > 0 && bot.reloadTimer <= 0 && bot.healTimer <= 0) {
          bot.reloadTimer = WEAPONS[activeSlot.weaponId].reloadTime;
        }
        const goal = bot.aiHasLootGoal ? bot.aiLootGoal : bot.aiGoal;
        const dx = goal.x - bot.pos.x;
        const dz = goal.z - bot.pos.z;
        const distToGoal = Math.hypot(dx, dz);
        if (distToGoal > 2.5) {
          moveX = dx / distToGoal;
          moveZ = dz / distToGoal;
          bot.yaw = Math.atan2(-dx, -dz);
          if (bot.healTimer > 0) {
            moveSpeed = 3.8;
          } else {
            sprinting = true;
            moveSpeed = 13.6;
          }
        }
      }

      // Apply horizontal movement
      bot.pos.x += moveX * moveSpeed * dt;
      bot.pos.z += moveZ * moveSpeed * dt;

      // Gravity & terrain grounding (exact same physics as human player!)
      if (!bot.grounded || bot.vel.y > 0) {
        bot.vel.y -= GRAVITY * dt;
        bot.pos.y += bot.vel.y * dt;
      }
      const gy = getTerrainHeight(bot.pos.x, bot.pos.z);
      if (bot.pos.y <= gy) {
        bot.pos.y = gy;
        bot.vel.y = 0;
        bot.grounded = true;
      } else if (bot.pos.y > gy + 0.08) {
        bot.grounded = false;
      }

      this.world.resolveMovement(bot.pos, PLAYER_RADIUS, bot.crouch ? CROUCH_HEIGHT : PLAYER_HEIGHT);

      // Unstick detection: jump & change direction if blocked by a building/tree
      if (moveSpeed > 4) {
        bot.aiStuckTimer += dt;
        if (bot.aiStuckTimer >= 0.45) {
          const moved = Math.hypot(bot.pos.x - bot.aiLastPos.x, bot.pos.z - bot.aiLastPos.z);
          if (moved < 0.7) {
            if (bot.grounded && bot.aiJumpCd <= 0) {
              bot.vel.y = 9.4;
              bot.grounded = false;
              bot.aiJumpCd = 1.4;
            }
            bot.aiStrafeDir = -bot.aiStrafeDir;
            const randAng = Math.random() * Math.PI * 2;
            bot.aiGoal.set(bot.pos.x + Math.cos(randAng) * 24, 0, bot.pos.z + Math.sin(randAng) * 24);
            bot.aiHasLootGoal = false;
          }
          bot.aiLastPos.copy(bot.pos);
          bot.aiStuckTimer = 0;
        }
      }

      bot.mesh.position.copy(bot.pos);
      bot.mesh.rotation.y = bot.yaw;
      const dxCam = bot.pos.x - this.camera.position.x;
      const dzCam = bot.pos.z - this.camera.position.z;
      const farBot = (dxCam * dxCam + dzCam * dzCam) > (this.isTouch ? 8100 : 19600);
      if (!farBot || (this.frameCount & 3) === 0) {
        animateCharacter(bot.mesh, farBot ? dt * 4 : dt, {
          speed: moveSpeed,
          sprint: sprinting,
          aim: Boolean(target),
          firing: bot.muzzleTimer > 0,
          reloading: bot.reloadTimer > 0,
          crouch: bot.crouch,
          grounded: bot.grounded,
          camera: this.camera,
          hpRatio: bot.hp / (bot.maxHp || PLAYER_MAX_HP),
          showBar: !farBot,
        });
      }
    }
  }

  updateRemoteActors(dt) {
    for (const a of this.actors.values()) {
      if (!a.isRemote || !a.alive) continue;
      if (a.muzzleTimer > 0) {
        a.muzzleTimer -= dt;
        if (a.muzzleTimer <= 0) a.mesh.userData.muzzleFlash.visible = false;
      }
      const prevX = a.pos.x;
      const prevY = a.pos.y;
      const prevZ = a.pos.z;
      a.pos.lerp(a.targetPos, Math.min(1, dt * 14));
      a.yaw = a.targetYaw;
      a.mesh.position.copy(a.pos);
      a.mesh.rotation.y = a.yaw;
      a.mesh.visible = !a.inPlane;
      const spd = Math.hypot(a.pos.x - prevX, a.pos.y - prevY, a.pos.z - prevZ) / Math.max(0.001, dt);
      const dxCam = a.pos.x - this.camera.position.x;
      const dzCam = a.pos.z - this.camera.position.z;
      const farRemote = (dxCam * dxCam + dzCam * dzCam) > SCALE_CONFIG.remoteAnimNearDistSq;
      if (!farRemote || (this.frameCount & 3) === 0) {
        animateCharacter(a.mesh, farRemote ? dt * 4 : dt, {
          speed: spd,
          sprint: spd > 10.6,
          aim: a.muzzleTimer > 0,
          crouch: a.crouch,
          grounded: !a.dropping,
          dropping: a.dropping,
          camera: this.camera,
          hpRatio: a.hp / (a.maxHp || PLAYER_MAX_HP),
          showBar: !farRemote,
        });
      }
    }
  }

  updateCamera(dt) {
    if (this.state === 'LOBBY') {
      if (this.lobbyCamMode === 'flyover') {
        const ang = this.elapsed * 0.14;
        const r = 215;
        this.camera.position.set(Math.sin(ang) * r, 118 + Math.sin(this.elapsed * 0.25) * 16, Math.cos(ang) * r);
        this.camera.lookAt(-20, 12, -18);
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 54, dt * 5);
      } else {
        // Close-up dramatic HERO view of the REAL 3D human soldier in front of Vidhana Soudha!
        const sway = Math.sin(this.elapsed * 0.45) * 0.5;
        const lx = this.lobbyAvatar.position.x;
        const lz = this.lobbyAvatar.position.z;
        this.camera.position.set(lx + sway, 1.45, lz + 4.1);
        this.camera.lookAt(lx, 1.38, lz - 6);
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 50, dt * 5);
      }
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.state === 'PLANE') {
      const p = this.world.planeGroup.position;
      // Trail BEHIND and ABOVE the plane looking forward over Bengaluru (nose faces -sin/-cos)!
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      this.camera.position.set(p.x - fx * 42, p.y + 20, p.z - fz * 42);
      this.camera.lookAt(p.x + fx * 30, p.y - 14, p.z + fz * 30);
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 60, Math.min(1, dt * 6));
      this.camera.updateProjectionMatrix();
      return;
    }

    const me = this.getMe();
    if (!me) return;

    const active = this.getActiveWeapon(me);
    const targetFov = this.ads && active ? WEAPONS[active.weaponId].adsFov : this.isSprinting ? 68.5 : 64;
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * (this.isSprinting ? 8 : 12)));
    this.camera.updateProjectionMatrix();

    const rawEyeY = me.pos.y + (me.crouch ? 1.18 : 1.60);
    if (this.camEyeY === null) this.camEyeY = rawEyeY;
    else this.camEyeY = THREE.MathUtils.lerp(this.camEyeY, rawEyeY, Math.min(1, dt * 16));
    const eyeY = this.camEyeY;
    const dist = me.dropping ? 7.8 : this.ads ? 2.2 : this.isSprinting ? 4.85 : 4.55;
    const isAiming = Boolean(this.ads || this.firing || me.muzzleTimer > 0);
    const orbitTarget = isAiming ? 0 : this.camOrbitTarget;
    const orbitSpeed = isAiming ? 16 : 9;
    this.camOrbitOffset = THREE.MathUtils.lerp(this.camOrbitOffset, orbitTarget, Math.min(1, dt * orbitSpeed));

    const orbitYaw = this.yaw + this.camOrbitOffset;
    const shoulder = me.dropping ? 0 : (isAiming ? 0.55 : 0.72 * Math.max(0, Math.cos(this.camOrbitOffset)));

    const rightX = Math.cos(orbitYaw);
    const rightZ = -Math.sin(orbitYaw);
    const target = this._v1.set(me.pos.x + rightX * shoulder, eyeY, me.pos.z + rightZ * shoulder);

    const lookDir = this._v2.set(
      -Math.sin(orbitYaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(orbitYaw) * Math.cos(this.pitch)
    );

    const desiredPos = this._v3.copy(target).addScaledVector(lookDir, -dist);
    // Keep camera above terrain & out of solid walls (zero allocations!)
    const backDir = this._v4.copy(lookDir).negate();
    const hit = this.world.raycastColliders(target, backDir, dist, this._v6);
    if (hit.hit) {
      desiredPos.copy(target).addScaledVector(backDir, Math.max(0.7, hit.dist - 0.35));
    }
    const camGround = getTerrainHeight(desiredPos.x, desiredPos.z) + 0.55;
    if (desiredPos.y < camGround) desiredPos.y = camGround;

    this.camera.position.lerp(desiredPos, Math.min(1, dt * 18));
    this.camera.lookAt(this._v5.copy(target).addScaledVector(lookDir, 45));
  }

  updateFX(dt) {
    // Distance-culled floating loot animation (scales smoothly to hundreds of loot spawns!)
    const cullDist = this.isTouch ? SCALE_CONFIG.lootCullDistMobile : SCALE_CONFIG.lootCullDistDesktop;
    const cullSq = cullDist * cullDist;
    const cx = this.camera.position.x;
    const cz = this.camera.position.z;
    for (let i = 0; i < this.loot.length; i++) {
      const item = this.loot[i];
      const dx = item.x - cx;
      const dz = item.z - cz;
      const vis = (dx * dx + dz * dz) <= cullSq;
      if (item.mesh.visible !== vis) item.mesh.visible = vis;
      if (!vis) continue;
      item.mesh.rotation.y += dt * 1.4;
      item.mesh.position.y = item.y + Math.sin(this.elapsed * 2.5 + item.id) * 0.09;
    }

    // Pooled bullet tracers (zero GC/dispose stalls!)
    for (let i = 0; i < this.tracers.length; i++) {
      const tr = this.tracers[i];
      if (!tr.active) continue;
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.active = false;
        tr.line.visible = false;
      } else {
        tr.line.material.opacity = tr.life / tr.maxLife;
      }
    }

    // Pooled particles (zero GC/dispose stalls!)
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
      } else {
        p.vel.y -= 18 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.material.opacity = p.life / p.maxLife;
      }
    }

    // Gunfire minimap blips
    for (let i = this.gunBlips.length - 1; i >= 0; i--) {
      this.gunBlips[i].life -= dt;
      if (this.gunBlips[i].life <= 0) this.gunBlips.splice(i, 1);
    }

    if (this.muzzleLightTimer > 0) {
      this.muzzleLightTimer -= dt;
      if (this.muzzleLightTimer <= 0) this.muzzleLight.intensity = 0;
    }

    // Hit marker & screen vignettes
    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer -= dt;
      ui.hitMarker.classList.remove('hidden');
    } else {
      ui.hitMarker.classList.add('hidden');
    }
    if (this.dmgVigTimer > 0) {
      this.dmgVigTimer -= dt;
      ui.dmgVig.classList.remove('hidden');
    } else {
      ui.dmgVig.classList.add('hidden');
    }
    if (this.healVigTimer > 0) {
      this.healVigTimer -= dt;
      ui.healVig.classList.remove('hidden');
    } else {
      ui.healVig.classList.add('hidden');
    }
    if (this.killBannerTimer > 0) {
      this.killBannerTimer -= dt;
      if (this.killBannerTimer <= 0) ui.killBanner.classList.add('hidden');
    }

    this.crosshairBloom = Math.max(0, this.crosshairBloom - dt * 28);
    ui.crosshair.style.setProperty('--gap', `${(this.ads ? 4 : 7) + this.crosshairBloom}px`);
  }

  updateHUD() {
    const me = this.getMe();
    if (!me) return;

    ui.alive.textContent = this.countAlive();
    ui.kills.textContent = this.myKills;
    ui.zoneLabel.textContent = `ZONE ${this.zone.phase + 1}${this.zone.shrinking ? ' »' : ''}`;
    ui.zoneTimer.textContent = this.formatTime(this.zone.timer);
    ui.zoneChip.classList.toggle('danger', this.zone.shrinking);
    ui.poiLabel.textContent = getNearestPOI(me.pos.x, me.pos.z);

    ui.hpFill.style.width = `${(me.hp / PLAYER_MAX_HP) * 100}%`;
    ui.hpFill.parentElement.classList.toggle('low', me.hp < 65);
    ui.hpNum.textContent = Math.ceil(me.hp);
    ui.armorFill.style.width = `${(me.armor / PLAYER_MAX_ARMOR) * 100}%`;
    ui.armorNum.textContent = Math.ceil(me.armor);

    ui.medkits.textContent = me.medkits;
    ui.gloo.textContent = me.gloo;
    ui.helmet.textContent = `H${me.helmetLv}`;
    ui.helmet.classList.toggle('has', me.helmetLv > 0);
    ui.vest.textContent = `V${me.vestLv}`;
    ui.vest.classList.toggle('has', me.vestLv > 0);

    // Weapon slots (rebuild only when slots or active weapon change so clicks always register!)
    const sig = me.activeSlot + ':' + me.slots.map((s) => (s ? s.weaponId : '-')).join(',');
    if (sig !== this.lastWeaponSig) {
      this.lastWeaponSig = sig;
      ui.weaponSlots.innerHTML = '';
      me.slots.forEach((slot, idx) => {
        const btn = document.createElement('div');
        btn.className = 'weapon-slot' + (idx === me.activeSlot ? ' active' : '') + (!slot ? ' empty' : '');
        if (slot) {
          const def = WEAPONS[slot.weaponId];
          btn.innerHTML = `<div class="ws-top"><span>${idx + 1}</span><span style="color:${def.rarity}">●</span></div><div class="ws-name">${def.name}</div>`;
        } else {
          btn.innerHTML = `<div class="ws-top"><span>${idx + 1}</span></div><div class="ws-name">—</div>`;
        }
        btn.addEventListener('click', () => this.switchSlot(idx));
        ui.weaponSlots.appendChild(btn);
      });
    }

    const active = this.getActiveWeapon(me);
    ui.ammoMag.textContent = active ? active.mag : '-';
    ui.ammoReserve.textContent = active ? active.reserve : '-';

    this.drawMinimap(me);
  }

  drawFullMap() {
    if (!ui.fullMapCanvas) return;
    const ctx = ui.fullMapCanvas.getContext('2d');
    const W = ui.fullMapCanvas.width;
    const scale = W / (HALF_WORLD * 2);
    const toX = (wx) => (wx + HALF_WORLD) * scale;
    const toY = (wz) => (wz + HALF_WORLD) * scale;

    const src = this.world.mapLayer === 'street'
      ? this.world.mapTiles?.streetMinimapCanvas
      : this.world.mapTiles?.satMinimapCanvas;
    if (src) ctx.drawImage(src, 0, 0, W, W);
    else { ctx.fillStyle = '#24302a'; ctx.fillRect(0, 0, W, W); }

    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (const b of this.world.buildingFootprints) {
      ctx.fillRect(toX(b.x - b.w / 2), toY(b.z - b.d / 2), Math.max(2, b.w * scale), Math.max(2, b.d * scale));
    }

    for (const p of POIS) {
      const px = toX(p.x), py = toY(p.z);
      ctx.fillStyle = '#ff3b30';
      ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.font = 'bold 12px sans-serif';
      const tw = ctx.measureText(p.name).width + 12;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(px - tw / 2, py - 26, tw, 18);
      ctx.fillStyle = '#111827';
      ctx.textAlign = 'center';
      ctx.fillText(p.name, px, py - 13);
    }

    const me = this.getMe();
    if (me) {
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(toX(this.zone.cx), toY(this.zone.cz), Math.max(1, this.zone.currentRadius * scale), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ffbf3f';
      ctx.beginPath(); ctx.arc(toX(me.pos.x), toY(me.pos.z), 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke();
    }
  }

  drawMinimap(me) {
    const ctx = minimapCtx;
    const W = ui.minimap.width;
    const scale = W / (HALF_WORLD * 2);
    const toX = (wx) => (wx + HALF_WORLD) * scale;
    const toY = (wz) => (wz + HALF_WORLD) * scale;

    // Real satellite / street map imagery base layer
    const src = this.world.mapLayer === 'street'
      ? this.world.mapTiles?.streetMinimapCanvas
      : this.world.mapTiles?.satMinimapCanvas;
    if (src) {
      ctx.drawImage(src, 0, 0, W, W);
    } else {
      ctx.fillStyle = '#24302a';
      ctx.fillRect(0, 0, W, W);
    }

    // Slight dark tint for crisp overlay contrast
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.fillRect(0, 0, W, W);

    // Real Bengaluru OSM building footprints highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    for (const b of this.world.buildingFootprints) {
      ctx.fillRect(toX(b.x - b.w / 2), toY(b.z - b.d / 2), Math.max(1.5, b.w * scale), Math.max(1.5, b.d * scale));
    }

    // Real landmark labels
    ctx.fillStyle = '#fff5d6';
    ctx.font = 'bold 6.5px sans-serif';
    ctx.textAlign = 'center';
    for (const p of POIS) {
      ctx.fillText(p.name.split(' ')[0], toX(p.x), toY(p.z) - 2);
    }

    // Safe Zone wall
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(toX(this.zone.cx), toY(this.zone.cz), Math.max(1, this.zone.currentRadius * scale), 0, Math.PI * 2);
    ctx.stroke();

    // Next safe zone
    if (this.zone.nextRadius > 1) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(toX(this.zone.nextCx), toY(this.zone.nextCz), this.zone.nextRadius * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Gunfire red blips
    for (const b of this.gunBlips) {
      ctx.fillStyle = `rgba(255, 60, 70, ${Math.min(1, b.life)})`;
      ctx.beginPath();
      ctx.arc(toX(b.x), toY(b.z), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Plane icon while flying
    if (this.world.planeGroup.visible) {
      const pp = this.world.planeGroup.position;
      ctx.fillStyle = '#ffbf3f';
      ctx.beginPath();
      ctx.arc(toX(pp.x), toY(pp.z), 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player arrow
    const px = toX(me.pos.x);
    const py = toY(me.pos.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-this.yaw);
    ctx.fillStyle = '#ffbf3f';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.2, 4.5);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4.2, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Handle incoming WebRTC messages
  handleNetMessage(msg, fromId) {
    if (msg.t === 'start') {
      this.startMatch(true, msg);
      return;
    }
    if (msg.t === 'pose') {
      const a = this.actors.get(msg.id);
      if (a && !a.isMe) {
        const bound = HALF_WORLD + 40;
        const px = Math.max(-bound, Math.min(bound, Number(msg.x) || 0));
        const py = Math.max(-5, Math.min(220, Number(msg.y) || 0));
        const pz = Math.max(-bound, Math.min(bound, Number(msg.z) || 0));
        a.targetPos.set(px, py, pz);
        a.targetYaw = Number(msg.yaw) || 0;
        a.crouch = !!msg.c;
        a.dropping = !!msg.d;
        a.inPlane = !!msg.ip;
        if (msg.w && WEAPONS[msg.w]) {
          a.remoteWeaponId = msg.w;
          setCharacterWeapon(a.mesh, msg.w);
        }
      }
      // Host batches all poses in periodic O(N) snap broadcasts instead of O(N^2) per-packet echoing!
      return;
    }
    if (msg.t === 'drop') {
      const a = this.actors.get(msg.id);
      if (a && !a.isMe) {
        a.inPlane = false;
        a.dropping = true;
        a.pos.set(msg.x, msg.y, msg.z);
        a.targetPos.copy(a.pos);
        a.mesh.visible = true;
      }
      if (this.net.isHost) this.net.broadcast(msg, fromId);
      return;
    }
    if (msg.t === 'shoot') {
      const a = this.actors.get(msg.id);
      if (a && !a.isMe) {
        this.fireWeapon(
          a,
          new THREE.Vector3(msg.ox, msg.oy, msg.oz),
          new THREE.Vector3(msg.dx, msg.dy, msg.dz),
          msg.w,
          true
        );
      }
      if (this.net.isHost) this.net.broadcast(msg, fromId);
      return;
    }
    if (msg.t === 'gloo') {
      this.world.spawnGlooWall(msg.x, msg.z, msg.yaw);
      if (this.net.isHost) this.net.broadcast(msg, fromId);
      return;
    }
    if (msg.t === 'hit') {
      const target = this.actors.get(msg.targetId);
      const attacker = this.actors.get(msg.attackerId || fromId);
      const safeDmg = Math.max(0, Math.min(SCALE_CONFIG.maxDamagePerHit, Number(msg.dmg) || 0));
      if (target && safeDmg > 0 && (this.net.isHost || target.isMe)) {
        this.applyDamage(target, safeDmg, attacker, String(msg.weapon || 'GUN').slice(0, 16), !!msg.hs);
      }
      if (this.net.isHost) this.net.sendTo(msg.targetId, { ...msg, dmg: safeDmg });
      return;
    }
    if (msg.t === 'kill') {
      const v = this.actors.get(msg.victimId);
      if (v && v.alive) {
        this.eliminateActor(v, null, msg.weaponName, msg.isHeadshot);
      }
      return;
    }
    if (msg.t === 'snap' && !this.net.isHost) {
      if (msg.zone) this.zone = msg.zone;
      for (const s of msg.actors || []) {
        const a = this.actors.get(s.id);
        if (!a || a.isMe) continue;
        a.targetPos.set(s.x, s.y, s.z);
        a.targetYaw = s.yaw;
        a.hp = s.hp;
        a.alive = !!s.al;
        a.crouch = !!s.c;
        a.inPlane = !!s.ip;
        a.dropping = !!s.dr;
        if (s.w && WEAPONS[s.w]) setCharacterWeapon(a.mesh, s.w);
        if (!s.al) a.mesh.visible = false;
      }
    }
  }

  syncNetwork(dt) {
    if (!this.net.isOnline) return;
    const me = this.getMe();
    this.poseTimer -= dt;
    // Delta + quantized pose updates (15Hz when moving, heartbeat 0.45s when idle)
    if (me && me.alive && !this.net.isHost && this.poseTimer <= 0) {
      const aw = this.getActiveWeapon(me);
      const wId = aw ? aw.weaponId : 'pistol';
      const qx = quantize(me.pos.x);
      const qy = quantize(me.pos.y);
      const qz = quantize(me.pos.z);
      const qyaw = quantize(me.yaw);
      const lp = this.lastSentPose;
      const changed = (qx !== lp.x || qy !== lp.y || qz !== lp.z || qyaw !== lp.yaw || me.crouch !== lp.c || me.dropping !== lp.d || me.inPlane !== lp.ip || wId !== lp.w);
      const heartbeatDue = (this.elapsed - this.lastPoseSentAt) >= SCALE_CONFIG.poseHeartbeatInterval;
      if (changed || heartbeatDue) {
        this.poseTimer = SCALE_CONFIG.poseSendInterval;
        this.lastPoseSentAt = this.elapsed;
        lp.x = qx; lp.y = qy; lp.z = qz; lp.yaw = qyaw; lp.c = me.crouch; lp.d = me.dropping; lp.ip = me.inPlane; lp.w = wId;
        this.net.send({
          t: 'pose', id: me.id,
          x: qx, y: qy, z: qz,
          yaw: qyaw, c: me.crouch ? 1 : 0, d: me.dropping ? 1 : 0, ip: me.inPlane ? 1 : 0,
          w: wId,
        });
      }
    }

    // Host broadcasts a single batched O(N) quantized snapshot (~15Hz) instead of echoing O(N^2) pose packets
    if (this.net.isHost) {
      this.snapTimer -= dt;
      if (this.snapTimer <= 0) {
        this.snapTimer = SCALE_CONFIG.hostSnapInterval;
        const actors = [];
        for (const a of this.actors.values()) {
          const aw = this.getActiveWeapon(a);
          const srcPos = (a.isMe || a.isBot) ? a.pos : a.targetPos;
          const srcYaw = (a.isMe || a.isBot) ? a.yaw : a.targetYaw;
          actors.push({
            id: a.id,
            x: quantize(srcPos.x),
            y: quantize(srcPos.y),
            z: quantize(srcPos.z),
            yaw: quantize(srcYaw),
            hp: Math.round(a.hp),
            al: a.alive ? 1 : 0,
            c: a.crouch ? 1 : 0,
            ip: a.inPlane ? 1 : 0,
            dr: a.dropping ? 1 : 0,
            w: aw ? aw.weaponId : (a.remoteWeaponId || 'pistol'),
          });
        }
        this.net.broadcast({ t: 'snap', zone: this.zone, actors });
      }
    }
  }

  updateDynamicResolution(dt) {
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum < 1.2) return;
    const avgFps = this.fpsFrames / this.fpsAccum;
    this.fpsAccum = 0;
    this.fpsFrames = 0;

    let next = this.currentPixelRatio;
    if (avgFps < 38 && next > 0.72) {
      next = Math.max(0.72, next - 0.12);
    } else if (avgFps > 56 && next < this.targetPixelRatio) {
      next = Math.min(this.targetPixelRatio, next + 0.08);
    }
    if (Math.abs(next - this.currentPixelRatio) >= 0.04) {
      this.currentPixelRatio = next;
      this.renderer.setPixelRatio(next);
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    }
  }

  animate(now) {
    requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsed += dt;

    this.world.update(dt, this.elapsed, this.camera.position.y);

    if (this.state === 'LOBBY') {
      if (!this.lobbyDragging && Math.abs(this.lobbySpinVel) > 0.001) {
        this.lobbyAvatarYaw += this.lobbySpinVel * dt;
        this.lobbySpinVel *= Math.pow(0.06, dt);
      }
      this.lobbyAvatar.rotation.y = Math.PI + this.lobbyAvatarYaw;
      animateCharacter(this.lobbyAvatar, dt, { speed: 0 });
      this.updateCamera(dt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (!this.paused && this.state !== 'RESULT') {
      this.frameCount++;
      this.matchTime += dt;
      this.updateDynamicResolution(dt);
      this.updatePlane(dt);
      this.updateZone(dt);
      this.updatePlayer(dt);
      this.updateBots(dt);
      this.updateRemoteActors(dt);
      this.syncNetwork(dt);
      this.updateFX(dt);
      this.hudTimer -= dt;
      if (this.hudTimer <= 0) {
        this.hudTimer = this.isTouch ? 0.14 : 0.09;
        this.updateHUD();
      }
    }

    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
  }
}

new EmberDropGame();