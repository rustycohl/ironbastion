import type {
  ActiveReloadOutcome,
  ActiveReloadState,
  CoverAttachment,
  CoverBox,
  EnemyArchetype,
} from './types';

export interface Vec2 {
  x: number;
  z: number;
}

export interface ArenaBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const PLAYER_RADIUS = 0.52;
export const COVER_STANDOFF = 0.62;
export const COVER_SNAP_RANGE = 2.35;
export const DODGE_DURATION = 0.56;
export const DODGE_IFRAME_END = 0.4;
export const DODGE_COOLDOWN = 0.34;
export const MANTLE_DURATION = 0.38;

/**
 * Clamp a scalar into [min, max].
 */
export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Frame-rate independent exponential damping.
 */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Shortest signed angular difference from a to b in radians.
 */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Resolve circle against all cover AABBs and arena bounds.
 */
export function resolveCircleObstacles(
  x: number,
  z: number,
  radius: number,
  covers: readonly CoverBox[],
  bounds: ArenaBounds,
  ignoreCoverId?: string | null,
): Vec2 {
  let outX = clamp(x, bounds.minX + radius, bounds.maxX - radius);
  let outZ = clamp(z, bounds.minZ + radius, bounds.maxZ - radius);

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < covers.length; i++) {
      const c = covers[i];
      if (ignoreCoverId && c.id === ignoreCoverId) continue;
      const halfW = c.width * 0.5;
      const halfD = c.depth * 0.5;
      const minX = c.x - halfW;
      const maxX = c.x + halfW;
      const minZ = c.z - halfD;
      const maxZ = c.z + halfD;

      const closestX = clamp(outX, minX, maxX);
      const closestZ = clamp(outZ, minZ, maxZ);
      const dx = outX - closestX;
      const dz = outZ - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          outX += (dx / dist) * push;
          outZ += (dz / dist) * push;
        } else {
          // Center is inside the box — push out along shallowest axis
          const penLeft = Math.abs(outX - minX);
          const penRight = Math.abs(maxX - outX);
          const penTop = Math.abs(outZ - minZ);
          const penBottom = Math.abs(maxZ - outZ);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) outX = minX - radius;
          else if (minPen === penRight) outX = maxX + radius;
          else if (minPen === penTop) outZ = minZ - radius;
          else outZ = maxZ + radius;
        }
      }
    }
    outX = clamp(outX, bounds.minX + radius, bounds.maxX - radius);
    outZ = clamp(outZ, bounds.minZ + radius, bounds.maxZ - radius);
  }

  return { x: outX, z: outZ };
}

/**
 * Find the nearest valid cover face to snap onto within maxRange.
 * Evaluates all 4 sides of each cover box and picks the closest reachable face.
 */
export function findNearestCoverSnap(
  px: number,
  pz: number,
  covers: readonly CoverBox[],
  maxRange: number = COVER_SNAP_RANGE,
  standoff: number = COVER_STANDOFF,
): CoverAttachment | null {
  let best: CoverAttachment | null = null;
  let bestDistSq = maxRange * maxRange;

  for (let i = 0; i < covers.length; i++) {
    const c = covers[i];
    const halfW = c.width * 0.5;
    const halfD = c.depth * 0.5;
    const edgeMargin = 0.35;

    // 4 candidate faces: +Z (south), -Z (north), +X (east), -X (west)
    const faces = [
      {
        nx: 0,
        nz: 1,
        tx: 1,
        tz: 0,
        facePos: c.z + halfD,
        maxHalf: Math.max(0.15, halfW - edgeMargin),
        alongRaw: px - c.x,
        perpDist: pz - (c.z + halfD),
      },
      {
        nx: 0,
        nz: -1,
        tx: -1,
        tz: 0,
        facePos: c.z - halfD,
        maxHalf: Math.max(0.15, halfW - edgeMargin),
        alongRaw: -(px - c.x),
        perpDist: (c.z - halfD) - pz,
      },
      {
        nx: 1,
        nz: 0,
        tx: 0,
        tz: -1,
        facePos: c.x + halfW,
        maxHalf: Math.max(0.15, halfD - edgeMargin),
        alongRaw: -(pz - c.z),
        perpDist: px - (c.x + halfW),
      },
      {
        nx: -1,
        nz: 0,
        tx: 0,
        tz: 1,
        facePos: c.x - halfW,
        maxHalf: Math.max(0.15, halfD - edgeMargin),
        alongRaw: pz - c.z,
        perpDist: (c.x - halfW) - px,
      },
    ];

    for (let f = 0; f < faces.length; f++) {
      const face = faces[f];
      // Must be in front of this face (not behind the wall)
      if (face.perpDist < -0.15) continue;

      const clampedAlong = clamp(face.alongRaw, -face.maxHalf, face.maxHalf);
      let snapX: number;
      let snapZ: number;
      if (face.nz !== 0) {
        snapX = c.x + clampedAlong * face.tx;
        snapZ = face.facePos + face.nz * standoff;
      } else {
        snapX = face.facePos + face.nx * standoff;
        snapZ = c.z + clampedAlong * face.tz;
      }

      const dx = px - snapX;
      const dz = pz - snapZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = {
          coverId: c.id,
          normalX: face.nx,
          normalZ: face.nz,
          tangentX: face.tx,
          tangentZ: face.tz,
          offsetAlong: clampedAlong,
          maxOffset: face.maxHalf,
          x: snapX,
          z: snapZ,
          kind: c.kind,
        };
      }
    }
  }

  return best;
}

