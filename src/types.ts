export type GameState = 'menu' | 'playing' | 'victory' | 'defeat';

export type ZombieType = 'normal' | 'sprinter';

export interface Vec2 {
  x: number;
  y: number;
}

export interface GameStats {
  kills: number;
  normalKills: number;
  sprinterKills: number;
  shellsFired: number;
  friendlyFireHits: number;
  friendlyFireDamage: number;
  elapsedTime: number;
}

export const GAME_CONFIG = {
  WORLD_SIZE: 200,
  WORLD_HALF: 100,
  REPAIR_DURATION: 90,

  RENDER: {
    MAX_PIXEL_RATIO: 1.5,
    SHADOW_MAP_SIZE: 1024,
  },

  EFFECTS: {
    MAX_PARTICLES: 180,
    MAX_TRACERS: 64,
    MAX_CRATERS: 20,
    MAX_SHOCKWAVES: 6,
    MAX_WELD_SPARKS: 16,
  },

  AIRSHIP: {
    ALTITUDE: 28,
    ACCEL: 62,
    DRAG: 1.8,
    MAX_SPEED: 32,
    BOUNDS: 82,
    MAX_TILT: 0.22,
    HOVER_FREQ: 1.9,
  },

  CONVOY: {
    MAX_HP: 1000,
    VEHICLE_RADIUS: 3.6,
    MG_RANGE: 30,
    MG_COOLDOWN: 0.58,
    MG_DAMAGE: 9,
  },

  AUTOCANNON: {
    FIRE_INTERVAL: 0.085,
    SPEED: 145,
    SPREAD: 0.028,
    DAMAGE: 22,
    HEAT_PER_SHOT: 4.6,
    COOL_RATE: 34,
    COOL_DELAY: 0.18,
    OVERHEAT_DURATION: 2.0,
  },

  HOWITZER: {
    COOLDOWN: 3.5,
    FLIGHT_TIME: 0.6,
    BLAST_RADIUS: 18,
    MAX_DAMAGE: 220,
    KNOCKBACK: 26,
    FRIENDLY_FIRE_MAX: 140,
  },

  ZOMBIE: {
    MAX_COUNT: 80,
    NORMAL: {
      HP: 50,
      SPEED: 7.4,
      RADIUS: 1.0,
      BITE_DAMAGE: 9,
      BITE_INTERVAL: 0.85,
    },
    SPRINTER: {
      HP: 36,
      SPEED: 18.2,
      RADIUS: 0.95,
      BITE_DAMAGE: 13,
      BITE_INTERVAL: 0.65,
    },
  },
} as const;
