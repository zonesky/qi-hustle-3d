#!/usr/bin/env npx tsx
/**
 * Deterministic Structured Prompt Compiler for Live-3D LoRA + FLUX.1-Kontext-dev
 * Paper-Doll Art Pipeline.
 *
 * Usage:
 *   npx tsx tools/comfy/prompt_compiler.ts --self-test
 */

import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

export type CraftCategory =
  | 'character_standee'
  | 'character_expression'
  | 'character_outfit'
  | 'cosmetic_prop'
  | 'board_token'
  | 'scene_bg'
  | 'tile_texture';

export type PrimaryMaterial =
  | 'wool_felt'
  | 'corrugated_cardboard'
  | 'kraft_cardstock'
  | 'painted_wood'
  | 'mixed_craft';

export interface Live3dPromptSpec {
  category: CraftCategory;
  primaryMaterial?: PrimaryMaterial;
  subject: string;
  slot?: string;
}

const MATERIAL_HINT: Record<PrimaryMaterial, string> = {
  wool_felt: 'smooth matte vinyl-and-felt tactile finish',
  corrugated_cardboard: 'clean layered craft-board and matte stylized finish',
  kraft_cardstock: 'crisp layered matte cardstock and stylized 3D finish',
  painted_wood: 'smooth hand-painted matte wood and stylized 3D finish',
  mixed_craft: 'tactile stylized 3D matte miniature finish with crisp clean edges',
};

const TACK_SHARP_CUTOUT_SUFFIX =
  'tack-sharp focus from head to toe, clean soft studio lighting, isolated centered on a solid flat #F2EFE9 warm cream backdrop with generous margin, strictly no text, no letters, no Chinese characters, no watermark, no floating clouds, no floating sparkles, no detached pieces, no pure black #000000';

const TACK_SHARP_SCENE_SUFFIX =
  'tack-sharp focus across the entire frame, clean soft studio lighting, rich layered depth, strictly no text, no letters, no Chinese characters, no watermark, no pure black #000000';

export function compileLive3dPrompt(spec: Live3dPromptSpec): string {
  const lead =
    spec.category === 'character_standee' ||
    spec.category === 'character_expression' ||
    spec.category === 'character_outfit'
      ? '3D cartoon stylized game character figurine'
      : spec.category === 'scene_bg'
        ? '3D cartoon stylized miniature tabletop diorama scene'
        : spec.category === 'tile_texture'
          ? 'flat top-down 3D stylized game texture tile'
          : spec.slot === 'pet_follower'
            ? '3D cartoon stylized cute game companion creature'
            : '3D stylized matte-vinyl game object icon, smooth clay-and-enamel 3D product render, crisp clean studio silhouette';

  const parts: string[] = [lead];
  if (spec.primaryMaterial) {
    parts.push(MATERIAL_HINT[spec.primaryMaterial]);
  }
  parts.push(spec.subject.trim());

  if (spec.category === 'character_standee') {
    parts.push(
      'front-facing standing 2.5-head chibi proportions, expressive large anime-inspired eyes, empty hands relaxed at sides, full-body silhouette with generous top headroom'
    );
  } else if (spec.category === 'cosmetic_prop') {
    if (spec.slot === 'mount') {
      parts.push(
        'viewed flat horizontally left-to-right from front-top 3/4 angle like a clean sturdy platform, completely empty top surface with zero rider, zero person, and zero feet'
      );
    } else if (spec.slot === 'held_prop') {
      parts.push('standalone handheld game prop object isolated alone');
    } else if (spec.slot === 'aura_back') {
      parts.push('single cohesive connected hollow circular halo ring frame with completely empty open center');
    } else if (spec.slot === 'pet_follower') {
      parts.push('cute stylized 3D chibi companion creature with expressive eyes');
    } else if (spec.slot === 'headgear') {
      parts.push('standalone wearable headpiece prop isolated alone');
    } else if (spec.slot === 'face_acc') {
      parts.push('standalone flat wearable face patch accessory prop isolated alone');
    }
  }

  if (spec.category === 'scene_bg' || spec.category === 'tile_texture') {
    parts.push(TACK_SHARP_SCENE_SUFFIX);
  } else {
    parts.push(TACK_SHARP_CUTOUT_SUFFIX);
  }

  return parts.join(', ');
}

export function compileKontextCastPrompt(subject: string): string {
  return `Keep the exact same 3D cartoon figurine art style, identical 2.5-head chibi proportions, identical studio lighting, and identical solid warm cream background. Completely remove the girl's brown twin side hair buns, green leaf sprout clip, and green apron dress; transform this girl figurine into ${subject.trim()}. Crisp sharp focus from head to toe, no text.`;
}

export function compileKontextExpressionPrompt(subject: string): string {
  return `Keep the exact same 3D cartoon figurine, hair, clothing, pose, lighting, and solid cream background completely unchanged. Change ONLY the facial expression to ${subject.trim()}.`;
}

export function compileKontextOutfitPrompt(subject: string): string {
  return `Keep the exact same 3D cartoon figurine's head, face, eyes, hair, pose, hands, shoes, lighting, and solid cream background completely unchanged. Change ONLY the outfit into ${subject.trim()}.`;
}

