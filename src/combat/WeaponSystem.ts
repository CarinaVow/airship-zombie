import * as THREE from 'three';
import { GAME_CONFIG, ZombieType } from '../types';
import type { InputManager } from '../input';
import type { SoundFX } from '../audio/SoundFX';
import type { Airship3D } from '../entities/Airship3D';
import type { ZombieManager } from '../entities/ZombieManager';
import type { GameWorld } from '../world/GameWorld';

interface TracerBolt {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  alive: boolean;
}

interface HowitzerProjectile {
  mesh: THREE.Mesh;
  warningGroup: THREE.Group;
  shrinkRing: THREE.Mesh;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  elapsed: number;
  duration: number;
  blastRadius: number;
}

interface ShockwaveEffect {
  sphere: THREE.Mesh;
  ring: THREE.Mesh;
  age: number;
  life: number;
  maxRadius: number;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  gravity: number;
}

interface CraterDecal {
  mesh: THREE.Mesh;
  age: number;
}

/**
 * Handles THREE.Raycaster Y=0 ground aiming, 3D glowing ground reticle,
 * 20mm autocannon tracers & ground sparks, and 105mm parabolic shells with 3D spherical shockwaves.
 */
export class WeaponSystem {
  public readonly group = new THREE.Group();
  public readonly aimWorld = new THREE.Vector3(0, 0, 0);
  public isAimNearConvoy = false;

  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly ndcVec = new THREE.Vector2();

  private readonly reticleGroup = new THREE.Group();
  private readonly reticleOuterMat: THREE.MeshBasicMaterial;
  private readonly reticleInnerMat: THREE.MeshBasicMaterial;

  private readonly tracers: TracerBolt[] = [];
  private readonly shells: HowitzerProjectile[] = [];
  private readonly shockwaves: ShockwaveEffect[] = [];
  private readonly particles: SparkParticle[] = [];
  private readonly craters: CraterDecal[] = [];

  private readonly tracerGeo = new THREE.BoxGeometry(0.2, 0.2, 2.2);
  private readonly tracerMat = new THREE.MeshBasicMaterial({ color: 0xffe47a });
  private readonly shellGeo = new THREE.SphereGeometry(0.45, 10, 10);
  private readonly shellMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  private readonly sparkGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
  private readonly sparkMat = new THREE.MeshBasicMaterial({ color: 0xffcf66 });
  private readonly fireSparkMat = new THREE.MeshBasicMaterial({ color: 0xff7733 });
  private readonly bloodMat = new THREE.MeshBasicMaterial({ color: 0x7ef29d });
  private readonly crimsonBloodMat = new THREE.MeshBasicMaterial({ color: 0xff3b58 });

  private readonly tmpMuzzle = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpSeg = new THREE.Line3();
  private readonly tmpClosest = new THREE.Vector3();
  private readonly tmpZPos = new THREE.Vector3();

  private totalTime = 0;

  constructor() {
    this.reticleOuterMat = new THREE.MeshBasicMaterial({
      color: 0x38f2b8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.reticleInnerMat = new THREE.MeshBasicMaterial({
      color: 0x5ee7ff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    this.buildReticle();
    this.group.add(this.reticleGroup);
  }

  private buildReticle(): void {
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 2.45, 32),
      this.reticleOuterMat,
    );
    outerRing.rotation.x = -Math.PI * 0.5;
    this.reticleGroup.add(outerRing);

    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.78, 24),
      this.reticleInnerMat,
    );
    innerRing.rotation.x = -Math.PI * 0.5;
    this.reticleGroup.add(innerRing);

    const tickGeo = new THREE.PlaneGeometry(1.1, 0.18);
    for (let i = 0; i < 4; i++) {
      const tick = new THREE.Mesh(tickGeo, this.reticleOuterMat);
      tick.rotation.x = -Math.PI * 0.5;
      const angle = (i * Math.PI) / 2;
      tick.rotation.z = angle;
      tick.position.set(Math.cos(angle) * 2.9, 0, Math.sin(angle) * 2.9);
      this.reticleGroup.add(tick);
    }

    this.reticleGroup.position.y = 0.16;
  }

  public reset(): void {
    for (const t of this.tracers) this.group.remove(t.mesh);
    for (const s of this.shells) {
      this.group.remove(s.mesh);
      this.group.remove(s.warningGroup);
    }
    for (const sw of this.shockwaves) {
      this.group.remove(sw.sphere);
      this.group.remove(sw.ring);
    }
    for (const p of this.particles) this.group.remove(p.mesh);
    for (const c of this.craters) this.group.remove(c.mesh);

    this.tracers.length = 0;
    this.shells.length = 0;
    this.shockwaves.length = 0;
    this.particles.length = 0;
    this.craters.length = 0;
    this.aimWorld.set(0, 0, 0);
  }

