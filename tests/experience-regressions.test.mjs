import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { buildDayScoreThresholds, automaticDayScore } from "../app/lib/day-assessment.js";
import { backupCompleteness, requireBackupCapacity } from "../app/lib/backup-integrity.js";
import { planningGoalImpacts } from "../app/lib/planning-impact.js";
import { phaseDisplayPosition, timelineTicks } from "../app/lib/timeline-display.js";
import { buildPlanExportSnapshot, buildPlanAnalysisDocument } from "../app/lib/plan-word-export.js";
import { Packer } from "docx";
import { sqliteD1 } from "./sqlite-d1.mjs";

const base = JSON.parse(await readFile(new URL("./fixtures/plan-export-state.json", import.meta.url), "utf8"));

test("exports automatic calendar ratings, note-only days and manual overrides without changing state", () => {
  const state = structuredClone(base);
  state.dayAssessments = { "2024-04-09": { level: 2, note: "今天只写复盘，没有推进", manual: false },
    "2024-04-10": { level: 4, note: "自主评价", manual: true } };
  const before = JSON.stringify(state);
  const snapshot = buildPlanExportSnapshot(state, { rangeStart: "2024-04-01", rangeEnd: "2024-04-10", exportedAt: "2024-04-11T02:00:00Z" });
  const first = snapshot.days[0];
  assert.equal(first.assessment, ["没有贡献", "少量推进", "稳步推进", "按期推进", "超额推进"][automaticDayScore(first.contribution, buildDayScoreThresholds(state.plan)) - 1] + "（系统）");
  assert.equal(snapshot.days.find(day => day.date === "2024-04-09").summary, "今天只写复盘，没有推进");
  assert.equal(snapshot.days.find(day => day.date === "2024-04-10").assessment, "按期推进（自评）");
  assert.equal(snapshot.metrics.activeDays, 8);
  assert.match(first.goalProgressLabel, /整理规则卡/);
  assert.equal(JSON.stringify(state), before);
});

test("export evaluates today in Beijing and uses raw contributions at threshold boundaries", () => {
  const state = { plan: { start: "2026-08-01", end: "2026-08-10" }, goals: [{ id: "g", weight: 100, unit: "%" }], phases: [], logs: [
    { id: "a", goalId: "g", date: "2026-08-01", confirmed: 4.99 },
    { id: "b", goalId: "g", date: "2026-08-02", confirmed: 10 },
  ] };
  const result = buildPlanExportSnapshot(state, { rangeStart: "2026-08-01", rangeEnd: "2026-08-02", exportedAt: "2026-08-01T16:01:00Z" });
  assert.equal(result.days[0].assessment, "少量推进（系统）");
  assert.equal(result.days[1].assessment, "今日进行中");
});

test("planning preview includes retained normalized weights and judgment rebaseline", () => {
  const state = { goals: [{ id: "a", name: "数量", target: 100, unit: "页", weight: 60 }, { id: "b", name: "判断", target: 100, unit: "%", weight: 30 }, { id: "c", name: "保留", unit: "%", weight: 10 }], logs: [
    { goalId: "a", amount: 25, confirmed: 25 }, { goalId: "b", confirmed: 20 },
  ] };
  const impacts = planningGoalImpacts(state, { goals: [
    { existingGoalId: "a", tempId: "a", name: "数量", target: 200, unit: "页", weight: 30, currentProgress: 80 },
    { existingGoalId: "b", tempId: "b", name: "判断", target: 100, unit: "%", weight: 30, currentProgress: 35 },
  ] });
  assert.equal(impacts[0].afterProgress, 12.5);
  assert.equal(impacts[0].rebaseline, false);
  assert.equal(impacts[1].rebaseline, true);
  assert.equal(impacts[1].afterProgress, 35);
  assert.equal(impacts[2].retained, true);
  assert.equal(impacts[2].after.weight, 14.2);
  assert.equal(Number(impacts.reduce((sum, row) => sum + row.after.weight, 0).toFixed(1)), 100);
});

