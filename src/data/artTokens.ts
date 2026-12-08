import artTokensRaw from './art_tokens.json';

export type ArtCategory = keyof typeof artTokensRaw.categoryFraming;

export const ART_TOKENS = artTokensRaw;

/**
 * Assemble a cohesive, style-locked prompt for $0 image generation (gemini-image MCP).
 * Combines subject, category framing on flat #FF00FF magenta key, and pinned style prefix.
 */
export function buildAssetPrompt(subject: string, category: ArtCategory): string {
  const framing = ART_TOKENS.categoryFraming[category];
  return [
    subject.trim(),
    framing,
    ART_TOKENS.stylePrefix,
    `Avoid: ${ART_TOKENS.negativePrompt}`,
  ].join('. ');
}
