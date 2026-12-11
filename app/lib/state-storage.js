import { attachmentReferences } from "./state-attachments.js";
import { isStoredPortfolio } from "./state-validation.js";
import { APP_RELEASE } from "./app-release.js";

// A revision check prevents an older browser tab from replacing newer data.
// Text history is separate from full backups, which also copy R2 attachments.
export const STATE_ROW_LIMIT_BYTES = 2_000_000;
export const textBytes = (value) => new TextEncoder().encode(value).byteLength;

export async function ensureStateTables(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS app_state (
      id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS state_history (
      revision INTEGER PRIMARY KEY, payload TEXT NOT NULL, saved_at INTEGER NOT NULL
    )`),
  ]);
}

export async function readState(db, request) {
  await ensureStateTables(db);
  const url = new URL(request.url);
  if (url.searchParams.has("status")) {
    const row = await db.prepare("SELECT updated_at FROM app_state WHERE id = ?").bind("primary").first();
    return Response.json({ version: APP_RELEASE.version, revision: String(row?.updated_at ?? 0) }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (url.searchParams.has("history")) {
    const rows = await db.prepare("SELECT revision, saved_at FROM state_history ORDER BY revision DESC LIMIT 100").all();
    return Response.json({ history: rows.results }, { headers: { "Cache-Control": "no-store" } });
  }
  const historical = url.searchParams.get("revision");
  const row = historical
    ? await db.prepare("SELECT payload, revision AS updated_at FROM state_history WHERE revision = ?").bind(historical).first()
    : await db.prepare("SELECT payload, updated_at FROM app_state WHERE id = ? LIMIT 1").bind("primary").first();
  if (historical && !row) return Response.json({ error: "这份历史记录不存在。" }, { status: 404 });
  return Response.json({ state: row ? JSON.parse(row.payload) : null, revision: String(row?.updated_at || 0) }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function writeState(db, request, media) {
  const expected = request.headers.get("If-Match");
  if (!expected || !/^\d+$/.test(expected) || !Number.isSafeInteger(Number(expected))) {
    return Response.json({ error: "旧页面已停止写入。请先下载页面数据副本，再刷新使用新版。" }, { status: 428 });
  }
  let state;
  try { state = await request.json(); } catch {
    return Response.json({ error: "数据格式错误，保存未开始。" }, { status: 400 });
  }
  if (!isStoredPortfolio(state)) {
    return Response.json({ error: "计划数据不完整，保存未开始。" }, { status: 400 });
  }
  const payload = JSON.stringify(state);
  if (textBytes(payload) > STATE_ROW_LIMIT_BYTES - 100) {
    return Response.json({ error: "计划数据已接近数据库单条容量上限，本次尚未保存。请下载本页数据副本。" }, { status: 413 });
  }
  await ensureStateTables(db);
  const row = await db.prepare("SELECT payload, updated_at FROM app_state WHERE id = ? LIMIT 1").bind("primary").first();
  // A retry after a lost response can adopt the revision if the entire state matches.
  if (row?.payload === payload) return Response.json({ ok: true, revision: String(row.updated_at) });
  if (String(row?.updated_at || 0) !== expected) {
    return Response.json({ error: "另一页面已保存更新，本页内容未覆盖已保存的数据。请先下载本页数据副本。" }, { status: 409 });
  }
  if (media) {
    const existing = new Set(row ? attachmentReferences(JSON.parse(row.payload)).map((item) => item.key) : []);
    for (const reference of attachmentReferences(state)) {
      if (!existing.has(reference.key) && !(await media.head(reference.key))) {
        return Response.json({ error: `附件“${reference.name || "未命名文件"}”缺失，已保存的计划未替换。` }, { status: 422 });
      }
    }
  }
  const nextRevision = await commitState(db, payload, expected, Boolean(row));
  if (!nextRevision) {
    return Response.json({ error: "保存期间本地数据已更新，本页内容未覆盖已保存的数据。" }, { status: 409 });
  }
  return Response.json({ ok: true, revision: nextRevision });
}

export async function commitState(db, payload, expected, hasRow) {
  const nextRevision = Math.max(Date.now(), Number(expected) + 1);
  const statements = hasRow ? [
    db.prepare(`INSERT OR IGNORE INTO state_history (revision, payload, saved_at)
      SELECT updated_at, payload, ? FROM app_state WHERE id = ? AND updated_at = ?`)
      .bind(Date.now(), "primary", Number(expected)),
    db.prepare("UPDATE app_state SET payload = ?, updated_at = ? WHERE id = ? AND updated_at = ?")
      .bind(payload, nextRevision, "primary", Number(expected)),
  ] : [
    db.prepare("INSERT OR IGNORE INTO app_state (id, payload, updated_at) VALUES (?, ?, ?)")
      .bind("primary", payload, nextRevision),
  ];
  const result = await db.batch(statements);
  return result.at(-1).meta.changes === 1 ? String(nextRevision) : null;
}
