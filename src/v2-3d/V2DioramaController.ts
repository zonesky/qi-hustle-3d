import * as THREE from 'three';
import type {
  BlastPreview,
  CaptainId,
  Coord,
  CupEntity,
  OrderProgressState,
  StageRunState,
  TurnResolution,
} from '../engine-v2';
import {
  CAPTAIN_PROFILES,
  STAGE_CONFIGS,
  doesCupMatchUnfinishedOrder,
} from '../engine-v2';
import { getAssetEntry } from '../data';
import { resolveCharacterStandeeAsset } from '../data/gacha';
import type { CharacterLoadout } from '../types/cosmetics';
import { audioManager } from '../audio';
import {
  DisposalRegistry,
  getRendererMemorySnapshot,
  type RendererMemorySnapshot,
} from '../scene/core/disposalRegistry';
import {
  applyMountRiderTransformToStandee,
  clearAndDisposeGroup,
  createCosmeticsOverlayGroup,
  createDieCutPapercraftMesh,
  disposeObject3D,
  updateDieCutStandeeTexturePath,
} from '../scene/builders/dieCutStandeeBuilder';
import {
  GachaTheaterController,
  type GachaTheaterCallbacks,
} from '../scene/gachaTheater/GachaTheaterController';
import type { GachaTheaterPlan } from '../scene/gachaTheater/director';
import {
  buildEnvironmentStage,
  STAGE_METRICS,
  updateStageAmbience,
  type StageAmbienceRig,
} from '../scene/diorama/stageBuilder';
import { DioramaLightingRig } from '../scene/diorama/lightingRig';
import {
  detectRecommendedPostFxQuality,
  DioramaPostFx,
} from '../scene/diorama/dioramaPostFx';
import {
  rebuildBoardFrame,
  rebuildJokerShelf,
} from '../scene/diorama/boardAndShelfBuilder';
import {
  evaluateOvershootPopScale,
  GameFeelCoordinator,
} from '../scene/diorama/gameFeel';
import { resetSharedGlbPropLoader } from '../scene/diorama/glbPropLoader';
import { setTextureMaxAnisotropy } from '../scene/textures/textureCache';
import type { CellVisualState, JokerSlotVisualState } from '../scene/diorama/types';
import {
  getCellLocalPos,
  getCellWorldPos,
  getV2BoardRootZOffset,
  getV2BoardScale,
  solveV2CameraFraming,
  type V2FramingResult,
  type V2LayoutMode,
  type V2SafeAreaInsets,
  type V2ScreenRect,
} from './v2CameraFraming';
import {
  buildCupVisualSignature,
  createV2CupVisual,
  rebuildBlastPreviewVisuals,
  setCupPreviewHighlightState,
} from './v2CupFactory';
import { V2DragController } from './v2DragController';
import {
  V2PlaybackRunner,
  type V2PlaybackProgress,
} from './v2PlaybackRunner';

export interface V2CupVisualRecord {
  cupId: string;
  cup: CupEntity;
  group: THREE.Group;
  row: number;
  col: number;
  signature: string;
  bouncePhase: number;
}

export interface V2SceneLayoutInfo {
  layoutMode: V2LayoutMode;
  boardScreenRect: V2ScreenRect;
  safeRect: V2ScreenRect;
  viewportWidth: number;
  viewportHeight: number;
}

export interface V2DioramaCallbacks {
  onMerge?: (from: Coord, to: Coord) => void;
  onSelectTarget?: (target: Coord) => void;
  onClearSelection?: () => void;
  onFeedbackHint?: (message: string) => void;
  onPlaybackProgress?: (progress: V2PlaybackProgress) => void;
  onPlaybackComplete?: (finalState: StageRunState, actualPlaybackMs: number) => void;
  onLayoutChange?: (info: V2SceneLayoutInfo) => void;
  onGachaMachineClick?: () => void;
  onWebGLFailed?: () => void;
}

/**
 * V2 主線 3D 控制器：
 * 組合微縮茶舖舞台、燈光、PostFX 與檜木棋盤框，並以 boardRootGroup 統一承載 s = 5/N 縮放。
 */
export class V2DioramaController {
  private container: HTMLElement;
  private callbacks: V2DioramaCallbacks;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer | null = null;
  private lightingRig: DioramaLightingRig | null = null;
  private postFx: DioramaPostFx | null = null;
  private disposals = new DisposalRegistry();
  private timer = new THREE.Timer();
  private gameFeel: GameFeelCoordinator;

  private rootGroup = new THREE.Group();
  private shopStageGroup = new THREE.Group();
  /** 統一承載 5×5 / 6×6 等比縮放 s = 5/N 與 Z 補償，所有棋盤物件/杯體/拖曳代理/特效皆掛於此空間下 */
  private boardRootGroup = new THREE.Group();
  private boardFrameGroup = new THREE.Group();
  private jokerShelfGroup = new THREE.Group();
  private boardGroup = new THREE.Group();
  private cupLayerGroup = new THREE.Group();
  private previewGroup = new THREE.Group();
  private dragLayerGroup = new THREE.Group();
  private boardEffectsGroup = new THREE.Group();

  private dragController: V2DragController | null = null;
  private playbackRunner: V2PlaybackRunner | null = null;
  private inputLocked = false;

  private cellVisuals = new Map<string, CellVisualState>();
  private jokerSlotVisuals: JokerSlotVisualState[] = [];
  private jokerGlowMeshes: THREE.Mesh[] = [];
  private triggeredJokerSlots = new Set<number>();
  private lastEquippedJokersSig = '';
  private cupVisuals = new Map<string, V2CupVisualRecord>();
  private previewActive = false;
  private previewSolidKeys = new Set<string>();
  private lastState: StageRunState | null = null;
  private lastPreviewSignature = '';
  private boboGroup: THREE.Group | null = null;
  private boboStandeeMesh: THREE.Object3D | null = null;
  private captainCosmeticsOverlay: THREE.Group | null = null;
  private cosmeticLoadoutsByCaptain: Partial<Record<CaptainId, CharacterLoadout>> = {};
  private lastCaptainCosmeticSig = '';
  private boboStepCrate: THREE.Group | null = null;
  private landladyBossGroup: THREE.Group | null = null;
  private landladyHitPhase = 0;
  private gachaMachineGroup: THREE.Group | null = null;
  private gachaHoverHaloMat: THREE.MeshBasicMaterial | null = null;
  private gachaHoverIntensity = 0;
  private gachaMachineHovered = false;
  private gachaInteractionLocked = false;
  private gachaRaycaster = new THREE.Raycaster();
  private gachaPointerDownPos: { x: number; y: number } | null = null;
  private activeGachaTheater: GachaTheaterController | null = null;
  private raceBoardGroup: THREE.Group | null = null;
  private dustPoints: THREE.Points | null = null;
  private stageAmbienceRig: StageAmbienceRig | null = null;

