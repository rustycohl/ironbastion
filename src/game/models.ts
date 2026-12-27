import * as THREE from 'three';
import { cloneSkinnedGltf, type LoadedGlbBundle } from './assets';
import type { EnemyArchetype } from './types';

export interface CharacterMaterialLib {
  cogArmor: THREE.MeshStandardMaterial;
  cogGlow: THREE.MeshStandardMaterial;
  gunMetal: THREE.MeshStandardMaterial;
  gunAccent: THREE.MeshStandardMaterial;
  bladeSteel: THREE.MeshStandardMaterial;
  muzzleFlash: THREE.MeshBasicMaterial;
  enemyGlow: THREE.MeshStandardMaterial;
  enemyAmberGlow: THREE.MeshStandardMaterial;
  contactShadowMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createCharacterMaterials(contactShadowTex: THREE.Texture): CharacterMaterialLib {
  const cogArmor = new THREE.MeshStandardMaterial({
    color: 0x354354,
    metalness: 0.62,
    roughness: 0.42,
  });
  const cogGlow = new THREE.MeshStandardMaterial({
    color: 0x70ecff,
    emissive: 0x1ac4ff,
    emissiveIntensity: 2.6,
    roughness: 0.18,
    metalness: 0.1,
  });
  const gunMetal = new THREE.MeshStandardMaterial({
    color: 0x22262b,
    metalness: 0.84,
    roughness: 0.3,
  });
  const gunAccent = new THREE.MeshStandardMaterial({
    color: 0x67707a,
    metalness: 0.78,
    roughness: 0.35,
  });
  const bladeSteel = new THREE.MeshStandardMaterial({
    color: 0xc8d1da,
    metalness: 0.94,
    roughness: 0.16,
  });
  const muzzleFlash = new THREE.MeshBasicMaterial({
    color: 0xffd27d,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const enemyGlow = new THREE.MeshStandardMaterial({
    color: 0xff5238,
    emissive: 0xff2612,
    emissiveIntensity: 3.0,
    roughness: 0.2,
  });
  const enemyAmberGlow = new THREE.MeshStandardMaterial({
    color: 0xffbe3d,
    emissive: 0xff7b14,
    emissiveIntensity: 2.8,
    roughness: 0.2,
  });
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });

  const all = [
    cogArmor,
    cogGlow,
    gunMetal,
    gunAccent,
    bladeSteel,
    muzzleFlash,
    enemyGlow,
    enemyAmberGlow,
    contactShadowMat,
  ];

  return {
    cogArmor,
    cogGlow,
    gunMetal,
    gunAccent,
    bladeSteel,
    muzzleFlash,
    enemyGlow,
    enemyAmberGlow,
    contactShadowMat,
    dispose: () => {
      all.forEach((m) => m.dispose());
    },
  };
}

export type PlayerAnimState = 'Idle' | 'Run' | 'Walk';

export interface PlayerRig {
  root: THREE.Group;
  rollPivot: THREE.Group;
  crouchPivot: THREE.Group;
  weaponPivot: THREE.Group;
  lancerGroup: THREE.Group;
  shotgunGroup: THREE.Group;
  muzzlePoint: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  mixer: THREE.AnimationMixer;
  currentAnim: PlayerAnimState;
  setAnimState: (next: PlayerAnimState, timeScale?: number, fadeDuration?: number) => void;
  dispose: () => void;
}

/**
 * Builds a sleek beveled non-box assault rifle silhouette via ExtrudeGeometry + CylinderGeometry barrel
 * to mount alongside the Soldier.glb hero model.
 */
function buildTacticalRifleMesh(
  mats: CharacterMaterialLib,
  castShadows: boolean,
  isShotgun: boolean,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const group = new THREE.Group();
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };

  // Sculpted side-profile silhouette extruded with crisp metallic bevels (zero BoxGeometry)
  const shape = new THREE.Shape();
  if (!isShotgun) {
    // MK-IV Lancer silhouette with stock, handguard, magazine & underbarrel saw shroud
    shape.moveTo(-0.32, -0.04);
    shape.lineTo(0.28, -0.04);
    shape.lineTo(0.36, -0.08);
    shape.lineTo(0.42, 0.02);
    shape.lineTo(0.26, 0.08);
    shape.lineTo(-0.18, 0.08);
    shape.lineTo(-0.34, 0.03);
    shape.closePath();
  } else {
    // Breacher SG-8 compact heavy shotgun receiver
    shape.moveTo(-0.28, -0.05);
    shape.lineTo(0.22, -0.04);
    shape.lineTo(0.26, 0.05);
    shape.lineTo(-0.16, 0.07);
    shape.lineTo(-0.3, 0.02);
    shape.closePath();
  }

