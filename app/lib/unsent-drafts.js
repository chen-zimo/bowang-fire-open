const DRAFT_PREFIX = "bowang-unsent-portfolio:";
const LEGACY_DRAFT_KEY = "bowang-unsent-portfolio";
const DISMISSED_PREFIX = "bowang-dismissed-draft:";

function draftNoticeVersion(draft) {
  if (draft.editId) return draft.editId;
  // Old snapshots lack an edit ID, so include their contents in the marker.
  const content = JSON.stringify(draft.portfolio);
  let signature = 2166136261;
  for (let i = 0; i < content.length; i++) signature = Math.imul(signature ^ content.charCodeAt(i), 16777619);
  return `${draft.updatedAt}:${content.length}:${signature >>> 0}`;
}

export function isDraftNoticeDismissed(storage, draft) {
  const marker = storage.getItem(DISMISSED_PREFIX + draft.key);
  return marker !== null && marker === draftNoticeVersion(draft);
}

export function setDraftNoticeDismissed(storage, draft, dismissed) {
  const key = DISMISSED_PREFIX + draft.key;
  if (dismissed) storage.setItem(key, draftNoticeVersion(draft));
  else storage.removeItem(key);
}

// Navigation and plan-space timestamps carry no record changes.
export function draftContentSignature(portfolio) {
  const { activePlanId, plans, ...contents } = portfolio;
  return JSON.stringify({
    ...contents,
    plans: plans.map(({ updatedAt, createdAt, ...plan }) => plan),
  }, (_key, value) => value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
    : value);
}

export function createUnsentDraft(storage, id, now = Date.now) {
  const key = DRAFT_PREFIX + id;
  let editSequence = 0;
  return {
    stage(portfolio) {
      try {
        const updatedAt = now();
        storage().setItem(key, JSON.stringify({ updatedAt, editId: `${updatedAt}-${++editSequence}`, portfolio }));
        return true;
      } catch {
        return false;
      }
    },
    acknowledge(portfolio) {
      try {
        const entry = JSON.parse(storage().getItem(key) || "null");
        if (entry && JSON.stringify(entry.portfolio) === JSON.stringify(portfolio)) {
          storage().removeItem(key);
          storage().removeItem(DISMISSED_PREFIX + key);
        }
      } catch {
        // Leave any recovery copy in place when browser storage is unavailable.
      }
    },
  };
}

export function readUnsentDrafts(storage) {
  const drafts = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key || (key !== LEGACY_DRAFT_KEY && !key.startsWith(DRAFT_PREFIX))) continue;
    try {
      const value = JSON.parse(storage.getItem(key));
      if (value) drafts.push(key === LEGACY_DRAFT_KEY
        ? { key, updatedAt: 0, portfolio: value }
        : { ...value, key });
    } catch {
      // One broken entry must not hide the other recoverable drafts.
    }
  }
  return drafts.sort((a, b) => b.updatedAt - a.updatedAt);
}