test("short and clipped stages retain actual inclusive date proportions", () => {
  const plan = { start: "2026-01-01", end: "2026-12-31" };
  const single = phaseDisplayPosition(plan, { start: "2026-12-31", end: "2026-12-31" });
  assert.ok(parseFloat(single.width) < 1);
  assert.equal(Number((parseFloat(single.left) + parseFloat(single.width)).toFixed(8)), 100);
  assert.equal(phaseDisplayPosition(plan, { start: "2025-01-01", end: "2025-12-31" }).display, "none");
  assert.equal(timelineTicks("2026-01-01", "2026-12-31").length, 12);
  assert.equal(timelineTicks("2026-08-01", "2026-08-14").length, 2);
  assert.ok(timelineTicks("2026-01-01", "2030-12-31").length <= 12);
});

test("planning preview matches quantity initialization rounding", () => {
  const [impact] = planningGoalImpacts({ goals: [], logs: [] }, { goals: [
    { tempId: "small", name: "小任务", target: 3, unit: "页", weight: 100, currentProgress: 1 },
  ] });
  assert.equal(impact.afterProgress, 0);
  assert.match(impact.recordEffect, /初始化记录 0%/);
});

test("legacy backups cannot claim verified completeness and over-limit archives fail explicitly", () => {
  assert.equal(backupCompleteness({ images: 1, copiedImages: 1 }).status, "legacy");
  assert.equal(backupCompleteness({ integrityVersion: 1, images: 2, copiedImages: 1 }).missing, 1);
  assert.throws(() => requireBackupCapacity(Array(221).fill({})), /221.*220/);
});

// The route is bundled against an in-memory D1/R2 implementation. No request
// can reach production or use the local application's persistent storage.
async function mockBackupRoute(state, assetKeys = [], prior = [], failRetention = false) {
  const rows = new Map(prior.map(row => [row.id, row]));
  const assets = new Map(assetKeys.map(key => [key, new Uint8Array([1, 2, 3])]));
  const object = key => assets.has(key) ? { arrayBuffer: async () => assets.get(key).buffer, httpMetadata: {} } : null;
  const db = sqliteD1();
  db.database.exec(`CREATE TABLE app_state (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE state_backups (id TEXT PRIMARY KEY, label TEXT NOT NULL, reason TEXT NOT NULL, app_version INTEGER NOT NULL, payload TEXT NOT NULL, image_manifest TEXT NOT NULL, stats TEXT NOT NULL, created_at INTEGER NOT NULL);`);
  if (state !== null) db.database.prepare("INSERT INTO app_state VALUES (?,?,?)").run("primary", JSON.stringify(state), 1);
  for (const row of prior) db.database.prepare("INSERT INTO state_backups VALUES (?,?,?,?,?,?,?,?)").run(row.id, row.label || "旧点", row.reason || "manual", row.app_version || 49, row.payload, row.image_manifest || "[]", row.stats || "{}", row.created_at);
  const originalPrepare = db.prepare;
  db.prepare = sql => {
    const statement = originalPrepare(sql);
    const execute = statement.execute.bind(statement);
    const readFirst = statement.first.bind(statement);
    const refresh = () => {
      rows.clear();
      for (const row of db.database.prepare("SELECT * FROM state_backups").all()) rows.set(row.id, row);
      state = JSON.parse(db.database.prepare("SELECT payload FROM app_state").get()?.payload ?? "null");
    };
    statement.execute = () => {
      const result = execute();
      refresh();
      return result;
    };
    if (sql.startsWith("DELETE FROM state_backups")) statement.first = async () => {
      const result = await readFirst();
      refresh();
      return result;
    };
    if (failRetention && sql.includes("WHERE id !=")) statement.all = async () => { throw new Error("retention failure"); };
    return statement;
  };
  const env = { MEDIA: { get: async key => object(key), head: async key => object(key), put: async (key, bytes) => assets.set(key, new Uint8Array(bytes)), delete: async keys => [keys].flat().forEach(key => assets.delete(key)) }, DB: db };
  globalThis.__bowangBackupTestEnv = env;
  const bundled = await build({ entryPoints: ["app/api/backups/route.ts"], bundle: true, write: false, platform: "node", format: "esm", plugins: [{ name: "mock-workers", setup(builder) {
    builder.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "mock", namespace: "mock" }));
    builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: "export const env = globalThis.__bowangBackupTestEnv;" }));
  } }] });
  const source = bundled.outputFiles[0].text + `\n// ${crypto.randomUUID()}`;
  const route = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
  return { route, rows, assets, getState: () => state };
}

