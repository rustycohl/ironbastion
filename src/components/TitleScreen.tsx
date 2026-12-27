import React from 'react';

interface TitleScreenProps {
  bestScore: number;
  isTouchDevice: boolean;
  assetsReady: boolean;
  assetsProgress: number;
  onStart: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  bestScore,
  isTouchDevice,
  assetsReady,
  assetsProgress,
  onStart,
}) => {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none"
      style={{
        background: isTouchDevice
          ? 'linear-gradient(180deg, rgba(16, 19, 24, 0.22) 0%, rgba(16, 19, 24, 0.08) 42%, rgba(14, 18, 24, 0.82) 72%, rgba(12, 15, 20, 0.94) 100%)'
          : 'linear-gradient(96deg, rgba(16, 19, 24, 0.88) 0%, rgba(18, 22, 27, 0.62) 38%, rgba(18, 22, 27, 0.08) 68%, rgba(18, 22, 27, 0.22) 100%)',
      }}
    >
      {/* Top safe margin spacer */}
      <div className="h-6 sm:h-8" />

      {/* Left-third asymmetric lockup on desktop; lower-half lockup on mobile portrait so the 3D scene breathes above */}
      <div
        className={`px-6 sm:px-14 md:px-20 max-w-xl pointer-events-auto ${
          isTouchDevice ? 'mt-auto mb-3 sm:my-0' : ''
        }`}
      >
        {/* Bespoke inline SVG Iron Bastion Cog Emblem + Display Lockup */}
        <div className="mb-5 sm:mb-6">
          <svg
            viewBox="0 0 460 175"
            className="w-full max-w-[330px] sm:max-w-[430px] h-auto overflow-visible"
            role="img"
            aria-label="Iron Bastion"
          >
            {/* Serrated industrial war-cog emblem */}
            <g transform="translate(46, 56)">
              <path
                d="M-8,-42 L8,-42 L11,-32 L20,-28 L29,-34 L38,-25 L32,-16 L36,-7 L46,-4 L46,12 L36,15 L32,24 L38,33 L29,42 L20,36 L11,40 L8,50 L-8,50 L-11,40 L-20,36 L-29,42 L-38,33 L-32,24 L-36,15 L-46,12 L-46,-4 L-36,-7 L-32,-16 L-38,-25 L-29,-34 L-20,-28 L-11,-32 Z"
                fill="#22272f"
                stroke="#b83b24"
                strokeWidth="3.5"
                strokeLinejoin="miter"
              />
              <circle cx="0" cy="4" r="24" fill="#14181e" stroke="#d8cfc0" strokeWidth="2.5" />
              {/* Bastion chevron crest inside cog */}
              <path
                d="M-11,-4 L0,-16 L11,-4 L11,13 L0,21 L-11,13 Z"
                fill="#b83b24"
                stroke="#f2ede4"
                strokeWidth="1.5"
              />
              <path d="M-5,2 L0,-4 L5,2 L0,9 Z" fill="#5ee0ff" />
            </g>

            {/* Heavy stencil display typography */}
            <text
              x="110"
              y="64"
              fill="#f3efe6"
              stroke="#111418"
              strokeWidth="6"
              paintOrder="stroke fill"
              fontSize="62"
              fontWeight="900"
              letterSpacing="4"
              fontFamily="Bahnschrift, Impact, Arial Narrow, sans-serif"
            >
              IRON
            </text>
            <text
              x="108"
              y="124"
              fill="#d95436"
              stroke="#111418"
              strokeWidth="6"
              paintOrder="stroke fill"
              fontSize="66"
              fontWeight="900"
              letterSpacing="3"
              fontFamily="Bahnschrift, Impact, Arial Narrow, sans-serif"
            >
              BASTION
            </text>
            {/* Steel rule underline */}
            <rect x="110" y="140" width="248" height="4" fill="#d95436" />
            <rect x="364" y="140" width="44" height="4" fill="#5ee0ff" />
          </svg>
        </div>

        {/* Single primary CTA */}
        <div className="flex flex-wrap items-center gap-4 sm:gap-5 mt-2">
          <button
            type="button"
            data-start="true"
            disabled={!assetsReady}
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className={`tactical-cut text-[#faf6ee] font-extrabold tracking-[0.18em] uppercase text-base sm:text-lg px-8 sm:px-10 py-3.5 sm:py-4 border-2 border-[#f2a68d]/45 shadow-[0_6px_24px_rgba(0,0,0,0.65)] transition-colors duration-150 focus:outline-2 focus:outline-[#5ee0ff] ${
              assetsReady
                ? 'cursor-pointer bg-[#c94127] hover:bg-[#e04f33] active:bg-[#a8321b]'
                : 'cursor-wait bg-[#5a322a] opacity-90'
            }`}
          >
            {assetsReady ? 'DEPLOY TO PLAZA' : `LOADING ASSETS ${Math.round(assetsProgress * 100)}%`}
          </button>

          {bestScore > 0 && (
            <div className="tactical-cut-sm bg-[#161a21]/90 border border-[#525d6b]/60 px-4 py-2.5">
              <div className="hud-label text-[10px] text-[#9aa5b4]">BEST RECORD</div>
              <div className="hud-num text-xl font-black text-[#f0c06d] leading-tight">
                {bestScore.toLocaleString()}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Single flat control-hint line in bottom safe margin */}
      <div
        className="px-4 sm:px-8 pb-5 sm:pb-6 pt-8 text-center"
        style={{
          background: 'linear-gradient(0deg, rgba(12, 15, 20, 0.88) 0%, rgba(12, 15, 20, 0) 100%)',
        }}
      >
        <p className="hud-label text-[10px] sm:text-xs text-[#e2e6ed]/95 tracking-[0.12em] sm:tracking-[0.16em]">
          {isTouchDevice
            ? 'Left Stick Move · Drag Right to Aim · Fire / Aim / Cover / Roll / Active Reload Pads'
            : 'WASD Move · Mouse Aim/Fire · RMB Zoom · Space Cover / Vault / Roll · Shift Roadie Run · R Active Reload · 1/2 Weapons · P Pause'}
        </p>
      </div>
    </div>
  );
};
