import * as THREE from 'three';
import type {
  BlastSubWave,
  CascadeWave,
  Coord,
  CupEntity,
  DropWave,
  EndOfTurnCorruptionEvent,
  JokerTriggerEntry,
  OrderProgressState,
  ResidualCupSpawn,
  StageRunState,
  TurnResolution,
} from '../engine-v2';
import { coordKey } from '../engine-v2';
import { audioManager } from '../audio';
import {
  clearAndDisposeGroup,
  disposeObject3D,
} from '../scene/builders/dieCutStandeeBuilder';
import type { GameFeelCoordinator } from '../scene/diorama/gameFeel';
import type { JokerSlotVisualState } from '../scene/diorama/types';
import { getCellLocalPos, type V2LayoutMode } from './v2CameraFraming';
import {
  buildCupVisualSignature,
  createV2CupVisual,
  getOrCreateFloatingBadgeTexture,
} from './v2CupFactory';
import type { V2CupVisualRecord } from './V2DioramaController';

export const V2_PLAYBACK_HARD_CAP_MS = 3150;
const WALL_CLOCK_EMERGENCY_COMMIT_MS = 3300;

export interface V2PlaybackProgress {
  phase: 'BLAST' | 'DROP' | 'CASCADE' | 'CORRUPTION';
  label: string;
  displayedScore: number;
  cascadeWaveIndex: number;
  playbackSpeed: number;
}

export interface V2PlaybackHost {
  cupLayerGroup: THREE.Group;
  boardEffectsGroup: THREE.Group;
  cupVisuals: Map<string, V2CupVisualRecord>;
  getJokerSlotVisuals?: () => readonly JokerSlotVisualState[];
  gameFeel: GameFeelCoordinator;
  getLayoutMode: () => V2LayoutMode;
  isFloatingBombsStage?: () => boolean;
  isRipeOnlyStage?: () => boolean;
  isReducedMotion: () => boolean;
  getNowSec: () => number;
  onBossShieldHit?: (damage: number) => void;
  onProgress?: (progress: V2PlaybackProgress) => void;
  onComplete: (finalState: StageRunState, actualPlaybackMs: number) => void;
}

type PlaybackSegment =
  | {
      kind: 'BLAST_SUBWAVE';
      depth: number;
      subWaves: BlastSubWave[];
      popCoords: Coord[];
      iceCrackedCoords: readonly Coord[];
      iceBrokenCoords: readonly Coord[];
      mimiResidualSpawn: ResidualCupSpawn | null;
      bossShieldDamage: number;
      jokerTriggers: readonly JokerTriggerEntry[];
      scoreAfter: number;
      isFirstDepth: boolean;
      rawMs: number;
      durationSec: number;
    }
  | {
      kind: 'DROP';
      dropWave: DropWave;
      label: string;
      speed: number;
      rawMs: number;
      durationSec: number;
    }
  | {
      kind: 'CASCADE_POP';
      wave: CascadeWave;
      scoreAfter: number;
      rawMs: number;
      durationSec: number;
    }
  | {
      kind: 'CORRUPTION';
      event: EndOfTurnCorruptionEvent;
      rawMs: number;
      durationSec: number;
    };

interface ActivePopCup {
  cupId: string;
  group: THREE.Group;
  startY: number;
}

interface ActiveFallCup {
  rec: V2CupVisualRecord;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  isSpawn: boolean;
}

interface TransientRing {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
  maxScale: number;
  baseOpacity: number;
}

interface TransientBurst {
  points: THREE.Points;
  velocities: Float32Array;
  age: number;
  duration: number;
}

interface TransientBeam {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
}

interface ActiveJokerFlash {
  slotIndex: 0 | 1 | 2;
  delaySec: number;
  durationSec: number;
  ageSec: number;
  started: boolean;
  badgeText: string;
  slotKind: JokerTriggerEntry['slotKind'];
}

interface TransientFloatingBadge {
  mesh: THREE.Mesh;
  startY: number;
  age: number;
  duration: number;
}

/**
 * 確定性分波事件流播放狀態機（BlastWave → DropWave → CascadeWave[] → Corruption）：
 * - 依引擎 suggestedPlaybackSpeed (1.0x~2.5x) 後段加速
 * - 全域時間上限壓縮至 HARD_CAP_MS = 3250ms（並附牆鐘 3380ms 緊急收尾防抖），嚴守 <= 3.5 秒紅線
 * - 支援隨時 cancel() 徹底清除暫態特效、粒子與震屏，杜絕幽靈杯與狀態錯亂
 */
