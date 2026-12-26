import * as THREE from 'three';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import type { DisposableResource } from '../core/disposalRegistry';
import {
  DEFAULT_DIORAMA_POST_FX_OPTIONS,
  type DioramaPostFxOptions,
  type DioramaPostFxQuality,
} from './types';

export interface PostFxDeviceHint {
  isCoarsePointer?: boolean;
  isSoftwareRenderer?: boolean;
  viewportWidth?: number;
  viewportHeight?: number;
  reducedMotion?: boolean;
}

/**
 * Picks a safe default main-scene post-processing quality tier:
 * - Reduced motion, software rasterizer, or mobile/coarse-pointer/low-core devices -> `'off'` (direct WebGLRenderer for 60 FPS)
 * - Standard desktop -> `'medium'` (subtle selective micro-bloom on warm lanterns & fever highlights)
 * - High-res desktop with >= 8 logical cores -> `'high'`
 */
export function detectRecommendedPostFxQuality(hint: PostFxDeviceHint = {}): DioramaPostFxQuality {
  if (hint.reducedMotion || hint.isSoftwareRenderer) return 'off';

  const hasWindow = typeof window !== 'undefined';
  const isCoarse =
    hint.isCoarsePointer ??
    (hasWindow ? Boolean(window.matchMedia?.('(pointer: coarse)').matches) : false);
  const width = hint.viewportWidth ?? (hasWindow ? window.innerWidth : 1280);
  const height = hint.viewportHeight ?? (hasWindow ? window.innerHeight : 720);

  if (isCoarse || width < 768 || width / Math.max(1, height) < 0.85) {
    return 'off';
  }

  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : null;
  const cores = nav?.hardwareConcurrency ?? 4;
  const memoryGb = nav?.deviceMemory ?? 8;

  if (cores <= 4 || memoryGb <= 4) {
    return 'off';
  }
  if (width >= 1440 && cores >= 8 && memoryGb >= 8) {
    return 'high';
  }
  return 'medium';
}

function shouldUseComposer(opts: Required<DioramaPostFxOptions>): boolean {
  if (!opts.enabled || opts.reducedMotion) return false;
  return opts.quality === 'medium' || opts.quality === 'high';
}

/**
 * Lightweight main-scene HDR micro-bloom wrapper using `pmndrs/postprocessing`:
 * - Half-Float HDR buffer (`THREE.HalfFloatType`, `multisampling: 0` for broad GPU compatibility)
 * - High-threshold selective mipmap bloom (`luminanceThreshold >= 0.92`) so only lanterns & VFX glow (never washi)
 * - Optional gentle vignette + ACES Filmic tone mapping
 * - Cleanly bypasses `EffectComposer` (and releases GPU render targets) when disabled, `'off'`/`'low'`, or `reducedMotion`
 */
export class DioramaPostFx implements DisposableResource {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.Camera;
  private options: Required<DioramaPostFxOptions>;

  private composer: EffectComposer | null = null;
  private bloomEffect: BloomEffect | null = null;
  private vignetteEffect: VignetteEffect | null = null;
  private feverBoostActive = false;
  private lastWidth = 1;
  private lastHeight = 1;
  private disposed = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    options?: Partial<DioramaPostFxOptions>
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.options = {
      ...DEFAULT_DIORAMA_POST_FX_OPTIONS,
      ...(options ?? {}),
    };

    const size = renderer.getSize(new THREE.Vector2());
    this.lastWidth = Math.max(1, Math.floor(size.x));
    this.lastHeight = Math.max(1, Math.floor(size.y));

