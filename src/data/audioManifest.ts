import type { AudioManifest, BgmId, SfxId } from '../types/audio';

const makeBgm = (id: BgmId, file: string, volume = 0.55) => ({
  id,
  kind: 'bgm' as const,
  src: [`/audio/bgm/${file}.webm`, `/audio/bgm/${file}.mp3`],
  volume,
  loop: true,
  lufsTarget: -16,
});

const makeSfx = (id: SfxId, supportsDynamicPitch = false, volume = 0.75) => ({
  id,
  kind: 'sfx' as const,
  src: [`/audio/sfx/${id}.webm`, `/audio/sfx/${id}.mp3`],
  volume,
  loop: false,
  supportsDynamicPitch,
  lufsTarget: -10,
});

export const AUDIO_MANIFEST: AudioManifest = {
  useSynthFallback: false,
  bgm: {
    bgm_title: makeBgm('bgm_title', 'bgm_title', 0.5),
    bgm_shop_day: makeBgm('bgm_shop_day', 'bgm_shop_day', 0.5),
    bgm_fever_shaker: makeBgm('bgm_fever_shaker', 'bgm_fever_shaker', 0.65),
    bgm_boss_day7: makeBgm('bgm_boss_day7', 'bgm_boss_day7', 0.6),
    bgm_night_endless: makeBgm('bgm_night_endless', 'bgm_night_endless', 0.52),
    bgm_gacha: makeBgm('bgm_gacha', 'bgm_gacha', 0.55),
  },
  sfx: {
    sfx_shutter_open: makeSfx('sfx_shutter_open'),
    sfx_ui_click: makeSfx('sfx_ui_click'),
    sfx_item_pickup: makeSfx('sfx_item_pickup'),
    sfx_item_drop: makeSfx('sfx_item_drop'),
    sfx_merge_pop: makeSfx('sfx_merge_pop', true),
    sfx_joker_trigger: makeSfx('sfx_joker_trigger', true),
    sfx_dark_recipe: makeSfx('sfx_dark_recipe'),
    sfx_web_break: makeSfx('sfx_web_break'),
    sfx_ice_crack: makeSfx('sfx_ice_crack'),
    sfx_thunder_zap: makeSfx('sfx_thunder_zap'),
    sfx_shaker_shake: makeSfx('sfx_shaker_shake', true),
    sfx_store_chime: makeSfx('sfx_store_chime'),
    sfx_sword_whoosh: makeSfx('sfx_sword_whoosh'),
    sfx_coin_cascade: makeSfx('sfx_coin_cascade'),
    sfx_char_pop: makeSfx('sfx_char_pop'),
    sfx_char_gasp: makeSfx('sfx_char_gasp'),
    sfx_char_petrify: makeSfx('sfx_char_petrify'),
    sfx_char_meow: makeSfx('sfx_char_meow'),
    sfx_gacha_crank: makeSfx('sfx_gacha_crank'),
    sfx_gacha_ssr: makeSfx('sfx_gacha_ssr'),
  },
};
