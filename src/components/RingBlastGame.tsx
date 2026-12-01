"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Crown,
  Hammer,
  HelpCircle,
  Magnet,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  BONUS_ITEMS,
  CHALLENGES_CONFIG,
  GOALS_LIST,
  createSeededRng,
  formatRewardsText,
  formatSeconds,
  getDefaultProgress,
  getGoalCurrentValue,
  getTodayKey,
  getWeekKey,
  loadProgress,
  saveProgress,
  type BonusInventory,
  type BonusItemId,
  type GameMode,
  type PersistedProgress,
  type RingColor,
  type RingSize,
} from "@/lib/ringBlastChallenges";
import { BonusItemIcon, ChallengesGoalsModal } from "@/components/ChallengesGoalsModal";

type GamePhase = "PLAYING" | "PAUSED" | "GAME_OVER";

interface CellState {
  rings: [RingColor | null, RingColor | null, RingColor | null];
}

interface RingDef {
  size: RingSize;
  color: RingColor;
}

interface RingPiece {
  id: number;
  rings: RingDef[];
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
  decay: number;
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  alpha: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  alpha: number;
  vy: number;
}

interface PopAnim {
  cell: number;
  size: RingSize;
  elapsed: number;
  duration: number;
}

interface ActiveDragPayload {
  kind: "piece" | "bonus";
  itemId?: BonusItemId;
}

interface RingSpriteAtlas {
  dpr: number;
  spriteSize: number;
  rings: HTMLCanvasElement[][]; // [colorIdx][sizeIdx]
  prism: HTMLCanvasElement;
}

const RING_PALETTE: {
  main: string;
  light: string;
  dark: string;
  rim: string;
  name: string;
}[] = [
  { main: "#F8D12F", light: "#FFF49A", dark: "#C98D0B", rim: "#8D5A00", name: "Yellow" },
  { main: "#28B3F6", light: "#9CE3FF", dark: "#0C74B8", rim: "#074B7B", name: "Blue" },
  { main: "#F24957", light: "#FFA5AD", dark: "#B71C2D", rim: "#7A0D19", name: "Red" },
  { main: "#36CC6A", light: "#A3F5BC", dark: "#178C3F", rim: "#0C5725", name: "Green" },
  { main: "#A75CEB", light: "#DFB8FF", dark: "#6D28B3", rim: "#47147A", name: "Purple" },
  { main: "#FF8B2E", light: "#FFD19C", dark: "#C95508", rim: "#853100", name: "Orange" },
];

const ALL_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

const SWAP_MAX = 3;
const RINGS_FOR_SWAP = 15;
const TOUCH_DRAG_LIFT_PX = 54;

let pieceSeq = 1;

function createEmptyBoard(): CellState[] {
  return Array.from({ length: 9 }, () => ({ rings: [null, null, null] }));
}

function createBoardForMode(mode: GameMode, rng: () => number): CellState[] {
  const board = createEmptyBoard();
  if (mode === "classic" || mode === "timed") {
    return board;
  }

  // Daily & Weekly seeded preset rings (guaranteed no initial 3-in-a-row)
  const seedCells = mode === "daily" ? [0, 4, 8, 2] : [0, 1, 4, 6, 8];
  seedCells.forEach((cellIdx, idx) => {
    const size = (idx % 3) as RingSize;
    const color = ((Math.floor(rng() * 4) + idx) % 4) as RingColor;
    board[cellIdx].rings[size] = color;
    if (mode === "weekly" && idx % 2 === 0) {
      const secondSize = ((size + 1) % 3) as RingSize;
      const secondColor = ((color + 2) % 5) as RingColor;
      board[cellIdx].rings[secondSize] = secondColor;
    }
  });
  return board;
}

function canPlacePiece(cell: CellState, piece: RingPiece): boolean {
  return piece.rings.every((r) => cell.rings[r.size] === null);
}

function hasAnyValidCell(board: CellState[], piece: RingPiece): boolean {
  return board.some((cell) => canPlacePiece(cell, piece));
}

function generateRingPiece(score: number, rng: () => number = Math.random): RingPiece {
  const colorCount = score < 250 ? 4 : score < 800 ? 5 : 6;
  const roll = rng();
  const count = roll < 0.56 ? 1 : roll < 0.9 ? 2 : 3;
  const sizes: RingSize[] = [0, 1, 2];
  for (let i = sizes.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [sizes[i], sizes[j]] = [sizes[j], sizes[i]];
  }
  const chosenSizes = sizes.slice(0, count);

  const rings: RingDef[] = chosenSizes.map((size) => ({
    size,
    color: Math.floor(rng() * colorCount) as RingColor,
  }));

  return { id: pieceSeq++, rings };
}

function getBonusTargets(
  board: CellState[],
  itemId: BonusItemId,
  cellIndex: number
): { valid: boolean; targets: { cell: number; size: RingSize; color: RingColor }[]; highlightCells: number[] } {
  const row = Math.floor(cellIndex / 3);
  const col = cellIndex % 3;

  if (itemId === "prism") {
    // Prism Ring clears all rings on the target square AND any connected lines passing through it
    // (even if the rings are different colors!)
    const targetCells = new Set<number>([cellIndex]);
    for (const line of ALL_LINES) {
      if (!line.includes(cellIndex)) continue;
      const occupiedInLine = line.filter(
        (c) => c === cellIndex || board[c].rings.some((r) => r !== null)
      );
      if (occupiedInLine.length >= 2) {
        line.forEach((c) => targetCells.add(c));
      }
    }

    // If no line had other rings, also clear adjacent orthogonal rings if present
    if (targetCells.size === 1) {
      const neighbors = [
        row > 0 ? (row - 1) * 3 + col : -1,
        row < 2 ? (row + 1) * 3 + col : -1,
        col > 0 ? row * 3 + (col - 1) : -1,
        col < 2 ? row * 3 + (col + 1) : -1,
      ].filter((idx) => idx >= 0 && board[idx].rings.some((r) => r !== null));
      neighbors.forEach((n) => targetCells.add(n));
    }

    const targets: { cell: number; size: RingSize; color: RingColor }[] = [];
    for (const c of targetCells) {
      ([0, 1, 2] as RingSize[]).forEach((sz) => {
        const colVal = board[c].rings[sz];
        if (colVal !== null) targets.push({ cell: c, size: sz, color: colVal });
      });
    }

    const anyOnBoard = board.some((c) => c.rings.some((r) => r !== null));
    return {
      valid: anyOnBoard && targets.length > 0,
      targets,
      highlightCells: Array.from(targetCells),
    };
  }

  if (itemId === "magnet") {
    // Targets the first available ring color inside the hovered square (outer -> middle -> inner)
    let chosenColor: RingColor | null = null;
    for (const sz of [0, 1, 2] as RingSize[]) {
      const c = board[cellIndex].rings[sz];
      if (c !== null) {
        chosenColor = c;
        break;
      }
    }
    if (chosenColor === null) {
      return { valid: false, targets: [], highlightCells: [cellIndex] };
    }

    const targets: { cell: number; size: RingSize; color: RingColor }[] = [];
    const highlightSet = new Set<number>();
    for (let c = 0; c < 9; c++) {
      ([0, 1, 2] as RingSize[]).forEach((sz) => {
        if (board[c].rings[sz] === chosenColor) {
          targets.push({ cell: c, size: sz, color: chosenColor });
          highlightSet.add(c);
        }
      });
    }

    return {
      valid: targets.length > 0,
      targets,
      highlightCells: Array.from(highlightSet),
    };
  }

  // Hammer: clears entire row + column of cellIndex
  const plusSet = new Set<number>();
  for (let c = 0; c < 3; c++) plusSet.add(row * 3 + c);
  for (let r = 0; r < 3; r++) plusSet.add(r * 3 + col);

  const targets: { cell: number; size: RingSize; color: RingColor }[] = [];
  for (const c of plusSet) {
    ([0, 1, 2] as RingSize[]).forEach((sz) => {
      const colVal = board[c].rings[sz];
      if (colVal !== null) targets.push({ cell: c, size: sz, color: colVal });
    });
  }

  return {
    valid: targets.length > 0,
    targets,
    highlightCells: Array.from(plusSet),
  };
}

/**
 * Draw a glossy 3D torus ring onto a canvas context (used to bake sprites and static previews)
 */
function drawGlossyRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  thickness: number,
  colorIdx: RingColor,
  alpha = 1
) {
  const pal = RING_PALETTE[colorIdx];
  ctx.save();
  ctx.globalAlpha = alpha;

  ctx.shadowColor = "rgba(18, 5, 1, 0.55)";
  ctx.shadowBlur = 7;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = pal.rim;
  ctx.lineWidth = thickness + 2;
  ctx.stroke();

  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  const grad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  grad.addColorStop(0, pal.light);
  grad.addColorStop(0.42, pal.main);
  grad.addColorStop(1, pal.dark);

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = grad;
  ctx.lineWidth = thickness;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius - thickness * 0.14, Math.PI * 0.95, Math.PI * 1.65);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.52)";
  ctx.lineWidth = Math.max(1.5, thickness * 0.22);
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.restore();
}

/**
 * Draw rainbow Prism Ring preview
 */
function drawPrismRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  thickness: number,
  alpha = 0.9
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const grad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  grad.addColorStop(0, "#FFE870");
  grad.addColorStop(0.28, "#FF5E7E");
  grad.addColorStop(0.56, "#45D4FF");
  grad.addColorStop(0.82, "#59E88A");
  grad.addColorStop(1, "#C57BFF");

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.lineWidth = thickness + 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = grad;
  ctx.lineWidth = thickness;
  ctx.stroke();
  ctx.restore();
}

function buildRingSpriteAtlas(dpr: number, cellDim: number): RingSpriteAtlas {
  const spriteSize = Math.ceil(cellDim);
  const half = spriteSize / 2;
  const radii = [cellDim * 0.36, cellDim * 0.24, cellDim * 0.125];
  const widths = [cellDim * 0.115, cellDim * 0.105, cellDim * 0.09];
  const pxSize = Math.round(spriteSize * dpr);

  const rings: HTMLCanvasElement[][] = [];
  for (let c = 0; c < 6; c++) {
    const sizeList: HTMLCanvasElement[] = [];
    for (let s = 0; s < 3; s++) {
      const off = document.createElement("canvas");
      off.width = pxSize;
      off.height = pxSize;
      const octx = off.getContext("2d");
      if (octx) {
        octx.scale(dpr, dpr);
        drawGlossyRing(octx, half, half, radii[s], widths[s], c as RingColor, 1);
      }
      sizeList.push(off);
    }
    rings.push(sizeList);
  }

  const prism = document.createElement("canvas");
  prism.width = pxSize;
  prism.height = pxSize;
  const pctx = prism.getContext("2d");
  if (pctx) {
    pctx.scale(dpr, dpr);
    drawPrismRing(pctx, half, half, radii[0], widths[0], 1);
  }

  return { dpr, spriteSize, rings, prism };
}

function drawCachedSprite(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  spriteSize: number,
  cx: number,
  cy: number,
  alpha = 1,
  scale = 1
) {
  const drawSize = spriteSize * scale;
  const half = drawSize / 2;
  if (alpha < 0.999) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, cx - half, cy - half, drawSize, drawSize);
    ctx.restore();
  } else {
    ctx.drawImage(sprite, cx - half, cy - half, drawSize, drawSize);
  }
}

const PiecePreviewCanvas = React.memo(function PiecePreviewCanvas({
  piece,
  sizePx = 76,
}: {
  piece: RingPiece;
  sizePx?: number;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetPx = Math.round(sizePx * dpr);
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, sizePx, sizePx);

    const cx = sizePx / 2;
    const cy = sizePx / 2;
    const radii = [sizePx * 0.36, sizePx * 0.24, sizePx * 0.125];
    const widths = [sizePx * 0.115, sizePx * 0.105, sizePx * 0.09];

    const sorted = [...piece.rings].sort((a, b) => a.size - b.size);
    for (const r of sorted) {
      drawGlossyRing(ctx, cx, cy, radii[r.size], widths[r.size], r.color, 1);
    }
    ctx.restore();
  }, [piece, sizePx]);

  return (
    <canvas
      ref={ref}
      style={{ width: sizePx, height: sizePx }}
      className="pointer-events-none block"
    />
  );
});

