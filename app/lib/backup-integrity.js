export const BACKUP_ASSET_LIMIT = 220;
export const BACKUP_RETENTION = 30;

export class BackupIntegrityError extends Error {}

export function requireBackupCapacity(references) {
  if (references.length > BACKUP_ASSET_LIMIT) {
    throw new BackupIntegrityError(`共有 ${references.length} 个图片与总结附件，超过单次完整备份上限 ${BACKUP_ASSET_LIMIT} 个。本次未建立备份，也未清理旧备份；请先另存原文件并联系维护。`);
  }
}

export function requireBackupAsset(object, label) {
  if (!object) throw new BackupIntegrityError(`附件“${label || "未命名文件"}”缺失，本次完整备份未完成；已复制的临时副本会清理，原数据与旧备份保留。`);
  return object;
}

export function backupCompleteness(stats) {
  const missing = Math.max(0, (stats.images || 0) - (stats.copiedImages || 0))
    + Math.max(0, (stats.documents || 0) - (stats.copiedDocuments || 0));
  if (missing) return { status: "incomplete", missing, label: `附件不完整 · 缺 ${missing} 个` };
  if (stats.integrityVersion !== 1) return { status: "legacy", missing: 0, label: "历史备份 · 完整性未核验" };
  return { status: "complete", missing: 0, label: "全部附件已核验" };
}
