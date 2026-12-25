import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { DisposalRegistry } from '../core/disposalRegistry';

export type LightingMood = 'day' | 'fever' | 'night';

/**
 * Unified PBR material roughness / metalness / IBL reflection tiers aligned with
 * `docs/UI_ART_DIRECTION.md` and `threejs-materials-lighting`:
 * - Matte paper / stone / foliage stay soft & non-glossy
 * - Hinoki / cedar wood keeps tactile warm matte grain
 * - Ceramic planters & lacquered wood catch a gentle satin sheen
 * - Antique brass accents glint crisply under PMREM IBL without washing out the scene
 */
export const MATERIAL_PBR_TIERS = {
  mattePaper: { roughness: 0.92, metalness: 0.0, envMapIntensity: 0.22 },
  matteStone: { roughness: 0.90, metalness: 0.0, envMapIntensity: 0.24 },
  matteFoliage: { roughness: 0.88, metalness: 0.0, envMapIntensity: 0.26 },
  matteWood: { roughness: 0.80, metalness: 0.02, envMapIntensity: 0.34 },
  satinWood: { roughness: 0.62, metalness: 0.04, envMapIntensity: 0.50 },
  satinCeramic: { roughness: 0.46, metalness: 0.05, envMapIntensity: 0.68 },
  antiqueBrass: { roughness: 0.34, metalness: 0.74, envMapIntensity: 1.22 },
} as const;

const ENV_INTENSITY_BY_MOOD: Record<LightingMood, number> = {
  day: 0.28,
  fever: 0.36,
  night: 0.20,
};

/**
 * Structured lighting rig for the 2.5D tea-shop diorama aligned with `threejs-materials-lighting`.
 * Owns Hemisphere fill, shadow-casting key DirectionalLight (tight play-area frustum),
 * cool-twilight rim accent light, warm shop lantern PointLight, and warm PMREM IBL (`RoomEnvironment`).
 */
export interface DioramaLightingRigOptions {
  /** Enable warm PMREM RoomEnvironment IBL (default true; disable on CPU software WebGL). */
  enableEnvironment?: boolean;
  /** Shadow map resolution (default 2048; 1024 on CPU software WebGL). */
  shadowMapSize?: number;
}

export class DioramaLightingRig {
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly lanternLight: THREE.PointLight;

