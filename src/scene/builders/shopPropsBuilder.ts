import * as THREE from 'three';
import { createDieCutPapercraftMesh } from './dieCutStandeeBuilder';
import { loadAssetTexture } from '../textures/textureCache';

export function createWoodenStandBase(width: number, depth: number): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(width * 0.45, width * 0.5, 0.07, 16);
  geo.scale(1, 1, depth / Math.max(0.01, width));
  const mat = new THREE.MeshStandardMaterial({
    color: 0xb68150,
    roughness: 0.78,
    metalness: 0.05,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.035;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Handcrafted Taiwanese Vermilion-Lacquer Cedar Tea-Dregs Basin with antique brass hoops.
 * Replaces the glossy bright-red plastic bucket so every 3D prop aligns with the wooden tea-shop craft bible.
 */
export function createPapercraftTrashCan(): {
  group: THREE.Group;
  lidPivot: THREE.Group;
  glowRing: THREE.Mesh;
} {
  const group = new THREE.Group();

  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.0, 0);

  const lacquerWoodMat = new THREE.MeshStandardMaterial({
    color: 0xd4523b,
    roughness: 0.62,
    metalness: 0.04,
  });
  loadAssetTexture('tex_shop_counter_wood', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    lacquerWoodMat.map = tex;
    lacquerWoodMat.color.setHex(0xf2765b);
    lacquerWoodMat.needsUpdate = true;
  });

  const cedarRimMat = new THREE.MeshStandardMaterial({
    color: 0x99653c,
    roughness: 0.72,
    metalness: 0.04,
  });
  const innerDarkMat = new THREE.MeshStandardMaterial({
    color: 0x3b2618,
    roughness: 0.94,
    metalness: 0.0,
  });
  const brassHoopMat = new THREE.MeshStandardMaterial({
    color: 0xf4c453,
    roughness: 0.34,
    metalness: 0.58,
  });

  // Tapered wooden stave tub body
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.34, 0.74, 20),
    lacquerWoodMat
  );
  body.position.y = 0.37;
  body.castShadow = true;
  body.receiveShadow = true;
  lidPivot.add(body);

  // Dark recessed interior tea-dregs well
  const innerWell = new THREE.Mesh(new THREE.CircleGeometry(0.365, 20), innerDarkMat);
  innerWell.rotation.x = -Math.PI / 2;
  innerWell.position.y = 0.742;
  lidPivot.add(innerWell);

  // Thick carved cedar top lip ring
  const topRim = new THREE.Mesh(new THREE.TorusGeometry(0.415, 0.038, 10, 24), cedarRimMat);
  topRim.rotation.x = Math.PI / 2;
  topRim.position.y = 0.735;
  topRim.castShadow = true;
  lidPivot.add(topRim);

  // Two antique brass binding hoops
  const upperHoop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.414, 0.404, 0.055, 20, 1, true),
    brassHoopMat
  );
  upperHoop.position.y = 0.56;
  lidPivot.add(upperHoop);

  const lowerHoop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.376, 0.366, 0.055, 20, 1, true),
    brassHoopMat
  );
  lowerHoop.position.y = 0.22;
  lidPivot.add(lowerHoop);

  // Two carved cedar side ear handles
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.14), cedarRimMat);
    ear.position.set(side * 0.425, 0.65, 0);
    ear.castShadow = true;
    lidPivot.add(ear);
  }

  group.add(lidPivot);

  // Invisible generous hit-volume cylinder so dragging items onto the basin feels effortless
  const hitProxy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.54, 0.48, 0.96, 12),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  hitProxy.position.y = 0.5;
  group.add(hitProxy);

  // Warm golden floor highlight glow ring (shown on drag hover)
  const glowRing = new THREE.Mesh(
    new THREE.RingGeometry(0.44, 0.64, 28),
    new THREE.MeshBasicMaterial({
      color: 0xffd24c,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  glowRing.rotation.x = -Math.PI / 2;
  glowRing.position.y = 0.02;
  group.add(glowRing);

  return { group, lidPivot, glowRing };
}

/**
 * Unified Live-3D Matte-Vinyl vintage tea shop cash register (`prop_cash_register.webp`).
 */
export function createPapercraftCashRegister(): THREE.Group {
  const group = new THREE.Group();
  const standee = createDieCutPapercraftMesh({
    assetKey: 'prop_cash_register',
    width: 0.92,
    height: 0.86,
    tiltX: -0.14,
    label: '收銀機',
    contactShadow: true,
  });
  group.add(standee);
  return group;
}

/**
 * Builds a crisp 3D rounded-cap dashed corridor route (6-8px visual width) with dark cocoa (#4A3525) underlay,
 * stepping dots, and directional chevron along `points` (§5.4).
 */
export function createCorridorPathVisual(params: {
  points: THREE.Vector3[];
  colorHex: number;
  spiritVeinIndices?: number[];
}): THREE.Group {
  const { points, colorHex, spiritVeinIndices = [] } = params;
  const group = new THREE.Group();
  if (points.length < 2) return group;

  const underlayMat = new THREE.MeshBasicMaterial({
    color: 0x4a3525,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const lineMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const dotMat = new THREE.MeshBasicMaterial({
    color: 0xfff8ee,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const veinMat = new THREE.MeshBasicMaterial({
    color: 0x4ce8ff,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });

  const y = 0.256;
  const dashWidth = 0.088;
  const underlayWidth = 0.135;
  const capRadius = dashWidth / 2;
  const underlayCapRadius = underlayWidth / 2;
  const dashStep = 0.24;
  const dashLen = 0.12;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len > 0.02) {
      const angle = Math.atan2(dz, dx);
      const ux = dx / len;
      const uz = dz / len;
      // Continuous subtle dark cocoa underlay rail for crisp figure-ground separation
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(len, 0.016, underlayWidth),
        underlayMat
      );
      rail.position.set((a.x + b.x) / 2, y - 0.004, (a.z + b.z) / 2);
      rail.rotation.y = -angle;
      group.add(rail);

      // Rounded-cap bright dashes on top
      const count = Math.max(2, Math.floor(len / dashStep));
      for (let d = 0; d < count; d++) {
        const t = (d + 0.5) / count;
        const cx = a.x + dx * t;
        const cz = a.z + dz * t;
        const seg = new THREE.Mesh(
          new THREE.BoxGeometry(dashLen, 0.024, dashWidth),
          lineMat
        );
        seg.position.set(cx, y + 0.004, cz);
        seg.rotation.y = -angle;
        group.add(seg);

        // Rounded end-caps on each dash
        const halfD = dashLen / 2;
        for (const dir of [-1, 1]) {
          const cap = new THREE.Mesh(
            new THREE.CylinderGeometry(capRadius, capRadius, 0.024, 10),
            lineMat
          );
          cap.position.set(cx + ux * halfD * dir, y + 0.004, cz + uz * halfD * dir);
          group.add(cap);

          const uCap = new THREE.Mesh(
            new THREE.CylinderGeometry(underlayCapRadius, underlayCapRadius, 0.016, 10),
            underlayMat
          );
          uCap.position.set(cx + ux * halfD * dir, y - 0.004, cz + uz * halfD * dir);
          group.add(uCap);
        }
      }
    }
  }

  // Stepping dots at intermediate corridor cells
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const outerDot = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.03, 16), underlayMat);
    outerDot.position.set(p.x, y + 0.003, p.z);
    group.add(outerDot);

    const midDot = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.034, 14), lineMat);
    midDot.position.set(p.x, y + 0.006, p.z);
    group.add(midDot);

    const innerDot = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.038, 12), dotMat);
    innerDot.position.set(p.x, y + 0.009, p.z);
    group.add(innerDot);
  }

  // Spirit vein cyan sparkle rings on touched spirit-vein cells
  for (const idx of spiritVeinIndices) {
    const p = points[idx];
    if (!p) continue;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.25, 20), veinMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(p.x, y + 0.015, p.z);
    group.add(ring);
  }

  // Directional chevron pointing into the final target cell
  const prev = points[points.length - 2];
  const end = points[points.length - 1];
  const angle = Math.atan2(end.z - prev.z, end.x - prev.x);
  const chevronBack = new THREE.Mesh(new THREE.ConeGeometry(0.175, 0.29, 4), underlayMat);
  chevronBack.position.set(
    end.x - Math.cos(angle) * 0.24,
    y + 0.015,
    end.z - Math.sin(angle) * 0.24
  );
  chevronBack.rotation.z = -Math.PI / 2;
  chevronBack.rotation.y = -angle;
  group.add(chevronBack);

  const chevron = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.24, 4), lineMat);
  chevron.position.set(
    end.x - Math.cos(angle) * 0.24,
    y + 0.022,
    end.z - Math.sin(angle) * 0.24
  );
  chevron.rotation.z = -Math.PI / 2;
  chevron.rotation.y = -angle;
  group.add(chevron);

  return group;
}

