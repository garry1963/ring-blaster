"use client";

import React, { useState } from "react";
import {
  Calendar,
  CalendarRange,
  CheckCircle2,
  Hammer,
  Infinity as InfinityIcon,
  Magnet,
  Sparkles,
  Target,
  Timer,
  Trophy,
  X,
} from "lucide-react";
import {
  BONUS_ITEMS,
  CHALLENGES_CONFIG,
  GOALS_LIST,
  formatRewardsText,
  getGoalCurrentValue,
  getTodayKey,
  getWeekKey,
  type BonusItemId,
  type GameMode,
  type PersistedProgress,
} from "@/lib/ringBlastChallenges";

interface ChallengesGoalsModalProps {
  open: boolean;
  initialTab?: "challenges" | "goals";
  activeMode: GameMode;
  progress: PersistedProgress;
  onClose: () => void;
  onSelectMode: (mode: GameMode) => void;
}

export function BonusItemIcon({
  itemId,
  className = "w-5 h-5",
}: {
  itemId: BonusItemId;
  className?: string;
}) {
  if (itemId === "prism") {
    return <Sparkles className={`${className} text-[#FFE57A]`} />;
  }
  if (itemId === "magnet") {
    return <Magnet className={`${className} text-[#7CE0FF]`} />;
  }
  return <Hammer className={`${className} text-[#FFAA66]`} />;
}

