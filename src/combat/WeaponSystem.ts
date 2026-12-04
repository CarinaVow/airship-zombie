import * as THREE from 'three';
import { GAME_CONFIG, ZombieType } from '../types';
import { getSharedAssets } from '../assets/SharedAssets';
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
  active: boolean;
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
  active: boolean;
}

interface ShockwaveEffect {
  sphere: THREE.Mesh;
  sphereMat: THREE.MeshBasicMaterial;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  maxRadius: number;
  active: boolean;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  gravity: number;
  active: boolean;
}

interface CraterDecal {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  active: boolean;
}

/**
 * Handles THREE.Raycaster Y=0 ground aiming, 3D glowing ground reticle,
 * and pre-allocated pools of tracers, shells, shockwaves, craters, and spark particles
 * using globally shared geometries and materials.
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

  private tracerCursor = 0;
  private particleCursor = 0;
  private craterCursor = 0;
  private shockwaveCursor = 0;

  private readonly tmpMuzzle = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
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
    this.initPools();
  }

  private initPools(): void {
    const assets = getSharedAssets();

    for (let i = 0; i < GAME_CONFIG.EFFECTS.MAX_TRACERS; i++) {
      const mesh = new THREE.Mesh(assets.tracerGeo, assets.tracerMat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.tracers.push({
        mesh,
        pos: new THREE.Vector3(),
        prevPos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        active: false,
      });
    }

    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(assets.shellGeo, assets.shellMat);
      mesh.castShadow = false;
      mesh.visible = false;
      this.group.add(mesh);

      const warningGroup = new THREE.Group();
      warningGroup.visible = false;

      const fillDisc = new THREE.Mesh(assets.warningFillGeo, assets.warningFillMat);
      const outerRing = new THREE.Mesh(assets.warningOuterGeo, assets.warningOuterMat);
      const shrinkRing = new THREE.Mesh(assets.warningShrinkGeo, assets.warningShrinkMat);
      shrinkRing.position.y = 0.03;

      warningGroup.add(fillDisc, outerRing, shrinkRing);
      this.group.add(warningGroup);

      this.shells.push({
        mesh,
        warningGroup,
        shrinkRing,
        startPos: new THREE.Vector3(),
        targetPos: new THREE.Vector3(),
        elapsed: 0,
        duration: GAME_CONFIG.HOWITZER.FLIGHT_TIME,
        blastRadius: GAME_CONFIG.HOWITZER.BLAST_RADIUS,
        active: false,
      });
    }

    for (let i = 0; i < GAME_CONFIG.EFFECTS.MAX_SHOCKWAVES; i++) {
      const sphereMat = new THREE.MeshBasicMaterial({
        color: 0xffa63b,
        transparent: true,
        opacity: 0.78,
      });
      const sphere = new THREE.Mesh(assets.shockwaveSphereGeo, sphereMat);
      sphere.castShadow = false;
      sphere.visible = false;
      this.group.add(sphere);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffd27a,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(assets.shockwaveRingGeo, ringMat);
      ring.castShadow = false;
      ring.visible = false;
      this.group.add(ring);

      this.shockwaves.push({
        sphere,
        sphereMat,
        ring,
        ringMat,
        age: 0,
        life: 0.48,
        maxRadius: GAME_CONFIG.HOWITZER.BLAST_RADIUS,
        active: false,
      });
    }

    for (let i = 0; i < GAME_CONFIG.EFFECTS.MAX_PARTICLES; i++) {
      const mesh = new THREE.Mesh(assets.sparkGeo, assets.sparkMat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.particles.push({
        mesh,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.3,
        gravity: 20,
        active: false,
      });
    }

    for (let i = 0; i < GAME_CONFIG.EFFECTS.MAX_CRATERS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x05080c,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(assets.craterGeo, mat);
      mesh.castShadow = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.craters.push({ mesh, mat, age: 0, active: false });
    }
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
    for (const t of this.tracers) {
      t.active = false;
      t.mesh.visible = false;
    }
    for (const s of this.shells) {
      s.active = false;
      s.mesh.visible = false;
      s.warningGroup.visible = false;
    }
    for (const sw of this.shockwaves) {
      sw.active = false;
      sw.sphere.visible = false;
      sw.ring.visible = false;
    }
    for (const p of this.particles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const c of this.craters) {
      c.active = false;
      c.mesh.visible = false;
    }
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
      if (input.isAutocannonFiring && !airship.overheated && airship.fireTimer <= 0) {
        this.fireAutocannon(airship, sfx);
      }

      if (input.consumeHowitzerTrigger() && airship.howitzerReady) {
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

  private acquireTracer(): TracerBolt {
    for (let i = 0; i < this.tracers.length; i++) {
      if (!this.tracers[i].active) return this.tracers[i];
    }
    const recycled = this.tracers[this.tracerCursor % this.tracers.length];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    return recycled;
  }

  private fireAutocannon(airship: Airship3D, sfx: SoundFX): void {
    const assets = getSharedAssets();
    airship.fireTimer = GAME_CONFIG.AUTOCANNON.FIRE_INTERVAL;
    const muzzle = airship.getMuzzleWorldPos('20mm', this.tmpMuzzle);

    const spread = GAME_CONFIG.AUTOCANNON.SPREAD;
    this.tmpTarget.set(
      this.aimWorld.x + (Math.random() - 0.5) * spread * 40,
      0.1,
      this.aimWorld.z + (Math.random() - 0.5) * spread * 40,
    );

    this.tmpDir.subVectors(this.tmpTarget, muzzle).normalize();

    const bolt = this.acquireTracer();
    bolt.active = true;
    bolt.age = 0;
    bolt.pos.copy(muzzle);
    bolt.prevPos.copy(muzzle);
    bolt.vel.copy(this.tmpDir).multiplyScalar(GAME_CONFIG.AUTOCANNON.SPEED);
    bolt.mesh.position.copy(muzzle);
    bolt.mesh.lookAt(this.tmpTarget);
    bolt.mesh.visible = true;

    this.spawnParticles(muzzle.x, muzzle.y, muzzle.z, 1, assets.sparkMat, 4, 0.08, 0);
    sfx.playAutocannon();

    const triggeredOverheat = airship.addHeat(GAME_CONFIG.AUTOCANNON.HEAT_PER_SHOT);
    if (triggeredOverheat) {
      sfx.playOverheat();
    }
  }

  private fireHowitzer(airship: Airship3D, world: GameWorld, sfx: SoundFX): void {
    const slot = this.shells.find((s) => !s.active);
    if (!slot) return;

    airship.howitzerCooldown = GAME_CONFIG.HOWITZER.COOLDOWN;
    world.addCameraShake(0.35);

    const muzzle = airship.getMuzzleWorldPos('105mm', this.tmpMuzzle);
    const blastRadius = GAME_CONFIG.HOWITZER.BLAST_RADIUS;

    slot.active = true;
    slot.elapsed = 0;
    slot.duration = GAME_CONFIG.HOWITZER.FLIGHT_TIME;
    slot.blastRadius = blastRadius;
    slot.startPos.copy(muzzle);
    slot.targetPos.copy(this.aimWorld);

    slot.mesh.position.copy(muzzle);
    slot.mesh.visible = true;

    slot.warningGroup.position.set(this.aimWorld.x, 0.12, this.aimWorld.z);
    slot.warningGroup.scale.set(blastRadius, 1, blastRadius);
    slot.shrinkRing.scale.set(1, 1, 1);
    slot.warningGroup.visible = true;

    sfx.playHowitzerLaunch();
  }

  private updateTracers(
    dt: number,
    zombies: ZombieManager,
    onKill: (type: ZombieType) => void,
  ): void {
    const assets = getSharedAssets();

    for (const t of this.tracers) {
      if (!t.active) continue;
      t.age += dt;
      t.prevPos.copy(t.pos);
      t.pos.addScaledVector(t.vel, dt);
      t.mesh.position.copy(t.pos);

      let hitSomething = false;

      this.tmpSeg.set(t.prevPos, t.pos);
      for (const z of zombies.zombies) {
        if (!z.alive) continue;
        this.tmpZPos.set(z.x, z.y + 1.2, z.z);
        this.tmpSeg.closestPointToPoint(this.tmpZPos, true, this.tmpClosest);
        const hitR = z.radius + 0.6;
        if (this.tmpClosest.distanceToSquared(this.tmpZPos) <= hitR * hitR) {
          hitSomething = true;
          this.tmpDir.copy(t.vel).setY(0).normalize();
          zombies.damageZombie(
            z,
            GAME_CONFIG.AUTOCANNON.DAMAGE,
            this.tmpDir.x * 4.5,
            0,
            this.tmpDir.z * 4.5,
            (killedType, kx, kz) => {
              onKill(killedType);
              this.spawnParticles(
                kx,
                1.1,
                kz,
                6,
                killedType === 'sprinter' ? assets.crimsonBloodMat : assets.bloodMat,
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
            3,
            z.type === 'sprinter' ? assets.crimsonBloodMat : assets.bloodMat,
            7,
            0.26,
            20,
          );
          break;
        }
      }

      if (!hitSomething && t.pos.y <= 0.15) {
        hitSomething = true;
        this.spawnParticles(t.pos.x, 0.15, t.pos.z, 4, assets.sparkMat, 11, 0.25, 24);
      }

      if (hitSomething || t.age > 1.4) {
        t.active = false;
        t.mesh.visible = false;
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
    for (const s of this.shells) {
      if (!s.active) continue;
      s.elapsed += dt;
      const p = Math.min(1, s.elapsed / s.duration);

      s.mesh.position.lerpVectors(s.startPos, s.targetPos, p);
      s.mesh.position.y += Math.sin(p * Math.PI) * 9.5;

      const ringScale = Math.max(0.05, 1 - p);
      s.shrinkRing.scale.set(ringScale, 1, ringScale);

      if (p >= 1) {
        this.detonateShell(s, world, zombies, sfx, onKill, onFriendlyFire);
        s.active = false;
        s.mesh.visible = false;
        s.warningGroup.visible = false;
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
    const assets = getSharedAssets();
    const cx = s.targetPos.x;
    const cz = s.targetPos.z;
    const r = s.blastRadius;

    sfx.playExplosion();
    world.addCameraShake(1.6);

    // Pooled 3D Spherical Explosion Shockwave + expanding ground ring
    const sw = this.acquireShockwave();
    sw.active = true;
    sw.age = 0;
    sw.maxRadius = r;
    sw.sphereMat.opacity = 0.78;
    sw.ringMat.opacity = 0.9;
    sw.sphere.position.set(cx, 0.2, cz);
    sw.sphere.scale.set(1, 1, 1);
    sw.sphere.visible = true;
    sw.ring.position.set(cx, 0.22, cz);
    sw.ring.scale.set(1, 1, 1);
    sw.ring.visible = true;

    this.spawnParticles(cx, 0.6, cz, 22, assets.fireSparkMat, 26, 0.55, 28);
    this.spawnParticles(cx, 0.6, cz, 14, assets.sparkMat, 22, 0.42, 24);

    // Pooled ground crater decal
    const crater = this.craters[this.craterCursor];
    this.craterCursor = (this.craterCursor + 1) % this.craters.length;
    crater.active = true;
    crater.age = 0;
    crater.mat.opacity = 0.65;
    crater.mesh.position.set(cx, 0.05, cz);
    crater.mesh.scale.set(r * 0.42, 1, r * 0.42);
    crater.mesh.visible = true;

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
          4,
          killedType === 'sprinter' ? assets.crimsonBloodMat : assets.bloodMat,
          12,
          0.35,
          24,
        );
      },
    );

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

  private acquireShockwave(): ShockwaveEffect {
    for (const sw of this.shockwaves) {
      if (!sw.active) return sw;
    }
    const recycled = this.shockwaves[this.shockwaveCursor];
    this.shockwaveCursor = (this.shockwaveCursor + 1) % this.shockwaves.length;
    return recycled;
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
      const slot = this.acquireParticle();
      slot.active = true;
      slot.age = 0;
      slot.life = life * (0.7 + Math.random() * 0.5);
      slot.gravity = gravity;

      const theta = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.65) * speed;
      slot.vx = Math.cos(theta) * spd;
      slot.vy = (0.25 + Math.random() * 0.85) * speed * 0.6;
      slot.vz = Math.sin(theta) * spd;

      slot.mesh.material = mat;
      slot.mesh.position.set(x, y, z);
      slot.mesh.scale.setScalar(1);
      slot.mesh.visible = true;
    }
  }

  private acquireParticle(): SparkParticle {
    for (let i = 0; i < this.particles.length; i++) {
      if (!this.particles[i].active) return this.particles[i];
    }
    const recycled = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    return recycled;
  }

  private updateShockwaves(dt: number): void {
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.age += dt;
      const t = Math.min(1, sw.age / sw.life);
      const eased = 1 - (1 - t) * (1 - t);
      const r = 1 + (sw.maxRadius - 1) * eased;

      sw.sphere.scale.set(r * 0.72, r * 0.58, r * 0.72);
      sw.sphereMat.opacity = Math.max(0, (1 - t) * 0.72);

      sw.ring.scale.set(r, 1, r);
      sw.ringMat.opacity = Math.max(0, (1 - t) * 0.9);

      if (t >= 1) {
        sw.active = false;
        sw.sphere.visible = false;
        sw.ring.visible = false;
      }
    }
  }

  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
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
        p.active = false;
        p.mesh.visible = false;
      }
    }
  }

  private updateCraters(dt: number): void {
    for (const c of this.craters) {
      if (!c.active) continue;
      c.age += dt;
      if (c.age > 22) {
        c.mat.opacity -= dt * 0.15;
        if (c.mat.opacity <= 0.02) {
          c.active = false;
          c.mesh.visible = false;
        }
      }
    }
  }
}
