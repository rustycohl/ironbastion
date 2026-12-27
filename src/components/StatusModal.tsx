import React from 'react';
import type { GamePhase, RunSummary } from '../game/types';

interface StatusModalProps {
  phase: GamePhase;
  summary: RunSummary | null;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  phase,
  summary,
  onResume,
  onRestart,
  onTitle,
}) => {
  if (phase !== 'paused' && phase !== 'gameover') return null;

  const isPaused = phase === 'paused';
  const isVictory = !isPaused && summary?.outcome === 'victory';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isPaused ? 'Operation Paused' : isVictory ? 'Sector Cleared' : 'Squad Eliminated'}
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(11, 14, 18, 0.78)' }}
    >
      <div className="tactical-cut w-full max-w-md bg-[#191e26] border-2 border-[#4d5969] shadow-[0_24px_64px_rgba(0,0,0,0.85)] p-7">
        {/* Accent bar */}
        <div
          className="h-1.5 w-20 mb-4"
          style={{
            backgroundColor: isPaused ? '#5ee0ff' : isVictory ? '#e6b450' : '#d94528',
          }}
        />

        <h2 className="text-3xl font-black tracking-[0.14em] uppercase text-[#f5f0e6]">
          {isPaused ? 'OPERATION PAUSED' : isVictory ? 'SECTOR SECURED' : 'SQUAD DOWN'}
        </h2>
        <p className="text-sm text-[#9ea9b8] mt-1">
          {isPaused
            ? 'Tactical simulation suspended. Resume when ready.'
            : isVictory
              ? 'All five emergence waves neutralized across Foundry Plaza.'
              : `Overrun during Wave ${summary?.waveReached ?? 1} of ${summary?.totalWaves ?? 5}.`}
        </p>

        {/* Outcome metrics */}
        {!isPaused && summary && (
          <div className="grid grid-cols-3 gap-2.5 my-6">
            <div className="tactical-cut-sm bg-[#11151b] border border-[#323b47] p-3">
              <div className="hud-label text-[10px] text-[#8d99a8]">SCORE</div>
              <div className="hud-num text-xl font-black text-[#f5f0e6] mt-0.5">
                {summary.score.toLocaleString()}
              </div>
              <div className="hud-num text-[10px] text-[#e6b450] mt-0.5">
                BEST {summary.bestScore.toLocaleString()}
              </div>
            </div>

            <div className="tactical-cut-sm bg-[#11151b] border border-[#323b47] p-3">
              <div className="hud-label text-[10px] text-[#8d99a8]">
                {isVictory ? 'CLEAR TIME' : 'WAVE'}
              </div>
              <div className="hud-num text-xl font-black text-[#f5f0e6] mt-0.5">
                {isVictory ? formatTime(summary.clearTime) : `${summary.waveReached}/${summary.totalWaves}`}
              </div>
              <div className="hud-num text-[10px] text-[#98a4b3] mt-0.5">
                {summary.kills} KILLS
              </div>
            </div>

            <div className="tactical-cut-sm bg-[#11151b] border border-[#323b47] p-3">
              <div className="hud-label text-[10px] text-[#8d99a8]">PRECISION</div>
              <div className="hud-num text-xl font-black text-[#5ee0ff] mt-0.5">
                {summary.headshots}
              </div>
              <div className="hud-num text-[10px] text-[#98a4b3] mt-0.5">
                {summary.activeReloadSuccesses} ACTIVE RLD
              </div>
            </div>
          </div>
        )}

        {/* Action buttons */}
        <div className={`flex flex-col gap-2.5 ${isPaused ? 'mt-6' : ''}`}>
          {isPaused ? (
            <button
              type="button"
              onClick={onResume}
              className="tactical-cut-sm cursor-pointer w-full py-3 bg-[#c94127] hover:bg-[#e04f33] text-[#faf6ee] font-extrabold tracking-[0.18em] uppercase text-sm"
            >
              RESUME COMBAT
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="tactical-cut-sm cursor-pointer w-full py-3 bg-[#c94127] hover:bg-[#e04f33] text-[#faf6ee] font-extrabold tracking-[0.18em] uppercase text-sm"
            >
              {isVictory ? 'PLAY AGAIN' : 'TRY AGAIN'}
            </button>
          )}

          {isPaused && (
            <button
              type="button"
              onClick={onRestart}
              className="tactical-cut-sm cursor-pointer w-full py-2.5 bg-[#252d38] hover:bg-[#313c4b] border border-[#4c5868] text-[#e8e3d9] font-bold tracking-[0.16em] uppercase text-xs"
            >
              RESTART OPERATION
            </button>
          )}

          <button
            type="button"
            onClick={onTitle}
            className="tactical-cut-sm cursor-pointer w-full py-2.5 bg-[#12161c] hover:bg-[#1e242e] border border-[#3a4452] text-[#b4becb] font-bold tracking-[0.16em] uppercase text-xs"
          >
            RETURN TO TITLE
          </button>
        </div>
      </div>
    </div>
  );
};
