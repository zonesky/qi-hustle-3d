import type { DifficultyBand } from '../types/season';
import type { LeaderboardRewardDef } from '../types/leaderboard';

export const LEADERBOARD_BAND_PLAQUES: Record<
  DifficultyBand,
  {
    readonly plaqueName: string;
    readonly tierHint: string;
    readonly subtitle: string;
    readonly accentHex: string;
    readonly bgHex: string;
  }
> = {
  novice: {
    plaqueName: '學徒榜',
    tierHint: '1–2 階',
    subtitle: '剛進茶舖先練手，學徒也能拼頭名！',
    accentHex: '#4E8A56',
    bgHex: '#E9F5E3',
  },
  normal: {
    plaqueName: '夥計榜',
    tierHint: '3–5 階',
    subtitle: '巷口主力茶飲戰場，翻桌率見真章。',
    accentHex: '#B86A1E',
    bgHex: '#FFF0D1',
  },
  expert: {
    plaqueName: '掌櫃榜',
    tierHint: '6–8 階',
    subtitle: '高端內門大考驗，老練掌櫃才扛得住。',
    accentHex: '#A63A32',
    bgHex: '#FDE6DF',
  },
};

export const LEADERBOARD_WORLDVIEW_COPY = {
  boardTitle: '宗門打工檢定榜',
  boardSubtitle: '巷口木頭公告欄・各檔分榜不跨比',
  defaultDisplayName: '波波的茶舖',
  honestLocalNotice: '街坊榜（電腦對手）・真人榜籌備中',
  taipeiTimezoneNotice: '以台北時間結算（每月 1 日 00:00 換季）',
  npcTag: '街坊',
  selfCordTag: '紅繩標記',
  clockRollbackNotice: '時鐘好像怪怪的，名次先照目前紀錄算喔！',
  monthlySettleBadge: '街坊榜結算',
  monthlySettleTitle: '上月檢定榜結算紙籤',
  weekendCupReservedNotice: '週末競速盃榜預留位：下週六公休活動開榜！',
  noClaimsYet: '尚無歷季結算紀錄，打滿 3 局就能收下紀念紙籤喔！',
  resetWarningNote: '清除存檔會連同檢定榜稱號、邊框與歷季紀錄一起清空。',
} as const;

export interface LeaderboardNpcSeed {
  readonly id: string;
  readonly displayName: string;
  readonly subtitle: string;
  readonly titleId: string | null;
}

/**
 * 30 neighborhood NPCs grounded in the tea-shop xianxia worldview (§4.3 & §8.4).
 * Pronouns locked: 波波/旦旦/米米 = 她, 阿宏/丹尼 = 他.
 */
