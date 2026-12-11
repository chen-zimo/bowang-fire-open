import {
  AI_INVALID_RESPONSE,
  AI_NETWORK_UNAVAILABLE,
  AI_NOT_CONFIGURED,
  aiIssueResponse,
  configuredDeepSeekKey,
  issueForDeepSeekStatus,
} from "../../lib/ai-service";
import { beijingToday } from "../../lib/beijing-time";
import { goalMeasurementMode } from "../../lib/progress-contribution";

type PlanningRequest = {
  mode: "analyze" | "revise";
  document: string;
  today?: string;
  conversation?: Array<{ role: "user" | "assistant"; content: string }>;
  currentState: {
    plan: { name: string; start: string; end: string; description: string };
    goals: Array<{
      id: string;
      name: string;
      target: number;
      unit: string;
      importance: number;
      difficulty: number;
      weight: number;
      color: string;
      measurementMode?: "quantity" | "judgment";
      currentProgress: number;
      understanding?: GoalUnderstanding;
    }>;
    phases: Array<{
      id: string;
      name: string;
      start: string;
      end: string;
      targetShare: number;
      goal: string;
      parentId: string | null;
    }>;
    recentEvidence?: Array<{
      date: string;
      goalId: string;
      duration: number;
      amount: number;
      content: string;
      confirmed: number;
      kind: "work" | "adjustment";
    }>;
  };
  currentDraft?: unknown;
  sharedContext?: unknown;
};

type GoalUnderstanding = {
  summary: string;
  completionDefinition: string;
  includedWork: string[];
  excludedWork: string[];
  evidenceSignals: string[];
  progressAnchors: Array<{ progress: number; meaning: string }>;
  updatedAt?: string;
};

type DraftGoal = {
  tempId: string;
  existingGoalId: string | null;
  name: string;
  target: number;
  unit: string;
  importance: number;
  difficulty: number;
  estimatedHours: number;
  weight: number;
  color: string;
  measurementMode: "quantity" | "judgment";
  currentProgress: number;
  deadline: string;
  rationale: string;
  confidence: "高" | "中" | "低";
  understanding: Omit<GoalUnderstanding, "updatedAt"> | null;
};

type DraftPhase = {
  tempId: string;
  existingPhaseId: string | null;
  parentTempId: string | null;
  name: string;
  start: string;
  end: string;
  targetShare: number;
  goal: string;
};

export const runtime = "edge";

const COLORS = [
  "#ff5d5d",
  "#ff6b4a",
  "#f27d42",
  "#e85d75",
  "#d94b62",
  "#c94f6d",
  "#f3a62f",
  "#eab732",
  "#d99b2b",
  "#c8872b",
  "#f0bd58",
  "#d6a13b",
  "#3eb489",
  "#23a890",
  "#2f9d72",
  "#63b55b",
  "#7cae45",
  "#4f9b82",
  "#28a9c7",
  "#3b9ddd",
  "#4087d6",
  "#4c73d9",
  "#327c9c",
  "#5a8fb8",
  "#5b6df8",
  "#6d5ce7",
  "#7d57d9",
  "#8e55d5",
  "#a45de7",
  "#7657b5",
  "#c457a8",
  "#d45c9b",
  "#b85c88",
  "#8a6f8f",
  "#697491",
  "#556070",
];

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
const round = (value: number) => Number(value.toFixed(1));
const text = (value: unknown, fallback = "") =>
  typeof value === "string" ? value.trim() : fallback;
