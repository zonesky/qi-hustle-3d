/**
 * Headless Unit Tests for Paper-Doll & Wardrobe Debug Inspector (`paperDollDiagnostics` + debug store actions).
 */
import assert from 'node:assert/strict';
import { CHARACTER_RIGS, COSMETIC_ITEMS, COSMETIC_SLOT_ORDER } from '../src/data/gacha';
import {
  auditAllPaperDollCombinations,
  auditPaperDollLoadout,
  buildRandomCompatibleLoadout,
  buildStressTestLoadout,
  buildVariantConflictLoadout,
  computePaperDollLayerMetrics,
  formatOverridesSnippet,
  isCosmeticCompatibleWithChar,
} from '../src/ui/debug/paperDollDiagnostics';
import { useGameStore } from '../src/store/useGameStore';

function test(name: string, fn: () => void): void {
  fn();
  console.log(`  ✅ ${name}`);
}

console.log('=== Paper-Doll & Wardrobe Debug Inspector Unit Tests ===');

test('computePaperDollLayerMetrics calculates valid 256x256 bbox and respects overrides', () => {
  const baseRes = computePaperDollLayerMetrics('bobo', {
    headgear: 'headgear_sprout_hood',
  });
  assert.equal(baseRes.layers.length, 1);
  const layer0 = baseRes.layers[0];
  assert.equal(layer0.slot, 'headgear');
  assert.equal(layer0.effX, CHARACTER_RIGS.bobo.anchors.headgear.x);
  assert.equal(layer0.effY, CHARACTER_RIGS.bobo.anchors.headgear.y);
  assert.ok(layer0.sizePx > 0);

  const overridden = computePaperDollLayerMetrics(
    'bobo',
    { headgear: 'headgear_sprout_hood' },
    {
      items: {
        headgear_sprout_hood: {
          anchorOffsetX: 12,
          anchorOffsetY: -8,
          physicalScale: 1.5,
          renderBehind: true,
        },
      },
      rigAnchors: {
        'bobo:headgear': { x: 130, y: 70, rotation: 10 },
      },
    }
  );
  const ovrLayer = overridden.layers[0];
  assert.equal(ovrLayer.effX, 142);
  assert.equal(ovrLayer.effY, 62);
  assert.equal(ovrLayer.effectiveAnchor.rotation, 10);
  assert.equal(ovrLayer.zIndex, 2); // renderBehind forces z=2
  assert.ok(ovrLayer.sizePx > layer0.sizePx);
});

test('expressions layer cleanly on top of outfits and wigs as fullCanvas face overlays without conflict', () => {
  const combo = buildVariantConflictLoadout('bobo');
  assert.ok(combo.equipped.outfit, 'bobo should have an outfit variant');
  assert.ok(combo.equipped.expression, 'bobo should have an expression');

  const metrics = computePaperDollLayerMetrics('bobo', combo.equipped);
  const exprLayer = metrics.layers.find((l) => l.slot === 'expression');
  assert.ok(exprLayer, 'expression layer must be present alongside outfit');
  assert.equal(exprLayer.skipOverlayRender, false, 'expression face overlay must render on top of outfit');
  assert.ok(
    exprLayer.resolvedAssetPath.includes('/assets/papercraft/faces/face_bobo__'),
    'expression must resolve to per-character transparent face patch'
  );
  assert.equal(exprLayer.effX, 128);
  assert.equal(exprLayer.effY, 128);
  assert.equal(exprLayer.sizePct, 100);

  // Outfit + expression no longer triggers VARIANT_CONFLICT!
  const issues = auditPaperDollLoadout('bobo', combo.equipped);
  assert.equal(
    issues.some((i) => i.code === 'VARIANT_CONFLICT'),
    false,
    'outfit + expression must compose cleanly with zero variant conflict'
  );

  // Outfit + sword wig now resolves cleanly via STANDEE_COMBO_ASSETS with ZERO variant conflict!
  const wigComboMetrics = computePaperDollLayerMetrics('bobo', {
    outfit: 'outfit_bobo_nightmarket',
    headgear: 'headgear_sword_wig',
    expression: 'expr_sparkle_tips',
  });
  assert.ok(
    wigComboMetrics.baseSrc.includes('standee_bobo__outfit_bobo_nightmarket__headgear_sword_wig.webp'),
    'outfit + headgear_sword_wig must resolve to pre-composited dual-variant standee'
  );
  const wigComboIssues = auditPaperDollLoadout('bobo', {
    outfit: 'outfit_bobo_nightmarket',
    headgear: 'headgear_sword_wig',
    expression: 'expr_sparkle_tips',
  });
  assert.equal(
    wigComboIssues.some((i) => i.code === 'VARIANT_CONFLICT'),
    false,
    'outfit + sword wig + expression must have ZERO variant conflicts'
  );

  // Cross-character exclusive character_variant outfit must ALSO skip overlay rendering
  const crossCharMetrics = computePaperDollLayerMetrics('ahong', {
    outfit: 'outfit_bobo_nightmarket',
  });
  const outfitLayer = crossCharMetrics.layers.find((l) => l.slot === 'outfit');
  assert.ok(outfitLayer?.skipOverlayRender, 'cross-char exclusive character_variant must never paste onto another character');
});

