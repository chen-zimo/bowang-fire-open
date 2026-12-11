import { APP_RELEASE } from "../../lib/app-release";
import { env } from "cloudflare:workers";
import { BACKUP_RETENTION, BackupIntegrityError, requireBackupCapacity, requireBackupAsset } from "../../lib/backup-integrity";

import { commitState, ensureStateTables, STATE_ROW_LIMIT_BYTES, textBytes } from "../../lib/state-storage";
import { attachmentReferences, workspaceStates } from "../../lib/state-attachments";
import { isStoredPortfolio, isStoredWorkspace } from "../../lib/state-validation";

export const runtime = "edge";

const APP_VERSION = APP_RELEASE.version;
const MAX_BACKUPS = 30;

type BackupReason = "manual" | "before_restore" | "before_import";

type HeartImageReference = {
  key: string;
  name?: string;
  type?: string;
  kind?: "image" | "document";
};

type BackupImage = HeartImageReference & {
  backupKey: string;
};

type BackupStats = {
  integrityVersion: number;
  plans: number;
  goals: number;
  phases: number;
  logs: number;
  heartTraces: number;
  images: number;
  copiedImages: number;
  documents: number;
  copiedDocuments: number;
};

type BackupListRow = {
  id: string;
  label: string;
  reason: BackupReason;
  app_version: number;
  stats: string;
  created_at: number;
};