const number = (value: unknown, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const date = (value: unknown, fallback: string) => {
  const next = text(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(next) ? next : fallback;
};

const textList = (value: unknown, limit = 8) =>
  Array.isArray(value)
    ? value.map((item) => text(item)).filter(Boolean).slice(0, limit)
    : [];

function sanitizeGoalUnderstanding(
  value: unknown,
  measurementMode: "quantity" | "judgment",
  fallback?: GoalUnderstanding,
): Omit<GoalUnderstanding, "updatedAt"> | null {
  if (measurementMode !== "judgment") return null;
  const source = value && typeof value === "object"
    ? value as Record<string, unknown>
    : fallback || {};
  const sourceAnchors = Array.isArray(source.progressAnchors)
    ? source.progressAnchors
    : [];
  const rawAnchors = sourceAnchors.length
    ? sourceAnchors
    : fallback?.progressAnchors || [];
  const progressAnchors = rawAnchors
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const anchor = item as Record<string, unknown>;
      const meaning = text(anchor.meaning);
      if (!meaning) return null;
      return {
        progress: clamp(Math.round(number(anchor.progress, 0)), 0, 100),
        meaning,
      };
    })
    .filter((item): item is { progress: number; meaning: string } => Boolean(item))
    .sort((a, b) => a.progress - b.progress)
    .filter((item, index, items) => index === 0 || item.progress !== items[index - 1].progress)
    .slice(0, 7);
  const summary = text(source.summary, fallback?.summary || "");
  const completionDefinition = text(
    source.completionDefinition,
    fallback?.completionDefinition || "",
  );
  return {
    summary: summary || "按规划中确认的范围形成可验证成果。",
    completionDefinition:
      completionDefinition || "达到规划对话中确认的最终交付与能力标准。",
    includedWork:
      textList(source.includedWork).length
        ? textList(source.includedWork)
        : fallback?.includedWork || [],
    excludedWork:
      textList(source.excludedWork).length
        ? textList(source.excludedWork)
        : fallback?.excludedWork || [],
    evidenceSignals:
      textList(source.evidenceSignals).length
        ? textList(source.evidenceSignals)
        : fallback?.evidenceSignals || [],
    progressAnchors: progressAnchors.length >= 3
      ? progressAnchors
      : [
          { progress: 0, meaning: "尚未形成与目标直接相关的可验证成果。" },
          { progress: 25, meaning: "完成基础理解，并能复述主要概念与路径。" },
          { progress: 50, meaning: "完成核心学习，开始通过练习或输出检验理解。" },
          { progress: 75, meaning: "能够较稳定地独立完成核心任务，只剩局部缺口。" },
          { progress: 100, meaning: "达到规划中确认的最终完成定义与交付标准。" },
        ],
  };
}

function normalizeGoalWeights(goals: DraftGoal[]) {
  if (!goals.length) return goals;
  const rawTotal = goals.reduce(
    (sum, goal) => sum + Math.max(0, goal.weight),
    0,
  );
  const scores = goals.map((goal) =>
    rawTotal > 0
      ? Math.max(0, goal.weight)
      : Math.max(1, goal.estimatedHours) * (0.7 + goal.importance * 0.1),
  );
  const scoreTotal = scores.reduce((sum, score) => sum + score, 0);
  const normalized = goals.map((goal, index) => ({
    ...goal,
    weight: round((scores[index] / Math.max(1, scoreTotal)) * 100),
  }));
  const assigned = round(
    normalized.reduce((sum, goal) => sum + goal.weight, 0),
  );
  normalized[normalized.length - 1].weight = round(
    normalized[normalized.length - 1].weight + (100 - assigned),
  );
  return normalized;
}

