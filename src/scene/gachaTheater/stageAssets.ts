import * as THREE from 'three';
import type { Rarity } from '../../types/cosmetics';
import {
  createContactShadowTexture,
  createShopSignTexture,
  createSkyGradientTexture,
  createStoneFlagstoneTexture,
  createWoodTableTexture,
  loadPathTexture,
} from '../papercraftFactory';
import type { CameoCharacterId } from './director';

export const PAPERCRAFT_COLORS = {
  xuanPaper: '#F7EFE2',
  creamWhite: '#FFF8EE',
  lightWood: '#C89B6E',
  darkWood: '#8C5E35',
  vermilion: '#E85D4A',
  spiritGold: '#F4B942',
  inkOutline: '#4A3525',
  lacquerNight: '#2A170D',
  twilightPlum: '#4B3058',
  afternoonSky: '#EAD8C0',
} as const;

export const RARITY_VISUALS: Record<
  Rarity,
  {
    bg: string;
    accent: string;
    border: string;
    seal: string;
    pillarHex: number;
    glowHex: number;
  }
> = {
  N: {
    bg: '#F7EFE2',
    accent: '#E8D5BE',
    border: '#8C5E35',
    seal: '凡',
    pillarHex: 0xe8d5be,
    glowHex: 0xc89b6e,
  },
  R: {
    bg: '#EAF6FF',
    accent: '#7CC6DF',
    border: '#3C8DAD',
    seal: '良',
    pillarHex: 0x7cc6df,
    glowHex: 0x5aa9c7,
  },
  SR: {
    bg: '#EFE3F7',
    accent: '#B07FD9',
    border: '#7A49A5',
    seal: '靈',
    pillarHex: 0xb07fd9,
    glowHex: 0x9b5de5,
  },
  SSR: {
    bg: '#FFF1BE',
    accent: '#F4B942',
    border: '#E85D4A',
    seal: '仙',
    pillarHex: 0xf4b942,
    glowHex: 0xe85d4a,
  },
};

export function createRarityCapsuleTexture(rarity: Rarity): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const vis = RARITY_VISUALS[rarity];

  ctx.clearRect(0, 0, size, size);

  // Outer drop-shadow paper backing
  ctx.fillStyle = PAPERCRAFT_COLORS.inkOutline;
  roundRectPath(ctx, 22, 26, size - 44, size - 44, 34);
  ctx.fill();

  // Main xuan-paper capsule/talisman card
  ctx.fillStyle = vis.bg;
  roundRectPath(ctx, 18, 18, size - 44, size - 44, 34);
  ctx.fill();

  ctx.lineWidth = 8;
  ctx.strokeStyle = PAPERCRAFT_COLORS.inkOutline;
  ctx.stroke();

  // Colorblind-safe distinct border pattern per rarity
  ctx.save();
  ctx.strokeStyle = vis.border;
  if (rarity === 'N') {
    // 單線框
    ctx.lineWidth = 4;
    roundRectPath(ctx, 32, 32, size - 72, size - 72, 24);
    ctx.stroke();
  } else if (rarity === 'R') {
    // 雙線回紋
    ctx.lineWidth = 4;
    roundRectPath(ctx, 30, 30, size - 68, size - 68, 24);
    ctx.stroke();
    ctx.lineWidth = 3;
    roundRectPath(ctx, 40, 40, size - 88, size - 88, 18);
    ctx.stroke();
  } else if (rarity === 'SR') {
    // 祥雲紋 (dashed + corner dots)
    ctx.lineWidth = 5;
    ctx.setLineDash([16, 8]);
    roundRectPath(ctx, 32, 32, size - 72, size - 72, 24);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = vis.accent;
    for (const [cx, cy] of [
      [48, 48],
      [size - 56, 48],
      [48, size - 56],
      [size - 56, size - 56],
    ]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // SSR 雷紋金框
    ctx.lineWidth = 6;
    roundRectPath(ctx, 30, 30, size - 68, size - 68, 24);
    ctx.stroke();
    ctx.strokeStyle = PAPERCRAFT_COLORS.spiritGold;
    ctx.lineWidth = 4;
    roundRectPath(ctx, 40, 40, size - 88, size - 88, 18);
    ctx.stroke();
  }
  ctx.restore();

  // Center circular seal
  const cx = size / 2 - 4;
  const cy = size / 2 - 4;
  ctx.fillStyle = vis.accent;
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = PAPERCRAFT_COLORS.inkOutline;
  ctx.stroke();

  // Kanji seal character
  ctx.fillStyle = PAPERCRAFT_COLORS.inkOutline;
  ctx.font = '900 62px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(vis.seal, cx, cy + 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createSpiritPillarMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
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
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        float radial = 1.0 - abs(vUv.x - 0.5) * 2.0;
        radial = pow(max(0.0, radial), 1.4);
        float vertical = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float scroll = noise(vec2(vUv.x * 6.0, vUv.y * 5.0 - uTime * 2.4));
        float streak = 0.65 + 0.35 * sin(vUv.x * 18.0 + uTime * 3.0 + scroll * 3.0);
        // Rich tinted aura + bright warm xuan-paper core + crisp ink streaks
        float core = smoothstep(0.55, 0.92, radial);
        float inkStreak = step(0.82, fract(vUv.x * 7.0 + scroll * 0.35)) * 0.22;
        vec3 aura = uColor * (0.82 + 0.18 * streak);
        vec3 col = mix(aura, vec3(1.0, 0.973, 0.933), core * 0.85);
        col = mix(col, vec3(0.29, 0.208, 0.145), inkStreak * (1.0 - core));
        float alpha = clamp((0.25 + radial * 0.85) * vertical * (0.75 + 0.25 * streak), 0.0, 1.0);
        alpha *= smoothstep(0.0, 0.08, radial) * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
}

