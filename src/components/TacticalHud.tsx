import React, { useEffect, useRef } from 'react';
import { WEAPONS } from '../game/levelData';
import type { HudSnapshot, WeaponId } from '../game/types';

interface TacticalHudProps {
  hud: HudSnapshot;
  touchMode: boolean;
  onToggleTouchMode: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onSelectWeapon: (id: WeaponId) => void;
}

export const TacticalHud: React.FC<TacticalHudProps> = ({
  hud,
  touchMode,
  onToggleTouchMode,
  onToggleMute,
  onPause,
  onSelectWeapon,
}) => {
  // Trailing ghost health bar ref for smooth damage feedback
  const ghostHealthRef = useRef<number>(hud.health);
  if (hud.health > ghostHealthRef.current) {
    ghostHealthRef.current = hud.health;
  }
  useEffect(() => {
    if (ghostHealthRef.current > hud.health) {
      const id = window.setTimeout(() => {
        ghostHealthRef.current = Math.max(hud.health, ghostHealthRef.current - 6);
      }, 120);
      return () => window.clearTimeout(id);
    }
  }, [hud.health]);

  const healthPct = Math.max(0, Math.min(100, (hud.health / Math.max(1, hud.maxHealth)) * 100));
  const ghostPct = Math.max(healthPct, Math.min(100, (ghostHealthRef.current / Math.max(1, hud.maxHealth)) * 100));
  const injuryIntensity = Math.max(0, (82 - hud.health) / 82);
  const vignetteOpacity = Math.min(0.82, injuryIntensity * 0.62 + hud.damageFlash * 0.45);

  const reticleGap = (hud.isAds ? 6 : 12) + hud.crosshairSpread;
  const isSupercharged = hud.superchargedRounds > 0;
  const reticleColor = isSupercharged ? '#5ee0ff' : hud.hitMarkerTimer > 0 && hud.hitMarkerCrit ? '#ff5538' : '#f4efe4';

  const stanceLabel =
    hud.stance === 'peeking'
      ? 'PEEKING COVER'
      : hud.stance === 'cover'
        ? touchMode
          ? 'IN COVER'
          : hud.canMantle
            ? 'IN COVER · RMB PEEK · W+SPACE VAULT'
            : 'IN COVER · RMB PEEK'
        : hud.stance === 'rolling'
          ? 'COMBAT ROLL'
          : hud.stance === 'mantling'
            ? 'VAULTING'
            : hud.stance === 'sprinting'
              ? 'ROADIE RUN'
              : hud.canTakeCover
                ? touchMode
                  ? 'COVER READY'
                  : '[SPACE] SNAP TO COVER'
                : touchMode
                  ? 'READY'
                  : '[SPACE] COMBAT ROLL';

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* Diegetic Gears-style Crimson Damage Vignette */}
      {vignetteOpacity > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            opacity: vignetteOpacity,
            background:
              'radial-gradient(circle at 50% 50%, rgba(160, 18, 14, 0) 44%, rgba(145, 16, 12, 0.55) 78%, rgba(92, 6, 6, 0.92) 100%)',
          }}
        />
      )}

      {/* Center Reticle & Active Reload Gauge (Gaze-Routed) */}
      <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
        <div className="relative w-16 h-16 flex items-center justify-center">
          {/* Center dot */}
          <div
            className="w-1 h-1 rounded-full"
            style={{ backgroundColor: reticleColor, boxShadow: '0 0 3px rgba(0,0,0,0.95)' }}
          />
          {/* 4 dynamic crosshair ticks */}
          <div
            className="absolute w-[2px] h-2.5"
            style={{
              backgroundColor: reticleColor,
              transform: `translateY(${-reticleGap}px)`,
              boxShadow: '0 0 2px #000',
            }}
          />
          <div
            className="absolute w-[2px] h-2.5"
            style={{
              backgroundColor: reticleColor,
              transform: `translateY(${reticleGap}px)`,
              boxShadow: '0 0 2px #000',
            }}
          />
          <div
            className="absolute h-[2px] w-2.5"
            style={{
              backgroundColor: reticleColor,
              transform: `translateX(${-reticleGap}px)`,
              boxShadow: '0 0 2px #000',
            }}
          />
          <div
            className="absolute h-[2px] w-2.5"
            style={{
              backgroundColor: reticleColor,
              transform: `translateX(${reticleGap}px)`,
              boxShadow: '0 0 2px #000',
            }}
          />

          {/* Hit confirmation X marker */}
          {hud.hitMarkerTimer > 0 && (
            <svg viewBox="0 0 32 32" className="absolute w-7 h-7">
              <path
                d="M7,7 L12,12 M25,7 L20,12 M7,25 L12,20 M25,25 L20,20"
                stroke={hud.hitMarkerCrit ? '#ff462b' : '#ffffff'}
                strokeWidth={hud.hitMarkerCrit ? '2.8' : '2.1'}
                strokeLinecap="square"
              />
            </svg>
          )}
        </div>

        {/* Gears-style Active Reload Bar directly below reticle when reloading or flashing result */}
        {(hud.activeReload.active || hud.activeReload.result !== 'none') && (
          <div className="mt-3 w-44 -ml-[56px]">
            <div className="relative h-3 bg-[#12151a]/92 border border-[#6a7685]/70 overflow-hidden">
              {/* Good zone */}
              <div
                className="absolute top-0 bottom-0 bg-[#7a8796]/65"
                style={{
                  left: `${hud.activeReload.goodStart * 100}%`,
                  width: `${(hud.activeReload.goodEnd - hud.activeReload.goodStart) * 100}%`,
                }}
              />
              {/* Perfect white/cyan sweet spot */}
              <div
                className="absolute top-0 bottom-0 bg-[#eef6ff]"
                style={{
                  left: `${hud.activeReload.perfectStart * 100}%`,
                  width: `${(hud.activeReload.perfectEnd - hud.activeReload.perfectStart) * 100}%`,
                }}
              />
              {/* Moving slider needle */}
              {hud.activeReload.active && (
                <div
                  className="absolute top-0 bottom-0 w-1.5"
                  style={{
                    left: `${Math.min(98, hud.activeReload.progress * 100)}%`,
                    backgroundColor: hud.activeReload.jammed ? '#ff3c26' : '#5ee0ff',
                  }}
                />
              )}
            </div>
            <div className="text-center mt-1 hud-label text-[10px] font-bold">
              <span className="inline-block bg-[#10141a]/86 border border-[#495565]/55 px-2 py-0.5">
                {hud.activeReload.result === 'perfect' ? (
                  <span className="text-[#5ee0ff]">ACTIVE BOOST +40% DMG</span>
                ) : hud.activeReload.result === 'good' ? (
                  <span className="text-[#e6e1d6]">FAST RELOAD</span>
                ) : hud.activeReload.jammed || hud.activeReload.result === 'jam' ? (
                  <span className="text-[#ff5338]">BOLT JAMMED</span>
                ) : (
                  <span className="text-[#e4e9f0]">
                    {touchMode ? 'TAP RLD IN WHITE ZONE' : 'PRESS [R] IN WHITE ZONE'}
                  </span>
                )}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Wave Announcement Banner (brief non-blocking cue in upper third) */}
      {hud.waveBannerTimer > 0 && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 text-center pointer-events-none ${
            touchMode ? 'top-28' : 'top-20'
          }`}
        >
          <div className="hud-label text-[10px] sm:text-xs font-bold text-[#e2633d] tracking-[0.26em]">
            WAVE {hud.wave} OF {hud.totalWaves}
          </div>
          <div className="hud-num text-2xl sm:text-4xl font-black text-[#f5f0e6] tracking-[0.14em] whitespace-nowrap">
            {hud.waveTitle}
          </div>
        </div>
      )}

      {/* TOP-LEFT PERIMETER CLUSTER: Wave, Hostiles, Score */}
      <div className="fixed top-3 left-3 sm:top-5 sm:left-6 flex items-stretch gap-1.5 sm:gap-3">
        <div className="tactical-cut-sm bg-[#161a21]/88 border-l-3 border-[#d94d30] px-2.5 sm:px-4 py-1.5 sm:py-2 min-w-[66px] sm:min-w-[112px]">
          <div className="hud-label text-[9px] sm:text-[10px] text-[#9aa5b4]">WAVE</div>
          <div className="hud-num text-lg sm:text-2xl font-black text-[#f4efe4] leading-none mt-0.5">
            {hud.wave}
            <span className="text-xs sm:text-sm font-bold text-[#8a96a6]">/{hud.totalWaves}</span>
          </div>
        </div>

        <div className="tactical-cut-sm bg-[#161a21]/88 border-l-3 border-[#e29c3b] px-2.5 sm:px-4 py-1.5 sm:py-2 min-w-[64px] sm:min-w-[104px]">
          <div className="hud-label text-[9px] sm:text-[10px] text-[#9aa5b4]">HOSTILES</div>
          <div className="hud-num text-lg sm:text-2xl font-black text-[#f4efe4] leading-none mt-0.5">
            {hud.enemiesRemaining}
          </div>
        </div>

        <div className="tactical-cut-sm bg-[#161a21]/88 border-l-3 border-[#5ee0ff] px-2.5 sm:px-4 py-1.5 sm:py-2 min-w-[78px] sm:min-w-[130px]">
          <div className="flex items-center justify-between gap-1.5">
            <span className="hud-label text-[9px] sm:text-[10px] text-[#9aa5b4]">SCORE</span>
            {hud.combo > 1 && (
              <span className="hud-num text-[10px] sm:text-[11px] font-black text-[#f0be5b]">x{hud.combo}</span>
            )}
          </div>
          <div
            data-testid="hud-score"
            className="hud-num text-lg sm:text-2xl font-black text-[#f4efe4] leading-none mt-0.5"
          >
            {hud.score.toLocaleString()}
          </div>
        </div>
      </div>

      {/* TOP-RIGHT UTILITY BUTTONS: Touch Toggle, Mute [M], Pause [P] */}
      <div className="fixed top-3 right-3 sm:top-5 sm:right-6 flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          aria-label={touchMode ? 'Hide touch controls' : 'Show touch controls'}
          aria-pressed={touchMode}
          title={touchMode ? 'Hide touch controls' : 'Show touch controls'}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleTouchMode();
          }}
          className={`tactical-cut-sm cursor-pointer w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center border ${
            touchMode
              ? 'bg-[#1d3442]/92 border-[#5ee0ff] text-[#5ee0ff]'
              : 'bg-[#161a21]/90 hover:bg-[#242b36] border-[#566272]/70 text-[#e4e0d5]'
          }`}
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="6" y="3" width="12" height="18" rx="2" />
            <circle cx="12" cy="17" r="1" fill="currentColor" />
          </svg>
        </button>

        <button
          type="button"
          tabIndex={-1}
          aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
          title="Mute [M]"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          className="tactical-cut-sm cursor-pointer w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center bg-[#161a21]/90 hover:bg-[#242b36] border border-[#566272]/70 text-[#e4e0d5]"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M11 5L6 9H2v6h4l5 4V5z" fill="currentColor" fillOpacity="0.2" />
            {hud.muted ? (
              <path d="M22 9l-6 6M16 9l6 6" stroke="#ff5c40" strokeWidth="2.2" />
            ) : (
              <path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" />
            )}
          </svg>
        </button>

        <button
          type="button"
          tabIndex={-1}
          aria-label="Pause game"
          title="Pause [P]"
          onClick={(e) => {
            e.currentTarget.blur();
            onPause();
          }}
          className="tactical-cut-sm cursor-pointer w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center bg-[#161a21]/90 hover:bg-[#242b36] border border-[#566272]/70 text-[#e4e0d5]"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 sm:w-5 sm:h-5" fill="currentColor">
            <rect x="6" y="5" width="4" height="14" />
            <rect x="14" y="5" width="4" height="14" />
          </svg>
        </button>
      </div>

      {/* MOBILE / TOUCH MODE COMPACT STATUS STRIPS (clear of bottom thumb pads!) */}
      {touchMode ? (
        <>
          {/* Compact Armor + Stance directly beneath Top-Left */}
          <div className="fixed top-[60px] left-3 flex flex-col gap-1.5 w-[170px]">
            <div className="tactical-cut-sm bg-[#161a21]/88 border border-[#46515e]/70 px-2.5 py-1.5">
              <div className="flex items-baseline justify-between mb-1">
                <span className="hud-label text-[9px] text-[#9aa5b4]">ARMOR</span>
                <span
                  data-testid="hud-health"
                  className={`hud-num text-xs font-black ${hud.health <= 30 ? 'text-[#ff5338]' : 'text-[#e8e3d9]'}`}
                >
                  {hud.health}%
                </span>
              </div>
              <div className="relative h-2 bg-[#0e1116] overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-[#d9843b]/75 transition-[width] duration-200"
                  style={{ width: `${ghostPct}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 transition-[width] duration-75"
                  style={{
                    width: `${healthPct}%`,
                    backgroundColor: hud.health <= 30 ? '#e63c24' : '#52c7eb',
                  }}
                />
              </div>
            </div>

            <div className="inline-flex items-center gap-1.5 self-start tactical-cut-sm bg-[#161a21]/85 border-l-2 border-[#5ee0ff] px-2 py-0.5">
              <span data-testid="hud-stance" className="hud-label text-[9px] font-bold text-[#e5ebf2]">
                {stanceLabel}
              </span>
            </div>
          </div>

          {/* Compact Weapon & Ammo directly beneath Top-Right */}
          <div className="fixed top-[60px] right-3">
            <div className="tactical-cut-sm bg-[#161a21]/88 border-r-3 border-[#d94d30] px-3 py-1.5 text-right min-w-[116px]">
              <div className="hud-label text-[9px] text-[#9aa5b4]">
                {isSupercharged ? <span className="text-[#5ee0ff]">OVERCHARGED</span> : WEAPONS[hud.weaponId].name}
              </div>
              <div className="flex items-baseline justify-end gap-1 mt-0.5">
                <span
                  data-testid="hud-ammo"
                  className={`hud-num text-2xl font-black leading-none ${
                    hud.ammo === 0
                      ? 'text-[#ff4b30]'
                      : isSupercharged
                        ? 'text-[#5ee0ff]'
                        : 'text-[#f5f0e6]'
                  }`}
                >
                  {hud.ammo}
                </span>
                <span className="hud-num text-xs font-bold text-[#7c8899]">/{hud.magSize}</span>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* DESKTOP BOTTOM-LEFT PERIMETER CLUSTER: Armor Vitality, Cover/Stance Cue, Weapon Selector */}
          <div className="fixed bottom-4 left-4 sm:bottom-6 sm:left-6 flex flex-col gap-2.5 max-w-[330px]">
            <div className="inline-flex items-center gap-2 self-start tactical-cut-sm bg-[#161a21]/90 border-l-3 border-[#5ee0ff] px-3 py-1">
              <svg viewBox="0 0 24 24" className="w-4 h-4 text-[#5ee0ff]" fill="none" stroke="currentColor" strokeWidth="2.2">
                {hud.stance === 'cover' || hud.stance === 'peeking' ? (
                  <path d="M4 19h16M5 19v-7h14v7M9 12V7h6v5" />
                ) : (
                  <path d="M12 4l8 8-8 8M4 12h15" />
                )}
              </svg>
              <span data-testid="hud-stance" className="hud-label text-[11px] font-bold text-[#e5ebf2]">
                {stanceLabel}
              </span>
            </div>

            <div className="tactical-cut-sm bg-[#161a21]/90 border border-[#46515e]/70 px-3.5 py-2 w-[260px]">
              <div className="flex items-baseline justify-between mb-1">
                <span className="hud-label text-[10px] text-[#9aa5b4]">ARMOR INTEGRITY</span>
                <span
                  data-testid="hud-health"
                  className={`hud-num text-sm font-black ${hud.health <= 30 ? 'text-[#ff5338]' : 'text-[#e8e3d9]'}`}
                >
                  {hud.health}%
                </span>
              </div>
              <div className="relative h-2.5 bg-[#0e1116] overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-[#d9843b]/75 transition-[width] duration-200"
                  style={{ width: `${ghostPct}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 transition-[width] duration-75"
                  style={{
                    width: `${healthPct}%`,
                    backgroundColor: hud.health <= 30 ? '#e63c24' : '#52c7eb',
                  }}
                />
              </div>
            </div>

            <div className="flex gap-2 pointer-events-auto">
              {(['lancer', 'shotgun'] as WeaponId[]).map((wId) => {
                const spec = WEAPONS[wId];
                const active = hud.weaponId === wId;
                return (
                  <button
                    key={wId}
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSelectWeapon(wId);
                    }}
                    className={`tactical-cut-sm cursor-pointer text-left px-3 py-1.5 border transition-colors ${
                      active
                        ? 'bg-[#252d38]/95 border-[#5ee0ff] text-[#f5f0e6]'
                        : 'bg-[#161a21]/82 border-[#3e4754]/70 text-[#9aa4b2] hover:bg-[#1f252e]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="hud-num text-[10px] font-black px-1 bg-[#0e1116] text-[#5ee0ff]">
                        {spec.keyLabel}
                      </span>
                      <span className="hud-label text-[11px] font-extrabold">{spec.name}</span>
                    </div>
                    <div className="text-[10px] text-[#98a3b2] mt-0.5">{spec.role}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* DESKTOP BOTTOM-RIGHT PERIMETER CLUSTER: Ammo Readout & Magazine Pips */}
          <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6">
            <div className="tactical-cut bg-[#161a21]/90 border-r-3 border-[#d94d30] px-5 py-3 min-w-[180px] text-right">
              <div className="flex items-center justify-end gap-2">
                {isSupercharged && (
                  <span className="hud-label text-[10px] font-black text-[#5ee0ff]">OVERCHARGED</span>
                )}
                <span className="hud-label text-[10px] text-[#9aa5b4]">
                  {WEAPONS[hud.weaponId].name}
                </span>
              </div>

              <div className="flex items-baseline justify-end gap-1.5 mt-0.5">
                <span
                  data-testid="hud-ammo"
                  className={`hud-num text-4xl font-black leading-none ${
                    hud.ammo === 0
                      ? 'text-[#ff4b30]'
                      : isSupercharged
                        ? 'text-[#5ee0ff]'
                        : 'text-[#f5f0e6]'
                  }`}
                >
                  {hud.ammo}
                </span>
                <span className="hud-num text-lg font-bold text-[#7c8899]">/{hud.magSize}</span>
              </div>

              <div className="flex justify-end gap-[2px] mt-2">
                {Array.from({ length: Math.min(hud.magSize, 15) }).map((_, idx) => {
                  const filledThreshold = Math.ceil((hud.ammo / hud.magSize) * Math.min(hud.magSize, 15));
                  const filled = idx < filledThreshold;
                  return (
                    <div
                      key={idx}
                      className="h-2.5 w-1.5"
                      style={{
                        backgroundColor: filled
                          ? isSupercharged
                            ? '#5ee0ff'
                            : '#e6b450'
                          : 'rgba(255, 255, 255, 0.14)',
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