  const extrudeGeo = track(
    new THREE.ExtrudeGeometry(shape, {
      depth: 0.075,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.012,
      bevelSegments: 2,
    }),
  );
  extrudeGeo.center();
  // Rotate so length runs along -Z (aiming forward)
  extrudeGeo.rotateY(Math.PI / 2);

  const receiver = new THREE.Mesh(extrudeGeo, mats.gunMetal);
  receiver.castShadow = castShadows;
  receiver.receiveShadow = true;
  group.add(receiver);

  const barrelGeo = track(
    new THREE.CylinderGeometry(isShotgun ? 0.028 : 0.022, isShotgun ? 0.032 : 0.026, isShotgun ? 0.46 : 0.54, 10),
  );
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, mats.gunAccent);
  barrel.position.set(0, 0.03, isShotgun ? -0.34 : -0.44);
  barrel.castShadow = castShadows;
  group.add(barrel);

  if (!isShotgun) {
    // Signature underbarrel steel chainsaw bayonet rail + glowing COG ammo strip
    const bladeGeo = track(new THREE.CylinderGeometry(0.016, 0.022, 0.36, 6));
    bladeGeo.rotateX(Math.PI / 2);
    const blade = new THREE.Mesh(bladeGeo, mats.bladeSteel);
    blade.position.set(0, -0.055, -0.36);
    blade.scale.set(0.55, 1.35, 1);
    group.add(blade);

    const glowGeo = track(new THREE.CapsuleGeometry(0.012, 0.12, 4, 6));
    glowGeo.rotateX(Math.PI / 2);
    const ammoLight = new THREE.Mesh(glowGeo, mats.cogGlow);
    ammoLight.position.set(0.048, 0.035, 0.02);
    group.add(ammoLight);
  } else {
    // Underbarrel shell tube
    const tubeGeo = track(new THREE.CylinderGeometry(0.022, 0.022, 0.38, 8));
    tubeGeo.rotateX(Math.PI / 2);
    const tube = new THREE.Mesh(tubeGeo, mats.cogArmor);
    tube.position.set(0, -0.025, -0.28);
    group.add(tube);
  }

  return group;
}

/**
 * Builds the hero COG soldier from the real Soldier.glb loaded via GLTFLoader,
 * with THREE.AnimationMixer playing 'Idle' by default and crossfading to 'Run' on WASD movement.
 */
