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
  text: string; // 硬限制 <= 35 中文字
  sfx?: DialogueSfxId;
  cameraFocus?: 'counter' | 'street' | 'board';
}

export interface StoryEpisode {
  id: string;
  category:
    | 'stage_intro'
    | 'stage_clear'
    | 'renovation_gossip'
    | 'prank_event'
    | 'weekend_gossip';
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
}

export interface LoreClue {
  id: string;
  title: string;
  fact: string;
  revealedInEpisodeId: string;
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
