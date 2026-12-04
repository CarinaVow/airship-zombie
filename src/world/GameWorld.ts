import * as THREE from 'three';
import { GAME_CONFIG, ZombieType } from '../types';
import { getSharedAssets } from '../assets/SharedAssets';
import type { Airship3D } from '../entities/Airship3D';
import type { ZombieManager } from '../entities/ZombieManager';

export interface ConvoyVehicle {
  id: number;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  isRepairTruck: boolean;
  mgCooldown: number;
  turretGroup: THREE.Group;
  hullMesh: THREE.Mesh;
}

interface ConvoyTracer {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  active: boolean;
}

interface WeldSpark {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  active: boolean;
}

/**
 * Owns the Three.js Scene, adaptive AC-130 angled follow camera, shadow-mapped lighting,
 * FogExp2, 200x200 procedural ruined city terrain, low-poly ruins, and the central 3-vehicle convoy.
 */
export class GameWorld {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;

  public readonly vehicles: ConvoyVehicle[] = [];
  public convoyHp: number = GAME_CONFIG.CONVOY.MAX_HP;
  public readonly convoyMaxHp: number = GAME_CONFIG.CONVOY.MAX_HP;
  public repairElapsed = 0;

  private readonly convoyGroup = new THREE.Group();
  private readonly convoyPointLights: THREE.PointLight[] = [];
  private readonly perimeterRing: THREE.Mesh;
  private readonly convoyTracers: ConvoyTracer[] = [];
  private readonly weldSparks: WeldSpark[] = [];

  private readonly hullNormalMat = new THREE.MeshStandardMaterial({
    color: 0x294045,
    roughness: 0.6,
    metalness: 0.35,
  });
  private readonly hullRepairMat = new THREE.MeshStandardMaterial({
    color: 0x2d4a57,
    roughness: 0.55,
    metalness: 0.35,
  });
  private readonly hullFlashMat = new THREE.MeshBasicMaterial({ color: 0xff4d63 });

  private camTargetX = 0;
  private camTargetZ = 0;
  private shakeIntensity = 0;
  private friendlyFlashTimer = 0;
  private weldTimer = 0;
  private totalTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    const w = window.innerWidth;
    const h = window.innerHeight;

    this.scene.background = new THREE.Color(0x071018);
    this.scene.fog = new THREE.FogExp2(0x08131d, 0.0065);

