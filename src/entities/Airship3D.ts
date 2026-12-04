import * as THREE from 'three';
import { GAME_CONFIG } from '../types';
import type { InputManager } from '../input';

/**
 * Composite procedural 3D heavy gunship airship hovering at Y=28.
 * Features inertial WASD movement, acceleration-based Pitch/Roll tilt,
 * continuously spinning propellers, real-time shadow casting, and a ventral aiming turret.
 */
export class Airship3D {
  public readonly root = new THREE.Group();
  private readonly bankGroup = new THREE.Group();
  private readonly hullGroup = new THREE.Group();
  private readonly turretYawGroup = new THREE.Group();
  private readonly turretPitchGroup = new THREE.Group();
  private readonly barrel20Mat: THREE.MeshStandardMaterial;
  private readonly muzzle20: THREE.Object3D;
  private readonly muzzle105: THREE.Object3D;
  private readonly propellers: THREE.Group[] = [];

  public x = -22;
  public z = 18;
  public vx = 0;
  public vz = 0;
  private smoothAx = 0;
  private smoothAz = 0;
  private hullYaw = -0.5;
  private hoverPhase = 0;

  // 20mm Autocannon state
  public heat = 0;
  public overheated = false;
  public overheatTimer = 0;
  public fireTimer = 0;
  public coolDelayTimer = 0;

  // 105mm Howitzer state
  public howitzerCooldown = 0;

  constructor() {
    this.barrel20Mat = new THREE.MeshStandardMaterial({
      color: 0x9bb7c4,
      metalness: 0.7,
      roughness: 0.35,
      emissive: 0x000000,
      emissiveIntensity: 0,
    });
    this.muzzle20 = new THREE.Object3D();
    this.muzzle105 = new THREE.Object3D();

    this.buildGeometry();
    this.reset();
  }