function sanitizeDraft(raw: unknown, input: PlanningRequest) {
  if (!raw || typeof raw !== "object") {
    throw new Error("invalid_draft");
  }
  const source = raw as Record<string, unknown>;
  const rawPlan =
    source.plan && typeof source.plan === "object"
      ? (source.plan as Record<string, unknown>)
      : {};
  const planStart = date(rawPlan.start, input.currentState.plan.start);
  const planEnd = date(rawPlan.end, input.currentState.plan.end);
  const plan = {
    name: text(rawPlan.name, input.currentState.plan.name),
    start: planStart <= planEnd ? planStart : planEnd,
    end: planStart <= planEnd ? planEnd : planStart,
    description: text(
      rawPlan.description,
      input.currentState.plan.description,
    ),
  };

  const currentGoalIds = new Set(
    input.currentState.goals.map((goal) => goal.id),
  );
  const rawGoals = Array.isArray(source.goals)
    ? source.goals.slice(0, 12)
    : [];
  const goals = normalizeGoalWeights(
    rawGoals
      .map((item, index): DraftGoal | null => {
        if (!item || typeof item !== "object") return null;
        const goal = item as Record<string, unknown>;
        const name = text(goal.name);
        if (!name) return null;
        const existingGoalId = text(goal.existingGoalId);
        const confidence = text(goal.confidence);
        const color = text(goal.color).toLowerCase();
        const measurementMode = text(goal.measurementMode);
        const unit = text(goal.unit, "%");
        const resolvedMeasurementMode = goalMeasurementMode({
          unit,
          measurementMode,
        }) as "quantity" | "judgment";
        const existingGoal = input.currentState.goals.find(
          (item) => item.id === existingGoalId,
        );
        return {
          tempId: text(goal.tempId, `goal-${index + 1}`),
          existingGoalId: currentGoalIds.has(existingGoalId)
            ? existingGoalId
            : null,
          name,
          target: Math.max(1, number(goal.target, 100)),
          unit,
          importance: clamp(Math.round(number(goal.importance, 3)), 1, 5),
          difficulty: clamp(Math.round(number(goal.difficulty, 3)), 1, 5),
          estimatedHours: round(
            clamp(number(goal.estimatedHours, 10), 1, 10000),
          ),
          weight: round(clamp(number(goal.weight, 0), 0, 100)),
          color: COLORS.includes(color) ? color : COLORS[index % COLORS.length],
          measurementMode: resolvedMeasurementMode,
          currentProgress: round(
            clamp(number(goal.currentProgress, 0), 0, 100),
          ),
          deadline: date(goal.deadline, plan.end),
          rationale: text(
            goal.rationale,
            "根据目标量、预计投入和重要性形成的初步估算。",
          ),
          confidence:
            confidence === "高" || confidence === "低" ? confidence : "中",
          understanding: sanitizeGoalUnderstanding(
            goal.understanding,
            resolvedMeasurementMode,
            existingGoal?.understanding,
          ),
        };
      })
      .filter((goal): goal is DraftGoal => Boolean(goal)),
  );

  if (!goals.length) throw new Error("empty_goals");

  const currentPhaseIds = new Set(
    input.currentState.phases.map((phase) => phase.id),
  );
  const rawPhases = Array.isArray(source.phases)
    ? source.phases.slice(0, 20)
    : [];
  const phases = rawPhases
    .map((item, index): DraftPhase | null => {
      if (!item || typeof item !== "object") return null;
      const phase = item as Record<string, unknown>;
      const name = text(phase.name);
      if (!name) return null;
      const start = date(phase.start, plan.start);
      const end = date(phase.end, plan.end);
      const existingPhaseId = text(phase.existingPhaseId);
      return {
        tempId: text(phase.tempId, `phase-${index + 1}`),
        existingPhaseId: currentPhaseIds.has(existingPhaseId)
          ? existingPhaseId
          : null,
        parentTempId: text(phase.parentTempId) || null,
        name,
        start: start <= end ? start : end,
        end: start <= end ? end : start,
        targetShare: round(
          clamp(number(phase.targetShare, 0), 0, 100),
        ),
        goal: text(phase.goal),
      };
    })
    .filter((phase): phase is DraftPhase => Boolean(phase));
  const phaseTempIds = new Set(phases.map((phase) => phase.tempId));
  phases.forEach((phase) => {
    if (phase.parentTempId && !phaseTempIds.has(phase.parentTempId)) {
      phase.parentTempId = null;
    }
  });

  return {
    plan,
    goals,
    phases,
    notes: Array.isArray(source.notes)
      ? source.notes.map((note) => text(note)).filter(Boolean).slice(0, 6)
      : [],
  };
}

