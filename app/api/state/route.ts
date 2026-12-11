import { env } from "cloudflare:workers";
import { readState, writeState } from "../../lib/state-storage";

export const runtime = "edge";

export async function GET(request: Request) {
  return readState(env.DB, request);
}

export async function PUT(request: Request) {
  try {
    return await writeState(env.DB, request, env.MEDIA);
  } catch {
    return Response.json({ error: "数据库暂时无法确认保存，请重试同步或下载本页数据副本。" }, { status: 503 });
  }
}
