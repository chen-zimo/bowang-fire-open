import assert from "node:assert/strict";
import test from "node:test";
import { readState, writeState } from "../app/lib/state-storage.js";
import { createUnsentDraft, draftContentSignature, isDraftNoticeDismissed, readUnsentDrafts, setDraftNoticeDismissed } from "../app/lib/unsent-drafts.js";
import { createStateSync } from "../app/lib/state-sync.js";
import { APP_RELEASE } from "../app/lib/app-release.js";
import { sqliteD1 } from "./sqlite-d1.mjs";

const state = logs => ({ schemaVersion: 2, activePlanId: "p", plans: [{ id: "p", state: { plan: { name: "独立测试计划", start: "2026-09-01", end: "2026-09-30" }, goals: [], phases: [], logs } }] });
const request = (value, revision) => new Request("https://example.test/api/state", {
  method: "PUT", headers: revision === undefined ? {} : { "If-Match": revision }, body: JSON.stringify(value),
});
async function seed(db, value, revision = 1) {
  await readState(db, new Request("https://example.test/api/state"));
  await db.prepare("INSERT INTO app_state (id,payload,updated_at) VALUES (?,?,?)").bind("primary", JSON.stringify(value), revision).run();
}

test("two tabs loaded together cannot discard a record written by the first tab", async () => {
  const db = sqliteD1(); const before = state([{ id: "29", date: "2026-09-29" }]); await seed(db, before);
  const next = state([...before.plans[0].state.logs, { id: "30", date: "2026-09-30" }]);
  assert.equal((await writeState(db, request(next, "1"))).status, 200);
  assert.equal((await writeState(db, request(before, "1"))).status, 409);
  assert.deepEqual((await (await readState(db, new Request("https://example.test/api/state"))).json()).state, next);
  assert.deepEqual((await (await readState(db, new Request("https://example.test/api/state?revision=1"))).json()).state, before);
  db.database.close();
});

test("old clients without a revision cannot replace cloud data", async () => {
  const db = sqliteD1(); const current = state([{ id: "30" }]); await seed(db, current);
  assert.equal((await writeState(db, request(state([])))).status, 428);
  assert.deepEqual((await (await readState(db, new Request("https://example.test/api/state"))).json()).state, current);
  db.database.close();
});

