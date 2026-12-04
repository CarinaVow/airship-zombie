import * as THREE from 'three';

/**
 * Global singleton store of shared Three.js geometries and materials so
 * zombies, bullets, shockwaves, craters, and particles never allocate new GPU
 * geometries or shared materials during gameplay.
 */
class SharedAssetsStore {
  // Zombie geometries & materials
  public readonly normalTorsoGeo = new THREE.BoxGeometry(0.82, 1.05, 0.52);
  public readonly normalHeadGeo = new THREE.BoxGeometry(0.56, 0.56, 0.56);
  public readonly armGeo = new THREE.BoxGeometry(0.24, 0.85, 0.24);
  public readonly legGeo = new THREE.BoxGeometry(0.28, 0.78, 0.28);

  public readonly zombieNormalMat = new THREE.MeshStandardMaterial({
    color: 0x5c8b68,
    roughness: 0.78,
  });
  public readonly zombieNormalDarkMat = new THREE.MeshStandardMaterial({
    color: 0x3b5c45,
    roughness: 0.85,
  });
  public readonly zombieSprinterMat = new THREE.MeshStandardMaterial({
    color: 0xf22845,
    emissive: 0x8f0d22,
    emissiveIntensity: 0.75,
    roughness: 0.5,
  });
  public readonly zombieSprinterLimbMat = new THREE.MeshStandardMaterial({
    color: 0xa6172d,
    emissive: 0x4f0512,
    emissiveIntensity: 0.5,
    roughness: 0.6,
  });
  public readonly zombieFlashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  // Projectiles & convoy tracers
  public readonly tracerGeo = new THREE.BoxGeometry(0.2, 0.2, 2.2);
  public readonly tracerMat = new THREE.MeshBasicMaterial({ color: 0xffe47a });
  public readonly shellGeo = new THREE.SphereGeometry(0.45, 10, 10);
  public readonly shellMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  public readonly convoyTracerGeo = new THREE.BoxGeometry(0.14, 0.14, 1);
  public readonly convoyTracerMat = new THREE.MeshBasicMaterial({ color: 0x7ef2ff });

  // Unit-radius warning ring geometries (scaled by blastRadius)
  public readonly warningFillGeo = (() => {
    const g = new THREE.CircleGeometry(1, 32);
    g.rotateX(-Math.PI * 0.5);
    return g;
  })();
  public readonly warningOuterGeo = (() => {
    const g = new THREE.RingGeometry(0.97, 1.0, 36);
    g.rotateX(-Math.PI * 0.5);
    return g;
  })();
  public readonly warningShrinkGeo = (() => {
    const g = new THREE.RingGeometry(0.95, 1.0, 36);
    g.rotateX(-Math.PI * 0.5);
    return g;
  })();

  public readonly warningFillMat = new THREE.MeshBasicMaterial({
    color: 0xff3b4f,
    transparent: true,
    opacity: 0.15,
    side: THREE.DoubleSide,
  });
  public readonly warningOuterMat = new THREE.MeshBasicMaterial({
    color: 0xff4d63,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
  });
  public readonly warningShrinkMat = new THREE.MeshBasicMaterial({
    color: 0xff808e,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
  });

  // Explosion shockwaves & crater decals (unit radius)
  public readonly shockwaveSphereGeo = new THREE.SphereGeometry(1, 16, 12);
  public readonly shockwaveRingGeo = (() => {
    const g = new THREE.RingGeometry(0.84, 1.0, 28);
    g.rotateX(-Math.PI * 0.5);
    return g;
  })();
  public readonly craterGeo = (() => {
    const g = new THREE.CircleGeometry(1, 18);
    g.rotateX(-Math.PI * 0.5);
    return g;
  })();

  // Particle geometries & materials
  public readonly sparkGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
  public readonly weldSparkGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  public readonly sparkMat = new THREE.MeshBasicMaterial({ color: 0xffcf66 });
  public readonly fireSparkMat = new THREE.MeshBasicMaterial({ color: 0xff7733 });
  public readonly bloodMat = new THREE.MeshBasicMaterial({ color: 0x7ef29d });
  public readonly crimsonBloodMat = new THREE.MeshBasicMaterial({ color: 0xff3b58 });
  public readonly weldSparkMat = new THREE.MeshBasicMaterial({ color: 0x8ef5ff });
}

let instance: SharedAssetsStore | null = null;

export function getSharedAssets(): SharedAssetsStore {
  if (!instance) {
    instance = new SharedAssetsStore();
  }
  return instance;
}
