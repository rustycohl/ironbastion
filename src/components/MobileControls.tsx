import React, { useRef, useState } from 'react';
import { normalizeStickInput } from '../game/mechanics';
import type { HudSnapshot } from '../game/types';

interface MobileControlsProps {
  hud: HudSnapshot;
  onMove: (right: number, forward: number) => void;
  onLookDelta: (dx: number, dy: number) => void;
  onFire: (held: boolean) => void;
  onToggleAds: () => void;
  onCoverOrRoll: () => void;
  onReload: () => void;
  onSwapWeapon: () => void;
}

const STICK_RADIUS = 46;

export const MobileControls: React.FC<MobileControlsProps> = ({
  hud,
  onMove,
  onLookDelta,
  onFire,
  onToggleAds,
  onCoverOrRoll,
  onReload,
  onSwapWeapon,
}) => {
  // Independent pointer IDs so left thumb move + right thumb look + action taps work concurrently
  const stickPointerId = useRef<number | null>(null);
  const stickOrigin = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const lookPointerId = useRef<number | null>(null);
  const lastLookPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const firePointerId = useRef<number | null>(null);
  const [firePressed, setFirePressed] = useState(false);

  const safeCapture = (el: HTMLElement, pointerId: number) => {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Ignore if pointer already lifted or was dispatched synthetically
    }
  };

  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== null) return;
    e.stopPropagation();
    safeCapture(e.currentTarget, e.pointerId);
    stickPointerId.current = e.pointerId;
    const rect = e.currentTarget.getBoundingClientRect();
    stickOrigin.current = {
      x: rect.left + rect.width * 0.5,
      y: rect.top + rect.height * 0.5,
    };
    updateStick(e.clientX, e.clientY);
  };

  const updateStick = (clientX: number, clientY: number) => {
    const dx = clientX - stickOrigin.current.x;
    const dy = clientY - stickOrigin.current.y;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, STICK_RADIUS);
    const angle = Math.atan2(dy, dx);
    setKnobOffset({
      x: dist > 1 ? Math.cos(angle) * clampedDist : 0,
      y: dist > 1 ? Math.sin(angle) * clampedDist : 0,
    });
    const norm = normalizeStickInput(dx, dy, STICK_RADIUS, 0.14);
    onMove(norm.right, norm.forward);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const handleStickEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    stickPointerId.current = null;
    setKnobOffset({ x: 0, y: 0 });
    onMove(0, 0);
  };

  // Right-half swipe-to-aim touch surface
  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== null) return;
    safeCapture(e.currentTarget, e.pointerId);
    lookPointerId.current = e.pointerId;
    lastLookPos.current = { x: e.clientX, y: e.clientY };
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== e.pointerId) return;
    const dx = e.clientX - lastLookPos.current.x;
    const dy = e.clientY - lastLookPos.current.y;
    lastLookPos.current = { x: e.clientX, y: e.clientY };
    onLookDelta(dx, dy);
  };

  const handleLookEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== e.pointerId) return;
    lookPointerId.current = null;
  };

  const handleFireDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    safeCapture(e.currentTarget, e.pointerId);
    firePointerId.current = e.pointerId;
    setFirePressed(true);
    onFire(true);
  };

  const handleFireEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (firePointerId.current !== e.pointerId) return;
    e.stopPropagation();
    firePointerId.current = null;
    setFirePressed(false);
    onFire(false);
  };

  const coverActionLabel =
    hud.stance === 'cover' || hud.stance === 'peeking'
      ? hud.canMantle
        ? 'VAULT'
        : 'EXIT'
      : hud.canTakeCover
        ? 'COVER'
        : 'ROLL';

  return (
    <div
      data-testid="mobile-controls"
      className="fixed inset-0 z-15 pointer-events-none select-none touch-none"
    >
      {/* Right-half swipe-to-aim area (below action buttons) */}
      <div
        aria-label="Aim look area"
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookEnd}
        onPointerCancel={handleLookEnd}
        className="fixed top-16 bottom-0 right-0 w-[56%] pointer-events-auto touch-none"
      />

      {/* LEFT THUMB: Virtual Tactical Movement Stick */}
      <div
        role="slider"
        aria-label="Movement joystick"
        aria-valuenow={Math.round(Math.hypot(knobOffset.x, knobOffset.y))}
        onPointerDown={handleStickDown}
        onPointerMove={handleStickMove}
        onPointerUp={handleStickEnd}
        onPointerCancel={handleStickEnd}
        className="fixed bottom-6 left-5 w-[124px] h-[124px] rounded-full pointer-events-auto touch-none flex items-center justify-center border-2 border-[#6a7788]/70 bg-[#12161d]/72 shadow-[0_6px_22px_rgba(0,0,0,0.65)]"
      >
        {/* Subtle cardinal ticks */}
        <div className="absolute top-2 w-1.5 h-2.5 bg-[#5ee0ff]/60" />
        <div className="absolute bottom-2 w-1.5 h-2.5 bg-[#8a97a8]/45" />
        <div className="absolute left-2 h-1.5 w-2.5 bg-[#8a97a8]/45" />
        <div className="absolute right-2 h-1.5 w-2.5 bg-[#8a97a8]/45" />
        <div className="w-12 h-12 rounded-full border border-[#4a5565]/50" />

        {/* Movable inner thumb puck */}
        <div
          className="absolute w-12 h-12 rounded-full bg-[#2a3340] border-2 border-[#5ee0ff] shadow-[0_3px_12px_rgba(0,0,0,0.75)] flex items-center justify-center"
          style={{
            transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
          }}
        >
          <div className="w-3 h-3 rounded-full bg-[#5ee0ff]/85" />
        </div>
      </div>

      {/* RIGHT THUMB: Ergonomic TPS Combat Action Cluster */}
      <div className="fixed bottom-6 right-4 w-[184px] h-[176px] pointer-events-none">
        {/* SWAP WEAPON (top-left of cluster) */}
        <button
          type="button"
          tabIndex={-1}
          aria-label="Swap weapon"
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            onSwapWeapon();
          }}
          className="tactical-cut-sm pointer-events-auto touch-none cursor-pointer absolute top-0 left-3 w-12 h-12 bg-[#161b23]/88 active:bg-[#2a3442] border border-[#616e80]/80 text-[#e4e0d5] flex flex-col items-center justify-center"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 text-[#5ee0ff]" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M4 9h14l-3-3M20 15H6l3 3" />
          </svg>
          <span className="hud-label text-[9px] font-bold mt-0.5">SWAP</span>
        </button>

        {/* RELOAD / ACTIVE RELOAD (top-right of cluster) */}
        <button
          type="button"
          tabIndex={-1}
          aria-label="Reload weapon"
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            onReload();
          }}
          className={`tactical-cut-sm pointer-events-auto touch-none cursor-pointer absolute top-0 right-1 w-[54px] h-[54px] border flex flex-col items-center justify-center ${
            hud.activeReload.active
              ? 'bg-[#1a3a4a]/95 border-[#5ee0ff] text-[#5ee0ff]'
              : 'bg-[#161b23]/88 active:bg-[#2a3442] border-[#616e80]/80 text-[#e4e0d5]'
          }`}
        >
          <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M21 12a9 9 0 11-2.64-6.36L21 8" />
            <path d="M21 3v5h-5" />
          </svg>
          <span className="hud-label text-[9px] font-extrabold mt-0.5">
            {hud.activeReload.active ? 'HIT!' : 'RLD'}
          </span>
        </button>

        {/* AIM / PEEK TOGGLE (mid-left) */}
        <button
          type="button"
          tabIndex={-1}
          aria-label={hud.isAds ? 'Exit aim zoom' : 'Aim zoom'}
          aria-pressed={hud.isAds}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            onToggleAds();
          }}
          className={`tactical-cut-sm pointer-events-auto touch-none cursor-pointer absolute top-[58px] left-0 w-[54px] h-[54px] border flex flex-col items-center justify-center ${
            hud.isAds
              ? 'bg-[#1c3d4f]/95 border-[#5ee0ff] text-[#5ee0ff]'
              : 'bg-[#161b23]/88 active:bg-[#2a3442] border-[#616e80]/80 text-[#e4e0d5]'
          }`}
        >
          <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
            <circle cx="12" cy="12" r="6" />
            <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
          </svg>
          <span className="hud-label text-[9px] font-extrabold mt-0.5">AIM</span>
        </button>

        {/* CONTEXTUAL COVER / VAULT / ROLL (bottom-left) */}
        <button
          type="button"
          tabIndex={-1}
          aria-label="Cover or Dodge Roll"
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            onCoverOrRoll();
          }}
          className={`tactical-cut-sm pointer-events-auto touch-none cursor-pointer absolute bottom-0 left-3 w-[60px] h-[56px] border-2 flex flex-col items-center justify-center ${
            hud.canTakeCover || hud.stance === 'cover' || hud.stance === 'peeking'
              ? 'bg-[#213344]/95 border-[#5ee0ff] text-[#eef8ff]'
              : 'bg-[#1a2029]/90 active:bg-[#2e3846] border-[#d99b38]/85 text-[#f2dfba]'
          }`}
        >
          <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
            {hud.canTakeCover || hud.stance === 'cover' || hud.stance === 'peeking' ? (
              <path d="M4 19h16M5 19v-7h14v7M9 12V7h6v5" />
            ) : (
              <path d="M5 12h12M13 6l6 6-6 6" />
            )}
          </svg>
          <span className="hud-label text-[9px] font-black mt-0.5">{coverActionLabel}</span>
        </button>

        {/* PRIMARY FIRE TRIGGER (large bottom-right crimson button) */}
        <button
          type="button"
          tabIndex={-1}
          aria-label="Fire weapon"
          onPointerDown={handleFireDown}
          onPointerUp={handleFireEnd}
          onPointerCancel={handleFireEnd}
          className={`pointer-events-auto touch-none cursor-pointer absolute bottom-1 right-0 w-[76px] h-[76px] rounded-full border-2 flex flex-col items-center justify-center shadow-[0_6px_22px_rgba(0,0,0,0.7)] ${
            firePressed
              ? 'bg-[#e34b2e] border-[#ffd4c4] text-[#ffffff] scale-95'
              : 'bg-[#b83620]/92 border-[#f2a68d]/75 text-[#faf6ee]'
          }`}
        >
          <svg viewBox="0 0 24 24" className="w-7 h-7" fill="none" stroke="currentColor" strokeWidth="2.2">
            <circle cx="12" cy="12" r="4" fill="currentColor" fillOpacity="0.25" />
            <path d="M12 2v5M12 17v5M2 12h5M17 12h5" />
          </svg>
          <span className="hud-label text-[10px] font-black tracking-[0.14em]">FIRE</span>
        </button>
      </div>
    </div>
  );
};
