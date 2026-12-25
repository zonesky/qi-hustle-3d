import * as THREE from 'three';
import {
  clearAndDisposeGroup,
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
  // 1. Handcrafted matte sandstone flagstone courtyard floor (seamless v2 texture, muted so central hinoki board pops)
  const stoneTex = createStoneFlagstoneTexture();
  const floorGeo = new THREE.PlaneGeometry(58, 46);
  const floorMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.90,
    metalness: 0.0,
  });
  loadAssetTexture('tex_shop_floor', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6.5, 5.2);
    floorMat.map = tex;
    floorMat.color.setHex(0xdccbb8);
    floorMat.needsUpdate = true;
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, 0, -2);
  floorMesh.receiveShadow = true;
  shopStageGroup.add(floorMesh);

  // Warm edge vignette grounding focus on center board & shop counter
  const vigTex = createVignetteFloorTexture();
  const vigGeo = new THREE.PlaneGeometry(26, 20);
  const vigMat = new THREE.MeshBasicMaterial({
    map: vigTex,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });
  const vigMesh = new THREE.Mesh(vigGeo, vigMat);
  vigMesh.rotation.x = -Math.PI / 2;
  vigMesh.position.set(0, 0.004, -0.4);
  shopStageGroup.add(vigMesh);

  // 2. Twilight Taiwanese Xianxia Alley Skyline Backdrop (replaces untextured far boxes & fixes mobile upper-40% roof void)
  const skyTex = createSkyGradientTexture();
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    fog: false,
  });
  loadAssetTexture('diorama_alley_skyline', (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    skyMat.map = tex;
    skyMat.color.setHex(0xffffff);
    skyMat.needsUpdate = true;
  });
  const skyGeo = new THREE.PlaneGeometry(26.0, 14.5);
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.position.set(0, 5.15, -6.9);
  skyMesh.rotation.x = -0.22;
  shopStageGroup.add(skyMesh);

  // 3. Museum-grade 3D Miniature Taiwanese Tea-Shop Storefront Facade (teashop_facade_v3.webp)
  // Replaces primitive geometric walls, flat roof boxes, and canvas-drawn awning stripes.
  const facadeWidth = 7.6;
  const facadeHeight = 5.52; // Preserves exact 928x674 aspect ratio (1.37685)
  const facadeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.78,
    metalness: 0.02,
  });
  loadAssetTexture('diorama_teashop_facade', (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    facadeMat.map = tex;
    facadeMat.needsUpdate = true;
  });
  const facadeMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(facadeWidth, facadeHeight),
    facadeMat
  );
  facadeMesh.position.set(0, facadeHeight * 0.5 - 0.12, -4.92);
  facadeMesh.receiveShadow = true;
  shopStageGroup.add(facadeMesh);

  // Subtle warm lantern glow lights aligned with the facade's left & right hanging lanterns
  const lanternGroups: THREE.Group[] = [];
  const lanternGlowTex = createSoftDustTexture();
  for (const lx of [-3.35, 3.35]) {
    const lPivot = new THREE.Group();
    lPivot.position.set(lx, 2.55, -4.55);

    const glowSpriteMat = new THREE.MeshBasicMaterial({
      map: lanternGlowTex,
      color: 0xffa84c,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), glowSpriteMat);
    lPivot.add(glowPlane);

    const sideLanternLight = new THREE.PointLight(0xffa94d, 1.15, 6.5, 1.8);
    sideLanternLight.position.set(0, 0, 0.35);
    lPivot.add(sideLanternLight);

    shopStageGroup.add(lPivot);
    lanternGroups.push(lPivot);
  }

  // 4. Handcrafted Hinoki Foreground Tea Stall Counter (z = -3.92, tabletop y = 0.84)
  // Occludes Bobo's lower body cleanly behind the counter while harmonizing with the facade's hinoki timber.
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x3e2a1c,
    roughness: 0.84,
  });
  const counterBaseMat = new THREE.MeshStandardMaterial({
    color: 0x8a5230,
    roughness: 0.72,
  });
  loadAssetTexture('tex_shop_counter_wood', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3.5, 1);
    counterBaseMat.map = tex;
    counterBaseMat.color.setHex(0xfff5e8);
    counterBaseMat.needsUpdate = true;
  });
  const counterTopMat = new THREE.MeshStandardMaterial({
    color: 0xebd0ae,
    roughness: 0.62,
  });
  loadAssetTexture('tex_hinoki_carved_wood', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 1);
    counterTopMat.map = tex;
    counterTopMat.color.setHex(0xfff6ea);
    counterTopMat.needsUpdate = true;
  });

  const counterBase = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.72, 0.84), counterBaseMat);
  counterBase.position.set(0, 0.36, -3.92);
  counterBase.castShadow = true;
  counterBase.receiveShadow = true;
  shopStageGroup.add(counterBase);

  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.12, 0.76), counterTopMat);
  counterTop.position.set(0, 0.78, -3.83);
  counterTop.castShadow = true;
  counterTop.receiveShadow = true;
  shopStageGroup.add(counterTop);

  const counterFrontRoll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.062, 0.062, 6.8, 12),
    counterTopMat
  );
  counterFrontRoll.rotation.z = Math.PI / 2;
  counterFrontRoll.position.set(0, 0.78, -3.44);
  counterFrontRoll.castShadow = true;
  shopStageGroup.add(counterFrontRoll);

  const counterLip = new THREE.Mesh(new THREE.BoxGeometry(6.84, 0.045, 0.80), darkTrimMat);
  counterLip.position.set(0, 0.71, -3.83);
  shopStageGroup.add(counterLip);

  // 5. Handcrafted Carved Mahogany Wood Signboard Plaque (巷口靈茶舖)
  const signFrameMat = new THREE.MeshStandardMaterial({
    color: 0x5c3620,
    roughness: 0.74,
  });
  loadAssetTexture('tex_joker_rack_wood', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    signFrameMat.map = tex;
    signFrameMat.color.setHex(0xfff0dc);
    signFrameMat.needsUpdate = true;
  });
  const signFrame = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.62, 0.12), signFrameMat);
  signFrame.position.set(0, STAGE_METRICS.signboardCenterY, STAGE_METRICS.signboardZ);
  signFrame.castShadow = true;
  shopStageGroup.add(signFrame);

  const signFace = new THREE.Mesh(
    new THREE.PlaneGeometry(2.28, 0.48),
    new THREE.MeshBasicMaterial({ map: createShopSignTexture() })
  );
  signFace.position.set(0, STAGE_METRICS.signboardCenterY, STAGE_METRICS.signboardZ + 0.065);
  shopStageGroup.add(signFace);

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
