import * as THREE from 'three';
import {
  BatchedRenderer,
  ColorOverLife,
  ColorRange,
  ConeEmitter,
  ConstantColor,
  ConstantValue,
  Gradient,
  IntervalValue,
  ParticleSystem,
  PiecewiseBezier,
  Bezier,
  RenderMode,
  SizeOverLife,
  SphereEmitter,
  Vector3,
  Vector4,
} from 'three.quarks';
import type { Rarity } from '../../types/cosmetics';
import { RARITY_VISUALS } from './stageAssets';

export interface RarityHdrPalette {
  core: THREE.Color; // HDR emissive (> 1.0 triggers selective mipmap bloom)
  rim: THREE.Color;
  trail: THREE.Color;
  hex: number;
}

export const RARITY_HDR_PALETTE: Record<Rarity, RarityHdrPalette> = {
  N: {
    core: new THREE.Color(1.05, 0.96, 0.82),
    rim: new THREE.Color(0.75, 0.65, 0.52),
    trail: new THREE.Color(1.0, 0.92, 0.78),
    hex: 0xe8d5be,
  },
  R: {
    core: new THREE.Color(0.28, 1.35, 2.35),
    rim: new THREE.Color(0.18, 0.78, 1.35),
    trail: new THREE.Color(0.25, 1.35, 2.4),
    hex: 0x38bdf8,
  },
  SR: {
    core: new THREE.Color(1.55, 0.35, 2.45),
    rim: new THREE.Color(0.85, 0.2, 1.45),
    trail: new THREE.Color(1.6, 0.38, 2.55),
    hex: 0xc084fc,
  },
  SSR: {
    core: new THREE.Color(2.85, 1.55, 0.18),
    rim: new THREE.Color(1.65, 0.55, 0.1),
    trail: new THREE.Color(2.9, 1.5, 0.15),
    hex: 0xffb703,
  },
};

/**
 * Soft glowing star-spark sprite texture for three.quarks GPU particles (no harsh squares!).
 */
