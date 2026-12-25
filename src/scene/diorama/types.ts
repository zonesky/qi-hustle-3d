import * as THREE from 'three';
import type { BoardCell, CustomerOrder, GridCoord, StarterId } from '../../types/board';
import type { CharacterLoadout } from '../../types/cosmetics';

export type CameraFocusMode = 'default' | 'counter' | 'street' | 'board';

export interface ScreenAnchor {
  x: number;
  y: number;
  visible: boolean;
}

export interface LayoutDebugSnapshot {
  viewport: {
    width: number;
    height: number;
    aspect: number;
    breakpoint: 'desktop' | 'tablet' | 'mobile';
  };
  boardRectVw: number;
  boardHeightDvh: number;
  boardLeftMarginVw: number;
  boardRightMarginVw: number;
  boardBottomDvh: number;
  cellPx: number;
  storefrontDvh: number;
  storefrontWidthVw: number;
  signboardTopDvh: number;
  boardAreaPct: number;
  storefrontAreaPct: number;
  boboVisibleRatio: number;
  boboChinAboveCounterPx: number;
  boboHeadBelowAwningPx: number;
  jokerGapToBoardPx: number;
  recycleGapToBoardPx: number;
  cameraFocus: CameraFocusMode;
  anchors: {
    boardCorners: [ScreenAnchor, ScreenAnchor, ScreenAnchor, ScreenAnchor];
    boboHead: ScreenAnchor;
    boboChin: ScreenAnchor;
    boboWaist: ScreenAnchor;
    boboFeet: ScreenAnchor;
    counterTop: ScreenAnchor;
    awningBottom: ScreenAnchor;
    signboardTop: ScreenAnchor;
    jokerRackBottom: ScreenAnchor;
    recycleBinCenter: ScreenAnchor;
    recycleBinLeft: ScreenAnchor;
    customerFeet: ScreenAnchor[];
  };
}

export interface SceneAnchorsSnapshot {
  cells: Record<string, ScreenAnchor>;
  orders: Record<string, ScreenAnchor>;
  jokers: Record<number, ScreenAnchor>;
  recycleBin: ScreenAnchor;
  bobo: ScreenAnchor;
  gachaMachine: ScreenAnchor;
  raceBoard: ScreenAnchor;
  boardTopCenter: ScreenAnchor;
  raceOpponent: ScreenAnchor;
  isPortrait: boolean;
  blockedHint: ScreenAnchor | null;
  cellPx: number;
  layoutDebug: LayoutDebugSnapshot;
}

export interface DioramaCallbacks {
  onTapCell: (row: number, col: number) => void;
  onDropCell: (fromRow: number, fromCol: number, toRow: number, toCol: number) => void;
  onRecycleCell: (row: number, col: number) => void;
  onSubmitOrder: (orderId: string, preferredCell?: GridCoord | null) => void;
  onSelectOrder: (orderId: string | null) => void;
  onStartDragging: (row: number, col: number) => void;
  onEndDragging: () => void;
  onHoverOrder: (orderId: string | null) => void;
  onReorderJokers: (fromIndex: number, toIndex: number) => void;
  onHoverJoker: (index: number | null) => void;
  onOpenGacha: () => void;
  onOpenRace: () => void;
  onAnchorsUpdate: (anchors: SceneAnchorsSnapshot) => void;
  onWebGLFailed: () => void;
}

export interface DioramaSyncParams {
  board: BoardCell[][];
  rows: number;
  cols: number;
  starterId: StarterId;
  orders: CustomerOrder[];
  jokers: string[];
  maxJokerSlots: number;
  isFeverActive: boolean;
  comboCount?: number;
  lastMergeFxId: number;
  lastMergeCoord?: GridCoord | null;
  inspectedCoord?: GridCoord | null;
  hintPair?: GridCoord[] | null;
  previewCells?: GridCoord[] | null;
  iceSpreadAnim?: {
    id: number;
    events: Array<{ from: GridCoord; to: GridCoord }>;
  } | null;
  characterLoadouts?: Record<string, CharacterLoadout>;
  raceOpponentCharId?: string | null;
  isInputLocked?: boolean;
  cameraFocus?: CameraFocusMode | null;
}

export interface CellVisualState {
  cellGroup: THREE.Group;
  slotMesh: THREE.Mesh;
  terrainOverlay: THREE.Mesh | null;
  itemGroup: THREE.Group | null;
  obstacleGroup: THREE.Group | null;
  iceWarningRing: THREE.Mesh | null;
  highlightPad: THREE.Mesh;
  highlightRing: THREE.Mesh;
  bouncePhase: number;
  iceCountdown: number | null;
  iceSpreadGrowPhase: number;
  itemSignature: string;
  obstacleSignature: string;
  terrainSignature: string;
  worldPos: THREE.Vector3;
}

export interface CustomerVisualState {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  anchorWorld: THREE.Vector3;
  ready: boolean;
  order: CustomerOrder;
}

export interface JokerSlotVisualState {
  slotMesh: THREE.Mesh;
  figGroup: THREE.Group | null;
  worldPos: THREE.Vector3;
  jokerId: string | null;
}

export interface ParticleBurst {
  points: THREE.Points;
  velocities: Float32Array;
  age: number;
  maxAge: number;
}

export type DragTargetKind = 'none' | 'merge' | 'move' | 'blocked';

export const CELL_STEP = 0.94;
export const CELL_SIZE = 0.85;
export const BOARD_Z_OFFSET = 1.10;

export function mapCustomerToCharacterId(customerId: string): string | null {
  switch (customerId) {
    case 'cust_dandan':
      return 'dandan';
    case 'cust_mimi':
      return 'mimi';
    case 'cust_danny':
      return 'danny';
    default:
      return null;
  }
}

export function mapCustomerToStandeeKey(customerId: string): string {
  switch (customerId) {
    case 'cust_errand_disciple':
      return 'cust_errand_disciple';
    case 'cust_talisman_worker':
      return 'cust_talisman_worker';
    case 'cust_rain_courier':
      return 'cust_rain_courier';
    case 'cust_alchemy_student':
      return 'cust_alchemy_student';
    case 'cust_nightmarket_goblin':
      return 'cust_nightmarket_goblin';
    case 'cust_exam_inspector':
      return 'cust_exam_inspector';
    case 'cust_sword_immortal':
      return 'standee_sword';
    case 'cust_landlady':
      return 'standee_landlady';
    case 'cust_dandan':
      return 'standee_dandan';
    case 'cust_mimi':
      return 'standee_mimi';
    case 'cust_danny':
      return 'standee_danny';
    default:
      return 'cust_errand_disciple';
  }
}

export function getStarterTrayColors(starterId: StarterId): {
  frame: number;
  slot: number;
  trim: number;
} {
  switch (starterId) {
    case 'starter_dark_alchemy':
      return { frame: 0x4a4e54, slot: 0x35393f, trim: 0x9b7bb8 };
    case 'starter_thunder_gambler':
      return { frame: 0x7c4e29, slot: 0x5d391c, trim: 0xe3a83b };
    case 'starter_chill_mart':
      return { frame: 0x8ea885, slot: 0xb7c9aa, trim: 0xf4e3c1 };
    case 'starter_boba_king':
    default:
      return { frame: 0xc28f5c, slot: 0xa87747, trim: 0xf6d594 };
  }
}
