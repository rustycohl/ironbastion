/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { MobileControls } from './components/MobileControls';
import { StatusModal } from './components/StatusModal';
import { TacticalHud } from './components/TacticalHud';
import { TitleScreen } from './components/TitleScreen';
import { IronBastionEngine } from './game/engine';
import { WAVES, WEAPONS } from './game/levelData';
import type { HudSnapshot, RunSummary, WeaponId } from './game/types';

function detectMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const narrow = window.innerWidth <= 900;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const touchPoints = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  return narrow || coarse || touchPoints;
}

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  outcome: 'none',
  wave: 1,
  totalWaves: WAVES.length,
  waveTitle: WAVES[0].title,
  waveBannerTimer: 0,
  enemiesRemaining: 0,
  score: 0,
  bestScore: 0,
  combo: 0,
  comboTimer: 0,
  health: 100,
  maxHealth: 100,
  damageFlash: 0,
  stance: 'cover',
  canTakeCover: false,
  canMantle: false,
  weaponId: 'lancer',
  ammo: WEAPONS.lancer.magSize,
  magSize: WEAPONS.lancer.magSize,
  superchargedRounds: 0,
  isAds: false,
  isPointerLocked: false,
  crosshairSpread: 0,
  hitMarkerTimer: 0,
  hitMarkerCrit: false,
  activeReload: {
    active: false,
    progress: 0,
    perfectStart: 0.44,
    perfectEnd: 0.56,
    goodStart: 0.36,
    goodEnd: 0.66,
    result: 'none',
    jammed: false,
  },
  muted: false,
  kills: 0,
  headshots: 0,
  activeReloadSuccesses: 0,
  elapsedTime: 0,
  damageTaken: 0,
  assetsReady: false,
  assetsProgress: 0,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<IronBastionEngine | null>(null);
  const touchAdsRef = useRef(false);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [runSummary, setRunSummary] = useState<RunSummary | null>(null);
  const [touchModeOverride, setTouchModeOverride] = useState<boolean | null>(null);
  const [autoTouchMode, setAutoTouchMode] = useState<boolean>(() => detectMobileViewport());

  const touchMode = touchModeOverride ?? autoTouchMode;

  useEffect(() => {
    const onResize = () => {
      setAutoTouchMode(detectMobileViewport());
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const params = new URLSearchParams(window.location.search);
    const autoStart = params.get('autostart') === '1';

    const engine = new IronBastionEngine(
      mountEl,
      {
        onHudUpdate: (snapshot) => {
          setHud(snapshot);
        },
        onRunEnd: (summary) => {
          touchAdsRef.current = false;
          setRunSummary(summary);
        },
      },
      autoStart,
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback(() => {
    touchAdsRef.current = false;
    setRunSummary(null);
    engineRef.current?.startNewRun();
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.setPaused(false);
  }, []);

  const handlePause = useCallback(() => {
    touchAdsRef.current = false;
    engineRef.current?.setPaused(true);
  }, []);

  const handleTitle = useCallback(() => {
    touchAdsRef.current = false;
    setRunSummary(null);
    engineRef.current?.returnToTitle();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleSelectWeapon = useCallback((id: WeaponId) => {
    engineRef.current?.selectWeapon(id);
  }, []);

  const handleToggleTouchMode = useCallback(() => {
    setTouchModeOverride((prev) => !(prev ?? autoTouchMode));
  }, [autoTouchMode]);

  const handleTouchMove = useCallback((right: number, forward: number) => {
    engineRef.current?.setTouchMove(right, forward);
  }, []);

  const handleLookDelta = useCallback((dx: number, dy: number) => {
    engineRef.current?.applyLookDelta(dx, dy);
  }, []);

  const handleTouchFire = useCallback((held: boolean) => {
    engineRef.current?.setTouchFire(held);
  }, []);

  const handleToggleTouchAds = useCallback(() => {
    const next = !touchAdsRef.current;
    touchAdsRef.current = next;
    engineRef.current?.setTouchAds(next);
  }, []);

  const handleCoverOrRoll = useCallback(() => {
    engineRef.current?.triggerCoverOrRoll();
  }, []);

  const handleReload = useCallback(() => {
    engineRef.current?.triggerReload();
  }, []);

  const handleSwapWeapon = useCallback(() => {
    engineRef.current?.toggleWeapon();
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#16191e] touch-none">
      {/* Isolated WebGL canvas mount container (never re-rendered by HUD state changes) */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full" />

      {hud.phase === 'title' && (
        <TitleScreen
          bestScore={hud.bestScore}
          isTouchDevice={touchMode}
          assetsReady={hud.assetsReady}
          assetsProgress={hud.assetsProgress}
          onStart={handleStart}
        />
      )}

      {hud.phase === 'playing' && (
        <>
          <TacticalHud
            hud={hud}
            touchMode={touchMode}
            onToggleTouchMode={handleToggleTouchMode}
            onToggleMute={handleToggleMute}
            onPause={handlePause}
            onSelectWeapon={handleSelectWeapon}
          />
          {touchMode && (
            <MobileControls
              hud={hud}
              onMove={handleTouchMove}
              onLookDelta={handleLookDelta}
              onFire={handleTouchFire}
              onToggleAds={handleToggleTouchAds}
              onCoverOrRoll={handleCoverOrRoll}
              onReload={handleReload}
              onSwapWeapon={handleSwapWeapon}
            />
          )}
        </>
      )}

      <StatusModal
        phase={hud.phase}
        summary={runSummary}
        onResume={handleResume}
        onRestart={handleStart}
        onTitle={handleTitle}
      />
    </main>
  );
}
