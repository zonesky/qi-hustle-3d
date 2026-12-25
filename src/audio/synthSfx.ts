import type { SfxId, VoiceId } from '../types/audio';

/**
 * Web Audio API procedural SFX & character vocal-chirp synthesizer ($0 zero-asset fallback
 * + tactile micro-accents). Supports dynamic playbackRate (1.0 -> 1.6) for Balatro-style
 * harmonic combo & Joker escalation.
 */

let sharedCtx: AudioContext | null = null;

export function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    sharedCtx = new Ctx();
  }
  return sharedCtx;
}

export async function resumeAudioContext(): Promise<boolean> {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  return ctx.state === 'running';
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  playbackRate = 1.0,
  delay = 0,
): void {
  const rate = Math.max(0.5, Math.min(2.0, playbackRate));
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqStart * rate, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd * rate), now + duration);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function playNoiseBurst(
  ctx: AudioContext,
  duration: number,
  filterFreq: number,
  gainPeak: number,
  filterType: BiquadFilterType = 'bandpass',
  delay = 0,
): void {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.45));
  }

  const now = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainPeak, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
}

/**
 * Subtle harmonic combo sparkle layered on high-combo merges (combo >= 2)
 * so rising chains read tactilely even across repeated pops.
 */
export function playComboSparkleAccent(volume = 0.5, playbackRate = 1.0): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx || ctx.state !== 'running') return;
  const vol = Math.max(0, Math.min(1, volume)) * 0.16;
  if (vol <= 0.001) return;
  playTone(ctx, 880, 1320, 0.09, 'sine', vol, playbackRate, 0.02);
  playTone(ctx, 1320, 1760, 0.11, 'triangle', vol * 0.65, playbackRate, 0.055);
}

/**
 * Character-distinct expressive vocal chirp fallback (Animal Crossing / cozy diorama style)
 * used only when a voice MP3/WebM is not yet loaded or in zero-asset offline mode.
 */
export function playSynthVoiceChirp(id: VoiceId, volume = 0.75): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx || ctx.state !== 'running') return;
  const vol = Math.max(0, Math.min(1, volume)) * 0.22;
  if (vol <= 0.001) return;

  // Pitch profile per character (respects gender & personality)
  const profile: Record<string, { f1: number; f2: number; f3: number; wave: OscillatorType }> = {
    bobo: { f1: 580, f2: 760, f3: 880, wave: 'sine' },
    ahong: { f1: 230, f2: 265, f3: 215, wave: 'triangle' },
    dandan: { f1: 440, f2: 560, f3: 520, wave: 'sine' },
    mimi: { f1: 490, f2: 640, f3: 580, wave: 'triangle' },
    danny: { f1: 210, f2: 270, f3: 255, wave: 'sine' },
    sword: { f1: 255, f2: 330, f3: 290, wave: 'triangle' },
    master: { f1: 185, f2: 245, f3: 210, wave: 'sawtooth' },
    landlady: { f1: 350, f2: 470, f3: 390, wave: 'triangle' },
  };

  const key = id.split('_')[1] ?? 'bobo';
  const p = profile[key] ?? profile.bobo;
  const isPanic = id.endsWith('_panic') || id.endsWith('_rent');
  const mult = isPanic ? 1.18 : 1.0;

  playTone(ctx, p.f1 * mult, p.f2 * mult, 0.09, p.wave, vol, 1.0, 0);
  playTone(ctx, p.f2 * mult, p.f3 * mult, 0.11, p.wave, vol * 0.85, 1.0, 0.095);
}

