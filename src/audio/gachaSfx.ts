import type { Rarity } from '../types/cosmetics';
import { audioManager } from './audioManager';
import { getOrCreateAudioContext, resumeAudioContext } from './synthSfx';

interface ActiveAudioNode {
  stop: () => void;
}

/**
 * Cinema Studio SFX Stems (ElevenLabs Sound Effects v2 / Foley drops).
 * Drop generated .mp3/.webm files into `public/audio/sfx/gacha/` and add the filename here
 * for automatic zero-code studio mastering playback through the Cinema Mix Bus.
 */
export type CinemaStemId =
  | 'ratchet'
  | 'launch_boom'
  | 'comet_whoosh'
  | 'pond_impact'
  | 'tension_riser'
  | 'thunder_smash'
  | 'ssr_fanfare'
  | 'orb_crack';

const STUDIO_STEM_FILES: Record<CinemaStemId, string> = {
  ratchet: '/audio/sfx/gacha/gacha_ratchet.mp3',
  launch_boom: '/audio/sfx/gacha/gacha_launch_boom.mp3',
  comet_whoosh: '/audio/sfx/gacha/gacha_comet_whoosh.mp3',
  pond_impact: '/audio/sfx/gacha/gacha_pond_impact.mp3',
  tension_riser: '/audio/sfx/gacha/gacha_tension_riser.mp3',
  thunder_smash: '/audio/sfx/gacha/gacha_thunder_smash.mp3',
  ssr_fanfare: '/audio/sfx/gacha/gacha_ssr_fanfare.mp3',
  orb_crack: '/audio/sfx/gacha/gacha_orb_crack.mp3',
};

/**
 * Existing real recorded project SFX samples layered through our Cinema Reverb + Compressor bus
 * so the theater NEVER sounds like dry raw oscillators even before custom studio stems are added.
 */
const BUILTIN_SAMPLE_PATHS = {
  crank: '/audio/sfx/sfx_gacha_crank.mp3',
  whoosh: '/audio/sfx/sfx_sword_whoosh.mp3',
  crack: '/audio/sfx/sfx_ice_crack.mp3',
  thunder: '/audio/sfx/sfx_thunder_zap.mp3',
  ssr: '/audio/sfx/sfx_gacha_ssr.mp3',
  coins: '/audio/sfx/sfx_coin_cascade.mp3',
  chime: '/audio/sfx/sfx_store_chime.mp3',
  gasp: '/audio/sfx/sfx_char_gasp.mp3',
  joker: '/audio/sfx/sfx_joker_trigger.mp3',
  shaker: '/audio/sfx/sfx_shaker_shake.mp3',
} as const;

type BuiltinSampleKey = keyof typeof BUILTIN_SAMPLE_PATHS;

class GachaSfxEngine {
  private activeNodes = new Set<ActiveAudioNode>();
  private activeTimers = new Set<number>();

  // Master Cinema Bus (Compressor + Stereo Hall Reverb Send)
  private busCtx: AudioContext | null = null;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;

  // Decoded AudioBuffer cache for real recorded samples & studio stems
  private sampleCache = new Map<string, AudioBuffer>();
  private loadingUrls = new Set<string>();

  private canPlay(): boolean {
    const s = audioManager.getSettings();
    if (s.muted) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    return s.sfxVolume > 0.005;
  }

  private getVolumeScale(): number {
    return Math.max(0, Math.min(1, audioManager.getSettings().sfxVolume)) * 1.15;
  }

  /**
   * Builds a lush stereo concert-hall impulse response + DynamicsCompressor glue bus.
   */
  private ensureCinemaBus(ctx: AudioContext): { dry: GainNode; wet: GainNode } {
    if (this.busCtx === ctx && this.dryBus && this.wetBus) {
      return { dry: this.dryBus, wet: this.wetBus };
    }

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, ctx.currentTime);
    compressor.knee.setValueAtTime(18, ctx.currentTime);
    compressor.ratio.setValueAtTime(4.5, ctx.currentTime);
    compressor.attack.setValueAtTime(0.006, ctx.currentTime);
    compressor.release.setValueAtTime(0.18, ctx.currentTime);
    compressor.connect(ctx.destination);

    const dry = ctx.createGain();
    dry.gain.value = 0.92;
    dry.connect(compressor);

    const wet = ctx.createGain();
    wet.gain.value = 0.42;