export class V2PlaybackRunner {
  private host: V2PlaybackHost;

  private active = false;
  private playStartMs = 0;
  private lastWallTickMs = 0;
  private rows = 5;
  private cols = 5;
  private ordersForVisuals: readonly OrderProgressState[] = [];
  private finalState: StageRunState | null = null;
  private currentDisplayedScore = 0;

  private segments: PlaybackSegment[] = [];
  private segIndex = 0;
  private segElapsedSec = 0;
  private segStarted = false;

  private activePops: ActivePopCup[] = [];
  private activeFalls: ActiveFallCup[] = [];
  private rings: TransientRing[] = [];
  private bursts: TransientBurst[] = [];
  private beams: TransientBeam[] = [];
  private jokerFlashes: ActiveJokerFlash[] = [];
  private floatingBadges: TransientFloatingBadge[] = [];

  constructor(host: V2PlaybackHost) {
    this.host = host;
  }

  public isPlaying(): boolean {
    return this.active;
  }

  /**
   * 立即中止播放中動畫，清除所有閃電／衝擊波／粒子暫態物件並重置震屏與 HitStop。
   */
  public cancel(): void {
    this.active = false;
    this.segments = [];
    this.segIndex = 0;
    this.segElapsedSec = 0;
    this.segStarted = false;
    this.finalState = null;

    // 清除任何正在消失或下落的暫態紀錄（剩餘杯體由外部同步對帳接管）
    this.activePops = [];
    this.activeFalls = [];
    this.clearTransientEffects();
    this.host.gameFeel.reset();
  }

  public start(params: {
    prevScore: number;
    finalState: StageRunState;
    resolution: TurnResolution;
  }): void {
    // 若上一輪殘留未收尾，先乾淨取消
    this.cancel();

    const { prevScore, finalState, resolution } = params;
    this.rows = finalState.board.rows;
    this.cols = finalState.board.cols;
    this.ordersForVisuals = finalState.orders;
    this.finalState = finalState;
    this.currentDisplayedScore = prevScore;

    const rawSegments = this.buildSegments(prevScore, resolution);
    const rawTotalMs = rawSegments.reduce((sum, s) => sum + s.rawMs, 0);
    const motionFactor = this.host.isReducedMotion() ? 0.55 : 1.0;
    const clampedTargetMs = V2_PLAYBACK_HARD_CAP_MS * motionFactor;
    const timeScale =
      rawTotalMs > clampedTargetMs ? clampedTargetMs / Math.max(1, rawTotalMs) : motionFactor;

    for (const seg of rawSegments) {
      seg.durationSec = Math.max(0.045, (seg.rawMs * timeScale) / 1000);
    }

    this.segments = rawSegments;
    this.segIndex = 0;
    this.segElapsedSec = 0;
    this.segStarted = false;
    this.active = true;
    this.playStartMs = performance.now();
    this.lastWallTickMs = this.playStartMs;

    if (this.segments.length === 0) {
      this.finishPlayback();
    }
  }

