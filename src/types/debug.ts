export type DebugJumpCategory = 'flow' | 'gameplay' | 'feature';

export type DebugJumpTargetId =
  | 'title'
  | 'season_select'
  | 'season_summary'
  | 'starter_select'
  | 'stage_settle_win'
  | 'stage_settle_lose'
  | 'shop'
  | 'day_1'
  | 'day_7_boss'
  | 'endless'
  | 'fever'
  | 'gacha'
  | 'wardrobe_debug'
  | 'recipe_book'
  | 'day_guide'
  | 'weekend_market'
  | 'event_codex'
  | 'art_sandbox'
  | 'diorama_3d';

export interface DebugJumpTarget {
  id: DebugJumpTargetId;
  label: string;
  category: DebugJumpCategory;
  description: string;
}