export function compileKontextWearPrompt(subject: string, slot: 'headgear' | 'face_acc'): string {
  if (slot === 'headgear') {
    return `Keep the exact same 3D cartoon figurine's face, eyes, expression, body, pose, outfit, lighting, and solid warm cream background completely unchanged. Put ${subject.trim()} cleanly onto the top of the figurine's head so it fits naturally in 3D. Crisp sharp focus, no text.`;
  }
  return `Keep the exact same 3D cartoon figurine's head, hair, body, pose, outfit, lighting, and solid warm cream background completely unchanged. Put ${subject.trim()} cleanly onto the figurine's face so it fits naturally in 3D. Crisp sharp focus, no text.`;
}

export function compileKontextIsolatePrompt(subject: string): string {
  return `Remove the character figurine completely—no head, no hair, no face, no ears, no skin, no body, no shadow of the figurine—leaving ONLY the 3D-curved ${subject.trim()} floating alone in the exact same position and angle on a solid flat #F2EFE9 warm cream background. Crisp sharp focus, no text.`;
}

const FORBIDDEN_TERMS = [
  'yoshi',
  'nintendo',
  'shallow depth of field',
  'macro',
  'paper cutout style',
] as const;

export function assertNoForbiddenTerms(prompt: string, label: string): void {
  const lower = prompt.toLowerCase();
  for (const term of FORBIDDEN_TERMS) {
    if (lower.includes(term)) {
      throw new Error(`Forbidden term "${term}" leaked in ${label}: ${prompt}`);
    }
  }
}

function runSelfTest(): void {
  const live3dCases: Array<{ label: string; spec: Live3dPromptSpec; mustInclude: string }> = [
    {
      label: 'character_standee',
      spec: {
        category: 'character_standee',
        primaryMaterial: 'mixed_craft',
        subject: 'Bobo cheerful Taiwanese tea shop girl',
      },
      mustInclude: '3D cartoon stylized game character figurine',
    },
    {
      label: 'cosmetic_prop/mount',
      spec: {
        category: 'cosmetic_prop',
        slot: 'mount',
        primaryMaterial: 'painted_wood',
        subject: 'blue-and-white Taiwanese slipper flying board',
      },
      mustInclude: 'viewed flat horizontally left-to-right from front-top 3/4 angle like a clean sturdy platform, completely empty top surface with zero rider, zero person, and zero feet',
    },
    {
      label: 'cosmetic_prop/held_prop',
      spec: {
        category: 'cosmetic_prop',
        slot: 'held_prop',
        primaryMaterial: 'corrugated_cardboard',
        subject: 'miniature wooden chicken bento box',
      },
      mustInclude: '3D stylized matte-vinyl game object icon',
    },
    {
      label: 'cosmetic_prop/pet_follower',
      spec: {
        category: 'cosmetic_prop',
        slot: 'pet_follower',
        primaryMaterial: 'wool_felt',
        subject: 'chubby calico lucky cat',
      },
      mustInclude: '3D cartoon stylized cute game companion creature',
    },
    {
      label: 'board_token',
      spec: {
        category: 'board_token',
        primaryMaterial: 'mixed_craft',
        subject: 'honey oolong boba tea cup',
      },
      mustInclude: '#F2EFE9',
    },
    {
      label: 'scene_bg',
      spec: {
        category: 'scene_bg',
        primaryMaterial: 'corrugated_cardboard',
        subject: 'night-market tea stall counter diorama',
      },
      mustInclude: '3D cartoon stylized miniature tabletop diorama scene',
    },
    {
      label: 'tile_texture',
      spec: {
        category: 'tile_texture',
        primaryMaterial: 'kraft_cardstock',
        subject: 'warm woven bamboo mat surface',
      },
      mustInclude: 'flat top-down 3D stylized game texture tile',
    },
  ];

  for (const c of live3dCases) {
    const out = compileLive3dPrompt(c.spec);
    assertNoForbiddenTerms(out, `live3d:${c.label}`);
    if (!out.includes(c.mustInclude)) {
      throw new Error(`Missing expected phrase "${c.mustInclude}" in live3d:${c.label}`);
    }
  }

  const kontextChecks: Array<[string, string, string]> = [
    ['kontext_cast', compileKontextCastPrompt('Ahong tired Taiwanese delivery guy'), 'transform this girl figurine into Ahong tired Taiwanese delivery guy'],
    ['kontext_expression', compileKontextExpressionPrompt('sparkling starry eyes excited over tips'), 'Change ONLY the facial expression to sparkling starry eyes excited over tips'],
    ['kontext_outfit', compileKontextOutfitPrompt('green convenience store work apron'), 'Change ONLY the outfit into green convenience store work apron'],
    ['kontext_wear_headgear', compileKontextWearPrompt('green sprout plush hood', 'headgear'), "onto the top of the figurine's head"],
    ['kontext_wear_face_acc', compileKontextWearPrompt('black sunglasses', 'face_acc'), "onto the figurine's face"],
    ['kontext_isolate', compileKontextIsolatePrompt('green sprout plush hood'), 'leaving ONLY the 3D-curved green sprout plush hood'],
  ];

  for (const [label, out, mustInclude] of kontextChecks) {
    assertNoForbiddenTerms(out, label);
    if (!out.includes(mustInclude)) {
      throw new Error(`Missing expected phrase "${mustInclude}" in ${label}`);
    }
  }

  console.log(
    `prompt_compiler.ts self-test PASSED (${live3dCases.length} Live-3D specs + ${kontextChecks.length} Kontext builders verified, 0 forbidden terms).`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.includes('--self-test')) {
    runSelfTest();
  } else {
    console.log('Usage: npx tsx tools/comfy/prompt_compiler.ts --self-test');
  }
}
