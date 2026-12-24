import * as THREE from 'three';
import {
  clearAndDisposeGroup,
  createAwningStripeTexture,
  createDieCutPapercraftMesh,
  createPapercraftCashRegister,
  createPapercraftGachaMachine,
  createPapercraftRaceBoard,
  createPapercraftTrashCan,
  createShopSignTexture,
  createSkyGradientTexture,
  createSoftDustTexture,
  createStoneFlagstoneTexture,
  createVignetteFloorTexture,
  loadAssetTexture,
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

// Shared stage geometry landmarks (exported for accurate layout-debug projection)
export const STAGE_METRICS = {
  counterTopY: 0.84,
  counterFrontZ: -3.44,
  counterBackZ: -4.22,
  boboBaseY: 0.28,
  boboWorldXDesktop: -2.54,
  boboWorldXMobile: -1.96,
  boboWorldZ: -4.26,
  boboStandeeWidth: 2.02,
  boboStandeeHeight: 2.06,
  // standee_bobo.webp (1024x1024 diecut_standee): feet ~12.5% from bottom, waist ~44%, chin ~56%, crown ~86.5%
  boboFeetFrac: 0.125,
  boboWaistFrac: 0.44,
  boboChinFrac: 0.56,
  boboCrownFrac: 0.865,
  awningFrontY: 2.74,
  awningFrontZ: -3.50,
  signboardCenterY: 2.46,
  signboardTopY: 2.77,
  signboardZ: -3.14,
  roofTopY: 3.38,
  shopLeftX: -4.65,
  shopRightX: 4.65,
} as const;

export function buildEnvironmentStage(shopStageGroup: THREE.Group): {
  boboGroup: THREE.Group;
  boboStepCrate: THREE.Group;
  boboWorldPos: THREE.Vector3;
  gachaMachineGroup: THREE.Group;
  gachaMachineWorldPos: THREE.Vector3;
  raceBoardGroup: THREE.Group;
  raceBoardWorldPos: THREE.Vector3;
  lanternGroups: THREE.Group[];
  dustPoints: THREE.Points;
} {
  // 1. Warm matte-vinyl clay cobblestone courtyard floor (Live-3D texture mapped seamlessly)
  const stoneTex = createStoneFlagstoneTexture();
  const floorGeo = new THREE.PlaneGeometry(58, 46);
  const floorMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.86,
    metalness: 0.02,
  });
  loadAssetTexture('tex_shop_floor', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(7.5, 6);
    floorMat.map = tex;
    floorMat.color.setHex(0xf3e8da);
    floorMat.needsUpdate = true;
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

  // 4. 3D Tea Shop Back Wall behind Bobo & Counter (z = -5.45)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(9.6, 4.0, 0.28), creamPlasterMat);
  backWall.position.set(0, 2.0, -5.45);
  backWall.receiveShadow = true;
  shopStageGroup.add(backWall);

  // Wainscoting dark timber dado along lower back wall
  const dado = new THREE.Mesh(new THREE.BoxGeometry(9.65, 1.15, 0.34), darkTrimMat);
  dado.position.set(0, 0.58, -5.42);
  dado.receiveShadow = true;
  shopStageGroup.add(dado);

  // Glowing craft wood lattice windows on left & right of back wall
  for (const wx of [-2.65, 2.65]) {
    const winFrame = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.48, 0.14), darkTrimMat);
    winFrame.position.set(wx, 2.2, -5.28);
    shopStageGroup.add(winFrame);

    const winGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.78, 1.26), warmWindowGlowMat);
    winGlass.position.set(wx, 2.2, -5.20);
    shopStageGroup.add(winGlass);

    // Lattice mullions
    for (const mx of [-0.44, 0, 0.44]) {
      const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.28, 0.06), darkTrimMat);
      mullionV.position.set(wx + mx, 2.2, -5.18);
      shopStageGroup.add(mullionV);
    }
    for (const my of [-0.30, 0.30]) {
      const mullionH = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.05, 0.06), darkTrimMat);
      mullionH.position.set(wx, 2.2 + my, -5.18);
      shopStageGroup.add(mullionH);
    }
  }

  // Center-back miniature tea canister shelves
  const tinColors = [0x3c8d7a, 0xc84b38, 0xe2a83c, 0x6f8f5c, 0xc84b38, 0x3c8d7a];
  for (let sIdx = 0; sIdx < 2; sIdx++) {
    const sy = 1.66 + sIdx * 0.68;
    const shelfBoard = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.08, 0.34), darkTrimMat);
    shelfBoard.position.set(0, sy, -5.22);
    shelfBoard.castShadow = true;
    shopStageGroup.add(shelfBoard);

    for (let t = 0; t < 4; t++) {
      const tin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.26, 12),
        new THREE.MeshStandardMaterial({
          color: tinColors[(sIdx * 4 + t) % tinColors.length],
          roughness: 0.55,
        })
      );
      tin.position.set(-0.75 + t * 0.50, sy + 0.17, -5.20);
      tin.castShadow = true;
      shopStageGroup.add(tin);
    }
  }

  // 5. High-Contrast Two-Tone Miniature Tea Stall Counter (z = -3.92, tabletop top y = 0.84, Live-3D wood texture + rounded birch edge)
  const counterBaseMat = new THREE.MeshStandardMaterial({
    color: 0x7b402b,
    roughness: 0.70,
  });
  loadAssetTexture('tex_shop_counter_wood', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 1);
    counterBaseMat.map = tex;
    counterBaseMat.color.setHex(0xfff5e8);
    counterBaseMat.needsUpdate = true;
  });
  const counterTopMat = new THREE.MeshStandardMaterial({
    color: 0xf1dbc0,
    roughness: 0.58,
  });

  const counterBase = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.72, 0.86), counterBaseMat);
  counterBase.position.set(0, 0.36, -3.92);
  counterBase.castShadow = true;
  counterBase.receiveShadow = true;
  shopStageGroup.add(counterBase);

  // Cream/honey birch counter tabletop with soft rounded front edge roll
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.12, 0.78), counterTopMat);
  counterTop.position.set(0, 0.78, -3.83);
  counterTop.castShadow = true;
  counterTop.receiveShadow = true;
  shopStageGroup.add(counterTop);

  const counterFrontRoll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.062, 0.062, 9.6, 12),
    counterTopMat
  );
  counterFrontRoll.rotation.z = Math.PI / 2;
  counterFrontRoll.position.set(0, 0.78, -3.44);
  counterFrontRoll.castShadow = true;
  shopStageGroup.add(counterFrontRoll);

  // Subtle dark trim lip under tabletop overhang
  const counterLip = new THREE.Mesh(new THREE.BoxGeometry(9.64, 0.045, 0.82), darkTrimMat);
  counterLip.position.set(0, 0.71, -3.83);
  shopStageGroup.add(counterLip);

  // Sculpted rounded wooden shopfront side pillars
  for (const x of [-4.35, 4.35]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 2.92, 12), darkTrimMat);
    post.position.set(x, 1.46, -4.05);
    post.castShadow = true;
    shopStageGroup.add(post);
  }

  // 6. Overhead Shop Beam, Signboard (巷口靈茶舖), Striped Awning & Layered 3D Roof Tiles
  const beam = new THREE.Mesh(new THREE.BoxGeometry(9.3, 0.22, 0.34), darkTrimMat);
  beam.position.set(0, 2.92, -4.05);
  beam.castShadow = true;
  shopStageGroup.add(beam);

  // Hanging wooden signboard reading 巷口靈茶舖 (mounted cleanly below awning so it is never clipped)
  const signFrame = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.62, 0.12), darkTrimMat);
  signFrame.position.set(0, STAGE_METRICS.signboardCenterY, STAGE_METRICS.signboardZ);
  signFrame.castShadow = true;
  shopStageGroup.add(signFrame);

  const signFace = new THREE.Mesh(
    new THREE.PlaneGeometry(2.28, 0.48),
    new THREE.MeshBasicMaterial({ map: createShopSignTexture() })
  );
  signFace.position.set(0, STAGE_METRICS.signboardCenterY, STAGE_METRICS.signboardZ + 0.065);
  shopStageGroup.add(signFace);

  // Crimson & cream striped cloth awning with Live-3D woven fabric texture + sculpted scalloped valance
  const awningTex = createAwningStripeTexture();
  const awningMat = new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.72 });
  loadAssetTexture('tex_shop_awning_stripe', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
    awningMat.map = tex;
    awningMat.color.setHex(0xffffff);
    awningMat.needsUpdate = true;
  });
  const awning = new THREE.Mesh(new THREE.BoxGeometry(9.3, 0.11, 0.60), awningMat);
  awning.position.set(0, 2.82, -3.78);
  awning.rotation.x = 0.18;
  awning.castShadow = true;
  shopStageGroup.add(awning);

  // Chunky rounded scalloped awning hem (soft matte-vinyl toy café valance)
  const scallopRedMat = new THREE.MeshStandardMaterial({ color: 0xc24938, roughness: 0.68 });
  const scallopCreamMat = new THREE.MeshStandardMaterial({ color: 0xfff5e4, roughness: 0.70 });
  const scallopCount = 24;
  const scallopStep = 9.2 / scallopCount;
  for (let i = 0; i < scallopCount; i++) {
    const sx = -4.6 + (i + 0.5) * scallopStep;
    const scallop = new THREE.Mesh(
      new THREE.CylinderGeometry(scallopStep * 0.46, scallopStep * 0.46, 0.08, 10),
      i % 2 === 0 ? scallopRedMat : scallopCreamMat
    );
    scallop.rotation.x = Math.PI / 2;
    scallop.position.set(sx, 2.79, -3.50);
    shopStageGroup.add(scallop);
  }

  // Layered 3D rounded clay roof tiles above the shopfront beam
  for (let tier = 0; tier < 3; tier++) {
    const tileRow = new THREE.Mesh(
      new THREE.BoxGeometry(9.6 + tier * 0.15, 0.14, 0.58),
      tier % 2 === 0 ? roofTileMat : terracottaTileMat
    );
    tileRow.position.set(0, 3.08 + tier * 0.14, -4.16 - tier * 0.38);
    tileRow.rotation.x = 0.24;
    tileRow.castShadow = true;
    shopStageGroup.add(tileRow);
  }
  const ridgeRoll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 9.9, 12),
    terracottaTileMat
  );
  ridgeRoll.rotation.z = Math.PI / 2;
  ridgeRoll.position.set(0, 3.42, -4.92);
  shopStageGroup.add(ridgeRoll);

  // Hanging swaying miniature lanterns
  const lanternGroups: THREE.Group[] = [];
  for (const lx of [-3.55, 3.55]) {
    const lPivot = new THREE.Group();
    lPivot.position.set(lx, 2.66, -3.12);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.26, 6), darkTrimMat);
    cord.position.y = -0.13;
    lPivot.add(cord);

    const lanternSprite = createDieCutPapercraftMesh({
      assetKey: 'diorama_lantern',
      width: 0.50,
      height: 0.60,
      tiltX: 0,
    });
    lanternSprite.position.y = -0.78;
    lPivot.add(lanternSprite);
    shopStageGroup.add(lPivot);
    lanternGroups.push(lPivot);
  }

  // 7. Bobo standing BEHIND the counter on her wooden tea-shop step-crate (墊腳木箱)
  // Worldview: Bobo is petite and stands on a cedar step-crate behind the counter so customers can see her shaking tea (>=60% visible desktop, >=50% mobile)
  const boboStepCrate = new THREE.Group();
  boboStepCrate.position.set(STAGE_METRICS.boboWorldXDesktop, 0.0, STAGE_METRICS.boboWorldZ);
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x8c5a34, roughness: 0.82 });
  const crateBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, STAGE_METRICS.boboBaseY, 0.54),
    crateMat
  );
  crateBody.position.y = STAGE_METRICS.boboBaseY / 2;
  crateBody.receiveShadow = true;
  crateBody.castShadow = true;
  boboStepCrate.add(crateBody);
  const crateTrim = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.04, 0.58), darkTrimMat);
  crateTrim.position.y = STAGE_METRICS.boboBaseY;
  boboStepCrate.add(crateTrim);
  shopStageGroup.add(boboStepCrate);

  const boboGroup = new THREE.Group();
  boboGroup.position.set(
    STAGE_METRICS.boboWorldXDesktop,
    STAGE_METRICS.boboBaseY,
    STAGE_METRICS.boboWorldZ
  );
  const boboStandee = createDieCutPapercraftMesh({
    assetKey: 'standee_bobo',
    width: STAGE_METRICS.boboStandeeWidth,
    height: STAGE_METRICS.boboStandeeHeight,
    tiltX: -0.06,
    contactShadow: false,
  });
  boboGroup.add(boboStandee);
  shopStageGroup.add(boboGroup);
  const boboWorldPos = new THREE.Vector3(
    STAGE_METRICS.boboWorldXDesktop,
    STAGE_METRICS.boboBaseY + STAGE_METRICS.boboStandeeHeight * STAGE_METRICS.boboCrownFrac,
    STAGE_METRICS.boboWorldZ
  );

  // 7b. 3D Miniature Vintage Cash Register on the right side of the counter
  const cashRegister = createPapercraftCashRegister();
  cashRegister.position.set(2.26, STAGE_METRICS.counterTopY + 0.005, -3.86);
  cashRegister.rotation.y = -0.18;
  shopStageGroup.add(cashRegister);

  // 7c. 3D Physical Papercraft Gacha Machine ("機緣販賣機") beside the tea shop counter (§7.1, §9-1)
  const gachaMachineGroup = createPapercraftGachaMachine();
  gachaMachineGroup.position.set(3.22, 0.0, -3.50);
  gachaMachineGroup.rotation.y = -0.24;
  shopStageGroup.add(gachaMachineGroup);
  const gachaMachineWorldPos = new THREE.Vector3(3.22, 2.38, -3.50);

  // 7d. 3D Physical Papercraft Race Notice Board ("檢定公告欄") tucked left of Bobo so her head & upper body are 100% clear (V-13)
  const raceBoardGroup = createPapercraftRaceBoard();
  raceBoardGroup.position.set(-4.12, 0.0, -3.38);
  raceBoardGroup.scale.setScalar(0.86);
  raceBoardGroup.rotation.y = 0.34;
  shopStageGroup.add(raceBoardGroup);
  const raceBoardWorldPos = new THREE.Vector3(-4.12, 2.28, -3.38);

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

  return {
    boboGroup,
    boboStepCrate,
    boboWorldPos,
    gachaMachineGroup,
    gachaMachineWorldPos,
    raceBoardGroup,
    raceBoardWorldPos,
    lanternGroups,
    dustPoints,
  };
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
