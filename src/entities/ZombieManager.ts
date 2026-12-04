import * as THREE from 'three';
import { GAME_CONFIG, ZombieType } from '../types';
import { getSharedAssets } from '../assets/SharedAssets';
import type { GameWorld } from '../world/GameWorld';

export interface ZombieEntity {
  id: number;
  type: ZombieType;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  speed: number;
  radius: number;
  biteDamage: number;
  biteInterval: number;
  attackCooldown: number;
  walkPhase: number;
  hitFlashTimer: number;
  alive: boolean;
  root: THREE.Group;
  body: THREE.Group;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  torsoMesh: THREE.Mesh;
  headMesh: THREE.Mesh;
}

/**
 * Manages 3D zombie hordes using globally shared geometries/materials,
 * pooled zombie instances, zero zombie shadow casting, and a hard cap of 80 active zombies.
 */
export class ZombieManager {
  public readonly group = new THREE.Group();
  public zombies: ZombieEntity[] = [];

  private readonly normalPool: ZombieEntity[] = [];
  private readonly sprinterPool: ZombieEntity[] = [];

  private nextId = 1;
  private spawnTimer = 0.7;
  private sprinterTimer = 4.5;

  public reset(): void {
    for (const z of this.zombies) {
      this.releaseToPool(z);
    }
    this.zombies = [];
    this.spawnTimer = 0.6;
    this.sprinterTimer = 4.5;

    for (let i = 0; i < 6; i++) {
      this.spawnAtEdge('normal');
    }
  }

  public update(dt: number, world: GameWorld, isCombatActive: boolean): void {
    if (!isCombatActive) return;

    this.updateSpawner(dt, world.repairProgress);

    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (!z.alive) continue;

      if (z.hitFlashTimer > 0) {
        z.hitFlashTimer = Math.max(0, z.hitFlashTimer - dt);
        if (z.hitFlashTimer === 0) {
          this.restoreMaterial(z);
        }
      }

      if (z.attackCooldown > 0) {
        z.attackCooldown = Math.max(0, z.attackCooldown - dt);
      }

      const target = world.getNearestVehicle(z.x, z.z);
      const dx = target.x - z.x;
      const dz = target.z - z.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const dirX = dx / dist;
      const dirZ = dz / dist;

      let sepX = 0;
      let sepZ = 0;
      const sepRadius = z.radius * 2.5;
      const sepRadiusSq = sepRadius * sepRadius;
      const start = Math.max(0, i - 20);
      const end = Math.min(this.zombies.length, i + 20);
      for (let j = start; j < end; j++) {
        if (i === j) continue;
        const other = this.zombies[j];
        if (!other.alive) continue;
        const ox = z.x - other.x;
        const oz = z.z - other.z;
        const d2 = ox * ox + oz * oz;
        if (d2 > 0.001 && d2 < sepRadiusSq) {
          const d = Math.sqrt(d2);
          const push = (sepRadius - d) / sepRadius;
          sepX += (ox / d) * push;
          sepZ += (oz / d) * push;
        }
      }

      const touchDist = target.radius + z.radius + 0.35;
      if (z.y <= 0.15) {
        if (dist > touchDist) {
          const mx = dirX + sepX * 0.75;
          const mz = dirZ + sepZ * 0.75;
          const mLen = Math.hypot(mx, mz) || 1;
          z.x += (mx / mLen) * z.speed * dt;
          z.z += (mz / mLen) * z.speed * dt;
          z.walkPhase += dt * (z.type === 'sprinter' ? 16 : 8);
        } else {
          z.x += sepX * 4.5 * dt;
          z.z += sepZ * 4.5 * dt;
          if (z.attackCooldown <= 0) {
            z.attackCooldown = z.biteInterval;
            world.takeConvoyDamage(z.biteDamage, false);
          }
        }
      }

      z.x += z.vx * dt;
      z.z += z.vz * dt;
      if (z.y > 0 || z.vy > 0) {
        z.y += z.vy * dt;
        z.vy -= 34 * dt;
        if (z.y <= 0) {
          z.y = 0;
          z.vy = 0;
        }
      }

      const kbDamp = Math.exp(-5.5 * dt);
      z.vx *= kbDamp;
      z.vz *= kbDamp;

      const pdx = z.x - target.x;
      const pdz = z.z - target.z;
      const pdist = Math.hypot(pdx, pdz) || 0.001;
      const minDist = target.radius + z.radius - 0.15;
      if (pdist < minDist) {
        z.x = target.x + (pdx / pdist) * minDist;
        z.z = target.z + (pdz / pdist) * minDist;
      }

      z.root.position.set(z.x, z.y, z.z);
      z.root.rotation.y = Math.atan2(dirX, dirZ);

      const sway = Math.sin(z.walkPhase);
      z.body.rotation.z = sway * (z.type === 'sprinter' ? 0.24 : 0.15);
      z.body.position.y = Math.abs(sway) * (z.type === 'sprinter' ? 0.24 : 0.1);
      z.leftArm.rotation.x = -1.15 + sway * 0.35;
      z.rightArm.rotation.x = -1.15 - sway * 0.35;
      z.leftLeg.rotation.x = sway * 0.55;
      z.rightLeg.rotation.x = -sway * 0.55;
    }

