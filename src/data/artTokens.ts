import artTokensRaw from './art_tokens.json';

export type ArtCategory = keyof typeof artTokensRaw.categoryFraming;

export const ART_TOKENS = artTokensRaw;

/**
 * Assemble a cohesive, style-locked prompt aligned with docs/UI_ART_DIRECTION.md
 * and tools/comfy/style_bible.json (v3.0 Live-3D miniature diorama + washi/hinoki UI).
 * Used for Gemini Web hero visuals (1-3 assets) and sequential Nano Banana batches.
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
