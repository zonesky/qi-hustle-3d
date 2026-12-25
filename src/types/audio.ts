export type BgmId =
  | 'bgm_title'
  | 'bgm_shop_day'
  | 'bgm_fever_shaker'
  | 'bgm_boss_day7'
  | 'bgm_night_endless'
  | 'bgm_gacha';

export type SfxId =
  // 1. 登入與盤面合併核心（支援動態升調）
  | 'sfx_shutter_open'    // 鐵捲門嘩啦拉起聲
  | 'sfx_ui_click'        // 溫潤木頭點擊聲
  | 'sfx_item_pickup'     // 輕微氣泡吸起聲
  | 'sfx_item_drop'       // 放回木盤悶敲聲
  | 'sfx_merge_pop'       // 合併成功「啵！」（動態升調）
  | 'sfx_joker_trigger'   // 鎮店之寶觸發（算盤珠／風鈴，動態升調）
  | 'sfx_dark_recipe'     // 黑暗料理誕生（冒泡＋滑稽怪聲）
  // 2. 障礙與台味互動
  | 'sfx_web_break'       // 蜘蛛網撕裂聲
  | 'sfx_ice_crack'       // 冰封格敲碎聲
  | 'sfx_thunder_zap'     // 雷擊焦土劈下聲
  | 'sfx_shaker_shake'    // 雪克杯冰塊搖晃聲
  | 'sfx_store_chime'     // 台式便利店「叮咚！」進店聲
  | 'sfx_sword_whoosh'    // 好友飛劍外送破空聲
  | 'sfx_coin_cascade'    // 靈石結算嘩啦入袋聲
  // 3. 角色顏藝、劇本與扭蛋
  | 'sfx_char_pop'        // 波波賣萌「啵啾」彈跳聲
  | 'sfx_char_gasp'       // 吃到八卦／假髮飛走驚嚇聲
  | 'sfx_char_petrify'    // 喝黑暗料理石化裂開聲
  | 'sfx_char_meow'       // 丹尼的靈貓軟萌叫聲
  | 'sfx_gacha_crank'     // 扭蛋機轉動機械聲
  | 'sfx_gacha_ssr';      // 抽中 SSR 歡呼鑼鼓聲

export type VoiceId =
  | 'voice_bobo_happy'
  | 'voice_bobo_panic'
  | 'voice_bobo_cheer'
  | 'voice_ahong_sigh'
  | 'voice_ahong_fever'
  | 'voice_dandan_happy'
  | 'voice_dandan_gossip'
  | 'voice_mimi_happy'
  | 'voice_mimi_panic'
  | 'voice_danny_happy'
  | 'voice_danny_gentle'
  | 'voice_sword_cool'
  | 'voice_sword_panic'
  | 'voice_master_laugh'
  | 'voice_landlady_rent'
  | 'voice_landlady_happy';

export type BgmDuckReason = 'gacha' | 'settle' | 'dialogue' | 'voice' | 'legacy';

export interface AudioTrackMeta {
  id: BgmId | SfxId | VoiceId;
  kind: 'bgm' | 'sfx' | 'voice';
  src: string[];
  volume: number;
  loop: boolean;
  supportsDynamicPitch?: boolean;
  /** Slight ±jitter on repeated plays to avoid robotic ear fatigue. */
  pitchJitter?: number;
  lufsTarget: number;
}

export interface AudioManifest {
  bgm: Record<BgmId, AudioTrackMeta>;
  sfx: Record<SfxId, AudioTrackMeta>;
  voice: Record<VoiceId, AudioTrackMeta>;
  useSynthFallback: boolean;
}

export interface AudioSettings {
  bgmVolume: number;
  sfxVolume: number;
  voiceVolume: number;
  muted: boolean;
  hapticsEnabled: boolean;
  /** 0..1 screen-shake intensity (game-feel accessibility toggle). */
  shakeStrength: number;
  /** Replaces bright hit flashes with gentle tint (WCAG 2.3.1). */
  reduceFlashing: boolean;
  /** Disables camera roll & zoom punches. */
  reduceCameraMotion: boolean;
}
