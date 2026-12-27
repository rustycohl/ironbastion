export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type GameOutcome = 'none' | 'victory' | 'defeat';

export type WeaponId = 'lancer' | 'shotgun';

export type PlayerStance = 'standing' | 'sprinting' | 'cover' | 'peeking' | 'rolling' | 'mantling';

export type EnemyArchetype = 'drone' | 'stalker' | 'boomer';

export type ActiveReloadOutcome = 'none' | 'perfect' | 'good' | 'jam';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  role: string;
  keyLabel: string;
  magSize: number;
  fireInterval: number; // seconds between shots
  damage: number;
  pellets: number;
  spreadHip: number; // radians
  spreadAds: number; // radians
  range: number;
  reloadDuration: number; // seconds
  recoilKick: number;
  hitstop: number;
  automatic: boolean;
}

export interface CoverBox {
  id: string;
  /** Center X in world space */
  x: number;
  /** Center Z in world space */
  z: number;
  /** Full width along X */
  width: number;
  /** Full depth along Z */
  depth: number;
  /** Height from ground Y=0 */
  height: number;
  /** 'low' = chest-high wall (can peek over & mantle), 'tall' = pillar/wall (peek around edges) */
  kind: 'low' | 'tall';
  /** Visual prop style */
  style: 'jersey' | 'sandbag' | 'plinth' | 'pillar' | 'wreck';
}

export interface CoverAttachment {
  coverId: string;
  /** Outward normal pointing from wall toward player */
  normalX: number;
  normalZ: number;
  /** Tangent along cover wall */
  tangentX: number;
  tangentZ: number;
  /** Signed distance along tangent from face center */
  offsetAlong: number;
  /** Max half-extent player can slide along this face */
  maxOffset: number;
  /** World attach position */
  x: number;
  z: number;
  kind: 'low' | 'tall';
}

export interface WaveEntry {
  archetype: EnemyArchetype;
  count: number;
}

export interface WaveDefinition {
  waveNumber: number;
  title: string;
  entries: WaveEntry[];
  spawnInterval: number;
  maxConcurrent: number;
  attackTokenLimit: number;
}

export interface ActiveReloadState {
  active: boolean;
  progress: number; // 0..1
  attempted: boolean;
  perfectStart: number;
  perfectEnd: number;
  goodStart: number;
  goodEnd: number;
  jamTimer: number;
  result: ActiveReloadOutcome;
  resultFlashTimer: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  outcome: GameOutcome;
  wave: number;
  totalWaves: number;
  waveTitle: string;
  waveBannerTimer: number;
  enemiesRemaining: number;
  score: number;
  bestScore: number;
  combo: number;
  comboTimer: number;
  health: number; // 0..100
  maxHealth: number;
  damageFlash: number; // 0..1
  stance: PlayerStance;
  canTakeCover: boolean;
  canMantle: boolean;
  weaponId: WeaponId;
  ammo: number;
  magSize: number;
  superchargedRounds: number;
  isAds: boolean;
  isPointerLocked: boolean;
  crosshairSpread: number; // px offset
  hitMarkerTimer: number;
  hitMarkerCrit: boolean;
  activeReload: {
    active: boolean;
    progress: number;
    perfectStart: number;
    perfectEnd: number;
    goodStart: number;
    goodEnd: number;
    result: ActiveReloadOutcome;
    jammed: boolean;
  };
  muted: boolean;
  kills: number;
  headshots: number;
  activeReloadSuccesses: number;
  elapsedTime: number;
  damageTaken: number;
  assetsReady: boolean;
  assetsProgress: number;
}

export interface RunSummary {
  outcome: GameOutcome;
  score: number;
  bestScore: number;
  waveReached: number;
  totalWaves: number;
  kills: number;
  headshots: number;
  activeReloadSuccesses: number;
  clearTime: number;
  damageTaken: number;
}
