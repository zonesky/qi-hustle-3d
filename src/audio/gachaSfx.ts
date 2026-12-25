import type { Rarity } from '../types/cosmetics';
import { audioManager } from './audioManager';
import { getOrCreateAudioContext, resumeAudioContext } from './synthSfx';

interface ActiveAudioNode {
  stop: () => void;
}

class GachaSfxEngine {
  private activeNodes = new Set<ActiveAudioNode>();
  private activeTimers = new Set<number>();

  private canPlay(): boolean {
    const s = audioManager.getSettings();
    if (s.muted) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    return s.sfxVolume > 0.005;
  }

  private getVolumeScale(): number {
    return Math.max(0, Math.min(1, audioManager.getSettings().sfxVolume)) * 0.35;
  }

  private trackOsc(osc: OscillatorNode, gain: GainNode, stopAt: number): void {
    const handle: ActiveAudioNode = {
      stop: () => {
        try {
          gain.gain.cancelScheduledValues(0);
          gain.gain.setValueAtTime(0.0001, gain.context.currentTime);
          osc.stop();
        } catch {
          // Already stopped
        }
      },
    };
    this.activeNodes.add(handle);
    osc.onended = () => {
      this.activeNodes.delete(handle);
    };
    osc.stop(stopAt);
  }

  private trackBuffer(src: AudioBufferSourceNode, gain: GainNode): void {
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

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0,
  ): void {
    if (!this.canPlay()) return;
    const ctx = getOrCreateAudioContext();
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    this.trackOsc(osc, gain, now + duration + 0.03);
  }