  private buildSegments(prevScore: number, resolution: TurnResolution): PlaybackSegment[] {
    const segments: PlaybackSegment[] = [];
    const { blastWave, initialDrop, cascadeWaves, endOfTurnCorruption } = resolution;

    // 1. BlastWave 依 waveDepth 分組（確保連環炸彈先閃光、於所屬層再爆破）
    const depthMap = new Map<number, BlastSubWave[]>();
    const sourceDepthByKey = new Map<string, number>();
    for (const sw of blastWave.subWaves) {
      const list = depthMap.get(sw.waveDepth) ?? [];
      list.push(sw);
      depthMap.set(sw.waveDepth, list);
      sourceDepthByKey.set(coordKey(sw.sourceCoord), sw.waveDepth);
    }

    const sortedDepths = Array.from(depthMap.keys()).sort((a, b) => a - b);
    const blastTotalMs = Math.max(220, blastWave.suggestedDurationMs);
    const totalWeights = sortedDepths.reduce((acc, d) => acc + (d === 0 ? 1.3 : 1.0), 0);
    const assignedClearKeys = new Set<string>();
    // 裂冰未破（2->1）之杯留場不下架，不得放入 popCoords 銷毀
    const crackedOnlyKeys = new Set<string>(blastWave.iceCrackedCoords.map((c) => coordKey(c)));
    const blastScoreAfter = prevScore + resolution.activeBlastScoreDelta;

    for (let i = 0; i < sortedDepths.length; i++) {
      const depth = sortedDepths[i];
      const subWaves = depthMap.get(depth)!;
      const popCoords: Coord[] = [];

      for (const sw of subWaves) {
        const srcKey = coordKey(sw.sourceCoord);
        if (!assignedClearKeys.has(srcKey) && !crackedOnlyKeys.has(srcKey)) {
          assignedClearKeys.add(srcKey);
          popCoords.push(sw.sourceCoord);
        }
        for (const c of sw.coveredCoords) {
          const k = coordKey(c);
          if (assignedClearKeys.has(k) || crackedOnlyKeys.has(k)) continue;
          // 若該格是更高波次連環引爆源頭，留待該層再爆
          const laterSourceDepth = sourceDepthByKey.get(k);
          if (laterSourceDepth !== undefined && laterSourceDepth > depth) continue;
          assignedClearKeys.add(k);
          popCoords.push(c);
        }
      }

      const weight = depth === 0 ? 1.3 : 1.0;
      const rawMs = Math.round((blastTotalMs * weight) / Math.max(1, totalWeights));
      segments.push({
        kind: 'BLAST_SUBWAVE',
        depth,
        subWaves,
        popCoords,
        iceCrackedCoords: i === 0 ? blastWave.iceCrackedCoords : [],
        iceBrokenCoords: i === 0 ? blastWave.iceBrokenCoords : [],
        mimiResidualSpawn: i === 0 ? blastWave.mimiResidualSpawn : null,
        bossShieldDamage: i === 0 ? blastWave.bossShieldDamage : 0,
        jokerTriggers: i === 0 ? blastWave.jokerTriggers : [],
        scoreAfter: blastScoreAfter,
        isFirstDepth: i === 0,
        rawMs,
        durationSec: rawMs / 1000,
      });
    }

    // 2. InitialDrop 重力掉落與新原料補滿
    if (initialDrop.falls.length > 0 || initialDrop.spawns.length > 0) {
      const dropMs = Math.max(180, initialDrop.suggestedDurationMs);
      segments.push({
        kind: 'DROP',
        dropWave: initialDrop,
        label: '重力補料',
        speed: 1.0,
        rawMs: dropMs,
        durationSec: dropMs / 1000,
      });
    }

    // 3. CascadeWave[]（依 suggestedPlaybackSpeed 1.0x ~ 2.5x 逐波加速）
    let runningScore = blastScoreAfter;
    for (const cw of cascadeWaves) {
      runningScore += cw.waveScore;
      const totalWaveMs = Math.max(160, cw.suggestedDurationMs);
      const hasFollowDrop =
        cw.followUpDrop.falls.length > 0 || cw.followUpDrop.spawns.length > 0;
      const popMs = hasFollowDrop ? Math.round(totalWaveMs * 0.54) : totalWaveMs;
      const dropMs = hasFollowDrop ? Math.max(100, totalWaveMs - popMs) : 0;

      segments.push({
        kind: 'CASCADE_POP',
        wave: cw,
        scoreAfter: runningScore,
        rawMs: popMs,
        durationSec: popMs / 1000,
      });

      if (hasFollowDrop) {
        segments.push({
          kind: 'DROP',
          dropWave: cw.followUpDrop,
          label: `天降補料 ×${cw.suggestedPlaybackSpeed.toFixed(1)}`,
          speed: cw.suggestedPlaybackSpeed,
          rawMs: dropMs,
          durationSec: dropMs / 1000,
        });
      }
    }

    // 4. Boss 回合末汙染演出（僅於確實有汙染事件時播放）
    if (
      endOfTurnCorruption &&
      (endOfTurnCorruption.tickedCoords.length > 0 ||
        endOfTurnCorruption.eruptedSludgeCoords.length > 0 ||
        endOfTurnCorruption.spreadCoords.length > 0 ||
        endOfTurnCorruption.newlyInjectedCoords.length > 0)
    ) {
      segments.push({
        kind: 'CORRUPTION',
        event: endOfTurnCorruption,
        rawMs: 220,
        durationSec: 0.22,
      });
    }

    return segments;
  }

