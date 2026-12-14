import type { CpuSkillProfile, DifficultyBand, RaceTitleRank } from '../types/race';
import { RACE_TUNING } from './tuning';

export interface CpuDialogueSet {
  opening: readonly string[];
  leading: readonly string[];
  trailing: readonly string[];
  stalled: readonly string[];
  win: readonly string[];
  lose: readonly string[];
}

export const CPU_SKILL_PROFILES: readonly CpuSkillProfile[] = [
  // Novice tutorial opponents (bobo & ahong)
  {
    id: 'bobo_novice',
    characterId: 'bobo',
    band: 'novice',
    ...RACE_TUNING.cpuProfiles.bobo_novice,
    preferredLicenseIds: ['license_shaker', 'license_operator', 'license_tidy'],
    personalityTag: '軟萌陪練型',
  },
  {
    id: 'ahong_novice',
    characterId: 'ahong',
    band: 'novice',
    ...RACE_TUNING.cpuProfiles.ahong_novice,
    preferredLicenseIds: ['license_capital', 'license_emptytable', 'license_tidy'],
    personalityTag: '社畜陪練型',
  },
  // Mimi: front-loaded burst (curveExponent < 1)
  {
    id: 'mimi_novice',
    characterId: 'mimi',
    band: 'novice',
    ...RACE_TUNING.cpuProfiles.mimi_novice,
    preferredLicenseIds: ['license_frenzy', 'license_blackmarket', 'license_special'],
    personalityTag: '前段衝刺型',
  },
  {
    id: 'mimi_normal',
    characterId: 'mimi',
    band: 'normal',
    ...RACE_TUNING.cpuProfiles.mimi_normal,
    preferredLicenseIds: ['license_frenzy', 'license_blackmarket', 'license_special'],
    personalityTag: '前段衝刺型',
  },
  {
    id: 'mimi_expert',
    characterId: 'mimi',
    band: 'expert',
    ...RACE_TUNING.cpuProfiles.mimi_expert,
    preferredLicenseIds: ['license_frenzy', 'license_blackmarket', 'license_special'],
    personalityTag: '前段衝刺型',
  },
  // Danny: steady pace (curveExponent ~ 1)
  {
    id: 'danny_novice',
    characterId: 'danny',
    band: 'novice',
    ...RACE_TUNING.cpuProfiles.danny_novice,
    preferredLicenseIds: ['license_shaker', 'license_operator', 'license_terrain'],
    personalityTag: '穩健均速型',
  },
  {
    id: 'danny_normal',
    characterId: 'danny',
    band: 'normal',
    ...RACE_TUNING.cpuProfiles.danny_normal,
    preferredLicenseIds: ['license_shaker', 'license_operator', 'license_terrain'],
    personalityTag: '穩健均速型',
  },
  {
    id: 'danny_expert',
    characterId: 'danny',
    band: 'expert',
    ...RACE_TUNING.cpuProfiles.danny_expert,
    preferredLicenseIds: ['license_shaker', 'license_operator', 'license_terrain'],
    personalityTag: '穩健均速型',
  },
  // Dandan: late-game burst (curveExponent > 1)
  {
    id: 'dandan_novice',
    characterId: 'dandan',
    band: 'novice',
    ...RACE_TUNING.cpuProfiles.dandan_novice,
    preferredLicenseIds: ['license_capital', 'license_bounty', 'license_skip'],
    personalityTag: '後段爆發型',
  },
  {
    id: 'dandan_normal',
    characterId: 'dandan',
    band: 'normal',
    ...RACE_TUNING.cpuProfiles.dandan_normal,
    preferredLicenseIds: ['license_capital', 'license_bounty', 'license_skip'],
    personalityTag: '後段爆發型',
  },
  {
    id: 'dandan_expert',
    characterId: 'dandan',
    band: 'expert',
    ...RACE_TUNING.cpuProfiles.dandan_expert,
    preferredLicenseIds: ['license_capital', 'license_bounty', 'license_skip'],
    personalityTag: '後段爆發型',
  },
];

export const CPU_PROFILES_BY_ID: Record<string, CpuSkillProfile> = Object.fromEntries(
  CPU_SKILL_PROFILES.map((p) => [p.id, p])
);

export const CPU_CHARACTER_NAMES: Record<string, { name: string; pronoun: '她' | '他' }> = {
  bobo: { name: '波波', pronoun: '她' },
  ahong: { name: '阿宏', pronoun: '他' },
  dandan: { name: '旦旦', pronoun: '她' },
  mimi: { name: '米米', pronoun: '她' },
  danny: { name: '丹尼', pronoun: '他' },
};

/**
 * Worldview-compliant dialogue lines (each strictly <= 35 chars, no classical Chinese,
 * gender-locked: bobo/dandan/mimi = 她, ahong/danny = 他).
 */