  private rows = 5;
  private cols = 5;
  private currentCaptainId: CaptainId = 'bobo';
  private framing: V2FramingResult | null = null;
  private reducedMotion = false;
  private isSoftwareRenderer = false;
  private lastSoftwareRenderMs = 0;
  private simElapsed = 0;
  private disposed = false;
  private unsubscribeAudioSettings: (() => void) | null = null;

  constructor(container: HTMLElement, callbacks: V2DioramaCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    const prefersReduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const initialAudio = audioManager.getSettings();
    this.reducedMotion = prefersReduced || initialAudio.reduceCameraMotion;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x3c4557);
    this.scene.fog = new THREE.Fog(0x4b434b, 26, 54);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(30, width / height, 0.5, 80);

    this.gameFeel = new GameFeelCoordinator({
      shakeStrength: prefersReduced ? 0 : initialAudio.shakeStrength,
      reduceFlashing: prefersReduced || initialAudio.reduceFlashing,
      reduceCameraMotion: this.reducedMotion,
    });
    this.unsubscribeAudioSettings = audioManager.subscribeSettings((settings) => {
      const reduced = prefersReduced || settings.reduceCameraMotion;
      this.reducedMotion = reduced;
      this.postFx?.setOptions({ reducedMotion: reduced || settings.reduceFlashing });
      this.gameFeel.updateSettings({
        shakeStrength: prefersReduced ? 0 : settings.shakeStrength,
        reduceFlashing: prefersReduced || settings.reduceFlashing,
        reduceCameraMotion: reduced,
      });
    });