  public update(realDt: number): void {
    const nowMs = performance.now();
    const wallDt =
      this.active && this.lastWallTickMs > 0
        ? Math.max(0, (nowMs - this.lastWallTickMs) / 1000)
        : realDt;
    this.lastWallTickMs = nowMs;

    this.updateTransientEffects(Math.min(0.25, wallDt));
    if (!this.active) return;

    // 牆鐘硬防線：即使軟體 WebGL 掉幀，也絕不突破 3.5 秒上限
    if (nowMs - this.playStartMs >= WALL_CLOCK_EMERGENCY_COMMIT_MS) {
      this.finishPlayback();
      return;
    }

    // 採用真實單調牆鐘步進，避免低 FPS 裝置因 dt 夾限導致演出拉長破 3.5 秒
    let remainingDt = wallDt;
    let safetyGuard = 0;

    while (this.active && remainingDt >= 0 && safetyGuard < 16) {
      safetyGuard += 1;
      if (this.segIndex >= this.segments.length) {
        this.finishPlayback();
        return;
      }

      const seg = this.segments[this.segIndex];
      if (!this.segStarted) {
        this.enterSegment(seg);
        this.segStarted = true;
      }

      const timeLeft = seg.durationSec - this.segElapsedSec;
      const step = Math.min(remainingDt, Math.max(0, timeLeft));
      this.segElapsedSec += step;
      remainingDt -= step;

      const t = Math.min(1, this.segElapsedSec / Math.max(0.001, seg.durationSec));
      this.tickSegment(seg, t);

      if (this.segElapsedSec >= seg.durationSec - 1e-5) {
        this.exitSegment(seg);
        this.segIndex += 1;
        this.segElapsedSec = 0;
        this.segStarted = false;
      } else {
        break;
      }
    }
  }

  private findCupRecordAt(coord: Coord): V2CupVisualRecord | null {
    for (const rec of this.host.cupVisuals.values()) {
      if (rec.row === coord.row && rec.col === coord.col) return rec;
    }
    return null;
  }

