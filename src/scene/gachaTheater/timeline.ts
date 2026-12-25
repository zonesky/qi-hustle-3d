export type EasingName =
  | 'linear'
  | 'power2Out'
  | 'power3Out'
  | 'power4In'
  | 'power4Out'
  | 'expoIn'
  | 'backOut'
  | 'sineInOut';

export function evaluateEase(name: EasingName, t: number): number {
  const x = Math.max(0, Math.min(1, t));
  if (x === 0) return 0;
  if (x === 1) return 1;
  switch (name) {
    case 'linear':
      return x;
    case 'power2Out':
      return 1 - (1 - x) * (1 - x);
    case 'power3Out':
      return 1 - Math.pow(1 - x, 3);
    case 'power4In':
      return Math.pow(x, 4);
    case 'power4Out':
      return 1 - Math.pow(1 - x, 4);
    case 'expoIn':
      return x === 0 ? 0 : Math.pow(2, 10 * (x - 1));
    case 'backOut': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    case 'sineInOut':
      return -(Math.cos(Math.PI * x) - 1) / 2;
  }
}

export type TimelineOffset = number | string;

export interface TweenOptions {
  ease?: EasingName;
  onUpdate?: () => void;
  [prop: string]: number | string | (() => void) | undefined;
}

interface TweenEntry {
  target: Record<string, number>;
  startTime: number;
  duration: number;
  ease: EasingName;
  from: Record<string, number> | null;
  to: Record<string, number>;
  resolvedFrom: Record<string, number> | null;
  completed: boolean;
  onUpdate?: () => void;
}

interface CallbackEntry {
  at: number;
  fn: () => void;
  fired: boolean;
}

/**
 * Zero-dependency deterministic timeline engine for the 3D Gacha Theater.
 * Supports labels, relative/absolute offsets, hitstop freezing, one-shot callbacks,
 * and clean seeking (skipping intermediate callbacks).
 */
export class GachaTimeline {
  private time = 0;
  private cursor = 0;
  private totalDuration = 0;
  private frozen = false;
  private killed = false;
  private labels = new Map<string, number>();
  private tweens: TweenEntry[] = [];
  private callbacks: CallbackEntry[] = [];

  private resolveTime(offset?: TimelineOffset): number {
    if (offset === undefined) return this.cursor;
    if (typeof offset === 'number') return Math.max(0, offset);

    const trimmed = offset.trim();
    if (trimmed.startsWith('+=')) {
      const delta = Number(trimmed.slice(2));
      return Math.max(0, this.cursor + (Number.isFinite(delta) ? delta : 0));
    }
    if (trimmed.startsWith('-=')) {
      const delta = Number(trimmed.slice(2));
      return Math.max(0, this.cursor - (Number.isFinite(delta) ? delta : 0));
    }

    const plusIdx = trimmed.indexOf('+');
    if (plusIdx > 0) {
      const label = trimmed.slice(0, plusIdx).trim();
      const delta = Number(trimmed.slice(plusIdx + 1));
      const base = this.labels.get(label) ?? this.cursor;
      return Math.max(0, base + (Number.isFinite(delta) ? delta : 0));
    }

    const minusIdx = trimmed.indexOf('-');
    if (minusIdx > 0) {
      const label = trimmed.slice(0, minusIdx).trim();
      const delta = Number(trimmed.slice(minusIdx + 1));
      const base = this.labels.get(label) ?? this.cursor;
      return Math.max(0, base - (Number.isFinite(delta) ? delta : 0));
    }

    return this.labels.get(trimmed) ?? this.cursor;
  }