/**
 * Builds a rounded-cap dashed crimson line with dark cocoa (#4A3525) underlay from `from` to `to`
 * plus a bold 3D `✕` marker at `to` (§5.4).
 */
export function createBlockedRouteVisual(from: THREE.Vector3, to: THREE.Vector3): THREE.Group {
  const group = new THREE.Group();
  const underlayMat = new THREE.MeshBasicMaterial({
    color: 0x4a3525,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const redMat = new THREE.MeshBasicMaterial({
    color: 0xe8483c,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });

  const y = 0.265;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dz);
  const angle = Math.atan2(dz, dx);

  if (dist > 0.15) {
    const step = 0.26;
    const dashLen = 0.13;
    const count = Math.max(1, Math.floor((dist - 0.2) / step));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const cx = from.x + dx * t;
      const cz = from.z + dz * t;
      const uDash = new THREE.Mesh(new THREE.BoxGeometry(dashLen + 0.04, 0.022, 0.13), underlayMat);
      uDash.position.set(cx, y - 0.004, cz);
      uDash.rotation.y = -angle;
      group.add(uDash);

      const dash = new THREE.Mesh(new THREE.BoxGeometry(dashLen, 0.028, 0.085), redMat);
      dash.position.set(cx, y + 0.002, cz);
      dash.rotation.y = -angle;
      group.add(dash);
    }
  }

  // Bold 3D X cross marker with #4A3525 dark cocoa outline on the blocked target cell
  for (const rot of [Math.PI / 4, -Math.PI / 4]) {
    const uBar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.032, 0.16), underlayMat);
    uBar.position.set(to.x, y + 0.008, to.z);
    uBar.rotation.y = rot;
    group.add(uBar);

    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 0.105), redMat);
    bar.position.set(to.x, y + 0.016, to.z);
    bar.rotation.y = rot;
    group.add(bar);
  }

  return group;
}