  private enterSegment(seg: PlaybackSegment): void {
    const nowSec = this.host.getNowSec();

    if (seg.kind === 'BLAST_SUBWAVE') {
      this.activePops = [];
      if (seg.isFirstDepth) {
        this.currentDisplayedScore = seg.scoreAfter;
        // 啟動 3 法寶左→右 90ms stagger 並行快閃（<= 320ms，疊入主爆發期間零額外拖延）
        let triggerIdx = 0;
        for (const jt of seg.jokerTriggers) {
          if (!jt.triggered) continue;
          this.jokerFlashes.push({
            slotIndex: jt.slotIndex,
            delaySec: triggerIdx * 0.09,
            durationSec: 0.14,
            ageSec: 0,
            started: false,
            badgeText: jt.badgeText,
            slotKind: jt.slotKind,
          });
          triggerIdx += 1;
        }

        // 碎冰裂冰與破冰冰晶粒子回饋
        for (const c of seg.iceCrackedCoords) {
          const pos = getCellLocalPos(c.row, c.col, this.rows, this.cols, 0.32);
          this.spawnShockwaveRing(pos, 0x7fd8ff, 1.28, 0.24);
          this.spawnBurstParticles(pos, 0xa8ecff, 12);
        }
        for (const c of seg.iceBrokenCoords) {
          const pos = getCellLocalPos(c.row, c.col, this.rows, this.cols, 0.32);
          this.spawnShockwaveRing(pos, 0x45c8ff, 1.55, 0.26);
          this.spawnBurstParticles(pos, 0xd4f6ff, 16);
        }

        if (seg.bossShieldDamage > 0) {
          this.host.onBossShieldHit?.(seg.bossShieldDamage);
        }
      }
      const isChain = seg.depth > 0;
      this.host.onProgress?.({
        phase: 'BLAST',
        label: isChain ? `⚡ 連環引爆 第 ${seg.depth + 1} 波` : '出餐引爆！',
        displayedScore: this.currentDisplayedScore,
        cascadeWaveIndex: 0,
        playbackSpeed: 1.0,
      });

      audioManager.playSfx(isChain ? 'sfx_thunder_zap' : 'sfx_shaker_shake');
      this.host.gameFeel.triggerFeedback(
        isChain || seg.popCoords.length >= 6 ? 'large' : 'medium',
        nowSec,
      );

      for (const sw of seg.subWaves) {
        const srcPos = getCellLocalPos(
          sw.sourceCoord.row,
          sw.sourceCoord.col,
          this.rows,
          this.cols,
          0.28,
        );
        this.spawnShockwaveRing(srcPos, isChain ? 0xff7b24 : 0xffd24c, 1.85, 0.28);
        this.spawnBurstParticles(srcPos, isChain ? 0xffe047 : 0xffa63f, 18);

        for (const target of sw.triggeredChainCoords) {
          const dstPos = getCellLocalPos(target.row, target.col, this.rows, this.cols, 0.44);
          this.spawnChainLightning(
            srcPos.clone().setY(0.44),
            dstPos,
            Math.max(0.16, seg.durationSec),
          );
        }
      }

      for (const coord of seg.popCoords) {
        const rec = this.findCupRecordAt(coord);
        const pos = getCellLocalPos(coord.row, coord.col, this.rows, this.cols, 0.27);
        this.spawnShockwaveRing(pos, 0xfff0a5, 1.15, 0.20);
        if (rec) {
          this.activePops.push({
            cupId: rec.cupId,
            group: rec.group,
            startY: rec.group.position.y,
          });
        }
      }
      return;
    }

    if (seg.kind === 'DROP') {
      this.activeFalls = [];
      const { dropWave } = seg;
      this.host.onProgress?.({
        phase: 'DROP',
        label: seg.label,
        displayedScore: this.currentDisplayedScore,
        cascadeWaveIndex: 0,
        playbackSpeed: seg.speed,
      });

      for (const fall of dropWave.falls) {
        const rec = this.host.cupVisuals.get(fall.cupId);
        if (!rec) continue;
        rec.row = fall.to.row;
        rec.col = fall.to.col;
        this.activeFalls.push({
          rec,
          startPos: getCellLocalPos(fall.from.row, fall.from.col, this.rows, this.cols, 0.235),
          endPos: getCellLocalPos(fall.to.row, fall.to.col, this.rows, this.cols, 0.235),
          isSpawn: false,
        });
      }

      const layoutMode = this.host.getLayoutMode();
      const floatingBombs = Boolean(this.host.isFloatingBombsStage?.());
      const ripeOnly = Boolean(this.host.isRipeOnlyStage?.());
      for (const spawn of dropWave.spawns) {
        const cup: CupEntity = {
          id: spawn.cupId,
          kind: spawn.kind,
          tier: 1,
          corruptionCountdown: null,
          iceLayers: 0,
        };
        const group = createV2CupVisual({
          cup,
          orders: this.ordersForVisuals,
          layoutMode,
          floatingBombs,
          ripeOnlyForCounterBonus: ripeOnly,
        });
        const endPos = getCellLocalPos(spawn.to.row, spawn.to.col, this.rows, this.cols, 0.235);
        const startPos = getCellLocalPos(
          -spawn.spawnRowOffset,
          spawn.to.col,
          this.rows,
          this.cols,
          0.56,
        );
        group.position.copy(startPos);
        this.host.cupLayerGroup.add(group);

        const rec: V2CupVisualRecord = {
          cupId: cup.id,
          cup,
          group,
          row: spawn.to.row,
          col: spawn.to.col,
          signature: buildCupVisualSignature(cup, false, layoutMode),
          bouncePhase: 0,
        };
        this.host.cupVisuals.set(cup.id, rec);
        this.activeFalls.push({
          rec,
          startPos,
          endPos,
          isSpawn: true,
        });
      }
      return;
    }

    if (seg.kind === 'CASCADE_POP') {
      this.activePops = [];
      this.currentDisplayedScore = seg.scoreAfter;
      this.host.onProgress?.({
        phase: 'CASCADE',
        label: `天降連消 ×${seg.wave.waveIndex + 1} (${seg.wave.suggestedPlaybackSpeed.toFixed(1)}x)`,
        displayedScore: this.currentDisplayedScore,
        cascadeWaveIndex: seg.wave.waveIndex + 1,
        playbackSpeed: seg.wave.suggestedPlaybackSpeed,
      });

      audioManager.playSfx('sfx_merge_pop', { comboStep: seg.wave.waveIndex + 2 });
      this.host.gameFeel.triggerFeedback('small', nowSec);

      for (const coord of seg.wave.clearedCoords) {
        const pos = getCellLocalPos(coord.row, coord.col, this.rows, this.cols, 0.27);
        this.spawnShockwaveRing(pos, 0x84e8b0, 1.25, Math.max(0.14, seg.durationSec));
        this.spawnBurstParticles(pos, 0xfff0a5, 10);
        const rec = this.findCupRecordAt(coord);
        if (rec) {
          this.activePops.push({
            cupId: rec.cupId,
            group: rec.group,
            startY: rec.group.position.y,
          });
        }
      }
      return;
    }

    if (seg.kind === 'CORRUPTION') {
      this.host.onProgress?.({
        phase: 'CORRUPTION',
        label: 'Boss 黑暗汙染蔓延',
        displayedScore: this.currentDisplayedScore,
        cascadeWaveIndex: 0,
        playbackSpeed: 1.0,
      });
      audioManager.playSfx('sfx_dark_recipe');
      this.host.gameFeel.triggerFeedback('small', nowSec);

      const allCoords = [
        ...seg.event.tickedCoords,
        ...seg.event.eruptedSludgeCoords,
        ...seg.event.spreadCoords,
        ...seg.event.newlyInjectedCoords,
      ];
      for (const c of allCoords) {
        const pos = getCellLocalPos(c.row, c.col, this.rows, this.cols, 0.28);
        this.spawnShockwaveRing(pos, 0x9b5de5, 1.35, 0.24);
        this.spawnBurstParticles(pos, 0xc77dff, 8);
      }
    }
  }

