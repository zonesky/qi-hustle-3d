import * as THREE from 'three';
import {
  clearAndDisposeGroup,
  createAwningStripeTexture,
  createDieCutPapercraftMesh,
  createPapercraftCashRegister,
  createPapercraftTrashCan,
  createShopSignTexture,
  createSkyGradientTexture,
  createSoftDustTexture,
  createStoneFlagstoneTexture,
  createVignetteFloorTexture,
} from '../papercraftFactory';

export function setupDioramaLighting(scene: THREE.Scene): {
  lanternLight: THREE.PointLight;
} {
  const hemi = new THREE.HemisphereLight(0xfff8ec, 0x6b5344, 0.88);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1dc, 1.72);
  sun.position.set(5.5, 11.5, 6.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 32;
  sun.shadow.camera.left = -8.5;
  sun.shadow.camera.right = 8.5;
  sun.shadow.camera.top = 8.5;
  sun.shadow.camera.bottom = -8.5;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.025;
  scene.add(sun);

  const rimLight = new THREE.DirectionalLight(0xffcda0, 0.5);
  rimLight.position.set(-6, 5, -7);
  scene.add(rimLight);

  const lanternLight = new THREE.PointLight(0xffb454, 2.3, 14, 1.6);
  lanternLight.position.set(0, 2.7, -3.2);
  scene.add(lanternLight);

  return { lanternLight };
}

