export function workspaceStates(state) {
  if (!state || typeof state !== "object") return [];
  const plans = state.plans;
  if (Array.isArray(plans)) {
    return plans
      .map((item) => item && typeof item === "object" ? item.state : null)
      .filter((item) => item && typeof item === "object");
  }
  return [state];
}

export function attachmentReferences(state) {
  const references = new Map();
  for (const workspace of workspaceStates(state)) {
    const traces = workspace.heartTraces;
    for (const trace of Array.isArray(traces) ? traces : []) {
      if (!trace || typeof trace !== "object") continue;
      const images = trace.images;
      if (!Array.isArray(images)) continue;
      for (const image of images) {
        if (!image || typeof image !== "object") continue;
        const candidate = image;
        if (typeof candidate.key !== "string" || !candidate.key.startsWith("heart-traces/")) continue;
        references.set(candidate.key, {
          key: candidate.key,
          name: typeof candidate.name === "string" ? candidate.name : undefined,
          type: typeof candidate.type === "string" ? candidate.type : undefined,
          kind: "image",
        });
      }
    }
    const summary = workspace.planSummary;
    if (summary && typeof summary === "object") {
      const candidate = summary;
      if (typeof candidate.key === "string" && candidate.key.startsWith("plan-summaries/")) {
        references.set(candidate.key, {
          key: candidate.key,
          name: typeof candidate.name === "string" ? candidate.name : undefined,
          type: typeof candidate.type === "string" ? candidate.type : undefined,
          kind: "document",
        });
      }
    }
  }
  return [...references.values()];
}
