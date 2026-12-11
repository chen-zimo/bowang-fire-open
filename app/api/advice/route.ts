import {
  AI_INVALID_RESPONSE,
  AI_NETWORK_UNAVAILABLE,
  AI_NOT_CONFIGURED,
  configuredDeepSeekKey,
  issueForDeepSeekStatus,
} from "../../lib/ai-service";
import type { AiServiceIssue } from "../../lib/ai-service";
import {
  goalMeasurementMode,
  quantityProgressPercent,
  roundGoalAmount,
} from "../../lib/progress-contribution";

type Goal = {
  id?: string;
  name: string;
  target: number;
  unit: string;
  importance: number;
  difficulty: number;
  weight: number;
  measurementMode?: "quantity" | "judgment";
  understanding?: {
    summary: string;
    completionDefinition: string;
    includedWork: string[];
    excludedWork: string[];
    evidenceSignals: string[];
    progressAnchors: Array<{ progress: number; meaning: string }>;
    updatedAt: string;
  };
};

type AdviceRequest = {
  plan: { name: string; start: string; end: string };
  goal: Goal;
  amount: number;
  duration: number;
  content: string;
  reflection: string;
  selfEstimate: number;
  focusedGoalContext?: unknown;
};

type Advice = {
  low: number;
  high: number;
  recommended: number;
  rationale: string;
  nextStep: string;
  source: "ai" | "rule";
  serviceIssue?: AiServiceIssue;
};

export const runtime = "edge";

const clamp = (value: number) => Math.min(100, Math.max(0, value));
const round = (value: number) => Number(value.toFixed(1));
const finiteOrZero = (value: number) => Number.isFinite(value) ? value : 0;

function ruleAdvice(input: AdviceRequest): Advice {
  const amount = finiteOrZero(input.amount);
  const duration = finiteOrZero(input.duration);
  const selfEstimate = finiteOrZero(input.selfEstimate);
  const quantityMode = goalMeasurementMode(input.goal) === "quantity";
  if (quantityMode) {
    const exact = quantityProgressPercent(input.goal, amount);
    const completed = roundGoalAmount(input.goal, amount);
    const target = roundGoalAmount(input.goal, input.goal.target);
    return {
      low: exact,
      high: exact,
      recommended: exact,
      rationale: `按实际完成 ${completed} ${input.goal.unit} ÷ 总目标 ${target} ${input.goal.unit} 自动计算，不调用 AI，也不做主观折损。`,
      nextStep: "继续填写实际完成数量；总目标量改变时，历史记录会自动按新标准重算。",
      source: "rule",
    };
  }
  const content = `${input.content || ""} ${input.reflection || ""}`;
  const evidenceStrength = /测试通过|复述|输出|交付|完成|实现|验证|训练|作业/.test(content)
    ? 1
    : /阅读|学习|理解|整理|练习/.test(content)
      ? 0.65
      : 0.35;
  const weakEvidence = /浏览|略读|大致|初步|还没完成|尚未完成|仅看了/.test(content);
  const durationBaseline = Math.min(3, Math.max(0, duration) / 180) * evidenceStrength;
  const raw = selfEstimate > 0 ? selfEstimate : durationBaseline;
  const recommended = clamp(round(raw * (weakEvidence ? 0.65 : 1)));
  const spread = Math.max(0.5, recommended * 0.15);
  const low = clamp(round(recommended - spread));
  const high = clamp(round(recommended + spread));
  const quantityText =
    "这是判断型目标，不会把填写的数量或耗时直接当作进度；基础降级值只参考成果证据和你的自主估算。";

  return {
    low,
    high,
    recommended,
    rationale: `${quantityText}结合完成描述后，建议把本次有效推进放在 ${low}%—${high}% 之间。这个数只是保持口径稳定的参考。`,
    nextStep: /还没|尚未|卡住|不熟/.test(content)
      ? "先闭合今天尚未完成的部分，再继续扩大任务量。"
      : "下一次先用一个简短复述或小练习验证掌握，再继续向前。",
    source: "rule",
  };
}