export function buildEnvironmentStage(shopStageGroup: THREE.Group): {
  boboGroup: THREE.Group;
  boboWorldPos: THREE.Vector3;
  lanternGroups: THREE.Group[];
  dustPoints: THREE.Points;
} {
  // 1. Warm pale stone-tile / alley flagstone papercraft floor (high contrast vs stall & board)
  const stoneTex = createStoneFlagstoneTexture();
  const floorGeo = new THREE.PlaneGeometry(58, 46);
  const floorMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.9,
    metalness: 0.02,
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, 0, -2);
  floorMesh.receiveShadow = true;
  shopStageGroup.add(floorMesh);

  // Subtle warm vignette around edges
  const vigTex = createVignetteFloorTexture();
  const vigGeo = new THREE.PlaneGeometry(24, 18);
  const vigMat = new THREE.MeshBasicMaterial({
    map: vigTex,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const vigMesh = new THREE.Mesh(vigGeo, vigMat);
  vigMesh.rotation.x = -Math.PI / 2;
  vigMesh.position.set(0, 0.004, -0.5);
  shopStageGroup.add(vigMesh);

  // 2. Pure 3D Twilight-Afternoon Sky Gradient Backdrop (zero 2D old bitmap!)
  const skyTex = createSkyGradientTexture();
  const skyGeo = new THREE.PlaneGeometry(46, 18);
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.position.set(0, 6.2, -13.5);
  shopStageGroup.add(skyMesh);

  // Shared papercraft architectural materials
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x4a3525,
    roughness: 0.85,
  });
  const creamPlasterMat = new THREE.MeshStandardMaterial({
    color: 0xf4e6d2,
    roughness: 0.88,
  });
  const alleyWallMat = new THREE.MeshStandardMaterial({
    color: 0xd9c2a8,
    roughness: 0.9,
  });
  const roofTileMat = new THREE.MeshStandardMaterial({
    color: 0x524542,
    roughness: 0.82,
  });
  const terracottaTileMat = new THREE.MeshStandardMaterial({
    color: 0x9c4b39,
    roughness: 0.8,
  });
  const warmWindowGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffe4a8,
    emissive: 0xffb84d,
    emissiveIntensity: 0.55,
    roughness: 0.6,
  });

  // 3. Distant 3D Papercraft Alley Courtyard Walls & Tiled Roof Silhouettes
  for (const side of [-1, 1]) {
    const wingWall = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.6, 0.55), alleyWallMat);
    wingWall.position.set(side * 7.8, 1.8, -5.4);
    wingWall.receiveShadow = true;
    wingWall.castShadow = true;
    shopStageGroup.add(wingWall);

    const wingCap = new THREE.Mesh(new THREE.BoxGeometry(6.7, 0.22, 0.85), roofTileMat);
    wingCap.position.set(side * 7.8, 3.68, -5.4);
    wingCap.castShadow = true;
    shopStageGroup.add(wingCap);

    // Distant background courtyard buildings
    const bgHouse = new THREE.Mesh(new THREE.BoxGeometry(7.2, 5.4, 1.2), alleyWallMat);
    bgHouse.position.set(side * 7.2, 2.7, -9.2);
    shopStageGroup.add(bgHouse);

    const bgRoof = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.45, 2.2), roofTileMat);
    bgRoof.position.set(side * 7.2, 5.5, -9.0);
    bgRoof.rotation.x = 0.22;
    shopStageGroup.add(bgRoof);
  }

  // Distant center-back alley ridge wall
  const farWall = new THREE.Mesh(new THREE.BoxGeometry(10.5, 4.6, 0.6), alleyWallMat);
  farWall.position.set(0, 2.3, -9.8);
  shopStageGroup.add(farWall);
  const farRoof = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.42, 2.0), terracottaTileMat);
  farRoof.position.set(0, 4.75, -9.5);
  farRoof.rotation.x = 0.2;
  shopStageGroup.add(farRoof);

  // 4. 3D Tea Shop Back Wall behind Bobo & Counter (z = -5.15)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(9.6, 4.0, 0.28), creamPlasterMat);
  backWall.position.set(0, 2.0, -5.15);
  backWall.receiveShadow = true;
  shopStageGroup.add(backWall);

  // Wainscoting dark timber dado along lower back wall
  const dado = new THREE.Mesh(new THREE.BoxGeometry(9.65, 1.15, 0.34), darkTrimMat);
  dado.position.set(0, 0.58, -5.12);
  dado.receiveShadow = true;
  shopStageGroup.add(dado);

  // Glowing craft wood lattice windows on left & right of back wall
  for (const wx of [-2.85, 2.85]) {
    const winFrame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.55, 0.14), darkTrimMat);
    winFrame.position.set(wx, 2.25, -4.98);
    shopStageGroup.add(winFrame);

    const winGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.86, 1.32), warmWindowGlowMat);
    winGlass.position.set(wx, 2.25, -4.90);
    shopStageGroup.add(winGlass);

    // Lattice mullions
    for (const mx of [-0.46, 0, 0.46]) {
      const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.34, 0.06), darkTrimMat);
      mullionV.position.set(wx + mx, 2.25, -4.88);
      shopStageGroup.add(mullionV);
    }
    for (const my of [-0.32, 0.32]) {
      const mullionH = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.05, 0.06), darkTrimMat);
      mullionH.position.set(wx, 2.25 + my, -4.88);
      shopStageGroup.add(mullionH);
    }
  }

  // Center-back miniature tea canister shelves
  const tinColors = [0x3c8d7a, 0xc84b38, 0xe2a83c, 0x6f8f5c, 0xc84b38, 0x3c8d7a];
  for (let sIdx = 0; sIdx < 2; sIdx++) {
    const sy = 1.72 + sIdx * 0.72;
    const shelfBoard = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.34), darkTrimMat);
    shelfBoard.position.set(0, sy, -4.92);
    shelfBoard.castShadow = true;
    shopStageGroup.add(shelfBoard);

    for (let t = 0; t < 4; t++) {
      const tin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.28, 12),
        new THREE.MeshStandardMaterial({
          color: tinColors[(sIdx * 4 + t) % tinColors.length],
          roughness: 0.55,
        })
      );
      tin.position.set(-0.78 + t * 0.52, sy + 0.18, -4.90);
      tin.castShadow = true;
      shopStageGroup.add(tin);
    }
  }

  // 5. High-Contrast Two-Tone Miniature Tea Stall Counter (z = -3.65)
  // Rich deep lacquered terracotta / dark walnut front paneling
  const counterBaseMat = new THREE.MeshStandardMaterial({
    color: 0x6b3222,
    roughness: 0.72,
  });
  // Bright warm cream/honey birch tabletop edge
  const counterTopMat = new THREE.MeshStandardMaterial({
    color: 0xecd5b1,
    roughness: 0.65,
  });

  const counterBase = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.82, 1.05), counterBaseMat);
  counterBase.position.set(0, 0.41, -3.65);
  counterBase.castShadow = true;
  counterBase.receiveShadow = true;
  shopStageGroup.add(counterBase);

  // Vertical dark-walnut slat trim along front of counter
  for (let sx = -4.9; sx <= 4.9; sx += 0.7) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.78, 0.06), darkTrimMat);
    slat.position.set(sx, 0.41, -3.11);
    shopStageGroup.add(slat);
  }

  // Cream/honey birch counter tabletop
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(10.9, 0.14, 1.24), counterTopMat);
  counterTop.position.set(0, 0.89, -3.64);
  counterTop.castShadow = true;
  counterTop.receiveShadow = true;
  shopStageGroup.add(counterTop);

  // Subtle dark trim lip under tabletop overhang
  const counterLip = new THREE.Mesh(new THREE.BoxGeometry(10.94, 0.05, 1.28), darkTrimMat);
  counterLip.position.set(0, 0.81, -3.64);
  shopStageGroup.add(counterLip);

  // Wooden shopfront side posts
  for (const x of [-4.55, 4.55]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.65, 0.24), darkTrimMat);
    post.position.set(x, 1.82, -3.85);
    post.castShadow = true;
    shopStageGroup.add(post);
  }

  // 6. Overhead Shop Beam, Signboard (巷口靈茶舖), Striped Awning & Layered 3D Roof Tiles
  const beam = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.32, 0.36), darkTrimMat);
  beam.position.set(0, 3.68, -3.85);
  beam.castShadow = true;
  shopStageGroup.add(beam);

  // Hanging wooden signboard reading 巷口靈茶舖 (mounted cleanly on front fascia so it's 100% visible)
  const signFrame = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.76, 0.1), darkTrimMat);
  signFrame.position.set(0, 3.12, -2.78);
  signFrame.castShadow = true;
  shopStageGroup.add(signFrame);

  const signFace = new THREE.Mesh(
    new THREE.PlaneGeometry(2.42, 0.62),
    new THREE.MeshBasicMaterial({ map: createShopSignTexture() })
  );
  signFace.position.set(0, 3.12, -2.72);
  shopStageGroup.add(signFace);

  // Crimson & cream striped cloth awning
  const awningTex = createAwningStripeTexture();
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(9.6, 0.1, 1.25),
    new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.8 })
  );
  awning.position.set(0, 3.55, -3.35);
  awning.rotation.x = 0.28;
  awning.castShadow = true;
  shopStageGroup.add(awning);

  // Layered 3D papercraft roof tiles above the shopfront beam
  for (let tier = 0; tier < 3; tier++) {
    const tileRow = new THREE.Mesh(
      new THREE.BoxGeometry(9.9 + tier * 0.15, 0.14, 0.62),
      tier % 2 === 0 ? roofTileMat : terracottaTileMat
    );
    tileRow.position.set(0, 3.86 + tier * 0.16, -3.96 - tier * 0.42);
    tileRow.rotation.x = 0.24;
    tileRow.castShadow = true;
    shopStageGroup.add(tileRow);
  }

  // Hanging swaying miniature lanterns
  const lanternGroups: THREE.Group[] = [];
  for (const lx of [-3.85, 3.85]) {
    const lPivot = new THREE.Group();
    lPivot.position.set(lx, 3.38, -2.92);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 6), darkTrimMat);
    cord.position.y = -0.15;
    lPivot.add(cord);

    const lanternSprite = createDieCutPapercraftMesh({
      assetKey: 'diorama_lantern',
      width: 0.56,
      height: 0.66,
      tiltX: 0,
    });
    lanternSprite.position.y = -0.86;
    lPivot.add(lanternSprite);
    shopStageGroup.add(lPivot);
    lanternGroups.push(lPivot);
  }

  // 7. Bobo standing BEHIND the counter on the stone floor (lower body naturally occluded by counter!)
  const boboGroup = new THREE.Group();
  boboGroup.position.set(-3.1, 0.0, -4.52);
  const boboStandee = createDieCutPapercraftMesh({
    assetKey: 'standee_bobo',
    width: 1.72,
    height: 1.98,
    tiltX: -0.10,
    contactShadow: true,
  });
  boboGroup.add(boboStandee);
  shopStageGroup.add(boboGroup);
  const boboWorldPos = new THREE.Vector3(-3.1, 2.08, -4.52);

  // 7b. 3D Miniature Vintage Cash Register on the counter next to Bobo
  const cashRegister = createPapercraftCashRegister();
  cashRegister.position.set(-2.02, 0.965, -3.55);
  cashRegister.rotation.y = 0.16;
  shopStageGroup.add(cashRegister);

  // Warm floating bokeh dust motes
  const dustCount = 48;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (Math.random() - 0.5) * 12;
    dustPositions[i * 3 + 1] = 0.4 + Math.random() * 3.8;
    dustPositions[i * 3 + 2] = -6 + Math.random() * 9;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMat = new THREE.PointsMaterial({
    map: createSoftDustTexture(),
    size: 0.24,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  shopStageGroup.add(dustPoints);

  return { boboGroup, boboWorldPos, lanternGroups, dustPoints };
}

export function buildRecycleBin(recycleBinGroup: THREE.Group): {
  lidPivot: THREE.Group;
  glowRing: THREE.Mesh;
} {
  clearAndDisposeGroup(recycleBinGroup);
  const { group, lidPivot, glowRing } = createPapercraftTrashCan();
  recycleBinGroup.add(group);
  return { lidPivot, glowRing };
}