  private tickSegment(seg: PlaybackSegment, t: number): void {
    if (seg.kind === 'BLAST_SUBWAVE' || seg.kind === 'CASCADE_POP') {
      // 前 30% 微膨脹，後 70% 快速爆裂縮小消失
      for (const item of this.activePops) {
        if (t < 0.3) {
          const s = 1 + (t / 0.3) * 0.24;
          item.group.scale.setScalar(s);
          item.group.position.y = item.startY + (t / 0.3) * 0.14;
        } else {
          const k = (t - 0.3) / 0.7;
          const s = Math.max(0.01, 1.24 * (1 - k * k));
          item.group.scale.setScalar(s);
          item.group.position.y = item.startY + 0.14 + k * 0.22;
        }
      }
      return;
    }

    if (seg.kind === 'DROP') {
      // 重力加速下落（easeInQuad）＋ 末端落地微壓縮彈跳
      const fallT = Math.min(1, t / 0.84);
      const gravityEase = fallT * fallT;
      const bounceT = t > 0.84 ? (t - 0.84) / 0.16 : 0;

      for (const f of this.activeFalls) {
        f.rec.group.position.lerpVectors(f.startPos, f.endPos, gravityEase);
        if (bounceT > 0 && !this.host.isReducedMotion()) {
          const squash = Math.sin(bounceT * Math.PI);
          f.rec.group.scale.set(1 + squash * 0.12, 1 - squash * 0.14, 1);
        } else {
          f.rec.group.scale.set(1, 1, 1);
        }
      }
    }
  }

  private exitSegment(seg: PlaybackSegment): void {
    if (seg.kind === 'BLAST_SUBWAVE' || seg.kind === 'CASCADE_POP') {
      for (const item of this.activePops) {
        const rec = this.host.cupVisuals.get(item.cupId);
        if (rec) {
          this.host.cupLayerGroup.remove(rec.group);
          disposeObject3D(rec.group);
          this.host.cupVisuals.delete(item.cupId);
        }
      }
      this.activePops = [];

      // 米米保溫留底：主杯清場後立即於原格生成降 1 階餘溫杯，供後續 DropWave 正常下沉或浮空定格
      if (seg.kind === 'BLAST_SUBWAVE' && seg.mimiResidualSpawn) {
        const { coord, cup } = seg.mimiResidualSpawn;
        const layoutMode = this.host.getLayoutMode();
        const floatingBombs = Boolean(this.host.isFloatingBombsStage?.());
        const ripeOnly = Boolean(this.host.isRipeOnlyStage?.());
        const group = createV2CupVisual({
          cup,
          orders: this.ordersForVisuals,
          layoutMode,
          floatingBombs,
          ripeOnlyForCounterBonus: ripeOnly,
        });
        const pos = getCellLocalPos(coord.row, coord.col, this.rows, this.cols, 0.235);
        group.position.copy(pos);
        this.host.cupLayerGroup.add(group);
        this.host.cupVisuals.set(cup.id, {
          cupId: cup.id,
          cup,
          group,
          row: coord.row,
          col: coord.col,
          signature: buildCupVisualSignature(cup, false, layoutMode, {
            floatingBombs,
            ripeOnlyForCounterBonus: ripeOnly,
          }),
          bouncePhase: 0.7,
        });
        this.spawnShockwaveRing(pos.clone().setY(0.28), 0xffb74d, 1.35, 0.24);
      }
      return;
    }

    if (seg.kind === 'DROP') {
      for (const f of this.activeFalls) {
        f.rec.group.position.copy(f.endPos);
        f.rec.group.scale.set(1, 1, 1);
      }
      this.activeFalls = [];
    }
  }