  public updateAim(camera: THREE.Camera, input: InputManager, world: GameWorld): void {
    this.ndcVec.set(input.ndcX, input.ndcY);
    this.raycaster.setFromCamera(this.ndcVec, camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.aimWorld);
    if (hit) {
      const limit = GAME_CONFIG.WORLD_HALF - 4;
      this.aimWorld.x = THREE.MathUtils.clamp(this.aimWorld.x, -limit, limit);
      this.aimWorld.z = THREE.MathUtils.clamp(this.aimWorld.z, -limit, limit);
      this.aimWorld.y = 0;
    }

    this.isAimNearConvoy = world.isPointNearConvoy(
      this.aimWorld.x,
      this.aimWorld.z,
      GAME_CONFIG.HOWITZER.BLAST_RADIUS * 0.88,
    );

    this.reticleGroup.position.set(this.aimWorld.x, 0.16, this.aimWorld.z);
    if (this.isAimNearConvoy) {
      this.reticleOuterMat.color.setHex(0xff3b4f);
      this.reticleInnerMat.color.setHex(0xff808e);
    } else {
      this.reticleOuterMat.color.setHex(0x38f2b8);
      this.reticleInnerMat.color.setHex(0x5ee7ff);
    }
  }

  public update(
    dt: number,
    input: InputManager,
    airship: Airship3D,
    world: GameWorld,
    zombies: ZombieManager,
    sfx: SoundFX,
    isCombatActive: boolean,
    callbacks: {
      onKill: (type: ZombieType) => void;
      onShellFired: () => void;
      onFriendlyFire: (damage: number) => void;
    },
  ): void {
    this.totalTime += dt;
    this.reticleGroup.visible = isCombatActive;
    this.reticleGroup.rotation.y = this.totalTime * 0.9;

    if (isCombatActive) {
      // 20mm Autocannon (LMB)
      if (input.leftDown && !airship.overheated && airship.fireTimer <= 0) {
        this.fireAutocannon(airship, sfx);
      }

      // 105mm Heavy Howitzer (RMB)
      if (input.consumeRightClick() && airship.howitzerReady) {
        this.fireHowitzer(airship, world, sfx);
        callbacks.onShellFired();
      }
    }

    this.updateTracers(dt, zombies, callbacks.onKill);
    this.updateShells(dt, world, zombies, sfx, callbacks.onKill, callbacks.onFriendlyFire);
    this.updateShockwaves(dt);
    this.updateParticles(dt);
    this.updateCraters(dt);
  }

  private fireAutocannon(airship: Airship3D, sfx: SoundFX): void {
    airship.fireTimer = GAME_CONFIG.AUTOCANNON.FIRE_INTERVAL;
    const muzzle = airship.getMuzzleWorldPos('20mm', this.tmpMuzzle);

    const spread = GAME_CONFIG.AUTOCANNON.SPREAD;
    const target = new THREE.Vector3(
      this.aimWorld.x + (Math.random() - 0.5) * spread * 40,
      0.1,
      this.aimWorld.z + (Math.random() - 0.5) * spread * 40,
    );

    this.tmpDir.subVectors(target, muzzle).normalize();
    const vel = this.tmpDir.clone().multiplyScalar(GAME_CONFIG.AUTOCANNON.SPEED);

    const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat);
    mesh.position.copy(muzzle);
    mesh.lookAt(target);
    this.group.add(mesh);

    this.tracers.push({
      mesh,
      pos: muzzle.clone(),
      prevPos: muzzle.clone(),
      vel,
      age: 0,
      alive: true,
    });

    // Brief muzzle spark at airship gun barrel
    this.spawnParticles(muzzle.x, muzzle.y, muzzle.z, 1, this.sparkMat, 4, 0.08, 0);
    sfx.playAutocannon();