export function createGlowParticleTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 248, 232, 0.92)');
  grad.addColorStop(0.55, 'rgba(255, 224, 160, 0.35)');
  grad.addColorStop(1.0, 'rgba(255, 210, 120, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle 4-point star glint
  ctx.save();
  ctx.translate(c, c);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  for (let i = 0; i < 2; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath();
    ctx.ellipse(0, 0, c * 0.78, c * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Cinema-grade Genshin-inspired HDR Starfall Meteor & Luminous Spirit Orb Rig.
 * Zero crude plastic spheres or geometric Saturn rings:
 * - Flight mode: Pure blazing HDR plasma star core + wide Anamorphic horizontal lens-flare streak + 4-point starlight glint.
 * - Hover/Pond mode: Volumetric swirling qi crystal sphere + ornate calligraphic talisman aura + golden fakeout fracture veins.
 * - Shatter mode: Twin golden light-crescent shell halves burst outward when revealing the floating 3D cosmetic item!
 */
export interface SpiritOrbRig {
  group: THREE.Group;
  coreMat: THREE.ShaderMaterial;
  flareMat: THREE.ShaderMaterial;
  shellMat: THREE.ShaderMaterial;
  crackMat: THREE.ShaderMaterial;
  setMode: (mode: 'comet' | 'orb') => void;
  setRarity: (rarity: Rarity, boost?: number) => void;
  setCrackProgress: (progress: number) => void;
  setOpacity: (opacity: number) => void;
  update: (elapsed: number, camera?: THREE.Camera) => void;
}

export function createSpiritOrbRig(initialRarity: Rarity): SpiritOrbRig {
  const group = new THREE.Group();
  const pal = RARITY_HDR_PALETTE[initialRarity];
  let currentMode: 'comet' | 'orb' = 'comet';
  let masterOpacity = 1.0;

  // 1. Blazing HDR Volumetric Star Plasma Core (billboarded shader — no hard plastic circle edge!)
  const coreMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: pal.core.clone() },
      uRimColor: { value: pal.rim.clone() },
      uOpacity: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float angle = atan(p.y, p.x);

        // Swirling celestial plasma wisps
        float plasma = 0.5 + 0.5 * sin(angle * 4.0 - uTime * 4.2 + r * 6.0);
        float hotCenter = exp(-r * r * 14.0);
        float midCorona = exp(-r * r * 4.2) * (0.78 + 0.22 * plasma);
        float softHalo = smoothstep(1.0, 0.15, r) * 0.42;

        // Crisp 4-point celestial star glint
        float ax = exp(-abs(p.y) * 14.0) * exp(-abs(p.x) * 2.4);
        float ay = exp(-abs(p.x) * 14.0) * exp(-abs(p.y) * 2.4);
        float star = (ax + ay) * 0.95;

        vec3 col = uRimColor * softHalo
          + uCoreColor * (midCorona * 1.15 + star * 1.1)
          + vec3(2.9, 2.75, 2.45) * (hotCenter * 1.35 + star * 0.45);
        float alpha = clamp((hotCenter + midCorona * 0.85 + softHalo * 0.6 + star * 0.8) * uOpacity, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const coreBillboard = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.55), coreMat);
  group.add(coreBillboard);

  // 2. Cinema Anamorphic Horizontal Lens-Flare Streak (Genshin/Honkai starfall signature!)
  const flareMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: pal.core.clone() },
      uOpacity: { value: 0.95 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float edgeFade = smoothstep(1.0, 0.52, abs(p.x)) * smoothstep(1.0, 0.35, abs(p.y));
        float horiz = exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 2.8) * edgeFade;
        float diag1 = exp(-abs(p.x * 0.7 - p.y * 0.7) * 22.0) * exp(-length(p) * 4.2) * edgeFade;
        float diag2 = exp(-abs(p.x * 0.7 + p.y * 0.7) * 22.0) * exp(-length(p) * 4.2) * edgeFade;
        float pulse = 0.86 + 0.14 * sin(uTime * 9.0);
        float mask = (horiz * 1.15 + (diag1 + diag2) * 0.45) * pulse;
        vec3 col = mix(uColor, vec3(2.8, 2.7, 2.4), clamp(horiz * 0.8, 0.0, 1.0)) * 1.15;
        float alpha = clamp(mask * uOpacity, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const flareBillboard = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.15), flareMat);
  flareBillboard.position.z = 0.02;
  group.add(flareBillboard);

  // 3. Ethereal Swirling Jade-Glass Qi Sphere (visible only in Pond Hover mode — zero harsh torus seam!)
  const shellGeo = new THREE.SphereGeometry(0.42, 32, 32);
  const shellMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uRimColor: { value: pal.rim.clone() },
      uCoreColor: { value: pal.core.clone() },
      uOpacity: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uRimColor;
      uniform vec3 uCoreColor;
      uniform float uOpacity;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.01) discard;
        vec3 N = normalize(vNormal);
        vec3 V = normalize(vViewPos);
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.8);
        // Subtle silk-like golden qi ribbons swirling inside crystal sphere
        float band1 = pow(0.5 + 0.5 * sin(vUv.y * 16.0 + sin(vUv.x * 12.56 + uTime * 2.8) * 1.4 - uTime * 3.2), 4.0);
        float band2 = pow(0.5 + 0.5 * cos(vUv.x * 18.84 - vUv.y * 10.0 + uTime * 2.2), 5.0);
        float spec = pow(max(0.0, dot(reflect(-normalize(vec3(0.4, 0.85, 0.55)), N), V)), 32.0);
        vec3 col = uRimColor * (0.28 + band1 * 0.45)
          + uCoreColor * (fresnel * 1.25 + band2 * 0.55)
          + vec3(2.2, 2.0, 1.65) * spec * 0.85;
        float alpha = clamp((0.12 + fresnel * 0.72 + band1 * 0.22 + spec * 0.5) * uOpacity, 0.0, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const shellMesh = new THREE.Mesh(shellGeo, shellMat);
  group.add(shellMesh);

  // 4. Golden Energy Crack Shell (for SSR fakeout slow-mo breaking suspense!)
  const crackGeo = new THREE.SphereGeometry(0.45, 24, 24);
  const crackMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCrack: { value: 0 },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uCrack;
      varying vec3 vPos;
      void main() {
        if (uCrack <= 0.01) discard;
        vec3 q = vPos * 7.8;
        float vein1 = abs(sin(q.x * 2.2 + sin(q.y * 3.6 + uTime * 4.5) + q.z * 1.8));
        float vein2 = abs(sin(q.y * 2.7 - cos(q.z * 3.1 - uTime * 3.4) + q.x * 2.3));
        float line = smoothstep(0.14 * uCrack, 0.01, min(vein1, vein2));
        if (line < 0.05) discard;
        vec3 gold = vec3(3.6, 2.4, 0.65) * line * uCrack;
        gl_FragColor = vec4(gold, line * uCrack);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const crackMesh = new THREE.Mesh(crackGeo, crackMat);
  group.add(crackMesh);

  const applyModeOpacities = () => {
    if (currentMode === 'comet') {
      coreMat.uniforms.uOpacity.value = 1.0 * masterOpacity;
      flareMat.uniforms.uOpacity.value = 0.98 * masterOpacity;
      shellMat.uniforms.uOpacity.value = 0.0;
      coreBillboard.scale.setScalar(1.05);
      flareBillboard.scale.set(1.1, 1.0, 1.0);
    } else {
      coreMat.uniforms.uOpacity.value = 0.88 * masterOpacity;
      flareMat.uniforms.uOpacity.value = 0.72 * masterOpacity;
      shellMat.uniforms.uOpacity.value = 0.92 * masterOpacity;
      coreBillboard.scale.setScalar(0.88);
      flareBillboard.scale.set(0.85, 0.85, 1.0);
    }
  };
  applyModeOpacities();

  const setMode = (mode: 'comet' | 'orb') => {
    currentMode = mode;
    applyModeOpacities();
  };

  const setOpacity = (opacity: number) => {
    masterOpacity = Math.max(0, Math.min(1, opacity));
    applyModeOpacities();
  };

  const setRarity = (rarity: Rarity, boost = 1.0) => {
    const next = RARITY_HDR_PALETTE[rarity];
    coreMat.uniforms.uCoreColor.value.copy(next.core).multiplyScalar(boost);
    coreMat.uniforms.uRimColor.value.copy(next.rim).multiplyScalar(boost);
    flareMat.uniforms.uColor.value.copy(next.core).multiplyScalar(boost);
    shellMat.uniforms.uRimColor.value.copy(next.rim).multiplyScalar(boost);
    shellMat.uniforms.uCoreColor.value.copy(next.core).multiplyScalar(boost);
  };

  const setCrackProgress = (progress: number) => {
    crackMat.uniforms.uCrack.value = Math.max(0, Math.min(1, progress));
  };

  const update = (elapsed: number, camera?: THREE.Camera) => {
    coreMat.uniforms.uTime.value = elapsed;
    flareMat.uniforms.uTime.value = elapsed;
    shellMat.uniforms.uTime.value = elapsed;
    crackMat.uniforms.uTime.value = elapsed;
    if (camera) {
      coreBillboard.quaternion.copy(camera.quaternion);
      flareBillboard.quaternion.copy(camera.quaternion);
    }
  };

  return { group, coreMat, flareMat, shellMat, crackMat, setMode, setRarity, setCrackProgress, setOpacity, update };
}

/**
 * Rotating Volumetric HDR Sunburst God-Ray Halo behind a 3D burst-open floating cosmetic item.
 * Gives full AAA showcase presence with ZERO ugly HTML modal box!
 */
export function createShowcaseSunburstMaterial(rarity: Rarity): THREE.ShaderMaterial {
  const pal = RARITY_HDR_PALETTE[rarity];
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: pal.core.clone() },
      uRimColor: { value: pal.rim.clone() },
      uOpacity: { value: 0.0 },
      uFocusBoost: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      uniform float uFocusBoost;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.01) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float a = atan(p.y, p.x);

        // Dual counter-rotating volumetric god rays
        float rays1 = pow(0.5 + 0.5 * sin(a * 10.0 + uTime * 0.9), 3.0);
        float rays2 = pow(0.5 + 0.5 * sin(a * 16.0 - uTime * 1.4), 4.0);
        float radial = smoothstep(1.0, 0.08, r);
        float innerGlow = exp(-r * r * 3.8);

        // Subtle luminous ring frame (soft ethereal energy, not hard stroke)
        float ring = exp(-pow((r - 0.62) * 14.0, 2.0)) * 0.45;

        float intensity = (innerGlow * 0.92 + (rays1 * 0.48 + rays2 * 0.34) * radial + ring) * uFocusBoost;
        vec3 col = mix(uRimColor * 0.85, uCoreColor * 1.15, innerGlow * 0.75 + rays1 * 0.25);
        float alpha = clamp(intensity * radial * uOpacity, 0.0, 0.95);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