export function ChallengesGoalsModal({
  open,
  initialTab = "challenges",
  activeMode,
  progress,
  onClose,
  onSelectMode,
}: ChallengesGoalsModalProps) {
  const [tab, setTab] = useState<"challenges" | "goals">(initialTab);

  if (!open) return null;

  const todayKey = getTodayKey();
  const weekKey = getWeekKey();
  const dailyDone = progress.completedDailyDate === todayKey;
  const weeklyDone = progress.completedWeeklyKey === weekKey;
  const timedDone = progress.completedTimedOnce;

  const completedGoalsCount = progress.completedGoals.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Challenges and Goals"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="wood-plaque-dark rounded-3xl w-full max-w-2xl max-h-[88dvh] flex flex-col text-[#fff5e2] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-[#914e27]/60 shrink-0">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-[#f5d380]" />
            <h2
              className="text-xl font-bold tracking-wide text-[#fff7e6]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Challenges &amp; Goals
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="wood-circle-btn w-11 h-11 rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
          >
            <X className="w-5 h-5 text-[#f9ddb0]" />
          </button>
        </div>

        {/* Interactive Tabs */}
        <div className="px-5 pt-3 pb-2 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-black/25 border border-[#914e27]/40">
            <button
              type="button"
              onClick={() => setTab("challenges")}
              className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap cursor-pointer transition-colors ${
                tab === "challenges"
                  ? "wood-plaque-light text-[#3f1807]"
                  : "text-[#f2d3a2] hover:text-white"
              }`}
              style={{ fontFamily: "var(--font-display)" }}
            >
              Challenges
            </button>
            <button
              type="button"
              onClick={() => setTab("goals")}
              className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap cursor-pointer transition-colors ${
                tab === "goals"
                  ? "wood-plaque-light text-[#3f1807]"
                  : "text-[#f2d3a2] hover:text-white"
              }`}
              style={{ fontFamily: "var(--font-display)" }}
            >
              Goals ({completedGoalsCount}/{GOALS_LIST.length})
            </button>
          </div>

          {/* Bonus Inventory Summary */}
          <div className="hidden sm:flex items-center gap-4 text-sm text-[#f5d9ad] tabular-nums">
            {BONUS_ITEMS.map((item) => (
              <div key={item.id} className="flex items-center gap-1.5" title={item.name}>
                <BonusItemIcon itemId={item.id} className="w-4 h-4" />
                <span className="font-semibold">{progress.inventory[item.id]}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-3">
          {tab === "challenges" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Classic Endless */}
              <div className="rounded-2xl bg-black/25 border border-[#914e27]/50 p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <InfinityIcon className="w-4 h-4 text-[#f5d380]" />
                    <h3
                      className="text-base font-bold text-[#fff5e2]"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      Classic Endless
                    </h3>
                  </div>
                  <p className="text-xs text-[#e5be87]">
                    No timer · Play freely to chase high scores &amp; complete Goals
                  </p>
                  <div className="text-xs text-[#cbb08b] tabular-nums">
                    Best score: {progress.bestScore}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectMode("classic");
                    onClose();
                  }}
                  className="wood-plaque-light min-h-[44px] w-full rounded-full px-5 py-2.5 text-xs font-bold text-[#3f1807] whitespace-nowrap cursor-pointer active:scale-[0.98] transition-transform"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {activeMode === "classic" ? "Restart Classic" : "Play Classic"}
                </button>
              </div>

              {/* Daily Challenge */}
              <div className="rounded-2xl bg-black/25 border border-[#914e27]/50 p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#9ce3ff]" />
                    <h3
                      className="text-base font-bold text-[#fff5e2]"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      {CHALLENGES_CONFIG.daily.title}
                    </h3>
                    {dailyDone && (
                      <CheckCircle2 className="w-4 h-4 text-[#6ee79c]" aria-label="Completed today" />
                    )}
                  </div>
                  <p className="text-xs text-[#e5be87]">{CHALLENGES_CONFIG.daily.subtitle}</p>
                  <div className="text-xs text-[#f5d380]">
                    <span>{todayKey}</span>
                    <span aria-hidden="true"> · </span>
                    <span>
                      {dailyDone
                        ? "Completed today"
                        : `Reward: ${formatRewardsText(CHALLENGES_CONFIG.daily.rewards)}`}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectMode("daily");
                    onClose();
                  }}
                  className="wood-plaque-light min-h-[44px] w-full rounded-full px-5 py-2.5 text-xs font-bold text-[#3f1807] whitespace-nowrap cursor-pointer active:scale-[0.98] transition-transform"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {activeMode === "daily" ? "Retry Daily" : dailyDone ? "Replay Daily" : "Play Daily"}
                </button>
              </div>

              {/* Weekly Challenge */}
              <div className="rounded-2xl bg-black/25 border border-[#914e27]/50 p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <CalendarRange className="w-4 h-4 text-[#dfB8ff]" />
                    <h3
                      className="text-base font-bold text-[#fff5e2]"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      {CHALLENGES_CONFIG.weekly.title}
                    </h3>
                    {weeklyDone && (
                      <CheckCircle2 className="w-4 h-4 text-[#6ee79c]" aria-label="Completed this week" />
                    )}
                  </div>
                  <p className="text-xs text-[#e5be87]">{CHALLENGES_CONFIG.weekly.subtitle}</p>
                  <div className="text-xs text-[#f5d380]">
                    <span>{weekKey}</span>
                    <span aria-hidden="true"> · </span>
                    <span>
                      {weeklyDone
                        ? "Completed this week"
                        : `Reward: ${formatRewardsText(CHALLENGES_CONFIG.weekly.rewards)}`}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectMode("weekly");
                    onClose();
                  }}
                  className="wood-plaque-light min-h-[44px] w-full rounded-full px-5 py-2.5 text-xs font-bold text-[#3f1807] whitespace-nowrap cursor-pointer active:scale-[0.98] transition-transform"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {activeMode === "weekly" ? "Retry Weekly" : weeklyDone ? "Replay Weekly" : "Play Weekly"}
                </button>
              </div>

              {/* Timed Blitz */}
              <div className="rounded-2xl bg-black/25 border border-[#914e27]/50 p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Timer className="w-4 h-4 text-[#ffaa66]" />
                    <h3
                      className="text-base font-bold text-[#fff5e2]"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      {CHALLENGES_CONFIG.timed.title}
                    </h3>
                    {timedDone && (
                      <CheckCircle2 className="w-4 h-4 text-[#6ee79c]" aria-label="Completed" />
                    )}
                  </div>
                  <p className="text-xs text-[#e5be87]">{CHALLENGES_CONFIG.timed.subtitle}</p>
                  <div className="text-xs text-[#f5d380] tabular-nums">
                    <span>Best timed: {progress.bestTimedScore}</span>
                    <span aria-hidden="true"> · </span>
                    <span>Reward: {formatRewardsText(CHALLENGES_CONFIG.timed.rewards)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectMode("timed");
                    onClose();
                  }}
                  className="wood-plaque-light min-h-[44px] w-full rounded-full px-5 py-2.5 text-xs font-bold text-[#3f1807] whitespace-nowrap cursor-pointer active:scale-[0.98] transition-transform"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {activeMode === "timed" ? "Restart Blitz" : "Start 2:00 Blitz"}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {GOALS_LIST.map((goal) => {
                const done = progress.completedGoals.includes(goal.id);
                const cur = Math.min(goal.target, getGoalCurrentValue(goal.id, progress));
                const pct = Math.min(100, Math.round((cur / goal.target) * 100));

                return (
                  <div
                    key={goal.id}
                    className="rounded-2xl bg-black/25 border border-[#914e27]/50 p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          {done ? (
                            <CheckCircle2 className="w-4 h-4 text-[#6ee79c] shrink-0" />
                          ) : (
                            <Target className="w-4 h-4 text-[#f5d380] shrink-0" />
                          )}
                          <h3
                            className="text-sm font-bold text-[#fff5e2]"
                            style={{ fontFamily: "var(--font-display)" }}
                          >
                            {goal.title}
                          </h3>
                        </div>
                        <p className="text-xs text-[#e5be87] mt-0.5">{goal.description}</p>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-semibold text-[#f5d380] tabular-nums">
                          {done ? "Completed" : `${cur}/${goal.target}`}
                        </div>
                        <div className="text-[11px] text-[#cbb08b]">
                          {formatRewardsText(goal.rewards)}
                        </div>
                      </div>
                    </div>

                    <div className="h-2 rounded-full bg-black/35 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          done ? "bg-[#36cc6a]" : "bg-[#f8d12f]"
                        }`}
                        style={{ width: `${done ? 100 : pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer tip on Bonus Items */}
        <div className="px-5 py-3 border-t border-[#914e27]/60 bg-black/20 text-xs text-[#e5be87] shrink-0">
          Complete Challenges &amp; Goals to earn Prism Rings, Color Magnets, and Wood Hammers for your bottom tray.
        </div>
      </div>
    </div>
  );
}
