export type AssetApprovalStatus = 'placeholder' | 'approved';

export interface AssetManifestEntry {
  key: string;
  path: string;
  status: AssetApprovalStatus;
  fallbackEmoji: string;
  fallbackColor: string;
  category:
    | 'item'
    | 'spawner'
    | 'character'
    | 'expression'
    | 'diorama'
    | 'joker'
    | 'cosmetic'
    | 'obstacle'
    | 'terrain'
    | 'booster'
    | 'starter'
    | 'void_prop'
    | 'ui_icon'
    | 'npc';
}

/**
 * 單資產漸進式載入檢查：僅當 entry.status === 'approved' 且 path 非空時渲染實圖，
 * 其餘或載入失敗時自動退回暖色和紙佔位 ＋ Emoji（零破圖、零阻塞首幀）。
 */
export function shouldRenderRealAsset(entry: AssetManifestEntry): boolean {
  return entry.status === 'approved' && Boolean(entry.path);
}

export const ASSET_MANIFEST: Record<string, AssetManifestEntry> = {
  // 茶飲產線（Lv.1 ~ Lv.6 — v1.9 Papercraft）
  item_tea_1: { key: 'item_tea_1', path: '/assets/papercraft/items/tea_1.webp', fallbackEmoji: '🍃', fallbackColor: '#D8E8C8', status: 'approved', category: 'item' },
  item_tea_2: { key: 'item_tea_2', path: '/assets/papercraft/items/tea_2.webp', fallbackEmoji: '🍵', fallbackColor: '#BFE0A8', status: 'approved', category: 'item' },
  item_tea_3: { key: 'item_tea_3', path: '/assets/papercraft/items/tea_3.webp', fallbackEmoji: '🧋', fallbackColor: '#F3D299', status: 'approved', category: 'item' },
  item_tea_4: { key: 'item_tea_4', path: '/assets/papercraft/items/tea_4.webp', fallbackEmoji: '🥤', fallbackColor: '#F4B942', status: 'approved', category: 'item' },
  item_tea_5: { key: 'item_tea_5', path: '/assets/papercraft/items/tea_5.webp', fallbackEmoji: '✨', fallbackColor: '#F7A072', status: 'approved', category: 'item' },
  item_tea_6: { key: 'item_tea_6', path: '/assets/papercraft/items/tea_6.webp', fallbackEmoji: '👑', fallbackColor: '#E85D4A', status: 'approved', category: 'item' },

  // 煉丹產線（Lv.1 ~ Lv.6 — v1.9 Papercraft）
  item_alchemy_1: { key: 'item_alchemy_1', path: '/assets/papercraft/items/alchemy_1.webp', fallbackEmoji: '🌿', fallbackColor: '#CFE8D5', status: 'approved', category: 'item' },
  item_alchemy_2: { key: 'item_alchemy_2', path: '/assets/papercraft/items/alchemy_2.webp', fallbackEmoji: '⚗️', fallbackColor: '#A8D8EA', status: 'approved', category: 'item' },
  item_alchemy_3: { key: 'item_alchemy_3', path: '/assets/papercraft/items/alchemy_3.webp', fallbackEmoji: '💊', fallbackColor: '#F6C28B', status: 'approved', category: 'item' },
  item_alchemy_4: { key: 'item_alchemy_4', path: '/assets/papercraft/items/alchemy_4.webp', fallbackEmoji: '🔮', fallbackColor: '#C3B1E1', status: 'approved', category: 'item' },
  item_alchemy_5: { key: 'item_alchemy_5', path: '/assets/papercraft/items/alchemy_5.webp', fallbackEmoji: '🌟', fallbackColor: '#F4B942', status: 'approved', category: 'item' },
  item_alchemy_6: { key: 'item_alchemy_6', path: '/assets/papercraft/items/alchemy_6.webp', fallbackEmoji: '🏆', fallbackColor: '#E85D4A', status: 'approved', category: 'item' },

  // 黑暗料理（3 款 — v1.9 Papercraft）
  item_dark_scalp_tea: { key: 'item_dark_scalp_tea', path: '/assets/papercraft/items/dark_scalp_tea.webp', fallbackEmoji: '🪒', fallbackColor: '#C7A4E0', status: 'approved', category: 'item' },
  item_dark_stinky_elixir: { key: 'item_dark_stinky_elixir', path: '/assets/papercraft/items/dark_stinky_elixir.webp', fallbackEmoji: '🧪', fallbackColor: '#9B5DE5', status: 'approved', category: 'item' },
  item_dark_thunder_boba: { key: 'item_dark_thunder_boba', path: '/assets/papercraft/items/dark_thunder_boba.webp', fallbackEmoji: '⚡', fallbackColor: '#B583E6', status: 'approved', category: 'item' },

  // 工作台（v1.9 Papercraft）
  spawner_tea: { key: 'spawner_tea', path: '/assets/papercraft/items/spawner_tea.webp', fallbackEmoji: '🫖', fallbackColor: '#C89B6E', status: 'approved', category: 'spawner' },
  spawner_alchemy: { key: 'spawner_alchemy', path: '/assets/papercraft/items/spawner_alchemy.webp', fallbackEmoji: '🔥', fallbackColor: '#B87A56', status: 'approved', category: 'spawner' },

  // 五位角色獨立素體
  char_bobo_base: { key: 'char_bobo_base', path: '/assets/characters/bobo_base.webp', fallbackEmoji: '🍡', fallbackColor: '#FFE5EC', status: 'approved', category: 'character' },
  char_ahong_base: { key: 'char_ahong_base', path: '/assets/characters/ahong_base.webp', fallbackEmoji: '🍱', fallbackColor: '#D8E8C8', status: 'approved', category: 'character' },
  char_dandan_base: { key: 'char_dandan_base', path: '/assets/characters/dandan_base.webp', fallbackEmoji: '💎', fallbackColor: '#F4B942', status: 'approved', category: 'character' },
  char_mimi_base: { key: 'char_mimi_base', path: '/assets/characters/mimi_base.webp', fallbackEmoji: '🍶', fallbackColor: '#FAD2E1', status: 'approved', category: 'character' },
  char_danny_base: { key: 'char_danny_base', path: '/assets/characters/danny_base.webp', fallbackEmoji: '🐱', fallbackColor: '#BDE0FE', status: 'approved', category: 'character' },

  // 表情貼圖（SVG）
  expr_deadpan: { key: 'expr_deadpan', path: '/assets/expressions/deadpan.webp', fallbackEmoji: '😐', fallbackColor: '#F7EFE2', status: 'approved', category: 'expression' },
  expr_sparkle: { key: 'expr_sparkle', path: '/assets/expressions/sparkle.webp', fallbackEmoji: '🤩', fallbackColor: '#F7EFE2', status: 'approved', category: 'expression' },
  expr_crying: { key: 'expr_crying', path: '/assets/expressions/crying.webp', fallbackEmoji: '😭', fallbackColor: '#F7EFE2', status: 'approved', category: 'expression' },
  expr_rage_shake: { key: 'expr_rage_shake', path: '/assets/expressions/rage_shake.webp', fallbackEmoji: '😡', fallbackColor: '#F7EFE2', status: 'approved', category: 'expression' },
  expr_blush_drunk: { key: 'expr_blush_drunk', path: '/assets/expressions/blush_drunk.webp', fallbackEmoji: '🥴', fallbackColor: '#F7EFE2', status: 'approved', category: 'expression' },
  expr_petrified: { key: 'expr_petrified', path: '/assets/expressions/petrified.webp', fallbackEmoji: '🗿', fallbackColor: '#F7EFE2', status: 'approved', category: 'expression' },

  // 2.5D 街景與紙藝盒庭佈景（v1.9 Papercraft 無人物純淨底圖）
  diorama_street_bg: { key: 'diorama_street_bg', path: '/assets/papercraft/diorama/alley_bg_empty.webp', fallbackEmoji: '🏮', fallbackColor: '#F5E6D3', status: 'approved', category: 'diorama' },
  diorama_closing_bg: { key: 'diorama_closing_bg', path: '/assets/diorama/street_closing_bg.webp', fallbackEmoji: '🏮', fallbackColor: '#4A3525', status: 'approved', category: 'diorama' },
  diorama_night_market_bg: { key: 'diorama_night_market_bg', path: '/assets/diorama/night_market_bg.webp', fallbackEmoji: '🏮', fallbackColor: '#8C5E35', status: 'approved', category: 'diorama' },
  diorama_counter: { key: 'diorama_counter', path: '/assets/diorama/counter.webp', fallbackEmoji: '🪵', fallbackColor: '#C89B6E', status: 'approved', category: 'diorama' },

  // 鎮店法寶 Joker（12 張）
  joker_bobo_smile: { key: 'joker_bobo_smile', path: '/assets/jokers/joker_bobo_smile.webp', fallbackEmoji: '🍡', fallbackColor: '#FFF3C4', status: 'approved', category: 'joker' },
  joker_ahong_bento: { key: 'joker_ahong_bento', path: '/assets/jokers/joker_ahong_bento.webp', fallbackEmoji: '🍗', fallbackColor: '#FFF3C4', status: 'approved', category: 'joker' },
  joker_abacus_turtle: { key: 'joker_abacus_turtle', path: '/assets/jokers/joker_abacus_turtle.webp', fallbackEmoji: '🧮', fallbackColor: '#FFF3C4', status: 'approved', category: 'joker' },
  joker_red_plastic_stool: { key: 'joker_red_plastic_stool', path: '/assets/jokers/joker_red_plastic_stool.webp', fallbackEmoji: '🪑', fallbackColor: '#F7A072', status: 'approved', category: 'joker' },
  joker_neon_talisman: { key: 'joker_neon_talisman', path: '/assets/jokers/joker_neon_talisman.webp', fallbackEmoji: '🏮', fallbackColor: '#F7A072', status: 'approved', category: 'joker' },
  joker_danny_cats: { key: 'joker_danny_cats', path: '/assets/jokers/joker_danny_cats.webp', fallbackEmoji: '🐱', fallbackColor: '#F7A072', status: 'approved', category: 'joker' },
  joker_shaker_soul: { key: 'joker_shaker_soul', path: '/assets/jokers/joker_shaker_soul.webp', fallbackEmoji: '⚡', fallbackColor: '#F4B942', status: 'approved', category: 'joker' },
  joker_dandan_blackcard: { key: 'joker_dandan_blackcard', path: '/assets/jokers/joker_dandan_blackcard.webp', fallbackEmoji: '💳', fallbackColor: '#F4B942', status: 'approved', category: 'joker' },
  joker_mimi_thermos: { key: 'joker_mimi_thermos', path: '/assets/jokers/joker_mimi_thermos.webp', fallbackEmoji: '🍶', fallbackColor: '#F4B942', status: 'approved', category: 'joker' },
  joker_thunder_insurance: { key: 'joker_thunder_insurance', path: '/assets/jokers/joker_thunder_insurance.webp', fallbackEmoji: '📜', fallbackColor: '#F4B942', status: 'approved', category: 'joker' },
  joker_overdraft_tab: { key: 'joker_overdraft_tab', path: '/assets/jokers/joker_overdraft_tab.webp', fallbackEmoji: '📒', fallbackColor: '#F7A072', status: 'approved', category: 'joker' },
  joker_loan_shark_abacus: { key: 'joker_loan_shark_abacus', path: '/assets/jokers/joker_loan_shark_abacus.webp', fallbackEmoji: '💰', fallbackColor: '#F4B942', status: 'approved', category: 'joker' },
  joker_dandan_cheercup: { key: 'joker_dandan_cheercup', path: '/assets/jokers/joker_dandan_cheercup.webp', fallbackEmoji: '🧋', fallbackColor: '#FFE0B5', status: 'approved', category: 'joker' },
  joker_mimi_silver_needle: { key: 'joker_mimi_silver_needle', path: '/assets/jokers/joker_mimi_silver_needle.webp', fallbackEmoji: '🪡', fallbackColor: '#E5D4F0', status: 'approved', category: 'joker' },
  joker_ahong_old_broom: { key: 'joker_ahong_old_broom', path: '/assets/jokers/joker_ahong_old_broom.webp', fallbackEmoji: '🧹', fallbackColor: '#D6EAD0', status: 'approved', category: 'joker' },
  joker_danny_blackcard_sub: { key: 'joker_danny_blackcard_sub', path: '/assets/jokers/joker_danny_blackcard_sub.webp', fallbackEmoji: '💳', fallbackColor: '#CBE6F2', status: 'approved', category: 'joker' },

  // 紙娃娃扭蛋配件 & 專屬套裝（8 件）
  mount_blue_white_slipper: { key: 'mount_blue_white_slipper', path: '/assets/cosmetics/mount_slipper.webp', fallbackEmoji: '🩴', fallbackColor: '#A8D8EA', status: 'approved', category: 'cosmetic' },
  mount_diamond_sword: { key: 'mount_diamond_sword', path: '/assets/cosmetics/mount_diamond_sword.webp', fallbackEmoji: '💎', fallbackColor: '#A8D8EA', status: 'approved', category: 'cosmetic' },
  aura_merit_halo: { key: 'aura_merit_halo', path: '/assets/cosmetics/aura_merit.webp', fallbackEmoji: '✨', fallbackColor: '#FFF3C4', status: 'approved', category: 'cosmetic' },
  face_offwork_talisman: { key: 'face_offwork_talisman', path: '/assets/cosmetics/face_offwork.webp', fallbackEmoji: '🔖', fallbackColor: '#F4B942', status: 'approved', category: 'cosmetic' },
  headgear_sprout_hood: { key: 'headgear_sprout_hood', path: '/assets/cosmetics/headgear_sprout.webp', fallbackEmoji: '🌱', fallbackColor: '#D8E8C8', status: 'approved', category: 'cosmetic' },
  held_chicken_bento: { key: 'held_chicken_bento', path: '/assets/cosmetics/held_bento.webp', fallbackEmoji: '🍱', fallbackColor: '#F7A072', status: 'approved', category: 'cosmetic' },
  pet_lazy_cat: { key: 'pet_lazy_cat', path: '/assets/cosmetics/pet_cat.webp', fallbackEmoji: '🐱', fallbackColor: '#BDE0FE', status: 'approved', category: 'cosmetic' },
  outfit_bobo_nightmarket: { key: 'outfit_bobo_nightmarket', path: '/assets/cosmetics/outfit_bobo_nightmarket.webp', fallbackEmoji: '🎀', fallbackColor: '#FFE5EC', status: 'approved', category: 'cosmetic' },

  // 盤面障礙物覆蓋層（3 款 — v1.9 Papercraft）
  obstacle_web: { key: 'obstacle_web', path: '/assets/papercraft/board/obstacle_web.webp', fallbackEmoji: '🕸️', fallbackColor: '#E8D5BE', status: 'approved', category: 'obstacle' },
  obstacle_ice: { key: 'obstacle_ice', path: '/assets/papercraft/board/obstacle_ice.webp', fallbackEmoji: '❄️', fallbackColor: '#A8D8EA', status: 'approved', category: 'obstacle' },
  obstacle_rubble: { key: 'obstacle_rubble', path: '/assets/papercraft/board/obstacle_rubble.webp', fallbackEmoji: '🪨', fallbackColor: '#C89B6E', status: 'approved', category: 'obstacle' },

  // 盤面特殊地形底紋（3 款 — v1.9 Papercraft）
  terrain_spirit_vein: { key: 'terrain_spirit_vein', path: '/assets/papercraft/board/terrain_spirit_vein.webp', fallbackEmoji: '✨', fallbackColor: '#FFF3C4', status: 'approved', category: 'terrain' },
  terrain_scorched: { key: 'terrain_scorched', path: '/assets/papercraft/board/terrain_scorched.webp', fallbackEmoji: '🔥', fallbackColor: '#F7A072', status: 'approved', category: 'terrain' },
  terrain_toxic_mist: { key: 'terrain_toxic_mist', path: '/assets/papercraft/board/terrain_toxic_mist.webp', fallbackEmoji: '☠️', fallbackColor: '#EFE3F7', status: 'approved', category: 'terrain' },

  // 夜市戰術補給 & 擴充券（3 款）
  booster_step_insurance: { key: 'booster_step_insurance', path: '/assets/shop/booster_step_insurance.webp', fallbackEmoji: '🛡️', fallbackColor: '#FFF3C4', status: 'approved', category: 'booster' },
  booster_tea_brick: { key: 'booster_tea_brick', path: '/assets/shop/booster_tea_brick.webp', fallbackEmoji: '🧱', fallbackColor: '#D8E8C8', status: 'approved', category: 'booster' },
  shop_slot_unlock: { key: 'shop_slot_unlock', path: '/assets/shop/slot_unlock.webp', fallbackEmoji: '➕', fallbackColor: '#FFF3C4', status: 'approved', category: 'booster' },

  // 起局執照徽章（4 款）
  starter_boba_king: { key: 'starter_boba_king', path: '/assets/starters/starter_boba_king.webp', fallbackEmoji: '🧋', fallbackColor: '#F3D299', status: 'approved', category: 'starter' },
  starter_dark_alchemy: { key: 'starter_dark_alchemy', path: '/assets/starters/starter_dark_alchemy.webp', fallbackEmoji: '🧪', fallbackColor: '#C7A4E0', status: 'approved', category: 'starter' },
  starter_thunder_gambler: { key: 'starter_thunder_gambler', path: '/assets/starters/starter_thunder_gambler.webp', fallbackEmoji: '⚡', fallbackColor: '#F4B942', status: 'approved', category: 'starter' },
  starter_chill_mart: { key: 'starter_chill_mart', path: '/assets/starters/starter_chill_mart.webp', fallbackEmoji: '🐱', fallbackColor: '#BDE0FE', status: 'approved', category: 'starter' },

  // 盤面 VOID 缺角裝飾貼紙（4 款）
  void_crack_tl: { key: 'void_crack_tl', path: '/assets/board/void_plant.webp', fallbackEmoji: '🪴', fallbackColor: '#D8E8C8', status: 'approved', category: 'void_prop' },
  void_crack_tr: { key: 'void_crack_tr', path: '/assets/board/void_lantern.webp', fallbackEmoji: '🏮', fallbackColor: '#E85D4A', status: 'approved', category: 'void_prop' },
  void_stool_bl: { key: 'void_stool_bl', path: '/assets/board/void_stool.webp', fallbackEmoji: '🪑', fallbackColor: '#E85D4A', status: 'approved', category: 'void_prop' },
  void_abacus_br: { key: 'void_abacus_br', path: '/assets/board/void_abacus.webp', fallbackEmoji: '🧮', fallbackColor: '#C89B6E', status: 'approved', category: 'void_prop' },

  // HUD & 操作列圖示（10 款）
  ui_recipe_book: { key: 'ui_recipe_book', path: '/assets/ui/ui_recipe_book.webp', fallbackEmoji: '📖', fallbackColor: '#FFF3C4', status: 'approved', category: 'ui_icon' },
  ui_gold_coin: { key: 'ui_gold_coin', path: '/assets/ui/ui_gold_coin.webp', fallbackEmoji: '🪙', fallbackColor: '#F4B942', status: 'approved', category: 'ui_icon' },
  ui_fever_flame: { key: 'ui_fever_flame', path: '/assets/ui/ui_fever_flame.webp', fallbackEmoji: '🔥', fallbackColor: '#E85D4A', status: 'approved', category: 'ui_icon' },
  ui_rush_bolt: { key: 'ui_rush_bolt', path: '/assets/ui/ui_rush_bolt.webp', fallbackEmoji: '⚡', fallbackColor: '#F4B942', status: 'approved', category: 'ui_icon' },
  ui_recycle_bin: { key: 'ui_recycle_bin', path: '/assets/ui/ui_recycle_bin.webp', fallbackEmoji: '♻️', fallbackColor: '#F7EFE2', status: 'approved', category: 'ui_icon' },
  ui_order_clip: { key: 'ui_order_clip', path: '/assets/ui/ui_order_clip.webp', fallbackEmoji: '🧾', fallbackColor: '#C89B6E', status: 'approved', category: 'ui_icon' },
  ui_lock: { key: 'ui_lock', path: '/assets/ui/ui_lock.webp', fallbackEmoji: '🔒', fallbackColor: '#E8D5BE', status: 'approved', category: 'ui_icon' },
  ui_mystery_q: { key: 'ui_mystery_q', path: '/assets/ui/ui_mystery_q.webp', fallbackEmoji: '❓', fallbackColor: '#EFE3F7', status: 'approved', category: 'ui_icon' },
  ui_guide_map: { key: 'ui_guide_map', path: '/assets/ui/ui_guide_map.webp', fallbackEmoji: '🗺️', fallbackColor: '#F7EFE2', status: 'approved', category: 'ui_icon' },
  ui_clipboard: { key: 'ui_clipboard', path: '/assets/ui/ui_clipboard.webp', fallbackEmoji: '📋', fallbackColor: '#F5E6D3', status: 'approved', category: 'ui_icon' },

  // 商店 & 結算頁圖示／印章（8 款）
  ui_shop_reroll: { key: 'ui_shop_reroll', path: '/assets/ui/ui_shop_reroll.webp', fallbackEmoji: '🔄', fallbackColor: '#A8D8EA', status: 'approved', category: 'ui_icon' },
  ui_shop_cart: { key: 'ui_shop_cart', path: '/assets/ui/ui_shop_cart.webp', fallbackEmoji: '🛒', fallbackColor: '#B83A2A', status: 'approved', category: 'ui_icon' },
  ui_shop_sell_bag: { key: 'ui_shop_sell_bag', path: '/assets/ui/ui_shop_sell_bag.webp', fallbackEmoji: '💰', fallbackColor: '#F4B942', status: 'approved', category: 'ui_icon' },
  ui_recipe_scroll: { key: 'ui_recipe_scroll', path: '/assets/ui/ui_recipe_scroll.webp', fallbackEmoji: '📜', fallbackColor: '#FFF3C4', status: 'approved', category: 'ui_icon' },
  ui_recipe_tea_icon: { key: 'ui_recipe_tea_icon', path: '/assets/ui/ui_recipe_tea_icon.webp', fallbackEmoji: '🧋', fallbackColor: '#D8E8C8', status: 'approved', category: 'ui_icon' },
  ui_recipe_alchemy_icon: { key: 'ui_recipe_alchemy_icon', path: '/assets/ui/ui_recipe_alchemy_icon.webp', fallbackEmoji: '💊', fallbackColor: '#CFE8D5', status: 'approved', category: 'ui_icon' },
  ui_settle_bento: { key: 'ui_settle_bento', path: '/assets/ui/ui_settle_bento.webp', fallbackEmoji: '🍱', fallbackColor: '#F4B942', status: 'approved', category: 'ui_icon' },
  ui_settle_bankrupt: { key: 'ui_settle_bankrupt', path: '/assets/ui/ui_settle_bankrupt.webp', fallbackEmoji: '💸', fallbackColor: '#F7A072', status: 'approved', category: 'ui_icon' },

  // 鐵捲門與茶舖掛飾（3 款）
  diorama_lantern: { key: 'diorama_lantern', path: '/assets/diorama/diorama_lantern.webp', fallbackEmoji: '🏮', fallbackColor: '#E85D4A', status: 'approved', category: 'diorama' },
  diorama_title_cup: { key: 'diorama_title_cup', path: '/assets/diorama/diorama_title_cup.webp', fallbackEmoji: '🧋', fallbackColor: '#F4B942', status: 'approved', category: 'diorama' },
  diorama_title_shutter: { key: 'diorama_title_shutter', path: '/assets/papercraft/diorama/title_roll_shutter.webp', fallbackEmoji: '🚪', fallbackColor: '#5C5852', status: 'approved', category: 'diorama' },
  diorama_teashop_facade: { key: 'diorama_teashop_facade', path: '/assets/papercraft/diorama/teashop_facade_v3.webp', fallbackEmoji: '🏮', fallbackColor: '#F5E6D3', status: 'approved', category: 'diorama' },
  tex_hinoki_carved_wood: { key: 'tex_hinoki_carved_wood', path: '/assets/papercraft/diorama/tex_hinoki_carved_wood.webp', fallbackEmoji: '🪵', fallbackColor: '#C89B6E', status: 'approved', category: 'diorama' },
  tex_joker_rack_wood: { key: 'tex_joker_rack_wood', path: '/assets/papercraft/diorama/tex_joker_rack_wood.webp', fallbackEmoji: '🪵', fallbackColor: '#6B3222', status: 'approved', category: 'diorama' },
  diorama_counter_fg: { key: 'diorama_counter_fg', path: '/assets/papercraft/diorama/alley_counter_fg.webp', fallbackEmoji: '🪵', fallbackColor: '#C89B6E', status: 'approved', category: 'diorama' },
  prop_gacha_machine: { key: 'prop_gacha_machine', path: '/assets/papercraft/diorama/prop_gacha_machine.webp', fallbackEmoji: '🎰', fallbackColor: '#E85D4A', status: 'approved', category: 'diorama' },
  prop_race_board: { key: 'prop_race_board', path: '/assets/papercraft/diorama/prop_race_board.webp', fallbackEmoji: '📋', fallbackColor: '#B84A39', status: 'approved', category: 'diorama' },
  prop_cash_register: { key: 'prop_cash_register', path: '/assets/papercraft/diorama/prop_cash_register.webp', fallbackEmoji: '🧾', fallbackColor: '#8C5E35', status: 'approved', category: 'diorama' },
  diorama_alley_skyline: { key: 'diorama_alley_skyline', path: '/assets/papercraft/diorama/alley_skyline_backdrop.webp', fallbackEmoji: '🏮', fallbackColor: '#3A4354', status: 'approved', category: 'diorama' },
  tex_shop_floor: { key: 'tex_shop_floor', path: '/assets/papercraft/diorama/tex_shop_floor_v2.webp', fallbackEmoji: '🧱', fallbackColor: '#B89E82', status: 'approved', category: 'diorama' },
  tex_shop_counter_wood: { key: 'tex_shop_counter_wood', path: '/assets/papercraft/diorama/tex_shop_counter_wood.webp', fallbackEmoji: '🪵', fallbackColor: '#6B3222', status: 'approved', category: 'diorama' },
  tex_shop_awning_stripe: { key: 'tex_shop_awning_stripe', path: '/assets/papercraft/diorama/tex_shop_awning_stripe.webp', fallbackEmoji: '⛺', fallbackColor: '#B84336', status: 'approved', category: 'diorama' },

  // 模組化盤面 Skin（4 款外框 ＋ 4 款內格紋理 — v1.9 Papercraft）
  skin_boba_king: { key: 'skin_boba_king', path: '/assets/papercraft/skins/skin_boba_king.webp', fallbackEmoji: '🧋', fallbackColor: '#C89B6E', status: 'approved', category: 'starter' },
  skin_dark_alchemy: { key: 'skin_dark_alchemy', path: '/assets/papercraft/skins/skin_dark_alchemy.webp', fallbackEmoji: '🧪', fallbackColor: '#4A4E54', status: 'approved', category: 'starter' },
  skin_thunder_gambler: { key: 'skin_thunder_gambler', path: '/assets/papercraft/skins/skin_thunder_gambler.webp', fallbackEmoji: '⚡', fallbackColor: '#8C5E35', status: 'approved', category: 'starter' },
  skin_chill_mart: { key: 'skin_chill_mart', path: '/assets/papercraft/skins/skin_chill_mart.webp', fallbackEmoji: '🐱', fallbackColor: '#CFE0C8', status: 'approved', category: 'starter' },
  skin_boba_king_cell: { key: 'skin_boba_king_cell', path: '/assets/papercraft/skins/tex_hinoki_cell_v2.webp', fallbackEmoji: '🪵', fallbackColor: '#C89B6E', status: 'approved', category: 'starter' },
  skin_dark_alchemy_cell: { key: 'skin_dark_alchemy_cell', path: '/assets/papercraft/skins/skin_dark_alchemy_cell.webp', fallbackEmoji: '🪨', fallbackColor: '#383C42', status: 'approved', category: 'starter' },
  skin_thunder_gambler_cell: { key: 'skin_thunder_gambler_cell', path: '/assets/papercraft/skins/skin_thunder_gambler_cell.webp', fallbackEmoji: '🪵', fallbackColor: '#5E3B1E', status: 'approved', category: 'starter' },
  skin_chill_mart_cell: { key: 'skin_chill_mart_cell', path: '/assets/papercraft/skins/skin_chill_mart_cell.webp', fallbackEmoji: '🟩', fallbackColor: '#B7C9AA', status: 'approved', category: 'starter' },
  board_ornament_lantern: { key: 'board_ornament_lantern', path: '/assets/papercraft/board/board_ornament_lantern.webp', fallbackEmoji: '🏮', fallbackColor: '#E85D4A', status: 'approved', category: 'starter' },
  board_ornament_leaf: { key: 'board_ornament_leaf', path: '/assets/papercraft/board/board_ornament_leaf.webp', fallbackEmoji: '🍃', fallbackColor: '#8CD790', status: 'approved', category: 'starter' },

  // 全身立牌（6 款 — v1.9 Papercraft 盒庭 Y-Sorting）
  standee_bobo: { key: 'standee_bobo', path: '/assets/papercraft/standees/standee_bobo.webp', fallbackEmoji: '🍡', fallbackColor: '#FFE5EC', status: 'approved', category: 'npc' },
  standee_mimi: { key: 'standee_mimi', path: '/assets/papercraft/standees/standee_mimi.webp', fallbackEmoji: '🍶', fallbackColor: '#8CD790', status: 'approved', category: 'npc' },
  standee_sword: { key: 'standee_sword', path: '/assets/papercraft/standees/standee_sword.webp', fallbackEmoji: '⚔️', fallbackColor: '#A8D8EA', status: 'approved', category: 'npc' },
  standee_landlady: { key: 'standee_landlady', path: '/assets/papercraft/standees/standee_landlady.webp', fallbackEmoji: '🐢', fallbackColor: '#E85D4A', status: 'approved', category: 'npc' },
  standee_dandan: { key: 'standee_dandan', path: '/assets/papercraft/standees/standee_dandan.webp', fallbackEmoji: '💎', fallbackColor: '#F4B942', status: 'approved', category: 'npc' },
  standee_danny: { key: 'standee_danny', path: '/assets/papercraft/standees/standee_danny.webp', fallbackEmoji: '🐱', fallbackColor: '#BDE0FE', status: 'approved', category: 'npc' },

  // 客人頭像 & 商店 NPC 立牌（8 款 — 顧客接入 v1.9 Papercraft）
  npc_shopkeeper_cat: { key: 'npc_shopkeeper_cat', path: '/assets/npcs/npc_shopkeeper_cat.webp', fallbackEmoji: '🐱', fallbackColor: '#FFF3C4', status: 'approved', category: 'npc' },
  cust_outer_disciple: { key: 'cust_outer_disciple', path: '/assets/npcs/cust_outer_disciple.webp', fallbackEmoji: '🧑', fallbackColor: '#F7EFE2', status: 'approved', category: 'npc' },
  cust_sword_immortal: { key: 'cust_sword_immortal', path: '/assets/papercraft/npcs/cust_sword_immortal.webp', fallbackEmoji: '⚔️', fallbackColor: '#A8D8EA', status: 'approved', category: 'npc' },
  cust_landlady: { key: 'cust_landlady', path: '/assets/papercraft/npcs/cust_landlady.webp', fallbackEmoji: '🐢', fallbackColor: '#E85D4A', status: 'approved', category: 'npc' },
  cust_dandan: { key: 'cust_dandan', path: '/assets/papercraft/npcs/cust_dandan.webp', fallbackEmoji: '💎', fallbackColor: '#F4B942', status: 'approved', category: 'npc' },
  cust_mimi: { key: 'cust_mimi', path: '/assets/papercraft/npcs/cust_mimi.webp', fallbackEmoji: '🍶', fallbackColor: '#8CD790', status: 'approved', category: 'npc' },
  cust_danny: { key: 'cust_danny', path: '/assets/papercraft/npcs/cust_danny.webp', fallbackEmoji: '🐱', fallbackColor: '#BDE0FE', status: 'approved', category: 'npc' },
  cust_delivery: { key: 'cust_delivery', path: '/assets/npcs/cust_delivery.webp', fallbackEmoji: '🛵', fallbackColor: '#E85D4A', status: 'approved', category: 'npc' },
  cust_errand_disciple: { key: 'cust_errand_disciple', path: '/assets/papercraft/npcs/cust_errand_disciple.webp', fallbackEmoji: '🧹', fallbackColor: '#D8E8C8', status: 'approved', category: 'npc' },
  cust_talisman_worker: { key: 'cust_talisman_worker', path: '/assets/papercraft/npcs/cust_talisman_worker.webp', fallbackEmoji: '🔖', fallbackColor: '#FFF3C4', status: 'approved', category: 'npc' },
  cust_rain_courier: { key: 'cust_rain_courier', path: '/assets/papercraft/npcs/cust_rain_courier.webp', fallbackEmoji: '🛵', fallbackColor: '#A8D8EA', status: 'approved', category: 'npc' },
  cust_alchemy_student: { key: 'cust_alchemy_student', path: '/assets/papercraft/npcs/cust_alchemy_student.webp', fallbackEmoji: '⚗️', fallbackColor: '#EFE3F7', status: 'approved', category: 'npc' },
  cust_nightmarket_goblin: { key: 'cust_nightmarket_goblin', path: '/assets/papercraft/npcs/cust_nightmarket_goblin.webp', fallbackEmoji: '🍢', fallbackColor: '#F7A072', status: 'approved', category: 'npc' },
  cust_exam_inspector: { key: 'cust_exam_inspector', path: '/assets/papercraft/npcs/cust_exam_inspector.webp', fallbackEmoji: '📋', fallbackColor: '#C89B6E', status: 'approved', category: 'npc' },

  // v1.9 Papercraft UI 零件（11 款）
  ui_paper_desk_tile: { key: 'ui_paper_desk_tile', path: '/assets/papercraft/ui/paper_desk_tile.webp', fallbackEmoji: '📜', fallbackColor: '#EFE2CF', status: 'approved', category: 'ui_icon' },
  ui_day_plaque: { key: 'ui_day_plaque', path: '/assets/papercraft/ui/ui_day_plaque.webp', fallbackEmoji: '🪵', fallbackColor: '#C89B6E', status: 'approved', category: 'ui_icon' },
  ui_btn_wardrobe: { key: 'ui_btn_wardrobe', path: '/assets/papercraft/ui/ui_btn_wardrobe.webp', fallbackEmoji: '👗', fallbackColor: '#F7EFE2', status: 'approved', category: 'ui_icon' },
  ui_btn_recipe: { key: 'ui_btn_recipe', path: '/assets/papercraft/ui/ui_btn_recipe.webp', fallbackEmoji: '📖', fallbackColor: '#FFF3C4', status: 'approved', category: 'ui_icon' },
  ui_btn_more: { key: 'ui_btn_more', path: '/assets/papercraft/ui/ui_btn_more.webp', fallbackEmoji: '⋯', fallbackColor: '#F7EFE2', status: 'approved', category: 'ui_icon' },
  ui_pill_steps: { key: 'ui_pill_steps', path: '/assets/papercraft/ui/ui_pill_steps.webp', fallbackEmoji: '👣', fallbackColor: '#F7EFE2', status: 'approved', category: 'ui_icon' },
  ui_pill_coin: { key: 'ui_pill_coin', path: '/assets/papercraft/ui/ui_pill_coin.webp', fallbackEmoji: '🪙', fallbackColor: '#F4B942', status: 'approved', category: 'ui_icon' },
  ui_recycle_tray: { key: 'ui_recycle_tray', path: '/assets/papercraft/ui/ui_recycle_tray.webp', fallbackEmoji: '🗑️', fallbackColor: '#E85D4A', status: 'approved', category: 'ui_icon' },
  ui_order_card_bg: { key: 'ui_order_card_bg', path: '/assets/papercraft/ui/ui_order_card_bg.webp', fallbackEmoji: '🧾', fallbackColor: '#FFF8EE', status: 'approved', category: 'ui_icon' },
  ui_stamp_deliver: { key: 'ui_stamp_deliver', path: '/assets/papercraft/ui/ui_stamp_deliver.webp', fallbackEmoji: '💮', fallbackColor: '#E85D4A', status: 'approved', category: 'ui_icon' },
  ui_joker_shelf: { key: 'ui_joker_shelf', path: '/assets/papercraft/ui/ui_joker_shelf.webp', fallbackEmoji: '🪵', fallbackColor: '#C89B6E', status: 'approved', category: 'ui_icon' },

  // 劇情情緒泡泡貼紙（6 款）
  bubble_exclamation: { key: 'bubble_exclamation', path: '/assets/expressions/bubble_exclamation.webp', fallbackEmoji: '❗', fallbackColor: '#F5E6D3', status: 'approved', category: 'expression' },
  bubble_sweat: { key: 'bubble_sweat', path: '/assets/expressions/bubble_sweat.webp', fallbackEmoji: '💦', fallbackColor: '#F5E6D3', status: 'approved', category: 'expression' },
  bubble_heart: { key: 'bubble_heart', path: '/assets/expressions/bubble_heart.webp', fallbackEmoji: '💖', fallbackColor: '#F5E6D3', status: 'approved', category: 'expression' },
  bubble_money: { key: 'bubble_money', path: '/assets/expressions/bubble_money.webp', fallbackEmoji: '💰', fallbackColor: '#F5E6D3', status: 'approved', category: 'expression' },
  bubble_anger: { key: 'bubble_anger', path: '/assets/expressions/bubble_anger.webp', fallbackEmoji: '💢', fallbackColor: '#F5E6D3', status: 'approved', category: 'expression' },
  bubble_music: { key: 'bubble_music', path: '/assets/expressions/bubble_music.webp', fallbackEmoji: '🎵', fallbackColor: '#F5E6D3', status: 'approved', category: 'expression' },

  // 每日教學專屬圖示（4 款）
  guide_corridor: { key: 'guide_corridor', path: '/assets/ui/guide_corridor.webp', fallbackEmoji: '🧭', fallbackColor: '#FFF8EE', status: 'approved', category: 'ui_icon' },
  guide_dark_skull: { key: 'guide_dark_skull', path: '/assets/ui/guide_dark_skull.webp', fallbackEmoji: '💀', fallbackColor: '#EFE3F7', status: 'approved', category: 'ui_icon' },
  guide_bagua: { key: 'guide_bagua', path: '/assets/ui/guide_bagua.webp', fallbackEmoji: '☯️', fallbackColor: '#FFF8EE', status: 'approved', category: 'ui_icon' },
  guide_twin_bridge: { key: 'guide_twin_bridge', path: '/assets/ui/guide_twin_bridge.webp', fallbackEmoji: '🌉', fallbackColor: '#FFF8EE', status: 'approved', category: 'ui_icon' },
};

export function getAssetEntry(key: string): AssetManifestEntry {
  return (
    ASSET_MANIFEST[key] ?? {
      key,
      path: '',
      status: 'placeholder',
      fallbackEmoji: '📦',
      fallbackColor: '#F7EFE2',
      category: 'item',
    }
  );
}
