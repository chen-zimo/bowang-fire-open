import {
  AI_INVALID_RESPONSE,
  AI_NETWORK_UNAVAILABLE,
  AI_NOT_CONFIGURED,
  aiIssueResponse,
  configuredDeepSeekKey,
  issueForDeepSeekStatus,
} from "../../lib/ai-service";

type DailyRecommendationRequest = {
  date: string;
  currentContent: string;
  instruction?: string;
  sharedContext?: unknown;
};

export const runtime = "edge";

const cleanText = (value: unknown, limit: number) =>
  typeof value === "string" ? value.trim().slice(0, limit) : "";

function normalizeTaskLines(value: unknown) {
  const lines = cleanText(value, 3000)
    .split("\n")
    .map((line) =>
      line.replace(/^(?:[-•]\s*|\d+[.、]\s*)/, "").trim(),
    )
    .filter(Boolean)
    .slice(0, 5);
  return lines.join("\n");
}

export async function POST(request: Request) {
  const input = (await request.json()) as DailyRecommendationRequest;
  const currentContent = normalizeTaskLines(input.currentContent);
  if (!currentContent) {
    return Response.json(
      { error: "请先保留或写下一项今天要完成的内容。" },
      { status: 400 },
    );
  }

  const apiKey = configuredDeepSeekKey();
  if (!apiKey) return aiIssueResponse(AI_NOT_CONFIGURED);

  let response: Response;
  try {
    response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.DEEPSEEK_MODEL || "deepseek-v4-flash",
        thinking: { type: "disabled" },
        messages: [
          {
            role: "system",
            content: `你是私人目标进程系统“博望之火”的同一位长期计划参谋。规划台、今日推荐和每日进度估算都通过 shared_plan_context 共享一套由产品保存的计划记忆。你必须先通读其中的总计划、目标量、当前进度、阶段、近期真实记录、规划文档和关键对话，再判断今天做什么。

任务：把“按期完成总计划”换算成今天能够直接执行的 1—5 项学习动作，并对安排给出简短参谋判断。

规则：
1. 优先使用目标的真实单位，例如页、篇、题、节、小时或项目里程碑；不要只写“推进数学”“学习英语”这类模糊内容。
1.1 对 judgment 目标，必须读取目标中保存的 understanding：用 completionDefinition 和 progressAnchors 判断下一步应跨向哪个里程碑，用 includedWork / excludedWork 避免把无效投入安排成进度，用 evidenceSignals 把行动写成可验证的成果。不要在今日推荐中另行发明一套目标含义。
2. 数量应结合剩余任务、剩余天数、目标权重、重要度、阶段目标和近期实际速度。不要承诺虚假的精确性。
3. 用户提供 instruction 时，要明确吸收其可用时间、状态、先后顺序和希望调整的方向；用户手写的合理安排应尽量保留。
4. 若总量在期限内明显过载，不要把不可能的任务硬塞进一天；在 advisor 中指出风险并给出最小可行取舍。
5. 记忆与本次明确输入冲突时，以较新的明确输入为准。
6. content 每行只有一个具体动作，不要编号，不要在其中写解释或鼓励；最多 5 行。
7. advisor 用 2—4 句简洁中文说明：安排是否有利于按期完成、主要风险和一条有用建议。避免空泛鸡汤。
8. 只输出合法 JSON，不要输出 Markdown。结构必须是 {"content":"每行一个具体动作","advisor":"简短判断与建议"}。`,
          },
          {
            role: "user",
            content: JSON.stringify({
              date: cleanText(input.date, 10),
              current_daily_plan: currentContent,
              adjustment_request: cleanText(input.instruction, 2000),
              shared_plan_context: input.sharedContext || null,
            }),
          },
        ],
        response_format: { type: "json_object" },
        temperature: 0.2,
        max_tokens: 1000,
      }),
    });
  } catch {
    return aiIssueResponse(AI_NETWORK_UNAVAILABLE, 502);
  }

  if (!response.ok) {
    const issue = issueForDeepSeekStatus(response.status);
    return aiIssueResponse(
      issue,
      issue.code === "rate_limited" ? 429 : 503,
    );
  }

  try {
    const payload = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: string | null };
      }>;
    };
    const choice = payload.choices?.[0];
    if (!choice?.message?.content || choice.finish_reason === "length") {
      throw new Error("incomplete_response");
    }
    const parsed = JSON.parse(choice.message.content) as Record<string, unknown>;
    const content = normalizeTaskLines(parsed.content);
    const advisor = cleanText(parsed.advisor, 1200);
    if (!content || !advisor) throw new Error("invalid_response");
    return Response.json({ content, advisor, source: "ai" as const });
  } catch {
    return aiIssueResponse(AI_INVALID_RESPONSE, 502);
  }
}
