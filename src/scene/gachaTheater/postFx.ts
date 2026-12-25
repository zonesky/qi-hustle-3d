import * as THREE from 'three';
import {
  BloomEffect,
  ChromaticAberrationEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';

export interface CinemaPostFx {
  render: (scene: THREE.Scene, camera: THREE.Camera, dt: number) => void;
  resize: (width: number, height: number) => void;
  setBloomIntensity: (intensity: number) => void;
  setChromaticAberration: (amount: number) => void;
  setVignette: (darkness: number) => void;
  dispose: () => void;
}

/**
 * Industry-standard pmndrs/postprocessing HDR pipeline for Gacha Theater:
 * Half-Float HDR buffer -> Selective Mipmap Bloom (luminanceThreshold > 0.92)
 * -> Radial Chromatic Aberration (impact shockwaves) -> Vignette -> ACES Filmic ToneMapping.
 */
export function createCinemaPostFx(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  reducedMotion: boolean,
): CinemaPostFx {
  const composer = new EffectComposer(renderer, {
    frameBufferType: THREE.HalfFloatType,
    multisampling: 0,
  });

  const renderPass = new RenderPass(scene, camera);

  const bloom = new BloomEffect({
    mipmapBlur: true,
    luminanceThreshold: 0.92,
    luminanceSmoothing: 0.28,
    intensity: reducedMotion ? 0.35 : 0.72,
    radius: 0.72,
  });

  const chromaticOffset = new THREE.Vector2(0, 0);
  const chromatic = new ChromaticAberrationEffect({
    offset: chromaticOffset,
    radialModulation: true,
    modulationOffset: 0.25,
  });

  const vignette = new VignetteEffect({
    eskil: false,
    offset: 0.22,
    darkness: 0.42,
  });

  const toneMapping = new ToneMappingEffect({
    mode: ToneMappingMode.ACES_FILMIC,
  });

  const effectPass = new EffectPass(
    camera,
    bloom,
    chromatic,
    vignette,
    toneMapping,
  );

  composer.addPass(renderPass);
  composer.addPass(effectPass);

  let disposed = false;

  return {
    render(_scene: THREE.Scene, _camera: THREE.Camera, dt: number) {
      if (disposed) return;
      composer.render(dt);
    },
    resize(width: number, height: number) {
      if (disposed) return;
      composer.setSize(Math.max(1, width), Math.max(1, height), false);
    },
    setBloomIntensity(intensity: number) {
      if (disposed) return;
      bloom.intensity = reducedMotion ? Math.min(0.45, intensity * 0.5) : intensity;
    },
    setChromaticAberration(amount: number) {
      if (disposed) return;
      const safe = reducedMotion ? 0 : Math.max(0, Math.min(0.025, amount));
      chromaticOffset.set(safe, safe * 0.55);
    },
    setVignette(darkness: number) {
      if (disposed) return;
      vignette.darkness = Math.max(0.15, Math.min(0.88, darkness));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      composer.dispose();
    },
  };
}