    // Procedural stereo hall reverb IR (1.85s warm tail, low-pass damped for cinematic depth)
    const irLen = Math.floor(ctx.sampleRate * 1.85);
    const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = irBuf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < irLen; i++) {
        const decay = Math.pow(1 - i / irLen, 2.75);
        const raw = (Math.random() * 2 - 1) * decay;
        lp = lp * 0.72 + raw * 0.28;
        data[i] = lp;
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = irBuf;
    wet.connect(convolver);
    convolver.connect(compressor);

    this.busCtx = ctx;
    this.dryBus = dry;
    this.wetBus = wet;
    return { dry, wet };
  }

  private async preloadUrl(url: string): Promise<void> {
    if (this.sampleCache.has(url) || this.loadingUrls.has(url)) return;
    if (typeof fetch === 'undefined') return;
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;

    this.loadingUrls.add(url);
    try {
      const res = await fetch(url);
      if (!res.ok) return;
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr.slice(0));
      this.sampleCache.set(url, decoded);
    } catch {
      // Graceful fallback to layered synthesis
    } finally {
      this.loadingUrls.delete(url);
    }
  }

  private preloadAllSamples(): void {
    for (const url of Object.values(BUILTIN_SAMPLE_PATHS)) {
      void this.preloadUrl(url);
    }
    for (const url of Object.values(STUDIO_STEM_FILES)) {
      if (url) void this.preloadUrl(url);
    }
  }

  private trackSource(src: AudioScheduledSourceNode, gain: GainNode): void {
    const handle: ActiveAudioNode = {
      stop: () => {
        try {
          gain.gain.cancelScheduledValues(0);
          gain.gain.setValueAtTime(0.0001, gain.context.currentTime);
          src.stop();
        } catch {
          // Already stopped
        }
      },
    };
    this.activeNodes.add(handle);
    src.onended = () => {
      this.activeNodes.delete(handle);
    };
  }

  private playDecodedSample(
    url: string,
    opts: {
      gain?: number;
      rate?: number;
      delay?: number;
      wetSend?: number;
      lowpassHz?: number;
      lowpassEndHz?: number;
      offset?: number;
      duration?: number;
      fadeOutRatio?: number;
    } = {},
  ): boolean {
    if (!this.canPlay()) return false;
    const ctx = getOrCreateAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const buf = this.sampleCache.get(url);
    if (!buf) return false;

    const bus = this.ensureCinemaBus(ctx);
    const now = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const rate = opts.rate ?? 1.0;
    src.playbackRate.setValueAtTime(rate, now);

    const safeOffset = Math.max(0, Math.min(buf.duration - 0.05, opts.offset ?? 0));
    const maxPlayable = (buf.duration - safeOffset) / Math.max(0.1, rate);
    const playDur = opts.duration ? Math.min(opts.duration, maxPlayable) : maxPlayable;

    const gainNode = ctx.createGain();
    const peak = Math.max(0.0001, (opts.gain ?? 0.95) * this.getVolumeScale());
    gainNode.gain.setValueAtTime(peak, now);
    if (opts.duration && playDur > 0.06) {
      const ratio = Math.max(0.5, Math.min(0.95, opts.fadeOutRatio ?? 0.82));
      gainNode.gain.setValueAtTime(peak, now + playDur * ratio);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + playDur);
    }

    let chainEnd: AudioNode = src;
    if (opts.lowpassHz) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(opts.lowpassHz, now);
      if (opts.lowpassEndHz && playDur > 0.08) {
        lp.frequency.exponentialRampToValueAtTime(Math.max(80, opts.lowpassEndHz), now + playDur);
      }
      chainEnd.connect(lp);
      chainEnd = lp;
    }
    chainEnd.connect(gainNode);
    gainNode.connect(bus.dry);

    if ((opts.wetSend ?? 0.32) > 0.01) {
      const send = ctx.createGain();
      send.gain.value = opts.wetSend ?? 0.32;
      gainNode.connect(send);
      send.connect(bus.wet);
    }

    this.trackSource(src, gainNode);
    if (opts.offset !== undefined || opts.duration !== undefined) {
      const sourceSpan = opts.duration ? Math.min(opts.duration * rate, buf.duration - safeOffset) : undefined;
      src.start(now, safeOffset, sourceSpan);
    } else {
      src.start(now);
    }
    return true;
  }

  private playStudioStem(
    stem: CinemaStemId,
    gain = 1.15,
    rate = 1.0,
    delay = 0,
    slice?: {
      offset?: number;
      duration?: number;
      lowpassHz?: number;
      lowpassEndHz?: number;
      wetSend?: number;
      fadeOutRatio?: number;
    },
  ): boolean {
    const url = STUDIO_STEM_FILES[stem];
    if (!url) return false;
    return this.playDecodedSample(url, {
      gain,
      rate,
      delay,
      wetSend: slice?.wetSend ?? 0.22,
      lowpassHz: slice?.lowpassHz,
      lowpassEndHz: slice?.lowpassEndHz,
      offset: slice?.offset,
      duration: slice?.duration,
      fadeOutRatio: slice?.fadeOutRatio,
    });
  }

  private playBuiltin(
    key: BuiltinSampleKey,
    opts: { gain?: number; rate?: number; delay?: number; wetSend?: number; lowpassHz?: number } = {},
  ): boolean {
    return this.playDecodedSample(BUILTIN_SAMPLE_PATHS[key], opts);
  }

  /**
   * Sculpted Sub-Bass Cinema Impact / Resonance (routed through Cinema Reverb & Compressor).
   */
  private playCinemaTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0,
    wetSend = 0.5,
  ): void {
    if (!this.canPlay()) return;
    const ctx = getOrCreateAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const bus = this.ensureCinemaBus(ctx);

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.max(320, freqStart * 3.2), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(180, freqEnd * 1.4), now + duration);

    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(24, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, gainPeak), now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(bus.dry);
    if (wetSend > 0.01) {
      const send = ctx.createGain();
      send.gain.value = wetSend;
      gain.connect(send);
      send.connect(bus.wet);
    }

    this.trackSource(osc, gain);
    osc.start(now);
    osc.stop(now + duration + 0.04);
  }

  /**
   * Filtered Atmospheric Whoosh / Shimmer Noise routed through Cinema Reverb.
   */
  private playCinemaNoise(
    duration: number,
    freqStart: number,
    freqEnd: number,
    gainPeak: number,
    filterType: BiquadFilterType = 'bandpass',
    delay = 0,
    wetSend = 0.55,
  ): void {
    if (!this.canPlay()) return;
    const ctx = getOrCreateAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const bus = this.ensureCinemaBus(ctx);

    const sampleRate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const env = Math.sin((i / length) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = 1.8;
    filter.frequency.setValueAtTime(freqStart, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, gainPeak), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus.dry);
    if (wetSend > 0.01) {
      const send = ctx.createGain();
      send.gain.value = wetSend;
      gain.connect(send);
      send.connect(bus.wet);
    }

    this.trackSource(src, gain);
    src.start(now);
  }

  beginTheater(): void {
    void resumeAudioContext();
    this.preloadAllSamples();
    audioManager.duckBgm(true);
  }

  endTheater(): void {
    this.stopAll();
    audioManager.duckBgm(false);
  }

  playRatchetTick(charge: number): void {
    audioManager.triggerHaptic(10);
    const c = Math.max(0, Math.min(1, charge));
    // Crisp mechanical brass ratchet tooth slice advancing with lever pull tension
    if (this.playStudioStem('ratchet', 1.05, 0.92 + c * 0.28, 0, { offset: c * 0.55, duration: 0.28 })) {
      return;
    }
    // Fallback: layer real mechanical crank click pitched upward with tension
    this.playBuiltin('crank', { gain: 0.42 + c * 0.25, rate: 1.25 + c * 0.55, wetSend: 0.25 });
    const vol = this.getVolumeScale();
    this.playCinemaTone(110 + c * 110, 72 + c * 60, 0.11, 'sine', vol * 0.32, 0, 0.2);
  }

  playSpringBounce(): void {
    audioManager.triggerHaptic(14);
    this.playBuiltin('shaker', { gain: 0.45, rate: 0.82, wetSend: 0.3 });
    const vol = this.getVolumeScale();
    this.playCinemaTone(240, 130, 0.18, 'triangle', vol * 0.28, 0, 0.25);
  }

  playCrank(): void {
    audioManager.triggerHaptic(24);
    if (this.playStudioStem('ratchet', 1.1, 1.05, 0, { offset: 0.35, duration: 0.55 })) return;
    if (!this.playBuiltin('crank', { gain: 0.95, rate: 0.92, wetSend: 0.35 })) {
      audioManager.playSfx('sfx_gacha_crank');
    }
  }

  playLaunchBurst(): void {
    audioManager.triggerHaptic(40);
    const vol = this.getVolumeScale();
    if (this.playStudioStem('launch_boom', 1.32)) {
      // Sub-bass chest punch underneath the studio cannon & rocket thrust
      this.playCinemaTone(92, 34, 0.52, 'sine', vol * 0.42, 0, 0.25);
      return;
    }
    // Layered sword whoosh + deep sub-bass cinema cannon drop + ascending air rush
    this.playBuiltin('whoosh', { gain: 0.95, rate: 0.82, wetSend: 0.65 });
    this.playBuiltin('whoosh', { gain: 0.55, rate: 1.35, delay: 0.06, wetSend: 0.75 });
    this.playCinemaTone(115, 38, 0.48, 'sine', vol * 0.78, 0, 0.35);
    this.playCinemaNoise(0.65, 320, 2600, vol * 0.42, 'bandpass', 0.03, 0.7);
  }

  /** Act 1B: Soaring wide celestial glide across the starry night sky (before the steep dive!) */
  playSkyAscent(count: number): void {
    const vol = this.getVolumeScale();
    if (
      this.playStudioStem('comet_whoosh', 0.68, 0.86, 0, {
        offset: 0.15,
        duration: 1.15,
        lowpassHz: 1450,
        lowpassEndHz: 2600,
        wetSend: 0.55,
      })
    ) {
      this.playCinemaTone(110, 146.83, 1.05, 'sine', vol * 0.22, 0.04, 0.65);
      return;
    }
    this.playBuiltin('whoosh', { gain: 0.58, rate: 0.72, lowpassHz: 1600, wetSend: 0.8 });
    if (count > 1) {
      this.playBuiltin('chime', { gain: 0.28, rate: 1.05, delay: 0.35, wetSend: 0.85 });
    }
  }

  /** Act 1C: Bird's-eye top-down atmospheric friction plunge synced 1:1 with dive duration! */
  playCometDive(count: number, diveDurationSec = 1.25): void {
    const vol = this.getVolumeScale();
    // Rate-fit the roaring comet air-friction sweep so its peak hits RIGHT before the pond splash!
    const rate = Math.max(0.85, Math.min(1.35, 1.65 / Math.max(0.8, diveDurationSec)));
    if (
      this.playStudioStem('comet_whoosh', 1.38, rate, 0, {
        offset: 0,
        duration: diveDurationSec + 0.06,
        lowpassHz: 1900,
        lowpassEndHz: 7200,
        wetSend: 0.34,
        fadeOutRatio: 0.9,
      })
    ) {
      // Accelerating downward Doppler air-tear rumble
      this.playCinemaTone(92, 48, diveDurationSec, 'sine', vol * 0.36, 0.02, 0.4);
      if (count > 1) {
        this.playStudioStem('comet_whoosh', 0.72, rate * 1.14, 0.22, {
          offset: 0.12,
          duration: Math.max(0.45, diveDurationSec - 0.2),
          fadeOutRatio: 0.88,
        });
      }
      return;
    }
    this.playCinemaNoise(diveDurationSec, 380, 3200, vol * 0.42, 'bandpass', 0, 0.75);
  }

  playChase(count: number): void {
    this.playSkyAscent(count);
  }

  playCometShift(rarity: Rarity): void {
    audioManager.triggerHaptic(rarity === 'SSR' ? 42 : 22);
    const vol = this.getVolumeScale();
    if (rarity === 'SSR') {
      // Deep cosmic boom + warm golden orchestral bloom (not thin high pings)
      this.playStudioStem('launch_boom', 0.72, 1.18, 0, { offset: 0.05, duration: 0.95 });
      this.playCinemaTone(146.83, 73.42, 0.75, 'sine', vol * 0.46, 0, 0.55);
      this.playBuiltin('joker', { gain: 0.58, rate: 0.94, wetSend: 0.85 });
      [146.83, 220.0, 293.66, 440.0].forEach((f, idx) => {
        this.playCinemaTone(f, f * 1.004, 0.95, 'triangle', vol * 0.16, idx * 0.035, 0.85);
      });
    } else if (rarity === 'SR') {
      this.playCinemaTone(164.81, 82.41, 0.55, 'sine', vol * 0.38, 0, 0.5);
      this.playBuiltin('chime', { gain: 0.42, rate: 0.88, wetSend: 0.85 });
      [164.81, 246.94, 329.63].forEach((f, idx) => {
        this.playCinemaTone(f, f, 0.65, 'triangle', vol * 0.14, idx * 0.04, 0.8);
      });
    } else {
      this.playCinemaTone(130.81, 78.0, 0.36, 'sine', vol * 0.24, 0, 0.45);
      this.playBuiltin('chime', { gain: 0.26, rate: 0.82, wetSend: 0.7 });
    }
  }

  playPondSplash(): void {
    audioManager.triggerHaptic(28);
    const vol = this.getVolumeScale();
    if (this.playStudioStem('pond_impact', 1.24, 1.0, 0, { wetSend: 0.38 })) {
      // Soft hollow courtyard-pond submersion plunk (proportional to spirit tea pond, not an ocean blast!)
      this.playCinemaTone(145, 58, 0.28, 'sine', vol * 0.32, 0, 0.45);
      return;
    }
    this.playBuiltin('whoosh', { gain: 0.52, rate: 0.68, lowpassHz: 950, wetSend: 0.75 });
    this.playCinemaTone(135, 56, 0.32, 'sine', vol * 0.42, 0, 0.45);
    this.playCinemaNoise(0.45, 1600, 340, vol * 0.32, 'lowpass', 0.02, 0.8);
  }

  /** Submerged lakebed trembling & color-shifting pressure buildup synced 1:1 to submersion duration! */
  playUnderwaterBrew(durationSec: number, isSsr: boolean): void {
    const vol = this.getVolumeScale();
    const clampedDur = Math.max(0.8, Math.min(2.6, durationSec));
    const rate = Math.max(0.78, Math.min(1.4, 2.25 / clampedDur));
    if (
      this.playStudioStem('tension_riser', isSsr ? 1.38 : 1.16, rate, 0, {
        offset: 0,
        duration: clampedDur,
        lowpassHz: 640,
        lowpassEndHz: isSsr ? 4600 : 2800,
        wetSend: 0.42,
        fadeOutRatio: 0.92,
      })
    ) {
      // Deep muffled lakebed sub-tremor swelling upward as water boils
      this.playCinemaTone(52, isSsr ? 146.83 : 98, clampedDur, 'sine', vol * (isSsr ? 0.42 : 0.28), 0.04, 0.5);
      return;
    }
    this.playTensionRiser(clampedDur);
  }

  /** Tactile shockwave pulse synced to each expanding underwater color-shift ring! */
  playUnderwaterPulse(progress: number, isGold: boolean): void {
    audioManager.triggerHaptic(isGold ? 24 : 12);
    const vol = this.getVolumeScale();
    const baseHz = isGold ? 146.83 : 92 + progress * 48;
    this.playCinemaTone(baseHz, baseHz * 0.52, 0.36, 'sine', vol * (isGold ? 0.44 : 0.28), 0, 0.55);
    if (isGold) {
      // Resonant golden temple chime shimmer under water on SSR fracture!
      this.playCinemaTone(587.33, 587.33, 0.55, 'triangle', vol * 0.16, 0.02, 0.85);
      this.playStudioStem('orb_crack', 0.72, 0.88, 0, { offset: 0, duration: 0.45, lowpassHz: 1800, wetSend: 0.65 });
    }
  }

  /** Explosive pond surface water-geyser eruption synced 1:1 to pillars shooting out of the pond! */
  playPondEruption(rarity: Rarity): void {
    audioManager.triggerHaptic(rarity === 'SSR' ? 58 : rarity === 'SR' ? 32 : 18);
    const vol = this.getVolumeScale();
    // Crisp erupting water burst right at the surface
    this.playStudioStem('pond_impact', 0.96, 1.18, 0, { offset: 0.04, duration: 0.85, wetSend: 0.45 });
    if (rarity === 'SSR') {
      this.playStudioStem('thunder_smash', 1.32, 1.0, 0.02);
      this.playStudioStem('ssr_fanfare', 1.24, 1.0, 0.16);
      this.playCinemaTone(88, 30, 0.78, 'sine', vol * 0.52, 0, 0.45);
    } else if (rarity === 'SR') {
      this.playStudioStem('launch_boom', 0.88, 1.12, 0, { offset: 0.05, duration: 0.95 });
      this.playSrChord();
    } else {
      this.playCinemaTone(118, 52, 0.42, 'sine', vol * 0.34, 0, 0.45);
      this.playCommonChime();
    }
  }

  playPillarPop(rarity: Rarity, index: number): void {
    const pentatonicRates = [0.78, 0.84, 0.92, 1.0, 1.08, 1.14, 1.22, 1.32, 1.4, 1.5];
    const rate = pentatonicRates[index % pentatonicRates.length];
    const vol = this.getVolumeScale();
    if (rarity === 'SSR') {
      this.playCinemaTone(110, 55, 0.32, 'sine', vol * 0.32, 0, 0.5);
      this.playBuiltin('chime', { gain: 0.48, rate, lowpassHz: 2800, wetSend: 0.85 });
      this.playBuiltin('coins', { gain: 0.36, rate: 1.0, delay: 0.03, wetSend: 0.8 });
    } else if (rarity === 'SR') {
      this.playCinemaTone(124, 62, 0.26, 'sine', vol * 0.24, 0, 0.45);
      this.playBuiltin('chime', { gain: 0.36, rate: rate * 0.92, lowpassHz: 2400, wetSend: 0.8 });
    } else {
      this.playCinemaTone(96, 58, 0.18, 'sine', vol * 0.16, 0, 0.35);
      this.playBuiltin('chime', { gain: 0.2, rate: rate * 0.8, lowpassHz: 1800, wetSend: 0.65 });
    }
  }

  playCameoGasp(): void {
    if (!this.playBuiltin('gasp', { gain: 0.9, rate: 1.0, wetSend: 0.3 })) {
      audioManager.playSfx('sfx_char_gasp');
    }
  }

  playTensionRiser(durationSec?: number): void {
    const vol = this.getVolumeScale();
    const slice = durationSec ? { offset: 0, duration: durationSec } : undefined;
    if (this.playStudioStem('tension_riser', 1.36, 1.0, 0, slice)) {
      // Deep seismic floor tremor underneath the trembling orb energy rattle
      this.playCinemaTone(58, 118, durationSec ?? 1.8, 'sine', vol * 0.38, 0.04, 0.45);
      return;
    }
    // Cinematic slow-mo heartbeat sub-drop + ice-cracking tension + rising filtered swell
    this.playBuiltin('crack', { gain: 0.68, rate: 0.78, delay: 0.25, wetSend: 0.8 });
    this.playBuiltin('crack', { gain: 0.82, rate: 1.08, delay: 0.82, wetSend: 0.85 });
    this.playCinemaTone(64, 52, 0.32, 'sine', vol * 0.65, 0.05, 0.4);
    this.playCinemaTone(68, 54, 0.32, 'sine', vol * 0.72, 0.58, 0.4);
    this.playCinemaTone(76, 320, 1.35, 'sawtooth', vol * 0.16, 0.12, 0.85);
    this.playCinemaNoise(1.35, 220, 2800, vol * 0.36, 'bandpass', 0.15, 0.9);
  }

  playHitstopVacuum(): void {
    // Crisp high-tension silence-suck right before thunder strike
    this.playBuiltin('crack', { gain: 0.95, rate: 1.45, wetSend: 0.2 });
    const vol = this.getVolumeScale();
    this.playCinemaTone(1850, 420, 0.15, 'sine', vol * 0.32, 0, 0.15);
  }

  playThunderFakeoutSmash(): void {
    audioManager.triggerHaptic(65);
    const vol = this.getVolumeScale();
    if (this.playStudioStem('thunder_smash', 1.38)) {
      this.playCinemaTone(86, 28, 0.82, 'sine', vol * 0.55, 0, 0.4);
      this.playStudioStem('ssr_fanfare', 1.18, 1.0, 0.22);
      return;
    }
    // Massive layered cinema impact: thunder + SSR fanfare + coin shimmer + deep 36Hz sub-bass drop + temple bell
    if (!this.playBuiltin('thunder', { gain: 1.0, rate: 0.88, wetSend: 0.8 })) {
      audioManager.playSfx('sfx_thunder_zap');
    }
    if (!this.playBuiltin('ssr', { gain: 1.0, rate: 1.0, delay: 0.08, wetSend: 0.85 })) {
      audioManager.playSfx('sfx_gacha_ssr');
    }
    this.playBuiltin('coins', { gain: 0.62, rate: 1.0, delay: 0.22, wetSend: 0.9 });
    this.playCinemaTone(96, 34, 0.75, 'sine', vol * 0.95, 0, 0.45);
    this.playCinemaTone(587.33, 587.33, 1.35, 'triangle', vol * 0.35, 0.06, 0.95);
    this.playCinemaTone(880.0, 880.0, 1.25, 'sine', vol * 0.26, 0.09, 0.95);
  }

  playDirectSsrFanfare(): void {
    audioManager.triggerHaptic(50);
    const vol = this.getVolumeScale();
    if (this.playStudioStem('ssr_fanfare', 1.26)) {
      this.playStudioStem('thunder_smash', 0.78, 1.08, 0, { offset: 0, duration: 1.2 });
      this.playCinemaTone(96, 34, 0.65, 'sine', vol * 0.45, 0, 0.4);
      return;
    }
    if (!this.playBuiltin('ssr', { gain: 1.0, rate: 1.0, wetSend: 0.85 })) {
      audioManager.playSfx('sfx_gacha_ssr');
    }
    this.playBuiltin('coins', { gain: 0.68, rate: 1.04, delay: 0.15, wetSend: 0.85 });
    this.playCinemaTone(110, 44, 0.55, 'sine', vol * 0.72, 0, 0.4);
  }

  playSrChord(): void {
    this.playBuiltin('joker', { gain: 0.78, rate: 1.0, wetSend: 0.85 });
    this.playBuiltin('chime', { gain: 0.72, rate: 1.05, delay: 0.06, wetSend: 0.9 });
    const vol = this.getVolumeScale();
    [329.63, 440, 554.37, 659.25].forEach((f, idx) => {
      this.playCinemaTone(f, f, 0.75, 'triangle', vol * 0.22, idx * 0.04, 0.85);
    });
  }

  playCommonChime(): void {
    this.playBuiltin('chime', { gain: 0.65, rate: 0.96, wetSend: 0.75 });
  }

  playSwarmRush(): void {
    this.playBuiltin('whoosh', { gain: 0.85, rate: 1.25, wetSend: 0.7 });
    const vol = this.getVolumeScale();
    this.playCinemaNoise(0.42, 460, 3200, vol * 0.42, 'bandpass', 0, 0.75);
  }

  /** Plays when a floating 3D gacha orb shatters open in midair to reveal the floating cosmetic item! */
  playOrbCrack(rarity: Rarity): void {
    audioManager.triggerHaptic(rarity === 'SSR' ? 35 : 14);
    if (
      this.playStudioStem(
        'orb_crack',
        rarity === 'SSR' ? 1.2 : rarity === 'SR' ? 1.0 : 0.82,
        rarity === 'SSR' ? 0.96 : rarity === 'SR' ? 1.06 : 1.14,
      )
    ) {
      return;
    }
    this.playBuiltin('crack', { gain: 0.72, rate: rarity === 'SSR' ? 0.92 : 1.15, wetSend: 0.65 });
    if (rarity === 'SSR') {
      this.playBuiltin('chime', { gain: 0.82, rate: 1.12, delay: 0.04, wetSend: 0.95 });
      this.playBuiltin('coins', { gain: 0.55, rate: 1.05, delay: 0.1, wetSend: 0.85 });
    } else if (rarity === 'SR') {
      this.playBuiltin('chime', { gain: 0.62, rate: 1.0, delay: 0.04, wetSend: 0.85 });
    } else {
      this.playBuiltin('chime', { gain: 0.42, rate: 0.9, delay: 0.03, wetSend: 0.7 });
    }
  }

  playCardFlip(rarity: Rarity): void {
    this.playBuiltin('chime', {
      gain: rarity === 'SSR' ? 0.68 : 0.44,
      rate: rarity === 'SSR' ? 1.22 : rarity === 'SR' ? 1.08 : 0.94,
      wetSend: 0.75,
    });
  }

  stopAll(): void {
    for (const timerId of this.activeTimers) {
      window.clearTimeout(timerId);
    }
    this.activeTimers.clear();
    for (const node of Array.from(this.activeNodes)) {
      node.stop();
    }
    this.activeNodes.clear();
  }
}

export const gachaSfx = new GachaSfxEngine();