/**
 * Grounded Contact Shadow + Warm Lantern Cobblestone Bounce Pool (for anchoring the Gacha Machine & Bobo).
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(c, c, 4, c, c, c);
  grad.addColorStop(0.0, 'rgba(24, 12, 6, 0.86)');
  grad.addColorStop(0.45, 'rgba(32, 16, 8, 0.58)');
  grad.addColorStop(0.78, 'rgba(42, 22, 10, 0.18)');
  grad.addColorStop(1.0, 'rgba(42, 22, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Handcrafted Dark-Walnut Miniature Pedestal Texture with warm woodgrain & carved brass border.
 */
export function createWalnutPedestalTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#5E3B24');
  bg.addColorStop(0.25, '#4A2B18');
  bg.addColorStop(0.82, '#351D10');
  bg.addColorStop(1, '#261309');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Fine dark woodgrain fibers
  ctx.strokeStyle = 'rgba(24, 10, 4, 0.28)';
  ctx.lineWidth = 1.5;
  for (let y = 6; y < h; y += 7) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.3, y + Math.sin(y) * 3, w * 0.7, y - Math.cos(y) * 3, w, y);
    ctx.stroke();
  }

  // Carved warm brass inlay border along top & bottom bevel
  ctx.fillStyle = '#D99B38';
  ctx.fillRect(0, 4, w, 5);
  ctx.fillStyle = '#F6CE72';
  ctx.fillRect(0, 4, w, 2);
  ctx.fillStyle = '#9E6B24';
  ctx.fillRect(0, h - 9, w, 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Genshin-style HDR Curved Comet Ribbon Trail using a dynamic ring-buffer BufferGeometry.
 * Streams luminous additive plasma streaks behind each soaring orb.
 */
export interface CometTrailRig {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  reset: (origin: THREE.Vector3) => void;
  pushPoint: (pos: THREE.Vector3, width?: number) => void;
  setColor: (color: THREE.Color) => void;
  setOpacity: (opacity: number) => void;
}

export function createCometTrailRig(segments = 28, initialColor = RARITY_HDR_PALETTE.R.trail): CometTrailRig {
  const history: THREE.Vector3[] = Array.from({ length: segments }, () => new THREE.Vector3());
  const positions = new Float32Array(segments * 2 * 3);
  const uvs = new Float32Array(segments * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i < segments; i++) {
    const u = i / (segments - 1);
    uvs[i * 4 + 0] = u;
    uvs[i * 4 + 1] = 0;
    uvs[i * 4 + 2] = u;
    uvs[i * 4 + 3] = 1;
    if (i < segments - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: initialColor.clone() },
      uOpacity: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        // vUv.x = 0 at head, 1 at tail
        float headToTail = pow(1.0 - vUv.x, 1.75);
        float across = 1.0 - abs(vUv.y - 0.5) * 2.0;
        float core = pow(max(0.0, across), 1.6);
        float shimmer = 0.78 + 0.22 * sin(vUv.x * 26.0 - uTime * 16.0);
        vec3 col = mix(uColor, vec3(2.8, 2.7, 2.4), core * (1.0 - vUv.x) * 0.72) * shimmer;
        float alpha = headToTail * core * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 0, 1);

  const rebuild = (baseWidth: number) => {
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < segments; i++) {
      const curr = history[i];
      const next = history[Math.min(segments - 1, i + 1)];
      const prev = history[Math.max(0, i - 1)];
      tangent.subVectors(prev, next);
      if (tangent.lengthSq() < 1e-6) {
        tangent.set(0, 1, 0);
      } else {
        tangent.normalize();
      }
      side.crossVectors(tangent, upVec);
      if (side.lengthSq() < 1e-6) {
        side.set(1, 0, 0);
      } else {
        side.normalize();
      }
      const taper = (1 - i / (segments - 1)) * baseWidth;
      posAttr.setXYZ(i * 2, curr.x + side.x * taper, curr.y + side.y * taper, curr.z + side.z * taper);
      posAttr.setXYZ(i * 2 + 1, curr.x - side.x * taper, curr.y - side.y * taper, curr.z - side.z * taper);
    }
    posAttr.needsUpdate = true;
  };

  return {
    mesh,
    mat,
    reset(origin: THREE.Vector3) {
      for (let i = 0; i < segments; i++) {
        history[i].copy(origin);
      }
      rebuild(0.01);
    },
    pushPoint(pos: THREE.Vector3, width = 0.24) {
      for (let i = segments - 1; i > 0; i--) {
        history[i].copy(history[i - 1]);
      }
      history[0].copy(pos);
      rebuild(width);
    },
    setColor(color: THREE.Color) {
      mat.uniforms.uColor.value.copy(color);
    },
    setOpacity(opacity: number) {
      mat.uniforms.uOpacity.value = opacity;
    },
  };
}

