import type { AudioManifest, BgmId, SfxId, VoiceId } from '../types/audio';
import type { ExpressionId } from '../types/narrative';

const makeBgm = (id: BgmId, file: string, volume = 0.55) => ({
  id,
  kind: 'bgm' as const,
  src: [`/audio/bgm/${file}.webm`, `/audio/bgm/${file}.mp3`],
  volume,
  loop: true,
  lufsTarget: -16,
});

const makeSfx = (
  id: SfxId,
  options?: { supportsDynamicPitch?: boolean; pitchJitter?: number; volume?: number }
) => ({
  id,
  kind: 'sfx' as const,
  src: [`/audio/sfx/${id}.webm`, `/audio/sfx/${id}.mp3`],
  volume: options?.volume ?? 0.75,
  loop: false,
  supportsDynamicPitch: options?.supportsDynamicPitch ?? false,
  pitchJitter: options?.pitchJitter,
  lufsTarget: -10,
});

const makeVoice = (id: VoiceId, volume = 0.92) => ({
  id,
  kind: 'voice' as const,
  src: [`/audio/voice/${id}.webm`, `/audio/voice/${id}.mp3`],
  volume,
  loop: false,
  lufsTarget: -14,
});

export const AUDIO_MANIFEST: AudioManifest = {
  useSynthFallback: false,
  bgm: {
    bgm_title: makeBgm('bgm_title', 'bgm_title', 0.52),
    bgm_shop_day: makeBgm('bgm_shop_day', 'bgm_shop_day', 0.5),
    bgm_fever_shaker: makeBgm('bgm_fever_shaker', 'bgm_fever_shaker', 0.65),
    bgm_boss_day7: makeBgm('bgm_boss_day7', 'bgm_boss_day7', 0.62),
    bgm_night_endless: makeBgm('bgm_night_endless', 'bgm_night_endless', 0.54),
    bgm_gacha: makeBgm('bgm_gacha', 'bgm_gacha', 0.55),
  },
  sfx: {
    sfx_shutter_open: makeSfx('sfx_shutter_open', { volume: 0.82 }),
    sfx_ui_click: makeSfx('sfx_ui_click', { pitchJitter: 0.035, volume: 0.68 }),
    sfx_item_pickup: makeSfx('sfx_item_pickup', { pitchJitter: 0.045, volume: 0.72 }),
    sfx_item_drop: makeSfx('sfx_item_drop', { pitchJitter: 0.045, volume: 0.72 }),
    sfx_merge_pop: makeSfx('sfx_merge_pop', { supportsDynamicPitch: true, volume: 0.82 }),
    sfx_joker_trigger: makeSfx('sfx_joker_trigger', { supportsDynamicPitch: true, volume: 0.8 }),
    sfx_dark_recipe: makeSfx('sfx_dark_recipe', { volume: 0.82 }),
    sfx_web_break: makeSfx('sfx_web_break', { pitchJitter: 0.04, volume: 0.76 }),
    sfx_ice_crack: makeSfx('sfx_ice_crack', { supportsDynamicPitch: true, pitchJitter: 0.04, volume: 0.8 }),
    sfx_thunder_zap: makeSfx('sfx_thunder_zap', { volume: 0.88 }),
    sfx_shaker_shake: makeSfx('sfx_shaker_shake', { supportsDynamicPitch: true, pitchJitter: 0.03, volume: 0.78 }),
    sfx_store_chime: makeSfx('sfx_store_chime', { volume: 0.78 }),
    sfx_sword_whoosh: makeSfx('sfx_sword_whoosh', { volume: 0.8 }),
    sfx_coin_cascade: makeSfx('sfx_coin_cascade', { supportsDynamicPitch: true, volume: 0.82 }),
    sfx_char_pop: makeSfx('sfx_char_pop', { pitchJitter: 0.03, volume: 0.74 }),
    sfx_char_gasp: makeSfx('sfx_char_gasp', { volume: 0.78 }),
    sfx_char_petrify: makeSfx('sfx_char_petrify', { volume: 0.78 }),
    sfx_char_meow: makeSfx('sfx_char_meow', { pitchJitter: 0.04, volume: 0.76 }),
    sfx_gacha_crank: makeSfx('sfx_gacha_crank', { volume: 0.78 }),
    sfx_gacha_ssr: makeSfx('sfx_gacha_ssr', { volume: 0.86 }),
  },
  voice: {
    voice_bobo_happy: makeVoice('voice_bobo_happy', 0.94),
    voice_bobo_panic: makeVoice('voice_bobo_panic', 0.94),
    voice_bobo_cheer: makeVoice('voice_bobo_cheer', 0.94),
    voice_ahong_sigh: makeVoice('voice_ahong_sigh', 0.92),
    voice_ahong_fever: makeVoice('voice_ahong_fever', 0.96),
    voice_dandan_happy: makeVoice('voice_dandan_happy', 0.92),
    voice_dandan_gossip: makeVoice('voice_dandan_gossip', 0.92),
    voice_mimi_happy: makeVoice('voice_mimi_happy', 0.92),
    voice_mimi_panic: makeVoice('voice_mimi_panic', 0.92),
    voice_danny_happy: makeVoice('voice_danny_happy', 0.9),
    voice_danny_gentle: makeVoice('voice_danny_gentle', 0.9),
    voice_sword_cool: makeVoice('voice_sword_cool', 0.92),
    voice_sword_panic: makeVoice('voice_sword_panic', 0.94),
    voice_master_laugh: makeVoice('voice_master_laugh', 0.92),
    voice_landlady_rent: makeVoice('voice_landlady_rent', 0.94),
    voice_landlady_happy: makeVoice('voice_landlady_happy', 0.92),
  },
};

