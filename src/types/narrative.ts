// 對應前端 SVG 表情貼圖槽位，AI 僅能從此 Enum 選取
export type ExpressionId =
  | 'deadpan'      // 預設豆豆眼 / 死魚眼
  | 'sparkle'      // 波波賣萌閃亮眼 / 丹尼放電
  | 'crying'       // 大滴淚珠委屈崩壞顏藝
  | 'rage_shake'   // 阿宏狂暴搖杯 / 崩潰顏藝
  | 'blush_drunk'  // 米米微醺紅臉 / 吃美食融化
  | 'petrified';   // 喝下黑暗料理石化

export type BubbleIcon =
  | 'none'
  | 'exclamation'
  | 'sweat'
  | 'heart'
  | 'money'
  | 'anger'
  | 'music';

export type DialogueSfxId =
  | 'sfx_char_pop'
  | 'sfx_thunder_zap'
  | 'sfx_shaker_shake'
  | 'sfx_coin_cascade'
  | 'sfx_char_gasp'
  | 'sfx_char_meow'
  | 'sfx_char_petrify';

export interface CharacterCard {
  id: string;
  name: string;
  gender: 'female' | 'male' | 'other';
  pronoun: '她' | '他' | '牠';
  role: 'protagonist' | 'vip_friend' | 'npc_customer' | 'boss';
  appearanceTags: string[];
  speechStyle: string;
  catchphrases: string[];
  triggerPoints: {
    happy: string;
    panic: string;
  };
  signatureJokerId?: string;
}

export interface DialogueLine {
  speakerId: string;
  expression: ExpressionId;
  bubble: BubbleIcon;
  text: string; // 硬限制 <= 35 中文字（支援 {targetStones}、{seasonLabel} 佔位符）
  sfx?: DialogueSfxId;
  cameraFocus?: 'counter' | 'street' | 'board';
}

export type StoryEpisodeCategory =
  | 'stage_intro'
  | 'stage_clear'
  | 'renovation_gossip'
  | 'prank_event'
  | 'weekend_gossip'
  | 'weekend_date';

export type ForeshadowBeat = 'plant' | 'echo' | 'payoff';

export interface EpisodeForeshadow {
  clueId: string;
  beat: ForeshadowBeat;
}

export interface EpisodePrerequisites {
  businessDayCompleted?: number;
  clueUnlocked?: string;
  episodeSeen?: string;
}

export interface StoryEpisode {
  id: string;
  category: StoryEpisodeCategory;
  triggerCondition: {
    day?: number;
    renovationId?: string;
    unlockedClueId?: string;
    eventId?: string;
    characterId?: string;
  };
  title: string;
  summary: string;
  lines: DialogueLine[];
  rewards?: {
    unlockClueId?: string;
    unlockRecipeId?: string;
    achievementPoints?: number;
  };
  // === 任務包 7：月制劇情章節擴充欄位（全 optional，向後相容舊 JSON） ===
  seasonId?: string; // 缺省 = 常駐第一季劇本，跨季復刻
  chapterId?: string; // 'ch1'..'ch4' | 'weekend'
  businessDay?: number; // 1..22，主線集必填；週末集缺省
  weekIndex?: number; // 1..5，週末章節集必填
  weekday?: 6 | 0; // 週六=6、週日=0（Date.getDay() / Taipei weekday）
  slot?: 'intro' | 'clear' | 'weekend'; // 缺省由 category 推導
  prerequisites?: EpisodePrerequisites;
  foreshadow?: EpisodeForeshadow;
  compressible?: boolean; // 平日不足 22 時可合併進次日 intro summary
  isGossipTeaser?: boolean; // clear 集八卦彩蛋標記
}

export interface StoryChapter {
  id: string; // 'ch1'..'ch4'
  index: number; // 1..4
  title: string;
  subtitle: string;
  startBusinessDay: number;
  endBusinessDay: number;
  climaxBusinessDay: number;
}

export interface LoreClue {
  id: string;
  title: string;
  fact: string;
  revealedInEpisodeId: string;
  hint?: string; // 未解鎖時於圖鑑顯示的伏筆提示句（不劇透 payoff）
}

export interface WorldviewRules {
  version: string;
  tone: string;
  maxDialogueChars: number;
  lexicon: Array<{
    realWorld: string;
    xianxiaTerm: string;
    context: string;
  }>;
  forbiddenRules: string[];
  requiredRules: string[];
  genderLocks: Record<string, { gender: 'female' | 'male'; pronoun: '她' | '他' }>;
}

export interface NarrativeProgress {
  version: 1;
  seasonId: string;
  lastBusinessDayCompleted: number; // 0..22
  seenEpisodeIds: string[]; // 已播完（含跳過）
  skippedEpisodeIds: string[]; // 跳過但尚未回看補讀（圖鑑標「未讀」）
  unlockedClueIds: string[]; // 只增不減
  weekendSeen: Record<string, string>; // episodeId -> firstViewSeasonId
  claimedRewardEpisodeIds: string[]; // 獎勵冪等，防重播刷點
  deferredWeekendEpisodeIds: string[]; // 週末打了推進局而順延進復刻池的八卦／約會集
  achievementPoints: number; // 劇情累積成就點（冪等發放）
  /** Taipei YYYY-MM-DD dates on which the player started a weekend mainline advance run (win/lose/abandon all defer that day's gossip/date). */
  weekendAdvanceStartedDates?: string[];
  /** Taipei YYYY-MM-DD dates on which a weekend chapter story was auto-triggered (recent 14, clock-rollback idempotent). */
  weekendStoryTriggeredDates?: string[];
  /** Legacy/compat: Taipei YYYY-MM-DD date on which a weekend chapter story was last auto-triggered (enforces max 1/day). */
  lastWeekendStoryTriggeredDate?: string | null;
}

export interface NarrativePlaceholderValues {
  targetStones?: number | string;
  seasonLabel?: string;
}