test('mount riderTransform lifts character and worn accessories together while keeping mount grounded', () => {
  const unmounted = computePaperDollLayerMetrics('dandan', {
    headgear: 'lb_headgear_expert_crown',
  });
  const mounted = computePaperDollLayerMetrics('dandan', {
    mount: 'mount_dandan_gold_scooter',
    headgear: 'lb_headgear_expert_crown',
  });
  assert.ok(mounted.riderTransform.offsetY < 0, 'scooter should elevate rider');
  assert.ok(mounted.riderTransform.scale < 1, 'scooter should scale rider cleanly into cockpit');
  const hatUnmounted = unmounted.layers.find((l) => l.slot === 'headgear')!;
  const hatMounted = mounted.layers.find((l) => l.slot === 'headgear')!;
  assert.notEqual(hatMounted.effY, hatUnmounted.effY, 'headgear must follow rider elevation');
  assert.ok(hatMounted.sizePx < hatUnmounted.sizePx, 'headgear must follow rider scale');
});

test('auditPaperDollLoadout detects canvas overflow, incompatible cross-char equip, and image telemetry errors', () => {
  // Force huge offset to trigger canvas overflow
  const overflowIssues = auditPaperDollLoadout(
    'bobo',
    { headgear: 'headgear_sprout_hood' },
    { items: { headgear_sprout_hood: { anchorOffsetY: -120 } } }
  );
  assert.ok(
    overflowIssues.some((i) => i.code === 'CANVAS_OVERFLOW'),
    'must flag CANVAS_OVERFLOW when shifted out of 256x256 bounds'
  );

  // Equip Bobo-exclusive outfit on Ahong
  const incompatIssues = auditPaperDollLoadout('ahong', {
    outfit: 'outfit_bobo_nightmarket',
  });
  assert.ok(
    incompatIssues.some((i) => i.code === 'INCOMPATIBLE_CHAR'),
    'must flag INCOMPATIBLE_CHAR for cross-character exclusive try-on'
  );

  // Live image telemetry: 404 + non-square aspect ratio
  const telemetryIssues = auditPaperDollLoadout('bobo', {}, undefined, {
    base: { src: '/assets/missing.webp', status: 'error' },
    'headgear:test': {
      src: '/assets/wide.webp',
      status: 'loaded',
      naturalWidth: 512,
      naturalHeight: 256,
    },
  });
  assert.ok(telemetryIssues.some((i) => i.code === 'IMAGE_LOAD_ERROR'));
  assert.ok(telemetryIssues.some((i) => i.code === 'NON_SQUARE_TEXTURE'));
});

test('auditAllPaperDollCombinations scans all 5 characters × compatible cosmetics', () => {
  const summary = auditAllPaperDollCombinations();
  let expectedCombos = 0;
  for (const cid of Object.keys(CHARACTER_RIGS)) {
    for (const item of COSMETIC_ITEMS) {
      if (isCosmeticCompatibleWithChar(item, cid)) expectedCombos += 1;
    }
  }
  assert.equal(summary.totalCombinations, expectedCombos);
  // Every outfit + headgear_sword_wig + expression now stacks freely with ZERO VARIANT_CONFLICT!
  const conflicts = summary.issues.filter((i) => i.code === 'VARIANT_CONFLICT');
  assert.equal(conflicts.length, 0);
});

