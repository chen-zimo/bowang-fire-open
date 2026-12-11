import { goalMeasurementMode, goalProgressSnapshot } from "./progress-contribution.js";

const round = (value) => Number(value.toFixed(1));
const clamp = (value) => Math.min(100, Math.max(0, value));

export function normalizedPlanningWeights(goals) {
  const total = goals.reduce((sum, goal) => sum + Math.max(0, goal.weight), 0);
  const normalized = goals.map((goal) => ({ ...goal,
    weight: round(total > 0 ? Math.max(0, goal.weight) / total * 100 : 100 / Math.max(1, goals.length)),
  }));
  if (normalized.length) normalized[normalized.length - 1].weight = round(
    normalized[normalized.length - 1].weight + 100 - round(normalized.reduce((sum, goal) => sum + goal.weight, 0)),
  );
  return normalized;
}

export function planningGoalImpacts(state, draft) {
  if (!draft) return [];
  const merged = [...state.goals];
  const draftIds = new Map();
  for (const [index, proposed] of draft.goals.entries()) {
    const existing = merged.find((goal) => goal.id === proposed.existingGoalId)
      || merged.find((goal) => goal.name.trim() === proposed.name.trim());
    const id = existing?.id || `preview-${proposed.tempId}`;
    draftIds.set(id, proposed);
    const next = { ...proposed, id, name: proposed.name.trim() || `目标 ${index + 1}`,
      target: Math.max(1, Number(proposed.target) || 100), unit: proposed.unit.trim() || "%",
      weight: Math.max(0, Number(proposed.weight) || 0),
      measurementMode: goalMeasurementMode(proposed),
      understanding: proposed.understanding || existing?.understanding };
    const position = merged.findIndex((goal) => goal.id === id);
    if (position < 0) merged.push(next); else merged[position] = next;
  }
  return normalizedPlanningWeights(merged).map((after) => {
    const before = state.goals.find((goal) => goal.id === after.id);
    const proposed = draftIds.get(after.id);
    const previousProgress = before ? clamp(goalProgressSnapshot(before, state.logs).progress) : 0;
    const mode = goalMeasurementMode(after);
    const intendedProgress = clamp(Number(proposed?.currentProgress) || 0);
    const rebaseline = Boolean(before && proposed && mode === "judgment" && Math.abs(intendedProgress - previousProgress) >= 0.05);
    const initial = !before && intendedProgress > 0;
    const initialProgress = mode === "quantity"
      ? clamp(round(after.target * intendedProgress / 100) / after.target * 100)
      : intendedProgress;
    const afterProgress = initial ? initialProgress : rebaseline
      ? clamp(goalProgressSnapshot(after, state.logs).progress + round(intendedProgress - previousProgress))
      : clamp(goalProgressSnapshot(after, state.logs).progress);
    return { before, after, previousProgress: round(previousProgress), afterProgress: round(afterProgress),
      rebaseline, initial, retained: !proposed,
      recordEffect: rebaseline ? `新增重新定标记录 ${round(intendedProgress - previousProgress) > 0 ? "+" : ""}${round(intendedProgress - previousProgress)}%`
        : initial ? `新增已有成果初始化记录 ${round(initialProgress)}%（日期为今天）`
          : "原历史记录保留，不新增进度记录" };
  });
}