async function ensureBackupTables() {
  await env.DB.batch([
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS app_state (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS state_backups (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        reason TEXT NOT NULL,
        app_version INTEGER NOT NULL,
        payload TEXT NOT NULL,
        image_manifest TEXT NOT NULL,
        stats TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )
    `),
  ]);
}

function backupStats(
  state: unknown,
  images: number,
  copiedImages: number,
  documents: number,
  copiedDocuments: number,
): BackupStats {
  const workspaces = workspaceStates(state);
  const count = (key: string) => workspaces.reduce(
    (sum, record) => sum + (Array.isArray(record[key]) ? record[key].length : 0),
    0,
  );
  return {
    integrityVersion: 1,
    plans: workspaces.length,
    goals: count("goals"),
    phases: count("phases"),
    logs: count("logs"),
    heartTraces: count("heartTraces"),
    images,
    copiedImages,
    documents,
    copiedDocuments,
  };
}

class BackupRevisionError extends Error {}

async function deleteBackupById(id: string) {
  // Retire the index first so an interrupted cleanup cannot leave a broken point.
  const row = await env.DB.prepare("DELETE FROM state_backups WHERE id = ? RETURNING image_manifest")
    .bind(id).first<{ image_manifest: string }>();
  const manifest = row ? JSON.parse(row.image_manifest) as BackupImage[] : [];
  if (manifest.length) await env.MEDIA.delete(manifest.map((image) => image.backupKey));
}

async function trimOldBackups(protectedId = "") {
  const old = await env.DB.prepare(
    "SELECT id FROM state_backups WHERE id != ? ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?",
  ).bind(protectedId, protectedId ? BACKUP_RETENTION - 1 : MAX_BACKUPS).all<{ id: string }>();
  for (const row of old.results) await deleteBackupById(row.id);
}

async function createBackup(label: string, reason: BackupReason, expected: string | null, protectedId = "") {
  const row = await env.DB.prepare("SELECT payload, updated_at FROM app_state WHERE id = ?")
    .bind("primary").first<{ payload: string; updated_at: number }>();
  if (expected !== null && String(row?.updated_at || 0) !== expected) {
    throw new BackupRevisionError("本地数据已有更新，未为本页版本创建保护备份。请保留本页副本后重新读取。");
  }
  if (!row) throw new BackupIntegrityError("没有可以备份的本地数据。");
  const { payload } = row;
  const state = JSON.parse(payload);
  const references: HeartImageReference[] = attachmentReferences(state);
  requireBackupCapacity(references);
  const id = crypto.randomUUID();
  const manifest: BackupImage[] = [];
  let saved = false;

  try {
    for (const [index, reference] of references.entries()) {
      const object = await env.MEDIA.get(reference.key);
      requireBackupAsset(object, reference.name);
      if (!object) throw new BackupIntegrityError("附件缺失，完整备份未完成。");
      const backupKey = `data-backups/${id}/${reference.kind || "image"}-${index + 1}`;
      await env.MEDIA.put(backupKey, await object.arrayBuffer(), {
        httpMetadata: object.httpMetadata,
        customMetadata: {
          originalKey: reference.key,
          originalName: reference.name || "",
        },
      });
      manifest.push({ ...reference, backupKey });
    }

    const images = references.filter((item) => item.kind !== "document");
    const documents = references.filter((item) => item.kind === "document");
    const copiedImages = manifest.filter((item) => item.kind !== "document");
    const copiedDocuments = manifest.filter((item) => item.kind === "document");
    const stats = backupStats(
      state,
      images.length,
      copiedImages.length,
      documents.length,
      copiedDocuments.length,
    );
    const createdAt = Date.now();
    const manifestJSON = JSON.stringify(manifest);
    const statsJSON = JSON.stringify(stats);
    if (textBytes(payload) + textBytes(manifestJSON) + textBytes(statsJSON) + textBytes(label.slice(0, 80)) > STATE_ROW_LIMIT_BYTES - 300) {
      throw new BackupIntegrityError("数据与附件索引已接近数据库单个备份的容量上限，请下载数据副本并另存附件。");
    }
    await env.DB.prepare(`
      INSERT INTO state_backups (
        id, label, reason, app_version, payload, image_manifest, stats, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id,
      label.slice(0, 80),
      reason,
      APP_VERSION,
      payload,
      manifestJSON,
      statsJSON,
      createdAt,
    ).run();
    saved = true;
    try {
      await trimOldBackups(protectedId);
    } catch {
      throw new BackupIntegrityError("新备份已完整保存，但旧备份清理未完成；请刷新列表核对，暂时可能超过 30 个点。");
    }
    return { id, label, reason, appVersion: APP_VERSION, stats, createdAt };
  } catch (error) {
    if (!saved && manifest.length) await env.MEDIA.delete(manifest.map((image) => image.backupKey)).catch(() => {});
    throw error;
  }
}

export async function GET() {
  await ensureBackupTables();
  const rows = await env.DB.prepare(`
    SELECT id, label, reason, app_version, stats, created_at
    FROM state_backups
    ORDER BY created_at DESC, rowid DESC
    LIMIT ?
  `).bind(MAX_BACKUPS).all<BackupListRow>();
  return Response.json({
    backups: rows.results.map((row: BackupListRow) => ({
      id: row.id,
      label: row.label,
      reason: row.reason,
      appVersion: row.app_version,
      stats: JSON.parse(row.stats) as BackupStats,
      createdAt: row.created_at,
    })),
  });
}

export async function POST(request: Request) {
  await ensureBackupTables();
  const body = await request.json().catch(() => ({})) as {
    label?: unknown;
    reason?: unknown;
  };
  const reason: BackupReason = body.reason === "before_restore" || body.reason === "before_import"
    ? body.reason
    : "manual";
  const defaultLabel = reason === "before_restore"
    ? "恢复前自动备份"
    : reason === "before_import"
      ? "导入前自动备份"
      : "手动完整备份";
  try {
    const backup = await createBackup(
      typeof body.label === "string" && body.label.trim() ? body.label.trim() : defaultLabel,
      reason,
      request.headers.get("If-Match"),
    );
    return Response.json({ backup });
  } catch (caught) {
    return Response.json(
      { error: caught instanceof BackupIntegrityError || caught instanceof BackupRevisionError ? caught.message : "当前数据暂时无法完整备份，请确认同步状态后重试。" },
      { status: caught instanceof BackupRevisionError ? 409 : 500 },
    );
  }
}

export async function PUT(request: Request) {
  await ensureBackupTables();
  const expected = request.headers.get("If-Match");
  if (!expected || !/^\d+$/.test(expected) || !Number.isSafeInteger(Number(expected))) {
    return Response.json({ error: "请先下载本页数据副本，再刷新后恢复备份。" }, { status: 428 });
  }
  const current = await env.DB.prepare("SELECT updated_at FROM app_state WHERE id = ? LIMIT 1")
    .bind("primary").first<{ updated_at: number }>();
  if (String(current?.updated_at || 0) !== expected) {
    return Response.json({ error: "本地数据已有更新，恢复未开始；请先保留本页数据副本。" }, { status: 409 });
  }
  const body = await request.json().catch(() => ({})) as { id?: unknown };
  if (typeof body.id !== "string") {
    return Response.json({ error: "请选择要恢复的备份。" }, { status: 400 });
  }
  const target = await env.DB.prepare(`
    SELECT payload, image_manifest FROM state_backups WHERE id = ? LIMIT 1
  `).bind(body.id).first<{ payload: string; image_manifest: string }>();
  if (!target) return Response.json({ error: "这个备份已经不存在。" }, { status: 404 });

  try {
    const restored = JSON.parse(target.payload);
    if (!isStoredPortfolio(restored) && !isStoredWorkspace(restored)) {
      throw new BackupIntegrityError("所选备份的计划数据格式不完整，未替换现有计划。");
    }
    const manifest = JSON.parse(target.image_manifest) as BackupImage[];
    const references = attachmentReferences(restored);
    const savedKeys = new Set(manifest.map((item) => item.key));
    if (references.some((item) => !savedKeys.has(item.key))) {
      throw new BackupIntegrityError("所选备份没有收录全部附件，无法完整恢复；当前数据保持不变。");
    }
    for (const image of manifest) {
      if (!(await env.MEDIA.head(image.backupKey))) {
        throw new BackupIntegrityError("所选备份的附件副本缺失，恢复未开始；当前数据保持不变。");
      }
    }
    // Keys identify immutable uploads. Repair missing originals without overwriting
    // any existing object, even if the state revision changes during the copy.
    for (const image of manifest) {
      if (await env.MEDIA.head(image.key)) continue;
      const object = await env.MEDIA.get(image.backupKey);
      if (!object) throw new BackupIntegrityError("备份附件读取失败，计划数据尚未替换。");
      await env.MEDIA.put(image.key, await object.arrayBuffer(), {
        onlyIf: { etagDoesNotMatch: "*" },
        httpMetadata: object.httpMetadata,
        customMetadata: {
          restoredFrom: body.id,
          originalName: image.name || "",
        },
      });
    }
    const safetyBackup = current ? await createBackup("恢复前自动备份", "before_restore", expected, body.id) : null;
    await ensureStateTables(env.DB);
    const revision = await commitState(env.DB, target.payload, expected, Boolean(current));
    if (!revision) return Response.json({ error: "恢复期间本地数据已有更新，文字数据未覆盖。" }, { status: 409 });
    return Response.json({ state: restored, revision, safetyBackup });
  } catch (caught) {
    return Response.json(
      { error: caught instanceof BackupIntegrityError || caught instanceof BackupRevisionError ? caught.message : "未能确认恢复结果，请重新读取本地数据，查看当前计划和恢复前备份。" },
      { status: caught instanceof BackupRevisionError ? 409 : 500 },
    );
  }
}

export async function DELETE(request: Request) {
  await ensureBackupTables();
  const body = await request.json().catch(() => ({})) as { id?: unknown };
  if (typeof body.id !== "string") {
    return Response.json({ error: "请选择要删除的备份。" }, { status: 400 });
  }
  try {
    await deleteBackupById(body.id);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "备份暂时无法删除，请稍后重试。" }, { status: 500 });
  }
}
