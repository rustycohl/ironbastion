import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

/**
 * Verified real .glb assets hosted on https://cdn.jsdelivr.net
 * (Three.js official rigged characters + BabylonJS/Khronos gothic ruins, barricades, vehicles & props)
 */
export const GLB_ASSET_URLS = {
  // Rigged characters with real AnimationClips
  soldier: 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/Soldier.glb',
  xbot: 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/Xbot.glb',
  stalker:
    'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/RobotExpressive/RobotExpressive.glb',

  // Real sculpted gothic warzone cover, ruins, vehicles & natural rocks
  wall: 'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/villagePack/wall/wall.glb',
  wallArch: 'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/villagePack/wallArch/wallArch.glb',
  fenceWall:
    'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/graveYardPack/fenceASection1/fenceASection1.glb',
  fenceGate:
    'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/graveYardPack/fenceAGate/fenceAGate.glb',
  pillar:
    'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/graveYardPack/fenceAPillar1/fenceAPillar1.glb',
  crateStack:
    'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/villagePack/crateStack/crateStack.glb',
  mausoleum:
    'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/graveYardPack/mausoleumLarge/mausoleumLarge.glb',
  obelisk:
    'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/graveYardPack/obelisk1/obelisk1.glb',
  truckWreck:
    'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@main/Models/CesiumMilkTruck/glTF-Binary/CesiumMilkTruck.glb',
  barrel: 'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/ExplodingBarrel.glb',
  rock1: 'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/villagePack/rocks1/rocks1.glb',
  rock2: 'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/villagePack/rocks2/rocks2.glb',
} as const;

export type GlbAssetKey = keyof typeof GLB_ASSET_URLS;

export interface LoadedGlbBundle {
  models: Record<GlbAssetKey, GLTF>;
}

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();

/**
 * Loads all .glb models in parallel via GLTFLoader from https://cdn.jsdelivr.net.
 */
export async function loadAllGlbAssets(
  onProgress?: (loaded: number, total: number) => void,
): Promise<LoadedGlbBundle> {
  THREE.Cache.enabled = true;
  const loader = new GLTFLoader();
  loader.setCrossOrigin('anonymous');

  const keys = Object.keys(GLB_ASSET_URLS) as GlbAssetKey[];
  let completed = 0;

  const entries = await Promise.all(
    keys.map(async (key) => {
      const url = GLB_ASSET_URLS[key];
      const gltf = await loader.loadAsync(url);
      completed += 1;
      onProgress?.(completed, keys.length);
      return [key, gltf] as const;
    }),
  );

  const models = Object.fromEntries(entries) as Record<GlbAssetKey, GLTF>;
  return { models };
}

/**
 * Clones a skinned GLTF hierarchy safely via SkeletonUtils so each entity can drive its own AnimationMixer.
 */
export function cloneSkinnedGltf(gltf: GLTF): THREE.Object3D {
  return SkeletonUtils.clone(gltf.scene);
}

/**
 * Clones a static .glb prop, normalizes its pivot to bottom-center (0, 0, 0),
 * scales it to fit desired world dimensions, enables shadows, and optionally harmonizes PBR materials
 * into the gritty Gears-of-War military warzone palette.
 */
export function instantiateFittedProp(
  gltf: GLTF,
  options: {
    targetWidth?: number;
    targetHeight?: number;
    targetDepth?: number;
    uniformHeight?: number;
    castShadow: boolean;
    tintHex?: number;
    desaturate?: number;
    bumpMap?: THREE.Texture;
    bumpScale?: number;
    roughnessFloor?: number;
    metalnessAdd?: number;
    emissiveHex?: number;
    emissiveIntensity?: number;
    rotateY?: number;
  },
): THREE.Group {
  const wrapper = new THREE.Group();
  const clone = gltf.scene.clone(true);

  if (options.rotateY) {
    clone.rotation.y = options.rotateY;
  }

  clone.updateMatrixWorld(true);
  _box.setFromObject(clone);
  _box.getSize(_size);
  _box.getCenter(_center);

  // Guard against degenerate bounding boxes
  const sx = Math.max(0.001, _size.x);
  const sy = Math.max(0.001, _size.y);
  const sz = Math.max(0.001, _size.z);

  let scaleX = 1;
  let scaleY = 1;
  let scaleZ = 1;

  if (options.uniformHeight !== undefined) {
    const s = options.uniformHeight / sy;
    scaleX = s;
    scaleY = s;
    scaleZ = s;
  } else {
    scaleX = options.targetWidth !== undefined ? options.targetWidth / sx : 1;
    scaleY = options.targetHeight !== undefined ? options.targetHeight / sy : 1;
    scaleZ = options.targetDepth !== undefined ? options.targetDepth / sz : 1;
  }

  // Shift so bottom-center rests cleanly at (0, 0, 0) in wrapper space
  const pivot = new THREE.Group();
  clone.position.set(-_center.x, -_box.min.y, -_center.z);
  pivot.add(clone);
  pivot.scale.set(scaleX, scaleY, scaleZ);
  wrapper.add(pivot);

  const tintColor = options.tintHex !== undefined ? new THREE.Color(options.tintHex) : null;
  const emissiveColor = options.emissiveHex !== undefined ? new THREE.Color(options.emissiveHex) : null;
  const hsl = { h: 0, s: 0, l: 0 };

  wrapper.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = options.castShadow;
    mesh.receiveShadow = true;

    const applyToMat = (mat: THREE.Material): THREE.Material => {
      const m = mat.clone() as THREE.MeshStandardMaterial;
      if (m.color) {
        if (options.desaturate !== undefined && options.desaturate > 0) {
          m.color.getHSL(hsl);
          const nextSat = hsl.s * (1 - THREE.MathUtils.clamp(options.desaturate, 0, 1));
          const nextLit = THREE.MathUtils.clamp(hsl.l * 0.88, 0.22, 0.64);
          m.color.setHSL(hsl.h, nextSat, nextLit);
        }
        if (tintColor) {
          m.color.multiply(tintColor);
        }
      }
      if (options.bumpMap && !m.normalMap && !m.bumpMap) {
        m.bumpMap = options.bumpMap;
        m.bumpScale = options.bumpScale ?? 0.08;
      }
      if (options.roughnessFloor !== undefined && typeof m.roughness === 'number') {
        m.roughness = Math.max(m.roughness, options.roughnessFloor);
      }
      if (options.metalnessAdd !== undefined && typeof m.metalness === 'number') {
        m.metalness = THREE.MathUtils.clamp(m.metalness + options.metalnessAdd, 0, 0.95);
      }
      if (emissiveColor && m.emissive) {
        m.emissive.copy(emissiveColor);
        m.emissiveIntensity = options.emissiveIntensity ?? 0.5;
      }
      m.needsUpdate = true;
      return m;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(applyToMat);
    } else if (mesh.material) {
      mesh.material = applyToMat(mesh.material);
    }
  });

  return wrapper;
}