/**
 * Slide an attached player cleanly along their current cover face.
 */
export function slideAlongCover(
  attachment: CoverAttachment,
  cover: CoverBox,
  deltaAlong: number,
  standoff: number = COVER_STANDOFF,
): CoverAttachment {
  const nextOffset = clamp(attachment.offsetAlong + deltaAlong, -attachment.maxOffset, attachment.maxOffset);
  const halfW = cover.width * 0.5;
  const halfD = cover.depth * 0.5;

  let x: number;
  let z: number;
  if (attachment.normalZ !== 0) {
    x = cover.x + nextOffset * attachment.tangentX;
    z = cover.z + attachment.normalZ * (halfD + standoff);
  } else {
    x = cover.x + attachment.normalX * (halfW + standoff);
    z = cover.z + nextOffset * attachment.tangentZ;
  }

  return {
    ...attachment,
    offsetAlong: nextOffset,
    x,
    z,
  };
}

/**
 * Compute landing position on the opposite side of a low cover wall when mantling/vaulting.
 */
export function computeMantleTarget(
  attachment: CoverAttachment,
  cover: CoverBox,
  standoff: number = COVER_STANDOFF + 0.25,
): Vec2 {
  const halfW = cover.width * 0.5;
  const halfD = cover.depth * 0.5;
  if (attachment.normalZ !== 0) {
    return {
      x: cover.x + attachment.offsetAlong * attachment.tangentX,
      z: cover.z - attachment.normalZ * (halfD + standoff),
    };
  }
  return {
    x: cover.x - attachment.normalX * (halfW + standoff),
    z: cover.z + attachment.offsetAlong * attachment.tangentZ,
  };
}

/**
 * Smooth Gears-style combat roll velocity curve: fast explosive burst, smooth deceleration.
 */
export function computeDodgeSpeedCurve(normalizedT: number, peakSpeed: number = 14.5): number {
  const t = clamp(normalizedT, 0, 1);
  // Smooth fast launch + weighted slide out
  const envelope = Math.sin(t * Math.PI * 0.85) * 0.55 + (1 - t) * 0.65;
  return peakSpeed * clamp(envelope, 0.12, 1.0);
}

/**
 * Check if a 3D line segment intersects an axis-aligned cover box.
 */
export function segmentIntersectsCoverBox(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  box: CoverBox,
): boolean {
  const minX = box.x - box.width * 0.5;
  const maxX = box.x + box.width * 0.5;
  const minY = 0;
  const maxY = box.height;
  const minZ = box.z - box.depth * 0.5;
  const maxZ = box.z + box.depth * 0.5;

  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;

  let tMin = 0;
  let tMax = 1;

  const checkAxis = (origin: number, dir: number, bMin: number, bMax: number): boolean => {
    if (Math.abs(dir) < 1e-8) {
      return origin >= bMin && origin <= bMax;
    }
    let t1 = (bMin - origin) / dir;
    let t2 = (bMax - origin) / dir;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    return tMin <= tMax;
  };

  if (!checkAxis(ax, dx, minX, maxX)) return false;
  if (!checkAxis(ay, dy, minY, maxY)) return false;
  if (!checkAxis(az, dz, minZ, maxZ)) return false;
  return tMax >= 0 && tMin <= 1;
}

/**
 * Determine if a crouched player in cover is shielded from an incoming shot originating at (shooterX, shooterZ).
 */
