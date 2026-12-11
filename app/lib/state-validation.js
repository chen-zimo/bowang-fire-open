export function isStoredWorkspace(value) {
  return Boolean(
    value && typeof value === "object" &&
    typeof value.plan?.name === "string" &&
    typeof value.plan.start === "string" &&
    typeof value.plan.end === "string" &&
    Array.isArray(value.goals) &&
    Array.isArray(value.phases) &&
    Array.isArray(value.logs) &&
    value.logs.every((log) => typeof log?.id === "string")
  );
}

export function isStoredPortfolio(value) {
  if (value?.schemaVersion !== 2 || typeof value.activePlanId !== "string" ||
      !Array.isArray(value.plans) || !value.plans.length) return false;
  const ids = new Set();
  for (const space of value.plans) {
    if (typeof space?.id !== "string" || !space.id || ids.has(space.id) || !isStoredWorkspace(space.state)) return false;
    ids.add(space.id);
  }
  return ids.has(value.activePlanId);
}
