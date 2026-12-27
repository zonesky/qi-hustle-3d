import { Howl, Howler } from 'howler';
import {
  AUDIO_MANIFEST,
  resolveCharacterVoice,
  type VoiceMood,
} from '../data/audioManifest';
import { getTuning } from '../data/tuning';
import type { AudioSettings, BgmDuckReason, BgmId, SfxId, VoiceId } from '../types/audio';
import {
  getOrCreateAudioContext,
  playComboSparkleAccent,
  playSynthSfx,
  playSynthVoiceChirp,
  resumeAudioContext,
} from './synthSfx';

const STORAGE_KEY = 'qi_hustle_audio_settings';

/** Pentatonic semitone steps for Balatro-style harmonic combo escalation. */
const PENTATONIC_SEMITONES = [0, 2, 4, 7, 9, 12, 14, 16];

const DUCK_LEVELS: Record<BgmDuckReason, number> = {
  gacha: 0.28,
  settle: 0.38,
  dialogue: 0.58,
  voice: 0.44,
  legacy: 0.35,
};

function detectPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getDefaultSettings(): AudioSettings {
  const reduced = detectPrefersReducedMotion();
  return {
    bgmVolume: 0.55,
    sfxVolume: 0.75,
    voiceVolume: 0.85,
    muted: false,
    hapticsEnabled: true,
    shakeStrength: reduced ? 0 : 0.75,
    reduceFlashing: reduced,
    reduceCameraMotion: reduced,
  };
}

function loadSettings(): AudioSettings {
  const defaults = getDefaultSettings();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      bgmVolume: typeof parsed.bgmVolume === 'number' ? parsed.bgmVolume : defaults.bgmVolume,
      sfxVolume: typeof parsed.sfxVolume === 'number' ? parsed.sfxVolume : defaults.sfxVolume,
      voiceVolume:
        typeof parsed.voiceVolume === 'number' ? parsed.voiceVolume : defaults.voiceVolume,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : defaults.muted,
      hapticsEnabled:
        typeof parsed.hapticsEnabled === 'boolean'
          ? parsed.hapticsEnabled
          : defaults.hapticsEnabled,
      shakeStrength:
        typeof parsed.shakeStrength === 'number'
          ? Math.max(0, Math.min(1, parsed.shakeStrength))
          : defaults.shakeStrength,
      reduceFlashing:
        typeof parsed.reduceFlashing === 'boolean'
          ? parsed.reduceFlashing
          : defaults.reduceFlashing,
      reduceCameraMotion:
        typeof parsed.reduceCameraMotion === 'boolean'
          ? parsed.reduceCameraMotion
          : defaults.reduceCameraMotion,
    };
  } catch {
    return defaults;
  }
}