test("simultaneous writes sharing a revision have only one winner", async () => {
  const db = sqliteD1(); await seed(db, state([]));
  const results = await Promise.all([writeState(db, request(state([{ id: "a" }]), "1")), writeState(db, request(state([{ id: "b" }]), "1"))]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(db.database.prepare("SELECT count(*) AS n FROM state_history").get().n, 1);
  db.database.close();
});

test("a history failure rolls back replacement and unchanged saves create no history", async () => {
  const db = sqliteD1(); const before = state([]); await seed(db, before);
  assert.equal((await writeState(db, request(before, "1"))).status, 200);
  assert.equal(db.database.prepare("SELECT count(*) AS n FROM state_history").get().n, 0);
  db.database.exec("CREATE TRIGGER stop_history BEFORE INSERT ON state_history BEGIN SELECT RAISE(ABORT, 'history unavailable'); END");
  await assert.rejects(() => writeState(db, request(state([{ id: "new" }]), "1")), /history unavailable/);
  assert.equal(db.database.prepare("SELECT payload FROM app_state").get().payload, JSON.stringify(before));
  db.database.close();
});

test("failed initialization and unchanged hydration perform no network writes", async () => {
  let calls = 0; const sync = createStateSync(async () => { calls++; return Response.json({ ok: true }); });
  await assert.rejects(() => sync.save(state([])), /读取失败/);
  sync.initialize(state([]), "1"); await sync.save(state([]));
  assert.equal(calls, 0);
});

test("the update check returns only a fresh site version and state revision", async () => {
  const db = sqliteD1();
  await seed(db, state([{ id: "private-record" }]), 7);
  const response = await readState(db, new Request("https://example.test/api/state?status=1"));
  assert.match(response.headers.get("Cache-Control"), /no-store/);
  assert.deepEqual(await response.json(), { version: APP_RELEASE.version, revision: "7" });
  db.database.close();
});

test("a page can refresh only when its displayed state is saved and the write queue is empty", async () => {
  const before = state([]);
  const after = state([{ id: "edit" }]);
  const sync = createStateSync(async () => Response.json({ ok: true, revision: "2" }));
  sync.initialize(before, "1");
  assert.equal(sync.savedRevision(before), "1");
  assert.equal(sync.savedRevision(after), null);
  const saving = sync.save(after);
  assert.equal(sync.savedRevision(before), null);
  await saving;
  assert.equal(sync.savedRevision(after), "2");
  sync.block();
  assert.equal(sync.savedRevision(after), null);
});

test("discarding navigation metadata from the comparison still preserves actual draft differences", () => {
  const current = state([{ id: "record", content: "saved content" }]);
  current.plans.push({ ...current.plans[0], id: "second" });
  const equivalent = {
    plans: current.plans.map(plan => ({ ...plan, updatedAt: "later", createdAt: "earlier" })),
    activePlanId: "second",
    schemaVersion: 2,
  };
  assert.equal(draftContentSignature(current), draftContentSignature(equivalent));
  const edited = structuredClone(equivalent);
  edited.plans[0].state.logs[0].content = "draft content";
  assert.notEqual(draftContentSignature(current), draftContentSignature(edited));
});

test("queued saves use the last acknowledged revision and stop after a conflict", async () => {
  const headers = []; let release;
  const sync = createStateSync(async (_url, options) => {
    headers.push(options.headers["If-Match"]);
    if (headers.length === 1) { await new Promise(resolve => { release = resolve; }); return Response.json({ ok: true, revision: "2" }); }
    return Response.json({ error: "已有更新" }, { status: 409 });
  });
  sync.initialize(state([]), "1");
  const first = sync.save(state([{ id: "a" }])); const second = sync.save(state([{ id: "a" }, { id: "b" }]));
  await new Promise(resolve => setImmediate(resolve)); release(); await first;
  await assert.rejects(() => second, /已有更新/);
  await assert.rejects(() => sync.save(state([{ id: "c" }])), /已停止/);
  assert.deepEqual(headers, ["1", "2"]);
});

test("a retry after the server committed recovers the revision without adding history", async () => {
  const db = sqliteD1();
  await seed(db, state([]));
  let attempt = 0;
  const sync = createStateSync(async (_url, options) => {
    const response = await writeState(db, new Request("https://example.test", options));
    if (++attempt === 1) throw new TypeError("connection lost after commit");
    return response;
  });
  const next = state([{ id: "saved" }]);
  sync.initialize(state([]), "1");
  await assert.rejects(sync.save(next), /connection lost/);
  assert.equal(sync.isSaved(next), false);
  assert.equal((await sync.save(next)).status, 200);
  assert.equal(sync.isSaved(next), true);
  assert.equal(db.database.prepare("SELECT count(*) AS n FROM state_history").get().n, 1);
  db.database.close();
});

test("an invalid save receipt does not mark a draft saved", async () => {
  const sync = createStateSync(async () => new Response("unexpected response"));
  const next = state([{ id: "new" }]);
  sync.initialize(state([]), "1");
  await assert.rejects(sync.save(next), /保存回执/);
  assert.equal(sync.isSaved(next), false);
});

function mockBrowserStorage() {
  const records = new Map();
  return {
    get length() { return records.size; },
    key: (index) => [...records.keys()][index],
    getItem: (key) => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
    removeItem: (key) => records.delete(key),
  };
}

test("tabs preserve separate drafts and an older save cannot erase newer queued edits", () => {
  const storage = mockBrowserStorage();
  const first = createUnsentDraft(() => storage, "one", () => 1);
  const second = createUnsentDraft(() => storage, "two", () => 2);
  const before = state([{ id: "before" }]);
  const after = state([{ id: "after" }]);
  const other = state([{ id: "other" }]);
  storage.setItem("bowang-unsent-portfolio", JSON.stringify(state([{ id: "legacy" }])));
  assert.equal(first.stage(before), true);
  assert.equal(second.stage(other), true);
  first.stage(after);
  first.acknowledge(before);
  assert.deepEqual(readUnsentDrafts(storage).map(({ portfolio }) => portfolio.plans[0].state.logs[0].id), ["other", "after", "legacy"]);
  first.acknowledge(after);
  assert.deepEqual(readUnsentDrafts(storage).map(({ portfolio }) => portfolio.plans[0].state.logs[0].id), ["other", "legacy"]);
  const unavailable = createUnsentDraft(() => { throw new Error("quota"); }, "three");
  assert.equal(unavailable.stage(state([])), false);
});

test("closing a draft notice survives reading it again, and leaves the downloaded data intact", () => {
  const storage = mockBrowserStorage();
  const savedCopy = state([{ id: "old" }]);
  const first = createUnsentDraft(() => storage, "one", () => 1);
  first.stage(savedCopy);
  const [draft] = readUnsentDrafts(storage);
  setDraftNoticeDismissed(storage, draft, true);

  const [afterRefresh] = readUnsentDrafts(storage);
  assert.equal(isDraftNoticeDismissed(storage, afterRefresh), true);
  assert.deepEqual(afterRefresh.portfolio, savedCopy);
  setDraftNoticeDismissed(storage, afterRefresh, false);
  assert.equal(isDraftNoticeDismissed(storage, afterRefresh), false);
  setDraftNoticeDismissed(storage, afterRefresh, true);

  const newCopy = state([{ id: "new" }]);
  first.stage(newCopy);
  const [restaged] = readUnsentDrafts(storage);
  assert.equal(restaged.updatedAt, draft.updatedAt);
  assert.equal(isDraftNoticeDismissed(storage, restaged), false);

  const anotherTab = createUnsentDraft(() => storage, "two", () => 2);
  anotherTab.stage(state([{ id: "independent" }]));
  setDraftNoticeDismissed(storage, restaged, true);
  const [other, retained] = readUnsentDrafts(storage);
  assert.equal(isDraftNoticeDismissed(storage, other), false);
  assert.equal(isDraftNoticeDismissed(storage, retained), true);
  first.acknowledge(newCopy);
  assert.equal(isDraftNoticeDismissed(storage, retained), false);
  assert.deepEqual(readUnsentDrafts(storage), [other]);
});

test("a changed legacy copy shows again after its previous notice was dismissed", () => {
  const storage = mockBrowserStorage();
  const key = "bowang-unsent-portfolio";
  storage.setItem(key, JSON.stringify(state([{ id: "legacy-1" }])));
  const [old] = readUnsentDrafts(storage);
  setDraftNoticeDismissed(storage, old, true);
  storage.setItem(key, JSON.stringify(state([{ id: "legacy-2" }])));
  assert.equal(isDraftNoticeDismissed(storage, readUnsentDrafts(storage)[0]), false);
});

test("missing new attachments, duplicate plan IDs and oversized Unicode cannot replace cloud data", async () => {
  const db = sqliteD1();
  const initial = state([]);
  await seed(db, initial);
  const withAttachment = state([]);
  withAttachment.plans[0].state.planSummary = { key: "plan-summaries/missing", name: "总结" };
  assert.equal((await writeState(db, request(withAttachment, "1"), { head: async () => null })).status, 422);
  const duplicate = { ...initial, plans: [...initial.plans, initial.plans[0]] };
  assert.equal((await writeState(db, request(duplicate, "1"))).status, 400);
  const large = state([{ id: "long", content: "字".repeat(667000) }]);
  assert.equal((await writeState(db, request(large, "1"))).status, 413);
  assert.equal(db.database.prepare("SELECT payload FROM app_state").get().payload, JSON.stringify(initial));
  db.database.close();
});
