import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildArenaScene, type ArenaBuildResult } from './arena';
import { loadAllGlbAssets, type LoadedGlbBundle } from './assets';
import { SoundEngine } from './audio';
import { ARENA_BOUNDS, LEVEL_COVER, PLAYER_SPAWN, SPAWN_FISSURES, WAVES, WEAPONS } from './levelData';
import {
  angleDiff,
  chooseLocomotionClip,
  clamp,
  computeAdaptiveFov,
  computeDodgeSpeedCurve,
  computeKillScore,
  computeMantleTarget,
  computeShotDamage,
  COVER_SNAP_RANGE,
  createActiveReloadState,
  damp,
  DODGE_COOLDOWN,
  DODGE_DURATION,
  DODGE_IFRAME_END,
  evaluateActiveReload,
  findNearestCoverSnap,
  isProtectedByCover,
  MANTLE_DURATION,
  PLAYER_RADIUS,
  resolveCircleObstacles,
  segmentIntersectsCoverBox,
  slideAlongCover,
} from './mechanics';
import {
  buildEnemyRig,
  buildPlayerRig,
  createCharacterMaterials,
  type CharacterMaterialLib,
  type EnemyRig,
  type PlayerRig,
} from './models';
import { getTerrainHeight } from './terrain';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import type {
  ActiveReloadState,
  CoverAttachment,
  CoverBox,
  EnemyArchetype,
  GameOutcome,
  GamePhase,
  HudSnapshot,
  PlayerStance,
  RunSummary,
  WeaponId,
} from './types';

const BEST_SCORE_KEY = 'iron_bastion_best_score_v1';
const MAX_PARTICLES = 180;
const MAX_TRACERS = 40;

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  gravity: number;
  r: number;
  g: number;
  b: number;
}

interface TracerBeam {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface EnemyProjectile {
  active: boolean;
  kind: 'bolt' | 'mortar';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  targetX: number;
  targetZ: number;
  damage: number;
  blastRadius: number;
  life: number;
  mesh: THREE.Mesh;
  ringMesh: THREE.Mesh | null;
}

type EnemyAiState = 'advance' | 'cover' | 'telegraph' | 'attack' | 'lunge' | 'recover' | 'ko';

interface EnemyEntity {
  id: number;
  archetype: EnemyArchetype;
  rig: EnemyRig;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  state: EnemyAiState;
  stateTimer: number;
  cooldownTimer: number;
  walkCycle: number;
  hitFlashTimer: number;
  koTimer: number;
  koFallDirX: number;
  koFallDirZ: number;
  targetCover: CoverBox | null;
  hasToken: boolean;
  burstRemaining: number;
  lungeDirX: number;
  lungeDirZ: number;
  mortarTargetX: number;
  mortarTargetZ: number;
  mortarRing: THREE.Mesh | null;
}

// Reusable scratch objects (zero GC in render loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _vecD = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);
const _raycaster = new THREE.Raycaster();

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onRunEnd: (summary: RunSummary) => void;
}