export function playSynthSfx(
  id: SfxId,
  volume = 0.75,
  playbackRate = 1.0,
): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  const vol = Math.max(0, Math.min(1, volume)) * 0.35;
  if (vol <= 0.001) return;

  const rate = Math.max(0.85, Math.min(1.6, playbackRate));

  switch (id) {
    case 'sfx_shutter_open':
      playNoiseBurst(ctx, 0.42, 650, vol * 0.9, 'bandpass', 0);
      playTone(ctx, 180, 320, 0.35, 'sawtooth', vol * 0.35, 1.0, 0.05);
      break;
    case 'sfx_store_chime':
      // Taiwanese convenience store chime (pentatonic two-tone)
      playTone(ctx, 784, 784, 0.16, 'triangle', vol * 0.75, 1.0, 0);
      playTone(ctx, 1046.5, 1046.5, 0.28, 'triangle', vol * 0.75, 1.0, 0.14);
      break;
    case 'sfx_ui_click':
      playTone(ctx, 420, 260, 0.06, 'triangle', vol * 0.5, rate);
      break;
    case 'sfx_item_pickup':
      playTone(ctx, 360, 560, 0.08, 'sine', vol * 0.45, rate);
      break;
    case 'sfx_item_drop':
      playTone(ctx, 220, 120, 0.08, 'triangle', vol * 0.5, rate);
      break;
    case 'sfx_merge_pop':
      playTone(ctx, 340, 760, 0.14, 'sine', vol * 0.8, rate);
      playTone(ctx, 680, 1020, 0.1, 'triangle', vol * 0.35, rate, 0.04);
      break;
    case 'sfx_joker_trigger':
      playTone(ctx, 587.3, 880, 0.12, 'triangle', vol * 0.75, rate, 0);
      playTone(ctx, 880, 1174.6, 0.15, 'sine', vol * 0.65, rate, 0.06);
      break;
    case 'sfx_dark_recipe':
      playTone(ctx, 280, 140, 0.24, 'sawtooth', vol * 0.55, 1.0, 0);
      playTone(ctx, 190, 95, 0.22, 'square', vol * 0.3, 1.0, 0.08);
      break;
    case 'sfx_web_break':
      playNoiseBurst(ctx, 0.14, 1800, vol * 0.65, 'highpass');
      break;
    case 'sfx_ice_crack':
      playNoiseBurst(ctx, 0.12, 3200, vol * 0.7, 'highpass');
      playTone(ctx, 1200, 620, 0.1, 'triangle', vol * 0.4, rate);
      break;
    case 'sfx_thunder_zap':
      playNoiseBurst(ctx, 0.3, 900, vol * 0.9, 'lowpass');
      playTone(ctx, 140, 48, 0.28, 'sawtooth', vol * 0.5, 1.0);
      break;
    case 'sfx_shaker_shake':
      playNoiseBurst(ctx, 0.1, 2400, vol * 0.55, 'bandpass');
      playTone(ctx, 500, 720, 0.08, 'sine', vol * 0.35, rate);
      break;
    case 'sfx_sword_whoosh':
      playNoiseBurst(ctx, 0.2, 1400, vol * 0.5, 'bandpass');
      playTone(ctx, 720, 280, 0.18, 'sine', vol * 0.45, 1.0);
      break;
    case 'sfx_coin_cascade':
      playTone(ctx, 988, 1318, 0.12, 'sine', vol * 0.6, rate, 0);
      playTone(ctx, 1175, 1568, 0.14, 'sine', vol * 0.6, rate, 0.07);
      playTone(ctx, 1318, 1976, 0.18, 'sine', vol * 0.6, rate, 0.14);
      break;
    case 'sfx_char_pop':
      playTone(ctx, 480, 820, 0.12, 'sine', vol * 0.65, rate);
      break;
    case 'sfx_char_gasp':
      playTone(ctx, 520, 960, 0.15, 'triangle', vol * 0.6, 1.0);
      break;
    case 'sfx_char_petrify':
      playTone(ctx, 210, 72, 0.25, 'square', vol * 0.45, 1.0);
      break;
    case 'sfx_char_meow':
      playTone(ctx, 640, 920, 0.12, 'triangle', vol * 0.55, rate, 0);
      playTone(ctx, 920, 580, 0.14, 'triangle', vol * 0.5, rate, 0.1);
      break;
    case 'sfx_gacha_crank':
      playTone(ctx, 260, 320, 0.09, 'square', vol * 0.4, 1.0, 0);
      playTone(ctx, 300, 380, 0.09, 'square', vol * 0.4, 1.0, 0.1);
      break;
    case 'sfx_gacha_ssr':
      playTone(ctx, 523.25, 523.25, 0.14, 'triangle', vol * 0.7, 1.0, 0);
      playTone(ctx, 659.25, 659.25, 0.14, 'triangle', vol * 0.7, 1.0, 0.1);
      playTone(ctx, 783.99, 783.99, 0.16, 'triangle', vol * 0.7, 1.0, 0.2);
      playTone(ctx, 1046.5, 1046.5, 0.35, 'triangle', vol * 0.8, 1.0, 0.3);
      break;
  }
}