  private extractNumericProps(props: TweenOptions): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [key, val] of Object.entries(props)) {
      if (key === 'ease' || key === 'onUpdate') continue;
      if (typeof val === 'number' && Number.isFinite(val)) {
        out[key] = val;
      }
    }
    return out;
  }

  addLabel(name: string, offset?: TimelineOffset): this {
    if (this.killed) return this;
    const at = this.resolveTime(offset);
    this.labels.set(name, at);
    this.cursor = Math.max(this.cursor, at);
    this.totalDuration = Math.max(this.totalDuration, at);
    return this;
  }

  to(
    target: unknown,
    duration: number,
    props: TweenOptions,
    offset?: TimelineOffset,
  ): this {
    if (this.killed) return this;
    const startTime = this.resolveTime(offset);
    const dur = Math.max(0.0001, duration);
    const numericTo = this.extractNumericProps(props);
    this.tweens.push({
      target: target as Record<string, number>,
      startTime,
      duration: dur,
      ease: props.ease ?? 'power2Out',
      from: null,
      to: numericTo,
      resolvedFrom: null,
      completed: false,
      onUpdate: props.onUpdate,
    });
    const endTime = startTime + dur;
    this.cursor = Math.max(this.cursor, endTime);
    this.totalDuration = Math.max(this.totalDuration, endTime);
    return this;
  }

  fromTo(
    target: unknown,
    duration: number,
    fromProps: Record<string, number>,
    toProps: TweenOptions,
    offset?: TimelineOffset,
  ): this {
    if (this.killed) return this;
    const startTime = this.resolveTime(offset);
    const dur = Math.max(0.0001, duration);
    const numericTo = this.extractNumericProps(toProps);
    const numericFrom: Record<string, number> = {};
    for (const [k, v] of Object.entries(fromProps)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        numericFrom[k] = v;
      }
    }
    this.tweens.push({
      target: target as Record<string, number>,
      startTime,
      duration: dur,
      ease: toProps.ease ?? 'power2Out',
      from: numericFrom,
      to: numericTo,
      resolvedFrom: { ...numericFrom },
      completed: false,
      onUpdate: toProps.onUpdate,
    });
    const endTime = startTime + dur;
    this.cursor = Math.max(this.cursor, endTime);
    this.totalDuration = Math.max(this.totalDuration, endTime);
    return this;
  }

  call(fn: () => void, offset?: TimelineOffset): this {
    if (this.killed) return this;
    const at = this.resolveTime(offset);
    this.callbacks.push({ at, fn, fired: false });
    this.callbacks.sort((a, b) => a.at - b.at);
    this.cursor = Math.max(this.cursor, at);
    this.totalDuration = Math.max(this.totalDuration, at);
    return this;
  }

  setFrozen(frozen: boolean): void {
    this.frozen = frozen;
  }

  isFrozen(): boolean {
    return this.frozen;
  }

  getTime(): number {
    return this.time;
  }

  getDuration(): number {
    return this.totalDuration;
  }

  getLabelTime(label: string): number | undefined {
    return this.labels.get(label);
  }

  isComplete(): boolean {
    return this.killed || this.time >= this.totalDuration;
  }

  advance(dt: number): void {
    if (this.killed || this.frozen) return;
    const safeDt = Math.max(0, dt);
    const nextTime = Math.min(this.totalDuration, this.time + safeDt);
    this.time = nextTime;

    this.applyTweensAt(nextTime);

    for (const cb of this.callbacks) {
      if (!cb.fired && cb.at <= nextTime + 1e-6) {
        cb.fired = true;
        cb.fn();
        if (this.killed) return;
      }
    }
  }

  seek(labelOrTime: string | number): void {
    if (this.killed) return;
    const targetTime =
      typeof labelOrTime === 'string'
        ? (this.labels.get(labelOrTime) ?? this.totalDuration)
        : Math.max(0, Math.min(this.totalDuration, labelOrTime));

    // Skip intermediate callbacks cleanly when seeking forward
    for (const cb of this.callbacks) {
      if (cb.at < targetTime - 1e-6) {
        cb.fired = true;
      }
    }

    this.time = targetTime;
    this.applyTweensAt(targetTime);

    // Fire callbacks placed exactly at targetTime if not yet fired
    for (const cb of this.callbacks) {
      if (!cb.fired && Math.abs(cb.at - targetTime) <= 1e-6) {
        cb.fired = true;
        cb.fn();
        if (this.killed) return;
      }
    }
  }

  private applyTweensAt(t: number): void {
    for (const tw of this.tweens) {
      if (t < tw.startTime) continue;

      if (!tw.resolvedFrom) {
        const snap: Record<string, number> = {};
        for (const key of Object.keys(tw.to)) {
          const cur = tw.target[key];
          snap[key] = typeof cur === 'number' && Number.isFinite(cur) ? cur : 0;
        }
        tw.resolvedFrom = snap;
      }

      const rawProgress = (t - tw.startTime) / tw.duration;
      const clamped = Math.max(0, Math.min(1, rawProgress));
      if (tw.completed && clamped >= 1) continue;

      const eased = evaluateEase(tw.ease, clamped);
      for (const [key, endVal] of Object.entries(tw.to)) {
        const startVal = tw.resolvedFrom[key] ?? 0;
        tw.target[key] = startVal + (endVal - startVal) * eased;
      }
      tw.onUpdate?.();

      if (clamped >= 1) {
        tw.completed = true;
      }
    }
  }

  kill(): void {
    this.killed = true;
    this.tweens = [];
    this.callbacks = [];
    this.labels.clear();
  }
}