export function RingBlastGame() {
  const boardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const boardBoxRef = useRef<HTMLDivElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const [mode, setMode] = useState<GameMode>("classic");
  const [phase, setPhase] = useState<GamePhase>("PLAYING");
  const [score, setScore] = useState(0);
  const [swaps, setSwaps] = useState(SWAP_MAX);
  const [ringProgress, setRingProgress] = useState(0);
  const [runCleared, setRunCleared] = useState(0);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [challengeWonInRun, setChallengeWonInRun] = useState(false);

  const [progress, setProgress] = useState<PersistedProgress>(() => getDefaultProgress());
  const [nextPiece, setNextPiece] = useState<RingPiece>(() => ({
    id: 0,
    rings: [
      { size: 0, color: 0 },
      { size: 1, color: 1 },
    ],
  }));

  const [muted, setMuted] = useState(false);
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [challengesOpen, setChallengesOpen] = useState(false);
  const [challengesTab, setChallengesTab] = useState<"challenges" | "goals">("challenges");
  const [statusHint, setStatusHint] = useState("Drag rings onto the board");
  const [selectedPiece, setSelectedPiece] = useState(false);
  const [armedBonus, setArmedBonus] = useState<BonusItemId | null>(null);
  const [rewardToast, setRewardToast] = useState<{ title: string; subtitle: string } | null>(null);

  const [dragUI, setDragUI] = useState<{
    active: boolean;
    kind: "piece" | "bonus";
    itemId?: BonusItemId;
  }>({ active: false, kind: "piece" });

  const modeRef = useRef<GameMode>("classic");
  const rngRef = useRef<() => number>(Math.random);
  const boardRef = useRef<CellState[]>(createEmptyBoard());
  const nextPieceRef = useRef<RingPiece>(nextPiece);
  const scoreRef = useRef(0);
  const runClearedRef = useRef(0);
  const swapsRef = useRef(SWAP_MAX);
  const ringProgressRef = useRef(0);
  const comboRef = useRef(1);
  const timeLeftRef = useRef<number | null>(null);
  const progressRef = useRef<PersistedProgress>(progress);
  const challengeWonRef = useRef(false);

  const particlesRef = useRef<Particle[]>([]);
  const shockwavesRef = useRef<Shockwave[]>([]);
  const floatingTextsRef = useRef<FloatingText[]>([]);
  const popAnimsRef = useRef<PopAnim[]>([]);
  const spriteAtlasRef = useRef<RingSpriteAtlas | null>(null);
  const boardRectRef = useRef<DOMRect | null>(null);
  const dragOverlayRef = useRef<HTMLDivElement | null>(null);
  const dragPosRef = useRef<{ x: number; y: number }>({ x: -9999, y: -9999 });
  const requestRedrawRef = useRef<() => void>(() => {});

  const hoverCellRef = useRef<number | null>(null);
  const dragActiveRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const dragLiftRef = useRef(0);
  const dragPayloadRef = useRef<ActiveDragPayload>({ kind: "piece" });
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const selectedPieceRef = useRef(false);
  const armedBonusRef = useRef<BonusItemId | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    nextPieceRef.current = nextPiece;
  }, [nextPiece]);

  useEffect(() => {
    selectedPieceRef.current = selectedPiece;
  }, [selectedPiece]);

  useEffect(() => {
    armedBonusRef.current = armedBonus;
  }, [armedBonus]);

  useEffect(() => {
    queueMicrotask(() => {
      const loaded = loadProgress();
      progressRef.current = loaded;
      setProgress(loaded);
    });
  }, []);

  const showToast = useCallback((title: string, subtitle: string) => {
    setRewardToast({ title, subtitle });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setRewardToast(null);
      toastTimerRef.current = null;
    }, 4200);
  }, []);

  const playSound = useCallback(
    (kind: "place" | "blast" | "swap" | "invalid" | "gameover" | "reward", comboCount = 1) => {
      if (muted) return;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") void ctx.resume();

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const now = ctx.currentTime;

        if (kind === "place") {
          osc.type = "triangle";
          osc.frequency.setValueAtTime(340, now);
          osc.frequency.exponentialRampToValueAtTime(520, now + 0.08);
          gain.gain.setValueAtTime(0.14, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.1);
        } else if (kind === "blast") {
          osc.type = "sine";
          const base = 520 + Math.min(comboCount, 6) * 85;
          osc.frequency.setValueAtTime(base, now);
          osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.18);
          gain.gain.setValueAtTime(0.18, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.24);
        } else if (kind === "reward") {
          osc.type = "triangle";
          osc.frequency.setValueAtTime(587.33, now);
          osc.frequency.setValueAtTime(783.99, now + 0.09);
          osc.frequency.setValueAtTime(1046.5, now + 0.18);
          gain.gain.setValueAtTime(0.16, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.36);
        } else if (kind === "swap") {
          osc.type = "triangle";
          osc.frequency.setValueAtTime(480, now);
          osc.frequency.exponentialRampToValueAtTime(640, now + 0.1);
          gain.gain.setValueAtTime(0.12, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.12);
        } else if (kind === "invalid") {
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(160, now);
          gain.gain.setValueAtTime(0.08, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.09);
        } else {
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(240, now);
          osc.frequency.exponentialRampToValueAtTime(110, now + 0.35);
          gain.gain.setValueAtTime(0.12, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.38);
        }
      } catch {
        // ignore audio errors
      }
    },
    [muted]
  );

  const spawnClearEffects = useCallback(
    (items: { cell: number; size: RingSize; color: RingColor }[], canvasSize: number) => {
      const cellDim = canvasSize / 3;
      for (const item of items) {
        const row = Math.floor(item.cell / 3);
        const col = item.cell % 3;
        const cx = (col + 0.5) * cellDim;
        const cy = (row + 0.5) * cellDim;
        const pal = RING_PALETTE[item.color];
        const baseR = [cellDim * 0.36, cellDim * 0.24, cellDim * 0.125][item.size];

        shockwavesRef.current.push({
          x: cx,
          y: cy,
          radius: baseR,
          maxRadius: baseR + cellDim * 0.42,
          color: pal.light,
          alpha: 0.95,
        });

        for (let p = 0; p < 10; p++) {
          const ang = (Math.PI * 2 * p) / 10 + Math.random() * 0.35;
          const spd = 110 + Math.random() * 185;
          particlesRef.current.push({
            x: cx + Math.cos(ang) * baseR * 0.75,
            y: cy + Math.sin(ang) * baseR * 0.75,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            radius: 3 + Math.random() * 3,
            color: pal.main,
            alpha: 1,
            decay: 1.5 + Math.random() * 0.9,
          });
        }
      }
      requestRedrawRef.current();
    },
    []
  );

  const applyRewardsToInventory = (inv: BonusInventory, rewards: Partial<BonusInventory>): BonusInventory => ({
    prism: inv.prism + (rewards.prism ?? 0),
    magnet: inv.magnet + (rewards.magnet ?? 0),
    hammer: inv.hammer + (rewards.hammer ?? 0),
  });

  const recordRunProgress = useCallback(
    (opts: {
      newScore: number;
      clearedNow: number;
      tripleStackCount: number;
      comboValue: number;
      consumeItem?: BonusItemId;
    }) => {
      const prev = progressRef.current;
      const inventory = { ...prev.inventory };
      if (opts.consumeItem) {
        inventory[opts.consumeItem] = Math.max(0, inventory[opts.consumeItem] - 1);
      }

      const nextRunCleared = runClearedRef.current;
      const curMode = modeRef.current;

      const updated: PersistedProgress = {
        ...prev,
        bestScore: Math.max(prev.bestScore, opts.newScore),
        bestTimedScore:
          curMode === "timed" ? Math.max(prev.bestTimedScore, opts.newScore) : prev.bestTimedScore,
        bestSingleRunScore: Math.max(prev.bestSingleRunScore, opts.newScore),
        totalRingsCleared: prev.totalRingsCleared + opts.clearedNow,
        bestComboReached: Math.max(prev.bestComboReached, opts.comboValue),
        tripleStacksCleared: prev.tripleStacksCleared + opts.tripleStackCount,
        inventory,
        completedGoals: [...prev.completedGoals],
      };

      const announcements: { title: string; subtitle: string }[] = [];

      // Check Challenge Completion for current mode
      if (!challengeWonRef.current && curMode !== "classic") {
        const cfg = CHALLENGES_CONFIG[curMode];
        const hitTarget = opts.newScore >= cfg.targetScore && nextRunCleared >= cfg.targetRings;
        if (hitTarget) {
          challengeWonRef.current = true;
          setChallengeWonInRun(true);

          const todayKey = getTodayKey();
          const weekKey = getWeekKey();

          let grantRewards = false;
          if (curMode === "daily" && updated.completedDailyDate !== todayKey) {
            updated.completedDailyDate = todayKey;
            grantRewards = true;
          } else if (curMode === "weekly" && updated.completedWeeklyKey !== weekKey) {
            updated.completedWeeklyKey = weekKey;
            grantRewards = true;
          } else if (curMode === "timed") {
            updated.completedTimedOnce = true;
            grantRewards = true;
          }

          updated.challengesWonCount += 1;

          if (grantRewards) {
            updated.inventory = applyRewardsToInventory(updated.inventory, cfg.rewards);
            announcements.push({
              title: `${cfg.title} Complete!`,
              subtitle: `Bonus earned: ${formatRewardsText(cfg.rewards)}`,
            });
          } else {
            announcements.push({
              title: `${cfg.title} Target Met!`,
              subtitle: "Keep playing to boost your high score",
            });
          }
        }
      }

      // Check all Goals
      for (const goal of GOALS_LIST) {
        if (updated.completedGoals.includes(goal.id)) continue;
        const val = getGoalCurrentValue(goal.id, updated);
        if (val >= goal.target) {
          updated.completedGoals.push(goal.id);
          updated.inventory = applyRewardsToInventory(updated.inventory, goal.rewards);
          announcements.push({
            title: `Goal: ${goal.title}`,
            subtitle: `Bonus earned: ${formatRewardsText(goal.rewards)}`,
          });
        }
      }

      progressRef.current = updated;
      setProgress(updated);
      saveProgress(updated);

      if (announcements.length > 0) {
        const first = announcements[0];
        const extra = announcements.length > 1 ? ` (+${announcements.length - 1} more)` : "";
        showToast(`${first.title}${extra}`, first.subtitle);
        playSound("reward");
      }
    },
    [playSound, showToast]
  );

  const evaluateBoardMatches = useCallback(
    (board: CellState[], canvasSize: number) => {
      const toClear: { cell: number; size: RingSize; color: RingColor }[] = [];
      let tripleStackCount = 0;

      // 1. Triple stack of same color inside a single cell
      for (let i = 0; i < 9; i++) {
        const [a, b, c] = board[i].rings;
        if (a !== null && a === b && b === c) {
          tripleStackCount++;
          toClear.push(
            { cell: i, size: 0, color: a },
            { cell: i, size: 1, color: b },
            { cell: i, size: 2, color: c }
          );
        }
      }

      // 2. Rows, columns, and diagonals with matching color in any ring layer
      for (const [c1, c2, c3] of ALL_LINES) {
        for (let color = 0 as RingColor; color < 6; color = (color + 1) as RingColor) {
          const has1 = board[c1].rings.includes(color);
          const has2 = board[c2].rings.includes(color);
          const has3 = board[c3].rings.includes(color);
          if (has1 && has2 && has3) {
            for (const cIdx of [c1, c2, c3]) {
              for (const sz of [0, 1, 2] as RingSize[]) {
                if (board[cIdx].rings[sz] === color) {
                  toClear.push({ cell: cIdx, size: sz, color });
                }
              }
            }
          }
        }
      }

      if (toClear.length === 0) return { cleared: 0, tripleStackCount: 0 };

      const seen = new Set<string>();
      const uniqueCleared: { cell: number; size: RingSize; color: RingColor }[] = [];
      for (const item of toClear) {
        const key = `${item.cell}-${item.size}`;
        if (seen.has(key)) continue;
        seen.add(key);
        board[item.cell].rings[item.size] = null;
        uniqueCleared.push(item);
      }

      spawnClearEffects(uniqueCleared, canvasSize);
      return { cleared: uniqueCleared.length, tripleStackCount };
    },
    [spawnClearEffects]
  );

  const checkGameState = useCallback(
    (board: CellState[], piece: RingPiece, currentSwaps: number) => {
      if (hasAnyValidCell(board, piece)) {
        setStatusHint("Drag rings onto the board");
        return;
      }
      const hasBonusLeft =
        progressRef.current.inventory.prism > 0 ||
        progressRef.current.inventory.hammer > 0 ||
        progressRef.current.inventory.magnet > 0;

      if (currentSwaps > 0) {
        setStatusHint("No spot fits! Use SWAP or a Bonus Item");
        return;
      }
      if (hasBonusLeft) {
        setStatusHint("Board tight! Use a Bonus Item to clear space");
        return;
      }
      setPhase("GAME_OVER");
      playSound("gameover");
    },
    [playSound]
  );

  const awardClearedRings = useCallback((clearedCount: number) => {
    if (clearedCount <= 0) return;
    runClearedRef.current += clearedCount;
    setRunCleared(runClearedRef.current);

    let total = ringProgressRef.current + clearedCount;
    let earnedSwaps = 0;
    while (total >= RINGS_FOR_SWAP) {
      total -= RINGS_FOR_SWAP;
      earnedSwaps++;
    }
    if (earnedSwaps > 0) {
      const updatedSwaps = Math.min(SWAP_MAX, swapsRef.current + earnedSwaps);
      swapsRef.current = updatedSwaps;
      setSwaps(updatedSwaps);
    }
    const nextProgress = swapsRef.current >= SWAP_MAX ? 0 : total;
    ringProgressRef.current = nextProgress;
    setRingProgress(nextProgress);
  }, []);

  const attemptUseBonusOnCell = useCallback(
    (itemId: BonusItemId, cellIndex: number) => {
      if (phase !== "PLAYING") return false;
      if (progressRef.current.inventory[itemId] <= 0) {
        playSound("invalid");
        return false;
      }

      const board = boardRef.current;
      const { valid, targets } = getBonusTargets(board, itemId, cellIndex);
      if (!valid || targets.length === 0) {
        playSound("invalid");
        setStatusHint(
          itemId === "magnet"
            ? "Drop Color Magnet on a square that has rings"
            : "Drop on a square with rings to clear"
        );
        return false;
      }

      for (const t of targets) {
        board[t.cell].rings[t.size] = null;
      }

      const canvasSize = 390;
      spawnClearEffects(targets, canvasSize);

      const cellDim = canvasSize / 3;
      const cx = ((cellIndex % 3) + 0.5) * cellDim;
      const cy = (Math.floor(cellIndex / 3) + 0.5) * cellDim;
      const blastPoints = targets.length * 35;

      floatingTextsRef.current.push({
        x: cx,
        y: cy - 10,
        text: `+${blastPoints}`,
        color: "#FFE57A",
        alpha: 1,
        vy: -68,
      });

      playSound("blast", 3);
      awardClearedRings(targets.length);

      const newScore = scoreRef.current + blastPoints;
      scoreRef.current = newScore;
      setScore(newScore);

      recordRunProgress({
        newScore,
        clearedNow: targets.length,
        tripleStackCount: 0,
        comboValue: comboRef.current,
        consumeItem: itemId,
      });

      armedBonusRef.current = null;
      setArmedBonus(null);
      hoverCellRef.current = null;
      requestRedrawRef.current();

      checkGameState(board, nextPieceRef.current, swapsRef.current);
      return true;
    },
    [phase, playSound, spawnClearEffects, awardClearedRings, recordRunProgress, checkGameState]
  );

  const attemptPlaceOnCell = useCallback(
    (cellIndex: number) => {
      if (phase !== "PLAYING") return false;
      const piece = nextPieceRef.current;
      const board = boardRef.current;
      const cell = board[cellIndex];

      if (!canPlacePiece(cell, piece)) {
        playSound("invalid");
        return false;
      }

      for (const r of piece.rings) {
        cell.rings[r.size] = r.color;
        popAnimsRef.current.push({
          cell: cellIndex,
          size: r.size,
          elapsed: 0,
          duration: 0.16,
        });
      }

      const canvasSize = 390;
      const { cleared, tripleStackCount } = evaluateBoardMatches(board, canvasSize);
      const cellDim = canvasSize / 3;
      const cx = ((cellIndex % 3) + 0.5) * cellDim;
      const cy = (Math.floor(cellIndex / 3) + 0.5) * cellDim;

      let addedScore = piece.rings.length * 10;
      let activeCombo = comboRef.current;
      if (cleared > 0) {
        const blastPoints = cleared * 30 * activeCombo;
        addedScore += blastPoints;
        floatingTextsRef.current.push({
          x: cx,
          y: cy - 10,
          text: activeCombo > 1 ? `+${blastPoints} (${activeCombo}x!)` : `+${blastPoints}`,
          color: "#FFF49A",
          alpha: 1,
          vy: -66,
        });
        playSound("blast", activeCombo);
        comboRef.current = Math.min(activeCombo + 1, 8);
        awardClearedRings(cleared);
      } else {
        activeCombo = 1;
        comboRef.current = 1;
        playSound("place");
      }

      const newScore = scoreRef.current + addedScore;
      scoreRef.current = newScore;
      setScore(newScore);

      recordRunProgress({
        newScore,
        clearedNow: cleared,
        tripleStackCount,
        comboValue: activeCombo,
      });

      const upcoming = generateRingPiece(newScore, rngRef.current);
      nextPieceRef.current = upcoming;
      setNextPiece(upcoming);
      selectedPieceRef.current = false;
      setSelectedPiece(false);
      hoverCellRef.current = null;
      requestRedrawRef.current();

      checkGameState(board, upcoming, swapsRef.current);
      return true;
    },
    [phase, evaluateBoardMatches, playSound, awardClearedRings, recordRunProgress, checkGameState]
  );

  const handleSwapPiece = () => {
    if (phase !== "PLAYING" || swapsRef.current <= 0) return;
    const nextSwaps = swapsRef.current - 1;
    swapsRef.current = nextSwaps;
    setSwaps(nextSwaps);
    selectedPieceRef.current = false;
    setSelectedPiece(false);
    armedBonusRef.current = null;
    setArmedBonus(null);
    hoverCellRef.current = null;
    playSound("swap");

    const fresh = generateRingPiece(scoreRef.current, rngRef.current);
    nextPieceRef.current = fresh;
    setNextPiece(fresh);
    requestRedrawRef.current();
    checkGameState(boardRef.current, fresh, nextSwaps);
  };

  const startMode = useCallback((targetMode: GameMode) => {
    modeRef.current = targetMode;
    setMode(targetMode);

    let rng: () => number = Math.random;
    if (targetMode === "daily") {
      rng = createSeededRng(`ringblast-daily-${getTodayKey()}`);
    } else if (targetMode === "weekly") {
      rng = createSeededRng(`ringblast-weekly-${getWeekKey()}`);
    }
    rngRef.current = rng;

    boardRef.current = createBoardForMode(targetMode, rng);
    particlesRef.current = [];
    shockwavesRef.current = [];
    floatingTextsRef.current = [];
    popAnimsRef.current = [];
    scoreRef.current = 0;
    runClearedRef.current = 0;
    swapsRef.current = SWAP_MAX;
    ringProgressRef.current = 0;
    comboRef.current = 1;
    challengeWonRef.current = false;
    dragActiveRef.current = false;
    activePointerIdRef.current = null;
    dragLiftRef.current = 0;
    dragStartRef.current = null;
    selectedPieceRef.current = false;
    armedBonusRef.current = null;
    hoverCellRef.current = null;

    const fresh = generateRingPiece(0, rng);
    nextPieceRef.current = fresh;

    setScore(0);
    setRunCleared(0);
    setSwaps(SWAP_MAX);
    setRingProgress(0);
    setChallengeWonInRun(false);
    const initialTime = targetMode === "timed" ? CHALLENGES_CONFIG.timed.timeLimitSec ?? 120 : null;
    timeLeftRef.current = initialTime;
    setTimeLeft(initialTime);
    setNextPiece(fresh);
    setSelectedPiece(false);
    setArmedBonus(null);
    setDragUI({ active: false, kind: "piece" });
    setStatusHint("Drag rings onto the board");
    setShowHowToPlay(false);
    setPhase("PLAYING");
    requestRedrawRef.current();
  }, []);

  const handleRestart = () => {
    startMode(modeRef.current);
  };

  // Timed Challenge countdown
  useEffect(() => {
    if (mode !== "timed" || phase !== "PLAYING") return;
    const id = window.setInterval(() => {
      if (timeLeftRef.current === null) return;
      if (timeLeftRef.current <= 1) {
        timeLeftRef.current = 0;
        setTimeLeft(0);
        setPhase("GAME_OVER");
        playSound(challengeWonRef.current ? "reward" : "gameover");
        return;
      }
      const next = timeLeftRef.current - 1;
      timeLeftRef.current = next;
      setTimeLeft(next);
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode, phase, playSound]);

  const refreshBoardRect = useCallback(() => {
    const el = boardBoxRef.current;
    boardRectRef.current = el ? el.getBoundingClientRect() : null;
  }, []);

  // Hit-test pointer position against cached board rectangle (zero layout thrash during drag)
  const getBoardCellAtClientPoint = useCallback((clientX: number, clientY: number): number | null => {
    let rect = boardRectRef.current;
    if (!rect) {
      const el = boardBoxRef.current;
      if (!el) return null;
      rect = el.getBoundingClientRect();
      boardRectRef.current = rect;
    }
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const col = Math.min(2, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 3)));
    const row = Math.min(2, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * 3)));
    return row * 3 + col;
  }, []);

  useEffect(() => {
    refreshBoardRect();
    window.addEventListener("resize", refreshBoardRect, { passive: true });
    window.addEventListener("orientationchange", refreshBoardRect, { passive: true });
    return () => {
      window.removeEventListener("resize", refreshBoardRect);
      window.removeEventListener("orientationchange", refreshBoardRect);
    };
  }, [refreshBoardRect]);

  const attemptPlaceRef = useRef(attemptPlaceOnCell);
  useEffect(() => {
    attemptPlaceRef.current = attemptPlaceOnCell;
  }, [attemptPlaceOnCell]);

  const attemptBonusRef = useRef(attemptUseBonusOnCell);
  useEffect(() => {
    attemptBonusRef.current = attemptUseBonusOnCell;
  }, [attemptUseBonusOnCell]);

  // Apply initial GPU transform as soon as floating drag overlay mounts
  useEffect(() => {
    if (dragUI.active && dragOverlayRef.current) {
      const { x, y } = dragPosRef.current;
      dragOverlayRef.current.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(1.18)`;
    }
  }, [dragUI.active]);

  // Persistent window drag listeners: ZERO React re-renders during finger drag
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragActiveRef.current) return;
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;
      const liftedY = e.clientY - dragLiftRef.current;
      dragPosRef.current = { x: e.clientX, y: liftedY };

      if (dragOverlayRef.current) {
        dragOverlayRef.current.style.transform = `translate3d(${e.clientX}px, ${liftedY}px, 0) translate(-50%, -50%) scale(1.18)`;
      }

      const cell = getBoardCellAtClientPoint(e.clientX, liftedY);
      if (hoverCellRef.current !== cell) {
        hoverCellRef.current = cell;
        requestRedrawRef.current();
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!dragActiveRef.current) return;
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;
      dragActiveRef.current = false;
      activePointerIdRef.current = null;
      const lift = dragLiftRef.current;
      dragLiftRef.current = 0;
      const start = dragStartRef.current;
      dragStartRef.current = null;
      const payload = dragPayloadRef.current;
      const cell = getBoardCellAtClientPoint(e.clientX, e.clientY - lift);
      setDragUI({ active: false, kind: "piece" });

      if (cell !== null) {
        hoverCellRef.current = null;
        requestRedrawRef.current();
        if (payload.kind === "bonus" && payload.itemId) {
          attemptBonusRef.current(payload.itemId, cell);
        } else {
          attemptPlaceRef.current(cell);
        }
        return;
      }

      const movedDist = start ? Math.hypot(e.clientX - start.x, e.clientY - start.y) : 999;
      if (movedDist < 12) {
        if (payload.kind === "bonus" && payload.itemId) {
          const nextItem = armedBonusRef.current === payload.itemId ? null : payload.itemId;
          armedBonusRef.current = nextItem;
          setArmedBonus(nextItem);
          selectedPieceRef.current = false;
          setSelectedPiece(false);
          hoverCellRef.current = null;
          if (nextItem) {
            const def = BONUS_ITEMS.find((b) => b.id === nextItem);
            setStatusHint(`Tap a square to use ${def?.name ?? "Bonus"}`);
          } else {
            setStatusHint("Drag rings onto the board");
          }
        } else {
          const nextSel = !selectedPieceRef.current;
          selectedPieceRef.current = nextSel;
          setSelectedPiece(nextSel);
          armedBonusRef.current = null;
          setArmedBonus(null);
          hoverCellRef.current = null;
          setStatusHint(nextSel ? "Tap a board square to place" : "Drag rings onto the board");
        }
      } else {
        selectedPieceRef.current = false;
        setSelectedPiece(false);
        armedBonusRef.current = null;
        setArmedBonus(null);
        hoverCellRef.current = null;
        setStatusHint("Drag rings onto the board");
      }
      requestRedrawRef.current();
    };

    const onCancel = (e?: Event) => {
      if (!dragActiveRef.current) return;
      if (
        e &&
        "pointerId" in e &&
        activePointerIdRef.current !== null &&
        (e as PointerEvent).pointerId !== activePointerIdRef.current
      ) {
        return;
      }
      dragActiveRef.current = false;
      activePointerIdRef.current = null;
      dragLiftRef.current = 0;
      dragStartRef.current = null;
      hoverCellRef.current = null;
      setDragUI({ active: false, kind: "piece" });
      requestRedrawRef.current();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onCancel);
    };
  }, [getBoardCellAtClientPoint]);

  // Escape / P key toggles pause or cancels selection
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (challengesOpen) {
          setChallengesOpen(false);
          return;
        }
        if (armedBonusRef.current || selectedPieceRef.current) {
          armedBonusRef.current = null;
          selectedPieceRef.current = false;
          hoverCellRef.current = null;
          setArmedBonus(null);
          setSelectedPiece(false);
          setStatusHint("Drag rings onto the board");
          requestRedrawRef.current();
          return;
        }
      }
      if (e.key === "Escape" || e.key.toLowerCase() === "p") {
        setPhase((curr) => {
          if (curr === "PLAYING") return "PAUSED";
          if (curr === "PAUSED") return "PLAYING";
          return curr;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [challengesOpen]);

  // On-demand, delta-time normalized, sprite-cached Canvas Renderer (60/90/120Hz ready)
  useEffect(() => {
    let rafId = 0;
    let lastTs = 0;
    const virtualSize = 390;
    const cellDim = virtualSize / 3;
    const radii = [cellDim * 0.36, cellDim * 0.24, cellDim * 0.125];

    const renderFrame = (now: number) => {
      rafId = 0;
      const dt = lastTs === 0 ? 1 / 60 : Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const canvas = boardCanvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetPx = Math.round(virtualSize * dpr);
        if (canvas.width !== targetPx || canvas.height !== targetPx) {
          canvas.width = targetPx;
          canvas.height = targetPx;
        }
        if (!spriteAtlasRef.current || spriteAtlasRef.current.dpr !== dpr) {
          spriteAtlasRef.current = buildRingSpriteAtlas(dpr, cellDim);
        }

        const ctx = canvas.getContext("2d");
        const atlas = spriteAtlasRef.current;
        if (ctx && atlas) {
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, virtualSize, virtualSize);

          const board = boardRef.current;
          const hoverCell = hoverCellRef.current;
          const activePiece = nextPieceRef.current;
          const activeBonusId =
            dragActiveRef.current && dragPayloadRef.current.kind === "bonus"
              ? dragPayloadRef.current.itemId ?? null
              : armedBonusRef.current;
          const draggingPiece =
            dragActiveRef.current && dragPayloadRef.current.kind === "piece";

          // 1. Subtle 3x3 grid lines
          ctx.strokeStyle = "rgba(235, 195, 138, 0.42)";
          ctx.lineWidth = 1;
          for (let i = 1; i <= 2; i++) {
            const p = Math.round(i * cellDim) + 0.5;
            ctx.beginPath();
            ctx.moveTo(p, 0);
            ctx.lineTo(p, virtualSize);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(0, p);
            ctx.lineTo(virtualSize, p);
            ctx.stroke();
          }

          // 2. Hover highlight & ghost placement preview
          let magnetTargetKeys: Set<string> | null = null;
          if (hoverCell !== null && phase === "PLAYING") {
            if (activeBonusId) {
              const info = getBonusTargets(board, activeBonusId, hoverCell);
              if (activeBonusId === "magnet" && info.valid) {
                magnetTargetKeys = new Set(info.targets.map((t) => `${t.cell}-${t.size}`));
              }
              for (const cIdx of info.highlightCells) {
                const r = Math.floor(cIdx / 3);
                const c = cIdx % 3;
                ctx.fillStyle = info.valid
                  ? "rgba(255, 224, 130, 0.16)"
                  : "rgba(242, 73, 87, 0.16)";
                ctx.fillRect(c * cellDim + 1, r * cellDim + 1, cellDim - 2, cellDim - 2);
              }
              if (activeBonusId === "prism") {
                const r = Math.floor(hoverCell / 3);
                const c = hoverCell % 3;
                drawCachedSprite(
                  ctx,
                  atlas.prism,
                  atlas.spriteSize,
                  (c + 0.5) * cellDim,
                  (r + 0.5) * cellDim,
                  info.valid ? 0.88 : 0.35,
                  1
                );
              }
            } else if (draggingPiece || selectedPieceRef.current) {
              const row = Math.floor(hoverCell / 3);
              const col = hoverCell % 3;
              const x0 = col * cellDim;
              const y0 = row * cellDim;
              const valid = canPlacePiece(board[hoverCell], activePiece);

              ctx.fillStyle = valid ? "rgba(255, 224, 145, 0.12)" : "rgba(242, 73, 87, 0.15)";
              ctx.fillRect(x0 + 1, y0 + 1, cellDim - 2, cellDim - 2);

              if (valid) {
                const cx = x0 + cellDim / 2;
                const cy = y0 + cellDim / 2;
                for (const r of activePiece.rings) {
                  drawCachedSprite(
                    ctx,
                    atlas.rings[r.color][r.size],
                    atlas.spriteSize,
                    cx,
                    cy,
                    0.46,
                    1
                  );
                }
              }
            }
          }

          // Advance ring pop-in spring animations
          const popAnims = popAnimsRef.current;
          const popScaleMap = new Map<string, number>();
          for (let i = popAnims.length - 1; i >= 0; i--) {
            const anim = popAnims[i];
            anim.elapsed += dt;
            if (anim.elapsed >= anim.duration) {
              popAnims.splice(i, 1);
              continue;
            }
            const t = anim.elapsed / anim.duration;
            // Smooth snappy overshoot curve (0.72 -> 1.08 -> 1.0)
            const inv = 1 - t;
            const scale = 1 - 0.28 * inv * inv + Math.sin(t * Math.PI) * 0.08;
            popScaleMap.set(`${anim.cell}-${anim.size}`, scale);
          }

          // 3. Placed concentric rings (hardware-accelerated drawImage sprites)
          for (let i = 0; i < 9; i++) {
            const row = Math.floor(i / 3);
            const col = i % 3;
            const cx = (col + 0.5) * cellDim;
            const cy = (row + 0.5) * cellDim;

            ([0, 1, 2] as RingSize[]).forEach((sz) => {
              const colorIdx = board[i].rings[sz];
              if (colorIdx !== null) {
                const scale = popScaleMap.get(`${i}-${sz}`) ?? 1;
                drawCachedSprite(
                  ctx,
                  atlas.rings[colorIdx][sz],
                  atlas.spriteSize,
                  cx,
                  cy,
                  1,
                  scale
                );
                if (magnetTargetKeys && magnetTargetKeys.has(`${i}-${sz}`)) {
                  ctx.save();
                  ctx.strokeStyle = "#FFFFFF";
                  ctx.lineWidth = 2;
                  ctx.beginPath();
                  ctx.arc(cx, cy, radii[sz], 0, Math.PI * 2);
                  ctx.stroke();
                  ctx.restore();
                }
              }
            });
          }

          // 4. Shockwaves (delta-time normalized)
          const shockwaves = shockwavesRef.current;
          for (let i = shockwaves.length - 1; i >= 0; i--) {
            const sw = shockwaves[i];
            sw.radius += 156 * dt;
            sw.alpha -= 2.4 * dt;
            if (sw.alpha <= 0 || sw.radius >= sw.maxRadius) {
              shockwaves.splice(i, 1);
              continue;
            }
            ctx.save();
            ctx.globalAlpha = sw.alpha;
            ctx.strokeStyle = sw.color;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // 5. Particles (delta-time normalized)
          const particles = particlesRef.current;
          const damping = Math.pow(0.045, dt);
          for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= damping;
            p.vy *= damping;
            p.alpha -= p.decay * dt;
            if (p.alpha <= 0) {
              particles.splice(i, 1);
              continue;
            }
            ctx.save();
            ctx.globalAlpha = p.alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // 6. Floating score text (delta-time normalized)
          const floats = floatingTextsRef.current;
          for (let i = floats.length - 1; i >= 0; i--) {
            const ft = floats[i];
            ft.y += ft.vy * dt;
            ft.alpha -= 1.2 * dt;
            if (ft.alpha <= 0) {
              floats.splice(i, 1);
              continue;
            }
            ctx.save();
            ctx.globalAlpha = ft.alpha;
            ctx.font = "700 20px Georgia, serif";
            ctx.textAlign = "center";
            ctx.strokeStyle = "#3a1404";
            ctx.lineWidth = 4;
            ctx.strokeText(ft.text, ft.x, ft.y);
            ctx.fillStyle = ft.color;
            ctx.fillText(ft.text, ft.x, ft.y);
            ctx.restore();
          }

          ctx.restore();
        }
      }

      const hasActiveAnims =
        popAnimsRef.current.length > 0 ||
        shockwavesRef.current.length > 0 ||
        particlesRef.current.length > 0 ||
        floatingTextsRef.current.length > 0;

      if (hasActiveAnims) {
        rafId = requestAnimationFrame(renderFrame);
      } else {
        lastTs = 0;
      }
    };

    const scheduleRedraw = () => {
      if (rafId === 0) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    requestRedrawRef.current = scheduleRedraw;
    scheduleRedraw();

    return () => {
      if (rafId !== 0) cancelAnimationFrame(rafId);
      requestRedrawRef.current = () => {};
    };
  }, [phase]);

  const handleBoardPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase !== "PLAYING" || dragActiveRef.current) return;
    if (!selectedPieceRef.current && !armedBonusRef.current) {
      if (hoverCellRef.current !== null) {
        hoverCellRef.current = null;
        requestRedrawRef.current();
      }
      return;
    }
    const cell = getBoardCellAtClientPoint(e.clientX, e.clientY);
    if (hoverCellRef.current !== cell) {
      hoverCellRef.current = cell;
      requestRedrawRef.current();
    }
  };

  const handleBoardPointerLeave = () => {
    if (!dragActiveRef.current && hoverCellRef.current !== null) {
      hoverCellRef.current = null;
      requestRedrawRef.current();
    }
  };

  const handleBoardClick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase !== "PLAYING" || dragActiveRef.current) return;
    refreshBoardRect();
    const cell = getBoardCellAtClientPoint(e.clientX, e.clientY);
    if (cell === null) return;

    if (armedBonusRef.current) {
      attemptUseBonusOnCell(armedBonusRef.current, cell);
      return;
    }
    if (selectedPieceRef.current) {
      attemptPlaceOnCell(cell);
    }
  };

  const startDraggingPiece = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== "PLAYING" || dragActiveRef.current) return;
    e.preventDefault();
    refreshBoardRect();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore if capture is unsupported
    }
    const lift = e.pointerType === "touch" ? TOUCH_DRAG_LIFT_PX : 0;
    activePointerIdRef.current = e.pointerId;
    dragLiftRef.current = lift;
    dragActiveRef.current = true;
    dragPayloadRef.current = { kind: "piece" };
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    const liftedY = e.clientY - lift;
    dragPosRef.current = { x: e.clientX, y: liftedY };
    const cell = getBoardCellAtClientPoint(e.clientX, liftedY);
    hoverCellRef.current = cell;
    setDragUI({ active: true, kind: "piece" });
    requestRedrawRef.current();
  };

  const startDraggingBonus = (itemId: BonusItemId, e: React.PointerEvent<HTMLButtonElement>) => {
    if (phase !== "PLAYING" || progress.inventory[itemId] <= 0 || dragActiveRef.current) return;
    e.preventDefault();
    refreshBoardRect();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore if capture is unsupported
    }
    const lift = e.pointerType === "touch" ? TOUCH_DRAG_LIFT_PX : 0;
    activePointerIdRef.current = e.pointerId;
    dragLiftRef.current = lift;
    dragActiveRef.current = true;
    dragPayloadRef.current = { kind: "bonus", itemId };
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    const liftedY = e.clientY - lift;
    dragPosRef.current = { x: e.clientX, y: liftedY };
    const cell = getBoardCellAtClientPoint(e.clientX, liftedY);
    hoverCellRef.current = cell;
    setDragUI({ active: true, kind: "bonus", itemId });
    requestRedrawRef.current();
  };

  const activeModeLabel = (() => {
    if (mode === "classic") return null;
    if (mode === "timed") {
      const cfg = CHALLENGES_CONFIG.timed;
      return challengeWonInRun
        ? `Timed ${formatSeconds(timeLeft ?? 0)} · Goal Met`
        : `Timed ${formatSeconds(timeLeft ?? 0)} · ${score}/${cfg.targetScore}`;
    }
    const cfg = CHALLENGES_CONFIG[mode];
    if (challengeWonInRun) return `${cfg.title} · Complete`;
    return `${mode === "daily" ? "Daily" : "Weekly"} · ${runCleared}/${cfg.targetRings} rings · ${score}/${cfg.targetScore}`;
  })();

  const completedGoalsCount = progress.completedGoals.length;

  return (
    <main
      onContextMenu={(e) => e.preventDefault()}
      className="wood-tabletop w-screen h-dvh flex flex-col justify-between items-center overflow-hidden relative touch-none"
    >
      {/* Top Bar: BEST + Challenges Button | SCORE Plaque | PAUSE */}
      <header className="w-full max-w-[1380px] flex items-start justify-between gap-2 shrink-0 z-10">
        {/* Top-Left: BEST Plaque + Challenges & Goals trigger */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="wood-plaque-dark rounded-xl px-3 py-1.5 sm:px-3.5 sm:py-2 flex items-center gap-2 sm:gap-3 min-w-[104px] sm:min-w-[136px]">
            <Crown className="w-5 h-5 sm:w-6 sm:h-6 text-[#f5d380] shrink-0 fill-[#f5d380]/25" />
            <div className="flex flex-col items-center leading-none">
              <span
                className="text-[10px] sm:text-[12px] tracking-[0.14em] uppercase text-[#f0cf99] font-bold mb-0.5"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Best
              </span>
              <span
                className="text-[19px] sm:text-[24px] font-bold text-[#fff8ea] tabular-nums"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {progress.bestScore}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setChallengesTab("challenges");
              setChallengesOpen(true);
            }}
            className="wood-plaque-dark min-h-[44px] sm:min-h-[48px] rounded-xl px-3.5 py-2 flex items-center gap-2 cursor-pointer hover:brightness-110 active:scale-[0.98] transition-transform whitespace-nowrap shrink-0"
            title="Open Daily, Weekly, Timed Challenges and Goals"
          >
            <Trophy className="w-4 h-4 sm:w-5 sm:h-5 text-[#f5d380] shrink-0" />
            <span
              className="hidden sm:inline text-xs font-bold text-[#fff3dc] tracking-wide"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Challenges &amp; Goals
            </span>
            <span
              className="text-[11px] font-bold text-[#f5d380] tabular-nums"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {completedGoalsCount}/{GOALS_LIST.length}
            </span>
          </button>
        </div>

        {/* Top-Center: Sculpted Light Maple SCORE Plaque */}
        <div className="wood-plaque-light rounded-2xl px-5 sm:px-9 py-1 sm:py-1.5 flex flex-col items-center min-w-[138px] sm:min-w-[205px] relative">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="text-[#8a451b] text-xs leading-none">
              ❧
            </span>
            <span
              className="text-[12px] sm:text-[14px] tracking-[0.16em] uppercase text-[#4a1e08] font-bold"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Score
            </span>
            <span aria-hidden="true" className="text-[#8a451b] text-xs leading-none scale-x-[-1]">
              ❧
            </span>
          </div>
          <div
            className="text-[28px] sm:text-[40px] leading-[1.05] font-bold text-[#3d1706] tabular-nums mt-0.5"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {score}
          </div>
          {activeModeLabel ? (
            <div
              className={`text-[10px] sm:text-[11px] font-bold tabular-nums whitespace-nowrap flex items-center gap-1 mt-0.5 ${
                mode === "timed" && (timeLeft ?? 99) <= 15 ? "text-[#a41825]" : "text-[#5a250b]"
              }`}
              style={{ fontFamily: "var(--font-display)" }}
            >
              {mode === "timed" && <Timer className="w-3 h-3 shrink-0" />}
              <span>{activeModeLabel}</span>
            </div>
          ) : (
            <span
              aria-hidden="true"
              className="w-2 h-2 rotate-45 bg-[#6b2e0e] opacity-70 -mb-0.5 mt-0.5"
            />
          )}
        </div>

        {/* Top-Right: Circular Wood Pause Button */}
        <div className="min-w-[80px] sm:min-w-[136px] flex justify-end">
          <button
            type="button"
            aria-label={phase === "PAUSED" ? "Resume game" : "Pause game"}
            onClick={() =>
              setPhase((p) => (p === "PAUSED" ? "PLAYING" : p === "PLAYING" ? "PAUSED" : p))
            }
            className="wood-circle-btn w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center cursor-pointer transition-transform"
          >
            {phase === "PAUSED" ? (
              <Play className="w-5 h-5 sm:w-6 sm:h-6 text-[#f9ddb0] fill-current ml-0.5" />
            ) : (
              <Pause className="w-5 h-5 sm:w-6 sm:h-6 text-[#f9ddb0] fill-current" />
            )}
          </button>
        </div>
      </header>

      {/* Reward Toast Notification */}
      {rewardToast && (
        <div
          role="status"
          className="fixed top-20 z-30 wood-plaque-dark rounded-2xl px-5 py-2.5 text-center shadow-xl border border-[#f5d380]/60 pointer-events-none animate-in fade-in slide-in-from-top-3 duration-200"
        >
          <div
            className="text-xs sm:text-sm font-bold text-[#ffe57a]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {rewardToast.title}
          </div>
          <div className="text-[11px] sm:text-xs text-[#fff2d9]">{rewardToast.subtitle}</div>
        </div>
      )}

      {/* Center: Recessed 3x3 Walnut Puzzle Board (Sized for Tablet Portrait & Landscape) */}
      <section className="flex-1 flex flex-col items-center justify-center w-full min-h-0 my-1 z-10">
        <div
          ref={boardBoxRef}
          className="wood-board-recessed rounded-lg overflow-hidden aspect-square w-[min(78vw,46dvh,430px)] sm:w-[min(60vw,50dvh,470px)] lg:w-[min(52vw,54dvh,500px)] relative"
        >
          <canvas
            ref={boardCanvasRef}
            onPointerMove={handleBoardPointerMove}
            onPointerLeave={handleBoardPointerLeave}
            onPointerDown={handleBoardClick}
            className={`w-full h-full block touch-none ${
              selectedPiece || armedBonus ? "cursor-pointer" : "cursor-default"
            }`}
          />
        </div>

        {/* Instruction Ribbon below the board */}
        <div className="wood-plaque-light rounded-full px-5 sm:px-8 py-1 sm:py-1.5 mt-2 sm:mt-3 flex items-center gap-3 max-w-[92vw]">
          <span aria-hidden="true" className="text-[#8a451b] text-xs hidden sm:inline">
            ❧
          </span>
          <span
            className="text-[12px] sm:text-[14px] font-semibold text-[#471c08] whitespace-nowrap truncate"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {statusHint}
          </span>
          <span aria-hidden="true" className="text-[#8a451b] text-xs scale-x-[-1] hidden sm:inline">
            ❧
          </span>
        </div>
      </section>

      {/* Bottom Dock: Bonus Items Tray + Main Controls (SWAP | NEXT | Clear 15 rings) */}
      <footer className="w-full max-w-[980px] flex flex-col md:flex-row items-center justify-center gap-2 md:gap-8 pb-0.5 shrink-0 z-10">
        {/* Main Play Dock: SWAP | NEXT Pedestal | Clear 15 rings */}
        <div className="flex items-end justify-center gap-5 sm:gap-8">
          {/* SWAP Button */}
          <div className="flex flex-col items-center gap-1">
            <div className="relative">
              <button
                type="button"
                onClick={handleSwapPiece}
                disabled={swaps <= 0 || phase !== "PLAYING"}
                aria-label={`Swap next ring (${swaps} remaining)`}
                className="wood-circle-btn w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-transform"
              >
                <RefreshCw className="w-6 h-6 text-[#f7d8a6]" strokeWidth={2.5} />
              </button>
              <span
                className="absolute -top-1 -right-1 w-5 h-5 sm:w-6 sm:h-6 rounded-full wood-plaque-light text-[11px] sm:text-[12px] font-bold text-[#3f1807] flex items-center justify-center tabular-nums"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {swaps}
              </span>
            </div>
            <span
              className="wood-plaque-light rounded-full px-3 py-0.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#471c08]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Swap
            </span>
          </div>

          {/* NEXT Ring Pedestal */}
          <div className="flex flex-col items-center gap-1">
            <div
              onPointerDown={startDraggingPiece}
              title="Drag onto the board, or tap to select"
              className="relative min-w-[96px] min-h-[82px] px-2 flex items-center justify-center cursor-grab active:cursor-grabbing touch-none group"
            >
              <div
                className={`wood-pedestal w-22 h-8 sm:w-24 sm:h-10 rounded-[50%] mt-8 transition-shadow ${
                  selectedPiece
                    ? "ring-2 ring-[#ffe38e] shadow-[0_0_18px_rgba(255,224,130,0.75)]"
                    : ""
                }`}
              />
              <div
                className={`absolute -top-1 transition-transform duration-150 ${
                  dragUI.active && dragUI.kind === "piece"
                    ? "opacity-25 scale-90"
                    : selectedPiece
                      ? "-translate-y-1.5 scale-110 drop-shadow-[0_0_12px_rgba(255,226,130,0.85)]"
                      : "group-hover:scale-105"
                }`}
              >
                <PiecePreviewCanvas piece={nextPiece} sizePx={76} />
              </div>
            </div>
            <span
              className="wood-plaque-light rounded-full px-3.5 py-0.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#471c08]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Next
            </span>
          </div>

          {/* Swap Refill Goal Plaque */}
          <div className="wood-plaque-dark rounded-xl px-3 py-1.5 flex flex-col items-center text-center min-w-[100px] sm:min-w-[118px]">
            <span
              className="text-[10px] sm:text-[11px] font-semibold text-[#f8dfb7] leading-tight"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Clear {RINGS_FOR_SWAP} rings
            </span>
            <span
              className="wood-plaque-light rounded-full px-2 py-0.5 my-0.5 text-[10px] font-bold uppercase text-[#471c08] tracking-wide"
              style={{ fontFamily: "var(--font-display)" }}
            >
              +1 Swap
            </span>
            <span
              className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#fff2d9] tabular-nums"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {swaps >= SWAP_MAX ? `${swaps}/${SWAP_MAX} FULL` : `${ringProgress}/${RINGS_FOR_SWAP}`}
            </span>
          </div>
        </div>

        {/* Bonus Items Carved Tray (3 Items: Prism Ring, Color Magnet, Wood Hammer) */}
        <div className="wood-plaque-dark rounded-2xl px-2.5 py-1.5 sm:px-3 sm:py-2 flex items-center gap-2 sm:gap-2.5">
          {BONUS_ITEMS.map((item) => {
            const count = progress.inventory[item.id];
            const isArmed = armedBonus === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onPointerDown={(e) => startDraggingBonus(item.id, e)}
                disabled={count <= 0 || phase !== "PLAYING"}
                title={`${item.name}: ${item.description}`}
                aria-label={`${item.name} (${count} available)`}
                className={`relative min-h-[48px] min-w-[82px] sm:min-w-[92px] rounded-xl px-3 py-2 flex items-center justify-center gap-2 touch-none transition-transform cursor-grab active:cursor-grabbing disabled:opacity-40 disabled:cursor-not-allowed ${
                  isArmed
                    ? "bg-[#fff3dc]/20 ring-2 ring-[#ffe38e] scale-105"
                    : "bg-black/25 hover:bg-black/40 active:scale-95"
                }`}
              >
                <BonusItemIcon itemId={item.id} className="w-5 h-5 shrink-0" />
                <div className="flex flex-col items-start leading-none">
                  <span
                    className="text-[11px] sm:text-xs font-bold text-[#fff3dc] whitespace-nowrap"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    {item.shortLabel}
                  </span>
                  <span className="text-[10px] sm:text-[11px] font-semibold text-[#f5d380] tabular-nums">
                    x{count}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </footer>

      {/* GPU-Composited Floating Dragging Layer (translate3d updated without React re-renders) */}
      {dragUI.active && (
        <div
          ref={dragOverlayRef}
          className="fixed left-0 top-0 z-50 pointer-events-none will-change-transform"
          style={{
            transform: "translate3d(-9999px, -9999px, 0) translate(-50%, -50%) scale(1.18)",
          }}
        >
          {dragUI.kind === "piece" ? (
            <PiecePreviewCanvas piece={nextPiece} sizePx={92} />
          ) : (
            <div className="wood-circle-btn w-12 h-12 rounded-full flex items-center justify-center shadow-2xl ring-2 ring-[#ffe38e]">
              {dragUI.itemId === "prism" && <Sparkles className="w-6 h-6 text-[#FFE57A]" />}
              {dragUI.itemId === "magnet" && <Magnet className="w-6 h-6 text-[#7CE0FF]" />}
              {dragUI.itemId === "hammer" && <Hammer className="w-6 h-6 text-[#FFAA66]" />}
            </div>
          )}
        </div>
      )}

      {/* Challenges & Goals Modal */}
      {challengesOpen && (
        <ChallengesGoalsModal
          open={challengesOpen}
          initialTab={challengesTab}
          activeMode={mode}
          progress={progress}
          onClose={() => setChallengesOpen(false)}
          onSelectMode={(nextMode) => startMode(nextMode)}
        />
      )}

      {/* Pause Modal */}
      {phase === "PAUSED" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Game Paused"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4"
        >
          <div className="wood-plaque-dark rounded-3xl w-full max-w-sm p-6 text-center text-[#fff5e2]">
            <h2
              className="text-2xl font-bold mb-1 tracking-wide"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Paused
            </h2>
            <p className="text-xs text-[#ecc995] mb-5">Take a breather or adjust your settings</p>

            {showHowToPlay ? (
              <div className="text-left bg-black/25 rounded-2xl p-4 mb-5 text-xs sm:text-sm text-[#f7dfba] space-y-2">
                <p>
                  1. Drag the <strong>NEXT</strong> ring onto the 3×3 board (or click Next then click a square).
                </p>
                <p>
                  2. Match <strong>3 rings of the same color</strong> in any row, column, diagonal, or stacked inside one square to blast them.
                </p>
                <p>
                  3. Complete <strong>Daily, Weekly &amp; Timed Challenges</strong> and <strong>Goals</strong> to earn <strong>Prism Rings</strong>, <strong>Color Magnets</strong>, and <strong>Wood Hammers</strong>.
                </p>
              </div>
            ) : null}

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setPhase("PLAYING")}
                className="wood-plaque-light rounded-full py-2.5 px-6 font-bold text-[#3f1807] flex items-center justify-center gap-2 cursor-pointer"
                style={{ fontFamily: "var(--font-display)" }}
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Resume</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setChallengesTab("challenges");
                  setChallengesOpen(true);
                }}
                className="wood-circle-btn rounded-full py-2.5 px-6 font-semibold text-[#f8dfb7] flex items-center justify-center gap-2 cursor-pointer"
                style={{ fontFamily: "var(--font-display)" }}
              >
                <Trophy className="w-4 h-4" />
                <span>Challenges &amp; Goals</span>
              </button>

              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="wood-circle-btn rounded-full py-2.5 px-6 font-semibold text-[#f8dfb7] flex items-center justify-center gap-2 cursor-pointer"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                <span>Sound FX: {muted ? "Off" : "On"}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowHowToPlay((v) => !v)}
                className="wood-circle-btn rounded-full py-2.5 px-6 font-semibold text-[#f8dfb7] flex items-center justify-center gap-2 cursor-pointer"
                style={{ fontFamily: "var(--font-display)" }}
              >
                <HelpCircle className="w-4 h-4" />
                <span>{showHowToPlay ? "Hide Rules" : "How to Play"}</span>
              </button>

              <button
                type="button"
                onClick={handleRestart}
                className="wood-circle-btn rounded-full py-2.5 px-6 font-semibold text-[#f8dfb7] flex items-center justify-center gap-2 cursor-pointer"
                style={{ fontFamily: "var(--font-display)" }}
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restart</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game Over / Timed Complete Modal */}
      {phase === "GAME_OVER" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Game Over"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4"
        >
          <div className="wood-plaque-dark rounded-3xl w-full max-w-sm p-6 text-center text-[#fff5e2]">
            <div
              className="text-xs uppercase tracking-[0.2em] text-[#f5d380] font-bold mb-1"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {mode === "timed" && timeLeft === 0
                ? challengeWonInRun
                  ? "Blitz Complete"
                  : "Time Up"
                : challengeWonInRun
                  ? "Challenge Complete"
                  : "No Moves Left"}
            </div>
            <h2
              className="text-3xl font-bold mb-5"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {mode === "timed" && challengeWonInRun ? "Victory!" : "Game Over"}
            </h2>

            <div className="grid grid-cols-3 gap-2 bg-black/25 rounded-2xl p-4 mb-5 tabular-nums">
              <div>
                <div className="text-[11px] uppercase text-[#e6be83] font-semibold">Score</div>
                <div className="text-2xl font-bold text-white" style={{ fontFamily: "var(--font-display)" }}>
                  {score}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-[#e6be83] font-semibold">Best</div>
                <div className="text-2xl font-bold text-[#f5d380]" style={{ fontFamily: "var(--font-display)" }}>
                  {progress.bestScore}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-[#e6be83] font-semibold">Cleared</div>
                <div className="text-2xl font-bold text-[#9ce3ff]" style={{ fontFamily: "var(--font-display)" }}>
                  {runCleared}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleRestart}
                className="wood-plaque-light w-full rounded-full py-3 px-6 font-bold text-base text-[#3f1807] flex items-center justify-center gap-2 cursor-pointer"
                style={{ fontFamily: "var(--font-display)" }}
              >
                <RotateCcw className="w-4 h-4" />
                <span>Play Again</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setChallengesTab("challenges");
                  setChallengesOpen(true);
                }}
                className="wood-circle-btn w-full rounded-full py-2.5 px-6 font-semibold text-sm text-[#f8dfb7] flex items-center justify-center gap-2 cursor-pointer"
                style={{ fontFamily: "var(--font-display)" }}
              >
                <Trophy className="w-4 h-4" />
                <span>Challenges &amp; Goals</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