  private playNoise(
    duration: number,
    filterFreqStart: number,
    filterFreqEnd: number,
    gainPeak: number,
    filterType: BiquadFilterType = 'bandpass',
    delay = 0,
  ): void {
    if (!this.canPlay()) return;
    const ctx = getOrCreateAudioContext();
    if (!ctx || ctx.state !== 'running') return;

    const sampleRate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.55));
    }

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreqStart, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, filterFreqEnd), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    this.trackBuffer(src, gain);
    src.start(now);
  }

  beginTheater(): void {
    void resumeAudioContext();
    audioManager.duckBgm(true);
  }

  endTheater(): void {
    this.stopAll();
    audioManager.duckBgm(false);
  }

  playCrank(): void {
    audioManager.playSfx('sfx_gacha_crank');
    audioManager.triggerHaptic(22);
  }

  playChase(count: number): void {
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    // Wind whoosh down the alley
    this.playNoise(count > 1 ? 1.15 : 0.75, 420, 1450, vol * 0.45, 'bandpass', 0);
    // Rhythmic wooden footstep taps
    const steps = count > 1 ? 7 : 5;
    for (let i = 0; i < steps; i++) {
      this.playTone(175 + (i % 2) * 35, 95, 0.06, 'triangle', vol * 0.35, i * 0.14);
    }
  }

  playPondSplash(): void {
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    this.playNoise(0.32, 1100, 320, vol * 0.55, 'lowpass', 0);
    this.playTone(320, 140, 0.18, 'sine', vol * 0.4, 0.02);
  }

  playPillarPop(rarity: Rarity, index: number): void {
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    const baseFreq =
      rarity === 'SSR' ? 660 : rarity === 'SR' ? 540 : rarity === 'R' ? 440 : 350;
    const pitch = baseFreq + index * 24;
    this.playTone(pitch, pitch * 1.45, 0.16, 'sine', vol * 0.55, 0);
    if (rarity === 'SR' || rarity === 'SSR') {
      this.playTone(pitch * 1.5, pitch * 2.0, 0.22, 'triangle', vol * 0.35, 0.04);
    }
  }

  playCameoGasp(): void {
    audioManager.playSfx('sfx_char_gasp');
  }

  playTensionRiser(): void {
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    this.playTone(110, 440, 0.65, 'sawtooth', vol * 0.25, 0);
    this.playNoise(0.65, 300, 2200, vol * 0.3, 'bandpass', 0);
  }

  playHitstopVacuum(): void {
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    this.playTone(1680, 980, 0.12, 'sine', vol * 0.4, 0);
  }

  playThunderFakeoutSmash(): void {
    audioManager.playSfx('sfx_thunder_zap');
    audioManager.playSfx('sfx_gacha_ssr');
    audioManager.triggerHaptic(55);
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    // Sub-bass impact + temple bell resonance
    this.playTone(92, 36, 0.45, 'sine', vol * 0.85, 0);
    this.playTone(587.3, 587.3, 0.75, 'triangle', vol * 0.45, 0.05);
    this.playTone(1174.6, 1174.6, 0.65, 'sine', vol * 0.3, 0.06);
  }

  playDirectSsrFanfare(): void {
    audioManager.playSfx('sfx_gacha_ssr');
    audioManager.playSfx('sfx_coin_cascade');
    audioManager.triggerHaptic(40);
  }

  playSrChord(): void {
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    this.playTone(440, 440, 0.35, 'triangle', vol * 0.45, 0);
    this.playTone(554.37, 554.37, 0.35, 'triangle', vol * 0.4, 0.05);
    this.playTone(659.25, 659.25, 0.45, 'sine', vol * 0.45, 0.1);
  }

  playCommonChime(): void {
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    this.playTone(523.25, 659.25, 0.18, 'triangle', vol * 0.45, 0);
    this.playTone(783.99, 783.99, 0.25, 'sine', vol * 0.4, 0.09);
  }

  playSwarmRush(): void {
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    this.playNoise(0.36, 500, 2600, vol * 0.5, 'bandpass', 0);
    this.playTone(260, 720, 0.3, 'sine', vol * 0.4, 0);
  }

  playRatchetTick(charge: number): void {
    audioManager.triggerHaptic(10);
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    const base = 320 + Math.max(0, Math.min(1, charge)) * 420;
    this.playTone(base, base * 1.18, 0.055, 'triangle', vol * 0.48, 0);
    this.playNoise(0.035, 1600, 3400, vol * 0.25, 'highpass', 0);
  }

  playSpringBounce(): void {
    audioManager.triggerHaptic(14);
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    this.playTone(340, 190, 0.14, 'sine', vol * 0.42, 0);
    this.playTone(210, 290, 0.12, 'triangle', vol * 0.3, 0.09);
  }

  playLaunchBurst(): void {
    audioManager.playSfx('sfx_sword_whoosh');
    audioManager.triggerHaptic(32);
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    this.playTone(130, 56, 0.32, 'sine', vol * 0.72, 0);
    this.playNoise(0.45, 420, 3200, vol * 0.58, 'bandpass', 0.03);
    this.playTone(380, 980, 0.42, 'triangle', vol * 0.38, 0.04);
  }

  playCometShift(rarity: Rarity): void {
    audioManager.triggerHaptic(rarity === 'SSR' ? 35 : 18);
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    if (rarity === 'SSR') {
      this.playTone(523.25, 1046.5, 0.55, 'triangle', vol * 0.55, 0);
      this.playTone(659.25, 1318.5, 0.55, 'sine', vol * 0.45, 0.04);
      this.playTone(783.99, 1567.98, 0.65, 'sine', vol * 0.45, 0.09);
    } else if (rarity === 'SR') {
      this.playTone(440, 880, 0.42, 'triangle', vol * 0.45, 0);
      this.playTone(554.37, 1108.73, 0.45, 'sine', vol * 0.38, 0.06);
    } else {
      this.playTone(392, 587.33, 0.3, 'sine', vol * 0.32, 0);
    }
  }

  playCardFlip(rarity: Rarity): void {
    const vol = this.getVolumeScale();
    if (vol <= 0 || !this.canPlay()) return;
    // Crisp paper flick
    this.playNoise(0.08, 1800, 3200, vol * 0.4, 'highpass', 0);
    if (rarity === 'SSR') {
      this.playTone(659.25, 1318.5, 0.28, 'triangle', vol * 0.6, 0.02);
    } else if (rarity === 'SR') {
      this.playTone(523.25, 880, 0.2, 'triangle', vol * 0.45, 0.02);
    } else if (rarity === 'R') {
      this.playTone(440, 659.25, 0.15, 'sine', vol * 0.38, 0.02);
    } else {
      this.playTone(349.23, 440, 0.12, 'sine', vol * 0.3, 0.02);
    }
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
