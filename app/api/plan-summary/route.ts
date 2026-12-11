import { env } from "cloudflare:workers";

export const runtime = "edge";

const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
const PDF_TYPE = "application/pdf";
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function ascii(bytes: Uint8Array, start: number, length: number) {
  return String.fromCharCode(...bytes.slice(start, start + length));
}

function safeDocumentName(name: string) {
  const cleaned = name
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .trim()
    .slice(-120);
  return cleaned || "总计划总结";
}

function detectedDocumentType(buffer: ArrayBuffer, name: string) {
  const bytes = new Uint8Array(buffer);
  const lowerName = name.toLowerCase();
  if (bytes.length >= 5 && ascii(bytes, 0, 5) === "%PDF-") return PDF_TYPE;
  if (
    lowerName.endsWith(".docx") &&
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  ) return DOCX_TYPE;
  return null;
}

function validSummaryKey(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("plan-summaries/");
}

export async function POST(request: Request) {
  const formData = await request.formData().catch(() => null);
  const file = formData?.get("document");
  if (!(file instanceof File)) {
    return Response.json({ error: "没有读取到总结文档，请重新选择或粘贴。" }, { status: 400 });
  }
  if (!file.size || file.size > MAX_DOCUMENT_BYTES) {
    return Response.json({ error: "总结文档需小于 25 MB。" }, { status: 400 });
  }

  const buffer = await file.arrayBuffer();
  const type = detectedDocumentType(buffer, file.name);
  if (!type) {
    return Response.json({ error: "仅支持内容完整的 .docx Word 文档或 .pdf 文档。" }, { status: 400 });
  }

  const id = crypto.randomUUID();
  const name = safeDocumentName(file.name);
  const key = `plan-summaries/${id}/${name}`;
  try {
    await env.MEDIA.put(key, buffer, {
      httpMetadata: { contentType: type },
      customMetadata: { originalName: name },
    });
    return Response.json({
      document: {
        id,
        key,
        name,
        type,
        size: buffer.byteLength,
        uploadedAt: new Date().toISOString(),
      },
    });
  } catch {
    return Response.json({ error: "总结文档暂时无法保存，请稍后重试。" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const key = url.searchParams.get("key");
  if (!validSummaryKey(key)) {
    return Response.json({ error: "总结文档地址无效。" }, { status: 400 });
  }
  const object = await env.MEDIA.get(key);
  if (!object) return Response.json({ error: "总结文档不存在。" }, { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  const originalName = object.customMetadata?.originalName || "总计划总结";
  const disposition = url.searchParams.get("download") === "1" ? "attachment" : "inline";
  headers.set("Content-Disposition", `${disposition}; filename*=UTF-8''${encodeURIComponent(originalName)}`);
  headers.set("Cache-Control", "private, max-age=3600");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(object.body, { headers });
}

// Retain originals for other plans, drafts and historical revisions.
export async function DELETE() {
  return Response.json({ ok: true });
}