  private buildGeometry(): void {
    this.root.add(this.bankGroup);
    this.bankGroup.add(this.hullGroup);

    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x456372,
      roughness: 0.55,
      metalness: 0.25,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x22333d,
      roughness: 0.5,
      metalness: 0.6,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x38f2b8,
      emissive: 0x1e8f6d,
      emissiveIntensity: 0.7,
      roughness: 0.35,
    });

    // Main gas envelope (aligned along local Z axis)
    const envelopeGeo = new THREE.CapsuleGeometry(2.65, 9.2, 8, 18);
    envelopeGeo.rotateX(Math.PI * 0.5);
    const envelope = new THREE.Mesh(envelopeGeo, hullMat);
    envelope.scale.set(1.02, 0.86, 1.0);
    envelope.castShadow = true;
    envelope.receiveShadow = true;
    this.hullGroup.add(envelope);

    // Structural rib rings along envelope
    const ringGeo = new THREE.TorusGeometry(2.66, 0.11, 8, 22);
    for (const rz of [-3.4, -1.2, 1.2, 3.4]) {
      const ring = new THREE.Mesh(ringGeo, darkMetalMat);
      ring.position.z = rz;
      ring.scale.set(1.02, 0.86, 1);
      ring.castShadow = true;
      this.hullGroup.add(ring);
    }

    // Top tactical spine strip
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 9.0), accentMat);
    spine.position.y = 2.25;
    this.hullGroup.add(spine);

    // 4 Tail stabilizer fins
    const vFinGeo = new THREE.BoxGeometry(0.22, 3.4, 2.4);
    const topFin = new THREE.Mesh(vFinGeo, darkMetalMat);
    topFin.position.set(0, 1.6, -5.2);
    topFin.castShadow = true;
    this.hullGroup.add(topFin);

    const hFinGeo = new THREE.BoxGeometry(5.6, 0.22, 2.2);
    const sideFin = new THREE.Mesh(hFinGeo, darkMetalMat);
    sideFin.position.set(0, 0, -5.2);
    sideFin.castShadow = true;
    this.hullGroup.add(sideFin);

    // Ventral armored gondola
    const gondola = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.4, 6.0), darkMetalMat);
    gondola.position.set(0, -2.35, 0.4);
    gondola.castShadow = true;
    gondola.receiveShadow = true;
    this.hullGroup.add(gondola);

    // Forward cockpit glass glow
    const cockpit = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.65, 1.1),
      new THREE.MeshBasicMaterial({ color: 0x5ee7ff }),
    );
    cockpit.position.set(0, -2.2, 3.1);
    this.hullGroup.add(cockpit);

    // Outrigger struts & twin spinning propellers
    const boom = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.36, 0.9), darkMetalMat);
    boom.position.set(0, -0.7, -0.4);
    boom.castShadow = true;
    this.hullGroup.add(boom);

    for (const side of [-1, 1]) {
      const nacelle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.52, 1.8, 10),
        darkMetalMat,
      );
      nacelle.rotation.x = Math.PI * 0.5;
      nacelle.position.set(side * 4.3, -0.7, -0.4);
      nacelle.castShadow = true;
      this.hullGroup.add(nacelle);

      // Rotor assembly (top-mounted ducted lift/thrust propellers)
      const propGroup = new THREE.Group();
      propGroup.position.set(side * 4.3, -0.25, -0.4);
      const bladeMat = new THREE.MeshStandardMaterial({
        color: 0xbfe8dc,
        metalness: 0.5,
        roughness: 0.3,
      });
      const blade1 = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.34), bladeMat);
      const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 3.2), bladeMat);
      blade1.castShadow = true;
      blade2.castShadow = true;
      propGroup.add(blade1, blade2);

      // Subtle rotor disc ring
      const disc = new THREE.Mesh(
        new THREE.RingGeometry(1.45, 1.68, 20),
        new THREE.MeshBasicMaterial({
          color: 0x38f2b8,
          transparent: true,
          opacity: 0.35,
          side: THREE.DoubleSide,
        }),
      );
      disc.rotation.x = Math.PI * 0.5;
      propGroup.add(disc);

      this.hullGroup.add(propGroup);
      this.propellers.push(propGroup);

      // Wingtip navigation light
      const navDot = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 8, 8),
        new THREE.MeshBasicMaterial({ color: side < 0 ? 0xff3b4f : 0x38f2b8 }),
      );
      navDot.position.set(side * 4.5, -0.7, 0.55);
      this.hullGroup.add(navDot);
    }

    // Ventral gimballed dual-weapon turret (independent of hull yaw/tilt)
    this.turretYawGroup.position.set(0, -3.15, 0.4);
    this.root.add(this.turretYawGroup);

    const cupola = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.9, 0.65, 12),
      darkMetalMat,
    );
    cupola.castShadow = true;
    this.turretYawGroup.add(cupola);

    this.turretPitchGroup.position.set(0, -0.15, 0);
    this.turretYawGroup.add(this.turretPitchGroup);

    // Twin 20mm autocannon barrels
    const barrel20Geo = new THREE.CylinderGeometry(0.09, 0.1, 2.3, 8);
    barrel20Geo.rotateX(Math.PI * 0.5);
    for (const bx of [-0.24, 0.24]) {
      const b = new THREE.Mesh(barrel20Geo, this.barrel20Mat);
      b.position.set(bx, 0.12, 1.15);
      b.castShadow = true;
      this.turretPitchGroup.add(b);
    }
    this.muzzle20.position.set(0, 0.12, 2.35);
    this.turretPitchGroup.add(this.muzzle20);

    // 105mm heavy howitzer barrel
    const barrel105Geo = new THREE.CylinderGeometry(0.18, 0.22, 2.6, 10);
    barrel105Geo.rotateX(Math.PI * 0.5);
    const barrel105Mat = new THREE.MeshStandardMaterial({
      color: 0x5c6f78,
      metalness: 0.75,
      roughness: 0.3,
      emissive: 0x4d2a00,
      emissiveIntensity: 0.35,
    });
    const b105 = new THREE.Mesh(barrel105Geo, barrel105Mat);
    b105.position.set(0, -0.25, 1.3);
    b105.castShadow = true;
    this.turretPitchGroup.add(b105);

    this.muzzle105.position.set(0, -0.25, 2.65);
    this.turretPitchGroup.add(this.muzzle105);
  }

  public reset(): void {
    this.x = -22;
    this.z = 18;
    this.vx = 0;
    this.vz = 0;
    this.smoothAx = 0;
    this.smoothAz = 0;
    this.hullYaw = -0.5;
    this.hoverPhase = 0;
    this.heat = 0;
    this.overheated = false;
    this.overheatTimer = 0;
    this.fireTimer = 0;
    this.coolDelayTimer = 0;
    this.howitzerCooldown = 0;

    this.bankGroup.rotation.set(0, 0, 0);
    this.hullGroup.rotation.set(0, this.hullYaw, 0);
    this.root.position.set(this.x, GAME_CONFIG.AIRSHIP.ALTITUDE, this.z);
    this.updateBarrelHeatVisual();
  }

  public get howitzerReady(): boolean {
    return this.howitzerCooldown <= 0;
  }

  public get howitzerProgress(): number {
    if (this.howitzerCooldown <= 0) return 1;
    return Math.max(0, 1 - this.howitzerCooldown / GAME_CONFIG.HOWITZER.COOLDOWN);
  }

  public updateIdle(dt: number): void {
    this.hoverPhase += dt * GAME_CONFIG.AIRSHIP.HOVER_FREQ;
    this.root.position.set(
      this.x,
      GAME_CONFIG.AIRSHIP.ALTITUDE + Math.sin(this.hoverPhase) * 0.45,
      this.z,
    );
    this.spinPropellers(dt, 14);
  }

  public update(dt: number, input: InputManager, aimWorld: THREE.Vector3): void {
    this.hoverPhase += dt * GAME_CONFIG.AIRSHIP.HOVER_FREQ;
    this.spinPropellers(dt, 24);

    // 1. Inertial WASD flight physics with exponential damping
    const prevVx = this.vx;
    const prevVz = this.vz;
    const move = input.getMoveVector();

    this.vx += move.x * GAME_CONFIG.AIRSHIP.ACCEL * dt;
    this.vz += move.z * GAME_CONFIG.AIRSHIP.ACCEL * dt;

    const damping = Math.exp(-GAME_CONFIG.AIRSHIP.DRAG * dt);
    this.vx *= damping;
    this.vz *= damping;

    const speed = Math.hypot(this.vx, this.vz);
    if (speed > GAME_CONFIG.AIRSHIP.MAX_SPEED) {
      const scale = GAME_CONFIG.AIRSHIP.MAX_SPEED / speed;
      this.vx *= scale;
      this.vz *= scale;
    }

    this.x += this.vx * dt;
    this.z += this.vz * dt;

    const bound = GAME_CONFIG.AIRSHIP.BOUNDS;
    if (this.x < -bound) {
      this.x = -bound;
      this.vx = Math.max(0, this.vx * -0.35);
    } else if (this.x > bound) {
      this.x = bound;
      this.vx = Math.min(0, this.vx * -0.35);
    }
    if (this.z < -bound) {
      this.z = -bound;
      this.vz = Math.max(0, this.vz * -0.35);
    } else if (this.z > bound) {
      this.z = bound;
      this.vz = Math.min(0, this.vz * -0.35);
    }

    // 2. Acceleration-driven Pitch & Roll tilt + smooth heading yaw
    const instAx = dt > 0.0001 ? (this.vx - prevVx) / dt : 0;
    const instAz = dt > 0.0001 ? (this.vz - prevVz) / dt : 0;
    const tiltLerp = 1 - Math.exp(-6.5 * dt);
    this.smoothAx += (instAx - this.smoothAx) * tiltLerp;
    this.smoothAz += (instAz - this.smoothAz) * tiltLerp;

    const maxTilt = GAME_CONFIG.AIRSHIP.MAX_TILT;
    const pitch = THREE.MathUtils.clamp(this.smoothAz * 0.0042, -maxTilt, maxTilt);
    const roll = THREE.MathUtils.clamp(-this.smoothAx * 0.0042, -maxTilt, maxTilt);
    this.bankGroup.rotation.set(pitch, 0, roll);

    if (speed > 2.4) {
      const desiredYaw = Math.atan2(this.vx, this.vz);
      this.hullYaw = rotateToward(this.hullYaw, desiredYaw, dt * 2.4);
      this.hullGroup.rotation.y = this.hullYaw;
    }

    this.root.position.set(
      this.x,
      GAME_CONFIG.AIRSHIP.ALTITUDE + Math.sin(this.hoverPhase) * 0.45,
      this.z,
    );

    // 3. Aim ventral turret toward 3D ground raycast target
    const turretWorldY = this.root.position.y - 3.3;
    const dx = aimWorld.x - this.x;
    const dz = aimWorld.z - this.z;
    const dy = aimWorld.y - turretWorldY;
    const horizDist = Math.hypot(dx, dz) || 0.001;

    this.turretYawGroup.rotation.y = Math.atan2(dx, dz);
    this.turretPitchGroup.rotation.x = -Math.atan2(dy, horizDist);

    // 4. Cool down weapons (firing itself is driven by WeaponSystem)
    this.fireTimer = Math.max(0, this.fireTimer - dt);
    this.howitzerCooldown = Math.max(0, this.howitzerCooldown - dt);

    if (this.overheated) {
      this.overheatTimer -= dt;
      this.heat = Math.max(
        0,
        (this.overheatTimer / GAME_CONFIG.AUTOCANNON.OVERHEAT_DURATION) * 100,
      );
      if (this.overheatTimer <= 0) {
        this.overheated = false;
        this.overheatTimer = 0;
        this.heat = 0;
      }
    } else if (!input.leftDown) {
      this.coolDelayTimer = Math.max(0, this.coolDelayTimer - dt);
      if (this.coolDelayTimer <= 0 && this.heat > 0) {
        this.heat = Math.max(0, this.heat - GAME_CONFIG.AUTOCANNON.COOL_RATE * dt);
      }
    }

    this.updateBarrelHeatVisual();
  }

  public addHeat(amount: number): boolean {
    this.coolDelayTimer = GAME_CONFIG.AUTOCANNON.COOL_DELAY;
    this.heat = Math.min(100, this.heat + amount);
    if (this.heat >= 100) {
      this.overheated = true;
      this.overheatTimer = GAME_CONFIG.AUTOCANNON.OVERHEAT_DURATION;
      return true;
    }
    return false;
  }

  public getMuzzleWorldPos(weapon: '20mm' | '105mm', out = new THREE.Vector3()): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    const target = weapon === '20mm' ? this.muzzle20 : this.muzzle105;
    return target.getWorldPosition(out);
  }

  private spinPropellers(dt: number, speed: number): void {
    for (let i = 0; i < this.propellers.length; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      this.propellers[i].rotation.y += dir * speed * dt;
    }
  }

  private updateBarrelHeatVisual(): void {
    const ratio = Math.min(1, this.heat / 100);
    if (this.overheated || ratio > 0.35) {
      this.barrel20Mat.emissive.setRGB(1.0, Math.max(0.15, 0.65 - ratio * 0.5), 0.05);
      this.barrel20Mat.emissiveIntensity = this.overheated ? 1.8 : ratio * 1.4;
    } else {
      this.barrel20Mat.emissiveIntensity = 0;
    }
  }
}

function rotateToward(current: number, target: number, maxStep: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}