export async function POST(request: Request) {
  const input = (await request.json()) as PlanningRequest;
  const document = text(input.document).slice(0, 30000);
  if (!document) {
    return Response.json({ error: "请先写下总计划内容。" }, { status: 400 });
  }

  const apiKey = configuredDeepSeekKey();
  if (!apiKey) {
    return aiIssueResponse(AI_NOT_CONFIGURED);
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
            content: `你是私人目标系统“博望之火”的规划参谋。你的首要任务不是快速分配数字，而是准确理解用户真正要完成什么，再把它整理成可确认、可执行的总计划草案。

工作原则：
0. 你也是“今日推荐”和“每日进度估算”所使用的同一位长期参谋。先阅读 shared_plan_context 中已经保存的计划记忆、历史判断与实际记录；若它们与用户本次明确输入冲突，以较新的明确输入为准，并指出变化。
1. 在内部先完成“事实提取”：逐项识别用户明确写出的目标、完成标准、数量与单位、截止日期、已有进度、每周可用时间、优先关系、前置依赖和基础差异。不要把一句话中的修饰语误当成新目标。
2. 再完成“语义对齐”：把自由文本与 current_formal_state 中的现有目标和阶段逐项比对。名称近似、范围一致时应复用 existingGoalId / existingPhaseId，不要仅因措辞变化重复创建目标。用户明确取消或替换的内容除外。
3. 目标必须有可验证的完成边界。教材、课程、试卷、篇章、项目等有自然计量单位时优先使用真实单位，不要轻率地全部改成 100%。只有确实无法量化时，才使用里程碑或百分比，并把原因写入 rationale。
4. 区分“目标”“阶段”“日常习惯”：目标是最终要交付或完成的结果；阶段只是时间区间；每日背词、复盘等若服务于一个宏观结果，应写入阶段目标或说明，不要自动膨胀为独立宏观目标。
5. 最多提出 5 个真正会显著改变总量、日期或权重的问题。优先追问缺失的完成标准、可用时间、截止日期和基础差异；不要问用户已经写明的内容。即使仍有问题，也要生成一份低信心的暂定草案。
6. 对时间容量做一致性检查：根据计划周数和每周可用小时估计总容量。如果各目标预计小时明显超过容量，应在 notes 和 assistantMessage 中指出冲突，而不是悄悄压低工时。
7. 重要度表示“如果没有完成，对总计划结果的影响”；难度表示“单位任务对用户本人而言的认知或执行难度”。总计划权重主要依据预计有效投入小时，并用重要度作温和修正。参考公式：工作量分数 = 预计小时 × (0.7 + 重要度 × 0.1)。难度用于估算小时，不再重复乘入权重。
8. 预计小时必须解释得通：结合目标量、用户基础、近期真实记录 recentEvidence 和截止时间判断。没有依据时降低 confidence，并通过问题确认，不要伪装精确。
9. 如果用户明确要求某项权重或比例，优先尊重；其余目标按相对工作量协调，全部目标权重最终归一化为 100%。
10. 不要凭空编造已有进度。currentProgress 只能来自用户明确描述、现有正式进度或 recentEvidence；进度校准记录是有效历史依据。
10.1 对有明确数量单位的目标，measurementMode 使用 quantity。修改 target 时，不要重新发明历史百分比；历史 amount 是事实，正式系统会按新 target 自动重算。
10.2 对没有自然计量标准的目标，measurementMode 使用 judgment。若用户在本轮修改完成标准、范围或总量，必须结合 recentEvidence、currentProgress 和 shared_plan_context 给出新的 currentProgress；这会在用户确认应用后以一条有日期依据的进度校准写入历史。不要悄悄覆盖旧记录。
10.3 每个 judgment 目标都必须生成 understanding，作为规划台与每日进度估算、今日推荐共同使用的“统一目标理解档案”。summary 简述目标实质；completionDefinition 写清 100% 完成的可验证状态；includedWork / excludedWork 明确哪些活动计入或不计入；evidenceSignals 写明什么成果能证明推进；progressAnchors 至少给出 0、25、50、75、100 五个累计进度锚点及其具体含义。必须针对该目标写，禁止复制空泛模板。若现有 understanding 与用户的新说明冲突，按最新明确说明更新。
11. 保持目标数量克制，优先 3—7 个宏观目标；不要把细小待办、单次练习或模糊愿望拆成独立宏观目标。
12. 阶段只表示时间区间。主阶段 parentTempId 为 null；子阶段引用同一草案中的父阶段 tempId。阶段日期必须落在总计划范围内并符合先后关系。
13. assistantMessage 必须先用清楚的中文复述你对计划的整体理解，然后说明关键假设、容量判断和最需要确认的歧义。不要只说“已经整理完成”。
14. 使用提供的 36 色之一作为 color。只输出合法 JSON，不输出 Markdown。

JSON 结构必须是：
{
  "assistantMessage": "用完整但简洁的中文写：我的理解；关键假设；容量或冲突判断；最需要确认之处",
  "questions": ["最多5个问题"],
  "draft": {
    "plan": {"name":"", "start":"YYYY-MM-DD", "end":"YYYY-MM-DD", "description":""},
    "goals": [{
      "tempId":"goal-1",
      "existingGoalId":null,
      "name":"",
      "target":100,
      "unit":"%",
      "importance":1,
      "difficulty":1,
      "estimatedHours":10,
      "weight":20,
      "color":"#5b6df8",
      "measurementMode":"quantity|judgment",
      "currentProgress":0,
      "deadline":"YYYY-MM-DD",
      "rationale":"一句依据",
      "confidence":"高|中|低",
      "understanding":{
        "summary":"这项目标真正要完成什么",
        "completionDefinition":"达到100%时可验证的最终状态",
        "includedWork":["会计入进度的学习或成果"],
        "excludedWork":["只投入时间但不直接证明推进的活动"],
        "evidenceSignals":["能够证明推进的输出、练习、复述或交付"],
        "progressAnchors":[
          {"progress":0,"meaning":"尚未开始的具体状态"},
          {"progress":25,"meaning":"完成四分之一时的具体状态"},
          {"progress":50,"meaning":"完成一半时的具体状态"},
          {"progress":75,"meaning":"接近完成时的具体状态"},
          {"progress":100,"meaning":"满足完成定义的具体状态"}
        ]
      }
    }],
    "phases": [{
      "tempId":"phase-1",
      "existingPhaseId":null,
      "parentTempId":null,
      "name":"",
      "start":"YYYY-MM-DD",
      "end":"YYYY-MM-DD",
      "targetShare":20,
      "goal":""
    }],
    "notes":["简短估算说明"]
  }
}

可用颜色：${COLORS.join(", ")}`,
          },
          {
            role: "user",
            content: JSON.stringify({
              operation: input.mode,
              today: date(input.today, beijingToday()),
              plan_document: document,
              current_formal_state: input.currentState,
              current_draft: input.currentDraft || null,
          recent_conversation: (input.conversation || []).slice(-16),
          shared_plan_context: input.sharedContext || null,
            }),
          },
        ],
        response_format: { type: "json_object" },
        temperature: 0.1,
        max_tokens: 5000,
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
    if (
      !choice?.message?.content ||
      choice.finish_reason === "length"
    ) {
      throw new Error("incomplete_response");
    }

    const parsed = JSON.parse(choice.message.content) as Record<string, unknown>;
    const draft = sanitizeDraft(parsed.draft, input);
    return Response.json({
      assistantMessage: text(
        parsed.assistantMessage,
        "我已经把你的文字整理成一份可调整的计划草案。",
      ),
      questions: Array.isArray(parsed.questions)
        ? parsed.questions
            .map((question) => text(question))
            .filter(Boolean)
            .slice(0, 5)
        : [],
      draft,
      source: "ai",
    });
  } catch {
    return aiIssueResponse(AI_INVALID_RESPONSE, 502);
  }
}
