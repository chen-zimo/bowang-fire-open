// All attachment reads stay on the current site's authenticated endpoints.
export function planHeartTraces(state) {
  return (state.heartTraces || [])
    .filter((trace) => trace.date >= state.plan.start && trace.date <= state.plan.end)
    .map((trace) => ({
      id: trace.id, date: trace.date, title: trace.title || "", body: trace.body || "",
      images: (trace.images || []).map(({ key, name }) => ({ key, name })),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

async function readAttachment(path, label) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const response = await fetch(path, { signal: controller.signal, credentials: "same-origin" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.blob();
  } catch {
    throw new Error(`无法读取${label}，本次尚未导出。请确认文件可以打开后重试。`);
  } finally { clearTimeout(timer); }
}

async function imageBlock(blob, label) {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("image conversion failed");
    return { kind: "image", data: new Uint8Array(await png.arrayBuffer()), type: "png", width: canvas.width, height: canvas.height, label };
  } catch {
    throw new Error(`无法转换图片“${label}”，本次尚未导出。`);
  } finally { URL.revokeObjectURL(url); }
}

function inlineText(node) {
  if (node.nodeType === 3) return node.textContent || "";
  if (node.nodeName === "BR") return "\n";
  if (["IMG", "SCRIPT", "STYLE"].includes(node.nodeName)) return "";
  return [...node.childNodes].map(inlineText).join("");
}

export async function summaryHtmlBlocks(html) {
  // Parse in an inert document. Never insert converted HTML into the live page
  // or fetch external URLs embedded in an uploaded document.
  const parsed = new DOMParser().parseFromString(html, "text/html");
  async function walk(parent) {
    const blocks = [];
    for (const node of parent.childNodes) {
      if (node.nodeType === 3) {
        if (node.textContent.trim()) blocks.push({ kind: "paragraph", text: node.textContent });
        continue;
      }
      if (["SCRIPT", "STYLE", "IFRAME", "OBJECT"].includes(node.nodeName)) continue;
      if (node.nodeName === "TABLE") {
        const rows = [];
        for (const row of node.rows) {
          const cells = [];
          for (const cell of row.cells) cells.push({ blocks: await walk(cell), span: cell.colSpan || 1 });
          rows.push(cells);
        }
        if (rows.length) blocks.push({ kind: "table", rows });
      } else if (["P", "H1", "H2", "H3", "H4", "H5", "H6", "LI"].includes(node.nodeName)) {
        const value = inlineText(node);
        if (value.trim()) blocks.push({ kind: "paragraph", text: value, heading: /^H[1-6]$/.test(node.nodeName), bullet: node.nodeName === "LI" });
        for (const img of node.querySelectorAll("img")) blocks.push(await convertImage(img));
      } else if (node.nodeName === "IMG") blocks.push(await convertImage(node));
      else blocks.push(...await walk(node));
    }
    return blocks;
  }
  async function convertImage(img) {
    const src = img.getAttribute("src") || "";
    const match = /^data:(image\/[\w.+-]+);base64,([\s\S]+)$/.exec(src);
    if (!match) throw new Error("总结中含有无法嵌入的外部图片，请先将图片保存进原 Word 文档再上传。");
    const bytes = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
    return imageBlock(new Blob([bytes], { type: match[1] }), img.getAttribute("alt") || "总结插图");
  }
  return walk(parsed.body);
}

async function pdfSummaryBlocks(blob) {
  const pdfjs = await import("pdfjs-dist/build/pdf.mjs");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const loading = pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    cMapUrl: "/pdfjs/cmaps/", cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/", wasmUrl: "/pdfjs/wasm/",
    isEvalSupported: false,
  });
  // A protected PDF cannot be read without user input; fail rather than hanging.
  loading.onPassword = () => { void loading.destroy(); };
  try {
    const pdf = await loading.promise;
    const blocks = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1600 / Math.max(original.width, original.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext("2d"), canvas, viewport }).promise;
      const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (!jpeg) throw new Error("PDF page rendering failed");
      blocks.push({ kind: "paragraph", text: `PDF 原文 第 ${number} 页`, heading: true });
      blocks.push({ kind: "image", data: new Uint8Array(await jpeg.arrayBuffer()), type: "jpg", width: canvas.width, height: canvas.height, label: `计划总结第 ${number} 页` });
      const content = await page.getTextContent();
      const extracted = content.items.map((item) => item.str === undefined ? "" : `${item.str}${item.hasEOL ? "\n" : " "}`).join("").trim();
      blocks.push({ kind: "paragraph", text: extracted ? `本页提取文字（供检索与分析，以原页为准）\n${extracted}` : "本页未提取到文字，请阅读上方原页图片。" });
      page.cleanup(); canvas.width = 0; canvas.height = 0;
    }
    return blocks;
  } finally { await loading.destroy(); }
}

export async function loadPlanExportAttachments(state, onProgress = () => {}) {
  const hearts = [];
  for (const trace of planHeartTraces(state)) {
    const images = [];
    for (const image of trace.images) {
      onProgress(`正在读取心迹图片：${image.name || trace.title || trace.date}`);
      if (!image.key?.startsWith("heart-traces/")) throw new Error("心迹图片地址无效，本次尚未导出。");
      images.push(await imageBlock(await readAttachment(`/api/heart-images?key=${encodeURIComponent(image.key)}`, "心迹图片"), image.name || "心迹图片"));
    }
    hearts.push({ ...trace, images });
  }
  let summary = null;
  if (state.planSummary) {
    const metadata = state.planSummary;
    onProgress(`正在整理计划总结：${metadata.name}`);
    if (!metadata.key?.startsWith("plan-summaries/")) throw new Error("计划总结地址无效，本次尚未导出。");
    const blob = await readAttachment(`/api/plan-summary?key=${encodeURIComponent(metadata.key)}`, "计划总结");
    try {
      if (metadata.type === "application/pdf") {
        summary = { name: metadata.name, format: "PDF", blocks: await pdfSummaryBlocks(blob), notes: [] };
      } else if (metadata.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
        const mammoth = await import("mammoth/mammoth.browser");
        const result = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() });
        summary = { name: metadata.name, format: "Word", blocks: await summaryHtmlBlocks(result.value), notes: result.messages.map((item) => item.message) };
      } else throw new Error("unsupported format");
      if (!summary.blocks.length) throw new Error("empty document");
    } catch {
      throw new Error(`计划总结“${metadata.name}”未能完整转换，本次尚未导出。请检查文件是否损坏、加密或包含不支持的图片。`);
    }
  }
  return { hearts, summary };
}