function backupState(count) { return { plan: { name: "独立备份计划", start: "2026-09-01", end: "2026-09-30" }, goals: [], phases: [], logs: [], heartTraces: [{ images: Array.from({ length: count }, (_, i) => ({ key: `heart-traces/${i}`, name: `照片${i}` })) }] }; }

test("backup endpoint rejects 221 assets before copies, persistence or retention cleanup", async () => {
  const { route, rows, assets } = await mockBackupRoute(backupState(221));
  const response = await route.POST(new Request("https://example.test/api/backups", { method: "POST", body: "{}" }));
  assert.equal(response.status, 500); assert.match((await response.json()).error, /超过/);
  assert.equal(rows.size, 0); assert.equal(assets.size, 0);
});

test("missing backup attachment cleans partial copies and never creates a success point", async () => {
  const { route, rows, assets } = await mockBackupRoute(backupState(2), ["heart-traces/0"]);
  const response = await route.POST(new Request("https://example.test", { method: "POST", body: "{}" }));
  assert.equal(response.status, 500); assert.match((await response.json()).error, /照片1.*缺失/);
  assert.equal(rows.size, 0); assert.deepEqual([...assets.keys()], ["heart-traces/0"]);
});

test("successful backup records verified totals for every attachment", async () => {
  const { route, rows } = await mockBackupRoute(backupState(2), ["heart-traces/0", "heart-traces/1"]);
  const response = await route.POST(new Request("https://example.test", { method: "POST", body: "{}" }));
  const { backup } = await response.json(); assert.equal(response.status, 200);
  assert.equal(backup.stats.images, 2); assert.equal(backup.stats.copiedImages, 2);
  assert.equal(backupCompleteness(backup.stats).status, "complete"); assert.equal(rows.size, 1);
});

test("a retention error preserves the newly saved attachment copies", async () => {
  const { route, rows, assets } = await mockBackupRoute(backupState(1), ["heart-traces/0"], [], true);
  const response = await route.POST(new Request("https://example.test", { method: "POST", body: "{}" }));
  assert.equal(response.status, 500); assert.match((await response.json()).error, /完整保存.*清理未完成/);
  assert.equal(rows.size, 1);
  const [row] = rows.values();
  for (const item of JSON.parse(row.image_manifest)) assert.ok(assets.has(item.backupKey));
});

test("restoring an incomplete legacy point stops before replacing state", async () => {
  const initial = backupState(0); const target = { id: "old", payload: JSON.stringify(backupState(2)), image_manifest: "[]", created_at: 1 };
  const { route, rows, getState } = await mockBackupRoute(initial, [], [target]);
  const response = await route.PUT(new Request("https://example.test", { method: "PUT", headers: { "If-Match": "1" }, body: JSON.stringify({ id: "old" }) }));
  assert.equal(response.status, 500); assert.match((await response.json()).error, /全部附件/);
  assert.equal(rows.size, 1); assert.deepEqual(getState(), initial);
});

