import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';

/**
 * Deterministic smooth value-wave terrain heightfield for the Shattered Foundry Plaza.
 * - Keeps the inner tactical plaza gently undulating (±0.22m) so cover & third-person shooting stay crisp.
 * - Sweeps smoothly upward beyond the playable perimeter into war-torn ash ridges and crater embankments
 *   so the battlefield is naturally bounded rather than sitting on a flat floating box.
 */
export function getTerrainHeight(x: number, z: number): number {
  // Subtle multi-frequency ground relief everywhere
  const gentleRoll =
    Math.sin(x * 0.095 + 0.4) * Math.cos(z * 0.085 - 0.3) * 0.16 +
    Math.sin(x * 0.21 - z * 0.17) * 0.065 +
    Math.cos(x * 0.045 + z * 0.055) * 0.09;

  // Shallow blast crater depressions placed off the center spawn sightline
  const crater1Dist = Math.hypot(x + 9.5, z + 3.0);
  const crater1 = crater1Dist < 5.5 ? -0.26 * Math.cos((crater1Dist / 5.5) * Math.PI * 0.5) ** 2 : 0;

  const crater2Dist = Math.hypot(x - 10.2, z - 1.5);
  const crater2 = crater2Dist < 5.0 ? -0.22 * Math.cos((crater2Dist / 5.0) * Math.PI * 0.5) ** 2 : 0;

  // Keep immediate spawn & center walkway smooth and walkable
  const centerDist = Math.hypot(x / 23.5, (z + 3.0) / 27.5);
  const outerBlend = THREE.MathUtils.smoothstep(centerDist, 0.96, 1.55);

  // Sculpted perimeter ash-ridge hills rising around the combat bowl
  const ridgeDetail =
    Math.sin(x * 0.075 + z * 0.06) * 2.4 +
    Math.cos(x * 0.13 - z * 0.11) * 1.35 +
    Math.sin(x * 0.032 - z * 0.04) * 3.1 +
    5.4;

  // Slightly dip south-center behind camera so camera never clips a ridge at spawn
  const southCorridorDamp =
    z > 18 && Math.abs(x) < 12 ? 1 - THREE.MathUtils.smoothstep(z, 18, 28) * 0.55 : 1;

  return gentleRoll + crater1 + crater2 + outerBlend * Math.max(0.8, ridgeDetail) * southCorridorDamp;
}

/**
 * Finite-difference surface normal for orienting ground decals & fissures flush to terrain slope.
 */
export function getTerrainNormal(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
  const eps = 0.35;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  return target.set(hL - hR, 2 * eps, hD - hU).normalize();
}

export interface ProceduralTerrainResult {
  mesh: THREE.Mesh;
  dispose: () => void;
}

/**
 * Generates a high-resolution smooth procedural battlefield terrain mesh using MeshStandardMaterial,
 * blended vertex colors (scorched plaza stone, crater earth, ash-rust ridges), and full shadow reception.
 */
export function buildProceduralTerrain(textures: ProceduralTextureSet): ProceduralTerrainResult {
  const size = 240;
  const segments = 112;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const plazaColor = new THREE.Color(0x8a8782);
  const roadColor = new THREE.Color(0x6c6f74);
  const mudColor = new THREE.Color(0x5e4d41);
  const ridgeColor = new THREE.Color(0x4b4642);
  const scorchColor = new THREE.Color(0x3a322e);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    // Paint cohesive Gears-of-War warzone terrain variation cleanly via vertex colors
    const distFromRoad = Math.abs(x);
    const roadMask =
      z > -26 && z < 21 ? 1 - THREE.MathUtils.smoothstep(distFromRoad, 2.8, 5.2) : 0;
    const ridgeMask = THREE.MathUtils.smoothstep(y, 0.45, 4.2);
    const craterMask = THREE.MathUtils.smoothstep(-y, 0.05, 0.32);
    const grain = 0.94 + Math.sin(x * 0.43 + z * 0.37) * 0.06;

    tmpColor.copy(plazaColor);
    tmpColor.lerp(roadColor, roadMask * 0.72);
    tmpColor.lerp(mudColor, Math.min(1, craterMask * 0.85 + (1 - roadMask) * 0.18));
    tmpColor.lerp(ridgeColor, ridgeMask * 0.82);

    // Subtle ember scorch around north emergence zone
    const northScorch = 1 - THREE.MathUtils.smoothstep(Math.hypot(x, z + 24.5), 1.5, 7.5);
    tmpColor.lerp(scorchColor, northScorch * 0.65);

    tmpColor.multiplyScalar(grain);
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  // Tile ground texture cleanly across the 240m terrain
  textures.groundAlbedo.repeat.set(28, 28);
  textures.groundBump.repeat.set(28, 28);

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    map: textures.groundAlbedo,
    bumpMap: textures.groundBump,
    bumpScale: 0.14,
    roughness: 0.88,
    metalness: 0.06,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'ProceduralTerrain';

  return {
    mesh,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