export async function POST(request: Request) {
  const input = (await request.json()) as AdviceRequest;
  const fallback = ruleAdvice(input);
  if (goalMeasurementMode(input.goal) === "quantity") {
    return Response.json(fallback);
  }
  if (!input.content?.trim() || input.content.trim().length < 4) {
    return Response.json(
      { error: "判断型目标需要先写明本次实际成果，AI 才能按统一口径估算。" },
      { status: 400 },
    );
  }
  const apiKey = configuredDeepSeekKey();

  if (!apiKey) {
    return Response.json({ ...fallback, serviceIssue: AI_NOT_CONFIGURED });
  }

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
            content:
              "你是私人目标进程系统“博望之火”的长期计划参谋。当前请求只会处理 judgment 判断型目标；数量型目标已由本地公式计算，绝不由你估算。focused_goal_context 是唯一可信的目标记忆，已经限定在当前总计划、当前目标；不得借用其他目标、其他计划或未归属对话。优先逐项使用 structuredUnderstanding 中的完成定义、计入与排除范围、证据信号和进度锚点；只有当它不存在时，才使用 planningFallback。结合 formalGoal.currentProgress 和 goalEvidence 判断本次成果带来的新增进度，严禁输出累计进度。投入时长只能作为辅助证据，泛泛浏览、仅耗时或与目标无关的活动不能获得高进度。relatedGoalMemory 只用于保持同一目标的历史口径，不得重复计算旧成果。不要假装精确，AI 永远不替用户做最终确认。只输出一个合法 JSON 对象，不要输出 Markdown。JSON 必须包含 low、high、recommended、rationale、nextStep 五个字段；low <= recommended <= high，前三项为 0 到 100 的数字，后两项为简洁中文字符串。rationale 必须点明使用了哪条完成定义、证据信号或进度锚点。",
          },
          {
            role: "user",
            content: JSON.stringify({
              plan: input.plan,
              goal: input.goal,
              today: {
                amount: input.amount,
                duration_minutes: input.duration,
                content: input.content,
                reflection: input.reflection,
                self_estimate_percent: input.selfEstimate,
              },
              focused_goal_context: input.focusedGoalContext || null,
              deterministic_baseline: fallback,
            }),
          },
        ],
        response_format: { type: "json_object" },
        temperature: 0.1,
        max_tokens: 800,
      }),
    });
  } catch {
    return Response.json({
      ...fallback,
      serviceIssue: AI_NETWORK_UNAVAILABLE,
    });
  }

  if (!response.ok) {
    return Response.json({
      ...fallback,
      serviceIssue: issueForDeepSeekStatus(response.status),
    });
  }

  try {
    const payload = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: string | null };
      }>;
    };
    const choice = payload.choices?.[0];
    const content = choice?.message?.content;
    if (!content || choice?.finish_reason === "length") {
      return Response.json({
        ...fallback,
        serviceIssue: AI_INVALID_RESPONSE,
      });
    }

    const parsed = JSON.parse(content) as Omit<Advice, "source">;
    if (
      !Number.isFinite(parsed.low) ||
      !Number.isFinite(parsed.high) ||
      !Number.isFinite(parsed.recommended) ||
      typeof parsed.rationale !== "string" ||
      typeof parsed.nextStep !== "string"
    ) {
      return Response.json({
        ...fallback,
        serviceIssue: AI_INVALID_RESPONSE,
      });
    }

    const focused = input.focusedGoalContext as {
      formalGoal?: { currentProgress?: number };
    } | null;
    const currentProgress = finiteOrZero(focused?.formalGoal?.currentProgress || 0);
    const remainingProgress = Math.max(0, 100 - currentProgress);
    const low = clamp(round(Math.min(parsed.low, parsed.high, remainingProgress)));
    const high = clamp(round(Math.min(Math.max(parsed.low, parsed.high), remainingProgress)));
    const recommended = clamp(
      round(Math.min(Math.max(parsed.recommended, low), high, remainingProgress)),
    );
    if (!parsed.rationale.trim() || !parsed.nextStep.trim()) {
      return Response.json({ ...fallback, serviceIssue: AI_INVALID_RESPONSE });
    }
    return Response.json({
      low,
      high,
      recommended,
      rationale: parsed.rationale,
      nextStep: parsed.nextStep,
      source: "ai",
    } satisfies Advice);
  } catch {
    return Response.json({
      ...fallback,
      serviceIssue: AI_INVALID_RESPONSE,
    });
  }
}