/**
 * Custom GLSL Mirror Water Pond Shader (animated caustics, glowing lantern reflections,
 * dynamic impact ripple rings, and Fresnel deep-jade specular sheen).
 */
export function createSpiritWaterPondMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGlowColor: { value: new THREE.Color(0.35, 0.72, 0.95) },
      uGlowIntensity: { value: 0.35 },
      uRipplePhase: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uGlowColor;
      uniform float uGlowIntensity;
      uniform float uRipplePhase;
      varying vec2 vUv;

      float wave(vec2 p, float t) {
        return sin(p.x * 14.0 + t * 2.1) * cos(p.y * 12.0 - t * 1.7) * 0.5 + 0.5;
      }

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float dist = length(p);
        float edgeFade = smoothstep(1.0, 0.62, dist);

        // Deep jade-indigo night mirror base
        vec3 deepWater = vec3(0.045, 0.095, 0.145);
        vec3 lanternTint = vec3(0.55, 0.32, 0.14);

        // Animated dual-layer caustics
        float c1 = wave(p * 1.8 + vec2(0.0, uTime * 0.08), uTime);
        float c2 = wave(p * 2.5 - vec2(uTime * 0.06, 0.0), uTime * 1.3);
        float caustics = pow(c1 * c2, 1.8);

        // Warm shimmering lantern reflections on left & right banks
        float bankReflect = smoothstep(0.35, 0.85, abs(p.x)) * (0.45 + 0.55 * sin(p.y * 28.0 + uTime * 3.8));

        // Expanding glowing energy ripples from center
        float rippleWave = sin(dist * 24.0 - uTime * 5.2) * 0.5 + 0.5;
        float rippleRing = pow(rippleWave, 4.0) * smoothstep(0.95, 0.05, dist) * uGlowIntensity;

        // Burst shockwave driven by uRipplePhase
        float shock = smoothstep(0.08, 0.0, abs(dist - uRipplePhase)) * (1.0 - uRipplePhase) * 1.6;

        vec3 color = deepWater;
        color += lanternTint * bankReflect * 0.42;
        color += uGlowColor * caustics * (0.35 + uGlowIntensity * 0.55);
        color += uGlowColor * (rippleRing * 0.85 + shock * 1.25);

        // Soft glowing rim light near pond center
        float centerGlow = exp(-dist * dist * 3.6) * uGlowIntensity * 0.75;
        color += uGlowColor * centerGlow;

        gl_FragColor = vec4(color, edgeFade * 0.92);
      }
    `,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

/**
 * HDR Volumetric Spirit Light Pillar (dual cylinder: outer soft aura + blazing inner HDR core).
 */
export function createVolumetricPillarMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: color.clone() },
      uOpacity: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        float across = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float core = pow(max(0.0, across), 3.0);
        float halo = pow(max(0.0, across), 1.35);
        float vert = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
        float n = noise(vec2(vUv.x * 7.0, vUv.y * 6.0 - uTime * 3.4));
        float streak = 0.65 + 0.35 * sin(vUv.x * 22.0 + uTime * 4.5 + n * 4.0);
        vec3 col = mix(uColor * 0.82, uColor * 1.18 + vec3(0.28, 0.26, 0.22), core);
        float alpha = (halo * 0.32 + core * 0.62) * vert * streak * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

/**
 * 3-Ring Counter-Rotating Emissive HDR Bagua Mandala for SSR Climax.
 */
export interface BaguaMandalaRig {
  group: THREE.Group;
  outerMesh: THREE.Mesh;
  midMesh: THREE.Mesh;
  innerMesh: THREE.Mesh;
  setOpacity: (opacity: number) => void;
  update: (dt: number) => void;
}

export function createBaguaMandalaRig(): BaguaMandalaRig {
  const group = new THREE.Group();

  const makeRingTex = (ringKind: 'outer' | 'mid' | 'inner'): THREE.CanvasTexture => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size / 2;
    const cy = size / 2;
    ctx.clearRect(0, 0, size, size);

    if (ringKind === 'outer') {
      ctx.strokeStyle = '#FFD166';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(cx, cy, 236, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.setLineDash([14, 10]);
      ctx.beginPath();
      ctx.arc(cx, cy, 214, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // 16 star ticks
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < 16; i++) {
        ctx.rotate(Math.PI / 8);
        ctx.fillStyle = i % 2 === 0 ? '#FFF1BE' : '#FF8C42';
        ctx.fillRect(-3, -234, 6, 18);
      }
      ctx.restore();
    } else if (ringKind === 'mid') {
      ctx.strokeStyle = '#FF7B54';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 178, 0, Math.PI * 2);
      ctx.stroke();
      // 8 Bagua trigrams
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 4);
        ctx.fillStyle = '#FFE48F';
        for (let b = 0; b < 3; b++) {
          const y = -164 + b * 14;
          const broken = ((i >> b) & 1) === 1;
          if (broken) {
            ctx.fillRect(-26, y, 20, 7);
            ctx.fillRect(6, y, 20, 7);
          } else {
            ctx.fillRect(-26, y, 52, 7);
          }
        }
        ctx.restore();
      }
      ctx.restore();
    } else {
      const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 118);
      grad.addColorStop(0, 'rgba(255, 244, 196, 0.72)');
      grad.addColorStop(0.55, 'rgba(255, 196, 66, 0.35)');
      grad.addColorStop(1, 'rgba(255, 120, 48, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, 118, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#FFF1BE';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, cy, 105, 0, Math.PI * 2);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const makeDisc = (tex: THREE.CanvasTexture, size: number, hdrBoost: number) => {
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      color: new THREE.Color(hdrBoost, hdrBoost * 0.92, hdrBoost * 0.75),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  };

  const outerMesh = makeDisc(makeRingTex('outer'), 7.4, 1.8);
  const midMesh = makeDisc(makeRingTex('mid'), 6.2, 2.1);
  midMesh.position.y = 0.02;
  const innerMesh = makeDisc(makeRingTex('inner'), 4.4, 2.3);
  innerMesh.position.y = 0.04;

  group.add(outerMesh, midMesh, innerMesh);

  return {
    group,
    outerMesh,
    midMesh,
    innerMesh,
    setOpacity(opacity: number) {
      (outerMesh.material as THREE.MeshBasicMaterial).opacity = opacity;
      (midMesh.material as THREE.MeshBasicMaterial).opacity = opacity;
      (innerMesh.material as THREE.MeshBasicMaterial).opacity = opacity * 0.95;
    },
    update(dt: number) {
      outerMesh.rotation.z += dt * 0.65;
      midMesh.rotation.z -= dt * 1.15;
      innerMesh.rotation.z += dt * 1.85;
    },
  };
}

/**
 * Branching 3D HDR Lightning Bolt (main jagged trunk + 4 forked sub-branches)
 * with white-hot HDR core so pmndrs Bloom makes it blaze like real thunder.
 */
export function createBranchingLightningRig(): THREE.Group {
  const group = new THREE.Group();

  const coreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.8, 3.2, 1.8),
    toneMapped: false,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.6, 1.65, 0.35),
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const addChain = (pts: THREE.Vector3[], radius: number) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);

      const quat = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        dir.clone().normalize(),
      );

      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.55, radius * 0.72, len + 0.04, 8),
        coreMat,
      );
      core.position.copy(mid);
      core.quaternion.copy(quat);

      const sheath = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 1.6, radius * 2.1, len + 0.08, 8),
        glowMat,
      );
      sheath.position.copy(mid);
      sheath.quaternion.copy(quat);

      group.add(sheath, core);
    }
  };

  // Main trunk from heavens (y=9.5) straight to orb (y=0)
  addChain(
    [
      new THREE.Vector3(0.4, 9.5, -0.3),
      new THREE.Vector3(-0.65, 7.3, 0.1),
      new THREE.Vector3(0.45, 5.4, -0.15),
      new THREE.Vector3(-0.55, 3.5, 0.12),
      new THREE.Vector3(0.32, 1.75, -0.05),
      new THREE.Vector3(0.0, 0.0, 0.0),
    ],
    0.13,
  );

  // Forked sub-branches
  addChain(
    [
      new THREE.Vector3(-0.65, 7.3, 0.1),
      new THREE.Vector3(-1.55, 5.8, 0.25),
      new THREE.Vector3(-2.1, 4.6, 0.1),
    ],
    0.055,
  );
  addChain(
    [
      new THREE.Vector3(0.45, 5.4, -0.15),
      new THREE.Vector3(1.5, 4.1, 0.15),
      new THREE.Vector3(2.15, 2.9, 0.05),
    ],
    0.055,
  );
  addChain(
    [
      new THREE.Vector3(-0.55, 3.5, 0.12),
      new THREE.Vector3(-1.35, 2.2, -0.2),
    ],
    0.045,
  );
  addChain(
    [
      new THREE.Vector3(0.32, 1.75, -0.05),
      new THREE.Vector3(1.15, 0.9, 0.2),
    ],
    0.04,
  );

  return group;
}

/**
 * three.quarks BatchedRenderer GPU VFX Bank:
 * Ambient lantern fireflies, lever-charge energy vortex, comet burst, pond splash, and SSR golden supernova.
 */
export interface QuarksVfxBank {
  batchedRenderer: BatchedRenderer;
  setChargeIntensity: (charge: number, origin: THREE.Vector3) => void;
  burstAt: (origin: THREE.Vector3, rarity: Rarity, count?: number, speed?: number, sizeScale?: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

export function createQuarksVfxBank(scene: THREE.Scene): QuarksVfxBank {
  const batchedRenderer = new BatchedRenderer();
  scene.add(batchedRenderer);

  const glowTex = createGlowParticleTexture();

  const makeParticleMat = () =>
    new THREE.MeshBasicMaterial({
      map: glowTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

  // 1. Ambient floating golden lantern embers / fireflies (kept behind camera plane so no oversized blobs)
  const ambientMat = makeParticleMat();
  const ambientSystem = new ParticleSystem({
    duration: 4.0,
    looping: true,
    prewarm: true,
    startLife: new IntervalValue(2.4, 4.2),
    startSpeed: new IntervalValue(0.32, 0.75),
    startSize: new IntervalValue(0.05, 0.13),
    startColor: new ColorRange(
      new Vector4(1.6, 1.15, 0.42, 0.8),
      new Vector4(1.35, 0.68, 0.32, 0.6),
    ),
    worldSpace: true,
    emissionOverTime: new ConstantValue(12),
    shape: new ConeEmitter({ radius: 4.2, angle: 0.18 }),
    material: ambientMat,
    renderMode: RenderMode.BillBoard,
    behaviors: [
      new SizeOverLife(
        new PiecewiseBezier([[new Bezier(0.2, 1.0, 0.9, 0.0), 0]]),
      ),
      new ColorOverLife(
        new Gradient(
          [
            [new Vector3(1.8, 1.35, 0.55), 0],
            [new Vector3(1.2, 0.65, 0.25), 1],
          ],
          [
            [0.95, 0],
            [0.0, 1],
          ],
        ),
      ),
    ],
  });
  ambientSystem.emitter.position.set(0, -0.8, -1.8);
  ambientSystem.emitter.rotation.x = -Math.PI / 2;
  batchedRenderer.addSystem(ambientSystem);
  scene.add(ambientSystem.emitter);

  // 2. Lever-charge swirling energy emitter
  const chargeMat = makeParticleMat();
  const chargeSystem = new ParticleSystem({
    duration: 2.0,
    looping: true,
    startLife: new IntervalValue(0.45, 0.9),
    startSpeed: new IntervalValue(1.4, 3.2),
    startSize: new IntervalValue(0.1, 0.26),
    startColor: new ConstantColor(new Vector4(2.6, 1.85, 0.55, 1.0)),
    worldSpace: true,
    emissionOverTime: new ConstantValue(0),
    shape: new SphereEmitter({ radius: 0.95, thickness: 0.4 }),
    material: chargeMat,
    renderMode: RenderMode.BillBoard,
    behaviors: [
      new SizeOverLife(
        new PiecewiseBezier([[new Bezier(0.3, 1.0, 0.8, 0.0), 0]]),
      ),
    ],
  });
  chargeSystem.emitter.position.set(0, 1.1, 3.8);
  batchedRenderer.addSystem(chargeSystem);
  scene.add(chargeSystem.emitter);

  // 3. One-shot pooled burst systems for comet launches, splashes, and SSR supernova
  const activeBursts: ParticleSystem[] = [];
  const burstMaterials: THREE.Material[] = [];

  const burstAt = (origin: THREE.Vector3, rarity: Rarity, count = 48, speed = 5.2, sizeScale = 1.0) => {
    const pal = RARITY_HDR_PALETTE[rarity];
    const bMat = makeParticleMat();
    burstMaterials.push(bMat);

    const ps = new ParticleSystem({
      duration: 1.6,
      looping: false,
      autoDestroy: false,
      startLife: new IntervalValue(0.75, 1.45),
      startSpeed: new IntervalValue(speed * 0.45, speed * 1.15),
      startSize: new IntervalValue(0.12 * sizeScale, 0.34 * sizeScale),
      startColor: new ColorRange(
        new Vector4(pal.core.r, pal.core.g, pal.core.b, 1.0),
        new Vector4(2.4, 2.2, 1.8, 0.95),
      ),
      worldSpace: true,
      emissionOverTime: new ConstantValue(0),
      emissionBursts: [
        {
          time: 0,
          count: new ConstantValue(count),
          cycle: 1,
          interval: 0.01,
          probability: 1,
        },
      ],
      shape: new SphereEmitter({ radius: 0.22, thickness: 1 }),
      material: bMat,
      renderMode: RenderMode.BillBoard,
      behaviors: [
        new SizeOverLife(
          new PiecewiseBezier([[new Bezier(0.6, 1.1, 0.6, 0.0), 0]]),
        ),
        new ColorOverLife(
          new Gradient(
            [
              [new Vector3(pal.core.r, pal.core.g, pal.core.b), 0],
              [new Vector3(pal.rim.r, pal.rim.g, pal.rim.b), 1],
            ],
            [
              [1.0, 0],
              [0.0, 1],
            ],
          ),
        ),
      ],
    });
    ps.emitter.position.copy(origin);
    batchedRenderer.addSystem(ps);
    scene.add(ps.emitter);
    activeBursts.push(ps);
  };

  return {
    batchedRenderer,
    setChargeIntensity(charge: number, origin: THREE.Vector3) {
      chargeSystem.emitter.position.copy(origin);
      const rate = charge > 0.03 ? Math.round(12 + charge * 68) : 0;
      chargeSystem.emissionOverTime = new ConstantValue(rate);
    },
    burstAt,
    update(dt: number) {
      batchedRenderer.update(dt);
    },
    dispose() {
      batchedRenderer.deleteSystem(ambientSystem);
      batchedRenderer.deleteSystem(chargeSystem);
      ambientSystem.dispose();
      chargeSystem.dispose();
      ambientMat.dispose();
      chargeMat.dispose();
      for (const ps of activeBursts) {
        batchedRenderer.deleteSystem(ps);
        ps.dispose();
      }
      for (const m of burstMaterials) {
        m.dispose();
      }
      glowTex.dispose();
      scene.remove(batchedRenderer);
    },
  };
}

export { RARITY_VISUALS };