    const triggeredOverheat = airship.addHeat(GAME_CONFIG.AUTOCANNON.HEAT_PER_SHOT);
    if (triggeredOverheat) {
      sfx.playOverheat();
    }
  }

  private fireHowitzer(airship: Airship3D, world: GameWorld, sfx: SoundFX): void {
    airship.howitzerCooldown = GAME_CONFIG.HOWITZER.COOLDOWN;
    world.addCameraShake(0.35);

    const muzzle = airship.getMuzzleWorldPos('105mm', this.tmpMuzzle);
    const target = this.aimWorld.clone();
    const blastRadius = GAME_CONFIG.HOWITZER.BLAST_RADIUS;

    const shellMesh = new THREE.Mesh(this.shellGeo, this.shellMat);
    shellMesh.position.copy(muzzle);
    this.group.add(shellMesh);

    // 3D Shrinking Red Warning Ring on Ground
    const warningGroup = new THREE.Group();
    warningGroup.position.set(target.x, 0.12, target.z);

    const fillDisc = new THREE.Mesh(
      new THREE.CircleGeometry(blastRadius, 36),
      new THREE.MeshBasicMaterial({
        color: 0xff3b4f,
        transparent: true,
        opacity: 0.15,
        side: THREE.DoubleSide,
      }),
    );
    fillDisc.rotation.x = -Math.PI * 0.5;
    warningGroup.add(fillDisc);

    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(blastRadius - 0.35, blastRadius, 40),
      new THREE.MeshBasicMaterial({
        color: 0xff4d63,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      }),
    );
    outerRing.rotation.x = -Math.PI * 0.5;
    warningGroup.add(outerRing);

    const shrinkRing = new THREE.Mesh(
      new THREE.RingGeometry(blastRadius - 0.5, blastRadius, 40),
      new THREE.MeshBasicMaterial({
        color: 0xff808e,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
      }),
    );
    shrinkRing.rotation.x = -Math.PI * 0.5;
    shrinkRing.position.y = 0.03;
    warningGroup.add(shrinkRing);

    this.group.add(warningGroup);

    this.shells.push({
      mesh: shellMesh,
      warningGroup,
      shrinkRing,
      startPos: muzzle.clone(),
      targetPos: target,
      elapsed: 0,
      duration: GAME_CONFIG.HOWITZER.FLIGHT_TIME,
      blastRadius,
    });

    sfx.playHowitzerLaunch();
  }

  private updateTracers(
    dt: number,
    zombies: ZombieManager,
    onKill: (type: ZombieType) => void,
  ): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.age += dt;
      t.prevPos.copy(t.pos);
      t.pos.addScaledVector(t.vel, dt);
      t.mesh.position.copy(t.pos);

      let hitSomething = false;

      // Check segment-sphere collision against active zombies
      this.tmpSeg.set(t.prevPos, t.pos);
      for (const z of zombies.zombies) {
        if (!z.alive) continue;
        this.tmpZPos.set(z.x, z.y + 1.2, z.z);
        this.tmpSeg.closestPointToPoint(this.tmpZPos, true, this.tmpClosest);
        const hitR = z.radius + 0.6;
        if (this.tmpClosest.distanceToSquared(this.tmpZPos) <= hitR * hitR) {
          hitSomething = true;
          const kbDir = t.vel.clone().setY(0).normalize();
          zombies.damageZombie(
            z,
            GAME_CONFIG.AUTOCANNON.DAMAGE,
            kbDir.x * 4.5,
            0,
            kbDir.z * 4.5,
            (killedType, kx, kz) => {
              onKill(killedType);
              this.spawnParticles(
                kx,
                1.1,
                kz,
                7,
                killedType === 'sprinter' ? this.crimsonBloodMat : this.bloodMat,
                9,
                0.35,
                22,
              );
            },
          );
          this.spawnParticles(
            this.tmpClosest.x,
            this.tmpClosest.y,
            this.tmpClosest.z,
            4,
            z.type === 'sprinter' ? this.crimsonBloodMat : this.bloodMat,
            7,
            0.26,
            20,
          );
          break;
        }
      }

      // Ground impact sparks
      if (!hitSomething && t.pos.y <= 0.15) {
        hitSomething = true;
        this.spawnParticles(t.pos.x, 0.15, t.pos.z, 5, this.sparkMat, 11, 0.25, 24);
      }

      if (hitSomething || t.age > 1.4) {
        this.group.remove(t.mesh);
        this.tracers.splice(i, 1);
      }
    }
  }

  private updateShells(
    dt: number,
    world: GameWorld,
    zombies: ZombieManager,
    sfx: SoundFX,
    onKill: (type: ZombieType) => void,
    onFriendlyFire: (damage: number) => void,
  ): void {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.elapsed += dt;
      const p = Math.min(1, s.elapsed / s.duration);

      // Parabolic trajectory from high altitude down to ground target
      s.mesh.position.lerpVectors(s.startPos, s.targetPos, p);
      s.mesh.position.y += Math.sin(p * Math.PI) * 9.5;

      // Shrink warning ring toward center
      const ringScale = Math.max(0.05, 1 - p);
      s.shrinkRing.scale.set(ringScale, ringScale, 1);

      if (p >= 1) {
        this.detonateShell(s, world, zombies, sfx, onKill, onFriendlyFire);
        this.group.remove(s.mesh);
        this.group.remove(s.warningGroup);
        this.shells.splice(i, 1);
      }
    }
  }

  private detonateShell(
    s: HowitzerProjectile,
    world: GameWorld,
    zombies: ZombieManager,
    sfx: SoundFX,
    onKill: (type: ZombieType) => void,
    onFriendlyFire: (damage: number) => void,
  ): void {
    const cx = s.targetPos.x;
    const cz = s.targetPos.z;
    const r = s.blastRadius;

    sfx.playExplosion();
    world.addCameraShake(1.6);

    // 3D Spherical Explosion Shockwave + expanding ground ring
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 14),
      new THREE.MeshBasicMaterial({
        color: 0xffa63b,
        transparent: true,
        opacity: 0.78,
        wireframe: false,
      }),
    );
    sphere.position.set(cx, 0.2, cz);
    this.group.add(sphere);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.84, 1.0, 36),
      new THREE.MeshBasicMaterial({
        color: 0xffd27a,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.set(cx, 0.22, cz);
    this.group.add(ring);

    this.shockwaves.push({ sphere, ring, age: 0, life: 0.48, maxRadius: r });

    // Burst of 3D fiery debris sparks
    this.spawnParticles(cx, 0.6, cz, 26, this.fireSparkMat, 26, 0.55, 28);
    this.spawnParticles(cx, 0.6, cz, 16, this.sparkMat, 22, 0.42, 24);

    // Ground crater decal (keep max 28)
    const crater = new THREE.Mesh(
      new THREE.CircleGeometry(r * 0.42, 20),
      new THREE.MeshBasicMaterial({
        color: 0x05080c,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
      }),
    );
    crater.rotation.x = -Math.PI * 0.5;
    crater.position.set(cx, 0.05, cz);
    this.group.add(crater);
    this.craters.push({ mesh: crater, age: 0 });
    if (this.craters.length > 28) {
      const oldest = this.craters.shift();
      if (oldest) this.group.remove(oldest.mesh);
    }

    // AOE Damage + 3D knockback launch on zombies
    zombies.applyExplosion(
      cx,
      cz,
      r,
      GAME_CONFIG.HOWITZER.MAX_DAMAGE,
      GAME_CONFIG.HOWITZER.KNOCKBACK,
      (killedType, kx, kz) => {
        onKill(killedType);
        this.spawnParticles(
          kx,
          1.4,
          kz,
          5,
          killedType === 'sprinter' ? this.crimsonBloodMat : this.bloodMat,
          12,
          0.35,
          24,
        );
      },
    );

    // Friendly fire check on central convoy
    let maxRatio = 0;
    for (const v of world.vehicles) {
      const dist = Math.hypot(v.x - cx, v.z - cz);
      const effRadius = r + v.radius;
      if (dist <= effRadius) {
        const ratio = Math.max(0.28, 1 - (dist / effRadius) * 0.72);
        if (ratio > maxRatio) maxRatio = ratio;
      }
    }

    if (maxRatio > 0) {
      const ffDmg = Math.round(GAME_CONFIG.HOWITZER.FRIENDLY_FIRE_MAX * maxRatio);
      world.takeConvoyDamage(ffDmg, true);
      sfx.playFriendlyFireAlarm();
      onFriendlyFire(ffDmg);
    }
  }

  private spawnParticles(
    x: number,
    y: number,
    z: number,
    count: number,
    mat: THREE.Material,
    speed: number,
    life: number,
    gravity: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(x, y, z);
      this.group.add(mesh);

      const theta = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.65) * speed;
      this.particles.push({
        mesh,
        vx: Math.cos(theta) * spd,
        vy: (0.25 + Math.random() * 0.85) * speed * 0.6,
        vz: Math.sin(theta) * spd,
        age: 0,
        life: life * (0.7 + Math.random() * 0.5),
        gravity,
      });
    }
  }

  private updateShockwaves(dt: number): void {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      const t = Math.min(1, sw.age / sw.life);
      const eased = 1 - (1 - t) * (1 - t);
      const r = 1 + (sw.maxRadius - 1) * eased;

      sw.sphere.scale.set(r * 0.72, r * 0.58, r * 0.72);
      (sw.sphere.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.72);

      sw.ring.scale.set(r, r, 1);
      (sw.ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.9);

      if (t >= 1) {
        this.group.remove(sw.sphere);
        this.group.remove(sw.ring);
        this.shockwaves.splice(i, 1);
      }
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vy -= p.gravity * dt;
      if (p.mesh.position.y < 0.08) {
        p.mesh.position.y = 0.08;
        p.vy *= -0.3;
      }
      const s = Math.max(0.1, 1 - p.age / p.life);
      p.mesh.scale.setScalar(s);
      if (p.age >= p.life) {
        this.group.remove(p.mesh);
        this.particles.splice(i, 1);
      }
    }
  }

  private updateCraters(dt: number): void {
    for (let i = this.craters.length - 1; i >= 0; i--) {
      const c = this.craters[i];
      c.age += dt;
      if (c.age > 22) {
        const mat = c.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity -= dt * 0.15;
        if (mat.opacity <= 0.02) {
          this.group.remove(c.mesh);
          this.craters.splice(i, 1);
        }
      }
    }
  }
}