export function buildPlayerRig(
  assets: LoadedGlbBundle,
  mats: CharacterMaterialLib,
  castShadows: boolean,
): PlayerRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  root.name = 'PlayerSoldierRoot';

  // Soft contact shadow disc grounded cleanly beneath boots
  const shadowGeo = new THREE.CircleGeometry(0.76, 20);
  disposables.push(shadowGeo);
  const shadowDisc = new THREE.Mesh(shadowGeo, mats.contactShadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.025;
  root.add(shadowDisc);

  // Roll pivot around center of mass for 360° Gears combat dodge rolls
  const rollPivot = new THREE.Group();
  rollPivot.position.y = 0.9;
  root.add(rollPivot);

  const crouchPivot = new THREE.Group();
  crouchPivot.position.y = -0.9;
  rollPivot.add(crouchPivot);

  // Instantiate real Soldier.glb (Vanguard armored trooper)
  const soldierModel = cloneSkinnedGltf(assets.models.soldier);
  soldierModel.scale.setScalar(1.06);
  // Soldier.glb natively faces -Z in Three.js, matching our engine's -Z forward convention
  soldierModel.rotation.y = 0;

  soldierModel.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadows;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;

    const enhanceMat = (orig: THREE.Material): THREE.Material => {
      const m = orig.clone() as THREE.MeshStandardMaterial;
      disposables.push(m);
      const name = (m.name || mesh.name || '').toLowerCase();
      if (name.includes('visor')) {
        // Signature Gears-of-War COG cyan glowing helmet visor
        m.color.setHex(0x62e8ff);
        m.emissive.setHex(0x16b8f5);
        m.emissiveIntensity = 1.45;
        m.roughness = 0.2;
        m.metalness = 0.5;
      } else {
        // Gritty weathered gunmetal steel-slate COG combat armor finish
        m.color.multiply(new THREE.Color(0x6b7e94));
        m.roughness = Math.min(0.68, Math.max(0.32, m.roughness ?? 0.45));
        m.metalness = Math.max(0.56, m.metalness ?? 0.48);
      }
      m.needsUpdate = true;
      return m;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(enhanceMat);
    } else if (mesh.material) {
      mesh.material = enhanceMat(mesh.material);
    }
  });

  crouchPivot.add(soldierModel);

  // Setup THREE.AnimationMixer with Idle, Run, and Walk clips from Soldier.glb
  const mixer = new THREE.AnimationMixer(soldierModel);
  const clips = assets.models.soldier.animations;
  const idleClip = THREE.AnimationClip.findByName(clips, 'Idle') ?? clips[0];
  const runClip = THREE.AnimationClip.findByName(clips, 'Run') ?? clips[1] ?? idleClip;
  const walkClip = THREE.AnimationClip.findByName(clips, 'Walk') ?? runClip;

  const actions: Record<PlayerAnimState, THREE.AnimationAction> = {
    Idle: mixer.clipAction(idleClip),
    Run: mixer.clipAction(runClip),
    Walk: mixer.clipAction(walkClip),
  };

  actions.Idle.setLoop(THREE.LoopRepeat, Infinity);
  actions.Run.setLoop(THREE.LoopRepeat, Infinity);
  actions.Walk.setLoop(THREE.LoopRepeat, Infinity);

  // Play 'Idle' animation by default
  actions.Idle.reset().setEffectiveWeight(1).play();
  let currentAnim: PlayerAnimState = 'Idle';

  const setAnimState = (next: PlayerAnimState, timeScale = 1, fadeDuration = 0.22) => {
    const nextAction = actions[next];
    if (!nextAction) return;
    nextAction.setEffectiveTimeScale(timeScale);

    if (next === currentAnim) return;
    const prevAction = actions[currentAnim];
    nextAction.enabled = true;
    nextAction.reset();
    nextAction.setEffectiveTimeScale(timeScale);
    nextAction.setEffectiveWeight(1);
    nextAction.play();
    prevAction.crossFadeTo(nextAction, fadeDuration, true);
    currentAnim = next;
  };

  // Tactical weapon pivot tucked cleanly against right forearm/shoulder carry height
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.21, 1.12, -0.24);
  crouchPivot.add(weaponPivot);

  const lancerGroup = buildTacticalRifleMesh(mats, castShadows, false, disposables);
  const shotgunGroup = buildTacticalRifleMesh(mats, castShadows, true, disposables);
  shotgunGroup.visible = false;
  weaponPivot.add(lancerGroup, shotgunGroup);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.03, -0.78);
  weaponPivot.add(muzzlePoint);

  const flashGeo = new THREE.OctahedronGeometry(0.2, 0);
  disposables.push(flashGeo);
  const muzzleFlash = new THREE.Mesh(flashGeo, mats.muzzleFlash);
  muzzleFlash.position.copy(muzzlePoint.position);
  muzzleFlash.scale.set(0.85, 0.85, 2.4);
  muzzleFlash.visible = false;
  weaponPivot.add(muzzleFlash);

  return {
    root,
    rollPivot,
    crouchPivot,
    weaponPivot,
    lancerGroup,
    shotgunGroup,
    muzzlePoint,
    muzzleFlash,
    mixer,
    get currentAnim() {
      return currentAnim;
    },
    setAnimState,
    dispose: () => {
      mixer.stopAllAction();
      disposables.forEach((d) => d.dispose());
    },
  };
}

export type EnemyAnimState = 'Idle' | 'Run' | 'Cover' | 'Attack' | 'Death';

export interface EnemyRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  muzzlePoint: THREE.Object3D;
  telegraphOrb: THREE.Mesh;
  hitFlashMeshes: THREE.Mesh[];
  originalMaterials: THREE.Material[];
  mixer: THREE.AnimationMixer;
  setAnimState: (next: EnemyAnimState, timeScale?: number) => void;
  bodyRadius: number;
  bodyHeight: number;
  headY: number;
  headRadius: number;
  dispose: () => void;
}

