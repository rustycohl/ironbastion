import * as THREE from 'three';

export interface ProceduralTextureSet {
  groundAlbedo: THREE.CanvasTexture;
  groundBump: THREE.CanvasTexture;
  concreteAlbedo: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  masonryAlbedo: THREE.CanvasTexture;
  masonryBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const rand = seededRand(4049);

  // 1. Ground: Seamless organic war-torn scorched earth, cracked asphalt, ash drifts & fine rubble
  const [gColC, gCol] = makeCanvas(512);
  const [gBmpC, gBmp] = makeCanvas(512);

  gCol.fillStyle = '#474645';
  gCol.fillRect(0, 0, 512, 512);
  gBmp.fillStyle = '#787878';
  gBmp.fillRect(0, 0, 512, 512);

  // Soft multi-scale mottled earth & ash patches wrapped seamlessly across edges
  for (let i = 0; i < 160; i++) {
    const cx = rand() * 512;
    const cy = rand() * 512;
    const radius = 22 + rand() * 68;
    const shade = 48 + Math.floor(rand() * 38);
    const warm = Math.floor(rand() * 10);
    const bmpV = 85 + Math.floor(rand() * 90);

    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + radius < 0 || px - radius > 512 || py + radius < 0 || py - radius > 512) continue;
        const grad = gCol.createRadialGradient(px, py, 2, px, py, radius);
        grad.addColorStop(0, `rgba(${shade + warm}, ${shade + 2}, ${shade}, 0.24)`);
        grad.addColorStop(1, 'rgba(60, 58, 56, 0)');
        gCol.fillStyle = grad;
        gCol.beginPath();
        gCol.arc(px, py, radius, 0, Math.PI * 2);
        gCol.fill();

