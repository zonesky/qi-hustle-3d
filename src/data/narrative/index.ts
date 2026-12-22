import type {
  CharacterCard,
  LoreClue,
  StoryChapter,
  StoryEpisode,
  WorldviewRules,
} from '../../types/narrative';
import worldviewRulesJson from './worldview_rules.json';
import charactersJson from './characters.json';
import loreCluesJson from './lore_clues.json';
import chaptersJson from './chapters.json';
import day01Json from './episodes/day_01.json';
import day02Json from './episodes/day_02.json';
import day03Json from './episodes/day_03.json';
import day04Json from './episodes/day_04.json';
import day05Json from './episodes/day_05.json';
import day06Json from './episodes/day_06.json';
import day07Json from './episodes/day_07.json';
import businessCh1Json from './episodes/business_ch1.json';
import businessCh2Json from './episodes/business_ch2.json';
import businessCh3Json from './episodes/business_ch3.json';
import businessCh4Json from './episodes/business_ch4.json';
import weekendGossipJson from './episodes/weekend_gossip.json';
import weekendChaptersJson from './episodes/weekend_chapters.json';

export const WORLDVIEW_RULES = worldviewRulesJson as WorldviewRules;
export const CHARACTERS = charactersJson as CharacterCard[];
export const LORE_CLUES = loreCluesJson as LoreClue[];
export const CHAPTERS = chaptersJson as StoryChapter[];

export const BUSINESS_DAY_EPISODES: StoryEpisode[] = [
  ...(day01Json as StoryEpisode[]),
  ...(day02Json as StoryEpisode[]),
  ...(day03Json as StoryEpisode[]),
  ...(day04Json as StoryEpisode[]),
  ...(day05Json as StoryEpisode[]),
  ...(day06Json as StoryEpisode[]),
  ...(day07Json as StoryEpisode[]),
  ...(businessCh1Json as StoryEpisode[]),
  ...(businessCh2Json as StoryEpisode[]),
  ...(businessCh3Json as StoryEpisode[]),
  ...(businessCh4Json as StoryEpisode[]),
].sort((a, b) => {
  const dayDiff = (a.businessDay ?? a.triggerCondition.day ?? 0) - (b.businessDay ?? b.triggerCondition.day ?? 0);
  if (dayDiff !== 0) return dayDiff;
  const slotRank = (ep: StoryEpisode) => ((ep.slot ?? (ep.category === 'stage_clear' ? 'clear' : 'intro')) === 'intro' ? 0 : 1);
  return slotRank(a) - slotRank(b);
});

export const WEEKEND_CHAPTER_EPISODES: StoryEpisode[] = [
  ...(weekendChaptersJson as StoryEpisode[]),
];

export const EPISODES: StoryEpisode[] = [
  ...BUSINESS_DAY_EPISODES,
  ...(weekendGossipJson as StoryEpisode[]),
  ...WEEKEND_CHAPTER_EPISODES,
];

export const CHARACTERS_BY_ID: Record<string, CharacterCard> = Object.fromEntries(
  CHARACTERS.map((c) => [c.id, c])
);

export const LORE_CLUES_BY_ID: Record<string, LoreClue> = Object.fromEntries(
  LORE_CLUES.map((c) => [c.id, c])
);

export const CHAPTERS_BY_ID: Record<string, StoryChapter> = Object.fromEntries(
  CHAPTERS.map((c) => [c.id, c])
);

export const EPISODES_BY_ID: Record<string, StoryEpisode> = Object.fromEntries(
  EPISODES.map((e) => [e.id, e])
);