export const LEADERBOARD_NPC_ROSTER: readonly LeaderboardNpcSeed[] = [
  { id: 'dandan', displayName: '旦旦的靈石黑卡', subtitle: '她邊喝仙奶邊停違規飛劍', titleId: null },
  { id: 'mimi', displayName: '米米保溫杯特調', subtitle: '她偷偷加了五十八度高粱', titleId: null },
  { id: 'danny', displayName: '丹尼與橘座靈貓', subtitle: '他幫貓主子跑腿買靈茶', titleId: null },
  { id: 'aming', displayName: '飛劍外送員阿明', subtitle: '今天又在巷口吃紅單', titleId: null },
  { id: 'xiaofang', displayName: '煉氣三層小芳', subtitle: '立志今年還清靈石學貸', titleId: null },
  { id: 'teauncle', displayName: '夜市炒茶伯', subtitle: '鐵鍋炒茶三十年不翻車', titleId: null },
  { id: 'chen', displayName: '學貸苦主小陳', subtitle: '打三份工只為繳洞府房租', titleId: null },
  { id: 'swordwig', displayName: '劍仙假髮專賣', subtitle: '飛太快髮片常吹進茶舖', titleId: null },
  { id: 'pillchain', displayName: '連鎖丹藥行店長', subtitle: '整天來偷學波波的配方', titleId: null },
  { id: 'intern99', displayName: '無薪發電實習生', subtitle: '聽說飛升其實是去加班', titleId: null },
  { id: 'boba_cat', displayName: '巷尾啃珍珠虎斑', subtitle: '只喝微糖去冰靈珠奶', titleId: null },
  { id: 'shaker_liu', displayName: '鐵臂雪克手阿劉', subtitle: '搖茶搖出築基期臂力', titleId: null },
  { id: 'talisman_wu', displayName: '符咒貼紙攤吳姊', subtitle: '一張防加班符賣十靈石', titleId: null },
  { id: 'bento_lin', displayName: '特大雞腿便當林', subtitle: '阿宏最常光顧的便當攤', titleId: null },
  { id: 'ice_gou', displayName: '碎冰陣法師阿狗', subtitle: '夏天靠結冰茶磚賺外快', titleId: null },
  { id: 'mop_sister', displayName: '外門掃地阿珠', subtitle: '掃把比飛劍還穩的傳說', titleId: null },
  { id: 'rent_boss', displayName: '洞府包租公老周', subtitle: '月初準時來收房租兼買茶', titleId: null },
  { id: 'herb_mei', displayName: '仙草凍小梅', subtitle: '每天現煮三桶烏龍靈草', titleId: null },
  { id: 'thunder_kai', displayName: '渡劫打折王阿凱', subtitle: '雷劈過兩次還是照常打卡', titleId: null },
  { id: 'oven_hua', displayName: '炭烤丹爐阿華', subtitle: '常把仙丹烤成焦糖布丁', titleId: null },
  { id: 'night_qiu', displayName: '大夜班煉丹小邱', subtitle: '靠渡劫快樂水撐過凌晨', titleId: null },
  { id: 'cat_tea', displayName: '靈貓咖啡廳阿哲', subtitle: '隔壁巷子來切磋翻桌率', titleId: null },
  { id: 'slipper_go', displayName: '藍白拖御劍客', subtitle: '穿拖鞋也能衝進前十名', titleId: null },
  { id: 'voucher_yi', displayName: '折價券達人小怡', subtitle: '算優惠比算陣法還精明', titleId: null },
  { id: 'stew_da', displayName: '靈米滷味攤大雄', subtitle: '宵夜場茶舖最佳鄰居', titleId: null },
  { id: 'cloud_pei', displayName: '雲端打卡小佩', subtitle: '遠端打工也要喝靈珠奶', titleId: null },
  { id: 'forge_tie', displayName: '夜市打鐵師老鐵', subtitle: '親手鍛造不鏽鋼雪克杯', titleId: null },
  { id: 'book_wen', displayName: '考照補習班阿文', subtitle: '連考五次檢定終於快過關', titleId: null },
  { id: 'jade_yun', displayName: '玉簡八卦小芸', subtitle: '掌握整條街的飛升黑幕', titleId: null },
  { id: 'tea_bao', displayName: '茶渣回收哥阿寶', subtitle: '廢物利用也能變靈石', titleId: null },
];