export function createBaguaTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Outer gold ring
  ctx.strokeStyle = PAPERCRAFT_COLORS.spiritGold;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.stroke();

  // Inner vermilion ring
  ctx.strokeStyle = PAPERCRAFT_COLORS.vermilion;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 168, 0, Math.PI * 2);
  ctx.stroke();

  // Octagon + Bagua trigram bars
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    ctx.fillStyle = i % 2 === 0 ? PAPERCRAFT_COLORS.spiritGold : PAPERCRAFT_COLORS.vermilion;
    for (let bar = 0; bar < 3; bar++) {
      const y = -196 - bar * 12;
      const broken = ((i >> bar) & 1) === 1;
      if (broken) {
        ctx.fillRect(-24, y, 19, 6);
        ctx.fillRect(5, y, 19, 6);
      } else {
        ctx.fillRect(-24, y, 48, 6);
      }
    }
    ctx.restore();
  }
  ctx.restore();

  // Center seal circle
  ctx.fillStyle = 'rgba(244, 185, 66, 0.25)';
  ctx.beginPath();
  ctx.arc(cx, cy, 86, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PAPERCRAFT_COLORS.spiritGold;
  ctx.lineWidth = 5;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createPaperLightningGroup(): THREE.Group {
  const group = new THREE.Group();
  const points = [
    new THREE.Vector2(0.0, 5.2),
    new THREE.Vector2(-0.55, 3.6),
    new THREE.Vector2(0.25, 3.3),
    new THREE.Vector2(-0.4, 1.7),
    new THREE.Vector2(0.35, 1.45),
    new THREE.Vector2(-0.1, 0.0),
  ];

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = a.distanceTo(b);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);

    const segGroup = new THREE.Group();
    segGroup.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, 0);
    segGroup.rotation.z = angle;

    const backGeo = new THREE.BoxGeometry(len + 0.14, 0.26, 0.04);
    const backMat = new THREE.MeshBasicMaterial({ color: 0x4a3525 });
    const backMesh = new THREE.Mesh(backGeo, backMat);
    backMesh.position.z = -0.02;

    const frontGeo = new THREE.BoxGeometry(len + 0.04, 0.16, 0.05);
    const frontMat = new THREE.MeshBasicMaterial({ color: 0xf4b942 });
    const frontMesh = new THREE.Mesh(frontGeo, frontMat);

    segGroup.add(backMesh, frontMesh);
    group.add(segGroup);
  }
  return group;
}

