export type GameState =
  | 'LOADING'
  | 'TITLE'
  | 'TRANSITION'
  | 'PLAYING'
  | 'PAUSED'
  | 'DEFEAT'
  | 'CLEAR';

export type ShadowQuality = 'LOW' | 'MED' | 'HIGH';
export type TargetFps = 30 | 60;

export interface GameSettings {
  targetFps: TargetFps;
  shadows: ShadowQuality;
  sfxVolume: number; // 0..100
  cameraSensitivity: number; // 0.3..2.0
}

export interface CheckpointData {
  reachedArea3: boolean;
  savedAt: number;
}

export interface SaveData {
  version: number;
  settings: GameSettings;
  checkpoint: CheckpointData | null;
  bestClearTimeSec: number | null;
  cleared: boolean;
  wireAcquired: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  targetFps: 60,
  shadows: 'MED',
  sfxVolume: 80,
  cameraSensitivity: 1.0,
};

export const SHADOW_MAP_SIZES: Record<ShadowQuality, number> = {
  LOW: 512,
  MED: 1024,
  HIGH: 2048,
};

// Single Source of Truth — Gameplay & Stage Constants
export const GAME_CONSTANTS = {
  MAX_DT: 0.05,

  // Player Stats & Physics
  PLAYER_MAX_HP: 100,
  PLAYER_MAX_STAMINA: 100,
  STAMINA_REGEN_DELAY: 0.8,
  STAMINA_REGEN_RATE: 32,
  INITIAL_POTIONS: 2,
  POTION_HEAL: 40,
  PLAYER_RADIUS: 0.45,
  WALK_SPEED: 4.5,
  DASH_SPEED: 8.0,
  DASH_STAMINA_COST: 18,
  JUMP_SPEED: 7.5,
  GRAVITY: -20,

  // Dodge
  DODGE_STAMINA_COST: 20,
  DODGE_DURATION: 0.45,
  DODGE_IFRAMES: 0.3,
  DODGE_SPEED: 7.56, // 3.4m over 0.45s

  // Wire Grapple
  WIRE_ANCHOR_POS: [0, 6.5, -26] as const,
  WIRE_RANGE: 25,
  WIRE_DURATION: 0.95,

  // Combat & Just Parry
  COMBO_DAMAGES: [14, 16, 24] as const,
  ATTACK_RANGE: 2.6,
  ATTACK_ANGLE_DEG: 110,
  HITSTOP_DURATION: 0.05,
  PARRY_WINDOW: 0.38,
  PARRY_COOLDOWN: 0.55,
  PARRY_WHIFF_RECOVERY: 0.2,
  PARRY_SLOWMO_DURATION: 0.25,
  PARRY_TIMESCALE: 0.2,
  PARRY_STAMINA_GAIN: 25,
  PARRY_STAGGER_DURATION: 2.2,
  PARRY_COUNTER_MULT: 2.5,

  // Goblin Enemy
  GOBLIN_MAX_HP: 120,
  GOBLIN_DAMAGE: 18,
  GOBLIN_RADIUS: 0.5,
  GOBLIN_SPEED: 4.4,
  GOBLIN_PATROL_RADIUS: 5.0,
  GOBLIN_DETECT_RANGE: 14.0,
  GOBLIN_STOP_RANGE: 2.4,
  GOBLIN_TELEGRAPH_SEC: 0.65,
  GOBLIN_ATTACK_SEC: 0.12,
  GOBLIN_ATTACK_RANGE: 2.6,
  GOBLIN_RECOVER_SEC: 0.85,

  // Stage Coordinates (-Z forward, +Y up)
  PLAYER_START_POS: [0.0, 0.0, -14.8] as const,
  AREA1_SAFE_POS: [0, 0, -15] as const,
  AREA3_SAFE_POS: [0, 0, -38.5] as const,
  AREA3_CHECKPOINT_Z: -37.5,
  CHASM_FALL_Y: -10,
  GOBLIN_SPAWN_POS: [0, 0, -52] as const,
  CLEAR_GATE_POS: [0, 0, -63] as const,

  // Camera & Title Pose
  TITLE_PLAYER_YAW: -0.38,
  TITLE_CAM_POS: [-4.6, 3.1, -7.5] as const,
  TITLE_CAM_LOOK: [1.5, 1.2, -34.0] as const,
  TITLE_TRANSITION_SEC: 1.0,
} as const;
