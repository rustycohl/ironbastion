import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseLocomotionClip,
  computeAdaptiveFov,
  computeDodgeSpeedCurve,
  computeKillScore,
  computeMantleTarget,
  computeShotDamage,
  createActiveReloadState,
  evaluateActiveReload,
  findNearestCoverSnap,
  isProtectedByCover,
  normalizeStickInput,
  resolveCircleObstacles,
  segmentIntersectsCoverBox,
  slideAlongCover,
} from './mechanics';
import { getTerrainHeight } from './terrain';
import { ARENA_BOUNDS, LEVEL_COVER } from './levelData';

test('findNearestCoverSnap attaches player cleanly to south face of starting cover', () => {
  // Starting barrier is at x=0, z=12.6, width=4.8, depth=1.0 -> south face at z=13.1
  const snap = findNearestCoverSnap(0.4, 14.2, LEVEL_COVER);
  assert.ok(snap, 'Expected valid cover snap near start barrier');
  assert.equal(snap.coverId, 'start-center');
  assert.equal(snap.normalX, 0);
  assert.equal(snap.normalZ, 1);
  assert.ok(snap.z > 13.5 && snap.z < 13.85, `Unexpected snap Z: ${snap.z}`);
});

test('findNearestCoverSnap returns null when player is far from all cover', () => {
  const snap = findNearestCoverSnap(0, 21.5, LEVEL_COVER);
  assert.equal(snap, null);
});

test('slideAlongCover clamps player cleanly to wall half-width without overshooting', () => {
  const startCover = LEVEL_COVER.find((c) => c.id === 'start-center')!;
  const snap = findNearestCoverSnap(0, 14.2, LEVEL_COVER)!;
  const slidFarRight = slideAlongCover(snap, startCover, 12.0);
  assert.ok(slidFarRight.x <= startCover.x + startCover.width * 0.5 - 0.34);
  const slidFarLeft = slideAlongCover(snap, startCover, -12.0);
  assert.ok(slidFarLeft.x >= startCover.x - startCover.width * 0.5 + 0.34);
});

test('computeMantleTarget lands player on opposite side of low cover wall', () => {
  const startCover = LEVEL_COVER.find((c) => c.id === 'start-center')!;
  const snap = findNearestCoverSnap(0, 14.2, LEVEL_COVER)!;
  const landing = computeMantleTarget(snap, startCover);
  // South face -> landing must be north of cover wall
  assert.ok(landing.z < startCover.z - startCover.depth * 0.5, `Expected landing north of cover, got z=${landing.z}`);
});

test('isProtectedByCover blocks frontal enemy fire while crouched but exposes peeking player', () => {
  const snap = findNearestCoverSnap(0, 14.2, LEVEL_COVER)!;
  // Enemy is north at z=-5 (opposite side of south-facing cover)
  assert.equal(isProtectedByCover(snap, false, snap.x, snap.z, 0, -5), true);
  // Peeking exposes player
  assert.equal(isProtectedByCover(snap, true, snap.x, snap.z, 0, -5), false);
  // Enemy flanking from behind (south at z=20) bypasses cover
  assert.equal(isProtectedByCover(snap, false, snap.x, snap.z, 0, 20), false);
});

test('resolveCircleObstacles pushes actor out of cover box and clamps to arena bounds', () => {
  const pushed = resolveCircleObstacles(0, 12.6, 0.52, LEVEL_COVER, ARENA_BOUNDS);
  // Must not remain at center (0, 12.6) inside start-center box
  const distFromCenter = Math.hypot(pushed.x - 0, pushed.z - 12.6);
  assert.ok(distFromCenter >= 0.99, `Expected push outside cover depth/2 + radius, got ${distFromCenter}`);

  const clamped = resolveCircleObstacles(999, -999, 0.52, LEVEL_COVER, ARENA_BOUNDS);
  assert.ok(clamped.x <= ARENA_BOUNDS.maxX - 0.52);
  assert.ok(clamped.z >= ARENA_BOUNDS.minZ + 0.52);
});

