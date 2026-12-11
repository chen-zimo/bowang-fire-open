function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

const QUANTITY_UNITS = new Set([
  "页", "题", "道", "天", "次", "篇", "章", "节", "讲", "课", "本", "个", "套", "小时", "分钟",
]);

const INTEGER_QUANTITY_UNITS = new Set([
  "页", "题", "道", "天", "次", "篇", "章", "节", "讲", "课", "本", "个", "套",
]);

export function goalMeasurementMode(goal) {
  const unit = String(goal?.unit || "").trim();
  if (unit === "%") return "judgment";
  if (QUANTITY_UNITS.has(unit)) return "quantity";
  if (goal?.measurementMode === "quantity" || goal?.measurementMode === "judgment") {
    return goal.measurementMode;
  }
  return "judgment";
}

/**
 * Deterministic progress for one measurable entry. This is the single source
 * used by the editor, storage validation, API guard and every history view.
 */
export function quantityProgressPercent(goal, amount) {
  if (
    goalMeasurementMode(goal) !== "quantity" ||
    finiteNumber(goal?.target) <= 0
  ) {
    return 0;
  }
  return finiteNumber(amount) / finiteNumber(goal.target) * 100;
}

export function progressPercentForLog(log, goals) {
  const goal = Array.isArray(goals)
    ? goals.find((item) => item.id === log.goalId)
    : goals;
  if (!goal) return 0;
  if (
    goalMeasurementMode(goal) === "quantity" &&
    finiteNumber(goal.target) > 0 &&
    finiteNumber(log.amount) !== 0 &&
    (log.kind !== "adjustment" || log.adjustmentMode === "quantity")
  ) {
    return quantityProgressPercent(goal, log.amount);
  }
  return finiteNumber(log.confirmed);
}

export function goalProgressForLogs(goal, logs) {
  return logs
    .filter((log) => log.goalId === goal.id)
    .reduce((sum, log) => sum + progressPercentForLog(log, goal), 0);
}

export function actualAmountForGoal(goal, logs) {
  return goalProgressSnapshot(goal, logs).effectiveAmount;
}

export function goalAmountPrecision(goal) {
  return INTEGER_QUANTITY_UNITS.has(String(goal?.unit || "").trim()) ? 0 : 1;
}

export function roundGoalAmount(goal, value) {
  const precision = goalAmountPrecision(goal);
  const factor = 10 ** precision;
  return Math.round((finiteNumber(value) + Number.EPSILON) * factor) / factor;
}

export function isLegacyQuantityAdjustment(log, goal) {
  return Boolean(
    goal &&
    goalMeasurementMode(goal) === "quantity" &&
    log?.kind === "adjustment" &&
    log.adjustmentMode !== "quantity",
  );
}

export function quantityAmountForLog(log, goal) {
  if (!goal || goalMeasurementMode(goal) !== "quantity") {
    return finiteNumber(log?.amount);
  }
  if (isLegacyQuantityAdjustment(log, goal)) {
    return finiteNumber(log.confirmed) * finiteNumber(goal.target) / 100;
  }
  return finiteNumber(log?.amount);
}

/**
 * One authoritative snapshot for every quantity/progress surface.
 * Legacy percentage calibrations remain unchanged in storage, but are exposed
 * as an explicit current-target equivalent until the owner confirms conversion.
 */
export function goalProgressSnapshot(goal, logs) {
  const goalLogs = (logs || []).filter((log) => log.goalId === goal.id);
  const directAmount = goalLogs
    .filter((log) => log.kind !== "adjustment")
    .reduce((sum, log) => sum + finiteNumber(log.amount), 0);
  const quantityAdjustmentAmount = goalLogs
    .filter((log) => log.kind === "adjustment" && log.adjustmentMode === "quantity")
    .reduce((sum, log) => sum + finiteNumber(log.amount), 0);
  const legacyAdjustments = goalLogs.filter((log) => isLegacyQuantityAdjustment(log, goal));
  const legacyAdjustmentPercent = legacyAdjustments
    .reduce((sum, log) => sum + finiteNumber(log.confirmed), 0);
  const legacyEquivalentAmount = legacyAdjustmentPercent * finiteNumber(goal.target) / 100;

  if (goalMeasurementMode(goal) === "quantity" && finiteNumber(goal.target) > 0) {
    const effectiveAmount = directAmount + quantityAdjustmentAmount + legacyEquivalentAmount;
    return {
      directAmount,
      quantityAdjustmentAmount,
      legacyAdjustmentPercent,
      legacyEquivalentAmount,
      legacyAdjustmentCount: legacyAdjustments.length,
      effectiveAmount,
      progress: effectiveAmount / finiteNumber(goal.target) * 100,
    };
  }

  return {
    directAmount,
    quantityAdjustmentAmount: 0,
    legacyAdjustmentPercent: 0,
    legacyEquivalentAmount: 0,
    legacyAdjustmentCount: 0,
    effectiveAmount: directAmount,
    progress: goalLogs.reduce((sum, log) => sum + progressPercentForLog(log, goal), 0),
  };
}

/**
 * Convert one goal-progress delta into its contribution to the total plan.
 * Both ordinary work and progress adjustments use the same goal weight.
 */
export function weightedContributionForLog(log, goals) {
  const goal = goals.find((item) => item.id === log.goalId);
  if (!goal) return 0;
  return progressPercentForLog(log, goal) * (finiteNumber(goal.weight) / 100);
}

/**
 * Attribute every progress delta whose date falls inside an inclusive phase.
 * Positive adjustments add to the phase; negative adjustments subtract from it.
 */
export function contributionBreakdownForRange(logs, goals, start, end) {
  return logs.reduce(
    (breakdown, log) => {
      if (!log.date || log.date < start || log.date > end) return breakdown;
      const contribution = weightedContributionForLog(log, goals);
      if (log.kind === "adjustment") {
        breakdown.adjustment += contribution;
      } else {
        breakdown.work += contribution;
      }
      breakdown.total += contribution;
      return breakdown;
    },
    { work: 0, adjustment: 0, total: 0 },
  );
}
