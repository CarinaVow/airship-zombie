import * as THREE from 'three';
import { GAME_CONFIG, ZombieType } from '../types';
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
 * Manages 3D zombie hordes, edge wave spawning, swaying gait animation,
 * convoy biting, hit flashing, and 3D explosion knockback launches.
 */
export class ZombieManager {
  public readonly group = new THREE.Group();
  public zombies: ZombieEntity[] = [];

  private nextId = 1;
  private spawnTimer = 0.7;
  private sprinterTimer = 4.5;

  private readonly normalTorsoGeo = new THREE.BoxGeometry(0.82, 1.05, 0.52);
  private readonly normalHeadGeo = new THREE.BoxGeometry(0.56, 0.56, 0.56);
  private readonly armGeo = new THREE.BoxGeometry(0.24, 0.85, 0.24);
  private readonly legGeo = new THREE.BoxGeometry(0.28, 0.78, 0.28);

  private readonly normalMat = new THREE.MeshStandardMaterial({
    color: 0x5c8b68,
    roughness: 0.78,
  });
  private readonly normalDarkMat = new THREE.MeshStandardMaterial({
    color: 0x3b5c45,
    roughness: 0.85,
  });
  private readonly sprinterMat = new THREE.MeshStandardMaterial({
    color: 0xf22845,
    emissive: 0x8f0d22,
    emissiveIntensity: 0.75,
    roughness: 0.5,
  });
  private readonly sprinterLimbMat = new THREE.MeshStandardMaterial({
    color: 0xa6172d,
    emissive: 0x4f0512,
    emissiveIntensity: 0.5,
    roughness: 0.6,
  });
  private readonly flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  public reset(): void {
    for (const z of this.zombies) {
      this.group.remove(z.root);
    }
    this.zombies = [];
    this.spawnTimer = 0.6;
    this.sprinterTimer = 4.5;

    // Seed initial approaching zombies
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

      // Neighbor separation so hordes spread organically around the armored convoy
      let sepX = 0;
      let sepZ = 0;
      const sepRadius = z.radius * 2.5;
      const sepRadiusSq = sepRadius * sepRadius;
      const start = Math.max(0, i - 24);
      const end = Math.min(this.zombies.length, i + 24);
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

      // Apply knockback velocity & vertical gravity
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

      // Prevent clipping inside vehicle hulls
      const pdx = z.x - target.x;
      const pdz = z.z - target.z;
      const pdist = Math.hypot(pdx, pdz) || 0.001;
      const minDist = target.radius + z.radius - 0.15;
      if (pdist < minDist) {
        z.x = target.x + (pdx / pdist) * minDist;
        z.z = target.z + (pdz / pdist) * minDist;
      }

      // Update 3D transform & left-right swaying gait animation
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

    // Prune dead zombies cleanly
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      if (!this.zombies[i].alive) {
        this.group.remove(this.zombies[i].root);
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
    z.hp -= amount;
    z.vx += knockX;
    z.vy += knockY;
    z.vz += knockZ;
    z.hitFlashTimer = 0.09;
    z.torsoMesh.material = this.flashMat;
    z.headMesh.material = this.flashMat;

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

    const cfg = type === 'sprinter' ? GAME_CONFIG.ZOMBIE.SPRINTER : GAME_CONFIG.ZOMBIE.NORMAL;
    const isSprinter = type === 'sprinter';
    const bodyMat = isSprinter ? this.sprinterMat : this.normalMat;
    const limbMat = isSprinter ? this.sprinterLimbMat : this.normalDarkMat;

    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const torsoMesh = new THREE.Mesh(this.normalTorsoGeo, bodyMat);
    torsoMesh.position.y = 1.25;
    torsoMesh.castShadow = true;
    body.add(torsoMesh);

    const headMesh = new THREE.Mesh(this.normalHeadGeo, bodyMat);
    headMesh.position.y = 2.08;
    headMesh.castShadow = true;
    body.add(headMesh);

    const leftArm = new THREE.Mesh(this.armGeo, limbMat);
    leftArm.position.set(-0.56, 1.48, 0.25);
    leftArm.castShadow = true;
    body.add(leftArm);

    const rightArm = new THREE.Mesh(this.armGeo, limbMat);
    rightArm.position.set(0.56, 1.48, 0.25);
    rightArm.castShadow = true;
    body.add(rightArm);

    const leftLeg = new THREE.Mesh(this.legGeo, limbMat);
    leftLeg.position.set(-0.24, 0.39, 0);
    leftLeg.castShadow = true;
    body.add(leftLeg);

    const rightLeg = new THREE.Mesh(this.legGeo, limbMat);
    rightLeg.position.set(0.24, 0.39, 0);
    rightLeg.castShadow = true;
    body.add(rightLeg);

    if (isSprinter) {
      root.scale.set(0.95, 1.06, 0.95);
    }
    root.position.set(x, 0, z);
    this.group.add(root);

    this.zombies.push({
      id: this.nextId++,
      type,
      x,
      y: 0,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: cfg.HP,
      speed: cfg.SPEED * (0.92 + Math.random() * 0.16),
      radius: cfg.RADIUS,
      biteDamage: cfg.BITE_DAMAGE,
      biteInterval: cfg.BITE_INTERVAL,
      attackCooldown: 0,
      walkPhase: Math.random() * Math.PI * 2,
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
    });
  }

  private restoreMaterial(z: ZombieEntity): void {
    const mat = z.type === 'sprinter' ? this.sprinterMat : this.normalMat;
    z.torsoMesh.material = mat;
    z.headMesh.material = mat;
  }
}