  private scene: THREE.Scene;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private currentMood: LightingMood = 'day';
  private baseLanternIntensity = 2.85;
  private hemiAmbientBoost = 0;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    renderer?: THREE.WebGLRenderer | null,
    disposals?: DisposalRegistry,
    options?: DioramaLightingRigOptions
  ) {
    this.scene = scene;
    const enableEnv = options?.enableEnvironment ?? true;
    const shadowSize = options?.shadowMapSize ?? 2048;
    // Compensate slightly when PMREM IBL is skipped on CPU software rasterizers so warm fill stays consistent
    this.hemiAmbientBoost = enableEnv ? 0 : 0.14;

    this.hemiLight = new THREE.HemisphereLight(0xffe9c8, 0x433229, 0.74 + this.hemiAmbientBoost);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.98);
    this.sunLight.position.set(5.5, 11.5, 6.5);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 32;
    this.sunLight.shadow.camera.left = -8.5;
    this.sunLight.shadow.camera.right = 8.5;
    this.sunLight.shadow.camera.top = 8.5;
    this.sunLight.shadow.camera.bottom = -8.5;
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.normalBias = 0.025;
    scene.add(this.sunLight);

    // Subtle twilight cool-indigo rim tying the shopfront into the evening alley skyline
    this.rimLight = new THREE.DirectionalLight(0xa7bce0, 0.56);
    this.rimLight.position.set(-4, 6.5, -9);
    scene.add(this.rimLight);

    this.lanternLight = new THREE.PointLight(0xffa63f, this.baseLanternIntensity, 15, 1.5);
    this.lanternLight.position.set(0, 2.7, -3.2);
    scene.add(this.lanternLight);

    if (renderer && enableEnv) {
      this.initEnvironment(renderer, disposals);
    }
  }

  /**
   * Initializes subtle warm PMREM image-based lighting using `RoomEnvironment`.
   * Safe to call once after renderer creation; temporary generator & scene are disposed immediately,
   * and the generated PMREM render target + texture are released cleanly on `dispose()`.
   */
  public initEnvironment(
    renderer: THREE.WebGLRenderer,
    disposals?: DisposalRegistry
  ): void {
    if (this.disposed || this.envRenderTarget) return;

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();

    // Warm up neutral studio RoomEnvironment panels so brass/ceramic reflections feel lantern-lit
    const warmTint = new THREE.Color(0xffe8c8);
    roomEnv.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            if (mat.emissive && mat.emissiveIntensity > 0) {
              mat.emissive.multiply(warmTint);
            }
            mat.color.multiply(warmTint);
          } else if (mat instanceof THREE.MeshBasicMaterial) {
            mat.color.multiply(warmTint);
          }
        }
      }
    });

    try {
      this.envRenderTarget = pmremGenerator.fromScene(roomEnv, 0.04);
      this.scene.environment = this.envRenderTarget.texture;
      this.scene.environmentIntensity = ENV_INTENSITY_BY_MOOD[this.currentMood];
    } finally {
      roomEnv.dispose();
      pmremGenerator.dispose();
    }

    disposals?.onDispose(() => {
      this.disposeEnvironment();
    });
  }

  public hasEnvironment(): boolean {
    return this.envRenderTarget !== null;
  }

  public setMood(mood: LightingMood): void {
    this.currentMood = mood;
    if (mood === 'fever') {
      this.hemiLight.intensity = 0.78 + this.hemiAmbientBoost;
      this.hemiLight.color.setHex(0xffe4bc);
      this.hemiLight.groundColor.setHex(0x4b3328);
      this.sunLight.intensity = 2.14;
      this.sunLight.color.setHex(0xffe2ae);
      this.rimLight.intensity = 0.76;
      this.rimLight.color.setHex(0xff9c5e);
      this.baseLanternIntensity = 3.25;
    } else if (mood === 'night') {
      this.hemiLight.intensity = 0.56 + this.hemiAmbientBoost;
      this.hemiLight.color.setHex(0xd0dcf5);
      this.hemiLight.groundColor.setHex(0x32241d);
      this.sunLight.intensity = 1.42;
      this.sunLight.color.setHex(0xffdca8);
      this.rimLight.intensity = 0.70;
      this.rimLight.color.setHex(0x95b2e0);
      this.baseLanternIntensity = 3.1;
    } else {
      this.hemiLight.intensity = 0.74 + this.hemiAmbientBoost;
      this.hemiLight.color.setHex(0xffe9c8);
      this.hemiLight.groundColor.setHex(0x433229);
      this.sunLight.intensity = 1.98;
      this.sunLight.color.setHex(0xfff1d6);
      this.rimLight.intensity = 0.56;
      this.rimLight.color.setHex(0xa7bce0);
      this.baseLanternIntensity = 2.85;
    }

    if (this.envRenderTarget) {
      this.scene.environmentIntensity = ENV_INTENSITY_BY_MOOD[mood];
    }
  }

  /**
   * Subtle breathing lantern pulse that respects `prefers-reduced-motion`.
   */
  public update(elapsed: number, isFeverActive: boolean, reducedMotion: boolean): void {
    if (this.disposed) return;
    const base = isFeverActive ? 3.25 : this.baseLanternIntensity;
    if (reducedMotion) {
      this.lanternLight.intensity = base;
      return;
    }
    const breathe = Math.sin(elapsed * 2.4) * 0.14 + Math.sin(elapsed * 5.1) * 0.05;
    this.lanternLight.intensity = base + breathe;
  }

  private disposeEnvironment(): void {
    if (!this.envRenderTarget) return;
    if (this.scene.environment === this.envRenderTarget.texture) {
      this.scene.environment = null;
    }
    this.envRenderTarget.texture.dispose();
    this.envRenderTarget.dispose();
    this.envRenderTarget = null;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disposeEnvironment();
    this.scene.remove(this.hemiLight, this.sunLight, this.rimLight, this.lanternLight);
    this.sunLight.shadow.map?.dispose();
    this.hemiLight.dispose();
    this.sunLight.dispose();
    this.rimLight.dispose();
    this.lanternLight.dispose();
  }
}