export function isProtectedByCover(
  attachment: CoverAttachment | null,
  isPeeking: boolean,
  playerX: number,
  playerZ: number,
  shooterX: number,
  shooterZ: number,
): boolean {
  if (!attachment || isPeeking) return false;
  const toShooterX = shooterX - playerX;
  const toShooterZ = shooterZ - playerZ;
  const len = Math.hypot(toShooterX, toShooterZ);
  if (len < 1e-5) return false;
  // Cover normal points from cover wall -> player, so shots coming from the opposite side of the wall have dot < -0.25
  const dot = (toShooterX / len) * attachment.normalX + (toShooterZ / len) * attachment.normalZ;
  return dot < -0.25;
}

/**
 * Create a fresh Active Reload bar state.
 */
export function createActiveReloadState(): ActiveReloadState {
  return {
    active: false,
    progress: 0,
    attempted: false,
    perfectStart: 0.44,
    perfectEnd: 0.56,
    goodStart: 0.36,
    goodEnd: 0.66,
    jamTimer: 0,
    result: 'none',
    resultFlashTimer: 0,
  };
}

/**
 * Evaluate a player's Active Reload press against the sweet-spot windows.
 */
export function evaluateActiveReload(state: ActiveReloadState): ActiveReloadOutcome {
  if (!state.active || state.attempted) return 'none';
  if (state.progress >= state.perfectStart && state.progress <= state.perfectEnd) {
    return 'perfect';
  }
  if (state.progress >= state.goodStart && state.progress <= state.goodEnd) {
    return 'good';
  }
  return 'jam';
}

/**
 * Score awarded per kill, scaled by archetype, headshot bonus, and combo multiplier.
 */
export function computeKillScore(
  archetype: EnemyArchetype,
  isHeadshot: boolean,
  combo: number,
): number {
  const base = archetype === 'boomer' ? 350 : archetype === 'stalker' ? 175 : 120;
  const headshotBonus = isHeadshot ? 60 : 0;
  const mult = 1 + Math.min(Math.max(combo - 1, 0), 6) * 0.25;
  return Math.round((base + headshotBonus) * mult);
}

/**
 * Calculate damage with optional Active Reload supercharge and headshot multiplier.
 */
export function computeShotDamage(
  baseDamage: number,
  isSupercharged: boolean,
  isHeadshot: boolean,
): number {
  let dmg = baseDamage;
  if (isSupercharged) dmg *= 1.4;
  if (isHeadshot) dmg *= 1.75;
  return Math.round(dmg);
}

/**
 * Normalize raw virtual thumbstick displacement (dx, dy in px) into [-1, 1] move axes
 * with radial clamping and inner deadzone. Note: screen +Y is down, so forward = -dy.
 */
export function normalizeStickInput(
  dx: number,
  dy: number,
  maxRadius: number,
  deadzone: number = 0.14,
): { right: number; forward: number; magnitude: number } {
  const safeMax = Math.max(1, maxRadius);
  const rawDist = Math.hypot(dx, dy);
  const clampedNorm = clamp(rawDist / safeMax, 0, 1);
  if (clampedNorm <= deadzone) {
    return { right: 0, forward: 0, magnitude: 0 };
  }
  const scaled = (clampedNorm - deadzone) / (1 - deadzone);
  const nx = dx / rawDist;
  const ny = dy / rawDist;
  return {
    right: nx * scaled,
    forward: -ny * scaled,
    magnitude: scaled,
  };
}

/**
 * Widen vertical FOV gently on portrait viewports so third-person shoulder framing stays generous.
 */
export function computeAdaptiveFov(baseFov: number, aspect: number): number {
  if (aspect >= 1.1) return baseFov;
  const portraitBoost = clamp((1.1 - aspect) * 26, 0, 18);
  return baseFov + portraitBoost;
}

/**
 * Selects the Soldier.glb AnimationMixer clip ('Idle' by default, crossfading to 'Run' on WASD movement)
 * and timeScale for sprint/ADS cadence.
 */
export function chooseLocomotionClip(
  speedMoved: number,
  isSprinting: boolean,
  isAds: boolean,
  inCover: boolean,
): { clip: 'Idle' | 'Run'; timeScale: number } {
  if (speedMoved > 0.2) {
    if (isSprinting) return { clip: 'Run', timeScale: 1.28 };
    if (isAds || inCover) return { clip: 'Run', timeScale: 0.72 };
    return { clip: 'Run', timeScale: 1.0 };
  }
  return { clip: 'Idle', timeScale: 1.0 };
}


