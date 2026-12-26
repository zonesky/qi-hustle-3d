import * as THREE from 'three';

export function createStoneFlagstoneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Soft warm clay-mortar base matching the Q-style miniature diorama palette (no harsh dark cracks)
    ctx.fillStyle = '#B8A288';
    ctx.fillRect(0, 0, 512, 512);

    const rows = 6;
    const cols = 6;
    const tileH = 512 / rows;
    const tileW = 512 / cols;
    // Calm, low-contrast matte warm-sandstone & cream-terracotta pavers so the board & props pop
    const shades = ['#DFD0BA', '#D9C7AF', '#E4D6C1', '#D3C0A7', '#DCD0BC', '#E1D2BC'];

    for (let r = 0; r < rows; r++) {
      const offsetX = r % 2 === 1 ? tileW * 0.5 : 0;
      for (let c = -1; c <= cols; c++) {
        const x = c * tileW + offsetX;
        const y = r * tileH;
        const shade = shades[((r * 7 + c * 3) % shades.length + shades.length) % shades.length];
        ctx.fillStyle = shade;
        roundRect(ctx, x + 3, y + 3, tileW - 6, tileH - 6, 10);
        ctx.fill();

        // Soft pillowed clay top-left bevel highlight (echoing notice board & gacha machine smoothness)
        ctx.strokeStyle = 'rgba(255, 249, 238, 0.34)';
        ctx.lineWidth = 2;
        roundRect(ctx, x + 5, y + 5, tileW - 10, tileH - 10, 8);
        ctx.stroke();

        // Gentle warm umber lower-edge bevel (no thick cartoon outline)
        ctx.strokeStyle = 'rgba(116, 88, 64, 0.16)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 9, y + tileH - 5);
        ctx.lineTo(x + tileW - 9, y + tileH - 5);
        ctx.stroke();
      }
    }

    // Fine matte ceramic/clay micro-speckle matching Blender clay_atlas_tex
    for (let i = 0; i < 1400; i++) {
      const x = (i * 131 + 17) % 512;
      const y = (i * 211 + 43) % 512;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 250, 240, 0.12)' : 'rgba(104, 78, 56, 0.065)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9.5, 7.6);
  return tex;
}

/**
 * Clean warm terracotta-and-sandstone veranda tile strip texture for the shopfront porch zone.
 */
export function createVerandaDeckTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#A8896D';
    ctx.fillRect(0, 0, 512, 256);

    const rows = 4;
    const cols = 8;
    const tileH = 256 / rows;
    const tileW = 512 / cols;
    const shades = ['#D4B799', '#CBAB8C', '#DAC0A4', '#C5A485'];

    for (let r = 0; r < rows; r++) {
      const offX = r % 2 === 1 ? tileW * 0.5 : 0;
      for (let c = -1; c <= cols; c++) {
        const x = c * tileW + offX;
        const y = r * tileH;
        ctx.fillStyle = shades[((r * 5 + c) % shades.length + shades.length) % shades.length];
        roundRect(ctx, x + 2.5, y + 2.5, tileW - 5, tileH - 5, 7);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 248, 234, 0.28)';
        ctx.lineWidth = 1.5;
        roundRect(ctx, x + 4.5, y + 4.5, tileW - 9, tileH - 9, 5);
        ctx.stroke();
      }
    }

    for (let i = 0; i < 800; i++) {
      const x = (i * 157 + 11) % 512;
      const y = (i * 97 + 29) % 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 248, 235, 0.10)' : 'rgba(90, 62, 42, 0.06)';
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5.5, 1.3);
  return tex;
}

/**
 * Procedural crimson & cream striped cloth awning texture.
 */