  private finishPlayback(): void {
    const finalState = this.finalState;
    const elapsedMs = Math.max(1, Math.round(performance.now() - this.playStartMs));

    this.active = false;
    this.segments = [];
    this.segIndex = 0;
    this.segElapsedSec = 0;
    this.segStarted = false;
    this.activePops = [];
    this.activeFalls = [];
    this.finalState = null;

    if (finalState) {
      this.host.onComplete(finalState, elapsedMs);
    }
  }

  // ============================================================================
  // 暫態 3D 特效（全數掛載於 boardEffectsGroup 繼承 s = 5/N 縮放）
  // ============================================================================

  private spawnShockwaveRing(
    pos: THREE.Vector3,
    colorHex: number,
    maxScale: number,
    duration: number,
  ): void {
    const geo = new THREE.RingGeometry(0.18, 0.38, 20);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: this.host.isReducedMotion() ? 0.45 : 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.copy(pos);
    mesh.scale.setScalar(0.35);
    this.host.boardEffectsGroup.add(mesh);
    this.rings.push({
      mesh,
      age: 0,
      duration,
      maxScale,
      baseOpacity: mat.opacity,
    });
  }

  private spawnBurstParticles(pos: THREE.Vector3, colorHex: number, count: number): void {
    if (this.host.isReducedMotion()) return;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = pos.x;
      positions[i * 3 + 1] = pos.y + 0.14;
      positions[i * 3 + 2] = pos.z;

      const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.21;
      const speed = 1.4 + (i % 4) * 0.45;
      velocities[i * 3] = Math.cos(angle) * speed;
      velocities[i * 3 + 1] = 1.9 + (i % 3) * 0.65;
      velocities[i * 3 + 2] = Math.sin(angle) * speed;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: colorHex,
      size: 0.16,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      toneMapped: false,
    });
    const points = new THREE.Points(geo, mat);
    this.host.boardEffectsGroup.add(points);
    this.bursts.push({
      points,
      velocities,
      age: 0,
      duration: 0.34,
    });
  }

  private spawnChainLightning(
    start: THREE.Vector3,
    end: THREE.Vector3,
    duration: number,
  ): void {
    const mid = start.clone().lerp(end, 0.5);
    mid.y += 0.52;
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const geo = new THREE.TubeGeometry(curve, 14, 0.048, 8, false);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffe047,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    this.host.boardEffectsGroup.add(mesh);
    this.beams.push({ mesh, age: 0, duration: Math.max(0.18, duration) });
  }

  private updateTransientEffects(dt: number): void {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const t = Math.min(1, r.age / r.duration);
      r.mesh.scale.setScalar(0.35 + (r.maxScale - 0.35) * (1 - (1 - t) * (1 - t)));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = r.baseOpacity * (1 - t);
      if (r.age >= r.duration) {
        this.host.boardEffectsGroup.remove(r.mesh);
        disposeObject3D(r.mesh);
        this.rings.splice(i, 1);
      }
    }

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      const posAttr = b.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let p = 0; p < posAttr.count; p++) {
        const vx = b.velocities[p * 3];
        const vy = b.velocities[p * 3 + 1] - 6.8 * b.age;
        const vz = b.velocities[p * 3 + 2];
        posAttr.setXYZ(
          p,
          posAttr.getX(p) + vx * dt,
          Math.max(0.24, posAttr.getY(p) + vy * dt),
          posAttr.getZ(p) + vz * dt,
        );
      }
      posAttr.needsUpdate = true;
      const t = Math.min(1, b.age / b.duration);
      (b.points.material as THREE.PointsMaterial).opacity = 0.95 * (1 - t);
      if (b.age >= b.duration) {
        this.host.boardEffectsGroup.remove(b.points);
        disposeObject3D(b.points);
        this.bursts.splice(i, 1);
      }
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.age += dt;
      const t = Math.min(1, b.age / b.duration);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = 0.98 * (1 - t * t);
      if (b.age >= b.duration) {
        this.host.boardEffectsGroup.remove(b.mesh);
        disposeObject3D(b.mesh);
        this.beams.splice(i, 1);
      }
    }

    // 3 法寶左→右 90ms stagger 並行快閃與浮字更新
    const slots = this.host.getJokerSlotVisuals?.() ?? [];
    for (let i = this.jokerFlashes.length - 1; i >= 0; i--) {
      const jf = this.jokerFlashes[i];
      jf.ageSec += dt;
      if (jf.ageSec < jf.delaySec) continue;
      const slot = slots[jf.slotIndex];
      const localAge = jf.ageSec - jf.delaySec;

      if (!jf.started) {
        jf.started = true;
        audioManager.playSfx('sfx_merge_pop', { comboStep: jf.slotIndex + 1 });
        if (slot) {
          const anchor = slot.worldPos.clone();
          this.spawnShockwaveRing(
            new THREE.Vector3(anchor.x, 0.22, anchor.z),
            jf.slotKind === 'conditional_mult'
              ? 0xff5a45
              : jf.slotKind === 'build_mult'
              ? 0xffc83b
              : 0x62d98f,
            0.95,
            0.22,
          );
          if (jf.badgeText) {
            this.spawnFloatingJokerBadge(anchor, jf.badgeText, jf.slotKind);
          }
        }
      }

      const t = Math.min(1, localAge / Math.max(0.02, jf.durationSec));
      if (slot?.figGroup) {
        const pulse = Math.sin(t * Math.PI);
        const s = 1 + (this.host.isReducedMotion() ? 0.08 : 0.28) * pulse;
        slot.figGroup.scale.setScalar(s);
        slot.figGroup.position.y = 0.2 + (this.host.isReducedMotion() ? 0.04 : 0.16) * pulse;
      }

      if (t >= 1) {
        if (slot?.figGroup) {
          slot.figGroup.scale.setScalar(1);
          slot.figGroup.position.y = 0.2;
        }
        this.jokerFlashes.splice(i, 1);
      }
    }

    for (let i = this.floatingBadges.length - 1; i >= 0; i--) {
      const fb = this.floatingBadges[i];
      fb.age += dt;
      const t = Math.min(1, fb.age / fb.duration);
      fb.mesh.position.y = fb.startY + t * 0.42;
      (fb.mesh.material as THREE.MeshBasicMaterial).opacity =
        t < 0.65 ? 1 : Math.max(0, 1 - (t - 0.65) / 0.35);
      if (fb.age >= fb.duration) {
        this.host.boardEffectsGroup.remove(fb.mesh);
        disposeObject3D(fb.mesh);
        this.floatingBadges.splice(i, 1);
      }
    }
  }

  private spawnFloatingJokerBadge(
    anchor: THREE.Vector3,
    text: string,
    slotKind: JokerTriggerEntry['slotKind'],
  ): void {
    const bgHex =
      slotKind === 'conditional_mult'
        ? '#D93B2B'
        : slotKind === 'build_mult'
        ? '#E69A24'
        : '#2C9A5E';
    const tex = getOrCreateFloatingBadgeTexture(
      `joker_float_${slotKind}_${text}`,
      text,
      bgHex,
      '#4A3525',
      '#FFFDF7',
    );
    if (!tex) return;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.32),
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 1,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    mesh.rotation.x = -0.52;
    mesh.position.set(anchor.x, 0.92, anchor.z + 0.06);
    mesh.renderOrder = 18;
    this.host.boardEffectsGroup.add(mesh);
    this.floatingBadges.push({
      mesh,
      startY: 0.92,
      age: 0,
      duration: 0.48,
    });
  }

  private clearTransientEffects(): void {
    const slots = this.host.getJokerSlotVisuals?.() ?? [];
    for (const slot of slots) {
      if (slot.figGroup) {
        slot.figGroup.scale.setScalar(1);
        slot.figGroup.position.y = 0.2;
      }
    }
    this.jokerFlashes = [];
    this.floatingBadges = [];
    this.rings = [];
    this.bursts = [];
    this.beams = [];
    clearAndDisposeGroup(this.host.boardEffectsGroup);
  }

  public dispose(): void {
    this.cancel();
  }
}