export interface ConfettiParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: number;
  life: number;
  maxLife: number;
}

export interface ConfettiPool {
  mesh: THREE.InstancedMesh;
  particles: ConfettiParticle[];
  burst: (origin: THREE.Vector3, count: number, speed?: number) => void;
  update: (dt: number) => void;
}

export function createConfettiPool(capacity = 96): ConfettiPool {
  const geo = new THREE.PlaneGeometry(0.16, 0.22);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;

  const palette = [
    new THREE.Color(PAPERCRAFT_COLORS.spiritGold),
    new THREE.Color(PAPERCRAFT_COLORS.vermilion),
    new THREE.Color(PAPERCRAFT_COLORS.creamWhite),
    new THREE.Color('#B07FD9'),
  ];

  const particles: ConfettiParticle[] = [];
  const dummy = new THREE.Object3D();
  dummy.scale.set(0, 0, 0);
  dummy.updateMatrix();

  for (let i = 0; i < capacity; i++) {
    particles.push({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      rot: new THREE.Euler(),
      rotVel: new THREE.Vector3(),
      scale: 1,
      life: 0,
      maxLife: 1.5,
    });
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, palette[i % palette.length]);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const burst = (origin: THREE.Vector3, count: number, speed = 5.5) => {
    let spawned = 0;
    for (let i = 0; i < particles.length && spawned < count; i++) {
      const p = particles[i];
      if (p.active) continue;
      p.active = true;
      p.pos.copy(origin);
      const theta = Math.random() * Math.PI * 2;
      const up = 0.4 + Math.random() * 1.1;
      const horiz = (0.3 + Math.random() * 0.9) * speed;
      p.vel.set(Math.cos(theta) * horiz, up * speed, Math.sin(theta) * horiz);
      p.rot.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      p.rotVel.set(
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
      );
      p.scale = 0.8 + Math.random() * 0.8;
      p.life = 0;
      p.maxLife = 1.1 + Math.random() * 0.7;
      spawned++;
    }
  };

  const update = (dt: number) => {
    let dirty = false;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (!p.active) continue;
      dirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      p.vel.y -= 9.5 * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.rot.x += p.rotVel.x * dt;
      p.rot.y += p.rotVel.y * dt;
      p.rot.z += p.rotVel.z * dt;
      const fade = 1 - p.life / p.maxLife;
      dummy.position.copy(p.pos);
      dummy.rotation.copy(p.rot);
      dummy.scale.setScalar(p.scale * Math.min(1, fade * 1.5));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    if (dirty) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  return { mesh, particles, burst, update };
}

export function createStandeeGroup(
  assetPath: string,
  width: number,
  height: number,
  opts: { withBase?: boolean; withShadow?: boolean } = {},
): THREE.Group {
  const { withBase = true, withShadow = false } = opts;
  const group = new THREE.Group();

  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
  });

  loadPathTexture(assetPath, (tex) => {
    if (group.userData.__disposed) return;
    mat.map = tex;
    mat.needsUpdate = true;
  });

  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  plane.position.y = height / 2 + 0.06;

  group.add(plane);
  if (withShadow) {
    group.add(createContactShadowDisc(width * 0.95, width * 0.42));
  }
  if (!withBase) {
    if (!withShadow) plane.position.y = height / 2;
    return group;
  }

  // Wooden base stand
  const baseGeo = new THREE.CylinderGeometry(width * 0.36, width * 0.42, 0.08, 16);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x8c5e35,
    roughness: 0.8,
  });
  const base = new THREE.Mesh(baseGeo, baseMat);
  base.position.y = 0.04;

  group.add(base);
  return group;
}

/** Soft elliptical papercraft contact shadow lying on the ground. */
export function createContactShadowDisc(width: number, depth: number): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    map: createContactShadowTexture(),
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.015;
  mesh.renderOrder = 1;
  return mesh;
}