export const CPU_DIALOGUES: Record<string, CpuDialogueSet> = {
  mimi: {
    opening: [
      '保溫杯裝滿58度高粱啦！這場看她開局直接衝爆！',
      '檢定材料包一樣對吧？米米先乾一杯再搖雪克！',
    ],
    leading: [
      '哈哈領先啦！她的手速配上高粱簡直無敵！',
      '這進度條衝超快，你再發呆米米就要收工囉！',
    ],
    trailing: [
      '呃、喝太急手滑了！別看她這樣，等等就追上！',
      '保溫杯怎麼空了？米米只是中場喘口氣啦！',
    ],
    stalled: [
      ' hic...杯蓋轉不開！等她三秒先喝一口！',
      '手抖把珍珠搖飛了，米米先撿一下！',
    ],
    win: [
      '耶！米米贏啦！這場獎金剛好夠她補兩瓶高粱！',
      '開局衝刺奏效！她果然是巷口最會搖的酒鬼！',
    ],
    lose: [
      '嗚哇後繼無力！輸了這場她只好乖乖去醒酒了...',
      '算你厲害！下次米米少喝半杯再找你拚翻桌！',
    ],
  },
  danny: {
    opening: [
      '主子剛睡著，他剛好有空陪你做這場打工檢定。',
      '同批貨同張執照很公平，丹尼會穩穩照節奏搖。',
    ],
    leading: [
      '節奏抓得不錯，他這邊已經領先一小段囉。',
      '別慌，照步驟合就好，丹尼先幫你暖場。',
    ],
    trailing: [
      '哇你手速好快，他得把貓先放回肩上才行。',
      '稍微落後一點，丹尼馬上穩住呼吸追上去。',
    ],
    stalled: [
      '抱歉，主子突然踩住他手腕，動不了兩秒...',
      '靈貓在舔雪克杯蓋，丹尼先哄一下牠！',
    ],
    win: [
      '這場他先達標了！獎券換罐罐給主子加菜。',
      '承讓囉！丹尼請你喝杯無糖貓草仙奶消消氣。',
    ],
    lose: [
      '你真的太穩了！這場丹尼服氣，回去再多練手速。',
      '輸得心服口服，他先抱貓回家寫檢討報告了。',
    ],
  },
  dandan: {
    opening: [
      '聽說這場檢定有八卦看？她先慢搖暖身再超車！',
      '飛劍違停紅單剛貼完，旦旦拿這場來賺靈石！',
    ],
    leading: [
      '黑卡氣場開出來啦！她後段加速誰擋得住？',
      '不用找了，這場翻桌王的頭銜旦旦先收下囉～',
    ],
    trailing: [
      '別得意太早，她最擅長尾段開大直接翻盤！',
      '前面讓你先跑幾步，旦旦還沒拿出真本事呢！',
    ],
    stalled: [
      '哎呀飛劍水鑽掉了一顆，等她彎腰撿一下！',
      '隔壁長老剛路過，旦旦分心偷聽了兩句八卦！',
    ],
    win: [
      '後段逆轉就是爽！她請全巷子喝珍珠仙奶啦～',
      '這場贏得漂亮！旦旦順便把紅單罰金都賺回來！',
    ],
    lose: [
      '居然沒追上？她認輸啦，下次帶兩張黑卡來！',
      '手速輸你一截，旦旦先去補個妝再回來踢館！',
    ],
  },
  bobo: {
    opening: [
      '嗚哇是打工檢定！波波會跟她一起認真練習的！',
      '同批材料包準備好了，波波要開始搖茶囉！',
    ],
    leading: [
      '欸波波好像稍微快一點點？她會繼續加油的！',
      '亮晶晶的靈石好漂亮，波波搖得越來越順手！',
    ],
    trailing: [
      '嗚哇你好厲害！波波快追不上啦，手忙腳亂！',
      '茶杯疊好高要倒了，波波深呼吸慢慢合！',
    ],
    stalled: [
      '嗚哇珍珠滾到櫃台下了，波波趕快撿起來！',
      '圍裙帶子鬆掉了，等波波綁個蝴蝶結！',
    ],
    win: [
      '耶！波波居然達標了！今天可以買小點心吃！',
      '謝謝陪練，波波覺得自己離轉正又近一步了！',
    ],
    lose: [
      '你好強喔！波波輸了但學到好多合併技巧！',
      '嗚哇差一點點，下次波波一定會搖得更快！',
    ],
  },
  ahong: {
    opening: [
      '檢定早點考完就能準時下班，他先開搖了。',
      '雞腿便當快涼了，阿宏陪你速戰速決練一場！',
    ],
    leading: [
      '這進度看來今天能準時打卡，他手氣不錯嘛。',
      '照這個節奏，阿宏等下就能加一顆滷蛋了。',
    ],
    trailing: [
      '你手速也太猛，他這把老骨頭快跟不上啦！',
      '便當都要涼透了，阿宏先認命繼續努力合...',
    ],
    stalled: [
      '腰閃了一下，讓他扶著櫃台喘兩秒！',
      '便當盒蓋差點翻掉，阿宏先救他的雞腿！',
    ],
    win: [
      '喔耶達標收工！他終於能去吃熱騰騰便當了！',
      '運氣不錯先過關，阿宏先下班一步啦！',
    ],
    lose: [
      '太強了吧你！他認輸，這場學費算阿宏請客。',
      '看來你已經出師了，阿宏去旁邊扒雞腿便當囉。',
    ],
  },
};

export function getEligibleCpuProfilesForBand(band: DifficultyBand): CpuSkillProfile[] {
  return CPU_SKILL_PROFILES.filter((p) => p.band === band);
}

export function getCpuProfile(profileId: string): CpuSkillProfile | null {
  return CPU_PROFILES_BY_ID[profileId] ?? null;
}

export function getRaceTitleForRating(rating: number): RaceTitleRank {
  const titles = RACE_TUNING.ratingTitles;
  let best: RaceTitleRank = titles[0];
  for (const t of titles) {
    if (rating >= t.minRating) {
      best = t;
    }
  }
  return best;
}
