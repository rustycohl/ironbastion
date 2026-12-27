import * as THREE from 'three';
import { instantiateFittedProp, type LoadedGlbBundle } from './assets';
import { LEVEL_COVER, SPAWN_FISSURES } from './levelData';
import { buildProceduralTerrain, getTerrainHeight, getTerrainNormal } from './terrain';
import type { ProceduralTextureSet } from './textures';
import type { CoverBox } from './types';

export interface ArenaBuildResult {
  environmentColliders: THREE.Object3D[];
  fissureGlows: THREE.Mesh[];
  populateGlbProps: (assets: LoadedGlbBundle) => void;
  dispose: () => void;
}

const _up = new THREE.Vector3(0, 1, 0);
const _normal = new THREE.Vector3();

/**
 * Builds the Gears-of-War military warzone arena:
 * - Smooth multi-octave procedural battlefield terrain with MeshStandardMaterial & vertex coloring
 * - Hemisphere sky/ground lighting + directional key light casting soft directional shadows
 * - All tactical cover barriers, gothic war arches, ruined mausoleums, hazard barrels,
 *   wrecked vehicles, and natural rock outcrops populated from real .glb models loaded via GLTFLoader.
 */
export function buildArenaScene(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): ArenaBuildResult {
  const disposables: Array<{ dispose: () => void }> = [];
  const environmentColliders: THREE.Object3D[] = [];
  const fissureGlows: THREE.Mesh[] = [];
  const propRoot = new THREE.Group();
  propRoot.name = 'GlbArenaProps';
  scene.add(propRoot);

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // Burnt-dusk overcast Sera atmosphere with matching exponential horizon fog
  const skyColor = new THREE.Color(0x252b36);
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2(0x272c36, 0.0135);

  // Hemisphere Lighting: cool overcast steel sky + warm scorched-earth ground bounce
  const hemi = new THREE.HemisphereLight(0x88abcf, 0x382a20, 0.96);
  hemi.position.set(0, 50, 0);
  scene.add(hemi);

  // Primary Directional Sun Key Light with soft directional shadows across the undulating terrain
  const keyLight = new THREE.DirectionalLight(0xffb270, 2.85);
  keyLight.position.set(24, 34, 18);
  keyLight.castShadow = !isSoftwareGl;
  if (!isSoftwareGl) {
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 6;
    keyLight.shadow.camera.far = 110;
    const d = 38;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.03;
    keyLight.shadow.radius = 2.5;
  }
  scene.add(keyLight);

  // Warm smoldering warzone rim backlight behind the North War Memorial Arch
  const rimLight = new THREE.DirectionalLight(0xff6b2e, 1.15);
  rimLight.position.set(-14, 16, -40);
  scene.add(rimLight);

  // Localized warm & tactical fill lights (3 unshadowed PointLights within budget)
  const northGlow = new THREE.PointLight(0xff6a26, 44, 34, 1.5);
  northGlow.position.set(0, getTerrainHeight(0, -23.5) + 4.2, -23.5);
  scene.add(northGlow);

  const westGlow = new THREE.PointLight(0xff7932, 26, 26, 1.6);
  westGlow.position.set(-15.5, getTerrainHeight(-15.5, -19) + 2.6, -19);
  scene.add(westGlow);

  const eastGlow = new THREE.PointLight(0x52adff, 18, 26, 1.7);
  eastGlow.position.set(14, getTerrainHeight(14, 11) + 4.6, 11);
  scene.add(eastGlow);

  // Smooth procedural terrain with MeshStandardMaterial (replaces flat ground/walkway cubes)
  const terrain = buildProceduralTerrain(textures);
  scene.add(terrain.mesh);
  disposables.push(terrain);

  // Smoldering ember horizon glow card behind far north gothic ruins
  const horizonCanvas = document.createElement('canvas');
  horizonCanvas.width = 256;
  horizonCanvas.height = 128;
  const hCtx = horizonCanvas.getContext('2d')!;
  const hGrad = hCtx.createRadialGradient(128, 128, 12, 128, 128, 130);
  hGrad.addColorStop(0, 'rgba(255, 118, 46, 0.65)');
  hGrad.addColorStop(0.45, 'rgba(180, 68, 34, 0.28)');
  hGrad.addColorStop(1, 'rgba(37, 43, 54, 0)');
  hCtx.fillStyle = hGrad;
  hCtx.fillRect(0, 0, 256, 128);
  const horizonTex = new THREE.CanvasTexture(horizonCanvas);
  horizonTex.colorSpace = THREE.SRGBColorSpace;
  disposables.push(horizonTex);
  const horizonMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: horizonTex,
      transparent: true,
      depthWrite: false,
      fog: false,
    }),
  );
  const horizonBackdrop = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(118, 44)), horizonMat);
  horizonBackdrop.position.set(0, 20, -60);
  scene.add(horizonBackdrop);

  // Glowing Emergence Fissures conformed to the smooth terrain slope
  const darkIronMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22262d,
      roughness: 0.4,
      metalness: 0.84,
    }),
  );
  const fissureMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffaa38,
      emissive: 0xff4c0e,
      emissiveIntensity: 3.4,
      roughness: 0.25,
    }),
  );

  const fissureRimGeo = trackGeo(new THREE.RingGeometry(1.05, 1.65, 16));
  const fissureCoreGeo = trackGeo(new THREE.CircleGeometry(1.05, 16));
  for (const f of SPAWN_FISSURES) {
    const gy = getTerrainHeight(f.x, f.z);
    getTerrainNormal(f.x, f.z, _normal);

    const fissureGroup = new THREE.Group();
    fissureGroup.position.set(f.x, gy + 0.04, f.z);
    fissureGroup.quaternion.setFromUnitVectors(_up, _normal);

    const rim = new THREE.Mesh(fissureRimGeo, darkIronMat);
    rim.rotation.x = -Math.PI / 2;
    fissureGroup.add(rim);

    const core = new THREE.Mesh(fissureCoreGeo, fissureMat);
    core.rotation.x = -Math.PI / 2;
    core.position.y = 0.012;
    fissureGroup.add(core);
    fissureGlows.push(core);

    scene.add(fissureGroup);
  }

  let propsPopulated = false;

  /**
   * Populates every tactical cover prop, War Memorial Arch, ruined perimeter mausoleum,
   * military hazard drum, and natural rock outcrop using real .glb models loaded via GLTFLoader.
   */
  const populateGlbProps = (assets: LoadedGlbBundle) => {
    if (propsPopulated) return;
    propsPopulated = true;
    const castShadow = !isSoftwareGl;

    const minFootprintTerrainY = (cx: number, cz: number, halfSpan: number): number => {
      return Math.min(
        getTerrainHeight(cx, cz),
        getTerrainHeight(cx - halfSpan, cz - halfSpan),
        getTerrainHeight(cx + halfSpan, cz - halfSpan),
        getTerrainHeight(cx - halfSpan, cz + halfSpan),
        getTerrainHeight(cx + halfSpan, cz + halfSpan),
      );
    };

    const placeCoverGlb = (c: CoverBox) => {
      const halfSpan = Math.min(2.2, Math.max(c.width, c.depth) * 0.45);
      const groundY = minFootprintTerrainY(c.x, c.z, halfSpan) - 0.08;
      // Rotate thin walls oriented north-south (depth > width) by 90 deg so the model aligns cleanly
      const rotated = c.depth > c.width * 1.4;
      const fitW = rotated ? c.depth : c.width;
      const fitD = rotated ? c.width : c.depth;

      let prop: THREE.Group;

      if (c.style === 'jersey') {
        prop = instantiateFittedProp(assets.models.wall, {
          targetWidth: fitW,
          targetHeight: c.height,
          targetDepth: Math.max(fitD, 0.95),
          castShadow,
          desaturate: 0.95,
          tintHex: 0x8a8780,
          bumpMap: textures.concreteBump,
          bumpScale: 0.09,
          roughnessFloor: 0.82,
          rotateY: rotated ? Math.PI / 2 : 0,
        });
      } else if (c.style === 'sandbag') {
        prop = instantiateFittedProp(assets.models.crateStack, {
          targetWidth: fitW,
          targetHeight: c.height,
          targetDepth: Math.max(fitD, 1.05),
          castShadow,
          desaturate: 0.35,
          tintHex: 0x8e8375,
          roughnessFloor: 0.84,
          rotateY: rotated ? Math.PI / 2 : 0,
        });
      } else if (c.style === 'plinth') {
        prop = instantiateFittedProp(assets.models.fenceWall, {
          targetWidth: fitW,
          targetHeight: c.height,
          targetDepth: Math.max(fitD, 0.92),
          castShadow,
          desaturate: 0.95,
          tintHex: 0x808387,
          bumpMap: textures.masonryBump,
          bumpScale: 0.08,
          roughnessFloor: 0.82,
          rotateY: rotated ? Math.PI / 2 : 0,
        });
      } else if (c.style === 'wreck') {
        // Charred wrecked military transport truck
        prop = instantiateFittedProp(assets.models.truckWreck, {
          targetWidth: c.width,
          targetHeight: c.height * 1.18,
          targetDepth: c.depth * 1.15,
          castShadow,
          desaturate: 0.55,
          tintHex: 0x5d564f,
          roughnessFloor: 0.68,
          metalnessAdd: 0.35,
          rotateY: 0.08,
        });
        // Smoldering ember core inside engine bay
        const ember = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.32, 1)), fissureMat);
        ember.position.set(c.width * 0.24, c.height * 0.76, 0);
        prop.add(ember);
        fissureGlows.push(ember);
      } else {
        // Tall Gothic Ruined Stone Pillar
        prop = instantiateFittedProp(assets.models.pillar, {
          targetWidth: c.width,
          targetHeight: c.height,
          targetDepth: c.depth,
          castShadow,
          desaturate: 0.92,
          tintHex: 0x85817a,
          bumpMap: textures.masonryBump,
          bumpScale: 0.09,
          roughnessFloor: 0.84,
        });
      }

      prop.position.set(c.x, groundY, c.z);
      propRoot.add(prop);

      // Register GLB cover meshes for camera wall pull-in raycasting
      prop.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          environmentColliders.push(child);
        }
      });
    };

    LEVEL_COVER.forEach(placeCoverGlb);

    // HERO LANDMARK: Shattered Gothic War Memorial Gateway at North Plaza (z = -23.5)
    const archY = minFootprintTerrainY(0, -23.5, 4.5) - 0.35;
    const northArch = instantiateFittedProp(assets.models.wallArch, {
      targetWidth: 16.4,
      targetHeight: 11.8,
      targetDepth: 3.4,
      castShadow,
      desaturate: 0.95,
      tintHex: 0x7c7974,
      bumpMap: textures.masonryBump,
      bumpScale: 0.1,
      roughnessFloor: 0.86,
    });
    northArch.position.set(0, archY, -23.5);
    propRoot.add(northArch);

    // Ornate Gothic Iron Gate Crown nestled inside the War Memorial Arch
    const gateCrown = instantiateFittedProp(assets.models.fenceGate, {
      targetWidth: 11.2,
      targetHeight: 8.8,
      targetDepth: 1.5,
      castShadow,
      desaturate: 0.95,
      tintHex: 0x62676f,
      roughnessFloor: 0.62,
      metalnessAdd: 0.32,
    });
    gateCrown.position.set(0, archY, -22.8);
    propRoot.add(gateCrown);

    // Twin Gothic War Obelisks & burning braziers flanking the Memorial Gateway
    const brazierBowlGeo = trackGeo(new THREE.CylinderGeometry(0.66, 0.38, 0.52, 10));
    const brazierFlameGeo = trackGeo(new THREE.OctahedronGeometry(0.52, 0));
    for (const bx of [-10.4, 10.4]) {
      const oy = minFootprintTerrainY(bx, -23.2, 2.2) - 0.35;
      const obelisk = instantiateFittedProp(assets.models.obelisk, {
        uniformHeight: 12.8,
        castShadow,
        desaturate: 0.95,
        tintHex: 0x7b7a76,
        bumpMap: textures.masonryBump,
        bumpScale: 0.08,
        roughnessFloor: 0.84,
      });
      obelisk.position.set(bx, oy, -23.2);
      propRoot.add(obelisk);
    }
    for (const bx of [-6.0, 6.0]) {
      const by = getTerrainHeight(bx, -21.4);
      const bowl = new THREE.Mesh(brazierBowlGeo, darkIronMat);
      bowl.position.set(bx, by + 2.8, -21.4);
      const flame = new THREE.Mesh(brazierFlameGeo, fissureMat);
      flame.position.set(bx, by + 3.4, -21.4);
      flame.scale.set(0.85, 1.45, 0.85);
      propRoot.add(bowl, flame);
      fissureGlows.push(flame);
    }

    // Ruined Gothic Mausoleums & Viaduct Arches framing the outer ash ridges (real .glb buildings!)
    const ruinBuildings: Array<{
      x: number;
      z: number;
      height: number;
      rotY: number;
      kind: 'mausoleum' | 'arch' | 'obelisk';
    }> = [
      // North dramatic cathedral skyline behind the Memorial Arch
      { x: -19, z: -38, height: 16.5, rotY: 0.24, kind: 'mausoleum' },
      { x: 19, z: -39, height: 18.2, rotY: -0.28, kind: 'mausoleum' },
      { x: 0, z: -47, height: 14.5, rotY: 0, kind: 'arch' },
      // West ruined gothic war viaduct
      { x: -30, z: -18, height: 12.6, rotY: Math.PI / 2, kind: 'mausoleum' },
      { x: -29, z: -3, height: 10.6, rotY: Math.PI / 2, kind: 'arch' },
      { x: -30, z: 12, height: 11.4, rotY: Math.PI / 2 - 0.15, kind: 'mausoleum' },
      // East shattered foundry gothic structures
      { x: 30, z: -18, height: 13.0, rotY: -Math.PI / 2, kind: 'mausoleum' },
      { x: 29, z: -3, height: 10.8, rotY: -Math.PI / 2, kind: 'arch' },
      { x: 30, z: 12, height: 11.8, rotY: -Math.PI / 2 + 0.18, kind: 'mausoleum' },
      // South-flank obelisks framing extraction rim
      { x: -17, z: 26, height: 9.8, rotY: 0.4, kind: 'obelisk' },
      { x: 17, z: 26, height: 9.8, rotY: -0.4, kind: 'obelisk' },
    ];

    for (const r of ruinBuildings) {
      // Sample lowest terrain point across the building's full footprint + sink deep into ridge slope
      const footprintSpan = r.kind === 'mausoleum' ? 5.8 : r.kind === 'arch' ? 4.4 : 2.4;
      const gy = minFootprintTerrainY(r.x, r.z, footprintSpan) - 0.9;
      const source =
        r.kind === 'mausoleum'
          ? assets.models.mausoleum
          : r.kind === 'arch'
            ? assets.models.wallArch
            : assets.models.obelisk;
      const meshGroup = instantiateFittedProp(source, {
        uniformHeight: r.height,
        castShadow: false,
        desaturate: 0.95,
        tintHex: 0x73716e,
        bumpMap: textures.masonryBump,
        bumpScale: 0.08,
        roughnessFloor: 0.88,
        rotateY: r.rotY,
      });
      meshGroup.position.set(r.x, gy, r.z);
      propRoot.add(meshGroup);
    }

    // Military Hazard Fuel Drums clustered beside key cover flanks (ExplodingBarrel.glb)
    const barrelSpots: Array<[number, number, number]> = [
      [-3.1, 12.6, 0.3],
      [3.1, 12.5, 1.2],
      [-8.8, 5.4, 2.1],
      [8.9, 5.4, 0.8],
      [-10.1, -11.5, 1.6],
      [10.2, -11.4, 2.8],
      [-2.8, -14.5, 0.4],
    ];
    for (const [bx, bz, rot] of barrelSpots) {
      const by = getTerrainHeight(bx, bz) - 0.05;
      const barrel = instantiateFittedProp(assets.models.barrel, {
        uniformHeight: 1.08,
        castShadow,
        tintHex: 0x9e958e,
        roughnessFloor: 0.58,
        rotateY: rot,
      });
      barrel.position.set(bx, by, bz);
      propRoot.add(barrel);
    }

    // Natural Sculpted Rock Outcrops along the rolling terrain perimeter & blast craters (rocks1.glb / rocks2.glb)
    const rockCount = 34;
    for (let i = 0; i < rockCount; i++) {
      const angle = (i / rockCount) * Math.PI * 2;
      const radiusX = 24.5 + (i % 3) * 2.4;
      const radiusZ = 27.5 + ((i * 2) % 3) * 2.6;
      const rx = Math.cos(angle) * radiusX;
      const rz = Math.sin(angle) * radiusZ - 2.5;
      // Leave clear south spawn vista behind camera
      if (rz > 21 && Math.abs(rx) < 9) continue;

      const ry = minFootprintTerrainY(rx, rz, 1.8) - 0.35;
      const gltf = i % 2 === 0 ? assets.models.rock1 : assets.models.rock2;
      const rock = instantiateFittedProp(gltf, {
        uniformHeight: 1.3 + (i % 4) * 0.5,
        castShadow: false,
        desaturate: 0.88,
        tintHex: 0x69645f,
        roughnessFloor: 0.92,
        rotateY: i * 1.37,
      });
      rock.position.set(rx, ry, rz);
      propRoot.add(rock);
    }
  };

  return {
    environmentColliders,
    fissureGlows,
    populateGlbProps,
    dispose: () => {
      propRoot.traverse((child) => {
        const m = child as THREE.Mesh;
        if (m.isMesh && m.material) {
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material.dispose();
        }
      });
      scene.remove(propRoot);
      disposables.forEach((d) => d.dispose());
    },
  };
}