    this.camera = new THREE.PerspectiveCamera(46, w / Math.max(1, h), 1, 420);
    this.camera.position.set(0, 66, 44);
    this.camera.lookAt(0, 5, -2);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, GAME_CONFIG.RENDER.MAX_PIXEL_RATIO),
    );
    this.renderer.setSize(w, h, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.setupLights();
    this.buildGround();
    this.buildRuinedBuildings();

    this.perimeterRing = new THREE.Mesh(
      new THREE.RingGeometry(15.2, 15.65, 48),
      new THREE.MeshBasicMaterial({
        color: 0x38f2b8,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
      }),
    );
    this.perimeterRing.rotation.x = -Math.PI * 0.5;
    this.perimeterRing.position.y = 0.08;
    this.scene.add(this.perimeterRing);

    this.scene.add(this.convoyGroup);
    this.buildConvoy();
    this.initEffectPools();
  }

  private initEffectPools(): void {
    const assets = getSharedAssets();

    for (let i = 0; i < 8; i++) {
      const mesh = new THREE.Mesh(assets.convoyTracerGeo, assets.convoyTracerMat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      this.scene.add(mesh);
      this.convoyTracers.push({ mesh, age: 0, life: 0.065, active: false });
    }

    for (let i = 0; i < GAME_CONFIG.EFFECTS.MAX_WELD_SPARKS; i++) {
      const mesh = new THREE.Mesh(assets.weldSparkGeo, assets.weldSparkMat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      this.scene.add(mesh);
      this.weldSparks.push({ mesh, vx: 0, vy: 0, vz: 0, age: 0, active: false });
    }
  }

  public get repairProgress(): number {
    return Math.min(1, this.repairElapsed / GAME_CONFIG.REPAIR_DURATION);
  }

  public get isConvoyAlive(): boolean {
    return this.convoyHp > 0;
  }

  public resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, GAME_CONFIG.RENDER.MAX_PIXEL_RATIO),
    );
    this.renderer.setSize(w, h, false);
  }

  public resetConvoy(): void {
    this.convoyHp = this.convoyMaxHp;
    this.repairElapsed = 0;
    this.friendlyFlashTimer = 0;
    this.shakeIntensity = 0;
    this.camTargetX = -8;
    this.camTargetZ = 6;

    for (const v of this.vehicles) {
      v.mgCooldown = 0.25 + v.id * 0.15;
      v.hullMesh.material = v.isRepairTruck ? this.hullRepairMat : this.hullNormalMat;
    }
    for (const t of this.convoyTracers) {
      t.active = false;
      t.mesh.visible = false;
    }
    for (const s of this.weldSparks) {
      s.active = false;
      s.mesh.visible = false;
    }
  }

  public addCameraShake(amount: number): void {
    this.shakeIntensity = Math.min(2.6, this.shakeIntensity + amount);
  }

  public takeConvoyDamage(amount: number, isFriendlyFire: boolean): void {
    if (amount <= 0 || this.convoyHp <= 0) return;
    this.convoyHp = Math.max(0, this.convoyHp - amount);
    if (isFriendlyFire) {
      this.friendlyFlashTimer = 0.45;
      for (const v of this.vehicles) {
        v.hullMesh.material = this.hullFlashMat;
      }
    }
  }

  public isPointNearConvoy(x: number, z: number, margin: number): boolean {
    for (const v of this.vehicles) {
      const dx = x - v.x;
      const dz = z - v.z;
      const limit = v.radius + margin;
      if (dx * dx + dz * dz <= limit * limit) return true;
    }
    return false;
  }

  public getNearestVehicle(x: number, z: number): ConvoyVehicle {
    let best = this.vehicles[0];
    let bestDistSq = Infinity;
    for (const v of this.vehicles) {
      const dx = v.x - x;
      const dz = v.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = v;
      }
    }
    return best;
  }

  public update(
    dt: number,
    airship: Airship3D,
    aimWorld: THREE.Vector3,
    zombieManager: ZombieManager,
    isCombatActive: boolean,
    onConvoyKill: (type: ZombieType, x: number, z: number) => void,
  ): void {
    this.totalTime += dt;

    for (let i = 0; i < this.convoyPointLights.length; i++) {
      const pulse = 0.75 + 0.55 * Math.sin(this.totalTime * 5.2 + i * Math.PI);
      this.convoyPointLights[i].intensity = 10 * pulse;
    }

    if (this.friendlyFlashTimer > 0) {
      this.friendlyFlashTimer = Math.max(0, this.friendlyFlashTimer - dt);
      if (this.friendlyFlashTimer === 0) {
        for (const v of this.vehicles) {
          v.hullMesh.material = v.isRepairTruck ? this.hullRepairMat : this.hullNormalMat;
        }
      }
    }

    const ringMat = this.perimeterRing.material as THREE.MeshBasicMaterial;
    if (this.friendlyFlashTimer > 0) {
      ringMat.color.setHex(0xff3b4f);
      ringMat.opacity = 0.68;
    } else {
      ringMat.color.setHex(0x38f2b8);
      ringMat.opacity = 0.25;
    }

    if (isCombatActive && this.isConvoyAlive) {
      this.repairElapsed = Math.min(GAME_CONFIG.REPAIR_DURATION, this.repairElapsed + dt);
      this.updateConvoyDefenses(dt, zombieManager, onConvoyKill);
      this.updateWeldSparks(dt);
    }

    this.updateConvoyTracers(dt);
    this.updateCamera(dt, airship, aimWorld, isCombatActive);
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public destroy(): void {
    this.renderer.dispose();
  }

  private updateCamera(
    dt: number,
    airship: Airship3D,
    aimWorld: THREE.Vector3,
    isCombatActive: boolean,
  ): void {
    const desiredX = isCombatActive
      ? THREE.MathUtils.clamp(airship.x * 0.78 + aimWorld.x * 0.12, -56, 56)
      : Math.sin(this.totalTime * 0.25) * 14;
    const desiredZ = isCombatActive
      ? THREE.MathUtils.clamp(airship.z * 0.78 + aimWorld.z * 0.12, -56, 56)
      : Math.cos(this.totalTime * 0.25) * 10;

    const damp = 1 - Math.exp(-4.2 * dt);
    this.camTargetX += (desiredX - this.camTargetX) * damp;
    this.camTargetZ += (desiredZ - this.camTargetZ) * damp;

    // Pull camera back gently on narrow portrait mobile screens so horizontal battlefield remains visible
    const portraitFactor = this.camera.aspect < 1 ? Math.min(1.5, 1 / Math.max(0.55, this.camera.aspect)) : 1;
    const camY = 66 * (0.85 + 0.15 * portraitFactor);
    const camZOffset = 44 * (0.85 + 0.15 * portraitFactor);

    let shakeX = 0;
    let shakeY = 0;
    let shakeZ = 0;
    if (this.shakeIntensity > 0.02) {
      shakeX = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      shakeY = (Math.random() - 0.5) * 1.4 * this.shakeIntensity;
      shakeZ = (Math.random() - 0.5) * 2 * this.shakeIntensity;
    }
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 4.8);

    this.camera.position.set(
      this.camTargetX + shakeX,
      camY + shakeY,
      this.camTargetZ + camZOffset + shakeZ,
    );
    this.camera.lookAt(this.camTargetX, 5, this.camTargetZ - 2);
  }

  private updateConvoyDefenses(
    dt: number,
    zombieManager: ZombieManager,
    onConvoyKill: (type: ZombieType, x: number, z: number) => void,
  ): void {
    for (const v of this.vehicles) {
      v.mgCooldown = Math.max(0, v.mgCooldown - dt);
      const target = zombieManager.findClosestTo(v.x, v.z, GAME_CONFIG.CONVOY.MG_RANGE);
      if (!target) continue;

      const dx = target.x - v.x;
      const dz = target.z - v.z;
      v.turretGroup.rotation.y = Math.atan2(dx, dz);

      if (v.mgCooldown <= 0) {
        v.mgCooldown = GAME_CONFIG.CONVOY.MG_COOLDOWN + Math.random() * 0.14;
        const dist = Math.hypot(dx, dz) || 1;

        const slot = this.convoyTracers.find((t) => !t.active);
        if (slot) {
          slot.active = true;
          slot.age = 0;
          slot.mesh.visible = true;
          slot.mesh.scale.set(1, 1, dist);
          slot.mesh.position.set((v.x + target.x) * 0.5, 2.4, (v.z + target.z) * 0.5);
          slot.mesh.lookAt(target.x, 1.3, target.z);
        }

        zombieManager.damageZombie(
          target,
          GAME_CONFIG.CONVOY.MG_DAMAGE,
          (dx / dist) * 2.5,
          0,
          (dz / dist) * 2.5,
          onConvoyKill,
        );
      }
    }
  }

  private updateConvoyTracers(dt: number): void {
    for (const t of this.convoyTracers) {
      if (!t.active) continue;
      t.age += dt;
      if (t.age >= t.life) {
        t.active = false;
        t.mesh.visible = false;
      }
    }
  }

  private updateWeldSparks(dt: number): void {
    const truck = this.vehicles[1];
    this.weldTimer -= dt;
    if (truck && this.weldTimer <= 0) {
      this.weldTimer = 0.16 + Math.random() * 0.2;
      let spawned = 0;
      for (const s of this.weldSparks) {
        if (s.active) continue;
        s.active = true;
        s.age = 0;
        const angle = Math.random() * Math.PI * 2;
        const spd = 2.5 + Math.random() * 4;
        s.vx = Math.cos(angle) * spd;
        s.vy = 3.5 + Math.random() * 3.5;
        s.vz = Math.sin(angle) * spd;
        s.mesh.position.set(truck.x, 2.5, truck.z);
        s.mesh.visible = true;
        spawned++;
        if (spawned >= 2) break;
      }
    }

    for (const s of this.weldSparks) {
      if (!s.active) continue;
      s.age += dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.vy -= 18 * dt;
      if (s.age > 0.35 || s.mesh.position.y < 0.05) {
        s.active = false;
        s.mesh.visible = false;
      }
    }
  }

  private setupLights(): void {
    const ambient = new THREE.AmbientLight(0x28414f, 0.95);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0x4b879e, 0x101820, 0.75);
    this.scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xc2f0e4, 1.9);
    dirLight.position.set(42, 74, 34);
    dirLight.castShadow = true;
    const smSize = GAME_CONFIG.RENDER.SHADOW_MAP_SIZE;
    dirLight.shadow.mapSize.set(smSize, smSize);
    dirLight.shadow.camera.near = 10;
    dirLight.shadow.camera.far = 190;
    const d = 95;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    dirLight.shadow.bias = -0.0005;
    dirLight.shadow.normalBias = 0.05;
    this.scene.add(dirLight);
  }

  private buildGround(): void {
    const texCanvas = document.createElement('canvas');
    texCanvas.width = 1024;
    texCanvas.height = 1024;
    const ctx = texCanvas.getContext('2d');

    if (ctx) {
      ctx.fillStyle = '#0c161f';
      ctx.fillRect(0, 0, 1024, 1024);

      ctx.fillStyle = '#14222e';
      ctx.fillRect(0, 448, 1024, 128);
      ctx.fillRect(448, 0, 128, 1024);

      ctx.beginPath();
      ctx.arc(512, 512, 118, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(94, 231, 255, 0.25)';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(160, 195, 210, 0.2)';
      ctx.lineWidth = 3;
      ctx.setLineDash([28, 22]);
      ctx.beginPath();
      ctx.moveTo(0, 512);
      ctx.lineTo(390, 512);
      ctx.moveTo(634, 512);
      ctx.lineTo(1024, 512);
      ctx.moveTo(512, 0);
      ctx.lineTo(512, 390);
      ctx.moveTo(512, 634);
      ctx.lineTo(512, 1024);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = 'rgba(56, 242, 184, 0.14)';
      ctx.lineWidth = 1.5;
      const step = 1024 / 20;
      for (let i = 0; i <= 20; i++) {
        const pos = i * step;
        ctx.beginPath();
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, 1024);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, pos);
        ctx.lineTo(1024, pos);
        ctx.stroke();
      }
    }

    const texture = new THREE.CanvasTexture(texCanvas);
    texture.anisotropy = 2;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(GAME_CONFIG.WORLD_SIZE, GAME_CONFIG.WORLD_SIZE),
      new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.92,
        metalness: 0.08,
      }),
    );
    ground.rotation.x = -Math.PI * 0.5;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  private buildRuinedBuildings(): void {
    let seed = 918273;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x1c2b38,
      roughness: 0.9,
      metalness: 0.08,
    });
    const slabMat = new THREE.MeshStandardMaterial({
      color: 0x263847,
      roughness: 0.85,
      metalness: 0.1,
    });

    const ruinsGroup = new THREE.Group();
    const sectors = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];

    for (const [sx, sz] of sectors) {
      for (let i = 0; i < 8; i++) {
        const bx = sx * (24 + rand() * 58);
        const bz = sz * (24 + rand() * 58);
        const w = 6 + rand() * 8;
        const d = 6 + rand() * 8;
        const h1 = 3.5 + rand() * 7.5;
        const h2 = 2.5 + rand() * 5.5;

        const block = new THREE.Group();
        block.position.set(bx, 0, bz);
        block.rotation.y = (rand() - 0.5) * 0.35;

        const wallA = new THREE.Mesh(new THREE.BoxGeometry(w, h1, 1.1), wallMat);
        wallA.position.set(0, h1 * 0.5, -d * 0.45);
        wallA.castShadow = true;
        wallA.receiveShadow = true;
        block.add(wallA);

        const wallB = new THREE.Mesh(new THREE.BoxGeometry(1.1, h2, d), wallMat);
        wallB.position.set(-w * 0.45, h2 * 0.5, 0);
        wallB.castShadow = true;
        wallB.receiveShadow = true;
        block.add(wallB);

        const slab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, 0.7, d * 0.6), slabMat);
        slab.position.set(w * 0.1, 0.35, d * 0.1);
        slab.rotation.z = (rand() - 0.5) * 0.18;
        slab.castShadow = true;
        slab.receiveShadow = true;
        block.add(slab);

        ruinsGroup.add(block);
      }
    }

    this.scene.add(ruinsGroup);
  }

  private buildConvoy(): void {
    const specs = [
      { id: 0, x: 0, z: -8.5, yaw: Math.PI, isRepairTruck: false },
      { id: 1, x: -8.2, z: 5.5, yaw: 0.75, isRepairTruck: true },
      { id: 2, x: 8.2, z: 5.5, yaw: -0.75, isRepairTruck: false },
    ];

    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x131d24,
      roughness: 0.75,
      metalness: 0.3,
    });
    const turretMat = new THREE.MeshStandardMaterial({
      color: 0x416068,
      roughness: 0.5,
      metalness: 0.5,
    });

    for (const s of specs) {
      const vGroup = new THREE.Group();
      vGroup.position.set(s.x, 0, s.z);
      vGroup.rotation.y = s.yaw;

      const hullMat = s.isRepairTruck ? this.hullRepairMat : this.hullNormalMat;
      const hullMesh = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.8, 6.2), hullMat);
      hullMesh.position.y = 1.35;
      hullMesh.castShadow = true;
      hullMesh.receiveShadow = true;
      vGroup.add(hullMesh);

      for (const wx of [-1.85, 1.85]) {
        const tread = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.0, 5.6), darkMat);
        tread.position.set(wx, 0.55, 0);
        tread.castShadow = true;
        vGroup.add(tread);
      }

      const beaconColor = s.isRepairTruck ? 0x5ee7ff : 0xffb02e;
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 8, 8),
        new THREE.MeshBasicMaterial({ color: beaconColor }),
      );
      beacon.position.set(0, 2.45, -1.5);
      vGroup.add(beacon);

      const headMat = new THREE.MeshBasicMaterial({ color: 0xd8fff5 });
      for (const hx of [-1.05, 1.05]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.25, 0.15), headMat);
        hl.position.set(hx, 1.3, 3.12);
        vGroup.add(hl);
      }

      const turretGroup = new THREE.Group();
      turretGroup.position.set(s.x, 2.45, s.z);
      const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 0.55, 10), turretMat);
      cupola.castShadow = true;
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 2.0), turretMat);
      barrel.position.set(0, 0.08, 1.1);
      barrel.castShadow = true;
      turretGroup.add(cupola, barrel);
      this.convoyGroup.add(turretGroup);

      this.convoyGroup.add(vGroup);
      this.vehicles.push({
        id: s.id,
        x: s.x,
        z: s.z,
        yaw: s.yaw,
        radius: GAME_CONFIG.CONVOY.VEHICLE_RADIUS,
        isRepairTruck: s.isRepairTruck,
        mgCooldown: 0.25 + s.id * 0.15,
        turretGroup,
        hullMesh,
      });
    }

    const amberLight = new THREE.PointLight(0xffa438, 10, 26, 1.6);
    amberLight.position.set(4, 5.5, -2);
    this.scene.add(amberLight);
    this.convoyPointLights.push(amberLight);

    const cyanLight = new THREE.PointLight(0x4be6ff, 10, 26, 1.6);
    cyanLight.position.set(-6, 5.5, 5);
    this.scene.add(cyanLight);
    this.convoyPointLights.push(cyanLight);
  }
}
