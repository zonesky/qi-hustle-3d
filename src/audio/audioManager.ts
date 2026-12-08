import { Howl, Howler } from 'howler';
import { AUDIO_MANIFEST } from '../data/audioManifest';
import { getTuning } from '../data/tuning';
import type { AudioSettings, BgmId, SfxId } from '../types/audio';
import { getOrCreateAudioContext, playSynthSfx, resumeAudioContext } from './synthSfx';

const STORAGE_KEY = 'qi_hustle_audio_settings';

const DEFAULT_SETTINGS: AudioSettings = {
  bgmVolume: 0.55,
  sfxVolume: 0.75,
  muted: false,
  hapticsEnabled: true,
};

function loadSettings(): AudioSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      bgmVolume: typeof parsed.bgmVolume === 'number' ? parsed.bgmVolume : DEFAULT_SETTINGS.bgmVolume,
      sfxVolume: typeof parsed.sfxVolume === 'number' ? parsed.sfxVolume : DEFAULT_SETTINGS.sfxVolume,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
      hapticsEnabled:
        typeof parsed.hapticsEnabled === 'boolean'
          ? parsed.hapticsEnabled
          : DEFAULT_SETTINGS.hapticsEnabled,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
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

class AudioManager {
  private settings: AudioSettings = loadSettings();
  private unlocked = false;
  private initialized = false;
  private currentBgmId: BgmId | null = null;
  private bgmHowls = new Map<BgmId, Howl>();
  private bgmStopTimers = new Map<BgmId, number>();
  private sfxHowls = new Map<SfxId, Howl>();
  private ducked = false;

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

  setSettings(partial: Partial<AudioSettings>): AudioSettings {
    this.settings = { ...this.settings, ...partial };
    saveSettings(this.settings);
    Howler.mute(this.settings.muted || (typeof document !== 'undefined' && document.hidden));
    this.syncActiveBgmVolume();
    return this.getSettings();
  }

  getCurrentBgm(): BgmId | null {
    return this.currentBgmId;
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

    if (AUDIO_MANIFEST.useSynthFallback) {
      // Zero-asset greybox mode: track active BGM state without fetching missing files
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
    if (howl) {
      howl.fade(howl.volume(), 0, fadeMs);
      const timerId = window.setTimeout(() => {
        this.bgmStopTimers.delete(stopId);
        if (this.currentBgmId !== stopId) howl.stop();
      }, fadeMs + 20);
      this.bgmStopTimers.set(stopId, timerId);
    }
  }

  /**
   * Duck BGM volume to 35% in 200ms during gacha/settlement, or restore to 100%.
   */
  duckBgm(ducked: boolean): void {
    this.ducked = ducked;
    if (!this.currentBgmId) return;
    const howl = this.bgmHowls.get(this.currentBgmId);
    if (howl) {
      howl.fade(howl.volume(), this.computeBgmTargetVolume(this.currentBgmId), 200);
    }
  }

  playSfx(id: SfxId, options?: PlaySfxOptions): number {
    this.init();
    if (this.settings.muted || (typeof document !== 'undefined' && document.hidden)) {
      return 1.0;
    }

    const meta = AUDIO_MANIFEST.sfx[id];
    const rate = this.resolvePlaybackRate(meta?.supportsDynamicPitch ?? false, options);

    if (AUDIO_MANIFEST.useSynthFallback) {
      playSynthSfx(id, this.settings.sfxVolume * (meta?.volume ?? 0.75), rate);
      return rate;
    }

    let howl = this.sfxHowls.get(id);
    if (!howl && meta) {
      howl = new Howl({
        src: meta.src,
        loop: false,
        volume: this.settings.sfxVolume * meta.volume,
        onloaderror: () => {
          playSynthSfx(id, this.settings.sfxVolume * meta.volume, rate);
        },
      });
      this.sfxHowls.set(id, howl);
    }

    if (howl && howl.state() === 'loaded') {
      const soundId = howl.play();
      howl.volume(this.settings.sfxVolume * (meta?.volume ?? 0.75), soundId);
      howl.rate(rate, soundId);
    } else {
      playSynthSfx(id, this.settings.sfxVolume * (meta?.volume ?? 0.75), rate);
    }

    return rate;
  }

  triggerHaptic(durationMs = getTuning().hapticPulseMs): void {
    if (!this.settings.hapticsEnabled || this.settings.muted) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(durationMs);
      } catch {
        // Ignore unsupported environments
      }
    }
  }

  private resolvePlaybackRate(supportsDynamicPitch: boolean, options?: PlaySfxOptions): number {
    if (!supportsDynamicPitch) return 1.0;
    const maxRate = getTuning().sfxMaxPlaybackRate;
    if (typeof options?.playbackRate === 'number') {
      return Math.max(1.0, Math.min(maxRate, options.playbackRate));
    }
    if (typeof options?.comboStep === 'number') {
      return Math.max(1.0, Math.min(maxRate, 1.0 + Math.max(0, options.comboStep) * 0.08));
    }
    return 1.0;
  }

  private computeBgmTargetVolume(id: BgmId): number {
    const base = AUDIO_MANIFEST.bgm[id]?.volume ?? 0.5;
    const duckFactor = this.ducked ? 0.35 : 1.0;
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