test('buildStressTestLoadout equips all 8 compatible slots for every character', () => {
  for (const cid of Object.keys(CHARACTER_RIGS)) {
    const loadout = buildStressTestLoadout(cid);
    assert.equal(Object.keys(loadout.equipped).length, COSMETIC_SLOT_ORDER.length);
    for (const itemId of Object.values(loadout.equipped)) {
      const item = COSMETIC_ITEMS.find((i) => i.id === itemId);
      assert.ok(item, `item ${itemId} must exist`);
      assert.ok(
        isCosmeticCompatibleWithChar(item, cid),
        `stress loadout item ${item.id} must be compatible with ${cid}`
      );
    }
  }
});

test('buildRandomCompatibleLoadout produces compatible items deterministically with seeded rng', () => {
  let seed = 42;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const loadout = buildRandomCompatibleLoadout('mimi', rng);
  assert.ok(Object.keys(loadout.equipped).length >= 1);
  for (const itemId of Object.values(loadout.equipped)) {
    const item = COSMETIC_ITEMS.find((i) => i.id === itemId);
    assert.ok(item && isCosmeticCompatibleWithChar(item, 'mimi'));
  }
});

test('formatOverridesSnippet emits clean TS patch lines when modified', () => {
  const empty = formatOverridesSnippet('bobo', 'headgear', 'headgear_sprout_hood', {});
  assert.ok(empty.includes('尚未微調'));

  const snippet = formatOverridesSnippet('bobo', 'headgear', 'headgear_sprout_hood', {
    rigAnchors: { 'bobo:headgear': { x: 130, y: 72, scale: 1.1, rotation: -4 } },
    items: {
      headgear_sprout_hood: {
        anchorOffsetX: 4,
        anchorOffsetY: -6,
        physicalScale: 1.2,
        attachPointX: 0.5,
        attachPointY: 0.76,
      },
    },
  });
  assert.ok(snippet.includes('CHARACTER_RIGS.bobo.anchors.headgear'));
  assert.ok(snippet.includes('anchorOffset: { x: 4, y: -6 }'));
  assert.ok(snippet.includes('physicalScale: 1.2'));
});

test('store debug actions unlock all 32 cosmetics and preview/restore stage loadouts without mutating original snapshot', () => {
  const store = useGameStore.getState();
  const originalBoboEquipped = { ...(store.characterLoadouts.bobo?.equipped ?? {}) };

  // Unlock all 32
  const unlockedCount = store.debugUnlockAllCosmetics();
  assert.ok(unlockedCount >= COSMETIC_ITEMS.length);
  assert.equal(useGameStore.getState().gacha.ownedCosmeticIds.length, unlockedCount);

  // Jump to wardrobe_debug
  const jumped = useGameStore.getState().debugJumpSection('wardrobe_debug');
  assert.equal(jumped, true);
  assert.equal(useGameStore.getState().showWardrobeDebug, true);

  // Preview stress test on stage & verify backup snapshot restores cleanly
  useGameStore.getState().debugEquipStressTestOnStage();
  assert.ok(useGameStore.getState().debugPreviewSavedLoadouts !== null);
  assert.equal(
    Object.keys(useGameStore.getState().characterLoadouts.bobo?.equipped ?? {}).length,
    COSMETIC_SLOT_ORDER.length
  );

  useGameStore.getState().debugRestoreStageLoadouts();
  assert.equal(useGameStore.getState().debugPreviewSavedLoadouts, null);
  assert.deepEqual(
    useGameStore.getState().characterLoadouts.bobo?.equipped ?? {},
    originalBoboEquipped
  );

  // Close debug modal
  useGameStore.getState().setShowWardrobeDebug(false);
  assert.equal(useGameStore.getState().showWardrobeDebug, false);
});

console.log('✅ All paper-doll debug unit tests passed!');