/** 2.5D layered die-cut banyan / alley tree (chunky rounded foliage, cocoa ink outline). */
export function createPapercraftTreeTexture(seed = 0): THREE.CanvasTexture {
  const W = 512;
  const H = 640;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const ink = '#4A3525';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Trunk with aerial roots
    ctx.fillStyle = '#8C5E35';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(220, 630);
    ctx.bezierCurveTo(232, 520, 214, 430, 236, 330);
    ctx.lineTo(282, 330);
    ctx.bezierCurveTo(300, 430, 284, 520, 300, 630);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 6;
    for (const rx of [196, 330, 360]) {
      ctx.beginPath();
      ctx.moveTo(rx, 300);
      ctx.quadraticCurveTo(rx + 6, 420, rx - 4, 520);
      ctx.stroke();
    }
    // Layered rounded foliage blobs (back -> front)
    const layers: Array<[string, Array<[number, number, number]>]> = [
      ['#5E8E5C', [[150, 230, 110], [360, 220, 115], [256, 150, 125]]],
      ['#7AA867', [[110, 300, 85], [400, 300, 88], [256, 250, 120], [190, 170, 90], [330, 160, 92]]],
      ['#9CC07A', [[200, 280, 70], [320, 285, 72], [256, 200, 80]]],
    ];
    layers.forEach(([color, blobs], li) => {
      ctx.fillStyle = color;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 12 - li * 2;
      ctx.beginPath();
      for (const [bx, by, br] of blobs) {
        const jx = ((seed * 37 + bx) % 13) - 6;
        ctx.moveTo(bx + jx + br, by);
        ctx.arc(bx + jx, by, br, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.fill();
      // Warm paper highlight edge
      ctx.strokeStyle = 'rgba(255, 248, 238, 0.55)';
      ctx.lineWidth = 5;
      for (const [bx, by, br] of blobs) {
        ctx.beginPath();
        ctx.arc(bx, by, br * 0.78, Math.PI * 1.1, Math.PI * 1.55);
        ctx.stroke();
      }
    });
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCanvasStandee(tex: THREE.Texture, width: number, height: number): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.3,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  mesh.position.y = height / 2;
  return mesh;
}

export interface AlleyStageRefs {
  root: THREE.Group;
  machineGroup: THREE.Group;
  crankHandleGroup: THREE.Group;
  boboGroup: THREE.Group;
  cameoGroup: THREE.Group | null;
  pondCenter: THREE.Vector3;
  baguaMesh: THREE.Mesh;
  rippleRings: THREE.Mesh[];
  lightningGroup: THREE.Group;
  confetti: ConfettiPool;
  skyMat: THREE.MeshBasicMaterial;
  ambientLight: THREE.AmbientLight;
  keyLight: THREE.DirectionalLight;
}

export function buildAlleyDioramaStage(cameoCharId: CameoCharacterId | null): AlleyStageRefs {
  const root = new THREE.Group();

  const ambientLight = new THREE.AmbientLight(0xfff4e0, 1.35);
  const keyLight = new THREE.DirectionalLight(0xffe6c2, 1.2);
  keyLight.position.set(4, 10, 6);
  root.add(ambientLight, keyLight);

  // Warm paper sky backdrop plane behind pond
  const skyGeo = new THREE.PlaneGeometry(42, 22);
  const skyMat = new THREE.MeshBasicMaterial({ color: 0xffffff, map: createSkyGradientTexture() });
  const skyPlane = new THREE.Mesh(skyGeo, skyMat);
  skyPlane.position.set(0, 6.5, -13.5);
  root.add(skyPlane);

  // Alley paper ground
  const floorGeo = new THREE.PlaneGeometry(24, 24);
  const floorTex = createStoneFlagstoneTexture();
  floorTex.wrapS = THREE.RepeatWrapping;
  floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(6, 6);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: floorTex,
    roughness: 0.92,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  root.add(floor);

  // Alley runner path leading to pond
  const pathGeo = new THREE.PlaneGeometry(4.2, 13.0);
  const pathTex = createWoodTableTexture();
  pathTex.wrapS = THREE.RepeatWrapping;
  pathTex.wrapT = THREE.RepeatWrapping;
  pathTex.repeat.set(1, 3);
  const pathMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: pathTex,
    roughness: 0.95,
  });
  const path = new THREE.Mesh(pathGeo, pathMat);
  path.rotation.x = -Math.PI / 2;
  path.position.set(0, 0.01, -0.2);
  root.add(path);

  // Spirit Tea Pond (聚靈茶潭) at z = -5.6
  const pondCenter = new THREE.Vector3(0, 0.04, -5.6);
  const pondGeo = new THREE.CircleGeometry(3.4, 36);
  const pondMat = new THREE.MeshStandardMaterial({
    color: 0x4e8c84,
    roughness: 0.25,
    metalness: 0.15,
  });
  const pondMesh = new THREE.Mesh(pondGeo, pondMat);
  pondMesh.rotation.x = -Math.PI / 2;
  pondMesh.position.copy(pondCenter);
  root.add(pondMesh);

  // Wooden pond rim / fence
  const rimGeo = new THREE.RingGeometry(3.32, 3.62, 36);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x8c5e35,
    roughness: 0.85,
  });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.rotation.x = -Math.PI / 2;
  rim.position.set(pondCenter.x, 0.05, pondCenter.z);
  root.add(rim);

  // Bagua formation disc on water surface
  const baguaTex = createBaguaTexture();
  const baguaGeo = new THREE.PlaneGeometry(5.6, 5.6);
  const baguaMat = new THREE.MeshBasicMaterial({
    map: baguaTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const baguaMesh = new THREE.Mesh(baguaGeo, baguaMat);
  baguaMesh.rotation.x = -Math.PI / 2;
  baguaMesh.position.set(pondCenter.x, 0.07, pondCenter.z);
  root.add(baguaMesh);

  // Concentric ripple rings
  const rippleRings: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const rGeo = new THREE.RingGeometry(0.45, 0.56, 32);
    const rMat = new THREE.MeshBasicMaterial({
      color: 0xfff8ee,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(rGeo, rMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pondCenter.x, 0.08, pondCenter.z);
    root.add(ring);
    rippleRings.push(ring);
  }

  // Taiwanese alley props: awning, lanterns, red stools, banyan silhouettes, alley arch
  const awningMat = new THREE.MeshStandardMaterial({ color: 0xe85d4a, roughness: 0.8 });
  loadPathTexture('/assets/papercraft/diorama/tex_shop_awning_stripe.webp', (tex) => {
    if (root.userData.__disposed) return;
    awningMat.map = tex;
    awningMat.needsUpdate = true;
  });
  const leftAwning = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 7.5), awningMat);
  leftAwning.position.set(-4.2, 2.75, 1.5);
  leftAwning.rotation.z = -0.22;
  const rightAwning = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 7.5), awningMat);
  rightAwning.position.set(4.2, 2.75, 1.5);
  rightAwning.rotation.z = 0.22;
  root.add(leftAwning, rightAwning);

  // Red Taiwanese plastic stools: die-cut papercraft standees with soft contact shadows
  for (const [sx, sz] of [
    [-2.5, 2.2],
    [-2.7, -0.8],
    [2.6, 1.6],
    [2.8, -1.5],
  ]) {
    const stool = createStandeeGroup('/assets/cosmetics/mount_red_stool.webp', 0.62, 0.62, {
      withBase: false,
      withShadow: true,
    });
    stool.position.set(sx, 0, sz);
    root.add(stool);
  }

  // Layered die-cut banyan tree standees near pond
  for (const side of [-1, 1]) {
    const tree = createCanvasStandee(createPapercraftTreeTexture(side > 0 ? 1 : 0), 3.6, 4.5);
    tree.position.x = side * 4.8;
    tree.position.z = -5.8;
    tree.scale.x = side;
    const shadow = createContactShadowDisc(2.6, 1.0);
    shadow.position.set(side * 4.8, 0.015, -5.8);
    root.add(tree, shadow);
  }

  // Wooden alley crossbeams with hanging lanterns (no floor stands)
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x8c5e35, roughness: 0.85 });
  for (const lz of [2.6, -2.6]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.16, 0.16), beamMat);
    beam.position.set(0, 3.25, lz);
    root.add(beam);
    for (const lx of [-3.1, 3.1]) {
      const cord = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.03), beamMat);
      cord.position.set(lx, 3.02, lz);
      const lantern = createStandeeGroup('/assets/diorama/diorama_lantern.webp', 0.75, 0.9, {
        withBase: false,
      });
      lantern.position.set(lx, 1.97, lz);
      root.add(cord, lantern);
    }
  }

  // Wooden papercraft alley archway near the pond entrance (巷口靈茶舖)
  const archGroup = new THREE.Group();
  archGroup.position.set(0, 0, -3.9);
  for (const ax of [-2.3, 2.3]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.3, 0.22), beamMat);
    post.position.set(ax, 1.65, 0);
    archGroup.add(post);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.24, 0.26), beamMat);
  lintel.position.set(0, 3.38, 0);
  const signMat = new THREE.MeshBasicMaterial({
    map: createShopSignTexture(),
    transparent: true,
    side: THREE.DoubleSide,
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), signMat);
  sign.position.set(0, 3.82, 0.05);
  archGroup.add(lintel, sign);
  root.add(archGroup);

  // Interactive Gacha Machine (Phase 0 centerpiece)
  const machineGroup = createStandeeGroup(
    '/assets/papercraft/diorama/prop_gacha_machine.webp',
    1.85,
    2.25,
    { withBase: false, withShadow: true },
  );
  machineGroup.name = 'gacha_machine_hit';
  machineGroup.position.set(0, 0, 3.8);

  // Pulsing golden brass ring mounted over the machine's printed center dial
  const crankHandleGroup = new THREE.Group();
  crankHandleGroup.name = 'gacha_dial_ring';
  crankHandleGroup.position.set(0, 0.78, 0.06);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.17, 0.215, 40),
    new THREE.MeshBasicMaterial({
      color: 0xf4b942,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const notch = new THREE.Mesh(
    new THREE.CircleGeometry(0.035, 16),
    new THREE.MeshBasicMaterial({ color: 0xe85d4a, side: THREE.DoubleSide }),
  );
  notch.position.set(0, 0.19, 0.002);
  crankHandleGroup.add(ring, notch);
  machineGroup.add(crankHandleGroup);
  root.add(machineGroup);

  // Bobo standee next to machine
  const boboGroup = createStandeeGroup(
    '/assets/papercraft/standees/standee_bobo.webp',
    1.25,
    1.6,
    { withBase: false, withShadow: true },
  );
  boboGroup.position.set(-1.35, 0, 3.95);
  root.add(boboGroup);

  // Cameo standee (hidden below pond bank until fakeout trigger)
  let cameoGroup: THREE.Group | null = null;
  if (cameoCharId) {
    cameoGroup = createStandeeGroup(
      `/assets/papercraft/standees/standee_${cameoCharId}.webp`,
      1.3,
      1.65,
    );
    cameoGroup.position.set(2.55, -2.2, -3.5);
    cameoGroup.visible = false;
    root.add(cameoGroup);
  }

  // Zigzag paper-lightning (hidden until hitstop/smash)
  const lightningGroup = createPaperLightningGroup();
  lightningGroup.visible = false;
  root.add(lightningGroup);

  // Pre-allocated InstancedMesh confetti/gold-foil debris pool
  const confetti = createConfettiPool(96);
  root.add(confetti.mesh);

  return {
    root,
    machineGroup,
    crankHandleGroup,
    boboGroup,
    cameoGroup,
    pondCenter,
    baguaMesh,
    rippleRings,
    lightningGroup,
    confetti,
    skyMat,
    ambientLight,
    keyLight,
  };
}
