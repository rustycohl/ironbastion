import type { CoverBox, WaveDefinition, WeaponId, WeaponSpec } from './types';

export const ARENA_BOUNDS = {
  minX: -24,
  maxX: 24,
  minZ: -30,
  maxZ: 24,
};

export const PLAYER_SPAWN = {
  x: 0,
  z: 16.5,
  yaw: 0, // facing -Z toward the shattered gothic arch & enemy lanes
};

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  lancer: {
    id: 'lancer',
    name: 'MK-IV LANCER',
    role: 'Rapid Assault Rifle',
    keyLabel: '1',
    magSize: 30,
    fireInterval: 0.105,
    damage: 24,
    pellets: 1,
    spreadHip: 0.036,
    spreadAds: 0.011,
    range: 75,
    reloadDuration: 2.1,
    recoilKick: 0.014,
    hitstop: 0.028,
    automatic: true,
  },
  shotgun: {
    id: 'shotgun',
    name: 'BREACHER SG-8',
    role: 'Heavy Close-Range',
    keyLabel: '2',
    magSize: 8,
    fireInterval: 0.62,
    damage: 17, // x8 pellets = 136 point-blank
    pellets: 8,
    spreadHip: 0.095,
    spreadAds: 0.058,
    range: 28,
    reloadDuration: 2.35,
    recoilKick: 0.045,
    hitstop: 0.055,
    automatic: false,
  },
};

/**
 * 3-lane Gears-inspired ruined plaza cover layout:
 * - Immediate starting waist-high cover right ahead of spawn (z=13.0) so players can snap into cover instantly
 * - Center boulevard barriers, left ruined arcade, right industrial flank
 * - Tall ruined gothic columns providing hard line-of-sight breaks
 */
export const LEVEL_COVER: CoverBox[] = [
  // Starting defensive line (just ahead of player spawn at z=16.5)
  { id: 'start-center', x: 0, z: 12.6, width: 4.8, depth: 1.0, height: 1.18, kind: 'low', style: 'jersey' },
  { id: 'start-left', x: -9.5, z: 13.8, width: 4.2, depth: 1.0, height: 1.18, kind: 'low', style: 'sandbag' },
  { id: 'start-right', x: 9.5, z: 13.8, width: 4.2, depth: 1.0, height: 1.18, kind: 'low', style: 'sandbag' },

  // Mid-south tactical pocket
  { id: 'mid-s-left', x: -6.2, z: 5.5, width: 4.4, depth: 1.1, height: 1.18, kind: 'low', style: 'jersey' },
  { id: 'mid-s-right', x: 6.2, z: 5.5, width: 4.4, depth: 1.1, height: 1.18, kind: 'low', style: 'jersey' },
  { id: 'flank-w-low', x: -16.2, z: 6.0, width: 1.1, depth: 4.6, height: 1.18, kind: 'low', style: 'plinth' },
  { id: 'flank-e-low', x: 16.2, z: 6.0, width: 1.1, depth: 4.6, height: 1.18, kind: 'low', style: 'plinth' },

  // Center plaza focal monument & tall pillars
  { id: 'center-monument', x: 0, z: -2.2, width: 5.2, depth: 1.4, height: 1.22, kind: 'low', style: 'plinth' },
  { id: 'pillar-w', x: -11.8, z: -3.0, width: 2.3, depth: 2.3, height: 4.6, kind: 'tall', style: 'pillar' },
  { id: 'pillar-e', x: 11.8, z: -3.0, width: 2.3, depth: 2.3, height: 4.6, kind: 'tall', style: 'pillar' },

  // North enemy forward cover line
  { id: 'north-left', x: -7.5, z: -11.5, width: 4.6, depth: 1.1, height: 1.18, kind: 'low', style: 'jersey' },
  { id: 'north-right', x: 7.5, z: -11.5, width: 4.6, depth: 1.1, height: 1.18, kind: 'low', style: 'jersey' },
  { id: 'north-center-wreck', x: 0, z: -14.8, width: 4.0, depth: 1.5, height: 1.25, kind: 'low', style: 'wreck' },

  // Far flank heavy bunkers
  { id: 'far-w-wall', x: -16.5, z: -9.5, width: 3.8, depth: 1.1, height: 1.18, kind: 'low', style: 'sandbag' },
  { id: 'far-e-wall', x: 16.5, z: -9.5, width: 3.8, depth: 1.1, height: 1.18, kind: 'low', style: 'sandbag' },

  // North gothic arch pillars (tall framing for the landmark)
  { id: 'arch-pillar-w', x: -8.2, z: -23.5, width: 2.8, depth: 2.8, height: 8.5, kind: 'tall', style: 'pillar' },
  { id: 'arch-pillar-e', x: 8.2, z: -23.5, width: 2.8, depth: 2.8, height: 8.5, kind: 'tall', style: 'pillar' },
];

export interface SpawnFissure {
  id: string;
  x: number;
  z: number;
}

export const SPAWN_FISSURES: SpawnFissure[] = [
  { id: 'fissure-center', x: 0, z: -24.5 },
  { id: 'fissure-west', x: -15.5, z: -21.0 },
  { id: 'fissure-east', x: 15.5, z: -21.0 },
  { id: 'fissure-flank-w', x: -19.5, z: -6.0 },
  { id: 'fissure-flank-e', x: 19.5, z: -6.0 },
];

export const WAVES: WaveDefinition[] = [
  {
    waveNumber: 1,
    title: 'SECTOR BREACH',
    entries: [
      { archetype: 'drone', count: 4 },
      { archetype: 'stalker', count: 1 },
    ],
    spawnInterval: 2.2,
    maxConcurrent: 4,
    attackTokenLimit: 2,
  },
  {
    waveNumber: 2,
    title: 'EMERGENCE FLANK',
    entries: [
      { archetype: 'drone', count: 4 },
      { archetype: 'stalker', count: 3 },
    ],
    spawnInterval: 1.85,
    maxConcurrent: 5,
    attackTokenLimit: 3,
  },
  {
    waveNumber: 3,
    title: 'HEAVY SUPPRESSION',
    entries: [
      { archetype: 'drone', count: 4 },
      { archetype: 'stalker', count: 2 },
      { archetype: 'boomer', count: 1 },
    ],
    spawnInterval: 1.75,
    maxConcurrent: 5,
    attackTokenLimit: 3,
  },
  {
    waveNumber: 4,
    title: 'SWARM ASSAULT',
    entries: [
      { archetype: 'drone', count: 5 },
      { archetype: 'stalker', count: 4 },
      { archetype: 'boomer', count: 1 },
    ],
    spawnInterval: 1.5,
    maxConcurrent: 6,
    attackTokenLimit: 4,
  },
  {
    waveNumber: 5,
    title: 'SIEGE BREAKER',
    entries: [
      { archetype: 'boomer', count: 2 },
      { archetype: 'drone', count: 5 },
      { archetype: 'stalker', count: 4 },
    ],
    spawnInterval: 1.4,
    maxConcurrent: 7,
    attackTokenLimit: 4,
  },
];