        const bGrad = gBmp.createRadialGradient(px, py, 2, px, py, radius);
        bGrad.addColorStop(0, `rgba(${bmpV}, ${bmpV}, ${bmpV}, 0.22)`);
        bGrad.addColorStop(1, 'rgba(120, 120, 120, 0)');
        gBmp.fillStyle = bGrad;
        gBmp.beginPath();
        gBmp.arc(px, py, radius, 0, Math.PI * 2);
        gBmp.fill();
      }
    }
  }

  // Fine battlefield rubble pebbles, ash grit & scorched gravel
  for (let i = 0; i < 3600; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 1 + rand() * 3.8;
    const v = 36 + Math.floor(rand() * 72);
    gCol.fillStyle = `rgba(${v + 5}, ${v + 2}, ${v}, 0.34)`;
    gCol.fillRect(x, y, r, r);

    const bv = rand() > 0.48 ? 215 : 42;
    gBmp.fillStyle = `rgba(${bv},${bv},${bv},0.3)`;
    gBmp.fillRect(x, y, r, r);
  }

  // Organic blast-fracture ground fissures
  gCol.strokeStyle = 'rgba(22, 22, 25, 0.56)';
  gBmp.strokeStyle = 'rgba(24, 24, 24, 0.78)';
  gCol.lineWidth = 1.8;
  gBmp.lineWidth = 2.2;
  for (let c = 0; c < 18; c++) {
    let cx = rand() * 512;
    let cy = rand() * 512;
    gCol.beginPath();
    gBmp.beginPath();
    gCol.moveTo(cx, cy);
    gBmp.moveTo(cx, cy);
    for (let s = 0; s < 6; s++) {
      cx += (rand() - 0.5) * 44;
      cy += (rand() - 0.5) * 44;
      gCol.lineTo(cx, cy);
      gBmp.lineTo(cx, cy);
    }
    gCol.stroke();
    gBmp.stroke();
  }

  // 2. Cover Concrete: Weathered brushed barricade concrete with chipped edge wear
  const [cColC, cCol] = makeCanvas(512);
  const [cBmpC, cBmp] = makeCanvas(512);
  cCol.fillStyle = '#5c5e61';
  cCol.fillRect(0, 0, 512, 512);
  cBmp.fillStyle = '#888888';
  cBmp.fillRect(0, 0, 512, 512);

  // Horizontal formwork bands
  for (let y = 0; y < 512; y += 64) {
    cCol.fillStyle = y % 128 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.07)';
    cCol.fillRect(0, y, 512, 64);
    cCol.fillStyle = 'rgba(22,24,28,0.45)';
    cCol.fillRect(0, y, 512, 3);
    cBmp.fillStyle = '#383838';
    cBmp.fillRect(0, y, 512, 4);
  }

  // Stenciled industrial hazard band near base
  cCol.fillStyle = '#a87c2a';
  cCol.fillRect(0, 412, 512, 56);
  cCol.fillStyle = '#252629';
  for (let sx = -64; sx < 576; sx += 56) {
    cCol.beginPath();
    cCol.moveTo(sx, 412);
    cCol.lineTo(sx + 26, 412);
    cCol.lineTo(sx + 6, 468);
    cCol.lineTo(sx - 20, 468);
    cCol.closePath();
    cCol.fill();
  }

  // Bullet-scars & concrete pitting
  for (let i = 0; i < 1400; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const s = 1 + rand() * 4;
    const light = rand() > 0.5;
    cCol.fillStyle = light ? 'rgba(180,178,172,0.16)' : 'rgba(28,30,33,0.22)';
    cCol.fillRect(x, y, s, s);
    cBmp.fillStyle = light ? 'rgba(210,210,210,0.28)' : 'rgba(35,35,35,0.3)';
    cBmp.fillRect(x, y, s, s);
  }

  // 3. Gothic Ruin Stone Masonry
  const [mColC, mCol] = makeCanvas(512);
  const [mBmpC, mBmp] = makeCanvas(512);
  mCol.fillStyle = '#3f4147';
  mCol.fillRect(0, 0, 512, 512);
  mBmp.fillStyle = '#686868';
  mBmp.fillRect(0, 0, 512, 512);

  const rows = 8;
  const rowH = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 4;
    const colW = 512 / cols;
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const bx = c * colW + offset;
      const by = r * rowH;
      const v = 56 + Math.floor(rand() * 26);
      mCol.fillStyle = `rgb(${v + 4}, ${v + 2}, ${v + 1})`;
      mCol.fillRect(bx + 3, by + 3, colW - 6, rowH - 6);

      const bv = 115 + Math.floor(rand() * 65);
      mBmp.fillStyle = `rgb(${bv},${bv},${bv})`;
      mBmp.fillRect(bx + 3, by + 3, colW - 6, rowH - 6);
    }
  }
  for (let i = 0; i < 1200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    mCol.fillStyle = rand() > 0.5 ? 'rgba(20,20,22,0.25)' : 'rgba(145,140,132,0.12)';
    mCol.fillRect(x, y, 3, 3);
  }

  // 4. Soft Radial Contact Shadow
  const [sC, sCtx] = makeCanvas(128);
  const grad = sCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.32)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);

  const groundAlbedo = finalizeTexture(gColC, maxAnisotropy, true, 26, 26);
  const groundBump = finalizeTexture(gBmpC, maxAnisotropy, false, 26, 26);
  const concreteAlbedo = finalizeTexture(cColC, maxAnisotropy, true, 1, 1);
  const concreteBump = finalizeTexture(cBmpC, maxAnisotropy, false, 1, 1);
  const masonryAlbedo = finalizeTexture(mColC, maxAnisotropy, true, 2, 2);
  const masonryBump = finalizeTexture(mBmpC, maxAnisotropy, false, 2, 2);
  const contactShadow = new THREE.CanvasTexture(sC);
  contactShadow.needsUpdate = true;

  return {
    groundAlbedo,
    groundBump,
    concreteAlbedo,
    concreteBump,
    masonryAlbedo,
    masonryBump,
    contactShadow,
    dispose: () => {
      groundAlbedo.dispose();
      groundBump.dispose();
      concreteAlbedo.dispose();
      concreteBump.dispose();
      masonryAlbedo.dispose();
      masonryBump.dispose();
      contactShadow.dispose();
    },
  };
}