export class IronBastionEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private textures: ProceduralTextureSet;
  private charMats: CharacterMaterialLib;
  private arena: ArenaBuildResult;
  private sound = new SoundEngine();

  private playerRig: PlayerRig | null = null;
  private glbAssets: LoadedGlbBundle | null = null;
  private assetsReady = false;
  private assetsProgress = 0;
  private pendingAutoStart = false;
  private hitFlashMat: THREE.MeshBasicMaterial;
  private mortarGeo: THREE.SphereGeometry;
  private mortarMat: THREE.MeshBasicMaterial;
  private boltGeo: THREE.SphereGeometry;
  private boltMat: THREE.MeshBasicMaterial;
  private warningRingGeo: THREE.RingGeometry;
  private warningRingMat: THREE.MeshBasicMaterial;

  // Particle InstancedMesh pool
  private particleInst: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private particleCursor = 0;

  // Tracer beam pool
  private tracers: TracerBeam[] = [];
  private tracerCursor = 0;

  // Enemy entities & projectiles
  private enemies: EnemyEntity[] = [];
  private projectiles: EnemyProjectile[] = [];
  private nextEnemyId = 1;

  // Game state
  private phase: GamePhase = 'title';
  private outcome: GameOutcome = 'none';
  private bestScore = 0;
  private score = 0;
  private combo = 0;
  private comboTimer = 0;
  private waveIndex = 0;
  private waveSpawnQueue: EnemyArchetype[] = [];
  private waveSpawnTimer = 0;
  private waveBannerTimer = 0;
  private kills = 0;
  private headshots = 0;
  private activeReloadSuccesses = 0;
  private elapsedTime = 0;
  private damageTaken = 0;
  private defeatDelayTimer = 0;

  // Player state
  private playerX = PLAYER_SPAWN.x;
  private playerZ = PLAYER_SPAWN.z;
  private playerYaw = PLAYER_SPAWN.yaw;
  private camYaw = PLAYER_SPAWN.yaw;
  private camPitch = -0.06;
  private camPos = new THREE.Vector3(0, 4.5, 22);
  private camLook = new THREE.Vector3(0, 1.5, 0);
  private camFov = 60;
  private health = 100;
  private maxHealth = 100;
  private timeSinceHurt = 99;
  private damageFlash = 0;

  private stance: PlayerStance = 'standing';
  private coverAttach: CoverAttachment | null = null;
  private coverSnapLerp = 0;
  private peekHoldTimer = 0;
  private dodgeTimer = 0;
  private dodgeCooldown = 0;
  private dodgeDirX = 0;
  private dodgeDirZ = -1;
  private dodgeBufferTimer = 0;
  private mantleTimer = 0;
  private mantleStartX = 0;
  private mantleStartZ = 0;
  private mantleTargetX = 0;
  private mantleTargetZ = 0;
  private walkCycle = 0;

  // Weapons & reload
  private weaponId: WeaponId = 'lancer';
  private ammoByWeapon: Record<WeaponId, number> = {
    lancer: WEAPONS.lancer.magSize,
    shotgun: WEAPONS.shotgun.magSize,
  };
  private superchargedByWeapon: Record<WeaponId, number> = {
    lancer: 0,
    shotgun: 0,
  };
  private fireCooldown = 0;
  private muzzleFlashTimer = 0;
  private weaponRecoil = 0;
  private crosshairSpread = 0;
  private hitMarkerTimer = 0;
  private hitMarkerCrit = false;
  private activeReload: ActiveReloadState = createActiveReloadState();

  // Juice
  private hitstopTimer = 0;
  private trauma = 0;
  private titleClock = 0;

  // Input state
  private keysHeld = new Set<string>();
  private mouseLeftHeld = false;
  private mouseRightHeld = false;
  private mouseLeftJustPressed = false;
  private touchMoveRight = 0;
  private touchMoveForward = 0;
  private touchFireHeld = false;
  private touchAdsHeld = false;
  private isPointerLocked = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerInitialized = false;

  // Loop & lifecycle
  private frameId = 0;
  private lastTimeMs = 0;
  private hudEmitAccum = 0;
  private destroyed = false;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, autoStart: boolean) {
    this.container = container;
    this.callbacks = callbacks;

    // Load persisted best score
    try {
      const saved = window.localStorage.getItem(BEST_SCORE_KEY);
      if (saved) this.bestScore = Math.max(0, parseInt(saved, 10) || 0);
    } catch {
      // Ignore storage errors
    }

    // Software WebGL detection (never user-agent)
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(60, width / Math.max(1, height), 0.15, 220);
    this.renderer.setSize(width, height, false);

    // Mandatory studio environment map on every device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Procedural textures, materials, arena, player
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.charMats = createCharacterMaterials(this.textures.contactShadow);
    this.arena = buildArenaScene(this.scene, this.textures, this.isSoftwareGl);

    this.hitFlashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.mortarGeo = new THREE.SphereGeometry(0.24, 10, 10);
    this.mortarMat = new THREE.MeshBasicMaterial({ color: 0xff8c2b });
    this.boltGeo = new THREE.SphereGeometry(0.11, 6, 6);
    this.boltMat = new THREE.MeshBasicMaterial({ color: 0xff4028 });
    this.warningRingGeo = new THREE.RingGeometry(2.6, 3.25, 24);
    this.warningRingGeo.rotateX(-Math.PI / 2);
    this.warningRingMat = new THREE.MeshBasicMaterial({
      color: 0xff3b1f,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    // Pre-allocate pooled InstancedMesh particle ring buffer (sculpted octahedron spark shards, zero BoxGeometry)
    const pGeo = new THREE.OctahedronGeometry(0.09, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleInst = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleInst.frustumCulled = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        scale: 0,
        gravity: 9.8,
        r: 1,
        g: 1,
        b: 1,
      });
      _mat4.makeTranslation(0, -100, 0);
      this.particleInst.setMatrixAt(i, _mat4);
      this.particleInst.setColorAt(i, _color.setRGB(1, 1, 1));
    }
    this.particleInst.instanceMatrix.needsUpdate = true;
    this.scene.add(this.particleInst);

    // Pre-allocate sleek cylindrical tracer beam pool (zero BoxGeometry)
    const tracerGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6);
    tracerGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < MAX_TRACERS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe08a,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(tracerGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.tracers.push({ mesh, mat, life: 0, maxLife: 0.08 });
    }

    // Seed ambient floating warzone ash embers
    for (let i = 0; i < 32; i++) {
      this.spawnParticle(
        (Math.random() - 0.5) * 44,
        0.5 + Math.random() * 9,
        (Math.random() - 0.5) * 46,
        (Math.random() - 0.5) * 0.6,
        0.3 + Math.random() * 0.5,
        (Math.random() - 0.5) * 0.6,
        3.5 + Math.random() * 3,
        0.65,
        -0.08,
        1.0,
        0.55,
        0.2,
      );
    }

    this.pendingAutoStart = autoStart;
    document.body.dataset.state = 'title';
    document.body.dataset.assetsReady = 'false';
    document.body.dataset.anim = 'Idle';

    this.bindEvents();
    this.emitHud();

    // Load real .glb character and environment models via GLTFLoader from https://cdn.jsdelivr.net
    loadAllGlbAssets((loaded, total) => {
      if (this.destroyed) return;
      this.assetsProgress = loaded / Math.max(1, total);
      this.emitHud();
    })
      .then((bundle) => {
        if (this.destroyed) return;
        this.glbAssets = bundle;
        this.arena.populateGlbProps(bundle);
        this.playerRig = buildPlayerRig(bundle, this.charMats, !this.isSoftwareGl);
        this.scene.add(this.playerRig.root);
        this.assetsReady = true;
        this.assetsProgress = 1;
        document.body.dataset.assetsReady = 'true';
        document.body.dataset.anim = this.playerRig.currentAnim;
        this.stageTitlePose();
        this.updateWeaponVisual();

        if (!this.isSoftwareGl) {
          this.renderer.compile(this.scene, this.camera);
        }

        if (this.pendingAutoStart) {
          this.pendingAutoStart = false;
          this.startNewRun();
        } else {
          this.emitHud();
        }
      })
      .catch((err) => {
        console.error('Failed to load GLB assets:', err);
      });

    this.lastTimeMs = performance.now();
    this.scheduleNextFrame();
  }

  private stageTitlePose(): void {
    const startSnap = findNearestCoverSnap(0, 14.2, LEVEL_COVER);
    if (startSnap) {
      this.playerX = startSnap.x;
      this.playerZ = startSnap.z;
      this.coverAttach = startSnap;
      this.stance = 'cover';
    } else {
      this.playerX = PLAYER_SPAWN.x;
      this.playerZ = PLAYER_SPAWN.z;
      this.stance = 'standing';
    }
    this.playerYaw = 0;
    if (this.playerRig) {
      const gy = getTerrainHeight(this.playerX, this.playerZ);
      this.playerRig.root.position.set(this.playerX, gy, this.playerZ);
      this.playerRig.root.rotation.y = this.playerYaw;
      this.playerRig.crouchPivot.position.y = -0.9;
      this.playerRig.setAnimState('Idle', 1.0, 0.15);
      document.body.dataset.anim = this.playerRig.currentAnim;
    }
  }

  public startNewRun(): void {
    if (!this.assetsReady || !this.playerRig) {
      this.pendingAutoStart = true;
      return;
    }
    this.sound.unlock();
    this.clearEnemiesAndProjectiles();

    this.phase = 'playing';
    this.outcome = 'none';
    document.body.dataset.state = 'playing';

    this.score = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.kills = 0;
    this.headshots = 0;
    this.activeReloadSuccesses = 0;
    this.elapsedTime = 0;
    this.damageTaken = 0;
    this.defeatDelayTimer = 0;

    this.health = this.maxHealth;
    this.timeSinceHurt = 99;
    this.damageFlash = 0;
    this.hitstopTimer = 0;
    this.trauma = 0;

    this.playerX = PLAYER_SPAWN.x;
    this.playerZ = PLAYER_SPAWN.z;
    this.playerYaw = PLAYER_SPAWN.yaw;
    this.camYaw = PLAYER_SPAWN.yaw;
    this.camPitch = -0.05;
    this.stance = 'standing';
    this.coverAttach = null;
    this.peekHoldTimer = 0;
    this.dodgeTimer = 0;
    this.dodgeCooldown = 0;
    this.dodgeBufferTimer = 0;
    this.mantleTimer = 0;

    this.weaponId = 'lancer';
    this.ammoByWeapon = {
      lancer: WEAPONS.lancer.magSize,
      shotgun: WEAPONS.shotgun.magSize,
    };
    this.superchargedByWeapon = { lancer: 0, shotgun: 0 };
    this.fireCooldown = 0;
    this.weaponRecoil = 0;
    this.activeReload = createActiveReloadState();
    this.updateWeaponVisual();

    // Clear any held keys/mouse/touch
    this.clearAllInputs();

    // Position camera cleanly behind right shoulder facing the courtyard & landmark
    const spawnGroundY = getTerrainHeight(this.playerX, this.playerZ);
    this.playerRig.root.position.set(this.playerX, spawnGroundY, this.playerZ);
    this.playerRig.root.rotation.y = this.playerYaw;
    this.playerRig.setAnimState('Idle', 1.0, 0.15);
    document.body.dataset.anim = this.playerRig.currentAnim;

    this.camPos.set(this.playerX + 0.85, spawnGroundY + 2.05, this.playerZ + 3.6);
    this.camLook.set(this.playerX + 0.4, spawnGroundY + 1.55, this.playerZ - 12);
    this.camFov = computeAdaptiveFov(62, this.camera.aspect);
    this.camera.fov = this.camFov;
    this.camera.updateProjectionMatrix();

    // Start Wave 1
    this.startWave(0);
    this.emitHud();
  }

  private clearAllInputs(): void {
    this.keysHeld.clear();
    this.mouseLeftHeld = false;
    this.mouseRightHeld = false;
    this.mouseLeftJustPressed = false;
    this.touchMoveRight = 0;
    this.touchMoveForward = 0;
    this.touchFireHeld = false;
    this.touchAdsHeld = false;
  }

  public setTouchMove(right: number, forward: number): void {
    this.touchMoveRight = clamp(right, -1, 1);
    this.touchMoveForward = clamp(forward, -1, 1);
  }

  public applyLookDelta(dx: number, dy: number): void {
    if (this.phase !== 'playing') return;
    const isAds = this.mouseRightHeld || this.touchAdsHeld;
    const sens = isAds ? 0.0038 : 0.0056;
    this.camYaw -= dx * sens;
    this.camPitch = clamp(this.camPitch - dy * sens * 0.72, -0.58, 0.42);
  }

  public setTouchFire(held: boolean): void {
    if (held) {
      this.sound.unlock();
      if (!this.touchFireHeld) {
        this.mouseLeftJustPressed = true;
      }
    }
    this.touchFireHeld = held;
  }

  public setTouchAds(held: boolean): void {
    if (held) this.sound.unlock();
    this.touchAdsHeld = held;
  }

  public triggerCoverOrRoll(): void {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    this.handleSpaceAction();
  }

  public triggerReload(): void {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    this.handleReloadPress();
  }

  public toggleWeapon(): void {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    this.selectWeapon(this.weaponId === 'lancer' ? 'shotgun' : 'lancer');
  }

  public setPaused(paused: boolean): void {
    if (this.phase !== 'playing' && this.phase !== 'paused') return;
    if (paused) {
      this.phase = 'paused';
      document.body.dataset.state = 'paused';
      this.clearAllInputs();
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } else {
      this.phase = 'playing';
      document.body.dataset.state = 'playing';
      this.clearAllInputs();
      this.lastTimeMs = performance.now();
    }
    this.emitHud();
  }

  public returnToTitle(): void {
    this.clearEnemiesAndProjectiles();
    this.phase = 'title';
    this.outcome = 'none';
    document.body.dataset.state = 'title';
    this.clearAllInputs();
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.stageTitlePose();
    this.emitHud();
  }

  public toggleMute(): void {
    this.sound.setMuted(!this.sound.muted);
    this.emitHud();
  }

  public selectWeapon(id: WeaponId): void {
    if (this.weaponId === id) return;
    this.weaponId = id;
    this.activeReload = createActiveReloadState();
    this.fireCooldown = 0.16;
    this.updateWeaponVisual();
    this.emitHud();
  }

  private updateWeaponVisual(): void {
    if (!this.playerRig) return;
    this.playerRig.lancerGroup.visible = this.weaponId === 'lancer';
    this.playerRig.shotgunGroup.visible = this.weaponId === 'shotgun';
  }

  private startWave(index: number): void {
    this.waveIndex = index;
    const def = WAVES[index];
    this.waveSpawnQueue = [];
    for (const entry of def.entries) {
      for (let i = 0; i < entry.count; i++) {
        this.waveSpawnQueue.push(entry.archetype);
      }
    }
    // Slight deterministic interleave so archetypes mix cleanly
    if (this.waveSpawnQueue.length > 3) {
      const mixed: EnemyArchetype[] = [];
      let l = 0;
      let r = this.waveSpawnQueue.length - 1;
      while (l <= r) {
        mixed.push(this.waveSpawnQueue[l++]);
        if (l <= r) mixed.push(this.waveSpawnQueue[r--]);
      }
      this.waveSpawnQueue = mixed;
    }
    this.waveSpawnTimer = 0.85;
    this.waveBannerTimer = 2.8;
    this.sound.playWaveCue(false);
  }

  private clearEnemiesAndProjectiles(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.rig.root);
      e.rig.dispose();
      if (e.mortarRing) this.scene.remove(e.mortarRing);
    }
    this.enemies = [];

    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
      if (p.ringMesh) this.scene.remove(p.ringMesh);
    }
    this.projectiles = [];
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    this.renderer.domElement.addEventListener('mousedown', this.onCanvasMouseDown);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenu);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    if (this.destroyed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onPointerLockChange = (): void => {
    this.isPointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud();
  };

  private onWindowBlur = (): void => {
    this.clearAllInputs();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearAllInputs();
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        e.preventDefault();
        this.startNewRun();
      }
      return;
    }

    if (code === 'KeyP' || code === 'Escape') {
      if (this.phase === 'playing') {
        e.preventDefault();
        this.setPaused(true);
      } else if (this.phase === 'paused') {
        e.preventDefault();
        this.setPaused(false);
      }
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (this.phase !== 'playing') return;

    const wasHeld = this.keysHeld.has(code);
    this.keysHeld.add(code);

    if (wasHeld) return; // Edge-triggered one-shots below

    if (code === 'Space') {
      e.preventDefault();
      this.handleSpaceAction();
    } else if (code === 'KeyC') {
      e.preventDefault();
      this.requestDodgeRoll();
    } else if (code === 'KeyR') {
      this.handleReloadPress();
    } else if (code === 'Digit1') {
      this.selectWeapon('lancer');
    } else if (code === 'Digit2') {
      this.selectWeapon('shotgun');
    } else if (code === 'KeyQ' || code === 'KeyE') {
      this.selectWeapon(this.weaponId === 'lancer' ? 'shotgun' : 'lancer');
    } else if (code === 'KeyF') {
      this.mouseLeftJustPressed = true;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
  };

  private onCanvasMouseDown = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;
    this.sound.unlock();

    if (e.button === 0) {
      this.mouseLeftHeld = true;
      this.mouseLeftJustPressed = true;
      if (!this.isPointerLocked && this.renderer.domElement.requestPointerLock) {
        try {
          const maybePromise = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(() => {});
          }
        } catch {
          // Ignore pointer lock rejection in automated/headless environments
        }
      }
    } else if (e.button === 2) {
      this.mouseRightHeld = true;
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseLeftHeld = false;
    if (e.button === 2) this.mouseRightHeld = false;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;

    const sensitivity = this.mouseRightHeld ? 0.0016 : 0.0024;
    if (this.isPointerLocked) {
      this.camYaw -= e.movementX * sensitivity;
      this.camPitch = clamp(this.camPitch - e.movementY * sensitivity, -0.58, 0.42);
    } else {
      // Smooth non-pointerlock mouse aiming fallback (works effortlessly on trackpads & headless browsers)
      if (!this.pointerInitialized) {
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.pointerInitialized = true;
        return;
      }
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (Math.abs(dx) < 120 && Math.abs(dy) < 120) {
        this.camYaw -= dx * sensitivity * 0.85;
        this.camPitch = clamp(this.camPitch - dy * sensitivity * 0.65, -0.58, 0.42);
      }
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.phase !== 'playing') return;
    if (Math.abs(e.deltaY) > 6) {
      this.selectWeapon(this.weaponId === 'lancer' ? 'shotgun' : 'lancer');
    }
  };

  private getMoveIntent(): { moveX: number; moveZ: number; forwardRaw: number; rightRaw: number } {
    let forward = this.touchMoveForward;
    let right = this.touchMoveRight;
    if (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp')) forward += 1;
    if (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown')) forward -= 1;
    if (this.keysHeld.has('KeyD')) right += 1;
    if (this.keysHeld.has('KeyA')) right -= 1;

    const len = Math.hypot(forward, right);
    if (len < 1e-4) return { moveX: 0, moveZ: 0, forwardRaw: 0, rightRaw: 0 };

    const scale = len > 1 ? 1 / len : 1;
    const nf = forward * scale;
    const nr = right * scale;
    // Camera forward in XZ plane is (-sin(camYaw), -cos(camYaw)); right is (cos(camYaw), -sin(camYaw))
    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    const moveX = -sinY * nf + cosY * nr;
    const moveZ = -cosY * nf - sinY * nr;
    return { moveX, moveZ, forwardRaw: nf, rightRaw: nr };
  }

  private handleSpaceAction(): void {
    if (this.stance === 'rolling' || this.stance === 'mantling') {
      this.dodgeBufferTimer = 0.14;
      return;
    }

    const intent = this.getMoveIntent();

    // Currently attached to cover
    if (this.coverAttach) {
      const cover = LEVEL_COVER.find((c) => c.id === this.coverAttach!.coverId);
      const pushingIntoWall =
        intent.moveX * this.coverAttach.normalX + intent.moveZ * this.coverAttach.normalZ < -0.45;
      const pushingAway =
        intent.moveX * this.coverAttach.normalX + intent.moveZ * this.coverAttach.normalZ > 0.35;

      // Mantle over low cover when pressing forward + Space
      if (cover && cover.kind === 'low' && pushingIntoWall) {
        const landing = computeMantleTarget(this.coverAttach, cover);
        this.mantleStartX = this.playerX;
        this.mantleStartZ = this.playerZ;
        this.mantleTargetX = landing.x;
        this.mantleTargetZ = landing.z;
        this.mantleTimer = MANTLE_DURATION;
        this.coverAttach = null;
        this.stance = 'mantling';
        this.sound.playCoverSnap();
        this.spawnDustBurst(this.playerX, this.playerZ, 8);
        return;
      }

      // Break cover with a directional combat roll if holding movement away/sideways
      if (pushingAway || Math.hypot(intent.moveX, intent.moveZ) > 0.15) {
        this.coverAttach = null;
        this.startDodgeRoll(intent.moveX, intent.moveZ);
        return;
      }

      // Clean detach
      this.coverAttach = null;
      this.stance = 'standing';
      return;
    }

    // Not in cover: check if near cover to magnetically snap in
    const snap = findNearestCoverSnap(this.playerX, this.playerZ, LEVEL_COVER, COVER_SNAP_RANGE);
    const movingStronglyAway =
      snap && intent.moveX * snap.normalX + intent.moveZ * snap.normalZ > 0.55;

    if (snap && !movingStronglyAway) {
      this.coverAttach = snap;
      this.coverSnapLerp = 0.18;
      this.stance = 'cover';
      this.sound.playCoverSnap();
      this.spawnDustBurst(snap.x, snap.z, 7);
      return;
    }

    // Otherwise execute smooth directional combat dodge roll!
    this.requestDodgeRoll();
  }

  private requestDodgeRoll(): void {
    if (this.dodgeCooldown > 0 || this.stance === 'rolling' || this.stance === 'mantling') {
      this.dodgeBufferTimer = 0.14;
      return;
    }
    const intent = this.getMoveIntent();
    let dx = intent.moveX;
    let dz = intent.moveZ;
    if (Math.hypot(dx, dz) < 0.1) {
      // Default roll forward along camera aim direction
      dx = -Math.sin(this.camYaw);
      dz = -Math.cos(this.camYaw);
    }
    this.coverAttach = null;
    this.startDodgeRoll(dx, dz);
  }

  private startDodgeRoll(dirX: number, dirZ: number): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    this.dodgeDirX = dirX / len;
    this.dodgeDirZ = dirZ / len;
    this.dodgeTimer = DODGE_DURATION;
    this.dodgeCooldown = DODGE_DURATION + DODGE_COOLDOWN;
    this.stance = 'rolling';
    this.playerYaw = Math.atan2(-this.dodgeDirX, -this.dodgeDirZ);
    this.sound.playDodgeRoll();
    this.spawnDustBurst(this.playerX, this.playerZ, 12);
  }

  private handleReloadPress(): void {
    const spec = WEAPONS[this.weaponId];
    if (this.activeReload.active) {
      // Second press during active reload window!
      if (!this.activeReload.attempted) {
        const outcome = evaluateActiveReload(this.activeReload);
        this.activeReload.attempted = true;
        this.activeReload.result = outcome;
        this.activeReload.resultFlashTimer = 0.65;
        this.sound.playActiveReload(outcome);

        if (outcome === 'perfect') {
          this.ammoByWeapon[this.weaponId] = spec.magSize;
          this.superchargedByWeapon[this.weaponId] = spec.magSize;
          this.activeReload.active = false;
          this.activeReloadSuccesses += 1;
          this.score += 50;
          this.spawnSparks(this.playerX, 1.35, this.playerZ, 10, 0.35, 0.9, 1.0);
        } else if (outcome === 'good') {
          this.ammoByWeapon[this.weaponId] = spec.magSize;
          this.activeReload.active = false;
          this.activeReloadSuccesses += 1;
        } else if (outcome === 'jam') {
          this.activeReload.jamTimer = 0.55;
        }
        this.emitHud();
      }
      return;
    }

    if (this.ammoByWeapon[this.weaponId] >= spec.magSize) return;
    this.beginReload();
  }

  private beginReload(): void {
    this.activeReload = createActiveReloadState();
    this.activeReload.active = true;
    this.emitHud();
  }

  private scheduleNextFrame(): void {
    if (this.destroyed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.destroyed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.destroyed) return;
    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTimeMs) / 1000);
    this.lastTimeMs = now;
    const dt = Math.min(rawDt, 0.05);

    if (this.phase === 'title') {
      this.updateTitleCamera(dt);
      this.updateParticles(dt);
      this.animateFissures(this.titleClock);
    } else if (this.phase === 'playing') {
      // Visuals (shake, particles, tracers, hit flash) advance in real dt
      this.trauma = Math.max(0, this.trauma - dt * 1.9);
      this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);
      this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
      this.waveBannerTimer = Math.max(0, this.waveBannerTimer - dt);
      this.updateParticles(dt);
      this.updateTracers(dt);
      this.animateFissures(this.elapsedTime);

      // Simulation hitstop freeze on heavy kills/shotgun blasts
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else {
        this.updateSimulation(dt);
      }
      this.updateGameplayCamera(dt);

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.06) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  }

  private updateTitleCamera(dt: number): void {
    this.titleClock += dt;
    const isPortrait = this.camera.aspect < 0.95;
    const targetFov = computeAdaptiveFov(60, this.camera.aspect);
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
    // Dramatic live-world orbit: left third calm negative space on desktop, balanced upward vista on portrait phones
    const sway = Math.sin(this.titleClock * 0.28);
    if (isPortrait) {
      this.camera.position.set(
        2.2 + sway * 1.1,
        2.5 + Math.cos(this.titleClock * 0.35) * 0.16,
        19.8 + Math.cos(this.titleClock * 0.22) * 0.7,
      );
      this.camera.lookAt(0.0, 2.8, -3.0);
    } else {
      this.camera.position.set(
        3.6 + sway * 1.4,
        2.1 + Math.cos(this.titleClock * 0.35) * 0.18,
        18.6 + Math.cos(this.titleClock * 0.22) * 0.8,
      );
      this.camera.lookAt(-2.2, 2.35, -1.5);
    }

    // Drive real Soldier.glb 'Idle' breathing animation smoothly on the Title Screen
    if (this.playerRig) {
      this.playerRig.mixer.update(dt);
    }
  }

  private animateFissures(t: number): void {
    for (let i = 0; i < this.arena.fissureGlows.length; i++) {
      const m = this.arena.fissureGlows[i];
      const s = 0.94 + Math.sin(t * 3.1 + i * 1.3) * 0.08;
      m.scale.set(s, s, 1);
    }
    // Keep gentle rising ash embers alive
    if (Math.random() < 0.28) {
      this.spawnParticle(
        (Math.random() - 0.5) * 40,
        0.2,
        (Math.random() - 0.5) * 44,
        (Math.random() - 0.5) * 0.6,
        0.5 + Math.random() * 0.7,
        (Math.random() - 0.5) * 0.6,
        3.2,
        0.55,
        -0.05,
        1.0,
        0.52,
        0.18,
      );
    }
  }

  private updateSimulation(dt: number): void {
    // Handle defeat slow-mo beat before showing Game Over modal
    if (this.defeatDelayTimer > 0) {
      this.defeatDelayTimer -= dt;
      if (this.defeatDelayTimer <= 0) {
        this.finishRun('defeat');
      }
      return;
    }

    this.elapsedTime += dt;

    // Keyboard camera yaw fallback (ArrowLeft / ArrowRight)
    const turnSpeed = this.mouseRightHeld ? 1.55 : 2.2;
    if (this.keysHeld.has('ArrowLeft')) this.camYaw += turnSpeed * dt;
    if (this.keysHeld.has('ArrowRight')) this.camYaw -= turnSpeed * dt;

    // Combo decay
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    // Regenerating Gears-style health after 4.2s out of fire (faster behind cover!)
    this.timeSinceHurt += dt;
    if (this.health < this.maxHealth && this.timeSinceHurt > (this.coverAttach ? 2.8 : 4.2)) {
      this.health = Math.min(this.maxHealth, this.health + (this.coverAttach ? 24 : 16) * dt);
    }

    // Cooldowns & input buffer
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.peekHoldTimer = Math.max(0, this.peekHoldTimer - dt);
    this.weaponRecoil = damp(this.weaponRecoil, 0, 14, dt);
    this.crosshairSpread = damp(this.crosshairSpread, 0, 10, dt);

    if (this.muzzleFlashTimer > 0 && this.playerRig) {
      this.muzzleFlashTimer -= dt;
      this.playerRig.muzzleFlash.visible = this.muzzleFlashTimer > 0;
    }

    if (this.dodgeBufferTimer > 0) {
      this.dodgeBufferTimer -= dt;
      if (this.dodgeCooldown <= 0 && this.stance !== 'rolling' && this.stance !== 'mantling') {
        this.dodgeBufferTimer = 0;
        this.requestDodgeRoll();
      }
    }

    // Active Reload progression
    this.updateActiveReload(dt);

    // Player locomotion (mantle, roll, cover, or free movement)
    this.updatePlayerMovement(dt);

    // Weapon fire
    const spec = WEAPONS[this.weaponId];
    const fireHeld = this.mouseLeftHeld || this.touchFireHeld || this.keysHeld.has('KeyF');
    const wantsFire = spec.automatic ? fireHeld : this.mouseLeftJustPressed;
    this.mouseLeftJustPressed = false;

    if (wantsFire && this.stance !== 'rolling' && this.stance !== 'mantling') {
      this.tryFireWeapon();
    }

    // Wave spawning & Enemy AI
    this.updateWaveSpawner(dt);
    this.updateEnemies(dt);
    this.updateProjectiles(dt);
  }

  private updateActiveReload(dt: number): void {
    if (this.activeReload.resultFlashTimer > 0) {
      this.activeReload.resultFlashTimer = Math.max(0, this.activeReload.resultFlashTimer - dt);
      if (this.activeReload.resultFlashTimer === 0 && !this.activeReload.active) {
        this.activeReload.result = 'none';
      }
    }
    if (!this.activeReload.active) return;

    if (this.activeReload.jamTimer > 0) {
      this.activeReload.jamTimer -= dt;
      return;
    }

    const spec = WEAPONS[this.weaponId];
    this.activeReload.progress += dt / spec.reloadDuration;
    if (this.activeReload.progress >= 1) {
      this.ammoByWeapon[this.weaponId] = spec.magSize;
      this.activeReload.active = false;
      this.activeReload.progress = 0;
      this.sound.playActiveReload('good');
    }
  }

  private updatePlayerMovement(dt: number): void {
    const rig = this.playerRig;
    if (!rig) return;

    const intent = this.getMoveIntent();
    let speedMoved = 0;

    if (this.stance === 'mantling') {
      this.mantleTimer -= dt;
      const t = clamp(1 - this.mantleTimer / MANTLE_DURATION, 0, 1);
      const ease = t * t * (3 - 2 * t);
      this.playerX = THREE.MathUtils.lerp(this.mantleStartX, this.mantleTargetX, ease);
      this.playerZ = THREE.MathUtils.lerp(this.mantleStartZ, this.mantleTargetZ, ease);
      const groundY = getTerrainHeight(this.playerX, this.playerZ);
      const arcY = groundY + Math.sin(t * Math.PI) * 1.15;
      rig.root.position.set(this.playerX, arcY, this.playerZ);
      rig.rollPivot.rotation.x = -Math.sin(t * Math.PI) * 0.55;
      rig.setAnimState('Run', 1.2, 0.12);
      rig.mixer.update(dt);
      document.body.dataset.anim = rig.currentAnim;
      if (this.mantleTimer <= 0) {
        const res = resolveCircleObstacles(this.playerX, this.playerZ, PLAYER_RADIUS, LEVEL_COVER, ARENA_BOUNDS);
        this.playerX = res.x;
        this.playerZ = res.z;
        this.stance = 'standing';
        rig.root.position.y = getTerrainHeight(this.playerX, this.playerZ);
        rig.rollPivot.rotation.x = 0;
      }
      return;
    }

    if (this.stance === 'rolling') {
      this.dodgeTimer -= dt;
      const normT = clamp(1 - this.dodgeTimer / DODGE_DURATION, 0, 1);
      const rollSpeed = computeDodgeSpeedCurve(normT, 14.2);
      const nx = this.playerX + this.dodgeDirX * rollSpeed * dt;
      const nz = this.playerZ + this.dodgeDirZ * rollSpeed * dt;
      const resolved = resolveCircleObstacles(nx, nz, PLAYER_RADIUS, LEVEL_COVER, ARENA_BOUNDS);
      this.playerX = resolved.x;
      this.playerZ = resolved.z;

      const groundY = getTerrainHeight(this.playerX, this.playerZ);
      // Full 360° tucked combat roll around local X axis
      rig.rollPivot.rotation.x = -normT * Math.PI * 2;
      rig.rollPivot.position.y = 0.65 + Math.sin(normT * Math.PI) * 0.25;
      rig.root.position.set(this.playerX, groundY, this.playerZ);
      rig.root.rotation.y = this.playerYaw;
      rig.setAnimState('Run', 1.35, 0.1);
      rig.mixer.update(dt);
      document.body.dataset.anim = rig.currentAnim;

      if (this.dodgeTimer <= 0) {
        this.stance = 'standing';
        rig.rollPivot.rotation.x = 0;
        rig.rollPivot.position.y = 0.9;
      }
      return;
    }

    // Reset roll pivot smoothly
    rig.rollPivot.rotation.x = damp(rig.rollPivot.rotation.x, 0, 16, dt);
    rig.rollPivot.position.y = damp(rig.rollPivot.position.y, 0.9, 14, dt);

    let isAds = this.mouseRightHeld || this.touchAdsHeld;
    let isRoadie = false;

    if (this.coverAttach) {
      const attach = this.coverAttach;
      const cover = LEVEL_COVER.find((c) => c.id === attach.coverId);
      const isPeeking = this.mouseRightHeld || this.touchAdsHeld || this.peekHoldTimer > 0;
      const awayDot = intent.moveX * attach.normalX + intent.moveZ * attach.normalZ;

      // Pull away from cover cleanly if holding opposite movement strongly without ADS
      if (!cover || (awayDot > 0.68 && !isPeeking)) {
        this.coverAttach = null;
        this.stance = 'standing';
      } else {
        this.stance = isPeeking ? 'peeking' : 'cover';

        // Slide cleanly along cover tangent
        const alongDot = intent.moveX * attach.tangentX + intent.moveZ * attach.tangentZ;
        let currentAttach = attach;
        if (Math.abs(alongDot) > 0.08 && !isPeeking) {
          const slideSpeed = 4.2;
          currentAttach = slideAlongCover(attach, cover, alongDot * slideSpeed * dt);
          this.coverAttach = currentAttach;
          speedMoved = Math.abs(alongDot) * slideSpeed;
        }

        if (this.coverSnapLerp > 0) {
          this.coverSnapLerp = Math.max(0, this.coverSnapLerp - dt);
        }
        this.playerX = damp(this.playerX, currentAttach.x, 18, dt);
        this.playerZ = damp(this.playerZ, currentAttach.z, 18, dt);

        // Face aim direction when peeking, or face along/against cover wall when crouched
        const targetYaw = isPeeking
          ? this.camYaw
          : Math.atan2(-currentAttach.normalX, -currentAttach.normalZ) + Math.PI;
        this.playerYaw += angleDiff(this.playerYaw, targetYaw) * (1 - Math.exp(-15 * dt));

        // Tuck down low behind cover barrier; pop up cleanly when peeking/firing
        const targetCrouchDrop = isPeeking ? -0.9 : -1.24;
        const targetCrouchLean = isPeeking ? this.camPitch * 0.25 : 0.24;
        rig.crouchPivot.position.y = damp(rig.crouchPivot.position.y, targetCrouchDrop, 16, dt);
        rig.crouchPivot.rotation.x = damp(rig.crouchPivot.rotation.x, targetCrouchLean, 14, dt);
      }
    }

    if (!this.coverAttach) {
      // Standing or Roadie Run sprinting
      isAds = this.mouseRightHeld || this.touchAdsHeld;
      const fireHeld = this.mouseLeftHeld || this.touchFireHeld;
      isRoadie =
        (this.keysHeld.has('ShiftLeft') || this.touchMoveForward > 0.88) &&
        !isAds &&
        !fireHeld &&
        intent.forwardRaw > 0.2;
      this.stance = isRoadie ? 'sprinting' : 'standing';

      const moveSpeed = isAds ? 3.5 : isRoadie ? 9.6 : 6.2;
      const dx = intent.moveX * moveSpeed * dt;
      const dz = intent.moveZ * moveSpeed * dt;
      if (Math.hypot(dx, dz) > 1e-5) {
        const res = resolveCircleObstacles(
          this.playerX + dx,
          this.playerZ + dz,
          PLAYER_RADIUS,
          LEVEL_COVER,
          ARENA_BOUNDS,
        );
        speedMoved = Math.hypot(res.x - this.playerX, res.z - this.playerZ) / Math.max(0.001, dt);
        this.playerX = res.x;
        this.playerZ = res.z;
      }

      // Face camera aim when shooting/ADS or standing; lean into sprint when Roadie Running
      const targetYaw =
        isRoadie && Math.hypot(intent.moveX, intent.moveZ) > 0.1
          ? Math.atan2(-intent.moveX, -intent.moveZ)
          : this.camYaw;
      this.playerYaw += angleDiff(this.playerYaw, targetYaw) * (1 - Math.exp(-14 * dt));

      const targetCrouchDrop = isRoadie ? -1.04 : -0.9;
      const targetLean = isRoadie ? -0.22 : this.camPitch * 0.18;
      rig.crouchPivot.position.y = damp(rig.crouchPivot.position.y, targetCrouchDrop, 14, dt);
      rig.crouchPivot.rotation.x = damp(rig.crouchPivot.rotation.x, targetLean, 14, dt);
    }

    // Track walkCycle for subtle Roadie Run camera bob
    if (speedMoved > 0.25) {
      this.walkCycle += speedMoved * dt * 2.1;
    }

    // Drive Soldier.glb THREE.AnimationMixer: 'Idle' by default, smooth crossfade to 'Run' on WASD / stick movement
    const loco = chooseLocomotionClip(speedMoved, isRoadie, isAds, this.coverAttach !== null);
    rig.setAnimState(loco.clip, loco.timeScale, 0.22);
    rig.mixer.update(dt);
    if (document.body.dataset.anim !== rig.currentAnim) {
      document.body.dataset.anim = rig.currentAnim;
    }

    // Weapon recoil recovery
    rig.weaponPivot.position.z = -0.24 + this.weaponRecoil * 1.4;
    rig.weaponPivot.rotation.x = this.weaponRecoil * 2.4;

    const groundY = getTerrainHeight(this.playerX, this.playerZ);
    rig.root.position.set(this.playerX, groundY, this.playerZ);
    rig.root.rotation.y = this.playerYaw;
  }

  private tryFireWeapon(): void {
    if (!this.playerRig || this.fireCooldown > 0 || this.activeReload.active) return;
    const spec = WEAPONS[this.weaponId];
    const ammo = this.ammoByWeapon[this.weaponId];

    if (ammo <= 0) {
      this.beginReload();
      return;
    }

    // Pop up over cover when firing from cover
    if (this.coverAttach) {
      this.peekHoldTimer = 0.28;
      this.stance = 'peeking';
    }

    const isSupercharged = this.superchargedByWeapon[this.weaponId] > 0;
    this.ammoByWeapon[this.weaponId] = ammo - 1;
    if (isSupercharged) {
      this.superchargedByWeapon[this.weaponId] -= 1;
    }
    this.fireCooldown = spec.fireInterval;
    this.muzzleFlashTimer = 0.045;
    this.playerRig.muzzleFlash.visible = true;
    this.playerRig.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    this.weaponRecoil = Math.min(0.14, this.weaponRecoil + spec.recoilKick * 2.2);
    const isAdsActive = this.mouseRightHeld || this.touchAdsHeld;
    this.camPitch = clamp(this.camPitch + spec.recoilKick * (isAdsActive ? 0.55 : 0.9), -0.58, 0.42);
    this.crosshairSpread = Math.min(26, this.crosshairSpread + (spec.id === 'shotgun' ? 16 : 6.5));
    this.trauma = Math.min(0.6, this.trauma + (spec.id === 'shotgun' ? 0.28 : 0.09));

    if (spec.id === 'lancer') {
      this.sound.playLancerShot(isSupercharged);
    } else {
      this.sound.playShotgunBlast(isSupercharged);
    }

    // Compute aim target from screen center raycast
    this.camera.updateMatrixWorld();
    _raycaster.setFromCamera({ x: 0, y: 0 } as THREE.Vector2, this.camera);
    const camOrigin = _raycaster.ray.origin;
    const camDir = _raycaster.ray.direction;

    // Default aim point far downrange along crosshair
    const aimPoint = _vecA.copy(camOrigin).addScaledVector(camDir, spec.range);

    // Muzzle world origin
    this.playerRig.root.updateMatrixWorld(true);
    const muzzleOrigin = this.playerRig.muzzlePoint.getWorldPosition(_vecB);
    const baseDir = _vecC.copy(aimPoint).sub(muzzleOrigin).normalize();

    const spread = isAdsActive ? spec.spreadAds : spec.spreadHip;
    let landedHit = false;
    let landedCrit = false;

    for (let p = 0; p < spec.pellets; p++) {
      // Apply angular spread
      const dx = baseDir.x + (Math.random() - 0.5) * spread * 2;
      const dy = baseDir.y + (Math.random() - 0.5) * spread * 1.8;
      const dz = baseDir.z + (Math.random() - 0.5) * spread * 2;
      const len = Math.hypot(dx, dy, dz) || 1;
      const rx = dx / len;
      const ry = dy / len;
      const rz = dz / len;

      let bestDist = spec.range;
      let hitEnemy: EnemyEntity | null = null;
      let hitHead = false;
      let hitCover = false;

      // 1. Test against cover boxes
      for (let cIdx = 0; cIdx < LEVEL_COVER.length; cIdx++) {
        const box = LEVEL_COVER[cIdx];
        // Ignore the low cover the player is actively peeking over
        if (this.coverAttach && box.id === this.coverAttach.coverId && box.kind === 'low') continue;
        const t = this.rayIntersectCoverBox(muzzleOrigin.x, muzzleOrigin.y, muzzleOrigin.z, rx, ry, rz, box);
        if (t !== null && t > 0.1 && t < bestDist) {
          bestDist = t;
          hitCover = true;
        }
      }

      // 2. Test against ground plane (y=0)
      if (ry < -0.01) {
        const gt = -muzzleOrigin.y / ry;
        if (gt > 0.2 && gt < bestDist) {
          bestDist = gt;
          hitCover = true;
        }
      }

      // 3. Test against live enemies (head sphere first, then body cylinder — offset by terrain height)
      for (let eIdx = 0; eIdx < this.enemies.length; eIdx++) {
        const e = this.enemies[eIdx];
        if (e.state === 'ko') continue;
        const eGroundY = getTerrainHeight(e.x, e.z);

        // Head sphere hit test
        const headT = this.raySphereDist(
          muzzleOrigin.x,
          muzzleOrigin.y,
          muzzleOrigin.z,
          rx,
          ry,
          rz,
          e.x,
          eGroundY + e.rig.headY,
          e.z,
          e.rig.headRadius * 1.25,
        );
        if (headT !== null && headT < bestDist) {
          bestDist = headT;
          hitEnemy = e;
          hitHead = true;
          hitCover = false;
          continue;
        }

        // Body center sphere/capsule approximation
        const bodyMidY = eGroundY + e.rig.bodyHeight * 0.48;
        const bodyT = this.raySphereDist(
          muzzleOrigin.x,
          muzzleOrigin.y,
          muzzleOrigin.z,
          rx,
          ry,
          rz,
          e.x,
          bodyMidY,
          e.z,
          e.rig.bodyRadius * 1.15,
        );
        if (bodyT !== null && bodyT < bestDist) {
          bestDist = bodyT;
          hitEnemy = e;
          hitHead = false;
          hitCover = false;
        }
      }

      const endX = muzzleOrigin.x + rx * bestDist;
      const endY = muzzleOrigin.y + ry * bestDist;
      const endZ = muzzleOrigin.z + rz * bestDist;

      this.spawnTracer(
        muzzleOrigin.x,
        muzzleOrigin.y,
        muzzleOrigin.z,
        endX,
        endY,
        endZ,
        isSupercharged ? 0x62e8ff : 0xffd27a,
      );

      if (hitEnemy) {
        const dmg = computeShotDamage(spec.damage, isSupercharged, hitHead);
        this.damageEnemy(hitEnemy, dmg, hitHead, rx, rz, spec.hitstop);
        landedHit = true;
        if (hitHead) landedCrit = true;
        this.spawnSparks(endX, endY, endZ, hitHead ? 9 : 5, 0.95, 0.22, 0.14);
      } else if (hitCover) {
        this.spawnSparks(endX, endY, endZ, 4, 0.95, 0.82, 0.5);
      }
    }

    if (landedHit) {
      this.hitMarkerTimer = 0.16;
      this.hitMarkerCrit = landedCrit;
      this.sound.playHitConfirm(landedCrit);
    }

    // Auto-start reload when mag empties
    if (this.ammoByWeapon[this.weaponId] === 0) {
      this.beginReload();
    }
  }

  private raySphereDist(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    cx: number,
    cy: number,
    cz: number,
    r: number,
  ): number | null {
    const lx = ox - cx;
    const ly = oy - cy;
    const lz = oz - cz;
    const b = lx * dx + ly * dy + lz * dz;
    const c = lx * lx + ly * ly + lz * lz - r * r;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    return t > 0.1 ? t : null;
  }

  private rayIntersectCoverBox(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    box: CoverBox,
  ): number | null {
    const boxGroundY = getTerrainHeight(box.x, box.z);
    const minX = box.x - box.width * 0.5;
    const maxX = box.x + box.width * 0.5;
    const minY = boxGroundY;
    const maxY = boxGroundY + box.height;
    const minZ = box.z - box.depth * 0.5;
    const maxZ = box.z + box.depth * 0.5;

    let tMin = 0;
    let tMax = 1000;
    const slab = (o: number, d: number, bMin: number, bMax: number): boolean => {
      if (Math.abs(d) < 1e-8) return o >= bMin && o <= bMax;
      let t1 = (bMin - o) / d;
      let t2 = (bMax - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      return tMin <= tMax;
    };

    if (!slab(ox, dx, minX, maxX)) return null;
    if (!slab(oy, dy, minY, maxY)) return null;
    if (!slab(oz, dz, minZ, maxZ)) return null;
    return tMin > 0 ? tMin : null;
  }

  private damageEnemy(
    enemy: EnemyEntity,
    dmg: number,
    isHeadshot: boolean,
    dirX: number,
    dirZ: number,
    hitstopDuration: number,
  ): void {
    if (enemy.state === 'ko') return;
    enemy.hp -= dmg;
    enemy.hitFlashTimer = 0.055;
    for (let i = 0; i < enemy.rig.hitFlashMeshes.length; i++) {
      enemy.rig.hitFlashMeshes[i].material = this.hitFlashMat;
    }

    // Subtle directional stagger impulse
    const push = enemy.archetype === 'boomer' ? 0.12 : 0.32;
    const pushed = resolveCircleObstacles(
      enemy.x + dirX * push,
      enemy.z + dirZ * push,
      enemy.rig.bodyRadius,
      LEVEL_COVER,
      ARENA_BOUNDS,
    );
    enemy.x = pushed.x;
    enemy.z = pushed.z;

    if (enemy.hp <= 0) {
      enemy.state = 'ko';
      enemy.koTimer = 0.55;
      enemy.koFallDirX = dirX;
      enemy.koFallDirZ = dirZ;
      enemy.hasToken = false;
      enemy.rig.telegraphOrb.visible = false;
      enemy.rig.setAnimState('Death', 1.35);
      if (enemy.mortarRing) {
        this.scene.remove(enemy.mortarRing);
        enemy.mortarRing = null;
      }

      this.kills += 1;
      if (isHeadshot) this.headshots += 1;
      this.combo += 1;
      this.comboTimer = 4.5;
      this.score += computeKillScore(enemy.archetype, isHeadshot, this.combo);
      if (this.score > this.bestScore) {
        this.bestScore = this.score;
        try {
          window.localStorage.setItem(BEST_SCORE_KEY, String(this.bestScore));
        } catch {
          // Ignore storage error
        }
      }

      this.hitstopTimer = Math.max(this.hitstopTimer, enemy.archetype === 'boomer' ? 0.07 : hitstopDuration);
      this.trauma = Math.min(0.75, this.trauma + (enemy.archetype === 'boomer' ? 0.42 : 0.18));
      this.sound.playEnemyDeath(enemy.archetype === 'boomer');
      this.spawnSparks(
        enemy.x,
        enemy.rig.bodyHeight * 0.6,
        enemy.z,
        enemy.archetype === 'boomer' ? 24 : 15,
        0.95,
        0.24,
        0.12,
      );
    }
  }

  private updateWaveSpawner(dt: number): void {
    const waveDef = WAVES[this.waveIndex];
    const aliveCount = this.enemies.filter((e) => e.state !== 'ko').length;

    if (this.waveSpawnQueue.length > 0 && aliveCount < waveDef.maxConcurrent) {
      this.waveSpawnTimer -= dt;
      if (this.waveSpawnTimer <= 0) {
        const nextType = this.waveSpawnQueue.shift()!;
        this.spawnEnemy(nextType);
        this.waveSpawnTimer = waveDef.spawnInterval;
      }
    } else if (this.waveSpawnQueue.length === 0 && aliveCount === 0) {
      // Wave cleared!
      if (this.waveIndex + 1 < WAVES.length) {
        this.score += 250 * (this.waveIndex + 1);
        this.health = Math.min(this.maxHealth, this.health + 35);
        this.startWave(this.waveIndex + 1);
      } else {
        this.score += 1000;
        this.finishRun('victory');
      }
    }
  }

  private spawnEnemy(archetype: EnemyArchetype): void {
    if (!this.glbAssets) return;
    // Pick a fissure farthest from player for fair sightline entry
    const candidateFissures = SPAWN_FISSURES.filter((f) => Math.hypot(f.x - this.playerX, f.z - this.playerZ) > 10);
    const pool = candidateFissures.length > 0 ? candidateFissures : SPAWN_FISSURES;
    const fissure = pool[this.nextEnemyId % pool.length];

    const rig = buildEnemyRig(archetype, this.glbAssets, this.charMats, !this.isSoftwareGl);
    const spawnX = fissure.x + (Math.random() - 0.5) * 1.4;
    const spawnZ = fissure.z + (Math.random() - 0.5) * 1.4;
    const spawnY = getTerrainHeight(spawnX, spawnZ);
    rig.root.position.set(spawnX, spawnY, spawnZ);
    rig.setAnimState('Run', archetype === 'stalker' ? 1.25 : 1.0);
    this.scene.add(rig.root);

    // Difficulty scales subtly with wave index
    const waveScale = 1 + this.waveIndex * 0.08;
    const maxHp =
      archetype === 'boomer'
        ? Math.round(320 * waveScale)
        : archetype === 'stalker'
          ? Math.round(78 * waveScale)
          : Math.round(108 * waveScale);
    const speed = archetype === 'stalker' ? 6.6 : archetype === 'boomer' ? 2.5 : 3.85;

    // Drones pick a cover wall between spawn & player
    let targetCover: CoverBox | null = null;
    if (archetype === 'drone') {
      const lowCovers = LEVEL_COVER.filter((c) => c.kind === 'low' && c.z < 10 && c.z > -18);
      targetCover = lowCovers[this.nextEnemyId % lowCovers.length] ?? null;
    }

    this.enemies.push({
      id: this.nextEnemyId++,
      archetype,
      rig,
      x: spawnX,
      z: spawnZ,
      vx: 0,
      vz: 0,
      yaw: Math.PI,
      hp: maxHp,
      maxHp,
      speed,
      state: 'advance',
      stateTimer: 0,
      cooldownTimer: 1.0 + Math.random() * 0.8,
      walkCycle: 0,
      hitFlashTimer: 0,
      koTimer: 0,
      koFallDirX: 0,
      koFallDirZ: 1,
      targetCover,
      hasToken: false,
      burstRemaining: 0,
      lungeDirX: 0,
      lungeDirZ: 1,
      mortarTargetX: 0,
      mortarTargetZ: 0,
      mortarRing: null,
    });

    this.spawnSparks(spawnX, spawnY + 0.4, spawnZ, 10, 1.0, 0.45, 0.14);
  }

  private updateEnemies(dt: number): void {
    const waveDef = WAVES[this.waveIndex];
    let activeTokens = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].hasToken) activeTokens++;
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];

      // Restore hit flash material
      if (e.hitFlashTimer > 0) {
        e.hitFlashTimer -= dt;
        if (e.hitFlashTimer <= 0) {
          for (let m = 0; m < e.rig.hitFlashMeshes.length; m++) {
            e.rig.hitFlashMeshes[m].material = e.rig.originalMaterials[m];
          }
        }
      }

      // KO topple transition
      if (e.state === 'ko') {
        e.koTimer -= dt;
        const progress = clamp(1 - e.koTimer / 0.55, 0, 1);
        e.rig.mixer.update(dt);
        if (e.archetype !== 'stalker') {
          e.rig.bodyGroup.rotation.x = progress * (Math.PI * 0.46);
          e.rig.bodyGroup.position.y = -progress * 0.3;
        }
        e.x += e.koFallDirX * 1.4 * dt * (1 - progress);
        e.z += e.koFallDirZ * 1.4 * dt * (1 - progress);
        e.rig.root.position.set(e.x, getTerrainHeight(e.x, e.z), e.z);
        if (e.koTimer <= 0) {
          this.scene.remove(e.rig.root);
          e.rig.dispose();
          this.enemies.splice(i, 1);
        }
        continue;
      }

      e.cooldownTimer = Math.max(0, e.cooldownTimer - dt);
      const toPlayerX = this.playerX - e.x;
      const toPlayerZ = this.playerZ - e.z;
      const distToPlayer = Math.hypot(toPlayerX, toPlayerZ) || 0.001;
      const dirToPlayerX = toPlayerX / distToPlayer;
      const dirToPlayerZ = toPlayerZ / distToPlayer;
      const yawToPlayer = Math.atan2(-dirToPlayerX, -dirToPlayerZ);

      let movedDist = 0;

      if (e.archetype === 'drone') {
        // POLICY 1: Tactical Cover Shooter — moves behind cover, peeks with crimson telegraph, fires 3-round burst
        if (e.state === 'advance') {
          let goalX = this.playerX;
          let goalZ = this.playerZ - 9;
          if (e.targetCover) {
            const side = this.playerZ > e.targetCover.z ? -1 : 1;
            goalX = e.targetCover.x;
            goalZ = e.targetCover.z + side * (e.targetCover.depth * 0.5 + 0.85);
          }
          const gx = goalX - e.x;
          const gz = goalZ - e.z;
          const gDist = Math.hypot(gx, gz);
          if (gDist > 0.75) {
            const step = Math.min(gDist, e.speed * dt);
            const res = resolveCircleObstacles(
              e.x + (gx / gDist) * step,
              e.z + (gz / gDist) * step,
              e.rig.bodyRadius,
              LEVEL_COVER,
              ARENA_BOUNDS,
            );
            movedDist = Math.hypot(res.x - e.x, res.z - e.z);
            e.x = res.x;
            e.z = res.z;
            e.yaw += angleDiff(e.yaw, Math.atan2(-gx, -gz)) * (1 - Math.exp(-10 * dt));
          } else {
            e.state = 'cover';
            e.stateTimer = 0.8 + Math.random() * 0.7;
          }
          e.rig.bodyGroup.position.y = damp(e.rig.bodyGroup.position.y, 0, 12, dt);
        } else if (e.state === 'cover') {
          e.stateTimer -= dt;
          e.yaw += angleDiff(e.yaw, yawToPlayer) * (1 - Math.exp(-10 * dt));
          e.rig.bodyGroup.position.y = damp(e.rig.bodyGroup.position.y, -0.32, 12, dt);
          if (e.stateTimer <= 0 && e.cooldownTimer <= 0 && activeTokens < waveDef.attackTokenLimit) {
            e.hasToken = true;
            activeTokens++;
            e.state = 'telegraph';
            e.stateTimer = 0.45;
            e.rig.telegraphOrb.visible = true;
          }
        } else if (e.state === 'telegraph') {
          e.stateTimer -= dt;
          e.yaw += angleDiff(e.yaw, yawToPlayer) * (1 - Math.exp(-12 * dt));
          e.rig.bodyGroup.position.y = damp(e.rig.bodyGroup.position.y, 0, 14, dt);
          const pulse = 0.85 + Math.sin(e.stateTimer * 35) * 0.35;
          e.rig.telegraphOrb.scale.setScalar(pulse);
          if (e.stateTimer <= 0) {
            e.rig.telegraphOrb.visible = false;
            e.state = 'attack';
            e.burstRemaining = 3;
            e.stateTimer = 0.02;
          }
        } else if (e.state === 'attack') {
          e.stateTimer -= dt;
          e.yaw += angleDiff(e.yaw, yawToPlayer) * (1 - Math.exp(-12 * dt));
          if (e.stateTimer <= 0) {
            this.fireEnemyBolt(e);
            e.burstRemaining -= 1;
            if (e.burstRemaining > 0) {
              e.stateTimer = 0.16;
            } else {
              e.hasToken = false;
              activeTokens--;
              e.state = 'cover';
              e.stateTimer = 1.2 + Math.random() * 0.8;
              e.cooldownTimer = 1.6;
            }
          }
        }
      } else if (e.archetype === 'stalker') {
        // POLICY 2: Flanking Rusher — weaves laterally along flanks, crouches with shriek telegraph, lunges!
        if (e.state === 'advance') {
          const strafeSign = e.id % 2 === 0 ? 1 : -1;
          const weave = Math.sin(this.elapsedTime * 2.6 + e.id) * 0.45 * strafeSign;
          const moveX = dirToPlayerX - dirToPlayerZ * weave;
          const moveZ = dirToPlayerZ + dirToPlayerX * weave;
          const mLen = Math.hypot(moveX, moveZ) || 1;
          const res = resolveCircleObstacles(
            e.x + (moveX / mLen) * e.speed * dt,
            e.z + (moveZ / mLen) * e.speed * dt,
            e.rig.bodyRadius,
            LEVEL_COVER,
            ARENA_BOUNDS,
          );
          movedDist = Math.hypot(res.x - e.x, res.z - e.z);
          e.x = res.x;
          e.z = res.z;
          e.yaw += angleDiff(e.yaw, yawToPlayer) * (1 - Math.exp(-12 * dt));
          e.rig.bodyGroup.position.y = damp(e.rig.bodyGroup.position.y, 0, 12, dt);

          if (distToPlayer < 5.6 && e.cooldownTimer <= 0) {
            e.state = 'telegraph';
            e.stateTimer = 0.45;
            e.lungeDirX = dirToPlayerX;
            e.lungeDirZ = dirToPlayerZ;
            e.rig.telegraphOrb.visible = true;
            this.sound.playStalkerShriek();
          }
        } else if (e.state === 'telegraph') {
          e.stateTimer -= dt;
          e.yaw += angleDiff(e.yaw, yawToPlayer) * (1 - Math.exp(-14 * dt));
          e.rig.bodyGroup.position.y = damp(e.rig.bodyGroup.position.y, -0.22, 16, dt);
          e.rig.telegraphOrb.scale.setScalar(1.1 + Math.sin(e.stateTimer * 40) * 0.3);
          if (e.stateTimer <= 0) {
            e.rig.telegraphOrb.visible = false;
            e.lungeDirX = dirToPlayerX;
            e.lungeDirZ = dirToPlayerZ;
            e.state = 'lunge';
            e.stateTimer = 0.34;
          }
        } else if (e.state === 'lunge') {
          e.stateTimer -= dt;
          const lungeSpeed = 14.5;
          const res = resolveCircleObstacles(
            e.x + e.lungeDirX * lungeSpeed * dt,
            e.z + e.lungeDirZ * lungeSpeed * dt,
            e.rig.bodyRadius,
            LEVEL_COVER,
            ARENA_BOUNDS,
          );
          movedDist = Math.hypot(res.x - e.x, res.z - e.z);
          e.x = res.x;
          e.z = res.z;

          if (Math.hypot(this.playerX - e.x, this.playerZ - e.z) < 1.25) {
            this.damagePlayer(18, e.x, e.z, true);
            e.state = 'recover';
            e.stateTimer = 0.7;
            e.cooldownTimer = 1.6;
          } else if (e.stateTimer <= 0) {
            e.state = 'recover';
            e.stateTimer = 0.65;
            e.cooldownTimer = 1.4;
          }
        } else {
          e.stateTimer -= dt;
          e.rig.bodyGroup.position.y = damp(e.rig.bodyGroup.position.y, 0, 10, dt);
          if (e.stateTimer <= 0) e.state = 'advance';
        }
      } else {
        // POLICY 3: Boomer Siege Heavy — methodical advance, war-horn telegraph + ground target ring, arcing explosive mortar!
        if (e.state === 'advance') {
          if (distToPlayer > 11.5) {
            const res = resolveCircleObstacles(
              e.x + dirToPlayerX * e.speed * dt,
              e.z + dirToPlayerZ * e.speed * dt,
              e.rig.bodyRadius,
              LEVEL_COVER,
              ARENA_BOUNDS,
            );
            movedDist = Math.hypot(res.x - e.x, res.z - e.z);
            e.x = res.x;
            e.z = res.z;
          }
          e.yaw += angleDiff(e.yaw, yawToPlayer) * (1 - Math.exp(-6 * dt));

          if (e.cooldownTimer <= 0 && distToPlayer < 26 && activeTokens < waveDef.attackTokenLimit) {
            e.hasToken = true;
            activeTokens++;
            e.state = 'telegraph';
            e.stateTimer = 0.78;
            e.mortarTargetX = this.playerX;
            e.mortarTargetZ = this.playerZ;
            e.rig.telegraphOrb.visible = true;
            this.sound.playBoomerTelegraph();

            // Place visible glowing ground impact warning ring flush on terrain at target!
            const ring = new THREE.Mesh(this.warningRingGeo, this.warningRingMat);
            ring.position.set(
              e.mortarTargetX,
              getTerrainHeight(e.mortarTargetX, e.mortarTargetZ) + 0.06,
              e.mortarTargetZ,
            );
            this.scene.add(ring);
            e.mortarRing = ring;
          }
        } else if (e.state === 'telegraph') {
          e.stateTimer -= dt;
          e.yaw += angleDiff(e.yaw, yawToPlayer) * (1 - Math.exp(-8 * dt));
          e.rig.telegraphOrb.scale.setScalar(1.2 + Math.sin(e.stateTimer * 30) * 0.35);
          if (e.mortarRing) {
            const s = 0.7 + (1 - e.stateTimer / 0.78) * 0.35;
            e.mortarRing.scale.set(s, s, 1);
          }
          if (e.stateTimer <= 0) {
            e.rig.telegraphOrb.visible = false;
            this.launchBoomerMortar(e);
            e.hasToken = false;
            activeTokens--;
            e.state = 'recover';
            e.stateTimer = 1.1;
            e.cooldownTimer = 3.2;
          }
        } else {
          e.stateTimer -= dt;
          e.yaw += angleDiff(e.yaw, yawToPlayer) * (1 - Math.exp(-6 * dt));
          if (e.stateTimer <= 0) e.state = 'advance';
        }
      }

      // Soft separation between enemies so they don't stack
      for (let j = i - 1; j >= 0; j--) {
        const other = this.enemies[j];
        if (other.state === 'ko') continue;
        const sx = e.x - other.x;
        const sz = e.z - other.z;
        const minD = e.rig.bodyRadius + other.rig.bodyRadius + 0.35;
        const dSq = sx * sx + sz * sz;
        if (dSq < minD * minD && dSq > 1e-5) {
          const d = Math.sqrt(dSq);
          const push = (minD - d) * 0.5;
          e.x += (sx / d) * push;
          e.z += (sz / d) * push;
          other.x -= (sx / d) * push;
          other.z -= (sz / d) * push;
        }
      }

      // Drive real GLB AnimationMixer crossfades for each enemy
      if (e.state === 'lunge' || e.state === 'attack') {
        e.rig.setAnimState('Attack', e.archetype === 'stalker' ? 1.5 : 1.0);
      } else if (movedDist > 0.004) {
        e.rig.setAnimState('Run', e.archetype === 'stalker' ? 1.35 : e.archetype === 'boomer' ? 0.85 : 1.0);
      } else if (e.state === 'cover') {
        e.rig.setAnimState('Cover', 1.0);
      } else {
        e.rig.setAnimState('Idle', 1.0);
      }
      e.rig.mixer.update(dt);

      e.rig.root.position.set(e.x, getTerrainHeight(e.x, e.z), e.z);
      e.rig.root.rotation.y = e.yaw;
    }
  }

  private fireEnemyBolt(e: EnemyEntity): void {
    e.rig.root.updateMatrixWorld(true);
    const origin = e.rig.muzzlePoint.getWorldPosition(_vecD);
    const playerGroundY = getTerrainHeight(this.playerX, this.playerZ);
    const targetY = playerGroundY + (this.stance === 'cover' ? 0.72 : 1.25);
    const dx = this.playerX - origin.x + (Math.random() - 0.5) * 0.9;
    const dy = targetY - origin.y + (Math.random() - 0.5) * 0.2;
    const dz = this.playerZ - origin.z + (Math.random() - 0.5) * 0.9;
    const len = Math.hypot(dx, dy, dz) || 1;
    const speed = 26;

    const mesh = new THREE.Mesh(this.boltGeo, this.boltMat);
    mesh.position.copy(origin);
    this.scene.add(mesh);

    this.projectiles.push({
      active: true,
      kind: 'bolt',
      x: origin.x,
      y: origin.y,
      z: origin.z,
      vx: (dx / len) * speed,
      vy: (dy / len) * speed,
      vz: (dz / len) * speed,
      targetX: this.playerX,
      targetZ: this.playerZ,
      damage: 11,
      blastRadius: 0,
      life: 2.2,
      mesh,
      ringMesh: null,
    });
    this.sound.playEnemyShot(false);
  }

  private launchBoomerMortar(e: EnemyEntity): void {
    e.rig.root.updateMatrixWorld(true);
    const origin = e.rig.muzzlePoint.getWorldPosition(_vecD);
    const flightTime = 1.05;
    const gravity = 15.0;
    const vx = (e.mortarTargetX - origin.x) / flightTime;
    const vz = (e.mortarTargetZ - origin.z) / flightTime;
    const vy = (0.15 - origin.y + 0.5 * gravity * flightTime * flightTime) / flightTime;

    const mesh = new THREE.Mesh(this.mortarGeo, this.mortarMat);
    mesh.position.copy(origin);
    this.scene.add(mesh);

    const ring = e.mortarRing;
    e.mortarRing = null;

    this.projectiles.push({
      active: true,
      kind: 'mortar',
      x: origin.x,
      y: origin.y,
      z: origin.z,
      vx,
      vy,
      vz,
      targetX: e.mortarTargetX,
      targetZ: e.mortarTargetZ,
      damage: 34,
      blastRadius: 3.3,
      life: flightTime + 0.4,
      mesh,
      ringMesh: ring,
    });
    this.sound.playEnemyShot(true);
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      const prevX = p.x;
      const prevY = p.y;
      const prevZ = p.z;

      if (p.kind === 'mortar') {
        p.vy -= 15.0 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);

      let remove = p.life <= 0;

      if (p.kind === 'bolt') {
        // Check cover wall interception
        for (let c = 0; c < LEVEL_COVER.length; c++) {
          if (segmentIntersectsCoverBox(prevX, prevY, prevZ, p.x, p.y, p.z, LEVEL_COVER[c])) {
            this.spawnSparks(p.x, p.y, p.z, 5, 1.0, 0.72, 0.35);
            if (Math.hypot(p.x - this.playerX, p.z - this.playerZ) < 4.0) {
              this.sound.playRicochet();
            }
            remove = true;
            break;
          }
        }

        // Check player hit (accounting for terrain height)
        const playerGroundY = getTerrainHeight(this.playerX, this.playerZ);
        if (!remove && p.y > playerGroundY + 0.1 && p.y < playerGroundY + 1.95) {
          const distXZ = Math.hypot(p.x - this.playerX, p.z - this.playerZ);
          if (distXZ < PLAYER_RADIUS + 0.25) {
            this.damagePlayer(p.damage, prevX, prevZ, false);
            remove = true;
          }
        }
      } else {
        // Boomer explosive mortar impact on terrain surface
        const impactY = getTerrainHeight(p.x, p.z) + 0.15;
        if (p.y <= impactY) {
          this.detonateMortar(p);
          remove = true;
        }
      }

      if (remove) {
        this.scene.remove(p.mesh);
        if (p.ringMesh) this.scene.remove(p.ringMesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private detonateMortar(p: EnemyProjectile): void {
    this.sound.playExplosion();
    this.trauma = Math.min(0.85, this.trauma + 0.55);
    this.spawnSparks(p.x, getTerrainHeight(p.x, p.z) + 0.45, p.z, 26, 1.0, 0.48, 0.12);

    const dist = Math.hypot(this.playerX - p.x, this.playerZ - p.z);
    if (dist < p.blastRadius) {
      const falloff = 1 - (dist / p.blastRadius) * 0.5;
      this.damagePlayer(Math.round(p.damage * falloff), p.x, p.z, true);
    }
  }

  private damagePlayer(amount: number, sourceX: number, sourceZ: number, bypassCover: boolean): void {
    if (this.defeatDelayTimer > 0 || this.phase !== 'playing') return;

    // Smooth Dodge Roll Invulnerability Frames!
    if (this.stance === 'rolling' && DODGE_DURATION - this.dodgeTimer <= DODGE_IFRAME_END) {
      return;
    }

    // Cover protection blocks frontal gunfire while crouched
    if (
      !bypassCover &&
      isProtectedByCover(
        this.coverAttach,
        this.stance === 'peeking',
        this.playerX,
        this.playerZ,
        sourceX,
        sourceZ,
      )
    ) {
      this.sound.playRicochet();
      return;
    }

    this.health = Math.max(0, this.health - amount);
    this.damageTaken += amount;
    this.timeSinceHurt = 0;
    this.damageFlash = Math.min(1, this.damageFlash + 0.65);
    this.trauma = Math.min(0.7, this.trauma + 0.26);
    this.sound.playPlayerHurt();

    if (this.health <= 0) {
      this.defeatDelayTimer = 0.55;
      this.trauma = 0.7;
      this.emitHud();
    }
  }

  private finishRun(outcome: GameOutcome): void {
    this.outcome = outcome;
    this.phase = 'gameover';
    document.body.dataset.state = 'gameover';
    this.keysHeld.clear();
    this.mouseLeftHeld = false;
    this.mouseRightHeld = false;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try {
        window.localStorage.setItem(BEST_SCORE_KEY, String(this.bestScore));
      } catch {
        // Ignore storage error
      }
    }
    if (outcome === 'victory') {
      this.sound.playWaveCue(true);
    }

    this.emitHud();
    this.callbacks.onRunEnd({
      outcome,
      score: this.score,
      bestScore: this.bestScore,
      waveReached: this.waveIndex + 1,
      totalWaves: WAVES.length,
      kills: this.kills,
      headshots: this.headshots,
      activeReloadSuccesses: this.activeReloadSuccesses,
      clearTime: this.elapsedTime,
      damageTaken: Math.round(this.damageTaken),
    });
  }

  private updateGameplayCamera(dt: number): void {
    const isAds = (this.mouseRightHeld || this.touchAdsHeld) && this.stance !== 'rolling' && this.stance !== 'mantling';
    const isCover = this.stance === 'cover';
    const isRoadie = this.stance === 'sprinting';
    const isRolling = this.stance === 'rolling';

    const isPortrait = this.camera.aspect < 0.95;
    const shoulderRight = isPortrait ? (isAds ? 0.52 : 0.64) : isAds ? 0.78 : 0.96;
    const camHeight = isAds ? 1.64 : isCover ? 1.38 : isRoadie ? 1.15 : isRolling ? 1.25 : 1.84;
    const camDist = isPortrait
      ? isAds
        ? 2.35
        : isCover
          ? 3.85
          : 4.35
      : isAds
        ? 2.15
        : isCover
          ? 3.45
          : isRoadie
            ? 3.05
            : 3.95;
    const baseFov = isAds ? 43 : isRoadie ? 70 : isRolling ? 68 : 62;
    const targetFov = computeAdaptiveFov(baseFov, this.camera.aspect);

    this.camFov = damp(this.camFov, targetFov, 11, dt);
    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    const cosP = Math.cos(this.camPitch);
    const sinP = Math.sin(this.camPitch);

    // Shoulder anchor above player grounded to procedural terrain
    const playerGroundY = getTerrainHeight(this.playerX, this.playerZ);
    const anchorX = this.playerX + cosY * shoulderRight;
    const anchorY = playerGroundY + camHeight;
    const anchorZ = this.playerZ - sinY * shoulderRight;

    // Desired camera behind anchor along camera pitch/yaw (kept smoothly above terrain)
    let desiredX = anchorX + sinY * cosP * camDist;
    let desiredZ = anchorZ + cosY * cosP * camDist;
    const camFloorY = getTerrainHeight(desiredX, desiredZ) + 0.55;
    let desiredY = Math.max(camFloorY, anchorY - sinP * camDist);

    // Wall pull-in raycast from shoulder anchor -> desired camera so camera never clips through pillars/walls
    _vecA.set(anchorX, anchorY, anchorZ);
    _vecB.set(desiredX - anchorX, desiredY - anchorY, desiredZ - anchorZ);
    const rayLen = _vecB.length();
    if (rayLen > 0.05) {
      _vecB.divideScalar(rayLen);
      _raycaster.set(_vecA, _vecB);
      _raycaster.far = rayLen;
      const hits = _raycaster.intersectObjects(this.arena.environmentColliders, false);
      if (hits.length > 0) {
        const pullDist = Math.max(0.65, hits[0].distance - 0.25);
        desiredX = anchorX + _vecB.x * pullDist;
        desiredZ = anchorZ + _vecB.z * pullDist;
        desiredY = Math.max(getTerrainHeight(desiredX, desiredZ) + 0.5, anchorY + _vecB.y * pullDist);
      }
    }

    // Roadie Run kinetic camera bob
    const roadieBobY = isRoadie ? Math.sin(this.walkCycle * 1.4) * 0.09 : 0;
    const roadieBobX = isRoadie ? Math.cos(this.walkCycle * 0.7) * 0.06 : 0;

    // Smooth exponential camera follow
    const camLambda = isAds ? 18 : 13;
    this.camPos.x = damp(this.camPos.x, desiredX + roadieBobX, camLambda, dt);
    this.camPos.y = damp(this.camPos.y, desiredY + roadieBobY, camLambda, dt);
    this.camPos.z = damp(this.camPos.z, desiredZ, camLambda, dt);

    // Look point far ahead downrange from shoulder anchor
    const lookDist = 28;
    const targetLookX = anchorX - sinY * cosP * lookDist;
    const targetLookY = anchorY + sinP * lookDist;
    const targetLookZ = anchorZ - cosY * cosP * lookDist;

    this.camLook.x = damp(this.camLook.x, targetLookX, 20, dt);
    this.camLook.y = damp(this.camLook.y, targetLookY, 20, dt);
    this.camLook.z = damp(this.camLook.z, targetLookZ, 20, dt);

    // Decaying trauma^2 shake
    const shake = this.trauma * this.trauma;
    const sx = (Math.random() - 0.5) * shake * 0.42;
    const sy = (Math.random() - 0.5) * shake * 0.42;

    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLook.x, this.camLook.y, this.camLook.z);
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    scale: number,
    gravity: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = maxLife;
    p.maxLife = maxLife;
    p.scale = scale;
    p.gravity = gravity;
    p.r = r;
    p.g = g;
    p.b = b;
  }

  private spawnSparks(x: number, y: number, z: number, count: number, r: number, g: number, b: number): void {
    for (let i = 0; i < count; i++) {
      this.spawnParticle(
        x,
        y,
        z,
        (Math.random() - 0.5) * 9,
        1.8 + Math.random() * 5.2,
        (Math.random() - 0.5) * 9,
        0.25 + Math.random() * 0.3,
        0.65 + Math.random() * 0.7,
        14.0,
        r,
        g,
        b,
      );
    }
  }

  private spawnDustBurst(x: number, z: number, count: number): void {
    const gy = getTerrainHeight(x, z);
    for (let i = 0; i < count; i++) {
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.6,
        gy + 0.15,
        z + (Math.random() - 0.5) * 0.6,
        (Math.random() - 0.5) * 3.8,
        0.8 + Math.random() * 1.8,
        (Math.random() - 0.5) * 3.8,
        0.38 + Math.random() * 0.25,
        1.15,
        2.5,
        0.58,
        0.55,
        0.52,
      );
    }
  }

  private updateParticles(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _mat4.makeTranslation(0, -100, 0);
        this.particleInst.setMatrixAt(i, _mat4);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;

      const s = p.scale * (p.life / p.maxLife);
      _vecA.set(p.x, p.y, p.z);
      _scale.set(s, s, s);
      _quat.identity();
      _mat4.compose(_vecA, _quat, _scale);
      this.particleInst.setMatrixAt(i, _mat4);
      _color.setRGB(p.r, p.g, p.b);
      this.particleInst.setColorAt(i, _color);
    }
    if (anyChanged) {
      this.particleInst.instanceMatrix.needsUpdate = true;
      if (this.particleInst.instanceColor) this.particleInst.instanceColor.needsUpdate = true;
    }
  }

  private spawnTracer(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    colorHex: number,
  ): void {
    const tr = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % MAX_TRACERS;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const dist = Math.max(0.1, Math.hypot(dx, dy, dz));

    tr.mesh.position.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    tr.mesh.scale.set(1, 1, dist);
    _vecA.set(bx, by, bz);
    tr.mesh.up.copy(_up);
    tr.mesh.lookAt(_vecA);
    tr.mat.color.setHex(colorHex);
    tr.mat.opacity = 0.85;
    tr.mesh.visible = true;
    tr.life = 0.075;
    tr.maxLife = 0.075;
  }

  private updateTracers(dt: number): void {
    for (let i = 0; i < MAX_TRACERS; i++) {
      const tr = this.tracers[i];
      if (tr.life <= 0) continue;
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.mesh.visible = false;
      } else {
        tr.mat.opacity = (tr.life / tr.maxLife) * 0.85;
      }
    }
  }

  private emitHud(): void {
    const waveDef = WAVES[this.waveIndex] ?? WAVES[0];
    const spec = WEAPONS[this.weaponId];
    const aliveEnemies = this.enemies.filter((e) => e.state !== 'ko').length;
    const nearSnap = !this.coverAttach
      ? findNearestCoverSnap(this.playerX, this.playerZ, LEVEL_COVER, COVER_SNAP_RANGE)
      : null;

    this.callbacks.onHudUpdate({
      phase: this.phase,
      outcome: this.outcome,
      wave: waveDef.waveNumber,
      totalWaves: WAVES.length,
      waveTitle: waveDef.title,
      waveBannerTimer: this.waveBannerTimer,
      enemiesRemaining: aliveEnemies + this.waveSpawnQueue.length,
      score: Math.round(this.score),
      bestScore: Math.round(this.bestScore),
      combo: this.combo,
      comboTimer: this.comboTimer,
      health: Math.round(this.health),
      maxHealth: this.maxHealth,
      damageFlash: this.damageFlash,
      stance: this.stance,
      canTakeCover: nearSnap !== null,
      canMantle: this.coverAttach !== null && this.coverAttach.kind === 'low',
      weaponId: this.weaponId,
      ammo: this.ammoByWeapon[this.weaponId],
      magSize: spec.magSize,
      superchargedRounds: this.superchargedByWeapon[this.weaponId],
      isAds: this.mouseRightHeld || this.touchAdsHeld,
      isPointerLocked: this.isPointerLocked,
      crosshairSpread: Math.round(this.crosshairSpread),
      hitMarkerTimer: this.hitMarkerTimer,
      hitMarkerCrit: this.hitMarkerCrit,
      activeReload: {
        active: this.activeReload.active,
        progress: this.activeReload.progress,
        perfectStart: this.activeReload.perfectStart,
        perfectEnd: this.activeReload.perfectEnd,
        goodStart: this.activeReload.goodStart,
        goodEnd: this.activeReload.goodEnd,
        result: this.activeReload.result,
        jammed: this.activeReload.jamTimer > 0,
      },
      muted: this.sound.muted,
      kills: this.kills,
      headshots: this.headshots,
      activeReloadSuccesses: this.activeReloadSuccesses,
      elapsedTime: this.elapsedTime,
      damageTaken: Math.round(this.damageTaken),
      assetsReady: this.assetsReady,
      assetsProgress: this.assetsProgress,
    });
  }

  public dispose(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('mousedown', this.onCanvasMouseDown);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu);
    this.resizeObserver?.disconnect();

    this.clearEnemiesAndProjectiles();
    if (this.playerRig) {
      this.scene.remove(this.playerRig.root);
      this.playerRig.dispose();
      this.playerRig = null;
    }
    this.arena.dispose();
    this.textures.dispose();
    this.charMats.dispose();
    this.hitFlashMat.dispose();
    this.mortarGeo.dispose();
    this.mortarMat.dispose();
    this.boltGeo.dispose();
    this.boltMat.dispose();
    this.warningRingGeo.dispose();
    this.warningRingMat.dispose();
    this.particleInst.geometry.dispose();
    (this.particleInst.material as THREE.Material).dispose();
    this.tracers.forEach((t) => t.mat.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