/**
 * Builds an animated enemy archetype from real .glb models (Xbot.glb for Drone & heavy Boomer;
 * RobotExpressive.glb for agile flanking Stalker) using SkeletonUtils.clone + independent AnimationMixer.
 */
export function buildEnemyRig(
  archetype: EnemyArchetype,
  assets: LoadedGlbBundle,
  mats: CharacterMaterialLib,
  castShadows: boolean,
): EnemyRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const hitFlashMeshes: THREE.Mesh[] = [];
  const originalMaterials: THREE.Material[] = [];

  const shadowRadius = archetype === 'boomer' ? 1.15 : archetype === 'stalker' ? 0.65 : 0.72;
  const shadowGeo = new THREE.CircleGeometry(shadowRadius, 18);
  disposables.push(shadowGeo);
  const shadowDisc = new THREE.Mesh(shadowGeo, mats.contactShadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.025;
  root.add(shadowDisc);

  const muzzlePoint = new THREE.Object3D();

  let bodyRadius = 0.56;
  let bodyHeight = 1.95;
  let headY = 1.72;
  let headRadius = 0.28;

  let model: THREE.Object3D;
  let clips: THREE.AnimationClip[];
  let idleName = 'idle';
  let runName = 'run';
  let coverName = 'sneak_pose';
  let attackName = 'run';
  let deathName = 'sad_pose';

  if (archetype === 'stalker') {
    bodyRadius = 0.52;
    bodyHeight = 1.48;
    headY = 1.24;
    headRadius = 0.28;

    const gltf = assets.models.stalker;
    model = cloneSkinnedGltf(gltf);
    clips = gltf.animations;
    // RobotExpressive is ~4.5m tall natively; scale to aggressive crouched ~1.5m stalker facing -Z
    model.scale.set(0.36, 0.34, 0.4);
    model.rotation.y = Math.PI;
    idleName = 'Idle';
    runName = 'Running';
    coverName = 'Sitting';
    attackName = 'Punch';
    deathName = 'Death';

    muzzlePoint.position.set(0, 0.95, -0.68);
  } else if (archetype === 'boomer') {
    bodyRadius = 0.88;
    bodyHeight = 2.68;
    headY = 2.38;
    headRadius = 0.36;

    const gltf = assets.models.xbot;
    model = cloneSkinnedGltf(gltf);
    clips = gltf.animations;
    // Broad imposing siege juggernaut facing -Z
    model.scale.set(1.56, 1.46, 1.56);
    model.rotation.y = Math.PI;
    idleName = 'idle';
    runName = 'walk';
    coverName = 'idle';
    attackName = 'agree';
    deathName = 'sad_pose';

    // Heavy shoulder-mounted mortar tube (CylinderGeometry + Torus muzzle ring, zero BoxGeometry)
    const cannonGeo = new THREE.CylinderGeometry(0.14, 0.18, 1.45, 12);
    cannonGeo.rotateX(Math.PI / 2);
    disposables.push(cannonGeo);
    const cannon = new THREE.Mesh(cannonGeo, mats.gunMetal);
    cannon.position.set(0.62, 1.85, -0.42);
    cannon.castShadow = castShadows;
    bodyGroup.add(cannon);

    const ringGeo = new THREE.TorusGeometry(0.16, 0.04, 8, 14);
    disposables.push(ringGeo);
    const cannonRing = new THREE.Mesh(ringGeo, mats.enemyAmberGlow);
    cannonRing.position.set(0.62, 1.85, -1.12);
    bodyGroup.add(cannonRing);

    muzzlePoint.position.set(0.62, 1.85, -1.24);
  } else {
    // Locust Drone Tactical Rifleman from Xbot.glb
    const gltf = assets.models.xbot;
    model = cloneSkinnedGltf(gltf);
    clips = gltf.animations;
    model.scale.set(1.12, 1.08, 1.12);
    model.rotation.y = Math.PI;
    idleName = 'idle';
    runName = 'run';
    coverName = 'sneak_pose';
    attackName = 'idle';
    deathName = 'sad_pose';

    const rifle = buildTacticalRifleMesh(mats, castShadows, false, disposables);
    rifle.position.set(0.32, 1.24, -0.42);
    bodyGroup.add(rifle);

    muzzlePoint.position.set(0.32, 1.26, -0.95);
  }

  // Apply menacing Gears-of-War Horde PBR palette tinting + register hit-flash meshes
  model.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadows;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;

    const tintMat = (orig: THREE.Material): THREE.Material => {
      const m = orig.clone() as THREE.MeshStandardMaterial;
      disposables.push(m);
      const n = (m.name || mesh.name || '').toLowerCase();

      if (archetype === 'drone') {
        if (n.includes('joint') || n.includes('alpha_joints')) {
          m.color.setHex(0x8a3d33);
          m.emissive.setHex(0x6b120c);
          m.emissiveIntensity = 0.7;
          m.roughness = 0.52;
        } else {
          m.color.setHex(0x3a201e);
          m.metalness = 0.62;
          m.roughness = 0.42;
        }
      } else if (archetype === 'boomer') {
        if (n.includes('joint') || n.includes('alpha_joints')) {
          m.color.setHex(0xff9a2e);
          m.emissive.setHex(0xff5a0a);
          m.emissiveIntensity = 1.65;
          m.roughness = 0.3;
        } else {
          m.color.setHex(0x241c1a);
          m.metalness = 0.76;
          m.roughness = 0.34;
        }
      } else {
        // Stalker crimson & dark iron hunter finish
        if (n.includes('black') || n.includes('grey')) {
          m.color.setHex(0x282325);
          m.metalness = 0.68;
          m.roughness = 0.42;
        } else {
          m.color.setHex(0x9e3226);
          m.emissive.setHex(0x450d08);
          m.emissiveIntensity = 0.55;
          m.metalness = 0.35;
          m.roughness = 0.5;
        }
      }

      m.needsUpdate = true;
      return m;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(tintMat);
    } else if (mesh.material) {
      const styled = tintMat(mesh.material);
      mesh.material = styled;
      hitFlashMeshes.push(mesh);
      originalMaterials.push(styled);
    }
  });

  bodyGroup.add(model);
  bodyGroup.add(muzzlePoint);

  const orbGeo = new THREE.SphereGeometry(archetype === 'boomer' ? 0.36 : 0.2, 10, 10);
  disposables.push(orbGeo);
  const telegraphOrb = new THREE.Mesh(
    orbGeo,
    archetype === 'boomer' ? mats.enemyAmberGlow : mats.enemyGlow,
  );
  telegraphOrb.position.copy(muzzlePoint.position);
  telegraphOrb.visible = false;
  bodyGroup.add(telegraphOrb);

  // Independent AnimationMixer per enemy
  const mixer = new THREE.AnimationMixer(model);
  const findClip = (name: string) =>
    THREE.AnimationClip.findByName(clips, name) ??
    clips.find((c) => c.name.toLowerCase() === name.toLowerCase()) ??
    clips[0];

  const actions: Record<EnemyAnimState, THREE.AnimationAction> = {
    Idle: mixer.clipAction(findClip(idleName)),
    Run: mixer.clipAction(findClip(runName)),
    Cover: mixer.clipAction(findClip(coverName)),
    Attack: mixer.clipAction(findClip(attackName)),
    Death: mixer.clipAction(findClip(deathName)),
  };

  actions.Death.setLoop(THREE.LoopOnce, 1);
  actions.Death.clampWhenFinished = true;

  let currentAnim: EnemyAnimState = 'Idle';
  actions.Idle.reset().play();

  const setAnimState = (next: EnemyAnimState, timeScale = 1) => {
    const nextAction = actions[next];
    if (!nextAction) return;
    nextAction.setEffectiveTimeScale(timeScale);
    if (next === currentAnim) return;

    const prevAction = actions[currentAnim];
    nextAction.enabled = true;
    nextAction.reset();
    nextAction.setEffectiveTimeScale(timeScale);
    nextAction.setEffectiveWeight(1);
    nextAction.play();
    prevAction.crossFadeTo(nextAction, next === 'Death' ? 0.12 : 0.2, true);
    currentAnim = next;
  };

  return {
    root,
    bodyGroup,
    muzzlePoint,
    telegraphOrb,
    hitFlashMeshes,
    originalMaterials,
    mixer,
    setAnimState,
    bodyRadius,
    bodyHeight,
    headY,
    headRadius,
    dispose: () => {
      mixer.stopAllAction();
      disposables.forEach((d) => d.dispose());
    },
  };
}
