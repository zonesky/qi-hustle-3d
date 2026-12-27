/**
 * src/v2-graybox/GrayboxApp.tsx
 * Gate 1A 超薄 2D 灰盒裸測殼層（?mode=v2-graybox）
 * 嚴守反美化原則：純 CSS Grid 方塊、純色區分杯階、文字標記、原生按鈕、零動畫。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CAPTAIN_PROFILES,
  CUP_KIND_META,
  SCORING_CONFIG,
  STAGE_CONFIGS,
  coordKey,
  createStageRun,
  debugForceLv1SoftlockBoard,
  dispatchV2Action,
  doesCupMatchUnfinishedOrder,
  validateMerge,
  type BlastCellPreview,
  type BoardSizePreset,
  type CaptainId,
  type Coord,
  type StageId,
  type StageRunState,
} from '../engine-v2';
import './graybox.css';

interface DragSession {
  readonly from: Coord;
  readonly startX: number;
  readonly startY: number;
  readonly active: boolean;
  readonly hover: Coord | null;
}

function pct(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

export function GrayboxApp() {
  const seedCounterRef = useRef(1);
  const nextFreshSeed = useCallback((stageId: StageId, size: BoardSizePreset): string => {
    seedCounterRef.current += 1;
    return `v2-gb-${stageId}-${size}-r${seedCounterRef.current}`;
  }, []);

  const [state, setState] = useState<StageRunState>(() =>
    createStageRun({
      stageId: 'stage_1_order',
      captainId: 'bobo',
      seed: 'v2-gb-stage_1_order-5-r1',
    }),
  );

  const [drag, setDrag] = useState<DragSession | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  dragRef.current = drag;

  const stateRef = useRef(state);
  stateRef.current = state;

  const dispatch = useCallback(
    (action: Parameters<typeof dispatchV2Action>[1]) => {
      setState((prev) => dispatchV2Action(prev, action));
    },
    [],
  );

  // 統一 Pointer 拖曳（支援滑鼠＋手機觸控）：位移 >= 8px 為合併拖曳，否則為點擊鎖定預覽
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const dx = e.clientX - cur.startX;
      const dy = e.clientY - cur.startY;
      const moved = cur.active || Math.hypot(dx, dy) >= 8;
      if (!moved) return;

      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const cellEl = el?.closest('[data-v2-row]') as HTMLElement | null;
      let hover: Coord | null = null;
      if (cellEl) {
        const r = Number(cellEl.dataset.v2Row);
        const c = Number(cellEl.dataset.v2Col);
        if (Number.isInteger(r) && Number.isInteger(c)) {
          hover = { row: r, col: c };
        }
      }

      setDrag((prev) => (prev ? { ...prev, active: true, hover } : null));
    };

    const handlePointerUp = () => {
      const cur = dragRef.current;
      if (!cur) return;
      setDrag(null);

      if (cur.active) {
        if (
          cur.hover &&
          (cur.hover.row !== cur.from.row || cur.hover.col !== cur.from.col)
        ) {
          dispatch({ type: 'MERGE', from: cur.from, to: cur.hover });
        }
      } else {
        // 單擊：嚴禁單點即炸，僅鎖定／切換爆炸預覽
        const st = stateRef.current;
        if (
          st.selectedCoord &&
          st.selectedCoord.row === cur.from.row &&
          st.selectedCoord.col === cur.from.col
        ) {
          dispatch({ type: 'CLEAR_SELECTION' });
        } else {
          dispatch({ type: 'SELECT_TARGET', target: cur.from });
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [dispatch]);

  const previewMap = useMemo(() => {
    const map = new Map<string, BlastCellPreview>();
    if (!state.preview) return map;
    for (const c of state.preview.cells) {
      map.set(coordKey(c.coord), c);
    }
    return map;
  }, [state.preview]);

  const stageCfg = STAGE_CONFIGS[state.stageId];
  const captainCfg = CAPTAIN_PROFILES[state.captainId];
  const nextBoardSize: BoardSizePreset = state.boardSize === 5 ? 6 : 5;
  const cascadeTooHigh = state.stats.totalScore > 0 && state.stats.cascadeShareRatio >= 0.5;

  const handleCaptain = (captainId: CaptainId) => {
    dispatch({ type: 'SWITCH_CAPTAIN', captainId });
  };

  const handleStage = (stageId: StageId) => {
    const defaultSize = STAGE_CONFIGS[stageId].defaultBoardSize;
    dispatch({
      type: 'SWITCH_STAGE',
      stageId,
      seed: nextFreshSeed(stageId, defaultSize),
    });
  };

  const handleToggleBoardSize = () => {
    dispatch({
      type: 'SET_BOARD_SIZE',
      size: nextBoardSize,
      seed: nextFreshSeed(state.stageId, nextBoardSize),
    });
  };

  const handleFreshRestart = () => {
    dispatch({
      type: 'RESTART_STAGE',
      seed: nextFreshSeed(state.stageId, state.boardSize),
    });
  };

  const handleSameSeedRestart = () => {
    dispatch({ type: 'RESTART_STAGE' });
  };

  const handleForceLv1Softlock = () => {
    setState((prev) => debugForceLv1SoftlockBoard(prev));
  };

  const resolutionSummary = useMemo(() => {
    const res = state.lastResolution;
    if (!res) return '尚未執行引爆。拖曳同類同階杯合併 → 點擊炸彈杯預覽 → 按右側「出餐引爆」。';
    const b = res.blastWave.breakdown;
    const cascadeCount = res.cascadeWaves.length;
    const corr = res.endOfTurnCorruption;
    const corrText = corr
      ? ` ｜ 汙染推進(倒數${corr.tickedCoords.length} / 爆發${corr.eruptedSludgeCoords.length} / 擴散${corr.spreadCoords.length} / 新投${corr.newlyInjectedCoords.length})`
      : '';
    return [
      `回合 #${res.turnNumber} 事件流：`,
      `BlastWave(+${res.activeBlastScoreDelta}, 實心${b.solidCount}/空${b.emptyCount}, 滿格${b.fullSolidBonusApplied ? '✓+25%' : '✗'}, 連環${b.chainCount})`,
      `→ DropWave(落${res.initialDrop.falls.length}/補${res.initialDrop.spawns.length})`,
      `→ CascadeWave(${cascadeCount}波, +${res.cascadeScoreDelta})`,
      `｜ Gate1B 預估播速 ${res.estimatedTotalPlaybackMs}ms (上限 3500ms)${corrText}`,
    ].join(' ');
  }, [state.lastResolution]);

  return (
    <div
      className="v2gb-root"
      onClick={(e) => {
        // 點擊盤面與側欄以外空白處自動取消鎖定
        if ((e.target as HTMLElement).classList.contains('v2gb-root')) {
          dispatch({ type: 'CLEAR_SELECTION' });
        }
      }}
    >
      {/* 極簡裸測 Debug 工具列 */}
      <div className="v2gb-debug-bar">
        <strong>Gate 1A 2D 灰盒裸測</strong>
        <span className="v2gb-sep">|</span>

        <button
          type="button"
          className={state.captainId === 'bobo' ? 'is-active' : ''}
          onClick={() => handleCaptain('bobo')}
        >
          隊長：波波（橫排）
        </button>
        <button
          type="button"
          className={state.captainId === 'danny' ? 'is-active' : ''}
          onClick={() => handleCaptain('danny')}
        >
          隊長：丹尼（九宮格）
        </button>

        <span className="v2gb-sep">|</span>

        <button
          type="button"
          className={state.stageId === 'stage_1_order' ? 'is-active' : ''}
          onClick={() => handleStage('stage_1_order')}
        >
          關1：精準訂單(5×5)
        </button>
        <button
          type="button"
          className={state.stageId === 'stage_2_boss_corruption' ? 'is-active' : ''}
          onClick={() => handleStage('stage_2_boss_corruption')}
        >
          關2：Boss汙染反殺(6×6)
        </button>

        <span className="v2gb-sep">|</span>

        <button type="button" onClick={handleToggleBoardSize}>
          盤面切換: {state.boardSize}×{state.boardSize} → {nextBoardSize}×{nextBoardSize}
        </button>

        <span className="v2gb-sep">|</span>

        <button type="button" onClick={handleFreshRestart}>
          1秒重開（新盤面）
        </button>
        <button type="button" onClick={handleSameSeedRestart}>
          同Seed重開
        </button>
        <button type="button" className="is-warn" onClick={handleForceLv1Softlock}>
          強制清空至只剩 Lv.1（測軟鎖保底）
        </button>
      </div>

      {/* 即時分數與主動 vs 天降佔比統計列 */}
      <div className="v2gb-telemetry">
        <span>
          <strong>總分：</strong>
          {state.stats.totalScore} / {state.targetScore}
        </span>
        <span>
          <strong>剩餘回合：</strong>
          {state.turnsLeft} / {state.maxTurns}
        </span>
        <span>
          <strong>主動引爆分：</strong>
          {state.stats.activeBlastScore} ({pct(state.stats.activeShareRatio)})
        </span>
        <span className={cascadeTooHigh ? 'v2gb-telemetry-alert' : ''}>
          <strong>天降連消分：</strong>
          {state.stats.cascadeScore} ({pct(state.stats.cascadeShareRatio)})
          {cascadeTooHigh ? ' ⚠天降過高' : ''}
        </span>
        <span>
          連環：{state.stats.chainDetonationCount}次 ｜ 滿格+25%：{state.stats.fullSolidTriggerCount}次 ｜ 汙染3×：
          {state.stats.corruptionCounterCount}格 ｜ 保底：{state.stats.fallbackClearCount}次 ｜ 合併：
          {state.stats.totalMergesUsed}次
        </span>
      </div>

      {/* 關卡目標與規則提示列 */}
      <div className="v2gb-stage-strip">
        <div>
          <strong>{stageCfg.name}</strong>（目前盤面 {state.boardSize}×{state.boardSize}・
          {state.flavorCount} 種口味，Seed: <code>{state.prng.seed}</code>）— {stageCfg.description}
        </div>
        <div>
          <strong>當前隊長：</strong>
          {captainCfg.name} — {captainCfg.roleSummary}
        </div>

        {state.orders.length > 0 && (
          <>
            <div className="v2gb-orders">
              {state.orders.map((ord) => {
                const done = ord.completedCount >= ord.requiredCount;
                const estDelta = state.preview?.estimatedOrderDeltas[ord.id] ?? 0;
                const meta = CUP_KIND_META[ord.kind];
                return (
                  <span
                    key={ord.id}
                    className={`v2gb-order-tag ${done ? 'is-done' : ''}`}
                  >
                    <span className="v2gb-swatch" style={{ background: meta.bgHex }} />
                    🎯 精準訂單 Lv.{ord.exactTier} {meta.label}：{ord.completedCount}/
                    {ord.requiredCount}
                    {estDelta > 0 ? ` (+${estDelta})` : ''}
                    {done ? ' ✓' : ''}
                  </span>
                );
              })}
            </div>
            <div className="v2gb-order-hint">
              將帶 🎯 的目標杯捲入引爆範圍即可自動交單（合過頭升階成 Lv.3+ 不算進度）
            </div>
          </>
        )}

        {state.isSoftlockFallbackActive && state.outcome === 'PLAYING' && (
          <div className="v2gb-softlock-banner">
            ⚠ 軟鎖保底模式啟動（場上無 Lv.2+ 炸彈杯）：點擊任一 Lv.1 杯即可鎖定「單格保底清除」，按「出餐引爆」清 1 格並重力補滿全盤。
          </div>
        )}
      </div>

      {/* 主操作區：左側 2D CSS Grid 盤面 ＋ 右側預覽與實體出餐引爆鍵 */}
      <div className="v2gb-main">
        <div
          className="v2gb-board"
          style={{
            gridTemplateColumns: `repeat(${state.board.cols}, 72px)`,
          }}
        >
          {state.board.grid.map((rowArr, r) =>
            rowArr.map((cup, c) => {
              const key = `${r},${c}`;
              const cellPreview = previewMap.get(key);
              const isSelected =
                state.selectedCoord?.row === r && state.selectedCoord?.col === c;
              const isDragSource =
                drag?.active && drag.from.row === r && drag.from.col === c;
              const isDragHover =
                drag?.active && drag.hover?.row === r && drag.hover?.col === c;
              const isMergeCandidate = Boolean(
                drag?.active &&
                  !(drag.from.row === r && drag.from.col === c) &&
                  validateMerge(state.board, drag.from, { row: r, col: c }).ok,
              );

              const isOrderProtected =
                cup !== null && doesCupMatchUnfinishedOrder(cup, state.orders);
              const isCorrupted =
                cup !== null && cup.corruptionCountdown !== null && cup.corruptionCountdown > 0;
              const isSludge = cup !== null && cup.corruptionCountdown === 0;

              const classNames = ['v2gb-cell'];
              if (!cup) {
                classNames.push('is-empty');
              } else {
                classNames.push(`tier-${cup.tier}`);
                if (isOrderProtected) classNames.push('is-order-protected');
                if (isCorrupted) classNames.push('is-corrupted');
                if (isSludge) classNames.push('is-sludge');
              }
              if (cellPreview) {
                classNames.push(cellPreview.isEmpty ? 'is-blast-empty' : 'is-blast-hit');
              }
              if (isSelected) classNames.push('is-selected');
              if (isDragSource) classNames.push('is-drag-source');
              if (isMergeCandidate) classNames.push('is-merge-candidate');
              if (isDragHover) classNames.push('is-drag-hover');

              const bgStyle = cup && !isSludge ? { background: CUP_KIND_META[cup.kind].bgHex } : undefined;

              return (
                <div
                  key={key}
                  data-v2-row={r}
                  data-v2-col={c}
                  className={classNames.join(' ')}
                  style={bgStyle}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    setDrag({
                      from: { row: r, col: c },
                      startX: e.clientX,
                      startY: e.clientY,
                      active: false,
                      hover: { row: r, col: c },
                    });
                  }}
                >
                  {cup ? (
                    <>
                      {isOrderProtected && <span className="v2gb-badge-tl">🎯</span>}
                      {isCorrupted && (
                        <span className="v2gb-badge-tr">汙{cup.corruptionCountdown}</span>
                      )}
                      {isSludge && <span className="v2gb-badge-tr">焦糊</span>}
                      <span className="v2gb-cell-kind">{CUP_KIND_META[cup.kind].shortLabel}</span>
                      <span className="v2gb-cell-tier">Lv.{cup.tier}</span>
                      {cellPreview && (
                        <>
                          {cellPreview.isChainTrigger && (
                            <span className="v2gb-badge-bl">⚡連環</span>
                          )}
                          {!cellPreview.isChainTrigger && cellPreview.isCorruptionCounter && (
                            <span className="v2gb-badge-bl">3×反殺</span>
                          )}
                          {!cellPreview.isChainTrigger &&
                            !cellPreview.isCorruptionCounter &&
                            cellPreview.matchesOrderIds.length > 0 && (
                              <span className="v2gb-badge-bl">🎯交單</span>
                            )}
                          <span className="v2gb-badge-br">
                            +{cellPreview.cellContributionScore}
                          </span>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <span>空</span>
                      {cellPreview && <span className="v2gb-badge-br">0分/破滿</span>}
                    </>
                  )}
                </div>
              );
            }),
          )}
        </div>

        {/* 右側控制面板：預覽明細 ＋ 實體出餐引爆鍵 ＋ 勝負結算 */}
        <div className="v2gb-side">
          {state.outcome !== 'PLAYING' && (
            <div className={`v2gb-outcome ${state.outcome === 'VICTORY' ? 'is-win' : 'is-loss'}`}>
              {state.outcome === 'VICTORY' ? (
                <div>
                  🎉 過關成功！總分 {state.stats.totalScore}（主動 {pct(state.stats.activeShareRatio)} ／ 天降{' '}
                  {pct(state.stats.cascadeShareRatio)}）
                </div>
              ) : (
                <div>
                  💀 未達標：{state.deficit?.headline ?? '回合耗盡'}
                </div>
              )}
              <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
                <button type="button" onClick={handleFreshRestart}>
                  1秒免教學重開（新盤面）
                </button>
                <button type="button" onClick={handleSameSeedRestart}>
                  同Seed再拚一次
                </button>
              </div>
            </div>
          )}

          <div className="v2gb-box">
            <div style={{ marginBottom: 8 }}>
              <strong>引爆鎖定預覽（嚴禁單點即炸）</strong>
            </div>
            {state.preview ? (
              <div>
                <div>
                  鎖定座標：({state.preview.origin.row}, {state.preview.origin.col}) —{' '}
                  <strong>
                    {state.preview.isFallbackSingleClear ? 'Lv.1 單格保底清除' : '主動炸彈引爆'}
                  </strong>
                </div>
                <div>
                  實心命中：<strong>{state.preview.breakdown.solidCount}</strong> 格 ｜ 掃到空格：
                  <strong>{state.preview.breakdown.emptyCount}</strong> 格（0分・0倍率）
                </div>
                <div>
                  覆蓋率倍率：×{state.preview.breakdown.solidCoverageMult.toFixed(2)}（
                  {Math.round(state.preview.breakdown.coverageRatio * 100)}%）｜ 隊長效率：×
                  {state.preview.breakdown.captainEfficiency.toFixed(2)} ｜ 滿格加權：
                  <strong>
                    {state.preview.breakdown.fullSolidBonusApplied
                      ? `✓ +${Math.round(SCORING_CONFIG.fullSolidBonusRate * 100)}%`
                      : '✗ 無'}
                  </strong>
                </div>
                {Object.keys(state.preview.estimatedOrderDeltas).length > 0 && (
                  <div>
                    將自動交單：
                    <strong>
                      {state.orders
                        .filter((o) => (state.preview?.estimatedOrderDeltas[o.id] ?? 0) > 0)
                        .map(
                          (o) =>
                            `Lv.${o.exactTier} ${CUP_KIND_META[o.kind].label} +${state.preview!.estimatedOrderDeltas[o.id]}`,
                        )
                        .join('、')}
                    </strong>
                  </div>
                )}
                <div>
                  連環引爆：
                  <strong>
                    {state.preview.breakdown.chainCount > 0
                      ? `⚡ +${state.preview.breakdown.chainCount} 顆 (×${state.preview.breakdown.chainMult.toFixed(2)})`
                      : '0 顆 (×1.00)'}
                  </strong>
                </div>
                {state.preview.breakdown.corruptionCounterCells > 0 && (
                  <div>
                    黑暗汙染反殺：
                    <strong>
                      {state.preview.breakdown.corruptionCounterCells} 格（×{SCORING_CONFIG.corruptionCounterMult}）
                    </strong>
                  </div>
                )}
                {state.preview.breakdown.orderBonusScore > 0 && (
                  <div>
                    完成精準訂單加分：<strong>+{state.preview.breakdown.orderBonusScore}</strong>
                  </div>
                )}
                <div style={{ marginTop: 6, fontSize: 16 }}>
                  預估本次主動得分：
                  <strong>+{state.preview.breakdown.totalBlastScore} 分</strong>
                </div>
              </div>
            ) : (
              <div>
                尚未鎖定目標。
                <br />
                1. 拖曳「同類同階杯」免費合併（來源格留空不補料，禁拖空格／禁換位）。
                <br />
                2. 點擊任一 <strong>Lv.2+ 炸彈杯</strong> 檢視爆炸範圍、⚡連環與預估分數。
                <br />
                3. 按下方實體「出餐引爆」鍵才消耗 1 回合結算。
              </div>
            )}

            <div style={{ marginTop: 10 }}>
              <button
                type="button"
                className="v2gb-detonate-btn"
                disabled={state.outcome !== 'PLAYING' || state.preview === null}
                onClick={() => dispatch({ type: 'DETONATE_SELECTED' })}
              >
                出餐引爆（消耗 1 回合）
                {state.preview ? ` ＋${state.preview.breakdown.totalBlastScore}` : ''}
              </button>
              {state.selectedCoord && (
                <button
                  type="button"
                  className="v2gb-secondary-btn"
                  onClick={() => dispatch({ type: 'CLEAR_SELECTION' })}
                >
                  取消鎖定
                </button>
              )}
            </div>
          </div>

          {state.lastError && <div className="v2gb-error">{state.lastError}</div>}

          <div className="v2gb-log">{resolutionSummary}</div>
        </div>
      </div>
    </div>
  );
}
