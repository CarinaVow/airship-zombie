import { GameState, GameStats, ZombieType } from './types';
import { InputManager } from './input';
import { SoundFX } from './audio/SoundFX';
import { GameWorld } from './world/GameWorld';
import { Airship3D } from './entities/Airship3D';
import { ZombieManager } from './entities/ZombieManager';
import { WeaponSystem } from './combat/WeaponSystem';
import { HUD } from './ui/HUD';

/**
 * Coordinates the 3D gunship game loop, state machine (menu -> playing -> victory/defeat),
 * and module interactions across GameWorld, Airship3D, ZombieManager, WeaponSystem, and HUD.
 */
export class GameController {
  private readonly input: InputManager;
  private readonly sfx = new SoundFX();
  private readonly world: GameWorld;
  private readonly airship = new Airship3D();
  private readonly zombies = new ZombieManager();
  private readonly weapons = new WeaponSystem();
  private readonly hud = new HUD();

  private state: GameState = 'menu';
  private stats: GameStats = createEmptyStats();
  private lastTime = 0;
  private rafId = 0;

  private readonly handleResize = (): void => {
    this.world.resize(window.innerWidth, window.innerHeight);
  };

  constructor(canvas: HTMLCanvasElement) {
    this.input = new InputManager(canvas);
    this.world = new GameWorld(canvas);

    this.world.scene.add(this.airship.root);
    this.world.scene.add(this.zombies.group);
    this.world.scene.add(this.weapons.group);

    this.hud.syncState(this.state);
    window.addEventListener('resize', this.handleResize);
  }

  public startLoop(): void {
    this.lastTime = performance.now();
    const tick = (now: number): void => {
      const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.update(dt);
      this.world.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public startGame(): void {
    this.airship.reset();
    this.world.resetConvoy();
    this.zombies.reset();
    this.weapons.reset();
    this.stats = createEmptyStats();
    this.input.leftDown = false;
    this.input.clearTriggers();

    this.state = 'playing';
    this.hud.syncState(this.state);
  }

  public triggerHowitzer(): void {
    if (this.state === 'playing') {
      this.input.triggerHowitzer();
    }
  }

  public toggleMute(): boolean {
    return this.sfx.toggleMute();
  }

  private update(dt: number): void {
    const isPlaying = this.state === 'playing';

    this.weapons.updateAim(this.world.camera, this.input, this.world);

    if (isPlaying) {
      this.stats.elapsedTime += dt;
      this.airship.update(dt, this.input, this.weapons.aimWorld);
    } else {
      this.airship.updateIdle(dt);
    }

    this.zombies.update(dt, this.world, isPlaying);

    this.world.update(
      dt,
      this.airship,
      this.weapons.aimWorld,
      this.zombies,
      isPlaying,
      (killedType) => this.recordKill(killedType),
    );

    this.weapons.update(
      dt,
      this.input,
      this.airship,
      this.world,
      this.zombies,
      this.sfx,
      isPlaying,
      {
        onKill: (killedType) => this.recordKill(killedType),
        onShellFired: () => {
          this.stats.shellsFired += 1;
        },
        onFriendlyFire: (damage) => {
          this.stats.friendlyFireHits += 1;
          this.stats.friendlyFireDamage += damage;
          this.hud.triggerFriendlyFireAlert(damage);
        },
      },
    );

    if (isPlaying) {
      this.hud.update(
        dt,
        this.world.convoyHp,
        this.world.convoyMaxHp,
        this.world.repairElapsed,
        this.stats,
        this.airship,
        this.input.mouseX,
        this.input.mouseY,
        this.weapons.isAimNearConvoy,
        this.input.isTouchAiming,
        this.input.getJoystickState(),
      );

      if (!this.world.isConvoyAlive) {
        this.finishGame('defeat');
      } else if (this.world.repairProgress >= 1) {
        this.finishGame('victory');
      }
    }
  }

  private recordKill(type: ZombieType): void {
    this.stats.kills += 1;
    if (type === 'sprinter') {
      this.stats.sprinterKills += 1;
    } else {
      this.stats.normalKills += 1;
    }
  }

  private finishGame(outcome: 'victory' | 'defeat'): void {
    this.state = outcome;
    this.input.leftDown = false;
    this.input.clearTriggers();
    this.hud.syncState(this.state);
    this.hud.showResult(
      outcome,
      this.world.convoyHp,
      this.world.convoyMaxHp,
      this.world.repairProgress,
      this.stats,
    );
  }

  public destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.input.destroy();
    this.world.destroy();
  }
}

function createEmptyStats(): GameStats {
  return {
    kills: 0,
    normalKills: 0,
    sprinterKills: 0,
    shellsFired: 0,
    friendlyFireHits: 0,
    friendlyFireDamage: 0,
    elapsedTime: 0,
  };
}