export function createAwningStripeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const stripeCount = 14;
    const stripeW = 512 / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#B94332' : '#F8EFE0';
      ctx.fillRect(i * stripeW, 0, stripeW + 1, 128);
    }
    // Subtle woven fabric horizontal threads
    ctx.fillStyle = 'rgba(74, 53, 37, 0.06)';
    for (let y = 0; y < 128; y += 6) {
      ctx.fillRect(0, y, 512, 2);
    }
    // Bottom stitched hem
    ctx.fillStyle = 'rgba(74, 53, 37, 0.22)';
    ctx.fillRect(0, 118, 512, 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural wooden hanging signboard texture: 巷口靈茶舖.
 */
export function createShopSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const drawSign = () => {
    if (!ctx) return;
    // Warm handcrafted matte-vinyl wooden plaque background with soft top-to-bottom lighting
    const bgGrad = ctx.createLinearGradient(0, 0, 0, 160);
    bgGrad.addColorStop(0, '#FFF9EE');
    bgGrad.addColorStop(0.65, '#F8EBD4');
    bgGrad.addColorStop(1, '#EAD4B2');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 512, 160);

    // Soft carved rounded inner molding frame
    const drawRoundRect = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    };
    ctx.strokeStyle = '#5A3A26';
    ctx.lineWidth = 10;
    drawRoundRect(8, 8, 496, 144, 18);
    ctx.stroke();

    ctx.strokeStyle = '#C8553D';
    ctx.lineWidth = 3.5;
    drawRoundRect(20, 20, 472, 120, 12);
    ctx.stroke();

    // Brass corner studs matching miniature vinyl toy aesthetic
    for (const [cx, cy] of [[34, 34], [478, 34], [34, 126], [478, 126]]) {
      ctx.fillStyle = '#E6B24C';
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5A3A26';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Soft warm emboss + crisp calligraphy
    ctx.font = '900 62px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Heiti TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 250, 240, 0.85)';
    ctx.fillText('巷口靈茶舖', 256, 85);
    ctx.fillStyle = '#4A3525';
    ctx.fillText('巷口靈茶舖', 256, 82);
  };

  drawSign();
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    document.fonts.ready.then(() => {
      drawSign();
      tex.needsUpdate = true;
    });
  }
  return tex;
}

/**
 * Soft warm afternoon-twilight sky gradient for the 3D papercraft alley horizon.
 */
