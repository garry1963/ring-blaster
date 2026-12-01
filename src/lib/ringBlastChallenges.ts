export type RingSize = 0 | 1 | 2;
export type RingColor = 0 | 1 | 2 | 3 | 4 | 5;
export type GameMode = "classic" | "daily" | "weekly" | "timed";
export type BonusItemId = "prism" | "magnet" | "hammer";

export type BonusInventory = Record<BonusItemId, number>;

export type GoalId =
  | "clear_10"
  | "combo_2x"
  | "triple_stack"
  | "score_1000"
  | "clear_50"
  | "challenge_win";

export interface BonusItemDef {
  id: BonusItemId;
  name: string;
  shortLabel: string;
  description: string;
  accentColor: string;
}

export interface GoalDef {
  id: GoalId;
  title: string;
  description: string;
  target: number;
  rewards: Partial<BonusInventory>;
}

export interface ChallengeMeta {
  mode: Exclude<GameMode, "classic">;
  title: string;
  subtitle: string;
  targetScore: number;
  targetRings: number;
  timeLimitSec?: number;
  rewards: Partial<BonusInventory>;
}

export interface PersistedProgress {
  bestScore: number;
  bestTimedScore: number;
  inventory: BonusInventory;
  totalRingsCleared: number;
  bestComboReached: number;
  tripleStacksCleared: number;
  bestSingleRunScore: number;
  challengesWonCount: number;
  completedGoals: GoalId[];
  completedDailyDate: string | null;
  completedWeeklyKey: string | null;
  completedTimedOnce: boolean;
}

export const BONUS_ITEMS: BonusItemDef[] = [
  {
    id: "prism",
    name: "Prism Ring",
    shortLabel: "Prism",
    description:
      "Place on any square to blast its rings and connected lines even if colors do not match.",
    accentColor: "#F9D962",
  },
  {
    id: "magnet",
    name: "Color Magnet",
    shortLabel: "Magnet",
    description:
      "Place on any ring to clear every ring of that same color across the entire board.",
    accentColor: "#63D2FF",
  },
  {
    id: "hammer",
    name: "Wood Hammer",
    shortLabel: "Hammer",
    description:
      "Drop on any square to smash and clear every ring in its full row and column.",
    accentColor: "#FF9E57",
  },
];

export const GOALS_LIST: GoalDef[] = [
  {
    id: "clear_10",
    title: "Warm-Up Blast",
    description: "Clear 10 rings across any mode",
    target: 10,
    rewards: { prism: 1 },
  },
  {
    id: "combo_2x",
    title: "Chain Reaction",
    description: "Trigger a 2x combo blast",
    target: 1,
    rewards: { hammer: 1 },
  },
  {
    id: "triple_stack",
    title: "Triple Bullseye",
    description: "Clear 3 matching rings stacked in one square",
    target: 1,
    rewards: { magnet: 1 },
  },
  {
    id: "score_1000",
    title: "Thousand Club",
    description: "Reach 1,000 points in a single run",
    target: 1000,
    rewards: { prism: 1, hammer: 1 },
  },
  {
    id: "clear_50",
    title: "Ring Sweeper",
    description: "Clear 50 rings total",
    target: 50,
    rewards: { magnet: 1, prism: 1 },
  },
  {
    id: "challenge_win",
    title: "Challenge Champion",
    description: "Complete any Daily, Weekly, or Timed challenge",
    target: 1,
    rewards: { hammer: 2, prism: 1 },
  },
];

export const CHALLENGES_CONFIG: Record<Exclude<GameMode, "classic">, ChallengeMeta> = {
  daily: {
    mode: "daily",
    title: "Daily Challenge",
    subtitle: "Fresh seeded board every day · Clear 20 rings & score 500",
    targetScore: 500,
    targetRings: 20,
    rewards: { prism: 1, magnet: 1 },
  },
  weekly: {
    mode: "weekly",
    title: "Weekly Challenge",
    subtitle: "Endurance seeded puzzle · Clear 45 rings & score 1,400",
    targetScore: 1400,
    targetRings: 45,
    rewards: { prism: 2, magnet: 1, hammer: 1 },
  },
  timed: {
    mode: "timed",
    title: "Timed Blitz",
    subtitle: "Beat the 2:00 clock · Reach 700 points before time runs out",
    targetScore: 700,
    targetRings: 0,
    timeLimitSec: 120,
    rewards: { hammer: 1, prism: 1 },
  },
};

export const PROGRESS_STORAGE_KEY = "ring_blast_progress_v1";
const LEGACY_BEST_KEY = "ring_blast_best_score";

export function getTodayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getWeekKey(now = new Date()): string {
  const date = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function createSeededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0 || 1;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDefaultProgress(): PersistedProgress {
  return {
    bestScore: 0,
    bestTimedScore: 0,
    inventory: { prism: 1, magnet: 1, hammer: 1 },
    totalRingsCleared: 0,
    bestComboReached: 1,
    tripleStacksCleared: 0,
    bestSingleRunScore: 0,
    challengesWonCount: 0,
    completedGoals: [],
    completedDailyDate: null,
    completedWeeklyKey: null,
    completedTimedOnce: false,
  };
}

export function loadProgress(): PersistedProgress {
  const fallback = getDefaultProgress();
  try {
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedProgress>;
      return {
        ...fallback,
        ...parsed,
        inventory: {
          prism: Math.max(0, parsed.inventory?.prism ?? fallback.inventory.prism),
          magnet: Math.max(0, parsed.inventory?.magnet ?? fallback.inventory.magnet),
          hammer: Math.max(0, parsed.inventory?.hammer ?? fallback.inventory.hammer),
        },
        completedGoals: Array.isArray(parsed.completedGoals) ? parsed.completedGoals : [],
      };
    }
    const legacyBest = localStorage.getItem(LEGACY_BEST_KEY);
    if (legacyBest) {
      const bestNum = parseInt(legacyBest, 10) || 0;
      return {
        ...fallback,
        bestScore: bestNum,
        bestSingleRunScore: bestNum,
      };
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function saveProgress(progress: PersistedProgress): void {
  try {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress));
    localStorage.setItem(LEGACY_BEST_KEY, String(progress.bestScore));
  } catch {
    // ignore storage errors
  }
}

export function getGoalCurrentValue(goalId: GoalId, p: PersistedProgress): number {
  switch (goalId) {
    case "clear_10":
    case "clear_50":
      return p.totalRingsCleared;
    case "combo_2x":
      return p.bestComboReached >= 2 ? 1 : 0;
    case "triple_stack":
      return p.tripleStacksCleared >= 1 ? 1 : 0;
    case "score_1000":
      return p.bestSingleRunScore;
    case "challenge_win":
      return p.challengesWonCount >= 1 ? 1 : 0;
  }
}

export function formatRewardsText(rewards: Partial<BonusInventory>): string {
  const parts: string[] = [];
  for (const item of BONUS_ITEMS) {
    const qty = rewards[item.id] ?? 0;
    if (qty > 0) {
      parts.push(`+${qty} ${item.name}${qty > 1 ? "s" : ""}`);
    }
  }
  return parts.join(", ");
}

export function formatSeconds(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
