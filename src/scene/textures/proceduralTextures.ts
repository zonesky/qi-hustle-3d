import * as THREE from 'three';

export function createStoneFlagstoneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm cream-stone base grout
    ctx.fillStyle = '#C9BCA8';
    ctx.fillRect(0, 0, 512, 512);

    const rows = 4;
    const cols = 4;
    const tileH = 512 / rows;
    const tileW = 512 / cols;
    const shades = ['#E4DAC9', '#DDD2BF', '#E8DFCF', '#D7CBB7', '#E0D5C3'];

    for (let r = 0; r < rows; r++) {
      const offsetX = r % 2 === 1 ? tileW * 0.5 : 0;
      for (let c = -1; c <= cols; c++) {
        const x = c * tileW + offsetX;
        const y = r * tileH;
        const shade = shades[(r * 5 + c + 7) % shades.length];
        ctx.fillStyle = shade;
        roundRect(ctx, x + 4, y + 4, tileW - 8, tileH - 8, 8);
        ctx.fill();

        // Subtle inner highlight along top-left edge
        ctx.strokeStyle = 'rgba(255, 250, 240, 0.45)';
        ctx.lineWidth = 2;
        roundRect(ctx, x + 6, y + 6, tileW - 12, tileH - 12, 6);
        ctx.stroke();

        // Subtle warm taupe stone bevel bottom-right
        ctx.strokeStyle = 'rgba(96, 78, 60, 0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 10, y + tileH - 6);
        ctx.lineTo(x + tileW - 6, y + tileH - 6);
        ctx.lineTo(x + tileW - 6, y + 10);
        ctx.stroke();
      }
    }

    // Subtle paper-stone grain speckles
    for (let i = 0; i < 900; i++) {
      const x = (i * 131) % 512;
      const y = (i * 211) % 512;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 252, 244, 0.14)' : 'rgba(92, 74, 58, 0.08)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 8);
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
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.0, '#7E6A7C');
    grad.addColorStop(0.38, '#C89982');
    grad.addColorStop(0.72, '#F2C799');
    grad.addColorStop(1.0, '#F8DEC0');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let cachedContactShadowTexture: THREE.CanvasTexture | null = null;

/**
 * Soft elliptical contact shadow texture for standees and board items (shared cached instance).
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
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0, 'rgba(54, 37, 25, 0.58)');
    grad.addColorStop(0.55, 'rgba(54, 37, 25, 0.28)');
    grad.addColorStop(1, 'rgba(54, 37, 25, 0)');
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