export function createPapercraftGachaMachine(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'gacha_machine';
  group.userData = { interactiveKind: 'gacha_machine' };

  const standee = createDieCutPapercraftMesh({
    assetKey: 'prop_gacha_machine',
    width: 1.72,
    height: 2.12,
    tiltX: -0.10,
    label: '機緣販賣機',
    contactShadow: true,
  });
  standee.position.y = 0.0;
  group.add(standee);

  // Invisible click hit-box for reliable pointer interaction
  const hitBox = new THREE.Mesh(
    new THREE.BoxGeometry(1.16, 2.05, 0.72),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  hitBox.position.y = 1.05;
  group.add(hitBox);

  group.traverse((obj) => {
    obj.userData.interactiveKind = 'gacha_machine';
  });

  return group;
}

/**
 * Unified Live-3D Matte-Vinyl street Race Notice Board ("檢定公告欄") standing beside the tea counter (§7.1, §9-1).
 */
export function createPapercraftRaceBoard(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'race_board';
  group.userData = { interactiveKind: 'race_board' };

  const standee = createDieCutPapercraftMesh({
    assetKey: 'prop_race_board',
    width: 1.74,
    height: 2.04,
    tiltX: -0.10,
    label: '檢定公告欄',
    contactShadow: true,
  });
  standee.position.y = 0.0;
  group.add(standee);

  // Invisible click hit-box for reliable pointer interaction
  const hitBox = new THREE.Mesh(
    new THREE.BoxGeometry(1.22, 1.98, 0.66),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  hitBox.position.y = 1.02;
  group.add(hitBox);

  group.traverse((obj) => {
    obj.userData.interactiveKind = 'race_board';
  });

  return group;
}