test('segmentIntersectsCoverBox detects shots blocked by waist-high cover', () => {
  const startCover = LEVEL_COVER.find((c) => c.id === 'start-center')!;
  // Low shot at y=0.8 crosses z=12.6 -> blocked
  assert.equal(segmentIntersectsCoverBox(0, 0.8, 15, 0, 0.8, 8, startCover), true);
  // High shot at y=1.5 passes over height=1.18 -> clear
  assert.equal(segmentIntersectsCoverBox(0, 1.5, 15, 0, 1.5, 8, startCover), false);
});

test('evaluateActiveReload classifies perfect, good, and jam windows accurately', () => {
  const reload = createActiveReloadState();
  reload.active = true;

  reload.progress = 0.5;
  assert.equal(evaluateActiveReload(reload), 'perfect');

  reload.progress = 0.6;
  assert.equal(evaluateActiveReload(reload), 'good');

  reload.progress = 0.15;
  assert.equal(evaluateActiveReload(reload), 'jam');
});

test('dodge speed curve starts strong and tapers smoothly to recovery', () => {
  const early = computeDodgeSpeedCurve(0.15);
  const late = computeDodgeSpeedCurve(0.92);
  assert.ok(early > late, `Expected dodge speed to taper (${early} > ${late})`);
  assert.ok(late > 0);
});

test('scoring and damage scale properly for headshots, supercharge, and combos', () => {
  const normal = computeShotDamage(24, false, false);
  const superCrit = computeShotDamage(24, true, true);
  assert.equal(normal, 24);
  assert.ok(superCrit > normal * 2);

  const droneScore = computeKillScore('drone', false, 1);
  const boomerCritCombo = computeKillScore('boomer', true, 4);
  assert.equal(droneScore, 120);
  assert.ok(boomerCritCombo > 600);
});

test('normalizeStickInput applies inner deadzone, radial clamp, and inverted screen Y', () => {
  const inside = normalizeStickInput(3, -3, 50, 0.15);
  assert.equal(inside.magnitude, 0);
  assert.equal(inside.right, 0);
  assert.equal(inside.forward, 0);

  // Drag straight up on screen (dy < 0) should push forward = +1
  const fullForward = normalizeStickInput(0, -120, 50, 0.14);
  assert.equal(fullForward.right, 0);
  assert.ok(Math.abs(fullForward.forward - 1) < 1e-6);
  assert.ok(Math.abs(fullForward.magnitude - 1) < 1e-6);

  // Diagonal drag should never exceed magnitude 1
  const diag = normalizeStickInput(90, 90, 50, 0.14);
  assert.ok(Math.hypot(diag.right, diag.forward) <= 1.0001);
});

test('computeAdaptiveFov widens FOV on portrait phones and keeps landscape unchanged', () => {
  assert.equal(computeAdaptiveFov(62, 16 / 9), 62);
  const portraitFov = computeAdaptiveFov(62, 390 / 844);
  assert.ok(portraitFov > 72 && portraitFov <= 80, `Unexpected portrait FOV: ${portraitFov}`);
});

test('chooseLocomotionClip plays Idle when stationary and Run when moving with WASD', () => {
  const idle = chooseLocomotionClip(0, false, false, false);
  assert.equal(idle.clip, 'Idle');

  const run = chooseLocomotionClip(6.2, false, false, false);
  assert.equal(run.clip, 'Run');
  assert.equal(run.timeScale, 1.0);

  const sprint = chooseLocomotionClip(9.6, true, false, false);
  assert.equal(sprint.clip, 'Run');
  assert.ok(sprint.timeScale > 1.1);

  const adsMove = chooseLocomotionClip(3.5, false, true, false);
  assert.equal(adsMove.clip, 'Run');
  assert.ok(adsMove.timeScale < 1.0);
});

test('getTerrainHeight produces smooth low-relief plaza and rising outer perimeter ridges', () => {
  const spawnH = getTerrainHeight(0, 16.5);
  const nearSpawnH = getTerrainHeight(0.25, 16.5);
  assert.ok(Number.isFinite(spawnH));
  assert.ok(Math.abs(spawnH) < 0.6, `Expected gentle plaza height near spawn, got ${spawnH}`);
  assert.ok(Math.abs(spawnH - nearSpawnH) < 0.15, 'Expected smooth continuous heightfield slope');

  const outerRidgeH = getTerrainHeight(48, -32);
  assert.ok(outerRidgeH > 1.5, `Expected rising outer perimeter ridge height, got ${outerRidgeH}`);
});