export type VoiceMood = ExpressionId | 'cheer' | 'fever' | 'gossip' | 'rent' | 'gentle';

/**
 * Maps any of the 8 characters + expression/mood to a fitting Taiwanese voice bark ID.
 */
export function resolveCharacterVoice(speakerId: string, mood?: VoiceMood): VoiceId | null {
  switch (speakerId) {
    case 'bobo':
      if (mood === 'crying' || mood === 'rage_shake' || mood === 'petrified') {
        return 'voice_bobo_panic';
      }
      if (mood === 'cheer' || mood === 'blush_drunk') {
        return 'voice_bobo_cheer';
      }
      return 'voice_bobo_happy';
    case 'ahong':
      if (mood === 'rage_shake' || mood === 'fever' || mood === 'sparkle') {
        return 'voice_ahong_fever';
      }
      return 'voice_ahong_sigh';
    case 'dandan':
      if (mood === 'sparkle' || mood === 'blush_drunk' || mood === 'cheer') {
        return 'voice_dandan_happy';
      }
      return 'voice_dandan_gossip';
    case 'mimi':
      if (mood === 'crying' || mood === 'rage_shake' || mood === 'petrified') {
        return 'voice_mimi_panic';
      }
      return 'voice_mimi_happy';
    case 'danny':
      if (mood === 'gentle' || mood === 'deadpan') {
        return 'voice_danny_gentle';
      }
      return 'voice_danny_happy';
    case 'sword_immortal':
      if (mood === 'crying' || mood === 'rage_shake' || mood === 'petrified') {
        return 'voice_sword_panic';
      }
      return 'voice_sword_cool';
    case 'master':
      return 'voice_master_laugh';
    case 'landlady_turtle':
      if (mood === 'blush_drunk' || mood === 'sparkle' || mood === 'cheer') {
        return 'voice_landlady_happy';
      }
      return 'voice_landlady_rent';
    default:
      return null;
  }
}

export function mapCustomerIdToSpeaker(customerId: string): string {
  switch (customerId) {
    case 'cust_errand_disciple':
      return 'bobo';
    case 'cust_talisman_worker':
      return 'ahong';
    case 'cust_rain_courier':
      return 'ahong';
    case 'cust_alchemy_student':
      return 'danny';
    case 'cust_nightmarket_goblin':
      return 'bobo';
    case 'cust_exam_inspector':
      return 'master';
    case 'cust_dandan':
      return 'dandan';
    case 'cust_mimi':
      return 'mimi';
    case 'cust_danny':
      return 'danny';
    case 'cust_sword_immortal':
      return 'sword_immortal';
    case 'cust_landlady':
      return 'landlady_turtle';
    default:
      return 'bobo';
  }
}