    if (shouldUseComposer(this.options)) {
      this.buildComposer();
    }
  }

  public isActive(): boolean {
    return !this.disposed && this.composer !== null;
  }

  public getOptions(): Required<DioramaPostFxOptions> {
    return { ...this.options };
  }

  public setOptions(patch: Partial<DioramaPostFxOptions>): void {
    if (this.disposed) return;

    const prevQuality = this.options.quality;
    const prevMipmap = this.options.mipmapBlur;
    const prevToneMapping = this.options.toneMapping;

    this.options = {
      ...this.options,
      ...patch,
    };

    const wantActive = shouldUseComposer(this.options);
    if (!wantActive) {
      this.disposeComposer();
      return;
    }

    const needsRebuild =
      !this.composer ||
      prevQuality !== this.options.quality ||
      prevMipmap !== this.options.mipmapBlur ||
      prevToneMapping !== this.options.toneMapping;

    if (needsRebuild) {
      this.disposeComposer();
      this.buildComposer();
    } else {
      this.syncEffectUniforms();
    }
  }

  /**
   * Subtly elevates micro-bloom during Fever without washing out matte washi surfaces.
   */
  public setFeverBoost(active: boolean): void {
    if (this.feverBoostActive === active) return;
    this.feverBoostActive = active;
    this.syncEffectUniforms();
  }

  public resize(width: number, height: number): void {
    if (this.disposed) return;
    this.lastWidth = Math.max(1, Math.floor(width));
    this.lastHeight = Math.max(1, Math.floor(height));
    if (this.composer) {
      this.composer.setSize(this.lastWidth, this.lastHeight, false);
    }
  }

  public render(dt: number): void {
    if (this.disposed) return;
    if (this.composer) {
      // Accumulate true full-frame drawCalls/triangles across RenderPass + bloom + EffectPass
      const prevAutoReset = this.renderer.info.autoReset;
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
      try {
        this.composer.render(dt);
      } finally {
        this.renderer.info.autoReset = prevAutoReset;
      }
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private buildComposer(): void {
    const isHigh = this.options.quality === 'high';
    const caps = this.renderer.capabilities;
    const msaaSamples = caps.isWebGL2 ? Math.min(4, caps.maxSamples || 4) : 0;
    const composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: msaaSamples,
    });

    const renderPass = new RenderPass(this.scene, this.camera);

    const bloom = new BloomEffect({
      mipmapBlur: this.options.mipmapBlur,
      luminanceThreshold: this.options.bloomLuminanceThreshold,
      luminanceSmoothing: this.options.bloomLuminanceSmoothing,
      intensity: this.computeEffectiveBloomIntensity(),
      radius: isHigh ? 0.62 : 0.54,
      resolutionScale: isHigh ? 0.75 : 0.5,
    });

    const vignette = new VignetteEffect({
      eskil: false,
      offset: 0.28,
      darkness: THREE.MathUtils.clamp(this.options.vignetteDarkness, 0, 0.65),
    });

    const effects: Array<BloomEffect | VignetteEffect | ToneMappingEffect | SMAAEffect> = [
      bloom,
      vignette,
    ];
    if (msaaSamples === 0) {
      effects.push(new SMAAEffect({ preset: isHigh ? SMAAPreset.HIGH : SMAAPreset.MEDIUM }));
    }
    if (this.options.toneMapping) {
      effects.push(
        new ToneMappingEffect({
          mode: ToneMappingMode.ACES_FILMIC,
        })
      );
    }

    const effectPass = new EffectPass(this.camera, ...effects);
    composer.addPass(renderPass);
    composer.addPass(effectPass);
    composer.setSize(this.lastWidth, this.lastHeight, false);

    this.composer = composer;
    this.bloomEffect = bloom;
    this.vignetteEffect = vignette;
  }

  private computeEffectiveBloomIntensity(): number {
    const qualityMult = this.options.quality === 'high' ? 1.12 : 1.0;
    const feverBonus = this.feverBoostActive ? 0.10 : 0.0;
    return THREE.MathUtils.clamp(
      this.options.bloomIntensity * qualityMult + feverBonus,
      0,
      0.75
    );
  }

  private syncEffectUniforms(): void {
    if (this.bloomEffect) {
      this.bloomEffect.luminanceMaterial.threshold = this.options.bloomLuminanceThreshold;
      this.bloomEffect.luminanceMaterial.smoothing = this.options.bloomLuminanceSmoothing;
      this.bloomEffect.intensity = this.computeEffectiveBloomIntensity();
    }
    if (this.vignetteEffect) {
      this.vignetteEffect.darkness = THREE.MathUtils.clamp(
        this.options.vignetteDarkness,
        0,
        0.65
      );
    }
  }

  private disposeComposer(): void {
    if (!this.composer) return;
    try {
      this.composer.dispose();
    } catch {
      // Ignore teardown errors on already-lost WebGL contexts
    }
    this.composer = null;
    this.bloomEffect = null;
    this.vignetteEffect = null;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disposeComposer();
  }
}

export function createDioramaPostFx(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  options?: Partial<DioramaPostFxOptions>
): DioramaPostFx {
  return new DioramaPostFx(renderer, scene, camera, options);
}
