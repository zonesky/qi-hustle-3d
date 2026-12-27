import * as THREE from 'three';
import { createDieCutPapercraftMesh } from './dieCutStandeeBuilder';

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