    for (let i = this.zombies.length - 1; i >= 0; i--) {
      if (!this.zombies[i].alive) {
        this.releaseToPool(this.zombies[i]);
        this.zombies.splice(i, 1);
      }
    }
  }

  public damageZombie(
    z: ZombieEntity,
    amount: number,
    knockX: number,
    knockY: number,
    knockZ: number,
    onKill: (type: ZombieType, x: number, z: number) => void,
  ): void {
    if (!z.alive) return;
    const assets = getSharedAssets();
    z.hp -= amount;
    z.vx += knockX;
    z.vy += knockY;
    z.vz += knockZ;
    z.hitFlashTimer = 0.09;
    z.torsoMesh.material = assets.zombieFlashMat;
    z.headMesh.material = assets.zombieFlashMat;

    if (z.hp <= 0) {
      z.alive = false;
      onKill(z.type, z.x, z.z);
    }
  }

  public applyExplosion(
    cx: number,
    cz: number,
    radius: number,
    maxDamage: number,
    knockback: number,
    onKill: (type: ZombieType, x: number, z: number) => void,
  ): void {
    for (const z of this.zombies) {
      if (!z.alive) continue;
      const dx = z.x - cx;
      const dz = z.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist <= radius + z.radius) {
        const falloff = Math.max(0.35, 1 - (dist / (radius + z.radius)) * 0.6);
        const dmg = maxDamage * falloff;
        const dirX = dist > 0.01 ? dx / dist : Math.cos(Math.random() * Math.PI * 2);
        const dirZ = dist > 0.01 ? dz / dist : Math.sin(Math.random() * Math.PI * 2);
        const kb = knockback * falloff;
        this.damageZombie(z, dmg, dirX * kb, 8 + 7 * falloff, dirZ * kb, onKill);
      }
    }
  }

  public findClosestTo(x: number, z: number, maxRange: number): ZombieEntity | null {
    let best: ZombieEntity | null = null;
    let bestDistSq = maxRange * maxRange;
    for (const zombie of this.zombies) {
      if (!zombie.alive) continue;
      const dx = zombie.x - x;
      const dz = zombie.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = zombie;
      }
    }
    return best;
  }

  private updateSpawner(dt: number, progress: number): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = Math.max(0.42, 1.15 - progress * 0.72);
      const batch = progress > 0.65 ? 3 : progress > 0.25 ? 2 : 1;
      for (let i = 0; i < batch; i++) {
        this.spawnAtEdge('normal');
      }
    }

    this.sprinterTimer -= dt;
    if (this.sprinterTimer <= 0) {
      this.sprinterTimer = Math.max(2.6, 5.6 - progress * 2.9);
      const count = progress > 0.55 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        this.spawnAtEdge('sprinter');
      }
    }
  }

  private spawnAtEdge(type: ZombieType): void {
    if (this.zombies.length >= GAME_CONFIG.ZOMBIE.MAX_COUNT) {
      return;
    }

    const edgeDist = GAME_CONFIG.WORLD_HALF - 4;
    const edge = Math.floor(Math.random() * 4);
    let x = 0;
    let z = 0;
    if (edge === 0) {
      x = (Math.random() * 2 - 1) * edgeDist;
      z = -edgeDist;
    } else if (edge === 1) {
      x = edgeDist;
      z = (Math.random() * 2 - 1) * edgeDist;
    } else if (edge === 2) {
      x = (Math.random() * 2 - 1) * edgeDist;
      z = edgeDist;
    } else {
      x = -edgeDist;
      z = (Math.random() * 2 - 1) * edgeDist;
    }

    const entity = this.acquireZombie(type);
    const cfg = type === 'sprinter' ? GAME_CONFIG.ZOMBIE.SPRINTER : GAME_CONFIG.ZOMBIE.NORMAL;
    entity.x = x;
    entity.y = 0;
    entity.z = z;
    entity.vx = 0;
    entity.vy = 0;
    entity.vz = 0;
    entity.hp = cfg.HP;
    entity.speed = cfg.SPEED * (0.92 + Math.random() * 0.16);
    entity.attackCooldown = 0;
    entity.walkPhase = Math.random() * Math.PI * 2;
    entity.hitFlashTimer = 0;
    entity.alive = true;
    this.restoreMaterial(entity);
    entity.root.position.set(x, 0, z);
    entity.root.visible = true;

    this.zombies.push(entity);
  }

  private acquireZombie(type: ZombieType): ZombieEntity {
    const pool = type === 'sprinter' ? this.sprinterPool : this.normalPool;
    const reused = pool.pop();
    if (reused) {
      return reused;
    }

    const assets = getSharedAssets();
    const isSprinter = type === 'sprinter';
    const bodyMat = isSprinter ? assets.zombieSprinterMat : assets.zombieNormalMat;
    const limbMat = isSprinter ? assets.zombieSprinterLimbMat : assets.zombieNormalDarkMat;
    const cfg = isSprinter ? GAME_CONFIG.ZOMBIE.SPRINTER : GAME_CONFIG.ZOMBIE.NORMAL;

    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const torsoMesh = new THREE.Mesh(assets.normalTorsoGeo, bodyMat);
    torsoMesh.position.y = 1.25;
    torsoMesh.castShadow = false;
    body.add(torsoMesh);

    const headMesh = new THREE.Mesh(assets.normalHeadGeo, bodyMat);
    headMesh.position.y = 2.08;
    headMesh.castShadow = false;
    body.add(headMesh);

    const leftArm = new THREE.Mesh(assets.armGeo, limbMat);
    leftArm.position.set(-0.56, 1.48, 0.25);
    leftArm.castShadow = false;
    body.add(leftArm);

    const rightArm = new THREE.Mesh(assets.armGeo, limbMat);
    rightArm.position.set(0.56, 1.48, 0.25);
    rightArm.castShadow = false;
    body.add(rightArm);

    const leftLeg = new THREE.Mesh(assets.legGeo, limbMat);
    leftLeg.position.set(-0.24, 0.39, 0);
    leftLeg.castShadow = false;
    body.add(leftLeg);

    const rightLeg = new THREE.Mesh(assets.legGeo, limbMat);
    rightLeg.position.set(0.24, 0.39, 0);
    rightLeg.castShadow = false;
    body.add(rightLeg);

    if (isSprinter) {
      root.scale.set(0.95, 1.06, 0.95);
    }
    this.group.add(root);

    return {
      id: this.nextId++,
      type,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: cfg.HP,
      speed: cfg.SPEED,
      radius: cfg.RADIUS,
      biteDamage: cfg.BITE_DAMAGE,
      biteInterval: cfg.BITE_INTERVAL,
      attackCooldown: 0,
      walkPhase: 0,
      hitFlashTimer: 0,
      alive: true,
      root,
      body,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      torsoMesh,
      headMesh,
    };
  }

  private releaseToPool(z: ZombieEntity): void {
    z.alive = false;
    z.root.visible = false;
    if (z.type === 'sprinter') {
      this.sprinterPool.push(z);
    } else {
      this.normalPool.push(z);
    }
  }

  private restoreMaterial(z: ZombieEntity): void {
    const assets = getSharedAssets();
    const mat = z.type === 'sprinter' ? assets.zombieSprinterMat : assets.zombieNormalMat;
    z.torsoMesh.material = mat;
    z.headMesh.material = mat;
  }
}