export const LEADERBOARD_REWARDS: readonly LeaderboardRewardDef[] = [
  // ===== Novice (學徒榜) =====
  {
    id: 'lb_title_novice_top1',
    kind: 'title',
    name: '巷口學徒翻桌王',
    band: 'novice',
    tierId: 'top1',
    description: '學徒榜魁首稱號：新手也能搖出整條街最快的茶！',
    accentHex: '#C98A1C',
    bgHex: '#FFF2C2',
  },
  {
    id: 'lb_frame_novice_gold',
    kind: 'frame',
    name: '學徒金木牌邊框',
    band: 'novice',
    tierId: 'top1',
    description: '學徒榜魁首專屬金框，貼在公告欄閃閃發亮。',
    accentHex: '#D49A2A',
    bgHex: '#FFF6D6',
  },
  {
    id: 'lb_headgear_novice_crown',
    kind: 'cosmetic',
    name: '學徒金葉小紙冠',
    band: 'novice',
    tierId: 'top1',
    description: '波波親手摺的學徒榜魁首金葉紙冠，零戰力純耍帥。',
    accentHex: '#D49A2A',
    bgHex: '#FFF6D6',
    cosmeticItemId: 'lb_headgear_novice_crown',
  },
  {
    id: 'lb_title_novice_top3',
    kind: 'title',
    name: '學徒檢定優等生',
    band: 'novice',
    tierId: 'top3',
    description: '學徒榜前三稱號：學貸還清有望，先加一顆滷蛋。',
    accentHex: '#7E8E9E',
    bgHex: '#EEF3F7',
  },
  {
    id: 'lb_frame_novice_silver',
    kind: 'frame',
    name: '學徒銀紙籤邊框',
    band: 'novice',
    tierId: 'top3',
    description: '學徒榜前三銀色邊框，簡潔又耐看。',
    accentHex: '#8494A5',
    bgHex: '#F1F5F8',
  },
  {
    id: 'lb_title_novice_top10',
    kind: 'title',
    name: '靈茶舖勤奮學徒',
    band: 'novice',
    tierId: 'top10pct',
    description: '學徒榜前 10% 稱號：每天準時打卡不遲到。',
    accentHex: '#B67242',
    bgHex: '#F9ECE2',
  },
  {
    id: 'lb_frame_novice_bronze',
    kind: 'frame',
    name: '學徒銅印紙籤框',
    band: 'novice',
    tierId: 'top10pct',
    description: '學徒榜前 10% 暖銅邊框，散發淡淡焙茶香。',
    accentHex: '#B67242',
    bgHex: '#F9ECE2',
  },
  {
    id: 'lb_prop_novice_shaker',
    kind: 'cosmetic',
    name: '學徒紀念竹雪克杯',
    band: 'novice',
    tierId: 'top30pct',
    description: '學徒榜前 30% 手持紀念小物，搖起來啪嗒作響。',
    accentHex: '#5B8C5A',
    bgHex: '#EBF5E8',
    cosmeticItemId: 'lb_prop_novice_shaker',
  },
  {
    id: 'lb_slip_novice_memorial',
    kind: 'slip',
    name: '學徒榜當季紀念紙籤',
    band: 'novice',
    tierId: 'participation',
    description: '收藏於榮譽牆，記錄本月在學徒榜揮汗打工的足跡。',
    accentHex: '#8C5E35',
    bgHex: '#F5E6D3',
  },

  // ===== Normal (夥計榜) =====
  {
    id: 'lb_title_normal_top1',
    kind: 'title',
    name: '巷口翻桌王',
    band: 'normal',
    tierId: 'top1',
    description: '夥計榜魁首稱號：這條街的靈珠仙奶都歸她管！',
    accentHex: '#C98A1C',
    bgHex: '#FFF2C2',
  },
  {
    id: 'lb_frame_normal_gold',
    kind: 'frame',
    name: '夥計金箔榜單框',
    band: 'normal',
    tierId: 'top1',
    description: '夥計榜魁首金框，貼上公告欄連旦旦都回頭看。',
    accentHex: '#D49A2A',
    bgHex: '#FFF6D6',
  },
  {
    id: 'lb_headgear_normal_crown',
    kind: 'cosmetic',
    name: '翻桌王金紙冠',
    band: 'normal',
    tierId: 'top1',
    description: '夥計榜魁首限定頭飾，據說戴著點單不會排錯。',
    accentHex: '#D49A2A',
    bgHex: '#FFF6D6',
    cosmeticItemId: 'lb_headgear_normal_crown',
  },
  {
    id: 'lb_title_normal_top3',
    kind: 'title',
    name: '宗門檢定優等生',
    band: 'normal',
    tierId: 'top3',
    description: '夥計榜前三稱號：拒絕上界無薪發電，先賺茶錢！',
    accentHex: '#7E8E9E',
    bgHex: '#EEF3F7',
  },
  {
    id: 'lb_frame_normal_silver',
    kind: 'frame',
    name: '夥計銀邊紙籤框',
    band: 'normal',
    tierId: 'top3',
    description: '夥計榜前三專屬銀框，穩重又有排面。',
    accentHex: '#8494A5',
    bgHex: '#F1F5F8',
  },
  {
    id: 'lb_title_normal_top10',
    kind: 'title',
    name: '靈茶舖常客',
    band: 'normal',
    tierId: 'top10pct',
    description: '夥計榜前 10% 稱號：點單還沒開口她就知甜度。',
    accentHex: '#B67242',
    bgHex: '#F9ECE2',
  },
  {
    id: 'lb_frame_normal_bronze',
    kind: 'frame',
    name: '夥計銅紋紙籤框',
    band: 'normal',
    tierId: 'top10pct',
    description: '夥計榜前 10% 銅邊框，蓋有茶舖紅印章。',
    accentHex: '#B67242',
    bgHex: '#F9ECE2',
  },
  {
    id: 'lb_prop_normal_shaker',
    kind: 'cosmetic',
    name: '夥計紅繩雪克杯',
    band: 'normal',
    tierId: 'top30pct',
    description: '夥計榜前 30% 紀念手持，紅繩綁著防手滑。',
    accentHex: '#B86A1E',
    bgHex: '#FFF0D1',
    cosmeticItemId: 'lb_prop_normal_shaker',
  },
  {
    id: 'lb_slip_normal_memorial',
    kind: 'slip',
    name: '夥計榜當季紀念紙籤',
    band: 'normal',
    tierId: 'participation',
    description: '收藏於榮譽牆，證明本月在巷口穩穩扛住尖峰客潮。',
    accentHex: '#8C5E35',
    bgHex: '#F5E6D3',
  },

  // ===== Expert (掌櫃榜・高端榮譽款) =====
  {
    id: 'lb_title_expert_top1',
    kind: 'title',
    name: '高端・巷口大掌櫃',
    band: 'expert',
    tierId: 'top1',
    description: '掌櫃榜魁首稱號：高端檔扛把子，學貸一口氣清零！',
    accentHex: '#B83A2A',
    bgHex: '#FDE6DF',
  },
  {
    id: 'lb_frame_expert_gold',
    kind: 'frame',
    name: '高端・鎏金朱印框',
    band: 'expert',
    tierId: 'top1',
    description: '高端掌櫃榜魁首鎏金框，印著「高端」朱紅方印。',
    accentHex: '#C98A1C',
    bgHex: '#FFF0C2',
  },
  {
    id: 'lb_headgear_expert_crown',
    kind: 'cosmetic',
    name: '高端・掌櫃金紋冠',
    band: 'expert',
    tierId: 'top1',
    description: '高端掌櫃榜魁首限定頭飾，戴上去整條街自動讓路。',
    accentHex: '#B83A2A',
    bgHex: '#FDE6DF',
    cosmeticItemId: 'lb_headgear_expert_crown',
  },
  {
    id: 'lb_title_expert_top3',
    kind: 'title',
    name: '高端・檢定金牌手',
    band: 'expert',
    tierId: 'top3',
    description: '掌櫃榜前三稱號：高端冰火交加也照樣準時出餐。',
    accentHex: '#7E8E9E',
    bgHex: '#EEF3F7',
  },
  {
    id: 'lb_frame_expert_silver',
    kind: 'frame',
    name: '高端・玄銀印記框',
    band: 'expert',
    tierId: 'top3',
    description: '高端掌櫃榜前三玄銀框，低調卻藏不住老練氣場。',
    accentHex: '#6F8094',
    bgHex: '#EBF0F5',
  },
  {
    id: 'lb_title_expert_top10',
    kind: 'title',
    name: '高端・內門老掌櫃',
    band: 'expert',
    tierId: 'top10pct',
    description: '掌櫃榜前 10% 稱號：看穿飛升實習黑幕的狠角色。',
    accentHex: '#A65D37',
    bgHex: '#F7E7DC',
  },
  {
    id: 'lb_frame_expert_bronze',
    kind: 'frame',
    name: '高端・古銅朱印框',
    band: 'expert',
    tierId: 'top10pct',
    description: '高端掌櫃榜前 10% 古銅框，刻有高端檢定印記。',
    accentHex: '#A65D37',
    bgHex: '#F7E7DC',
  },
  {
    id: 'lb_prop_expert_shaker',
    kind: 'cosmetic',
    name: '高端・玄鐵雪克杯',
    band: 'expert',
    tierId: 'top30pct',
    description: '高端掌櫃榜前 30% 紀念手持，冰塊搖十次都不化。',
    accentHex: '#A63A32',
    bgHex: '#FDE6DF',
    cosmeticItemId: 'lb_prop_expert_shaker',
  },
  {
    id: 'lb_slip_expert_memorial',
    kind: 'slip',
    name: '高端・掌櫃榜紀念紙籤',
    band: 'expert',
    tierId: 'participation',
    description: '收藏於榮譽牆，記下本月勇闖高端檔的硬派戰績。',
    accentHex: '#8C522B',
    bgHex: '#F5E6D3',
  },
];

export const LEADERBOARD_REWARDS_BY_ID: Record<string, LeaderboardRewardDef> = Object.fromEntries(
  LEADERBOARD_REWARDS.map((r) => [r.id, r])
);

export function getLeaderboardRewardDef(id: string | null | undefined): LeaderboardRewardDef | null {
  if (!id) return null;
  return LEADERBOARD_REWARDS_BY_ID[id] ?? null;
}
