import { goalAmountPrecision, goalMeasurementMode, progressPercentForLog } from "./progress-contribution.js";

// Work durations are minutes. Attribute each record once by its own date,
// independently for every phase, including both boundary dates.
export function phaseInvestedHours(phase, logs) {
  if (!phase.start || !phase.end || phase.start > phase.end) return 0;
  const minutes = logs.reduce((sum, log) => {
    if (!log.date || log.date < phase.start || log.date > phase.end || log.kind === "adjustment") return sum;
    const duration = Number(log.duration);
    return Number.isFinite(duration) && duration > 0 ? sum + duration : sum;
  }, 0);
  return minutes / 60;
}

// Missing goalExpectations means a legacy phase. An explicit empty list means
// the owner has removed its goal arrangements; do not revive the old share.
export function phaseGoalEntries(phase, goals) {
  const seen = new Set();
  return (Array.isArray(phase.goalExpectations) ? phase.goalExpectations : []).filter((entry) => {
    if (!entry || seen.has(entry.goalId) || !goals.some((goal) => goal.id === entry.goalId)) return false;
    seen.add(entry.goalId);
    return true;
  });
}

export function phaseGoalExpectedProgress(goal, entry) {
  if (entry.expectedAmount === null || entry.expectedAmount === undefined || entry.expectedAmount === "") return null;
  const amount = Number(entry.expectedAmount);
  if (!Number.isFinite(amount) || amount < 0) return null;
  if (goalMeasurementMode(goal) === "quantity") {
    return Number(goal.target) > 0 ? amount / Number(goal.target) * 100 : null;
  }
  return amount;
}

export function phaseExpectationSummary(phase, goals) {
  if (!Array.isArray(phase.goalExpectations)) {
    const share = Number(phase.targetShare);
    return { total: Number.isFinite(share) && share > 0 ? share : null, incomplete: false, legacy: true };
  }
  const entries = phaseGoalEntries(phase, goals);
  let total = 0, configured = 0;
  for (const entry of entries) {
    const goal = goals.find((goal) => goal.id === entry.goalId);
    const progress = phaseGoalExpectedProgress(goal, entry);
    if (progress === null) continue;
    total += progress * (Number(goal.weight) || 0) / 100;
    configured++;
  }
  return { total: configured ? total : null, incomplete: configured < entries.length, legacy: false };
}

export function phaseGoalProgress(phase, goal, logs) {
  const progress = logs.filter((log) => log.goalId === goal.id && log.date >= phase.start && log.date <= phase.end)
    .reduce((sum, log) => sum + progressPercentForLog(log, goal), 0);
  const quantity = goalMeasurementMode(goal) === "quantity";
  return { progress, amount: quantity ? progress * Number(goal.target) / 100 : progress, contribution: progress * (Number(goal.weight) || 0) / 100 };
}

export function phaseGoalRemaining(phase, goal, logs) {
  const before = logs.filter((log) => log.goalId === goal.id && log.date < phase.start)
    .reduce((sum, log) => sum + progressPercentForLog(log, goal), 0);
  const quantity = goalMeasurementMode(goal) === "quantity";
  const remaining = Math.max(0, 100 - Math.max(0, before)) * (quantity ? Number(goal.target) / 100 : 1);
  const factor = 10 ** (quantity ? goalAmountPrecision(goal) : 1);
  return Math.floor((remaining + Number.EPSILON) * factor) / factor;
}

export function upsertPhaseGoal(phase, entry) {
  const current = Array.isArray(phase.goalExpectations) ? phase.goalExpectations : [];
  return { ...phase, goalExpectations: current.some((item) => item.goalId === entry.goalId)
    ? current.map((item) => item.goalId === entry.goalId ? entry : item)
    : [...current, entry] };
}

export function removePhaseGoal(phase, goalId) {
  return { ...phase, goalExpectations: (phase.goalExpectations || []).filter((entry) => entry.goalId !== goalId) };
}