test("old and stale backup restore requests stop before creating safety copies or replacing state", async () => {
  const initial = backupState(0);
  const target = { id: "old", payload: JSON.stringify(backupState(1)), image_manifest: "[]", created_at: 1 };
  const { route, rows, getState } = await mockBackupRoute(initial, [], [target]);
  for (const [headers, status] of [[{}, 428], [{ "If-Match": "2" }, 409]]) {
    const response = await route.PUT(new Request("https://example.test", { method: "PUT", headers, body: JSON.stringify({ id: "old" }) }));
    assert.equal(response.status, status);
    assert.equal(rows.size, 1);
    assert.deepEqual(getState(), initial);
  }
});

test("restoring the oldest of 30 points preserves its files while creating the safety point", async () => {
  const targetState = backupState(1);
  const prior = Array.from({ length: 30 }, (_, i) => ({ id: `old-${i}`, payload: JSON.stringify(i ? backupState(0) : targetState), image_manifest: i ? "[]" : JSON.stringify([{ key: "heart-traces/0", backupKey: "saved-photo", kind: "image" }]), created_at: i }));
  const { route, rows, assets, getState } = await mockBackupRoute(backupState(0), ["saved-photo"], prior);
  const response = await route.PUT(new Request("https://example.test", { method: "PUT", headers: { "If-Match": "1" }, body: JSON.stringify({ id: "old-0" }) }));
  assert.equal(response.status, 200); assert.equal(rows.size, 30); assert.ok(rows.has("old-0"));
  assert.ok(assets.has("heart-traces/0")); assert.deepEqual(getState(), targetState);
});

test("a backup prepared against an older revision cannot be used to protect an overwrite", async () => {
  const { route, rows } = await mockBackupRoute(backupState(0));
  const response = await route.POST(new Request("https://example.test", {
    method: "POST", headers: { "If-Match": "0" }, body: JSON.stringify({ reason: "before_import" }),
  }));
  assert.equal(response.status, 409);
  assert.equal(rows.size, 0);
});

test("restore repairs a missing live attachment before protecting the current workspace", async () => {
  const current = backupState(2);
  const target = {
    id: "old", payload: JSON.stringify(current), created_at: 1,
    image_manifest: JSON.stringify([0, 1].map(i => ({ key: `heart-traces/${i}`, backupKey: `saved-${i}` }))),
  };
  const { route, rows, assets } = await mockBackupRoute(current, ["saved-0", "saved-1", "heart-traces/1"], [target]);
  assets.set("heart-traces/1", new Uint8Array([9]));
  const response = await route.PUT(new Request("https://example.test", {
    method: "PUT", headers: { "If-Match": "1" }, body: JSON.stringify({ id: "old" }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual([...assets.get("heart-traces/0")], [1, 2, 3]);
  assert.deepEqual([...assets.get("heart-traces/1")], [9]);
  assert.ok([...rows.values()].some(row => row.reason === "before_restore"));
});

test("a full backup can restore a missing primary workspace", async () => {
  const target = { id: "old", payload: JSON.stringify(backupState(0)), created_at: 1 };
  const { route, rows, getState } = await mockBackupRoute(null, [], [target]);
  const response = await route.PUT(new Request("https://example.test", {
    method: "PUT", headers: { "If-Match": "0" }, body: JSON.stringify({ id: "old" }),
  }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).safetyBackup, null);
  assert.deepEqual(getState(), backupState(0));
  assert.equal(rows.size, 1);
});

test("Word package contains a navigable TOC and an explicit range guide", async () => {
  const blob = await Packer.toBuffer(buildPlanAnalysisDocument(base, { rangeEnd: "2024-04-08", exportedAt: "2024-04-11T03:00:00Z" }));
  assert.ok(blob.length > 1000);
  // Inspect XML without depending on Word/WPS field update behavior.
  const { unzipSync } = await import("fflate");
  const zip = unzipSync(blob); const xml = new TextDecoder().decode(zip["word/document.xml"]);
  assert.match(xml, /TOC/); assert.match(xml, /阅读范围与数字口径/); assert.match(xml, /逐目标推进/);
  assert.match(xml, /w:anchor="chapter-1"/); assert.match(xml, /w:name="chapter-8"/);
});
