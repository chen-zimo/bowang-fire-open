export function createStateSync(fetcher = fetch) {
  let revision = null;
  let saved = null;
  let queue = Promise.resolve();
  let blocked = false;
  let pending = 0;
  return {
    initialize(value, initialRevision) {
      revision = initialRevision;
      saved = JSON.stringify(value);
      blocked = false;
    },
    isSaved(value) { return saved === JSON.stringify(value); },
    savedRevision(value) {
      return !pending && !blocked && saved === JSON.stringify(value) ? revision : null;
    },
    isBlocked() { return revision === null || blocked; },
    block() { blocked = true; },
    /** @param {string | null} [backupRevision] */
    save(value, backupRevision = null) {
      const body = JSON.stringify(value);
      const write = async () => {
        if (revision === null || blocked) throw new Error("读取失败或本地数据已有更新，已停止本页写入。请先下载本页数据副本。");
        if (backupRevision !== null && revision !== backupRevision) throw new Error("备份后本页已有新版本，请重新创建保护备份。");
        if (body === saved) return Response.json({ ok: true, revision });
        const response = await fetcher("/api/state", {
          method: "PUT",
          headers: { "Content-Type": "application/json", "If-Match": revision },
          body,
        });
        const payload = await response.clone().json().catch(() => ({}));
        if (!response.ok) {
          if (response.status === 409 || response.status === 428) blocked = true;
          throw new Error(payload.error || "保存失败，本页数据仍保留，请下载副本。");
        }
        if (typeof payload.revision !== "string" || !/^\d+$/.test(payload.revision)) {
          throw new Error("未收到有效的保存回执，请重试同步或下载本页副本。");
        }
        revision = payload.revision;
        saved = body;
        return response;
      };
      pending++;
      const task = queue.then(write).finally(() => { pending--; });
      queue = task.catch(() => {});
      return task;
    },
  };
}