    let isCoarsePointer = false;
    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
      isCoarsePointer =
        typeof window !== 'undefined' &&
        (Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
          width / Math.max(1, height) < 0.8 ||
          height <= 500);
      try {
        const gl = this.renderer.getContext();
        const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
        const glRenderer = String(
          debugExt
            ? gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL)
            : gl.getParameter(gl.RENDERER),
        ).toLowerCase();
        this.isSoftwareRenderer =
          /swiftshader|llvmpipe|softpipe|software|basic render driver/.test(glRenderer);
      } catch {
        this.isSoftwareRenderer = false;
      }

      // 行動端 DPR 上限 1.5、桌機上限 2.0、軟體渲染 1.0（對齊 AGENTS.md）
      const maxDpr = this.isSoftwareRenderer ? 1.0 : isCoarsePointer ? 1.5 : 2.0;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      setTextureMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());
      this.renderer.setSize(width, height);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.06;
      this.renderer.domElement.style.display = 'block';
      this.renderer.domElement.style.width = '100%';
      this.renderer.domElement.style.height = '100%';
      this.renderer.domElement.style.touchAction = 'none';
      container.appendChild(this.renderer.domElement);
    } catch {
      this.callbacks.onWebGLFailed?.();
      return;
    }

    this.scene.add(this.rootGroup);
    this.rootGroup.add(this.shopStageGroup);
    this.rootGroup.add(this.boardRootGroup);
    this.boardRootGroup.add(this.boardFrameGroup);
    this.boardRootGroup.add(this.jokerShelfGroup);
    this.boardRootGroup.add(this.boardGroup);
    this.boardRootGroup.add(this.cupLayerGroup);
    this.boardRootGroup.add(this.previewGroup);
    this.boardRootGroup.add(this.dragLayerGroup);
    this.boardRootGroup.add(this.boardEffectsGroup);

    this.lightingRig = this.disposals.track(
      new DioramaLightingRig(this.scene, this.renderer, this.disposals, {
        enableEnvironment: !this.isSoftwareRenderer,
        shadowMapSize: this.isSoftwareRenderer ? 1024 : 2048,
      }),
    );

    const recommendedPostFx = detectRecommendedPostFxQuality({
      isCoarsePointer,
      isSoftwareRenderer: this.isSoftwareRenderer,
      viewportWidth: width,
      viewportHeight: height,
      reducedMotion: this.reducedMotion || initialAudio.reduceFlashing,
    });
    this.postFx = this.disposals.track(
      new DioramaPostFx(this.renderer, this.scene, this.camera, {
        enabled: recommendedPostFx !== 'off',
        quality: recommendedPostFx,
        reducedMotion: this.reducedMotion || initialAudio.reduceFlashing,
      }),
    );

    if (typeof document !== 'undefined') {
      this.timer.connect(document);
    }
    this.disposals.track(this.timer);

    const stage = buildEnvironmentStage(this.shopStageGroup, this.disposals);
    this.boboGroup = stage.boboGroup;
    this.boboStandeeMesh = stage.boboGroup.children[0] ?? null;
    this.boboStepCrate = stage.boboStepCrate;
    this.gachaMachineGroup = stage.gachaMachineGroup;
    this.raceBoardGroup = stage.raceBoardGroup;
    this.dustPoints = stage.dustPoints;
    this.stageAmbienceRig = stage.ambienceRig;

    // Phase 2B-2：桌機開啟 3D 扭蛋機並掛載暖金懸停微光（公告欄維持隱藏）
    if (this.gachaMachineGroup) {
      this.gachaMachineGroup.visible = true;
      this.attachGachaHoverHalo(this.gachaMachineGroup);
    }
    if (this.raceBoardGroup) this.raceBoardGroup.visible = false;

    // 第 5 關包租婆 Boss 立牌（零新資產，複用 standee_landlady，平時隱藏、桌機進第 5 關才顯現）
    const landladyStandee = createDieCutPapercraftMesh({
      assetKey: 'standee_landlady',
      width: 2.08,
      height: 2.12,
      tiltX: -0.14,
      contactShadow: true,
    });
    landladyStandee.name = 'v2_boss_landlady_standee';
    landladyStandee.position.set(2.58, 0.24, -4.18);
    landladyStandee.visible = false;
    this.shopStageGroup.add(landladyStandee);
    this.landladyBossGroup = landladyStandee;

    this.rebuildBoard(5, 5);
    this.updateCameraFraming();

    this.dragController = new V2DragController({
      container: this.container,
      camera: this.camera,
      boardRootGroup: this.boardRootGroup,
      boardGroup: this.boardGroup,
      dragLayerGroup: this.dragLayerGroup,
      cellVisuals: this.cellVisuals,
      getState: () => this.lastState,
      getLayoutMode: () => this.getCurrentLayoutMode(),
      isInputLocked: () => this.disposed || this.inputLocked,
      setCupVisibleById: (cupId, visible) => {
        const rec = this.cupVisuals.get(cupId);
        if (rec) rec.group.visible = visible;
      },
      onMerge: (from, to) => this.callbacks.onMerge?.(from, to),
      onSelectTarget: (target) => this.callbacks.onSelectTarget?.(target),
      onClearSelection: () => this.callbacks.onClearSelection?.(),
      onFeedbackHint: (msg) => this.callbacks.onFeedbackHint?.(msg),
    });
    this.dragController.attach(this.renderer.domElement);
    this.attachGachaPointerListeners(this.renderer.domElement);

    this.playbackRunner = new V2PlaybackRunner({
      cupLayerGroup: this.cupLayerGroup,
      boardEffectsGroup: this.boardEffectsGroup,
      cupVisuals: this.cupVisuals,
      getJokerSlotVisuals: () => this.jokerSlotVisuals,
      gameFeel: this.gameFeel,
      getLayoutMode: () => this.getCurrentLayoutMode(),
      isFloatingBombsStage: () =>
        Boolean(this.lastState && STAGE_CONFIGS[this.lastState.stageId].modifiers.floatingBombs),
      isRipeOnlyStage: () =>
        Boolean(
          this.lastState &&
            STAGE_CONFIGS[this.lastState.stageId].modifiers.ripeOnlyForCounterBonus,
        ),
      isReducedMotion: () => this.reducedMotion,
      getNowSec: () => this.timer.getElapsed(),
      onBossShieldHit: (damage) => {
        if (damage > 0) {
          this.landladyHitPhase = 1.0;
        }
      },
      onProgress: (p) => this.callbacks.onPlaybackProgress?.(p),
      onComplete: (finalState, actualMs) => {
        this.inputLocked = false;
        this.lastState = finalState;
        this.syncBoardVisualsFromState(finalState, { animateNewCups: false });
        this.callbacks.onPlaybackComplete?.(finalState, actualMs);
      },
    });

    window.addEventListener('resize', this.handleResize);
    this.startLoop();
  }

  private readSafeAreaInsets(): V2SafeAreaInsets {
    if (typeof window === 'undefined' || typeof getComputedStyle === 'undefined') {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }
    const style = getComputedStyle(this.container);
    const parsePx = (prop: string) => {
      const v = parseFloat(style.getPropertyValue(prop));
      return Number.isFinite(v) ? Math.max(0, v) : 0;
    };
    return {
      top: parsePx('--v2-safe-top'),
      right: parsePx('--v2-safe-right'),
      bottom: parsePx('--v2-safe-bottom'),
      left: parsePx('--v2-safe-left'),
    };
  }

  private rebuildBoard(rows: number, cols: number): void {
    this.rows = rows;
    this.cols = cols;
    const size = Math.max(rows, cols);
    const s = getV2BoardScale(size);

    this.boardRootGroup.scale.setScalar(s);
    this.boardRootGroup.position.set(0, 0, getV2BoardRootZOffset(size));

    rebuildBoardFrame({
      boardFrameGroup: this.boardFrameGroup,
      boardGroup: this.boardGroup,
      cellVisuals: this.cellVisuals,
      rows,
      cols,
      themeId: 'classic_hinoki',
      disposals: this.disposals,
    });

    // 掛載 3 格法寶木槽架（直接複用已解耦之 rebuildJokerShelf）
    this.jokerGlowMeshes = [];
    this.jokerSlotVisuals = rebuildJokerShelf({
      jokerShelfGroup: this.jokerShelfGroup,
      maxJokerSlots: 3,
      rows,
      themeId: 'classic_hinoki',
      slotCount: 3,
      disposals: this.disposals,
    });
    for (const slot of this.jokerSlotVisuals) {
      const glowGeo = new THREE.RingGeometry(0.28, 0.39, 24);
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xffd84d,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      });
      const glowMesh = new THREE.Mesh(glowGeo, glowMat);
      glowMesh.rotation.x = -Math.PI / 2;
      glowMesh.position.set(slot.worldPos.x, 0.195, slot.worldPos.z);
      glowMesh.visible = false;
      this.jokerShelfGroup.add(glowMesh);
      this.jokerGlowMeshes.push(glowMesh);
    }
    this.lastEquippedJokersSig = '';

    // 重建棋盤尺寸時清空既有杯體與預覽層，避免尺寸殘留
    this.clearCupVisuals();
    clearAndDisposeGroup(this.previewGroup);
    this.lastPreviewSignature = '';
    this.previewActive = false;
    this.previewSolidKeys.clear();
  }

  private clearCupVisuals(): void {
    this.cupVisuals.clear();
    clearAndDisposeGroup(this.cupLayerGroup);
  }

  private getCurrentLayoutMode(): V2LayoutMode {
    return this.framing?.layoutMode ?? 'desktop';
  }

  private buildPreviewSignature(preview: BlastPreview | null): string {
    if (!preview) return '';
    const trigSig = preview.breakdown.jokerTriggers
      .map((j) => (j.triggered ? '1' : '0'))
      .join('');
    return `${preview.origin.row},${preview.origin.col}:${preview.cells.length}:${preview.chainLinks.length}:${preview.breakdown.totalBlastScore}:${preview.isFallbackSingleClear ? 1 : 0}:${trigSig}`;
  }

  private syncJokerShelfVisuals(state: StageRunState): void {
    const sig = state.equippedJokers.join(',');
    if (sig === this.lastEquippedJokersSig) return;
    this.lastEquippedJokersSig = sig;

    for (let i = 0; i < this.jokerSlotVisuals.length; i++) {
      const slot = this.jokerSlotVisuals[i];
      if (slot.figGroup) {
        this.jokerShelfGroup.remove(slot.figGroup);
        disposeObject3D(slot.figGroup);
        slot.figGroup = null;
      }
      const jokerId = state.equippedJokers[i] ?? null;
      slot.jokerId = jokerId;
      if (!jokerId) continue;

      const fig = createDieCutPapercraftMesh({
        assetKey: jokerId,
        width: 0.62,
        height: 0.62,
        tiltX: -0.28,
        castShadow: false,
        contactShadow: false,
        crispUnlit: true,
      });
      fig.position.set(slot.worldPos.x, 0.2, slot.worldPos.z);
      this.jokerShelfGroup.add(fig);
      slot.figGroup = fig;
    }
  }

  public syncBoardVisualsFromState(
    state: StageRunState,
    options: { animateNewCups?: boolean } = {},
  ): void {
    const { animateNewCups = true } = options;
    const layoutMode = this.getCurrentLayoutMode();
    const stageModifiers = STAGE_CONFIGS[state.stageId].modifiers;
    const { rows, cols, grid } = state.board;
    const seenIds = new Set<string>();

    this.syncJokerShelfVisuals(state);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cup = grid[r]?.[c];
        if (!cup) continue;
        seenIds.add(cup.id);
        const matchesOrder =
          cup.corruptionCountdown === null &&
          cup.iceLayers === 0 &&
          doesCupMatchUnfinishedOrder(cup, state.orders);
        const sig = buildCupVisualSignature(cup, matchesOrder, layoutMode, {
          floatingBombs: stageModifiers.floatingBombs,
          ripeOnlyForCounterBonus: stageModifiers.ripeOnlyForCounterBonus,
        });
        const baseY =
          stageModifiers.floatingBombs && cup.tier >= 2 ? 0.235 + 0.16 : 0.235;
        const pos = getCellLocalPos(r, c, rows, cols, baseY);
        const existing = this.cupVisuals.get(cup.id);

        if (existing && existing.signature === sig) {
          existing.cup = cup;
          existing.row = r;
          existing.col = c;
          existing.group.visible = true;
          existing.group.position.copy(pos);
          if (existing.bouncePhase <= 0) {
            existing.group.scale.set(1, 1, 1);
          }
          continue;
        }

        if (existing) {
          this.cupLayerGroup.remove(existing.group);
          disposeObject3D(existing.group);
          this.cupVisuals.delete(cup.id);
        }

        const group = createV2CupVisual({
          cup,
          orders: state.orders,
          layoutMode,
          floatingBombs: stageModifiers.floatingBombs,
          ripeOnlyForCounterBonus: stageModifiers.ripeOnlyForCounterBonus,
        });
        group.position.copy(pos);
        this.cupLayerGroup.add(group);
        this.cupVisuals.set(cup.id, {
          cupId: cup.id,
          cup,
          group,
          row: r,
          col: c,
          signature: sig,
          bouncePhase: animateNewCups ? 1.0 : 0,
        });
      }
    }

    for (const [cupId, rec] of this.cupVisuals) {
      if (!seenIds.has(cupId)) {
        this.cupLayerGroup.remove(rec.group);
        disposeObject3D(rec.group);
        this.cupVisuals.delete(cupId);
      }
    }

    const previewSig = this.buildPreviewSignature(state.preview);
    if (previewSig !== this.lastPreviewSignature) {
      this.lastPreviewSignature = previewSig;
      this.previewSolidKeys.clear();
      this.triggeredJokerSlots.clear();
      if (state.preview) {
        this.previewActive = true;
        for (const cell of state.preview.cells) {
          if (!cell.isEmpty) {
            this.previewSolidKeys.add(`${cell.coord.row},${cell.coord.col}`);
          }
        }
        for (const jt of state.preview.breakdown.jokerTriggers) {
          if (jt.triggered) {
            this.triggeredJokerSlots.add(jt.slotIndex);
          }
        }
      } else {
        this.previewActive = false;
      }
      rebuildBlastPreviewVisuals({
        previewGroup: this.previewGroup,
        preview: state.preview,
        rows,
        cols,
      });
      if (!this.previewActive) {
        this.restoreAllCupPreviewVisuals();
      }
    }
  }

  private restoreAllCupPreviewVisuals(): void {
    for (const rec of this.cupVisuals.values()) {
      setCupPreviewHighlightState(rec.group, 'normal', 0);
      rec.group.position.y = 0.235;
    }
  }

  public playTurnResolution(params: {
    prevScore: number;
    finalState: StageRunState;
    resolution: TurnResolution;
  }): void {
    if (this.disposed || !this.playbackRunner) return;
    this.dragController?.cancelActiveDrag();
    this.inputLocked = true;
    // 開播立即清空 3D 預覽投影並恢復所有杯體原始亮度，聚焦於分波演出本身
    this.lastPreviewSignature = '';
    this.previewActive = false;
    this.previewSolidKeys.clear();
    this.restoreAllCupPreviewVisuals();
    clearAndDisposeGroup(this.previewGroup);
    this.playbackRunner.start(params);
  }

  /**
   * 立即中止任何進行中分波演出與拖曳，清空暫態特效並解鎖輸入（供 1 秒重開／切隊長／切關卡使用）。
   */
  public cancelPlaybackAndSync(nextState: StageRunState): void {
    if (this.disposed) return;
    this.dragController?.cancelActiveDrag();
    this.playbackRunner?.cancel();
    this.inputLocked = false;
    this.previewActive = false;
    this.previewSolidKeys.clear();
    this.restoreAllCupPreviewVisuals();
    this.syncState(nextState);
  }

  public isAnimating(): boolean {
    return Boolean(this.playbackRunner?.isPlaying());
  }

  public syncState(state: StageRunState): void {
    if (this.disposed) return;
    this.lastState = state;

    if (state.board.rows !== this.rows || state.board.cols !== this.cols) {
      this.dragController?.cancelActiveDrag();
      this.playbackRunner?.cancel();
      this.inputLocked = false;
      this.rebuildBoard(state.board.rows, state.board.cols);
      this.updateCameraFraming();
    }

    if (state.captainId !== this.currentCaptainId && this.boboGroup) {
      this.currentCaptainId = state.captainId;
      this.applyCaptainStandeeAndCosmetics(
        state.captainId,
        this.cosmeticLoadoutsByCaptain[state.captainId],
        true,
      );
    }

    if (this.landladyBossGroup) {
      const showArch = this.framing?.showFullDioramaArchitecture ?? true;
      this.landladyBossGroup.visible =
        showArch && state.stageId === 'stage_5_boss_landlady';
    }

    // 演出期間由 V2PlaybackRunner 專責控制杯體位移與爆破，避免 React 重渲染硬覆寫動畫
    if (!this.playbackRunner?.isPlaying()) {
      this.syncBoardVisualsFromState(state);
    }
  }

  public getCellScreenCenter(row: number, col: number): { x: number; y: number } | null {
    if (this.disposed) return null;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const world = getCellWorldPos(row, col, this.rows, this.cols, 0.26);
    const proj = world.project(this.camera);
    return {
      x: (proj.x * 0.5 + 0.5) * w,
      y: (-proj.y * 0.5 + 0.5) * h,
    };
  }

  protected getOrdersForVisuals(): readonly OrderProgressState[] {
    return this.lastState?.orders ?? [];
  }

  private updateCameraFraming(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const insets = this.readSafeAreaInsets();

    const result = solveV2CameraFraming({
      camera: this.camera,
      viewportWidth: w,
      viewportHeight: h,
      rows: this.rows,
      cols: this.cols,
      insets,
      fog: this.scene.fog,
    });
    const prevLayoutMode = this.framing?.layoutMode;
    this.framing = result;

    // 斷點切換時（如旋轉直橫屏），重建杯體傾角以貼齊新視角
    if (prevLayoutMode && prevLayoutMode !== result.layoutMode && this.lastState) {
      this.syncBoardVisualsFromState(this.lastState, { animateNewCups: false });
    }

    // 直屏與短高橫屏僅保留石板桌面與漂浮光塵，桌機展示完整茶舖微縮模型箱
    const showArch = result.showFullDioramaArchitecture;
    for (const child of this.shopStageGroup.children) {
      const keepOnCompact =
        child.name === 'courtyard_clay_floor' ||
        child.name === 'floor_vignette' ||
        child === this.dustPoints;
      child.visible = showArch || keepOnCompact;
    }
    if (this.boboGroup) {
      this.boboGroup.visible = showArch;
      this.boboGroup.position.set(
        STAGE_METRICS.boboWorldXDesktop,
        STAGE_METRICS.boboBaseY,
        STAGE_METRICS.boboWorldZ,
      );
    }
    if (this.boboStepCrate) {
      this.boboStepCrate.visible = showArch;
      this.boboStepCrate.position.set(
        STAGE_METRICS.boboWorldXDesktop,
        0,
        STAGE_METRICS.boboWorldZ,
      );
    }
    if (this.landladyBossGroup) {
      this.landladyBossGroup.visible =
        showArch && this.lastState?.stageId === 'stage_5_boss_landlady';
    }
    if (this.gachaMachineGroup) {
      this.gachaMachineGroup.visible = showArch;
      if (!showArch) {
        this.gachaMachineHovered = false;
        this.gachaHoverIntensity = 0;
        if (this.renderer?.domElement) {
          this.renderer.domElement.style.cursor = '';
        }
      }
    }
    if (this.raceBoardGroup) this.raceBoardGroup.visible = false;

    this.callbacks.onLayoutChange?.({
      layoutMode: result.layoutMode,
      boardScreenRect: result.boardScreenRect,
      safeRect: result.safeRect,
      viewportWidth: w,
      viewportHeight: h,
    });
  }

  private handleResize = (): void => {
    if (this.disposed || !this.renderer) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.postFx?.resize(w, h);
    this.activeGachaTheater?.resize(w, h);
    this.updateCameraFraming();
  };

  private attachGachaHoverHalo(machineGroup: THREE.Group): void {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 12, 64, 64, 60);
      grad.addColorStop(0, 'rgba(255, 240, 175, 0.92)');
      grad.addColorStop(0.55, 'rgba(255, 185, 76, 0.45)');
      grad.addColorStop(1, 'rgba(255, 150, 48, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(2.35, 2.35);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const halo = new THREE.Mesh(geo, mat);
    halo.name = 'gacha_hover_halo';
    halo.position.set(0, 1.15, 0.36);
    halo.renderOrder = 4;
    machineGroup.add(halo);
    this.gachaHoverHaloMat = mat;
    this.disposals.track(tex);
    this.disposals.track(geo);
    this.disposals.track(mat);
  }

  private canInteractWithGachaMachine(): boolean {
    if (this.disposed) return false;
    if (this.activeGachaTheater !== null) return false;
    if (this.gachaInteractionLocked) return false;
    if (this.inputLocked) return false;
    if (this.playbackRunner?.isPlaying()) return false;
    if (this.dragController?.isActivelyDragging()) return false;
    if (!this.gachaMachineGroup || !this.gachaMachineGroup.visible) return false;
    return Boolean(this.framing?.showFullDioramaArchitecture);
  }

  private raycastGachaMachine(clientX: number, clientY: number): boolean {
    if (!this.gachaMachineGroup || !this.gachaMachineGroup.visible || !this.renderer) {
      return false;
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.gachaRaycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);

    // 棋盤格優先：若射線同時命中棋盤格，絕不搶奪棋盤合併/預覽互動
    const slotMeshes: THREE.Object3D[] = [];
    for (const cv of this.cellVisuals.values()) {
      slotMeshes.push(cv.slotMesh);
    }
    if (slotMeshes.length > 0 && this.gachaRaycaster.intersectObjects(slotMeshes, false).length > 0) {
      return false;
    }

    const hits = this.gachaRaycaster.intersectObject(this.gachaMachineGroup, true);
    return hits.some(
      (h) =>
        h.object.name !== 'gacha_machine_contact_ao' &&
        h.object.name !== 'gacha_hover_halo',
    );
  }

  private handleCanvasPointerMove = (e: PointerEvent): void => {
    if (this.disposed) return;
    if (this.activeGachaTheater) {
      this.activeGachaTheater.handlePointerMove(e.clientX, e.clientY);
      return;
    }
    if (!this.canInteractWithGachaMachine()) {
      if (this.gachaMachineHovered) {
        this.gachaMachineHovered = false;
        if (this.renderer?.domElement) this.renderer.domElement.style.cursor = '';
      }
      return;
    }
    const hit = this.raycastGachaMachine(e.clientX, e.clientY);
    if (hit !== this.gachaMachineHovered) {
      this.gachaMachineHovered = hit;
      if (this.renderer?.domElement) {
        this.renderer.domElement.style.cursor = hit ? 'pointer' : '';
      }
    }
  };

  private handleCanvasPointerDown = (e: PointerEvent): void => {
    if (this.disposed) return;
    if (this.activeGachaTheater) {
      this.activeGachaTheater.handlePointerDown(e.clientX, e.clientY);
      return;
    }
    if (!this.canInteractWithGachaMachine()) {
      this.gachaPointerDownPos = null;
      return;
    }
    if (this.raycastGachaMachine(e.clientX, e.clientY)) {
      this.gachaPointerDownPos = { x: e.clientX, y: e.clientY };
    } else {
      this.gachaPointerDownPos = null;
    }
  };

  private handleCanvasPointerUp = (e: PointerEvent): void => {
    if (this.disposed) return;
    if (this.activeGachaTheater) {
      this.activeGachaTheater.handlePointerUp();
      return;
    }
    const downPos = this.gachaPointerDownPos;
    this.gachaPointerDownPos = null;
    if (!downPos || !this.canInteractWithGachaMachine()) return;
    const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
    if (dist <= 10 && this.raycastGachaMachine(e.clientX, e.clientY)) {
      this.gachaMachineHovered = false;
      if (this.renderer?.domElement) {
        this.renderer.domElement.style.cursor = '';
      }
      this.callbacks.onGachaMachineClick?.();
    }
  };

  private handleCanvasPointerLeave = (): void => {
    this.gachaPointerDownPos = null;
    if (this.gachaMachineHovered) {
      this.gachaMachineHovered = false;
      if (this.renderer?.domElement) {
        this.renderer.domElement.style.cursor = '';
      }
    }
  };

  private attachGachaPointerListeners(domElement: HTMLElement): void {
    domElement.addEventListener('pointermove', this.handleCanvasPointerMove);
    domElement.addEventListener('pointerdown', this.handleCanvasPointerDown);
    window.addEventListener('pointerup', this.handleCanvasPointerUp);
    domElement.addEventListener('pointerleave', this.handleCanvasPointerLeave);
  }

  private detachGachaPointerListeners(domElement?: HTMLElement | null): void {
    if (domElement) {
      domElement.removeEventListener('pointermove', this.handleCanvasPointerMove);
      domElement.removeEventListener('pointerdown', this.handleCanvasPointerDown);
      domElement.removeEventListener('pointerleave', this.handleCanvasPointerLeave);
    }
    window.removeEventListener('pointerup', this.handleCanvasPointerUp);
  }

  public setGachaInteractionLocked(locked: boolean): void {
    this.gachaInteractionLocked = locked;
    if (locked) {
      this.gachaMachineHovered = false;
      this.gachaPointerDownPos = null;
      if (this.renderer?.domElement) {
        this.renderer.domElement.style.cursor = '';
      }
    }
  }

  public getGachaMachineScreenRect(): V2ScreenRect | null {
    if (
      this.disposed ||
      !this.gachaMachineGroup ||
      !this.gachaMachineGroup.visible ||
      !this.renderer
    ) {
      return null;
    }
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.gachaMachineGroup.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.gachaMachineGroup);
    if (box.isEmpty()) return null;
    const corners = [
      new THREE.Vector3(box.min.x, box.min.y, box.min.z),
      new THREE.Vector3(box.min.x, box.min.y, box.max.z),
      new THREE.Vector3(box.min.x, box.max.y, box.min.z),
      new THREE.Vector3(box.min.x, box.max.y, box.max.z),
      new THREE.Vector3(box.max.x, box.min.y, box.min.z),
      new THREE.Vector3(box.max.x, box.min.y, box.max.z),
      new THREE.Vector3(box.max.x, box.max.y, box.min.z),
      new THREE.Vector3(box.max.x, box.max.y, box.max.z),
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of corners) {
      c.project(this.camera);
      const sx = (c.x * 0.5 + 0.5) * w;
      const sy = (-c.y * 0.5 + 0.5) * h;
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    return {
      left: minX,
      right: maxX,
      top: minY,
      bottom: maxY,
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY),
    };
  }

  /**
   * 單一 WebGLRenderer 宿主：進入 3D 扭蛋劇場（零第二 WebGLContext）。
   */
  public openGachaTheater(
    plan: GachaTheaterPlan,
    callbacks: GachaTheaterCallbacks = {},
    options: { startSettled?: boolean } = {},
  ): void {
    if (this.disposed || !this.renderer) return;
    if (this.activeGachaTheater) {
      this.activeGachaTheater.dispose();
      this.activeGachaTheater = null;
    }
    this.dragController?.cancelActiveDrag();
    this.inputLocked = true;
    this.gachaMachineHovered = false;
    this.gachaPointerDownPos = null;
    this.renderer.domElement.style.cursor = '';

    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const theater = new GachaTheaterController(this.container, plan, callbacks, options);
    theater.resize(w, h);
    this.activeGachaTheater = theater;
  }

  /**
   * 退出 3D 扭蛋劇場：徹底釋放劇場資源、停掉殘留音效並完整還原茶舖 Renderer 狀態。
   */
  public closeGachaTheater(): void {
    if (this.activeGachaTheater) {
      this.activeGachaTheater.dispose();
      this.activeGachaTheater = null;
    }
    if (this.renderer && !this.disposed) {
      const w = Math.max(1, this.container.clientWidth);
      const h = Math.max(1, this.container.clientHeight);
      this.renderer.setRenderTarget(null);
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
      this.renderer.setClearColor(0x3c4557, 1);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.06;
      this.renderer.domElement.style.cursor = '';
      this.postFx?.resize(w, h);
    }
    this.inputLocked = Boolean(this.playbackRunner?.isPlaying());
    this.gachaMachineHovered = false;
    this.gachaPointerDownPos = null;
  }

  public triggerGachaTheaterCrank(): void {
    this.activeGachaTheater?.triggerCrank();
  }

  public skipGachaTheater(): void {
    this.activeGachaTheater?.skip();
  }

  public focusGachaTheaterSlot(index: number | null): void {
    this.activeGachaTheater?.focusShowcaseSlot(index);
  }

  public isGachaTheaterOpen(): boolean {
    return this.activeGachaTheater !== null;
  }

  /**
   * 同步全部角色穿搭表，並即時更新目前櫃台 3D 隊長立牌與紙娃娃疊層。
   */
  public syncCosmeticLoadouts(
    loadouts: Partial<Record<CaptainId, CharacterLoadout>>,
    activeCaptainId?: CaptainId,
  ): void {
    this.cosmeticLoadoutsByCaptain = { ...loadouts };
    const cid = activeCaptainId ?? this.currentCaptainId;
    this.currentCaptainId = cid;
    this.applyCaptainStandeeAndCosmetics(cid, this.cosmeticLoadoutsByCaptain[cid], false);
  }

  private applyCaptainStandeeAndCosmetics(
    captainId: CaptainId,
    loadout: CharacterLoadout | undefined,
    force: boolean,
  ): void {
    if (this.disposed || !this.boboGroup) return;
    const eqSig = loadout
      ? Object.entries(loadout.equipped)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}:${v ?? ''}`)
          .join('|')
      : '';
    const fullSig = `${captainId}::${eqSig}`;
    if (!force && fullSig === this.lastCaptainCosmeticSig) return;
    this.lastCaptainCosmeticSig = fullSig;

    // 1. 解析基礎立牌（含 character_variant 與雙變體組合貼圖）
    const resolvedVariantPath = resolveCharacterStandeeAsset(captainId, loadout);
    const fallbackEntry = getAssetEntry(CAPTAIN_PROFILES[captainId].standeeAssetKey);
    const targetPath = resolvedVariantPath || fallbackEntry.path;
    if (targetPath) {
      updateDieCutStandeeTexturePath(this.boboGroup, targetPath);
    }

    // 2. 套用座駕騎乘位姿（與 2D PaperDollPreview 1:1 對位）
    if (this.boboStandeeMesh) {
      applyMountRiderTransformToStandee(this.boboStandeeMesh, {
        characterId: captainId,
        loadout,
        standeeWidth: STAGE_METRICS.boboStandeeWidth,
        standeeHeight: STAGE_METRICS.boboStandeeHeight,
        baseY: 0,
      });
    }

    // 3. 清除舊 3D 飾品疊層並重建（徹底釋放避免記憶體累積）
    if (this.captainCosmeticsOverlay) {
      this.boboGroup.remove(this.captainCosmeticsOverlay);
      disposeObject3D(this.captainCosmeticsOverlay);
      this.captainCosmeticsOverlay = null;
    }

    if (loadout && Object.keys(loadout.equipped).length > 0) {
      const overlay = createCosmeticsOverlayGroup({
        characterId: captainId,
        loadout,
        standeeWidth: STAGE_METRICS.boboStandeeWidth,
        standeeHeight: STAGE_METRICS.boboStandeeHeight,
        tiltX: -0.06,
      });
      this.boboGroup.add(overlay);
      this.captainCosmeticsOverlay = overlay;
    }
  }

  public getAppliedCaptainCosmeticSignature(): string {
    return this.lastCaptainCosmeticSig;
  }

  private startLoop(): void {
    if (!this.renderer) return;
    this.renderer.setAnimationLoop(() => {
      if (this.disposed || !this.renderer) return;
      this.timer.update();
      const realDt = Math.min(0.05, Math.max(0, this.timer.getDelta()));

      // 單一 WebGLRenderer 切換至 3D 扭蛋劇場演出（暫停茶舖繪製）
      if (this.activeGachaTheater) {
        this.activeGachaTheater.updateAndRender(this.renderer, realDt);
        return;
      }

      const feelStep = this.gameFeel.step(realDt);
      this.simElapsed += feelStep.simDt;

      this.lightingRig?.update(this.simElapsed, false, this.reducedMotion);
      updateStageAmbience(
        this.stageAmbienceRig,
        feelStep.simDt,
        this.simElapsed,
        this.reducedMotion,
        false,
      );
      this.dragController?.update(realDt);
      this.playbackRunner?.update(realDt);
      if (!this.playbackRunner?.isPlaying()) {
        this.updateCupAndPreviewIdle(feelStep.simDt, this.simElapsed);
      }

      if (this.framing) {
        const shake = feelStep.shake;
        if (shake.active && !this.reducedMotion) {
          this.camera.position.set(
            this.framing.baseCamPos.x + shake.offsetX,
            this.framing.baseCamPos.y + shake.offsetY,
            this.framing.baseCamPos.z,
          );
          this.camera.lookAt(this.framing.baseCamLookAt);
          if (Math.abs(shake.rollRad) > 1e-5) {
            this.camera.rotateZ(shake.rollRad);
          }
        } else {
          this.camera.position.copy(this.framing.baseCamPos);
          this.camera.lookAt(this.framing.baseCamLookAt);
        }
      }

      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const shouldRender =
        !this.isSoftwareRenderer ||
        this.lastSoftwareRenderMs === 0 ||
        nowMs - this.lastSoftwareRenderMs >= 50;

      if (shouldRender) {
        if (this.isSoftwareRenderer) this.lastSoftwareRenderMs = nowMs;
        if (this.postFx) {
          this.postFx.render(realDt);
        } else {
          this.renderer.render(this.scene, this.camera);
        }
      }
    });
  }

  private updateCupAndPreviewIdle(dt: number, elapsed: number): void {
    const hoverLerp = 1 - Math.exp(-16 * dt);
    // 1. 新合出杯體彈跳 ＋ 預覽聚光燈壓暗（0.55×）／範圍內實心杯懸浮脈動與高亮發光
    for (const rec of this.cupVisuals.values()) {
      if (!rec.group.visible) continue;
      if (rec.bouncePhase > 0 && !this.reducedMotion) {
        rec.bouncePhase = Math.max(0, rec.bouncePhase - dt * 3.8);
        const progress = 1 - rec.bouncePhase;
        const pop = evaluateOvershootPopScale(progress, 1.0, 1.24, 0.78);
        rec.group.scale.set(pop.x, pop.y, pop.z);
      } else {
        rec.bouncePhase = 0;
        rec.group.scale.set(1, 1, 1);
      }

      if (this.previewActive) {
        const key = `${rec.row},${rec.col}`;
        const floatLift = rec.group.userData.isFloatingBomb ? 0.16 : 0;
        if (this.previewSolidKeys.has(key)) {
          const wave = this.reducedMotion
            ? 0.5
            : 0.5 + 0.5 * Math.sin(elapsed * 6.2 + (rec.row + rec.col) * 0.55);
          const targetY = 0.235 + floatLift + 0.14 + (this.reducedMotion ? 0 : (wave - 0.5) * 0.06);
          rec.group.position.y += (targetY - rec.group.position.y) * hoverLerp;
          setCupPreviewHighlightState(rec.group, 'highlighted', wave);
        } else {
          rec.group.position.y += (0.235 + floatLift - rec.group.position.y) * hoverLerp;
          setCupPreviewHighlightState(rec.group, 'dimmed', 0);
        }
      } else {
        setCupPreviewHighlightState(rec.group, 'normal', 0);
        if (rec.group.userData.isFloatingBomb) {
          const bob = this.reducedMotion
            ? 0
            : Math.sin(elapsed * 3.8 + rec.row * 0.8 + rec.col * 1.2) * 0.032;
          const targetY = 0.235 + 0.16 + bob;
          rec.group.position.y += (targetY - rec.group.position.y) * hoverLerp;
        } else if (
          !this.reducedMotion &&
          rec.cup.tier >= 2 &&
          rec.cup.corruptionCountdown === null
        ) {
          const targetY =
            0.235 + Math.max(0, Math.sin(elapsed * 3.6 + rec.row * 0.9 + rec.col * 1.1) * 0.022);
          rec.group.position.y += (targetY - rec.group.position.y) * hoverLerp;
        } else {
          rec.group.position.y += (0.235 - rec.group.position.y) * hoverLerp;
        }
      }

      // 汙染環警示脈動（汙1 閃爍更快）
      const corrRing = rec.group.getObjectByName('v2_corruption_ring');
      if (corrRing instanceof THREE.Mesh && corrRing.material instanceof THREE.MeshBasicMaterial) {
        const cd = Number(corrRing.userData.countdown ?? 0);
        if (cd > 0 && !this.reducedMotion) {
          const speed = cd === 1 ? 8.0 : 3.2;
          corrRing.material.opacity = 0.55 + Math.sin(elapsed * speed) * 0.38;
        }
      }
    }

    // 1b. 3 格法寶木架預覽金邊亮燈與微懸浮回饋
    for (let i = 0; i < this.jokerSlotVisuals.length; i++) {
      const slot = this.jokerSlotVisuals[i];
      const glow = this.jokerGlowMeshes[i];
      const isLit = this.previewActive && this.triggeredJokerSlots.has(i) && Boolean(slot.figGroup);
      if (glow && glow.material instanceof THREE.MeshBasicMaterial) {
        glow.visible = isLit;
        if (isLit) {
          glow.material.opacity = this.reducedMotion
            ? 0.85
            : 0.68 + Math.sin(elapsed * 7.5 + i * 0.9) * 0.28;
        }
      }
      if (slot.figGroup) {
        const targetY = isLit ? 0.265 : 0.2;
        slot.figGroup.position.y += (targetY - slot.figGroup.position.y) * hoverLerp;
      }
    }

    // 1c. 第 5 關包租婆 Boss 破盾受擊抖動
    if (this.landladyBossGroup && this.landladyBossGroup.visible) {
      if (this.landladyHitPhase > 0 && !this.reducedMotion) {
        this.landladyHitPhase = Math.max(0, this.landladyHitPhase - dt * 2.8);
        const shakeX = Math.sin(this.landladyHitPhase * 34) * 0.14 * this.landladyHitPhase;
        this.landladyBossGroup.position.x = 2.58 + shakeX;
      } else {
        this.landladyHitPhase = 0;
        this.landladyBossGroup.position.x = 2.58;
      }
    }

    // 1d. 桌機 3D 扭蛋機懸停微光與輕微呼吸浮升
    if (this.gachaMachineGroup && this.gachaMachineGroup.visible) {
      const targetHover = this.gachaMachineHovered && this.canInteractWithGachaMachine() ? 1 : 0;
      const glowLerp = 1 - Math.exp(-12 * dt);
      this.gachaHoverIntensity += (targetHover - this.gachaHoverIntensity) * glowLerp;
      if (this.gachaHoverHaloMat) {
        const pulse = this.reducedMotion ? 1 : 0.85 + Math.sin(elapsed * 5.2) * 0.15;
        this.gachaHoverHaloMat.opacity = this.gachaHoverIntensity * 0.72 * pulse;
      }
      const scaleBoost = 1 + this.gachaHoverIntensity * 0.038;
      this.gachaMachineGroup.scale.setScalar(scaleBoost);
    }

    // 2. 預覽起爆瞄準環、外輪廓發光粗框與 ⚡ 連環弧線脈動
    if (!this.reducedMotion && this.previewGroup.children.length > 0) {
      const pulse = 1 + Math.sin(elapsed * 6.0) * 0.065;
      const perimOpacity = 0.80 + Math.sin(elapsed * 7.2) * 0.18;
      for (const child of this.previewGroup.children) {
        if (child.name === 'v2_preview_origin_beacon') {
          child.scale.setScalar(pulse);
        } else if (child.name === 'v2_preview_origin_reticle') {
          child.rotation.y = elapsed * 1.35;
          child.scale.setScalar(1 + Math.sin(elapsed * 5.8) * 0.07);
          child.position.y = 0.96 + Math.sin(elapsed * 5.8) * 0.04;
        } else if (
          child.name === 'v2_preview_perimeter' &&
          child instanceof THREE.Mesh &&
          child.material instanceof THREE.MeshBasicMaterial
        ) {
          child.material.opacity = perimOpacity;
        } else if (
          child.name === 'v2_chain_arc' &&
          child instanceof THREE.Mesh &&
          child.material instanceof THREE.MeshBasicMaterial
        ) {
          const depth = Number(child.userData.waveDepth ?? 1);
          child.material.opacity = 0.72 + Math.sin(elapsed * 9.0 - depth * 1.1) * 0.26;
        }
      }
    }
  }

  public getActiveCupVisualCount(): number {
    return this.cupVisuals.size;
  }

  public getRendererStats(): RendererMemorySnapshot {
    return getRendererMemorySnapshot(this.renderer);
  }

  public getFraming(): V2FramingResult | null {
    return this.framing;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer?.setAnimationLoop(null);
    this.gameFeel.reset();
    this.unsubscribeAudioSettings?.();
    this.unsubscribeAudioSettings = null;
    this.closeGachaTheater();
    this.detachGachaPointerListeners(this.renderer?.domElement);
    this.dragController?.detach(this.renderer?.domElement);
    this.dragController?.dispose();
    this.dragController = null;
    this.playbackRunner?.dispose();
    this.playbackRunner = null;
    window.removeEventListener('resize', this.handleResize);

    if (this.captainCosmeticsOverlay && this.boboGroup) {
      this.boboGroup.remove(this.captainCosmeticsOverlay);
      disposeObject3D(this.captainCosmeticsOverlay);
      this.captainCosmeticsOverlay = null;
    }

    this.disposals.disposeAll();
    resetSharedGlbPropLoader();
    this.postFx = null;
    this.stageAmbienceRig = null;
    disposeObject3D(this.scene);

    if (this.renderer) {
      this.renderer.dispose();
      if (this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
      this.renderer = null;
    }
  }
}