function saveSettings(settings: AudioSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export interface PlaySfxOptions {
  comboStep?: number;
  playbackRate?: number;
}

export interface PlayVoiceOptions {
  /** Minimum ms between gameplay barks sharing the same cooldownKey. */
  cooldownMs?: number;
  cooldownKey?: string;
  /** Interrupt any active voice (default true). */
  interrupt?: boolean;
}

export type AudioSettingsListener = (settings: AudioSettings) => void;

export class AudioManager {
  private settings: AudioSettings = loadSettings();
  private settingsListeners = new Set<AudioSettingsListener>();
  private unlocked = false;
  private initialized = false;
  private currentBgmId: BgmId | null = null;
  private bgmHowls = new Map<BgmId, Howl>();
  private bgmStopTimers = new Map<BgmId, number>();
  private sfxHowls = new Map<SfxId, Howl>();
  private voiceHowls = new Map<VoiceId, Howl>();
  private voiceFailed = new Set<VoiceId>();
  private activeVoiceHowl: Howl | null = null;
  private activeVoiceSoundId: number | null = null;
  private voiceDuckReleaseTimer: number | null = null;
  private voiceCooldowns = new Map<string, number>();
  private duckReasons = new Set<BgmDuckReason>();

  /**
   * Bind first pointerdown unlock + visibilitychange mute/resume listeners.
   * Safe to call multiple times (idempotent).
   */
  init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    Howler.mute(this.settings.muted);

    const onFirstPointerDown = () => {
      void this.unlock();
    };
    window.addEventListener('pointerdown', onFirstPointerDown, { once: true, passive: true });

    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  destroy(): void {
    if (!this.initialized || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.stopVoice();
    this.initialized = false;
  }

  private handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      Howler.mute(true);
      const ctx = getOrCreateAudioContext();
      if (ctx && ctx.state === 'running') {
        void ctx.suspend().catch(() => {});
      }
    } else {
      Howler.mute(this.settings.muted);
      if (this.unlocked) {
        void resumeAudioContext();
      }
    }
  };

  async unlock(): Promise<boolean> {
    this.init();
    const ok = await resumeAudioContext();
    this.unlocked = ok || this.unlocked;
    if (Howler.ctx && Howler.ctx.state === 'suspended') {
      try {
        await Howler.ctx.resume();
      } catch {
        // Ignore
      }
    }
    this.unlocked = true;
    this.preloadAllSfx();
    return this.unlocked;
  }

  private preloadAllSfx(): void {
    if (AUDIO_MANIFEST.useSynthFallback) return;
    (Object.keys(AUDIO_MANIFEST.sfx) as SfxId[]).forEach((id) => {
      if (this.sfxHowls.has(id)) return;
      const meta = AUDIO_MANIFEST.sfx[id];
      const howl = new Howl({
        src: meta.src,
        loop: false,
        preload: true,
        volume: this.settings.sfxVolume * meta.volume,
        onloaderror: () => {
          // Graceful fallback handled in playSfx
        },
      });
      this.sfxHowls.set(id, howl);
    });
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  subscribeSettings(listener: AudioSettingsListener): () => void {
    this.settingsListeners.add(listener);
    return () => {
      this.settingsListeners.delete(listener);
    };
  }

  setSettings(partial: Partial<AudioSettings>): AudioSettings {
    const next: AudioSettings = {
      ...this.settings,
      ...partial,
    };
    if (typeof next.shakeStrength === 'number') {
      next.shakeStrength = Math.max(0, Math.min(1, next.shakeStrength));
    }
    this.settings = next;
    saveSettings(this.settings);
    if (typeof window !== 'undefined') {
      Howler.mute(this.settings.muted || (typeof document !== 'undefined' && document.hidden));
    }
    this.syncActiveBgmVolume();
    if (this.activeVoiceHowl && this.activeVoiceSoundId !== null) {
      this.activeVoiceHowl.volume(this.settings.voiceVolume * 0.92, this.activeVoiceSoundId);
    }
    const snap = this.getSettings();
    this.settingsListeners.forEach((fn) => fn(snap));
    return snap;
  }

  getCurrentBgm(): BgmId | null {
    return this.currentBgmId;
  }

  /**
   * Ref-counted layered BGM ducking. Multiple systems (gacha, dialogue, voice, settle)
   * can request ducking simultaneously without overriding one another.
   */
  setBgmDuck(reason: BgmDuckReason, active: boolean): void {
    const had = this.duckReasons.has(reason);
    if (active === had) return;
    if (active) {
      this.duckReasons.add(reason);
    } else {
      this.duckReasons.delete(reason);
    }
    if (!this.currentBgmId) return;
    const howl = this.bgmHowls.get(this.currentBgmId);
    if (howl) {
      howl.fade(howl.volume(), this.computeBgmTargetVolume(this.currentBgmId), 180);
    }
  }

  getActiveDuckFactor(): number {
    if (this.duckReasons.size === 0) return 1.0;
    let lowest = 1.0;
    this.duckReasons.forEach((r) => {
      lowest = Math.min(lowest, DUCK_LEVELS[r]);
    });
    return lowest;
  }

  /**
   * Backwards-compatible BGM ducking toggle (maps to 'legacy' reason).
   */
  duckBgm(ducked: boolean): void {
    this.setBgmDuck('legacy', ducked);
  }

  playBgm(id: BgmId, fadeMs = 1000): void {
    this.init();
    if (this.currentBgmId === id) return;

    const prevId = this.currentBgmId;
    this.currentBgmId = id;

    const pendingStop = this.bgmStopTimers.get(id);
    if (pendingStop !== undefined) {
      window.clearTimeout(pendingStop);
      this.bgmStopTimers.delete(id);
    }

    if (AUDIO_MANIFEST.useSynthFallback || typeof window === 'undefined') {
      return;
    }

    if (prevId) {
      const prevHowl = this.bgmHowls.get(prevId);
      if (prevHowl) {
        prevHowl.fade(prevHowl.volume(), 0, fadeMs);
        const timerId = window.setTimeout(() => {
          this.bgmStopTimers.delete(prevId);
          if (this.currentBgmId !== prevId) prevHowl.stop();
        }, fadeMs + 20);
        this.bgmStopTimers.set(prevId, timerId);
      }
    }

    const meta = AUDIO_MANIFEST.bgm[id];
    let howl = this.bgmHowls.get(id);
    if (!howl) {
      howl = new Howl({
        src: meta.src,
        loop: true,
        volume: 0,
        onloaderror: () => {
          // Graceful fallback if audio asset is not yet generated
        },
      });
      this.bgmHowls.set(id, howl);
    }

    const targetVol = this.computeBgmTargetVolume(id);
    howl.play();
    howl.fade(0, targetVol, fadeMs);
  }

  stopBgm(fadeMs = 400): void {
    if (!this.currentBgmId) return;
    const stopId = this.currentBgmId;
    const howl = this.bgmHowls.get(stopId);
    this.currentBgmId = null;
    if (howl && typeof window !== 'undefined') {
      howl.fade(howl.volume(), 0, fadeMs);
      const timerId = window.setTimeout(() => {
        this.bgmStopTimers.delete(stopId);
        if (this.currentBgmId !== stopId) howl.stop();
      }, fadeMs + 20);
      this.bgmStopTimers.set(stopId, timerId);
    }
  }

  playSfx(id: SfxId, options?: PlaySfxOptions): number {
    this.init();
    if (this.settings.muted || (typeof document !== 'undefined' && document.hidden)) {
      return 1.0;
    }

    const meta = AUDIO_MANIFEST.sfx[id];
    const rate = this.resolvePlaybackRate(
      meta?.supportsDynamicPitch ?? false,
      meta?.pitchJitter ?? 0,
      options
    );
    const vol = this.settings.sfxVolume * (meta?.volume ?? 0.75);

    if (AUDIO_MANIFEST.useSynthFallback || typeof window === 'undefined') {
      playSynthSfx(id, vol, rate);
      return rate;
    }

    let howl = this.sfxHowls.get(id);
    if (!howl && meta) {
      howl = new Howl({
        src: meta.src,
        loop: false,
        volume: vol,
        onloaderror: () => {
          playSynthSfx(id, vol, rate);
        },
      });
      this.sfxHowls.set(id, howl);
    }

    if (howl && howl.state() === 'loaded') {
      const soundId = howl.play();
      howl.volume(vol, soundId);
      howl.rate(rate, soundId);
      if (id === 'sfx_merge_pop' && (options?.comboStep ?? 0) >= 2) {
        playComboSparkleAccent(vol, rate);
      }
    } else {
      playSynthSfx(id, vol, rate);
    }

    return rate;
  }

  /**
   * Stops any active character voice line immediately and releases the voice duck lock.
   */
  stopVoice(): void {
    if (this.voiceDuckReleaseTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.voiceDuckReleaseTimer);
      this.voiceDuckReleaseTimer = null;
    }
    if (this.activeVoiceHowl) {
      try {
        if (this.activeVoiceSoundId !== null) {
          this.activeVoiceHowl.stop(this.activeVoiceSoundId);
        } else {
          this.activeVoiceHowl.stop();
        }
      } catch {
        // Ignore stop errors
      }
      this.activeVoiceHowl = null;
      this.activeVoiceSoundId = null;
    }
    this.setBgmDuck('voice', false);
  }

  /**
   * Dedicated single-channel Taiwanese character voice player with cooldown throttling,
   * automatic non-overlapping interruption, BGM ducking, and vocal-chirp fallback.
   */
  playVoice(id: VoiceId, options?: PlayVoiceOptions): boolean {
    this.init();
    if (
      this.settings.muted ||
      this.settings.voiceVolume <= 0.01 ||
      (typeof document !== 'undefined' && document.hidden)
    ) {
      return false;
    }

    const nowMs = Date.now();
    if (options?.cooldownMs && options.cooldownMs > 0) {
      const key = options.cooldownKey ?? id;
      const last = this.voiceCooldowns.get(key) ?? 0;
      if (nowMs - last < options.cooldownMs) {
        return false;
      }
      this.voiceCooldowns.set(key, nowMs);
    }

    const interrupt = options?.interrupt ?? true;
    if (interrupt) {
      this.stopVoice();
    } else if (this.activeVoiceHowl?.playing()) {
      return false;
    }

    const meta = AUDIO_MANIFEST.voice[id];
    const vol = this.settings.voiceVolume * (meta?.volume ?? 0.92);

    if (
      AUDIO_MANIFEST.useSynthFallback ||
      typeof window === 'undefined' ||
      !meta ||
      this.voiceFailed.has(id)
    ) {
      playSynthVoiceChirp(id, vol);
      return true;
    }

    const releaseVoiceDuck = () => {
      if (this.voiceDuckReleaseTimer !== null) {
        window.clearTimeout(this.voiceDuckReleaseTimer);
        this.voiceDuckReleaseTimer = null;
      }
      this.activeVoiceHowl = null;
      this.activeVoiceSoundId = null;
      this.setBgmDuck('voice', false);
    };

    let howl = this.voiceHowls.get(id);
    if (!howl) {
      howl = new Howl({
        src: meta.src,
        loop: false,
        preload: true,
        volume: vol,
        onloaderror: () => {
          this.voiceFailed.add(id);
          if (this.activeVoiceHowl === howl) {
            releaseVoiceDuck();
          }
          playSynthVoiceChirp(id, vol);
        },
        onplayerror: () => {
          if (this.activeVoiceHowl === howl) {
            releaseVoiceDuck();
          }
        },
      });
      this.voiceHowls.set(id, howl);
    }

    this.setBgmDuck('voice', true);
    const soundId = howl.play();
    howl.volume(vol, soundId);
    this.activeVoiceHowl = howl;
    this.activeVoiceSoundId = soundId;

    howl.once('end', () => {
      if (this.activeVoiceSoundId === soundId) {
        releaseVoiceDuck();
      }
    }, soundId);

    // Safety ceiling so BGM ducking always releases even if browser drops 'end' event
    this.voiceDuckReleaseTimer = window.setTimeout(() => {
      if (this.activeVoiceSoundId === soundId) {
        releaseVoiceDuck();
      }
    }, 5500);

    return true;
  }

  playCharacterVoice(
    speakerId: string,
    mood?: VoiceMood,
    options?: PlayVoiceOptions
  ): boolean {
    const voiceId = resolveCharacterVoice(speakerId, mood);
    if (!voiceId) return false;
    return this.playVoice(voiceId, options);
  }

  triggerHaptic(pattern: number | number[] = getTuning().hapticPulseMs): void {
    // Haptics operate independently from audio mute so silent-mode mobile players still feel tactile cues.
    if (!this.settings.hapticsEnabled) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore unsupported environments
      }
    }
  }

  private resolvePlaybackRate(
    supportsDynamicPitch: boolean,
    pitchJitter: number,
    options?: PlaySfxOptions
  ): number {
    const maxRate = getTuning().sfxMaxPlaybackRate;
    if (supportsDynamicPitch) {
      if (typeof options?.playbackRate === 'number') {
        return Math.max(0.85, Math.min(maxRate, options.playbackRate));
      }
      if (typeof options?.comboStep === 'number' && options.comboStep > 0) {
        const idx = Math.min(PENTATONIC_SEMITONES.length - 1, Math.floor(options.comboStep));
        const semitones = PENTATONIC_SEMITONES[idx];
        const musicalRate = Math.pow(2, semitones / 12);
        return Math.max(1.0, Math.min(maxRate, musicalRate));
      }
    }
    if (pitchJitter > 0) {
      const offset = (Math.random() * 2 - 1) * pitchJitter;
      return Math.max(0.85, Math.min(maxRate, 1.0 + offset));
    }
    return 1.0;
  }

  private computeBgmTargetVolume(id: BgmId): number {
    const base = AUDIO_MANIFEST.bgm[id]?.volume ?? 0.5;
    const duckFactor = this.getActiveDuckFactor();
    return Math.max(0, Math.min(1, base * this.settings.bgmVolume * duckFactor));
  }

  private syncActiveBgmVolume(): void {
    if (!this.currentBgmId) return;
    const howl = this.bgmHowls.get(this.currentBgmId);
    if (howl) {
      howl.volume(this.computeBgmTargetVolume(this.currentBgmId));
    }
  }
}

export function resolveStageBgm(day: number, isEndless = day > 7): BgmId {
  if (isEndless) return 'bgm_night_endless';
  if (day === 7) return 'bgm_boss_day7';
  return 'bgm_shop_day';
}

export const audioManager = new AudioManager();
