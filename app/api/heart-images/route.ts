import { env } from "cloudflare:workers";

export const runtime = "edge";

const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function ascii(bytes: Uint8Array, start: number, length: number) {
  return String.fromCharCode(...bytes.slice(start, start + length));
}

function detectedImageType(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    ascii(bytes, 1, 3) === "PNG" &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(ascii(bytes, 0, 6))) {
    return "image/gif";
  }
  if (
    bytes.length >= 12 &&
    ascii(bytes, 0, 4) === "RIFF" &&
    ascii(bytes, 8, 4) === "WEBP"
  ) return "image/webp";
  if (
    bytes.length >= 12 &&
    ascii(bytes, 4, 4) === "ftyp" &&
    ["avif", "avis"].includes(ascii(bytes, 8, 4))
  ) return "image/avif";
  return null;
}

function safeImageName(name: string) {
  const cleaned = name
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(-80);
  return cleaned || "image";
}

function validHeartImageKey(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("heart-traces/");
}

export async function POST(request: Request) {
  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return Response.json(
      { error: "图片数据未能完整读取，请重新选择图片后再试。" },
      { status: 400 },
    );
  }
  const files = formData
    .getAll("images")
    .filter((item): item is File => item instanceof File);

  if (!files.length || files.length > MAX_IMAGES) {
    return Response.json(
      { error: `一次可以保存 1–${MAX_IMAGES} 张图片。` },
      { status: 400 },
    );
  }

  const invalid = files.find((file) => file.size > MAX_IMAGE_BYTES);
  if (invalid) {
    return Response.json(
      { error: "仅支持图片文件，并且每张图片不能超过 8 MB。" },
      { status: 400 },
    );
  }

  const savedKeys: string[] = [];
  try {
    const images = [];
    for (const file of files) {
      const buffer = await file.arrayBuffer();
      const contentType = detectedImageType(buffer);
      if (!contentType) {
        throw new TypeError("unsupported_image_format");
      }
      const id = crypto.randomUUID();
      const key = `heart-traces/${id}-${safeImageName(file.name)}`;
      await env.MEDIA.put(key, buffer, {
        httpMetadata: { contentType },
        customMetadata: { originalName: file.name },
      });
      savedKeys.push(key);
      images.push({
        id,
        key,
        name: file.name,
        type: contentType,
        size: buffer.byteLength,
      });
    }
    return Response.json({ images });
  } catch (error) {
    await Promise.all(savedKeys.map((key) => env.MEDIA.delete(key)));
    if (error instanceof TypeError && error.message === "unsupported_image_format") {
      return Response.json(
        { error: "图片内容格式无法识别，请改用 JPEG、PNG、GIF、WebP 或 AVIF 图片。" },
        { status: 400 },
      );
    }
    return Response.json(
      { error: "图片暂时无法保存，请稍后重试。" },
      { status: 500 },
    );
  }
}

export async function GET(request: Request) {
  const key = new URL(request.url).searchParams.get("key");
  if (!validHeartImageKey(key)) {
    return Response.json({ error: "图片地址无效。" }, { status: 400 });
  }
  const object = await env.MEDIA.get(key);
  if (!object) {
    return Response.json({ error: "图片不存在。" }, { status: 404 });
  }
  const buffer = await object.arrayBuffer();
  const contentType = detectedImageType(buffer);
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (contentType) headers.set("Content-Type", contentType);
  headers.set("Cache-Control", "private, max-age=86400, immutable");
  headers.set("Content-Disposition", "inline");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(buffer, { headers });
}

// Retain originals for other plans, drafts and historical revisions.
export async function DELETE() {
  return Response.json({ ok: true, deleted: 0 });
}