export function createSkyGradientTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Cozy warm Taiwanese golden-hour dusk sky harmonizing with Q-style terracotta clay village
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.0, '#49425E');
    grad.addColorStop(0.28, '#7A5B6B');
    grad.addColorStop(0.56, '#C4846E');
    grad.addColorStop(0.80, '#E8B488');
    grad.addColorStop(1.0, '#F3D6B0');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Soft painterly twilight cloud bands & warm lantern-hour glow
    const clouds: Array<[number, number, number, number, string]> = [
      [110, 140, 120, 28, 'rgba(255, 224, 188, 0.16)'],
      [390, 118, 130, 30, 'rgba(255, 220, 182, 0.15)'],
      [256, 225, 190, 38, 'rgba(255, 228, 190, 0.18)'],
      [96, 305, 150, 32, 'rgba(255, 232, 198, 0.22)'],
      [410, 290, 145, 30, 'rgba(255, 226, 192, 0.20)'],
    ];
    for (const [cx, cy, rx, ry, col] of clouds) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const rg = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
      rg.addColorStop(0, col);
      rg.addColorStop(1, 'rgba(255, 224, 188, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Tiny soft twilight starlight specks in upper sky
    for (let i = 0; i < 28; i++) {
      const sx = (i * 97 + 31) % 512;
      const sy = (i * 53 + 19) % 190;
      const sr = i % 3 === 0 ? 2.2 : 1.4;
      ctx.fillStyle = 'rgba(255, 246, 222, 0.42)';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let cachedContactShadowTexture: THREE.CanvasTexture | null = null;
let cachedRectContactAOTexture: THREE.CanvasTexture | null = null;
let cachedHorizonMistTexture: THREE.CanvasTexture | null = null;
let cachedLanternPoolTexture: THREE.CanvasTexture | null = null;
let cachedSteamWispTexture: THREE.CanvasTexture | null = null;

/**
 * Soft elliptical contact shadow texture for standees and board items (shared cached instance).
 * Uses warm-umber ink tones (#362519 -> #4A3525) — never pure black #000000.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadowTexture) {
    return cachedContactShadowTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(54, 37, 25, 0.66)');
    grad.addColorStop(0.38, 'rgba(64, 44, 30, 0.44)');
    grad.addColorStop(0.72, 'rgba(74, 53, 37, 0.16)');
    grad.addColorStop(1.0, 'rgba(74, 53, 37, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__sharedCache = true;
  cachedContactShadowTexture = tex;
  return tex;
}

/**
 * Soft rounded-rectangle warm ambient occlusion decal texture for grounding the
 * wooden merge board, joker rack plinth, and foreground tea counter onto stone pavers.
 */
export function createRectContactAOTexture(): THREE.CanvasTexture {
  if (cachedRectContactAOTexture) {
    return cachedRectContactAOTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    // Layered soft rounded rectangles to produce smooth edge falloff without blur filter gaps
    const layers: Array<{ inset: number; radius: number; alpha: number }> = [
      { inset: 8, radius: 36, alpha: 0.08 },
      { inset: 16, radius: 32, alpha: 0.11 },
      { inset: 26, radius: 28, alpha: 0.14 },
      { inset: 36, radius: 24, alpha: 0.18 },
      { inset: 46, radius: 20, alpha: 0.22 },
      { inset: 56, radius: 16, alpha: 0.22 },
    ];
    for (const layer of layers) {
      ctx.fillStyle = `rgba(54, 37, 25, ${layer.alpha})`;
      roundRect(
        ctx,
        layer.inset,
        layer.inset,
        256 - layer.inset * 2,
        256 - layer.inset * 2,
        layer.radius
      );
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__sharedCache = true;
  cachedRectContactAOTexture = tex;
  return tex;
}

/**
 * Soft twilight alley mist/vignette gradient used along the rear stone edge so the
 * courtyard dissolves seamlessly into the evening xianxia lane skyline.
 */
export function createHorizonMistTexture(): THREE.CanvasTexture {
  if (cachedHorizonMistTexture) {
    return cachedHorizonMistTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, 'rgba(84, 68, 82, 0.88)');
    grad.addColorStop(0.32, 'rgba(116, 89, 86, 0.56)');
    grad.addColorStop(0.66, 'rgba(148, 114, 96, 0.20)');
    grad.addColorStop(1.0, 'rgba(148, 114, 96, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__sharedCache = true;
  cachedHorizonMistTexture = tex;
  return tex;
}

/**
 * Procedural weathered sandstone curb & stepped lane edging texture with warm mortar seams.
 */
export function createWeatheredStoneCurbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#B8A894';
    ctx.fillRect(0, 0, 512, 256);

    const blocks = 4;
    const bw = 512 / blocks;
    const shades = ['#CEC0AC', '#C5B6A0', '#D3C6B2', '#BFB09B'];
    for (let i = 0; i < blocks; i++) {
      const x = i * bw;
      ctx.fillStyle = shades[i % shades.length];
      roundRect(ctx, x + 4, 6, bw - 8, 244, 6);
      ctx.fill();

      // Top highlight lip
      ctx.fillStyle = 'rgba(255, 248, 236, 0.34)';
      ctx.fillRect(x + 8, 8, bw - 16, 10);

      // Warm ink-brown mortar seam & base weathering
      ctx.fillStyle = 'rgba(74, 53, 37, 0.36)';
      ctx.fillRect(x, 0, 4, 256);

      const baseGrad = ctx.createLinearGradient(0, 180, 0, 256);
      baseGrad.addColorStop(0, 'rgba(74, 53, 37, 0)');
      baseGrad.addColorStop(1, 'rgba(74, 66, 48, 0.38)');
      ctx.fillStyle = baseGrad;
      ctx.fillRect(x + 4, 180, bw - 8, 76);
    }

    // Subtle matte stone grain speckles
    for (let i = 0; i < 650; i++) {
      const x = (i * 113) % 512;
      const y = (i * 179) % 256;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 250, 240, 0.16)' : 'rgba(74, 53, 37, 0.11)';
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

/**
 * Procedural weathered hinoki/cedar vertical wood texture for the rear courtyard lane fence.
 */
export function createCedarSlatTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#7E5436';
    ctx.fillRect(0, 0, 256, 256);

    const planks = 4;
    const pw = 256 / planks;
    const tones = ['#84593A', '#7A5033', '#8B5F3E', '#744B2F'];
    for (let p = 0; p < planks; p++) {
      const x = p * pw;
      ctx.fillStyle = tones[p % tones.length];
      ctx.fillRect(x + 2, 0, pw - 4, 256);

      // Subtle vertical wood grain streaks
      for (let g = 0; g < 10; g++) {
        const gx = x + 6 + (g * (pw - 12)) / 10;
        ctx.strokeStyle =
          g % 2 === 0 ? 'rgba(74, 53, 37, 0.18)' : 'rgba(255, 232, 204, 0.09)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        for (let y = 0; y <= 256; y += 32) {
          ctx.lineTo(gx + Math.sin((y + g * 29) * 0.04) * 2.2, y);
        }
        ctx.stroke();
      }

      // Plank joint
      ctx.fillStyle = 'rgba(74, 53, 37, 0.42)';
      ctx.fillRect(x, 0, 2, 256);
    }

    // Subtle dark base grounding patina
    const baseGrad = ctx.createLinearGradient(0, 175, 0, 256);
    baseGrad.addColorStop(0, 'rgba(74, 53, 37, 0)');
    baseGrad.addColorStop(1, 'rgba(64, 42, 28, 0.34)');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 175, 256, 81);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Hand-thrown Taiwanese matte-satin terracotta/glazed stoneware planter texture.
 */
export function createTerracottaPotTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bodyGrad = ctx.createLinearGradient(0, 0, 0, 256);
    bodyGrad.addColorStop(0.0, '#C77A52');
    bodyGrad.addColorStop(0.18, '#B86A44');
    bodyGrad.addColorStop(0.55, '#A95C3A');
    bodyGrad.addColorStop(0.88, '#8E4B2F');
    bodyGrad.addColorStop(1.0, '#6F3A25');
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle stoneware glaze bands & throwing rings
    ctx.fillStyle = 'rgba(246, 224, 194, 0.16)';
    ctx.fillRect(0, 14, 256, 12);
    ctx.fillStyle = 'rgba(74, 53, 37, 0.24)';
    ctx.fillRect(0, 32, 256, 5);
    ctx.fillStyle = 'rgba(232, 186, 122, 0.18)';
    ctx.fillRect(0, 96, 256, 14);
    ctx.fillStyle = 'rgba(74, 53, 37, 0.16)';
    for (let y = 44; y < 240; y += 16) {
      ctx.fillRect(0, y, 256, 1.5);
    }

    // Kiln mineral speckles
    for (let i = 0; i < 420; i++) {
      const x = (i * 89) % 256;
      const y = (i * 151) % 256;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 240, 220, 0.12)' : 'rgba(74, 53, 37, 0.14)';
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Hand-painted matte clay-figurine miniature tea-bush / sage-jade foliage texture
 * so sculpted courtyard planters match the handcrafted diorama art bible (no flat poly).
 */
export function createMiniatureFoliageTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#789A6C');
    grad.addColorStop(0.55, '#597B55');
    grad.addColorStop(1.0, '#3D573F');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Layered hand-painted botanical leaf strokes
    const leafPalette = ['#89AB78', '#6B8F63', '#4E6F4B', '#98B47E', '#3F5A40'];
    for (let i = 0; i < 160; i++) {
      const x = (i * 73 + 19) % 256;
      const y = (i * 107 + 13) % 256;
      const rx = 10 + (i % 9);
      const ry = 5 + (i % 5);
      const angle = ((i * 41) % 360) * (Math.PI / 180);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillStyle = leafPalette[i % leafPalette.length];
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      // Subtle #4A3525 warm ink rim shadow on lower side
      ctx.strokeStyle = 'rgba(74, 53, 37, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // Tiny warm tea-blossom buds scattered sparingly
    for (let i = 0; i < 14; i++) {
      const x = (i * 97 + 31) % 240 + 8;
      const y = (i * 53 + 22) % 180 + 12;
      ctx.fillStyle = i % 2 === 0 ? '#F4E5C8' : '#EBC67E';
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Warm golden-amber radial light pool decal texture cast by hanging tea-shop lanterns onto stone pavers.
 */
export function createLanternPoolTexture(): THREE.CanvasTexture {
  if (cachedLanternPoolTexture) {
    return cachedLanternPoolTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(255, 206, 128, 0.65)');
    grad.addColorStop(0.38, 'rgba(244, 162, 74, 0.34)');
    grad.addColorStop(0.74, 'rgba(218, 124, 52, 0.10)');
    grad.addColorStop(1.0, 'rgba(218, 124, 52, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__sharedCache = true;
  cachedLanternPoolTexture = tex;
  return tex;
}

/**
 * Soft curling warm cream-washi steam wisp texture for rising tea furnace / cauldron steam.
 */
export function createSteamWispTexture(): THREE.CanvasTexture {
  if (cachedSteamWispTexture) {
    return cachedSteamWispTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    // Overlapping soft puffs forming a gentle organic curling wisp
    const puffs: Array<[number, number, number, number]> = [
      [58, 76, 36, 0.42],
      [70, 56, 34, 0.38],
      [56, 40, 28, 0.30],
      [64, 64, 44, 0.24],
    ];
    for (const [cx, cy, r, a] of puffs) {
      const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
      grad.addColorStop(0.0, `rgba(255, 247, 234, ${a})`);
      grad.addColorStop(0.55, `rgba(246, 232, 212, ${a * 0.48})`);
      grad.addColorStop(1.0, 'rgba(246, 232, 212, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__sharedCache = true;
  cachedSteamWispTexture = tex;
  return tex;
}

/**
 * Builds a dilated, gap-free silhouette CanvasTexture from a loaded sprite texture
 * so PCFSoftShadowMap casts a single continuous character/item shadow with zero neck/head gaps.
 */

export function createWoodTableTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#8F6240';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle plank bands
    const plankHeight = 128;
    for (let y = 0; y < 512; y += plankHeight) {
      const shade = (y / plankHeight) % 2 === 0 ? '#976946' : '#895D3C';
      ctx.fillStyle = shade;
      ctx.fillRect(0, y, 512, plankHeight);

      // Plank seam
      ctx.fillStyle = 'rgba(74, 53, 37, 0.35)';
      ctx.fillRect(0, y, 512, 3);

      // Wood grain lines
      for (let g = 0; g < 18; g++) {
        const gy = y + 8 + (g * (plankHeight - 14)) / 18;
        ctx.strokeStyle =
          g % 3 === 0 ? 'rgba(74, 53, 37, 0.14)' : 'rgba(255, 238, 214, 0.08)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        for (let x = 0; x <= 512; x += 64) {
          const wave = Math.sin((x + g * 37) * 0.022) * 3.5;
          ctx.lineTo(x, gy + wave);
        }
        ctx.stroke();
      }
    }

    // Subtle craft paper grain speckles
    for (let i = 0; i < 650; i++) {
      const x = (i * 97) % 512;
      const y = (i * 193) % 512;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,248,238,0.04)' : 'rgba(74,53,37,0.06)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 5);
  return tex;
}

/**
 * Procedural fallback token texture (cream die-cut badge + emoji) while WebP loads or for placeholders.
 */
export function createDieCutFallbackTexture(
  emoji: string,
  bgColor: string,
  label?: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);

    // Cream cardboard die-cut backing
    ctx.fillStyle = '#FFF8EE';
    roundRect(ctx, 18, 18, 220, 220, 44);
    ctx.fill();

    // Ink outline (#4A3525)
    ctx.strokeStyle = '#4A3525';
    ctx.lineWidth = 8;
    roundRect(ctx, 18, 18, 220, 220, 44);
    ctx.stroke();

    // Inner color circle
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.arc(128, 122, 78, 0, Math.PI * 2);
    ctx.fill();

    // Emoji
    ctx.font = '102px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, 128, 124);

    if (label) {
      ctx.fillStyle = '#4A3525';
      ctx.font = 'bold 24px "Noto Sans TC", sans-serif';
      ctx.fillText(label.slice(0, 6), 128, 212);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSoftDustTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 244, 214, 0.95)');
    grad.addColorStop(0.45, 'rgba(255, 220, 150, 0.45)');
    grad.addColorStop(1, 'rgba(255, 220, 150, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createVignetteFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 256, 80, 256, 256, 256);
    grad.addColorStop(0, 'rgba(255, 232, 195, 0.0)');
    grad.addColorStop(0.65, 'rgba(74, 53, 37, 0.14)');
    grad.addColorStop(1, 'rgba(54, 37, 25, 0.65)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

