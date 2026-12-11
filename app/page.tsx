"use client";
/* eslint-disable @next/next/no-img-element -- user attachments load from the local service */

import { FormEvent, useEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import { createStateSync } from "./lib/state-sync";
import { APP_RELEASE } from "./lib/app-release";
import type { AiServiceIssue } from "./lib/ai-service";
import { CLASSIC_MOTIVATIONS } from "./lib/classic-motivations";
import {
  BEIJING_TIME_ZONE,
  beijingDateAtNoon,
  beijingToday,
  completedPlanTimePercent,
  inclusiveCalendarDays,
} from "./lib/beijing-time";
import {
  contributionBreakdownForRange,
  goalAmountPrecision,
  goalMeasurementMode,
  goalProgressSnapshot,
  isLegacyQuantityAdjustment,
  progressPercentForLog,
  quantityAmountForLog,
  quantityProgressPercent,
  roundGoalAmount,
  weightedContributionForLog,
} from "./lib/progress-contribution";

import { automaticDayScore, buildDayScoreThresholds, validDayScoreThresholds } from "./lib/day-assessment";
import {
  createUnsentDraft, draftContentSignature, isDraftNoticeDismissed, readUnsentDrafts, setDraftNoticeDismissed,
} from "./lib/unsent-drafts";
import { isStoredPortfolio, isStoredWorkspace } from "./lib/state-validation";
import { backupCompleteness } from "./lib/backup-integrity";
import WordPlanSummaryReader from "./components/word-plan-summary-reader";
import CalendarPeriodContour from "./components/calendar-period-contour";
import PhaseGoalProgress, { type PhaseGoalExpectation } from "./components/phase-goal-progress";
import PhaseSummary from "./components/phase-summary";
import { phaseExpectationSummary, phaseInvestedHours, upsertPhaseGoal, removePhaseGoal } from "./lib/phase-goals";
import { calendarPeriodIndices } from "./lib/calendar-period-contour";

import { normalizedPlanningWeights, planningGoalImpacts } from "./lib/planning-impact";

type View = "today" | "calendar" | "heart" | "timeline" | "goals" | "planning";

type Plan = {
  name: string;
  start: string;
  end: string;
  description: string;
};

type Phase = {
  id: string;
  name: string;
  start: string;
  end: string;
  targetShare: number;
  goal: string;
  parentId: string | null;
  goalExpectations?: PhaseGoalExpectation[];
};

type GoalProgressAnchor = {
  progress: number;
  meaning: string;
};

type GoalUnderstanding = {
  summary: string;
  completionDefinition: string;
  includedWork: string[];
  excludedWork: string[];
  evidenceSignals: string[];
  progressAnchors: GoalProgressAnchor[];
  updatedAt: string;
};

type Goal = {
  id: string;
  name: string;
  target: number;
  unit: string;
  importance: number;
  difficulty: number;
  weight: number;
  color: string;
  measurementMode?: "quantity" | "judgment";
  understanding?: GoalUnderstanding;
};

type DailyLog = {
  id: string;
  date: string;
  goalId: string;
  duration: number;
  amount: number;
  content: string;
  reflection: string;
  selfEstimate: number;
  aiLow: number;
  aiHigh: number;
  confirmed: number;
  rationale: string;
  nextStep: string;
  adviceSource: "ai" | "rule";
  kind?: "work" | "adjustment";
  adjustmentMode?: "quantity" | "percent";
};

type DayScore = 1 | 2 | 3 | 4 | 5;

type DayAssessment = {
  level: DayScore;
  note: string;
  manual: boolean;
  updatedAt: string;
};

type DayScoreThresholds = {
  planStart: string;
  planEnd: string;
  totalDays: number;
  dailyAverage: number;
  updatedAt: string;
};

type DayScoreOption = {
  level: DayScore;
  name: string;
  short: string;
  contributionRange: string;
  mobileRange: string;
  description: string;
};

type PlanningConfidence = "高" | "中" | "低";

type PlanningDraftGoal = {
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
  confidence: PlanningConfidence;
  understanding: Omit<GoalUnderstanding, "updatedAt"> | null;
};

type PlanningDraftPhase = {
  tempId: string;
  existingPhaseId: string | null;
  parentTempId: string | null;
  name: string;
  start: string;
  end: string;
  targetShare: number;
  goal: string;
};

type PlanningDraft = {
  plan: Plan;
  goals: PlanningDraftGoal[];
  phases: PlanningDraftPhase[];
  notes: string[];
};

type PlanningMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

type PlanningWorkspace = {
  document: string;
  analyzedDocument: string | null;
  messages: PlanningMessage[];
  questions: string[];
  draft: PlanningDraft | null;
  appliedAt: string | null;
};

type AiMemorySource = "planning" | "daily-recommendation" | "progress-advice" | "manual";

type AiMemoryMessage = {
  id: string;
  createdAt: string;
  source: AiMemorySource;
  role: "user" | "assistant";
  content: string;
  goalId?: string;
};

type SharedAiMemory = {
  messages: AiMemoryMessage[];
};

type DailyRecommendation = {
  date: string;
  content: string;
  advisor: string;
  source: "ai" | "manual" | "baseline";
  updatedAt: string;
};

type SharedPlanContext = {
  plan: Plan;
  goals: Array<Goal & { currentProgress: number; remainingAmount: number }>;
  phases: Phase[];
  planningDocument: string;
  recentPlanningConversation: Array<Pick<PlanningMessage, "role" | "content">>;
  sharedMemory: Array<Pick<AiMemoryMessage, "source" | "role" | "content" | "goalId">>;
  recentEvidence: Array<{
    date: string;
    goalId: string;
    duration: number;
    amount: number;
    content: string;
    reflection: string;
    confirmed: number;
    kind: "work" | "adjustment";
  }>;
};

type MotivationState = {
  date: string;
  offset: number;
};

type MotivationKind = "名言" | "事迹" | "自写";

type MotivationItem = {
  id: string;
  kind: MotivationKind;
  text: string;
  source: string;
  action: string;
};

type HeartTraceImage = {
  id: string;
  key: string;
  name: string;
  type: string;
  size: number;
};

type HeartTrace = {
  id: string;
  date: string;
  title: string;
  body: string;
  images: HeartTraceImage[];
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
};

type PlanSummaryDocument = {
  id: string;
  key: string;
  name: string;
  type: "application/pdf" | "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  size: number;
  uploadedAt: string;
};

type DataBackup = {
  id: string;
  label: string;
  reason: "manual" | "before_restore" | "before_import";
  appVersion: number;
  stats: {
    integrityVersion?: number;
    plans?: number;
    goals: number;
    phases: number;
    logs: number;
    heartTraces: number;
    images: number;
    copiedImages: number;
    documents?: number;
    copiedDocuments?: number;
  };
  createdAt: number;
};

type AppState = {
  plan: Plan;
  phases: Phase[];
  goals: Goal[];
  logs: DailyLog[];
  dayAssessments?: Record<string, DayAssessment>;
  dayScoreThresholds?: DayScoreThresholds;
  planning?: PlanningWorkspace;
  motivation?: MotivationState;
  motivationLibrary?: MotivationItem[];
  motivationLibraryVersion?: number;
  aiMemory?: SharedAiMemory;
  dailyRecommendations?: Record<string, DailyRecommendation>;
  heartTraces?: HeartTrace[];
  planSummary?: PlanSummaryDocument;
};

type PlanSpaceStatus = "open" | "archived";

type PlanSpace = {
  id: string;
  status: PlanSpaceStatus;
  createdAt: string;
  updatedAt: string;
  state: AppState;
};

type PlanPortfolio = {
  schemaVersion: 2;
  activePlanId: string;
  plans: PlanSpace[];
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

const todayIso = beijingToday;
const clamp = (value: number, min = 0, max = 100) =>
  Math.min(max, Math.max(min, value));
const round = (value: number, digits = 1) =>
  Number(value.toFixed(digits));
type NumericDraft = string;
const numericDraft = (
  value: number | null | undefined,
  fallback: NumericDraft = "",
): NumericDraft => Number.isFinite(value) ? String(value) : fallback;
const parsedNumericDraft = (value: NumericDraft) => {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const numericValue = (value: NumericDraft, fallback = 0) =>
  parsedNumericDraft(value) ?? fallback;
const selectNumericInput = (event: { currentTarget: HTMLInputElement }) =>
  event.currentTarget.select();

const signedPercent = (value: number) =>
  `${value > 0 ? "+" : ""}${round(value)}%`;

function boundedContextText(value: string, limit: number) {
  if (value.length <= limit) return value;
  const half = Math.floor((limit - 20) / 2);
  return `${value.slice(0, half)}\n…（已压缩上下文）…\n${value.slice(-half)}`;
}

function focusedGoalAiContext(goal: Goal, sharedContext: SharedPlanContext) {
  const mentionsExactGoal = (content: string) => content.includes(goal.name);
  return {
    contextVersion: 2,
    scope: {
      planName: sharedContext.plan.name,
      goalId: goal.id,
      goalName: goal.name,
      rule: "只解释和估算当前目标；其他目标、其他总计划和未归属对话一律不作为证据。",
    },
    formalGoal:
      sharedContext.goals.find((item) => item.id === goal.id) || goal,
    structuredUnderstanding: goal.understanding || null,
    planningFallback: goal.understanding
      ? []
      : sharedContext.recentPlanningConversation
          .filter((message) => mentionsExactGoal(message.content))
          .slice(-4),
    relatedGoalMemory: sharedContext.sharedMemory
      .filter(
        (message) =>
          message.goalId === goal.id ||
          (!message.goalId &&
            message.source === "progress-advice" &&
            mentionsExactGoal(message.content)),
      )
      .slice(-6),
    goalEvidence: sharedContext.recentEvidence
      .filter((item) => item.goalId === goal.id)
      .slice(-10),
  };
}

function dailyBaselineRecommendation(
  plan: Plan,
  goals: Goal[],
  goalProgress: Record<string, number>,
  logs: DailyLog[] = [],
  date = todayIso(),
): DailyRecommendation {
  const remainingDays = Math.max(1, daysBetween(date, plan.end));
  const activeGoals = goals
    .map((goal) => {
      const progress = clamp(goalProgress[goal.id] || 0);
      const remainingAmount = goalMeasurementMode(goal) === "quantity"
        ? Math.max(0, goal.target - goalProgressSnapshot(goal, logs).effectiveAmount)
        : Math.max(0, goal.target * (1 - progress / 100));
      return {
        goal,
        progress,
        remainingAmount,
        dailyAmount: remainingAmount / remainingDays,
        priority: goal.weight * (0.7 + goal.importance * 0.1),
      };
    })
    .filter((item) => item.remainingAmount > 0.001)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 5);

  const content = activeGoals.length
    ? activeGoals
        .map(({ goal, dailyAmount }) => {
          const usefulAmount =
            dailyAmount >= 10
              ? Math.ceil(dailyAmount)
              : dailyAmount >= 1
                ? round(dailyAmount)
                : round(dailyAmount, 2);
          return `${goal.name}推进约 ${usefulAmount}${goal.unit}`;
        })
        .join("\n")
    : "检查已经完成的成果，补齐遗漏，并为下一阶段留下复盘。";

  return {
    date,
    content,
    advisor: activeGoals.length
      ? `这是把剩余任务平均分配到余下 ${remainingDays} 天的基础建议。它尚未判断任务先后与当天可用时间，可点击“调整推荐”让同一计划参谋进一步校正。`
      : "当前目标已经没有明显的剩余任务，今天更适合检查成果与收束计划。",
    source: "baseline",
    updatedAt: new Date().toISOString(),
  };
}

function createDemoState(today: string): AppState {
  function dateFromToday(days: number) {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  const plan: Plan = {
    name: "社区植物观察手册（虚构演示）",
    start: dateFromToday(-8),
    end: dateFromToday(21),
    description: "为虚构的社区步道制作一本植物观察手册。计划、记录和心迹均为虚构样例。可以从右上角的「管理」新建自己的计划。",
  };
  const goals: Goal[] = [
    {
      id: "demo-observations",
      name: "整理植物观察卡",
      target: 24,
      unit: "张",
      importance: 5,
      difficulty: 3,
      weight: 45,
      color: "#23a890",
      measurementMode: "quantity",
    },
    {
      id: "demo-sketches",
      name: "绘制步道示意图",
      target: 6,
      unit: "张",
      importance: 3,
      difficulty: 3,
      weight: 20,
      color: "#4087d6",
      measurementMode: "quantity",
    },
    {
      id: "demo-booklet",
      name: "完成观察手册排版",
      target: 100,
      unit: "%",
      importance: 4,
      difficulty: 4,
      weight: 35,
      color: "#ff6b4a",
      measurementMode: "judgment",
    },
  ];

  const logExamples = [
    { id: "field-cards", day: -7, goalIndex: 0, duration: 55, amount: 4, content: "补齐入口草坡四张观察卡的叶缘和分布描述。", reflection: "固定字段后，回看更容易比较。", nextStep: "采用同样的格式记录东段。" },
    { id: "route-sketch", day: -4, goalIndex: 1, duration: 35, amount: 1, content: "画出步道分岔和两处观察点的第一张示意图。", reflection: "标记尽量只保留辨路时需要的信息。", nextStep: "补一张入口到草坡的图。" },
    { id: "layout-draft", day: -2, goalIndex: 2, duration: 65, amount: 20, content: "完成封面草图和一组跨页模板。", reflection: "统一标题层级后，图文更便于逐页检查。", nextStep: "用两条观察记录试排正文。" },
    { id: "east-path", day: 0, goalIndex: 0, duration: 45, amount: 3, content: "核对东段三张观察卡的地点和辨认特征。", reflection: "给每张卡加一条容易分清的特征。", nextStep: "下一次整理溪边记录。" },
  ];
  const logs: DailyLog[] = logExamples.map((sample) => {
    const goal = goals[sample.goalIndex];
    const progress = goal.measurementMode === "quantity"
      ? quantityProgressPercent(goal, sample.amount)
      : sample.amount;
    return {
      id: `demo-log-${sample.id}`,
      date: dateFromToday(sample.day),
      goalId: goal.id,
      duration: sample.duration,
      amount: sample.amount,
      content: sample.content,
      reflection: sample.reflection,
      selfEstimate: progress,
      aiLow: progress,
      aiHigh: progress,
      confirmed: progress,
      rationale: goal.measurementMode === "quantity" ? "按完成数量折算进度。" : "示例中的完成比例由记录者确认。",
      nextStep: sample.nextStep,
      adviceSource: "rule",
      kind: "work",
    };
  });

  const traceDate = dateFromToday(-4);
  const traceTime = beijingDateAtNoon(traceDate).toISOString();
  return {
    ...createBlankPlanState(plan),
    phases: [
      { id: "demo-phase-field", name: "收集观察素材", start: plan.start, end: dateFromToday(-3), targetShare: 25, goal: "记录观察地点并统一观察卡格式。", parentId: null },
      { id: "demo-phase-first-route", name: "核对步道入口", start: plan.start, end: dateFromToday(-5), targetShare: 10, goal: "整理入口草坡的第一组卡片。", parentId: "demo-phase-field" },
      { id: "demo-phase-draft", name: "编写手册初稿", start: dateFromToday(-2), end: dateFromToday(14), targetShare: 50, goal: "设计卡片版式并按路线编排内容。", parentId: null },
      { id: "demo-phase-review", name: "核对并定稿", start: dateFromToday(15), end: plan.end, targetShare: 25, goal: "检查步道标记、观察卡文字和图例。", parentId: null },
    ],
    goals,
    logs,
    heartTraces: [{
      id: "demo-heart-route",
      date: traceDate,
      title: "沿着步道慢慢走",
      body: "同一条小路在不同方向看起来很不一样。下次多留一点时间，给示意图补上返回路线。",
      images: [],
      favorite: false,
      createdAt: traceTime,
      updatedAt: traceTime,
    }],
  };
}

const NAV: { id: View; label: string; hint: string }[] = [
  { id: "today", label: "今日", hint: "总览与建议" },
  { id: "calendar", label: "日历", hint: "每日记录" },
  { id: "heart", label: "心迹", hint: "写给自己" },
  { id: "timeline", label: "阶段", hint: "阶段计划" },
  { id: "goals", label: "目标", hint: "任务与进度" },
  { id: "planning", label: "规划", hint: "草案与说明" },
];

const COLOR_OPTIONS = [
  { value: "#ff5d5d", name: "珊瑚红" },
  { value: "#ff6b4a", name: "活力橙" },
  { value: "#f27d42", name: "暖橘" },
  { value: "#e85d75", name: "莓果红" },
  { value: "#d94b62", name: "石榴红" },
  { value: "#c94f6d", name: "玫瑰红" },
  { value: "#f3a62f", name: "向日葵" },
  { value: "#eab732", name: "明黄" },
  { value: "#d99b2b", name: "琥珀" },
  { value: "#c8872b", name: "金棕" },
  { value: "#f0bd58", name: "麦穗黄" },
  { value: "#d6a13b", name: "秋日金" },
  { value: "#3eb489", name: "翡翠绿" },
  { value: "#23a890", name: "薄荷绿" },
  { value: "#2f9d72", name: "森林绿" },
  { value: "#63b55b", name: "新叶绿" },
  { value: "#7cae45", name: "青柠绿" },
  { value: "#4f9b82", name: "松石绿" },
  { value: "#28a9c7", name: "湖蓝" },
  { value: "#3b9ddd", name: "晴空蓝" },
  { value: "#4087d6", name: "海洋蓝" },
  { value: "#4c73d9", name: "矢车菊" },
  { value: "#327c9c", name: "深湖蓝" },
  { value: "#5a8fb8", name: "雾霭蓝" },
  { value: "#5b6df8", name: "进取蓝" },
  { value: "#6d5ce7", name: "蓝紫" },
  { value: "#7d57d9", name: "鸢尾紫" },
  { value: "#8e55d5", name: "藤萝紫" },
  { value: "#a45de7", name: "亮紫" },
  { value: "#7657b5", name: "暮光紫" },
  { value: "#c457a8", name: "紫红" },
  { value: "#d45c9b", name: "樱莓粉" },
  { value: "#b85c88", name: "木槿粉" },
  { value: "#8a6f8f", name: "灰紫" },
  { value: "#697491", name: "石板蓝" },
  { value: "#556070", name: "沉静灰" },
];
const LEGACY_COLORS: Record<string, string> = {
  "#e46235": "#ff6b4a",
  "#477b70": "#23a890",
  "#3e536b": "#5b6df8",
  "#a46c42": "#f3a62f",
  "#745d83": "#a45de7",
};

function displayGoalColor(color: string) {
  return LEGACY_COLORS[color.toLowerCase()] || color;
}

const EMPTY_PLANNING_WORKSPACE: PlanningWorkspace = {
  document: "",
  analyzedDocument: null,
  messages: [],
  questions: [],
  draft: null,
  appliedAt: null,
};

const MOTIVATION_LIBRARY_VERSION = 2;

const DEFAULT_MOTIVATIONS: MotivationItem[] = [
  {
    id: "motivation-xunzi",
    kind: "名言",
    text: "不积跬步，无以至千里；不积小流，无以成江海。",
    source: "《荀子·劝学》",
    action: "把宏阔目标译成可积累的尺度：今天留下一段能够验证的推进。",
  },
  {
    id: "motivation-lunyu",
    kind: "名言",
    text: "士不可以不弘毅，任重而道远。",
    source: "《论语·泰伯》",
    action: "不要把任重误解为焦灼；真正的担当，是稳稳承担今天这一程。",
  },
  {
    id: "motivation-laozi",
    kind: "名言",
    text: "胜人者有力，自胜者强。",
    source: "《道德经》第三十三章",
    action: "真正需要战胜的，往往不是别人，而是拖延、分心与对自己的敷衍。",
  },
  {
    id: "motivation-quyuan",
    kind: "名言",
    text: "路漫漫其修远兮，吾将上下而求索。",
    source: "屈原《离骚》",
    action: "允许答案尚未出现，但今天的求索必须留下新的线索或证据。",
  },
  {
    id: "motivation-luyou",
    kind: "名言",
    text: "纸上得来终觉浅，绝知此事要躬行。",
    source: "陆游《冬夜读书示子聿》",
    action: "让知识经过练习、复述或产出，从纸面进入真正可调用的能力。",
  },
  {
    id: "motivation-wangbo",
    kind: "名言",
    text: "穷且益坚，不坠青云之志。",
    source: "王勃《滕王阁序》",
    action: "处境可以压缩今日的任务量，却不必替你改写真正想抵达的地方。",
  },
  {
    id: "motivation-zhengxie",
    kind: "名言",
    text: "千磨万击还坚劲，任尔东西南北风。",
    source: "郑燮《竹石》",
    action: "坚韧不是僵硬重复；守住方向，也要不断修正抵达它的方法。",
  },
  {
    id: "motivation-zhuangzi",
    kind: "名言",
    text: "且夫水之积也不厚，则其负大舟也无力。",
    source: "《庄子·逍遥游》",
    action: "暂时不要急于证明自己；先把足以承载远行的基础一层层加厚。",
  },
  {
    id: "motivation-sushi",
    kind: "名言",
    text: "古之立大事者，不惟有超世之才，亦必有坚忍不拔之志。",
    source: "苏轼《晁错论》",
    action: "所谓坚忍，不是抽象地逼迫自己，而是一次次回到值得完成的事情上。",
  },
  {
    id: "motivation-curie",
    kind: "事迹",
    text: "在简陋、通风不良的棚屋里，居里夫妇把成吨的沥青铀矿残渣一锅锅处理。目标稀薄到几乎不可见，她便让每次分离与测量都成为证据；数年的重复，终于使镭从推测变成可以确认的元素。",
    source: "玛丽·居里的镭研究与诺贝尔奖资料",
    action: "面对漫长任务，不只依靠热情，而要建立可重复、可记录、可校正的步骤。",
  },
  {
    id: "motivation-darwin",
    kind: "事迹",
    text: "1837年，达尔文开始在私人笔记中追问物种如何变化；直到1859年，《物种起源》才出版。二十余年间，他并非等待灵感成熟，而是持续搜集材料，也让反例不断修正自己的解释。",
    source: "达尔文通信项目与《物种起源》出版史",
    action: "真正可靠的观点经得起修正。今天不妨补上一条证据，也诚实记下一处疑问。",
  },
  {
    id: "motivation-beethoven",
    kind: "事迹",
    text: "1802年，贝多芬在《海利根施塔特遗书》中直面听力衰退带来的孤独与绝望。他没有把苦难浪漫化，却仍把余生交还给创作；二十余年后，《第九交响曲》完成。",
    source: "《海利根施塔特遗书》与贝多芬创作史",
    action: "承认限制，才能重新安排方法；处境会改变道路，却未必有权决定终点。",
  },
  {
    id: "motivation-tu-youyou",
    kind: "事迹",
    text: "青蒿提取物的效果一度并不稳定。屠呦呦反复查阅医籍，从葛洪“绞取汁”的记载中意识到：高温可能破坏有效成分。她据此重设低温提取方案，研究才迎来关键转折。",
    source: "屠呦呦诺贝尔奖自传与演讲",
    action: "努力迟迟没有结果时，不必只增加强度；回到材料本身，寻找被忽略的变量。",
  },
  {
    id: "motivation-simaqian",
    kind: "事迹",
    text: "李陵之祸后，司马迁在《报任安书》中并未掩饰屈辱。他之所以选择继续承受，是因为《史记》尚未完成：个人命运已经破碎，他仍要把余生交给一部能够贯通古今的书。",
    source: "司马迁《报任安书》与《史记》",
    action: "人在困境中仍可保留一种自由：决定把有限的时间献给什么。",
  },
  {
    id: "motivation-sushi-huangzhou",
    kind: "事迹",
    text: "乌台诗案后，苏轼被贬黄州。政治道路骤然收窄，他却在耕作、交游与山水之间重新安顿自己，并写下前后《赤壁赋》。挫败没有消失，只是被他转化为更辽阔的观看方式。",
    source: "苏轼黄州时期经历与作品",
    action: "若一条道路暂时关闭，就扩展观察和行动的边界；困境也可能迫使人长出新的尺度。",
  },
  ...CLASSIC_MOTIVATIONS,
];

function upgradeMotivationLibrary(state: AppState): AppState {
  if ((state.motivationLibraryVersion || 1) >= MOTIVATION_LIBRARY_VERSION) {
    return state;
  }
  if (state.motivationLibrary === undefined) {
    return {
      ...state,
      motivationLibraryVersion: MOTIVATION_LIBRARY_VERSION,
    };
  }
  const existingIds = new Set(state.motivationLibrary.map((item) => item.id));
  return {
    ...state,
    motivationLibrary: [
      ...state.motivationLibrary,
      ...CLASSIC_MOTIVATIONS.filter((item) => !existingIds.has(item.id)),
    ],
    motivationLibraryVersion: MOTIVATION_LIBRARY_VERSION,
  };
}

function upgradeProgressAttribution(state: AppState): AppState {
  let changed = false;
  const logs = state.logs.map((log) => {
    if (!log.id.startsWith("log-import-")) return log;
    const createdAt = /^log-import-(\d{13})-/.exec(log.id)?.[1];
    const appliedDate = createdAt
      ? beijingToday(new Date(Number(createdAt)))
      : log.date;
    if (log.kind === "adjustment" && log.date === appliedDate) return log;
    changed = true;
    return { ...log, date: appliedDate, kind: "adjustment" as const };
  });
  return changed ? { ...state, logs } : state;
}

function upgradeStoredState(state: AppState): AppState {
  return upgradeProgressAttribution(upgradeMotivationLibrary(state));
}

function looksLikeAppState(value: unknown): value is AppState {
  return isStoredWorkspace(value);
}

function looksLikePlanPortfolio(value: unknown): value is PlanPortfolio {
  return isStoredPortfolio(value);
}

function createBlankPlanState(
  plan: Plan,
  motivationLibrary?: MotivationItem[],
): AppState {
  return {
    plan,
    phases: [],
    goals: [],
    logs: [],
    dayAssessments: {},
    dayScoreThresholds: buildDayScoreThresholds(plan),
    planning: { ...EMPTY_PLANNING_WORKSPACE, messages: [], questions: [] },
    motivation: { date: "", offset: 0 },
    motivationLibrary,
    motivationLibraryVersion: MOTIVATION_LIBRARY_VERSION,
    aiMemory: { messages: [] },
    dailyRecommendations: {},
    heartTraces: [],
  };
}

function upgradeStoredPortfolio(value: unknown): PlanPortfolio {
  const now = new Date().toISOString();
  if (!looksLikePlanPortfolio(value)) {
    const legacyState = looksLikeAppState(value) ? upgradeStoredState(value) : createDemoState(todayIso());
    return {
      schemaVersion: 2,
      activePlanId: "plan-space-initial",
      plans: [{
        id: "plan-space-initial",
        status: "open",
        createdAt: now,
        updatedAt: now,
        state: legacyState,
      }],
    };
  }

  const sharedLibrary = value.plans
    .map((item) => item.state.motivationLibrary)
    .find((library) => Array.isArray(library));
  const plans = value.plans.map((item) => ({
    ...item,
    status: item.status === "archived" ? "archived" as const : "open" as const,
    createdAt: item.createdAt || now,
    updatedAt: item.updatedAt || now,
    state: upgradeStoredState({
      ...item.state,
      motivationLibrary: sharedLibrary,
      motivationLibraryVersion: MOTIVATION_LIBRARY_VERSION,
    }),
  }));
  const activePlanId = plans.some((item) => item.id === value.activePlanId)
    ? value.activePlanId
    : plans[0].id;
  return { schemaVersion: 2, activePlanId, plans };
}

function motivationFor(
  date: string,
  offset = 0,
  library: MotivationItem[] = DEFAULT_MOTIVATIONS,
) {
  if (!library.length) return null;
  const seed = [...date].reduce(
    (sum, character, index) => sum + character.charCodeAt(0) * (index + 1),
    0,
  );
  return library[(seed + offset) % library.length];
}

function formatFullDate(date: string) {
  const parsed = beijingDateAtNoon(date);
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: BEIJING_TIME_ZONE,
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(parsed);
}

function daysBetween(start: string, end: string) {
  return inclusiveCalendarDays(start, end);
}

function enumerateIsoDates(start: string, end: string) {
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  const cursor = new Date(Date.UTC(startYear, startMonth - 1, startDay));
  const last = Date.UTC(endYear, endMonth - 1, endDay);
  const dates: string[] = [];
  while (cursor.getTime() <= last) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function mondayFirstWeekday(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
}

function formatDuration(minutes: number) {
  const safeMinutes = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  if (!hours) return `${remainder} 分钟`;
  return `${hours} 小时${remainder ? ` ${remainder} 分` : ""}`;
}

function hourlyHeatmapLevel(minutes: number) {
  const safeMinutes = Math.max(0, minutes || 0);
  if (safeMinutes <= 0) return 0;
  return Math.min(5, Math.ceil(safeMinutes / 60));
}

function dayScoreThresholdsMatchPlan(
  thresholds: DayScoreThresholds | undefined,
  plan: Plan,
) {
  return Boolean(
    validDayScoreThresholds(thresholds) &&
      thresholds?.planStart === plan.start &&
      thresholds?.planEnd === plan.end &&
      thresholds?.totalDays === daysBetween(plan.start, plan.end),
  );
}

function formatContributionThreshold(value: number) {
  const digits = value < 1 ? 2 : 1;
  return Number(value.toFixed(digits)).toString();
}

function dayScoreOptions(thresholds: DayScoreThresholds): DayScoreOption[] {
  const halfAverage = thresholds.dailyAverage * 0.5;
  const dailyAverage = thresholds.dailyAverage;
  const outstanding = thresholds.dailyAverage * 1.5;
  const halfLabel = formatContributionThreshold(halfAverage);
  const averageLabel = formatContributionThreshold(dailyAverage);
  const outstandingLabel = formatContributionThreshold(outstanding);
  return [
    {
      level: 1,
      name: "没有贡献",
      short: "无",
      contributionRange: "0%",
      mobileRange: "0%",
      description: "当天没有产生可确认的总计划贡献",
    },
    {
      level: 2,
      name: "少量推进",
      short: "少",
      contributionRange: `>0–<${halfLabel}%`,
      mobileRange: `<${halfLabel}%`,
      description: "产生了推进，但还不到每日按期基准的一半",
    },
    {
      level: 3,
      name: "稳步推进",
      short: "稳",
      contributionRange: `${halfLabel}–<${averageLabel}%`,
      mobileRange: `<${averageLabel}%`,
      description: "达到每日按期基准的一半，但尚未完全达标",
    },
    {
      level: 4,
      name: "按期推进",
      short: "达",
      contributionRange: `${averageLabel}–<${outstandingLabel}%`,
      mobileRange: `≥${averageLabel}%`,
      description: "达到能够按期完成总计划的日均推进水平",
    },
    {
      level: 5,
      name: "超额推进",
      short: "优",
      contributionRange: `≥${outstandingLabel}%`,
      mobileRange: `≥${outstandingLabel}%`,
      description: "达到每日按期基准的一点五倍，形成了突出成果",
    },
  ];
}

function timeProgress(start: string, end: string, now = todayIso()) {
  return clamp(completedPlanTimePercent(start, end, now));
}

function formatDate(date: string, withYear = false) {
  const parsed = beijingDateAtNoon(date);
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: BEIJING_TIME_ZONE,
    year: withYear ? "numeric" : undefined,
    month: "numeric",
    day: "numeric",
  }).format(parsed);
}

function uid(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function ProgressBar({
  value,
  tone = "ember",
  subtle = false,
}: {
  value: number;
  tone?: "ember" | "ink" | "sage";
  subtle?: boolean;
}) {
  return (
    <div className={`progress-track ${subtle ? "subtle" : ""}`}>
      <span
        className={`progress-fill ${tone}`}
        style={{ width: `${clamp(value)}%` }}
      />
    </div>
  );
}

const SCORE_LABELS = {
  importance: ["可延后", "较低", "重要", "优先", "核心"],
  difficulty: ["轻松", "较易", "适中", "困难", "高难"],
} as const;

function scoreLabel(kind: "importance" | "difficulty", value: number) {
  return SCORE_LABELS[kind][clamp(Math.round(value), 1, 5) - 1];
}

function ScoreDisplay({
  kind,
  value,
  compact = false,
}: {
  kind: "importance" | "difficulty";
  value: number;
  compact?: boolean;
}) {
  const normalized = clamp(Math.round(value), 1, 5);
  return (
    <div className={`score-display ${kind} ${compact ? "compact" : ""}`}>
      <div>
        <strong>{normalized}<i>/5</i></strong>
        <b>{scoreLabel(kind, normalized)}</b>
      </div>
      <span aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <i key={index} className={index < normalized ? "filled" : ""} />
        ))}
      </span>
    </div>
  );
}

function ScoreSelector({
  kind,
  value,
  onChange,
}: {
  kind: "importance" | "difficulty";
  value: number;
  onChange: (value: number) => void;
}) {
  const label = kind === "importance" ? "重要度" : "难度";
  return (
    <div className={`score-selector ${kind}`}>
      <header>
        <span>{label}</span>
        <strong>{value}/5 · {scoreLabel(kind, value)}</strong>
      </header>
      <div role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((option) => (
          <button
            type="button"
            role="radio"
            aria-checked={value === option}
            className={value === option ? "active" : ""}
            key={option}
            onClick={() => onChange(option)}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

function AiServiceBanner({
  issue,
  onDismiss,
}: {
  issue: AiServiceIssue;
  onDismiss: () => void;
}) {
  return (
    <section
      className={`ai-service-banner ${issue.code === "quota_exhausted" ? "quota" : ""}`}
      role="status"
    >
      <span className="ai-service-icon">AI</span>
      <div>
        <small>DeepSeek 服务提醒</small>
        <strong>{issue.title}</strong>
        <p>
          {issue.message} <b>{issue.action}</b>
        </p>
      </div>
      <button onClick={onDismiss} aria-label="关闭 AI 服务提醒">×</button>
    </section>
  );
}

function AiInlineNotice({
  issue,
  fallbackAvailable = false,
}: {
  issue: AiServiceIssue;
  fallbackAvailable?: boolean;
}) {
  return (
    <section
      className={`ai-inline-notice ${issue.code === "quota_exhausted" ? "quota" : ""}`}
      role="alert"
    >
      <span>{issue.code === "quota_exhausted" ? "余额提醒" : "AI 服务提醒"}</span>
      <div>
        <strong>{issue.title}</strong>
        <p>
          {issue.message} {issue.action}
        </p>
        {fallbackAvailable && (
          <small>下方已自动改用基础规则估算，你仍然可以确认并保存本次记录。</small>
        )}
      </div>
    </section>
  );
}

function downloadUnsentPortfolio(draft: PlanPortfolio, updatedAt: number) {
  const payload = { product: "博望之火", version: APP_RELEASE.version, exportedAt: new Date().toISOString(), timeZone: BEIJING_TIME_ZONE, portfolio: draft };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = `博望之火-未同步副本-${updatedAt || todayIso()}.json`; link.click(); URL.revokeObjectURL(url);
}

type BrowserDraft = {
  key: string;
  updatedAt: number;
  editId?: string;
  portfolio: PlanPortfolio;
  dismissed: boolean;
};

function UnsentDraftDownloads({ savedPortfolio, recoveryNotice, onOpen }: {
  savedPortfolio?: PlanPortfolio;
  recoveryNotice?: boolean;
  onOpen?: () => void;
}) {
  const [drafts, setDrafts] = useState<BrowserDraft[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [noticeError, setNoticeError] = useState("");

  useEffect(() => {
    function refresh() {
      try {
        const available = readUnsentDrafts(window.localStorage).filter((draft) => looksLikePlanPortfolio(draft.portfolio));
        const saved = available.length && savedPortfolio ? draftContentSignature(savedPortfolio) : null;
        setDrafts(available.filter((draft) => !saved || draftContentSignature(draft.portfolio) !== saved)
          .map((draft) => ({ ...draft, dismissed: isDraftNoticeDismissed(window.localStorage, draft) })));
        setUnavailable(false);
      } catch {
        setUnavailable(true);
      }
    }
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [savedPortfolio]);

  function changeNotices(copies: BrowserDraft[], dismissed: boolean) {
    const changed = new Set<BrowserDraft>();
    for (const draft of copies) {
      try {
        setDraftNoticeDismissed(window.localStorage, draft, dismissed);
        changed.add(draft);
      } catch {
        // Keep the copy available even if storing its display preference fails.
      }
    }
    setNoticeError(changed.size === copies.length ? "" : "浏览器暂时无法保存提醒设置。");
    setDrafts(current => current.map(draft => changed.has(draft) ? { ...draft, dismissed } : draft));
  }

  if (unavailable) return recoveryNotice ? null : <p>浏览器本地副本暂时无法读取。</p>;
  if (!drafts.length) return recoveryNotice ? null : <p>这个浏览器暂无可核对的本地副本。</p>;
  const pending = drafts.filter(draft => !draft.dismissed);
  if (recoveryNotice) return pending.length > 0 && (
    <section className="sync-notice" aria-label="本地副本">
      <span role="status">有 {pending.length} 份本地副本可核对</span>
      <div className="sync-notice-actions">
        <button type="button" onClick={onOpen}>查看副本</button>
        <button type="button" className="sync-notice-dismiss" onClick={() => changeNotices(pending, true)}>关闭提醒</button>
      </div>
      {noticeError && <p role="status">{noticeError}</p>}
    </section>
  );
  return (
    <>
      <ul className="local-copy-list">
        {drafts.map((draft) => (
          <li key={draft.key}>
            <span>
              <strong>{draft.updatedAt ? formatBackupTime(draft.updatedAt) : "旧版副本"}</strong>
              {draft.dismissed && <small>提醒已关闭</small>}
            </span>
            <div className="sync-notice-actions">
              <button type="button" onClick={() => downloadUnsentPortfolio(draft.portfolio, draft.updatedAt)}>下载副本</button>
              <button type="button" onClick={() => changeNotices([draft], !draft.dismissed)}>
                {draft.dismissed ? "恢复提醒" : "关闭提醒"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {noticeError && <p role="status">{noticeError}</p>}
    </>
  );
}

async function readCloudPortfolio(signal: AbortSignal) {
  const response = await fetch("/api/state", { cache: "no-store", signal });
  if (!response.ok) throw new Error("state unavailable");
  const payload = await response.json() as { state: unknown; revision: string };
  if (typeof payload.revision !== "string" || !/^\d+$/.test(payload.revision) ||
      (payload.state === null ? payload.revision !== "0" : !looksLikePlanPortfolio(payload.state) && !looksLikeAppState(payload.state))) {
    throw new Error("state invalid");
  }
  return {
    revision: payload.revision,
    portfolio: upgradeStoredPortfolio(payload.state),
  };
}

const RELEASE_PARAM = "release";
const RELEASE_RETURN_KEY = "bowang-release-return";

export default function Home() {
  const [portfolio, renderPortfolio] = useState<PlanPortfolio>(() => upgradeStoredPortfolio(null));
  const currentPortfolio = useRef(portfolio);
  const stateSync = useRef(createStateSync());
  const [draft] = useState(() => createUnsentDraft(() => window.localStorage, uid("tab")));
  const [draftUnavailable, setDraftUnavailable] = useState(false);
  const [loadedPortfolio, setLoadedPortfolio] = useState<PlanPortfolio>();
  const [syncError, setSyncError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [cloudStatus, setCloudStatus] = useState<{ version: number; revision: string }>();
  const [updateHint, setUpdateHint] = useState("");
  const [view, setView] = useState<View>("today");
  const [pendingDelete, setPendingDelete] = useState<{ kind: "goal" | "log"; id: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [syncState, setSyncState] = useState<"loading" | "saved" | "saving" | "offline">("loading");
  const [aiIssue, setAiIssue] = useState<AiServiceIssue | null>(null);
  const [modal, setModal] = useState<
    | "log"
    | "goal"
    | "phase"
    | "phase-delete"
    | "plan"
    | "plan-manager"
    | "plan-summary"
    | "progress"
    | "progress-edit"
    | "goal-history"
    | "motivation"
    | "daily-recommendation"
    | "day-summary"
    | "heart-compose"
    | "heart-detail"
    | "data-center"
    | "local-copies"
    | null
  >(null);
  const showingDataCenter = modal === "data-center" || modal === "local-copies";
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState(todayIso());
  const [calendarMonth, setCalendarMonth] = useState(() => todayIso().slice(0, 7));
  const [newLogDate, setNewLogDate] = useState(todayIso());
  const [newLogGoalId, setNewLogGoalId] = useState<string | null>(null);
  const activePlanSpace =
    portfolio.plans.find((item) => item.id === portfolio.activePlanId) ||
    portfolio.plans[0];
  const state = activePlanSpace.state;

  function applySavedPortfolio(value: PlanPortfolio) {
    currentPortfolio.current = value;
    renderPortfolio(value);
  }

  function setPortfolio(action: SetStateAction<PlanPortfolio>) {
    const current = currentPortfolio.current;
    const next = typeof action === "function" ? action(current) : action;
    if (next === current) return current;
    if (!stateSync.current.isSaved(next)) setDraftUnavailable(!draft.stage(next));
    applySavedPortfolio(next);
    return next;
  }

  function setState(action: SetStateAction<AppState>) {
    setPortfolio((current) => {
      const target = current.plans.find((planSpace) => planSpace.id === activePlanSpace.id);
      if (!target) return current;
      const nextState = typeof action === "function" ? action(target.state) : action;
      if (nextState === target.state) return current;
      return {
        ...current,
        plans: current.plans.map((planSpace) => planSpace === target
          ? { ...planSpace, state: nextState, updatedAt: new Date().toISOString() }
          : planSpace),
      };
    });
  }

  useEffect(() => {
    const request = new AbortController();
    readCloudPortfolio(request.signal)
      .then(({ portfolio: loaded, revision }) => {
        if (request.signal.aborted) return;
        stateSync.current.initialize(loaded, revision);
        setLoadedPortfolio(loaded);
        applySavedPortfolio(loaded);
        setSyncError("");
        setReady(true);
        setSyncState("saved");
      })
      .catch(() => {
        if (request.signal.aborted) return;
        setReady(false);
        setSyncError("暂时无法读取本地数据。请确认本地服务已启动。");
        setSyncState("offline");
      });
    return () => request.abort();
  }, [loadAttempt]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const release = url.searchParams.get(RELEASE_PARAM);
    if (release === null || Number(release) > APP_RELEASE.version) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(RELEASE_RETURN_KEY) || "null");
      sessionStorage.removeItem(RELEASE_RETURN_KEY);
      const nextView = NAV.find((item) => item.id === saved?.view)?.id;
      if (nextView) setView(nextView);
      if (/^\d{4}-\d{2}-\d{2}$/.test(saved?.date)) setSelectedDate(saved.date);
      if (/^\d{4}-\d{2}$/.test(saved?.month)) setCalendarMonth(saved.month);
    } catch {
      // The page can still open normally when session storage is unavailable.
    }
    url.searchParams.delete(RELEASE_PARAM);
    window.history.replaceState(window.history.state, "", url);
  }, []);

  async function persistPortfolio(nextPortfolio: PlanPortfolio, backupRevision?: string) {
    if (nextPortfolio === currentPortfolio.current && !stateSync.current.isSaved(nextPortfolio)) setSyncState("saving");
    try {
      const response = await stateSync.current.save(nextPortfolio, backupRevision);
      draft.acknowledge(nextPortfolio);
      setLoadedPortfolio(nextPortfolio);
      if (stateSync.current.isSaved(currentPortfolio.current)) {
        setSyncError("");
        setDraftUnavailable(false);
        setSyncState("saved");
      }
      return response;
    } catch (caught) {
      setSyncState("offline");
      setSyncError(caught instanceof TypeError
        ? "与本地服务的连接中断，保存结果尚未确认。请重试同步。"
        : caught instanceof Error ? caught.message : "保存失败，请先下载本页数据副本。");
      throw caught;
    }
  }

  useEffect(() => {
    if (!ready || stateSync.current.isSaved(portfolio) || stateSync.current.isBlocked()) return;
    setSyncState("saving");
    const timer = window.setTimeout(() => {
      if (currentPortfolio.current === portfolio) void persistPortfolio(portfolio).catch(() => {});
    }, 500);
    return () => window.clearTimeout(timer);
  }, [portfolio, ready]);

  useEffect(() => {
    if (!ready) return;
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      if (stateSync.current.isSaved(currentPortfolio.current)) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [ready]);

  useEffect(() => {
    const request = new AbortController();
    let checking = false;

    async function checkCloud() {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const response = await fetch("/api/state?status=1", { cache: "no-store", signal: request.signal });
        if (!response.ok) return;
        const status = await response.json() as { version: number; revision: string };
        if (!request.signal.aborted && Number.isSafeInteger(status.version) &&
            typeof status.revision === "string" && /^\d+$/.test(status.revision)) setCloudStatus(status);
      } catch {
        // Check again on the next return to the page or network reconnect.
      } finally {
        checking = false;
      }
    }

    if (!ready) return;
    void checkCloud();
    document.addEventListener("visibilitychange", checkCloud);
    window.addEventListener("focus", checkCloud);
    window.addEventListener("pageshow", checkCloud);
    window.addEventListener("online", checkCloud);
    const timer = window.setInterval(checkCloud, 60_000);
    return () => {
      request.abort();
      document.removeEventListener("visibilitychange", checkCloud);
      window.removeEventListener("focus", checkCloud);
      window.removeEventListener("pageshow", checkCloud);
      window.removeEventListener("online", checkCloud);
      window.clearInterval(timer);
    };
  }, [ready]);

  const canCheckForChanges = ready && !modal && !pendingDelete && syncState === "saved";
  const newerRelease = cloudStatus && cloudStatus.version > APP_RELEASE.version ? cloudStatus.version : null;

  function updatePage(version: number, automatic = false) {
    if (!canCheckForChanges || !stateSync.current.savedRevision(currentPortfolio.current) ||
        document.querySelector("[data-update-pending]")) {
      if (!automatic) setUpdateHint("请先完成当前编辑并同步，再更新页面。");
      return;
    }
    const url = new URL(window.location.href);
    if (automatic && url.searchParams.get(RELEASE_PARAM) === String(version)) return;
    try {
      sessionStorage.setItem(RELEASE_RETURN_KEY, JSON.stringify({ view, date: selectedDate, month: calendarMonth }));
    } catch { /* Updating does not require browser storage. */ }
    if (url.searchParams.get(RELEASE_PARAM) === String(version)) {
      window.location.reload();
    } else {
      url.searchParams.set(RELEASE_PARAM, String(version));
      window.location.replace(url);
    }
  }

  useEffect(() => {
    if (!cloudStatus || !canCheckForChanges || document.visibilityState !== "visible" ||
        document.querySelector("[data-update-pending]")) return;
    const before = currentPortfolio.current;
    const revision = stateSync.current.savedRevision(before);
    if (!revision) return;
    if (newerRelease) {
      updatePage(newerRelease, true);
      return;
    }
    if (Number(cloudStatus.revision) <= Number(revision)) return;
    const request = new AbortController();
    readCloudPortfolio(request.signal).then(({ portfolio: loaded, revision: fetchedRevision }) => {
      if (request.signal.aborted || currentPortfolio.current !== before ||
          stateSync.current.savedRevision(before) !== revision ||
          document.querySelector("[data-update-pending]") || Number(fetchedRevision) <= Number(revision)) return;
      stateSync.current.initialize(loaded, fetchedRevision);
      setLoadedPortfolio(loaded);
      applySavedPortfolio(loaded);
    }).catch(() => {});
    return () => request.abort();
  }, [cloudStatus, canCheckForChanges, newerRelease, view, selectedDate, calendarMonth]);

  const goalProgress = useMemo(() => {
    return Object.fromEntries(
      state.goals.map((goal) => [
        goal.id,
        clamp(goalProgressSnapshot(goal, state.logs).progress),
      ]),
    ) as Record<string, number>;
  }, [state.goals, state.logs]);

  const totalProgress = useMemo(
    () =>
      round(
        state.goals.reduce(
          (sum, goal) => sum + (goalProgress[goal.id] || 0) * (goal.weight / 100),
          0,
        ),
      ),
    [state.goals, goalProgress],
  );

  const elapsed = round(timeProgress(state.plan.start, state.plan.end));
  const gap = round(totalProgress - elapsed);
  const savedDayScoreThresholds = validDayScoreThresholds(
    state.dayScoreThresholds,
  )
    ? state.dayScoreThresholds
    : undefined;
  const activeDayScoreThresholds =
    savedDayScoreThresholds || buildDayScoreThresholds(state.plan, "");
  const dayScoreThresholdsNeedRefresh = !dayScoreThresholdsMatchPlan(
    savedDayScoreThresholds,
    state.plan,
  );
  const currentPhase = state.phases
    .filter(
      (phase) =>
        !phase.parentId &&
        todayIso() >= phase.start &&
        todayIso() <= phase.end,
    )
    .sort((a, b) => daysBetween(a.start, a.end) - daysBetween(b.start, b.end))[0];
  const currentSubPhase = currentPhase
    ? state.phases.find(
        (phase) =>
          phase.parentId === currentPhase.id &&
          todayIso() >= phase.start &&
          todayIso() <= phase.end,
      )
    : undefined;

  const todayLogs = state.logs.filter((log) => log.date === todayIso());
  const todayDuration = todayLogs.reduce((sum, log) => sum + log.duration, 0);
  const todayContribution = round(
    todayLogs.reduce(
      (sum, log) => sum + weightedContributionForLog(log, state.goals),
      0,
    ),
  );
  const planningWorkspace = state.planning || EMPTY_PLANNING_WORKSPACE;
  const todayRecommendation =
    state.dailyRecommendations?.[todayIso()] ||
    dailyBaselineRecommendation(state.plan, state.goals, goalProgress, state.logs);
  const sharedPlanContext = useMemo<SharedPlanContext>(
    () => ({
      plan: state.plan,
      goals: state.goals.map((goal) => {
        const currentProgress = round(goalProgress[goal.id] || 0);
        const snapshot = goalProgressSnapshot(goal, state.logs);
        return {
          ...goal,
          currentProgress,
          remainingAmount: round(
            goalMeasurementMode(goal) === "quantity"
              ? Math.max(0, goal.target - snapshot.effectiveAmount)
              : Math.max(0, goal.target * (1 - currentProgress / 100)),
          ),
        };
      }),
      phases: state.phases,
      planningDocument: boundedContextText(planningWorkspace.document, 12000),
      recentPlanningConversation: planningWorkspace.messages
        .slice(-12)
        .map(({ role, content }) => ({
          role,
          content: boundedContextText(content, 1600),
        })),
      sharedMemory: (state.aiMemory?.messages || [])
        .slice(-24)
        .map(({ source, role, content, goalId }) => ({
          source,
          role,
          goalId,
          content: boundedContextText(content, 1400),
        })),
      recentEvidence: state.logs.slice(-24).map((log) => ({
        date: log.date,
        goalId: log.goalId,
        duration: log.duration,
        amount: log.amount,
        content: boundedContextText(log.content, 1000),
        reflection: boundedContextText(log.reflection, 600),
        confirmed: round(progressPercentForLog(log, state.goals)),
        kind: log.kind || "work",
      })),
    }),
    [state.plan, state.goals, state.phases, state.logs, state.aiMemory, planningWorkspace, goalProgress],
  );
  const motivationLibrary =
    state.motivationLibrary === undefined
      ? DEFAULT_MOTIVATIONS
      : state.motivationLibrary;
  const motivationOffset =
    state.motivation?.date === todayIso() ? state.motivation.offset : 0;
  const dailyMotivation = motivationFor(
    todayIso(),
    motivationOffset,
    motivationLibrary,
  );

  function contributionForLog(log: DailyLog) {
    return weightedContributionForLog(log, state.goals);
  }

  function updatePlan(plan: Plan) {
    setState((current) => ({ ...current, plan }));
  }

  async function updatePlanSummary(planSpaceId: string, document?: PlanSummaryDocument) {
    const current = currentPortfolio.current;
    if (!current.plans.some((planSpace) => planSpace.id === planSpaceId)) throw new Error("找不到要保存总结的计划。");
    const next = setPortfolio({
      ...current,
      plans: current.plans.map((planSpace) => planSpace.id === planSpaceId
        ? {
            ...planSpace,
            state: { ...planSpace.state, planSummary: document },
            updatedAt: new Date().toISOString(),
          }
        : planSpace),
    });
    await persistPortfolio(next);
  }

  function switchPlanSpace(id: string) {
    if (!portfolio.plans.some((item) => item.id === id)) return;
    setPortfolio((current) => ({ ...current, activePlanId: id }));
    setEditingId(null);
    setAiIssue(null);
    setSelectedDate(todayIso());
    setCalendarMonth(todayIso().slice(0, 7));
    setNewLogGoalId(null);
    setNewLogDate(todayIso());
    setModal(null);
  }

  function createPlanSpace(plan: Plan) {
    const now = new Date().toISOString();
    const id = uid("plan-space");
    const sharedLibrary = portfolio.plans
      .map((item) => item.state.motivationLibrary)
      .find((library) => Array.isArray(library));
    const nextSpace: PlanSpace = {
      id,
      status: "open",
      createdAt: now,
      updatedAt: now,
      state: createBlankPlanState(plan, sharedLibrary),
    };
    setPortfolio((current) => ({
      ...current,
      activePlanId: id,
      plans: [...current.plans, nextSpace],
    }));
    setView("today");
    setSelectedDate(todayIso());
    setCalendarMonth(todayIso().slice(0, 7));
    setEditingId(null);
    setAiIssue(null);
    setModal(null);
  }

  function editPlanSpace(id: string) {
    setPortfolio((current) => ({ ...current, activePlanId: id }));
    setEditingId(null);
    setModal("plan");
  }

  function togglePlanSpaceArchive(id: string) {
    setPortfolio((current) => {
      const target = current.plans.find((item) => item.id === id);
      if (!target) return current;
      const openPlans = current.plans.filter((item) => item.status !== "archived");
      if (target.status !== "archived" && openPlans.length <= 1) return current;
      const nextStatus: PlanSpaceStatus = target.status === "archived" ? "open" : "archived";
      const plans = current.plans.map((item) => item.id === id
        ? { ...item, status: nextStatus, updatedAt: new Date().toISOString() }
        : item);
      const activePlanId = current.activePlanId === id && nextStatus === "archived"
        ? plans.find((item) => item.status === "open")?.id || id
        : current.activePlanId;
      return { ...current, activePlanId, plans };
    });
  }

  async function deletePlanSpace(id: string) {
    const current = currentPortfolio.current;
    const target = current.plans.find((item) => item.id === id);
    if (!target || current.plans.length <= 1) throw new Error("至少需要保留一个总计划。");
    const saved = await persistPortfolio(current);
    const { revision } = await saved.json() as { revision: string };
    const backupResponse = await fetch("/api/backups", {
      method: "POST",
      headers: { "Content-Type": "application/json", "If-Match": revision },
      body: JSON.stringify({ label: `删除“${target.state.plan.name}”前自动备份` }),
    });
    if (!backupResponse.ok) {
      const { error } = await backupResponse.json().catch(() => ({})) as { error?: string };
      throw new Error(error || "删除前的保护备份没有完成，计划尚未删除。");
    }
    if (currentPortfolio.current !== current) throw new Error("本页在备份期间已有修改，请同步后重试删除。");

    const plans = current.plans.filter((item) => item.id !== id);
    const activePlanId = current.activePlanId === id ? plans[0].id : current.activePlanId;
    const nextPortfolio = { ...current, activePlanId, plans };
    await persistPortfolio(nextPortfolio, revision);
    if (currentPortfolio.current !== current) {
      stateSync.current.block();
      setSyncState("offline");
      setSyncError("本地服务已删除该计划，本页另有未同步修改。请先下载本页数据副本。");
      throw new Error("本地服务已删除该计划，本页另有未同步修改。");
    }
    applySavedPortfolio(nextPortfolio);
    setSyncError("");
    setSyncState("saved");
  }

  function refreshDayScoreThresholds() {
    setState((current) => ({
      ...current,
      dayScoreThresholds: buildDayScoreThresholds(current.plan),
    }));
  }

  function saveGoal(goal: Goal) {
    setState((current) => ({
      ...current,
      goals: current.goals.some((item) => item.id === goal.id)
        ? current.goals.map((item) => (item.id === goal.id ? goal : item))
        : [...current.goals, goal],
    }));
  }

  function normalizeWeights() {
    setState((current) => {
      if (!current.goals.length) return current;
      const positiveWeights = current.goals.map((goal) =>
        Math.max(0, Number(goal.weight) || 0),
      );
      const total = positiveWeights.reduce((sum, weight) => sum + weight, 0);
      const normalized = current.goals.map((goal, index) => ({
        ...goal,
        weight:
          total > 0
            ? round((positiveWeights[index] / total) * 100)
            : round(100 / current.goals.length),
      }));
      const assigned = round(
        normalized.reduce((sum, goal) => sum + goal.weight, 0),
      );
      normalized[normalized.length - 1].weight = round(
        normalized[normalized.length - 1].weight + (100 - assigned),
      );
      return { ...current, goals: normalized };
    });
  }

  function calibrateGoalProgress(
    goalId: string,
    date: string,
    desiredProgress: number,
    note: string,
  ) {
    setState((current) => {
      const goal = current.goals.find((item) => item.id === goalId);
      if (!goal) return current;
      const logsAtCalibrationDate = current.logs.filter((log) => log.date <= date);
      const previousProgress = clamp(
        goalProgressSnapshot(goal, logsAtCalibrationDate).progress,
      );
      const nextProgress = round(clamp(desiredProgress));
      const quantityMode = goalMeasurementMode(goal) === "quantity";
      const previousSnapshot = goalProgressSnapshot(goal, logsAtCalibrationDate);
      const desiredAmount = roundGoalAmount(goal, goal.target * nextProgress / 100);
      const amountDelta = roundGoalAmount(goal, desiredAmount - previousSnapshot.effectiveAmount);
      const delta = quantityMode
        ? round(goal.target > 0 ? amountDelta / goal.target * 100 : 0)
        : round(nextProgress - previousProgress);
      if (Math.abs(delta) < 0.05) return current;
      const direction = delta > 0 ? "补充" : "回调";
      const adjustment: DailyLog = {
        id: uid("progress-adjustment"),
        date,
        goalId,
        duration: 0,
        amount: quantityMode ? amountDelta : 0,
        content: quantityMode
          ? `数量校准：有效完成量由 ${roundGoalAmount(goal, previousSnapshot.effectiveAmount)} ${goal.unit} 调整为 ${desiredAmount} ${goal.unit}。`
          : `进度校准：累计进度由 ${previousProgress}% 调整为 ${nextProgress}%。`,
        reflection: note.trim(),
        selfEstimate: delta,
        aiLow: delta,
        aiHigh: delta,
        confirmed: delta,
        rationale: quantityMode
          ? `用户在目标页直接${direction}了 ${Math.abs(amountDelta)} ${goal.unit} 的有效完成量；校准日期为 ${formatDate(date, true)}。`
          : `用户在目标页直接${direction}了 ${Math.abs(delta)}% 的累计进度；校准日期为 ${formatDate(date, true)}。`,
        nextStep: "从校准后的累计进度继续记录新的实际成果。",
        adviceSource: "rule",
        kind: "adjustment",
        adjustmentMode: quantityMode ? "quantity" : "percent",
      };
      return { ...current, logs: [...current.logs, adjustment] };
    });
  }

  function refreshMotivation() {
    setState((current) => ({
      ...current,
      motivation: {
        date: todayIso(),
        offset:
          current.motivation?.date === todayIso()
            ? current.motivation.offset + 1
            : 1,
      },
    }));
  }

  function saveMotivationLibrary(library: MotivationItem[]) {
    setPortfolio((current) => ({
      ...current,
      plans: current.plans.map((planSpace) => ({
        ...planSpace,
        state: {
          ...planSpace.state,
          motivationLibrary: library,
          motivationLibraryVersion: MOTIVATION_LIBRARY_VERSION,
        },
      })),
    }));
  }

  function deleteGoal(id: string) {
    setPendingDelete({ kind: "goal", id });
  }

  function confirmDeleteGoal(id: string) {
    setState((current) => ({
      ...current,
      goals: current.goals.filter((goal) => goal.id !== id),
      logs: current.logs.filter((log) => log.goalId !== id),
      phases: current.phases.map((phase) => phase.goalExpectations ? removePhaseGoal(phase, id) as Phase : phase),
    }));
  }

  function savePhase(phase: Phase) {
    setState((current) => ({
      ...current,
      phases: current.phases.some((item) => item.id === phase.id)
        ? current.phases.map((item) => (item.id === phase.id ? phase : item))
        : [...current.phases, phase],
    }));
  }

  function savePhaseGoal(phaseId: string, entry: PhaseGoalExpectation) {
    setState((current) => ({ ...current, phases: current.phases.map((phase) =>
      phase.id === phaseId ? upsertPhaseGoal(phase, entry) as Phase : phase,
    ) }));
  }

  function deletePhaseGoal(phaseId: string, goalId: string) {
    setState((current) => ({ ...current, phases: current.phases.map((phase) =>
      phase.id === phaseId ? removePhaseGoal(phase, goalId) as Phase : phase,
    ) }));
  }

  function deletePhase(id: string) {
    setState((current) => ({
      ...current,
      phases: current.phases
        .filter((phase) => phase.id !== id)
        .map((phase) =>
          phase.parentId === id ? { ...phase, parentId: null } : phase,
        ),
    }));
  }

  function saveLog(log: DailyLog) {
    setState((current) => {
      const goal = current.goals.find((item) => item.id === log.goalId);
      const normalizedLog =
        goal && goalMeasurementMode(goal) === "quantity" && log.kind !== "adjustment"
          ? {
              ...log,
              confirmed: quantityProgressPercent(goal, log.amount),
              aiLow: quantityProgressPercent(goal, log.amount),
              aiHigh: quantityProgressPercent(goal, log.amount),
              selfEstimate: quantityProgressPercent(goal, log.amount),
              adviceSource: "rule" as const,
              rationale: `按实际完成 ${roundGoalAmount(goal, log.amount)} ${goal.unit} ÷ 总目标 ${roundGoalAmount(goal, goal.target)} ${goal.unit} 自动计算。`,
              nextStep: "继续记录实际完成数量；总目标量改变时，历史进度会自动按新标准重算。",
            }
          : log;
      return {
        ...current,
        logs: current.logs.some((item) => item.id === normalizedLog.id)
          ? current.logs.map((item) =>
              item.id === normalizedLog.id ? normalizedLog : item,
            )
          : [...current.logs, normalizedLog],
      };
    });
  }

  function deleteLog(id: string) {
    setPendingDelete({ kind: "log", id });
  }

  function confirmDeleteLog(id: string) {
    setState((current) => ({
      ...current,
      logs: current.logs.filter((log) => log.id !== id),
    }));
  }

  function saveDayAssessment(date: string, assessment: DayAssessment) {
    setState((current) => {
      const previous = current.dayAssessments?.[date];
      return {
        ...current,
        dayAssessments: {
          ...(current.dayAssessments || {}),
          [date]: {
            ...assessment,
            note: previous?.note || "",
          },
        },
      };
    });
  }

  function saveDaySummary(date: string, note: string) {
    setState((current) => {
      const previous = current.dayAssessments?.[date];
      return {
        ...current,
        dayAssessments: {
          ...(current.dayAssessments || {}),
          [date]: {
            level: previous?.level || 1,
            manual: previous?.manual || false,
            note: note.trim(),
            updatedAt: new Date().toISOString(),
          },
        },
      };
    });
  }

  function saveHeartTrace(trace: HeartTrace) {
    setState((current) => ({
      ...current,
      heartTraces: (current.heartTraces || []).some((item) => item.id === trace.id)
        ? (current.heartTraces || []).map((item) =>
            item.id === trace.id ? trace : item,
          )
        : [...(current.heartTraces || []), trace],
    }));
  }

  function deleteHeartTrace(id: string) {
    setState((current) => ({
      ...current,
      heartTraces: (current.heartTraces || []).filter((item) => item.id !== id),
    }));
  }

  function toggleHeartTraceFavorite(id: string) {
    setState((current) => ({
      ...current,
      heartTraces: (current.heartTraces || []).map((trace) =>
        trace.id === id
          ? { ...trace, favorite: !trace.favorite, updatedAt: new Date().toISOString() }
          : trace,
      ),
    }));
  }

  function updatePlanningWorkspace(next: PlanningWorkspace, expected?: PlanningWorkspace) {
    let applied = false;
    setState((current) => {
      if (expected && (current.planning || EMPTY_PLANNING_WORKSPACE) !== expected) return current;
      applied = true;
      return { ...current, planning: next };
    });
    return applied;
  }

  function rememberAiMessages(
    entries: Array<{
      source: AiMemorySource;
      role: "user" | "assistant";
      content: string;
      goalId?: string;
    }>,
  ) {
    const nextEntries = entries
      .filter((entry) => entry.content.trim())
      .map((entry) => ({
        ...entry,
        id: uid("ai-memory"),
        createdAt: new Date().toISOString(),
        content: entry.content.trim().slice(0, 4000),
      }));
    if (!nextEntries.length) return;
    setState((current) => ({
      ...current,
      aiMemory: {
        messages: [
          ...(current.aiMemory?.messages || []),
          ...nextEntries,
        ].slice(-40),
      },
    }));
  }

  function saveDailyRecommendation(recommendation: DailyRecommendation) {
    setState((current) => ({
      ...current,
      dailyRecommendations: {
        ...(current.dailyRecommendations || {}),
        [recommendation.date]: recommendation,
      },
    }));
  }

  function applyPlanningDraft(draft: PlanningDraft) {
    setState((current) => {
      const nextGoals = [...current.goals];
      const goalIdByTemp = new Map<string, string>();
      const createdGoalIds = new Set<string>();

      draft.goals.forEach((draftGoal, index) => {
        const existing =
          nextGoals.find((goal) => goal.id === draftGoal.existingGoalId) ||
          nextGoals.find((goal) => goal.name.trim() === draftGoal.name.trim());
        const id = existing?.id || uid("goal");
        const measurementMode = goalMeasurementMode(draftGoal);
        goalIdByTemp.set(draftGoal.tempId, id);
        if (!existing) createdGoalIds.add(id);
        const nextGoal: Goal = {
          id,
          name: draftGoal.name.trim() || `目标 ${index + 1}`,
          target: Math.max(1, Number(draftGoal.target) || 100),
          unit: draftGoal.unit.trim() || "%",
          importance: clamp(Math.round(draftGoal.importance), 1, 5),
          difficulty: clamp(Math.round(draftGoal.difficulty), 1, 5),
          weight: Math.max(0, Number(draftGoal.weight) || 0),
          color:
            draftGoal.color ||
            COLOR_OPTIONS[index % COLOR_OPTIONS.length].value,
          measurementMode,
          understanding:
            measurementMode === "judgment"
              ? draftGoal.understanding
                ? {
                    ...draftGoal.understanding,
                    updatedAt: new Date().toISOString(),
                  }
                : existing?.understanding
              : undefined,
        };
        const existingIndex = nextGoals.findIndex((goal) => goal.id === id);
        if (existingIndex >= 0) nextGoals[existingIndex] = nextGoal;
        else nextGoals.push(nextGoal);
      });

      const normalizedGoals = normalizedPlanningWeights(nextGoals) as Goal[];

      const phaseIdByTemp = new Map<string, string>();
      draft.phases.forEach((draftPhase) => {
        const existing =
          current.phases.find(
            (phase) => phase.id === draftPhase.existingPhaseId,
          ) ||
          current.phases.find(
            (phase) => phase.name.trim() === draftPhase.name.trim(),
          );
        phaseIdByTemp.set(draftPhase.tempId, existing?.id || uid("phase"));
      });
      const nextPhases = [...current.phases];
      draft.phases.forEach((draftPhase) => {
        const id = phaseIdByTemp.get(draftPhase.tempId)!;
        const phase: Phase = {
          ...nextPhases.find((item) => item.id === id),
          id,
          name: draftPhase.name.trim(),
          start: draftPhase.start || draft.plan.start,
          end: draftPhase.end || draft.plan.end,
          targetShare: clamp(Number(draftPhase.targetShare) || 0),
          goal: draftPhase.goal.trim(),
          parentId: draftPhase.parentTempId
            ? phaseIdByTemp.get(draftPhase.parentTempId) || null
            : null,
        };
        const existingIndex = nextPhases.findIndex((item) => item.id === id);
        if (existingIndex >= 0) nextPhases[existingIndex] = phase;
        else nextPhases.push(phase);
      });

      const progressRebaselineLogs = draft.goals.flatMap((draftGoal) => {
        const goalId = goalIdByTemp.get(draftGoal.tempId);
        const progress = clamp(Number(draftGoal.currentProgress) || 0);
        if (!goalId) return [];
        const goal = normalizedGoals.find((item) => item.id === goalId);
        if (!goal) return [];
        const existingGoal = current.goals.find((item) => item.id === goalId);
        const existingProgress = existingGoal
          ? clamp(goalProgressSnapshot(existingGoal, current.logs).progress)
          : 0;
        const isNewGoal = createdGoalIds.has(goalId);
        const isJudgmentRebaseline =
          !isNewGoal &&
          goalMeasurementMode(goal) === "judgment" &&
          Math.abs(progress - existingProgress) >= 0.05;
        if ((!isNewGoal || progress <= 0) && !isJudgmentRebaseline) return [];
        const delta = isNewGoal ? progress : round(progress - existingProgress);
        return [
          {
            id: uid(isJudgmentRebaseline ? "planning-rebaseline" : "log-import"),
            date: todayIso(),
            goalId,
            duration: 0,
            amount:
              isNewGoal && goalMeasurementMode(goal) === "quantity"
                ? round((goal.target * progress) / 100)
                : 0,
            content: isJudgmentRebaseline
              ? `规划 AI 重新定标：累计进度由 ${round(existingProgress)}% 调整为 ${round(progress)}%。`
              : "规划台确认：开始使用系统前已经完成的部分。",
            reflection: isJudgmentRebaseline
              ? "用户在规划对话中确认了新的完成标准；本次只记录标准变化带来的进度差值。"
              : "这项已有进度来自你在总计划说明或对话中的明确输入。",
            selfEstimate: delta,
            aiLow: delta,
            aiHigh: delta,
            confirmed: delta,
            rationale: isJudgmentRebaseline
              ? "DeepSeek 结合共享计划记忆、历史证据与本轮新标准给出重新定标，用户预览后确认应用。"
              : "仅为初始化明确提供的已有进度，不代表今天新增的成果。",
            nextStep: "从当前基础继续记录之后的新成果。",
            adviceSource: "rule" as const,
            kind:
              isNewGoal && goalMeasurementMode(goal) === "quantity"
                ? ("work" as const)
                : ("adjustment" as const),
          },
        ];
      });

      return {
        ...current,
        plan: {
          name: draft.plan.name.trim() || current.plan.name,
          start: draft.plan.start || current.plan.start,
          end: draft.plan.end || current.plan.end,
          description:
            draft.plan.description.trim() || current.plan.description,
        },
        goals: normalizedGoals,
        phases: nextPhases,
        logs: [...current.logs, ...progressRebaselineLogs],
        planning: {
          ...(current.planning || EMPTY_PLANNING_WORKSPACE),
          draft,
          analyzedDocument:
            current.planning?.analyzedDocument ||
            current.planning?.document ||
            null,
          appliedAt: new Date().toISOString(),
        },
      };
    });
  }

  function openModal(
    type:
      | "log"
      | "goal"
      | "phase"
      | "phase-delete"
      | "plan"
      | "plan-manager"
      | "plan-summary"
      | "progress"
      | "progress-edit"
      | "goal-history"
      | "motivation"
      | "daily-recommendation"
      | "day-summary"
      | "heart-compose"
      | "heart-detail"
      | "data-center",
    id: string | null = null,
  ) {
    setEditingId(id);
    setModal(type);
  }

  function openLog(
    date = todayIso(),
    id: string | null = null,
    goalId: string | null = null,
  ) {
    setNewLogDate(date);
    setNewLogGoalId(goalId);
    openModal("log", id);
  }

  function openRandomHeartTrace() {
    const traces = state.heartTraces || [];
    if (!traces.length) {
      openModal("heart-compose");
      return;
    }
    const favorites = traces.filter((trace) => trace.favorite);
    const pool = favorites.length ? favorites : traces;
    openModal("heart-detail", pool[Math.floor(Math.random() * pool.length)].id);
  }

  function openView(nextView: View) {
    if (nextView === "calendar") {
      const beijingToday = todayIso();
      setCalendarMonth(beijingToday.slice(0, 7));
      setSelectedDate(beijingToday);
    }
    setView(nextView);
  }

  if (!ready) return (
    <main className="app-shell">
      <section className="page-wrap backup-empty" role="status">
        <h1>{syncError || "正在读取你的计划"}</h1>
        {syncError && <>
          <button type="button" onClick={() => { setSyncError(""); setLoadAttempt((attempt) => attempt + 1); }}>重新连接</button>
          <UnsentDraftDownloads />
        </>}
      </section>
    </main>
  );

  return (
    <main className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setView("today")} aria-label="返回今日">
          <span className="brand-mark"><i /></span>
          <span>
            <b>博望之火</b>
            <small>向远处看，把今天点亮</small>
          </span>
        </button>

        <nav className="desktop-nav" aria-label="主要导航">
          {NAV.map((item) => (
            <button
              key={item.id}
              className={view === item.id ? "active" : ""}
              onClick={() => openView(item.id)}
            >
              <b>{item.label}</b>
              <span>{item.hint}</span>
            </button>
          ))}
        </nav>

        <div className="topbar-tools">
          <div className="plan-switcher">
            <span title={state.plan.name}>{state.plan.name}</span>
            <button
              className={state.planSummary ? "has-summary" : ""}
              onClick={() => openModal("plan-summary", activePlanSpace.id)}
              title={state.planSummary ? "查看总计划总结" : todayIso() > state.plan.end ? "为已结束的计划添加总结" : "添加总计划总结"}
            >
              总结
            </button>
            <button onClick={() => openModal("plan-manager")}>管理</button>
          </div>
          <button className="data-center-trigger" onClick={() => openModal("data-center")}>
            <span>数据与版本</span>
            <i>备份</i>
          </button>
        </div>
      </header>

      <div className="sync-line">
        <span className={`sync-dot ${syncState}`} />
        {syncState === "loading" && "正在读取你的计划"}
        {syncState === "saving" && "正在保存"}
        {syncState === "saved" && "已同步"}
        {syncState === "offline" && "保存已暂停，请查看下方提示"}
      </div>

      {aiIssue && (
        <AiServiceBanner
          issue={aiIssue}
          onDismiss={() => setAiIssue(null)}
        />
      )}

      {!state.goals.length && !state.phases.length && !state.logs.length && (
        <section className="empty-plan-guide">
          <div>
            <span>全新的总计划</span>
            <strong>“{state.plan.name}”还是一份空白档案</strong>
            <p>先创建一个目标，再设置阶段和开始记录。</p>
          </div>
          <button onClick={() => openModal("goal")}>创建目标</button>
          <button onClick={() => setView("planning")}>查看规划</button>
        </section>
      )}

      {newerRelease && !syncError && (
        <section className="sync-notice" aria-label="网站更新">
          <div role="status">
            <strong>新版已就绪</strong>
            <p>{updateHint || (canCheckForChanges ? "可载入新版并继续使用。" : "完成当前编辑并同步后即可更新。")}</p>
          </div>
          <button type="button" disabled={!canCheckForChanges} onClick={() => updatePage(newerRelease)}>更新页面</button>
        </section>
      )}
      {syncError && (
        <section className="sync-notice warning" role="alert">
          <div>
            <strong>{syncError}</strong>
            <p>{draftUnavailable ? "浏览器无法保留本地副本，请在关闭前下载本页数据。" : "本页修改仍可下载核对。"}</p>
          </div>
          <div className="sync-notice-actions">
            {!stateSync.current.isBlocked() && (
              <button type="button" disabled={syncState === "saving"} onClick={() => void persistPortfolio(currentPortfolio.current).catch(() => {})}>重试同步</button>
            )}
            {stateSync.current.isBlocked() && (
              <a href="/" target="_blank" rel="noopener">在新标签页打开最新版本</a>
            )}
            <button type="button" onClick={() => setModal("data-center")}>打开数据与版本中心</button>
          </div>
        </section>
      )}

      {!syncError && !showingDataCenter && (
        <UnsentDraftDownloads savedPortfolio={loadedPortfolio} recoveryNotice onOpen={() => setModal("local-copies")} />
      )}
      {draftUnavailable && !syncError && (
        <p role="status">浏览器无法保留本地副本，请等到显示“已同步”再关闭页面。</p>
      )}

      {view === "today" && (
        <TodayView
          key={`view:today:${portfolio.activePlanId}`}
          state={state}
          elapsed={elapsed}
          totalProgress={totalProgress}
          gap={gap}
          currentPhase={currentPhase}
          currentSubPhase={currentSubPhase}
          goalProgress={goalProgress}
          todayDuration={todayDuration}
          todayContribution={todayContribution}
          todayLogs={todayLogs}
          contributionForLog={contributionForLog}
          motivation={dailyMotivation}
          recommendation={todayRecommendation}
          onRefreshMotivation={refreshMotivation}
          onManageMotivations={() => openModal("motivation")}
          onAddLog={() => openLog()}
          onViewGoals={() => setView("goals")}
          onAdjustRecommendation={() => openModal("daily-recommendation")}
          onWriteHeartTrace={() => openModal("heart-compose")}
          onViewHeartTraces={() => setView("heart")}
        />
      )}

      {view === "calendar" && (
        <CalendarView
          key={`view:calendar:${portfolio.activePlanId}`}
          state={state}
          month={calendarMonth}
          selectedDate={selectedDate}
          onMonthChange={setCalendarMonth}
          onSelectDate={setSelectedDate}
          contributionForLog={contributionForLog}
          onAddLog={() => openLog(selectedDate > todayIso() ? todayIso() : selectedDate)}
          onEditLog={(id) => {
            const log = state.logs.find((item) => item.id === id);
            if (log?.kind === "adjustment") {
              openModal("progress-edit", id);
              return;
            }
            openLog(selectedDate, id);
          }}
          onDeleteLog={deleteLog}
          onSaveAssessment={saveDayAssessment}
          onOpenSummary={() => openModal("day-summary")}
          onOpenHeartTrace={(id) => openModal("heart-detail", id)}
          thresholds={activeDayScoreThresholds}
          thresholdsNeedRefresh={dayScoreThresholdsNeedRefresh}
          onRefreshThresholds={refreshDayScoreThresholds}
        />
      )}

      {view === "heart" && (
        <HeartTraceView
          key={`view:heart:${portfolio.activePlanId}`}
          traces={state.heartTraces || []}
          onAdd={() => openModal("heart-compose")}
          onOpen={(id) => openModal("heart-detail", id)}
          onRandom={openRandomHeartTrace}
        />
      )}

      {view === "timeline" && (
        <TimelineView
          key={`view:timeline:${portfolio.activePlanId}`}
          state={state}
          onAdd={() => openModal("phase")}
          onEdit={(id) => openModal("phase", id)}
          onDelete={(id) => openModal("phase-delete", id)}
          onSaveGoal={savePhaseGoal}
          onRemoveGoal={deletePhaseGoal}
        />
      )}

      {view === "goals" && (
        <GoalsView
          key={`view:goals:${portfolio.activePlanId}`}
          state={state}
          goalProgress={goalProgress}
          totalProgress={totalProgress}
          onAdd={() => openModal("goal")}
          onEdit={(id) => openModal("goal", id)}
          onDelete={deleteGoal}
          onNormalizeWeights={normalizeWeights}
          onCalibrate={(id) => openModal("progress", id)}
          onAddLog={(goalId) => openLog(todayIso(), null, goalId)}
          onHistory={(id) => openModal("goal-history", id)}
          onEditLegacyAdjustment={(id) => openModal("progress-edit", id)}
        />
      )}

      {view === "planning" && (
        <PlanningView
          key={`view:planning:${portfolio.activePlanId}`}
          state={state}
          workspace={planningWorkspace}
          goalProgress={goalProgress}
          sharedContext={sharedPlanContext}
          onWorkspaceChange={updatePlanningWorkspace}
          onApply={applyPlanningDraft}
          onViewGoals={() => setView("goals")}
          onAiIssue={setAiIssue}
          onRemember={rememberAiMessages}
        />
      )}

      {pendingDelete && (() => {
        const goal = state.goals.find((item) => item.id === pendingDelete.id);
        const log = state.logs.find((item) => item.id === pendingDelete.id);
        const count = state.logs.filter((item) => item.goalId === pendingDelete.id).length;
        return <ModalShell title={pendingDelete.kind === "goal" ? "确认删除目标" : "确认删除记录"} eyebrow="删除影响" onClose={() => setPendingDelete(null)} className="delete-review-modal">
          <div className="delete-review-content">
            <h3>{pendingDelete.kind === "goal" ? goal?.name : `${log?.date} · ${state.goals.find((item) => item.id === log?.goalId)?.name || "记录"}`}</h3>
            <p>{pendingDelete.kind === "goal" ? `将删除这项目标及其 ${count} 条历史记录，总计划进度也会重新汇总。` : "将删除这一条记录，对应日期、目标与阶段的汇总将重新计算。"}</p>
            <p>确认后无法在页面撤销；如需保留恢复点，请先到“数据与版本”创建完整备份。</p>
            <footer><button onClick={() => setPendingDelete(null)}>保留</button><button className="danger" onClick={() => {
              if (pendingDelete.kind === "goal") confirmDeleteGoal(pendingDelete.id);
              else confirmDeleteLog(pendingDelete.id);
              setPendingDelete(null);
            }}>确认删除</button></footer>
          </div>
        </ModalShell>;
      })()}

      <nav className="mobile-nav" aria-label="移动端导航">
        {NAV.map((item) => (
          <button
            key={item.id}
            className={view === item.id ? "active" : ""}
            onClick={() => openView(item.id)}
          >
            <span>
              {item.id === "today"
                ? "◉"
                : item.id === "calendar"
                  ? "▦"
                  : item.id === "heart"
                    ? "✧"
                  : item.id === "timeline"
                    ? "━"
                    : item.id === "goals"
                      ? "◎"
                      : "✦"}
            </span>
            {item.label}
          </button>
        ))}
      </nav>

      {modal === "log" && (
        <LogModal
          goals={state.goals}
          plan={state.plan}
          logs={state.logs}
          sharedContext={sharedPlanContext}
          initial={editingId ? state.logs.find((log) => log.id === editingId) : undefined}
          defaultDate={newLogDate}
          defaultGoalId={newLogGoalId}
          onClose={() => setModal(null)}
          onSave={(log) => {
            saveLog(log);
            setModal(null);
          }}
          onAiIssue={setAiIssue}
          onRemember={rememberAiMessages}
        />
      )}

      {modal === "goal" && (
        <GoalModal
          initial={editingId ? state.goals.find((goal) => goal.id === editingId) : undefined}
          goalCount={state.goals.length}
          onClose={() => setModal(null)}
          onSave={(goal) => {
            saveGoal(goal);
            setModal(null);
          }}
        />
      )}

      {modal === "progress" && editingId && (
        <ProgressModal
          goal={state.goals.find((goal) => goal.id === editingId)}
          currentProgress={goalProgress[editingId] || 0}
          logs={state.logs}
          onClose={() => setModal(null)}
          onSave={(date, progress, note) => {
            calibrateGoalProgress(editingId, date, progress, note);
            setModal(null);
          }}
        />
      )}

      {modal === "progress-edit" && editingId && (
        <AdjustmentEditModal
          initial={state.logs.find((log) => log.id === editingId)}
          goals={state.goals}
          logs={state.logs}
          onClose={() => setModal(null)}
          onSave={(log) => {
            saveLog(log);
            setSelectedDate(log.date);
            setCalendarMonth(log.date.slice(0, 7));
            setModal(null);
          }}
        />
      )}

      {modal === "goal-history" && editingId && (
        <GoalHistoryModal
          goal={state.goals.find((goal) => goal.id === editingId)}
          state={state}
          currentProgress={goalProgress[editingId] || 0}
          onClose={() => setModal(null)}
        />
      )}

      {modal === "phase" && (
        <PhaseModal
          plan={state.plan}
          phases={state.phases}
          goals={state.goals}
          initial={editingId ? state.phases.find((phase) => phase.id === editingId) : undefined}
          onClose={() => setModal(null)}
          onSave={(phase) => {
            savePhase(phase);
            setModal(null);
          }}
          onDelete={
            editingId
              ? () => openModal("phase-delete", editingId)
              : undefined
          }
        />
      )}

      {modal === "phase-delete" && editingId && (
        <PhaseDeleteModal
          phase={state.phases.find((phase) => phase.id === editingId)}
          childCount={
            state.phases.filter((phase) => phase.parentId === editingId).length
          }
          onClose={() => setModal(null)}
          onConfirm={() => {
            deletePhase(editingId);
            setModal(null);
          }}
        />
      )}

      {modal === "plan" && (
        <PlanModal
          initial={state.plan}
          onClose={() => setModal(null)}
          onSave={(plan) => {
            updatePlan(plan);
            setModal(null);
          }}
        />
      )}

      {modal === "plan-manager" && (
        <PlanManagerModal
          portfolio={portfolio}
          onClose={() => setModal(null)}
          onSwitch={switchPlanSpace}
          onCreate={createPlanSpace}
          onEdit={editPlanSpace}
          onToggleArchive={togglePlanSpaceArchive}
          onDelete={deletePlanSpace}
          onOpenSummary={(id) => openModal("plan-summary", id)}
        />
      )}

      {modal === "plan-summary" && editingId && (
        <PlanSummaryModal
          key={`dialog:summary:${editingId}`}
          planSpace={portfolio.plans.find((item) => item.id === editingId)}
          onClose={() => setModal(null)}
          onSave={(document) => updatePlanSummary(editingId, document)}
          onClear={() => updatePlanSummary(editingId)}
        />
      )}

      {modal === "motivation" && (
        <MotivationLibraryModal
          library={motivationLibrary}
          onClose={() => setModal(null)}
          onChange={saveMotivationLibrary}
        />
      )}

      {modal === "daily-recommendation" && (
        <DailyRecommendationModal
          initial={todayRecommendation}
          sharedContext={sharedPlanContext}
          onClose={() => setModal(null)}
          onSave={(recommendation) => {
            saveDailyRecommendation(recommendation);
            setModal(null);
          }}
          onAiIssue={setAiIssue}
          onRemember={rememberAiMessages}
        />
      )}

      {modal === "day-summary" && (
        <DaySummaryModal
          key={`dialog:day-summary:${selectedDate}`}
          date={selectedDate}
          initial={state.dayAssessments?.[selectedDate]?.note || ""}
          onClose={() => setModal(null)}
          onSave={(note) => {
            saveDaySummary(selectedDate, note);
            setModal(null);
          }}
        />
      )}

      {modal === "heart-compose" && (
        <HeartTraceComposer
          initial={
            editingId
              ? (state.heartTraces || []).find((trace) => trace.id === editingId)
              : undefined
          }
          onClose={() => setModal(null)}
          onSave={(trace) => {
            saveHeartTrace(trace);
            setModal(null);
          }}
        />
      )}

      {modal === "heart-detail" && editingId && (
        <HeartTraceDetailModal
          key={`dialog:heart-detail:${editingId}`}
          trace={(state.heartTraces || []).find((item) => item.id === editingId)}
          traces={state.heartTraces || []}
          onClose={() => setModal(null)}
          onEdit={() => setModal("heart-compose")}
          onToggleFavorite={() => toggleHeartTraceFavorite(editingId)}
          onDelete={() => {
            deleteHeartTrace(editingId);
            setModal(null);
          }}
          onNavigate={setEditingId}
        />
      )}

      {showingDataCenter && (
        <DataCenterModal
          focusLocalCopies={modal === "local-copies"}
          state={state}
          portfolio={portfolio}
          syncState={syncState}
          persistPortfolio={persistPortfolio}
          getCurrentPortfolio={() => currentPortfolio.current}
          loadedPortfolio={loadedPortfolio}
          onClose={() => setModal(null)}
          onApplyPortfolio={(nextPortfolio, revision, previous) => {
            if (currentPortfolio.current !== previous) {
              stateSync.current.block();
              setSyncError("本地数据已更新，本页另有未同步修改。请先下载本页数据副本。");
              setSyncState("offline");
              throw new Error("本地数据已更新，本页另有未同步修改。");
            }
            const upgraded = upgradeStoredPortfolio(nextPortfolio);
            stateSync.current.initialize(upgraded, revision);
            applySavedPortfolio(upgraded);
            setLoadedPortfolio(upgraded);
            setSyncError("");
            setSyncState("saved");
          }}
        />
      )}
    </main>
  );
}



function TodayView({
  state,
  elapsed,
  totalProgress,
  gap,
  currentPhase,
  currentSubPhase,
  goalProgress,
  todayDuration,
  todayContribution,
  todayLogs,
  contributionForLog,
  motivation,
  recommendation,
  onRefreshMotivation,
  onManageMotivations,
  onAddLog,
  onViewGoals,
  onAdjustRecommendation,
  onWriteHeartTrace,
  onViewHeartTraces,
}: {
  state: AppState;
  elapsed: number;
  totalProgress: number;
  gap: number;
  currentPhase?: Phase;
  currentSubPhase?: Phase;
  goalProgress: Record<string, number>;
  todayDuration: number;
  todayContribution: number;
  todayLogs: DailyLog[];
  contributionForLog: (log: DailyLog) => number;
  motivation: MotivationItem | null;
  recommendation: DailyRecommendation;
  onRefreshMotivation: () => void;
  onManageMotivations: () => void;
  onAddLog: () => void;
  onViewGoals: () => void;
  onAdjustRecommendation: () => void;
  onWriteHeartTrace: () => void;
  onViewHeartTraces: () => void;
}) {
  const remainingDays =
    todayIso() < state.plan.start
      ? daysBetween(state.plan.start, state.plan.end)
      : todayIso() <= state.plan.end
        ? daysBetween(todayIso(), state.plan.end)
        : 0;
  const mostBehind = [...state.goals].sort(
    (a, b) => (goalProgress[a.id] || 0) - (goalProgress[b.id] || 0),
  )[0];
  const todayAdjustmentCount = todayLogs.filter(
    (log) => log.kind === "adjustment",
  ).length;
  const todayWorkCount = todayLogs.length - todayAdjustmentCount;
  const todayHeartTraces = (state.heartTraces || []).filter(
    (trace) => trace.date === todayIso(),
  );

  return (
    <div className="page-wrap">
      <section className="hero-panel">
        <div className="hero-copy">
          <div className="eyebrow">
            <span className="live-pulse" />
            当前阶段
            <i>{formatDate(todayIso(), true)}</i>
          </div>
          <h1>{currentPhase?.name || "尚未进入计划阶段"}</h1>
          <p className="phase-goal">
            {currentSubPhase && <b>{currentSubPhase.name} · </b>}
            {currentSubPhase?.goal || currentPhase?.goal || state.plan.description}
          </p>

          <div className="dual-progress">
            <div>
              <label>
                <span title="按北京时间完整过去的计划日计算">
                  时间已行 <small>北京时间 · 完整天数</small>
                </span>
                <b>{elapsed}%</b>
              </label>
              <ProgressBar value={elapsed} tone="ink" />
            </div>
            <div>
              <label>
                <span>目标已进</span>
                <b>{totalProgress}%</b>
              </label>
              <ProgressBar value={totalProgress} tone="ember" />
            </div>
          </div>

          <div className="hero-actions">
            <button className="primary-action" onClick={onAddLog}>
              <span>＋</span> 记录今日成果
            </button>
            <button className="text-action" onClick={onViewGoals}>
              查看各项目标 →
            </button>
          </div>
        </div>

        <div className="progress-orbit">
          <div
            className="orbit-ring"
            style={{
              background: `conic-gradient(var(--ember) ${totalProgress * 3.6}deg, var(--paper-deep) 0deg)`,
            }}
          >
            <div>
              <small>总目标进度</small>
              <strong>{totalProgress}<sup>%</sup></strong>
              <span className={gap < -5 ? "behind" : "steady"}>
                {gap >= 0 ? `领先时间 ${Math.abs(gap)}%` : `落后时间 ${Math.abs(gap)}%`}
              </span>
            </div>
          </div>
          <p>
            计划内可用 <b>{remainingDays}</b> 天（含今天）
          </p>
        </div>
      </section>

      <section className="today-strip">
        <div className="today-investment-summary">
          <small>今日投入</small>
          <strong>{Math.floor(todayDuration / 60)}<i>时</i>{todayDuration % 60}<i>分</i></strong>
        </div>
        <div>
          <small>今日贡献</small>
          <strong>{signedPercent(todayContribution)}</strong>
        </div>
        <div className="today-statement">
          <small>今日判断</small>
          <p>
            {todayWorkCount > 0
              ? `留下了 ${todayWorkCount} 条可确认成果${todayAdjustmentCount ? `，并完成 ${todayAdjustmentCount} 次进度校准` : ""}。`
              : todayAdjustmentCount > 0
                ? `完成了 ${todayAdjustmentCount} 次进度校准，累计进度已经有了明确日期依据。`
                : "今天还没有记录。先完成一个足够小、能够确认的动作。"}
          </p>
        </div>
        {todayLogs.length > 0 && (
          <div className="today-investment-details">
            <header>
              <small>今日投入明细</small>
              <span>{todayLogs.length} 条记录</span>
            </header>
            <div className="today-investment-list">
              {todayLogs.map((log) => {
                const goal = state.goals.find((item) => item.id === log.goalId);
                return (
                  <article key={log.id}>
                    <i
                      aria-hidden="true"
                      style={{ background: goal ? displayGoalColor(goal.color) : undefined }}
                    />
                    <div>
                      <b>{goal?.name || "未找到所属目标"}</b>
                      {log.content && <p>{log.content}</p>}
                    </div>
                    <span className="today-investment-duration">
                      {log.kind === "adjustment" ? "进度校准" : formatDuration(log.duration)}
                    </span>
                    <strong>{signedPercent(contributionForLog(log))}</strong>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <section className="daily-recommendation-card">
        <header>
          <div>
            <span className="card-kicker">今日推荐做什么</span>
            <h2>把按期完成换算成今天的动作</h2>
          </div>
          <div className="daily-recommendation-actions">
            <small>
              {recommendation.source === "ai"
                ? "AI 已结合共享计划记忆"
                : recommendation.source === "manual"
                  ? "你已手动调整"
                  : "按剩余任务与天数计算"}
            </small>
            <button onClick={onAdjustRecommendation}>调整推荐</button>
          </div>
        </header>
        <div className="daily-recommendation-body">
          <ol>
            {recommendation.content
              .split("\n")
              .map((item) =>
                item.replace(/^(?:[-•]\s*|\d+[.、]\s*)/, "").trim(),
              )
              .filter(Boolean)
              .map((item, index) => (
                <li key={`${index}-${item}`}>{item}</li>
              ))}
          </ol>
          <aside>
            <b>参谋提示</b>
            <p>{recommendation.advisor}</p>
          </aside>
        </div>
      </section>

      <section className="today-heart-entry">
        <div className="today-heart-symbol" aria-hidden="true">✦</div>
        <div>
          <span>写给今天的自己</span>
          <h2>
            {todayHeartTraces.length
              ? `今天已经留下 ${todayHeartTraces.length} 篇心迹`
              : "把此刻的想法，留给未来的自己"}
          </h2>
          <p>
            可以只写一句话，也可以加入照片；这些内容不会参与任务进度和每日评分。
          </p>
        </div>
        <div className="today-heart-actions">
          <button onClick={onViewHeartTraces}>查看心迹墙</button>
          <button className="primary-action" onClick={onWriteHeartTrace}>
            {todayHeartTraces.length ? "再写一篇" : "写下一篇"}
          </button>
        </div>
      </section>

      <div className="content-grid">
        <section className="section-block goals-snapshot">
          <div className="section-heading">
            <div>
              <span>目标坐标</span>
              <h2>各项目标进度</h2>
            </div>
            <button onClick={onViewGoals}>全部目标</button>
          </div>

          <div className="goal-list">
            {state.goals.map((goal) => {
              const progress = round(goalProgress[goal.id] || 0);
              const snapshot = goalProgressSnapshot(goal, state.logs);
              return (
                <article className="goal-row" key={goal.id}>
                  <span className="goal-color" style={{ background: displayGoalColor(goal.color) }} />
                  <div className="goal-main">
                    <header>
                      <div>
                        <h3>{goal.name}</h3>
                        <p>
                          权重 {goal.weight}% · 难度：{scoreLabel("difficulty", goal.difficulty)}（{goal.difficulty}/5）
                        </p>
                      </div>
                      <strong>{progress}%</strong>
                    </header>
                    <ProgressBar value={progress} tone={["#477b70", "#23a890"].includes(goal.color.toLowerCase()) ? "sage" : "ember"} subtle />
                    <footer>
                      <span>
                        {goalMeasurementMode(goal) === "quantity"
                          ? `有效完成 ${roundGoalAmount(goal, snapshot.effectiveAmount)} / ${goal.target} ${goal.unit}`
                          : `当前确认 ${progress}%`}
                      </span>
                      <b>总计划贡献 {round(progress * goal.weight / 100)}%</b>
                    </footer>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <aside className="right-column">
          <section className="counsel-card">
            <span className="card-kicker">进度建议</span>
            <h2>{gap < -5 ? "不必追赶全部，只需先补一处缺口。" : "节奏稳定，继续确认真实成果。"}</h2>
            <p>
              {mostBehind
                ? `${mostBehind.name} 当前进度最低。下一次安排时，优先给它一个可以在 30—60 分钟内完成的动作。`
                : "先创建一个目标，再开始记录每天的成果。"}
            </p>
            <div className="counsel-rule" />
            <small>根据当前时间、任务进度与近期开工情况生成</small>
          </section>

          <section className={`quote-card ${motivation?.kind === "事迹" ? "story" : ""}`}>
            <header>
              <div>
                <span>
                  今日激励
                  {motivation
                    ? ` · ${motivation.kind === "事迹" ? "人物札记" : motivation.kind}`
                    : ""}
                </span>
                <time>{formatFullDate(todayIso())}</time>
              </div>
              <div className="quote-card-actions">
                <button onClick={onManageMotivations}>
                  管理内容
                </button>
                <button
                  onClick={onRefreshMotivation}
                  aria-label="刷新今日激励"
                  disabled={!motivation}
                >
                  ↻ 换一句
                </button>
              </div>
            </header>
            {motivation ? (
              <>
                <blockquote>{motivation.text}</blockquote>
                <footer>
                  <b>{motivation.source || "由我写下"}</b>
                </footer>
              </>
            ) : (
              <div className="quote-empty">
                <strong>这里还没有激励内容</strong>
                <p>添加一句想对自己说的话、一段名言或一则值得反复阅读的人物札记。</p>
                <button onClick={onManageMotivations}>添加第一条</button>
              </div>
            )}
          </section>

        </aside>
      </div>
    </div>
  );
}

function CalendarView({
  state,
  month,
  selectedDate,
  onMonthChange,
  onSelectDate,
  contributionForLog,
  onAddLog,
  onEditLog,
  onDeleteLog,
  onSaveAssessment,
  onOpenSummary,
  onOpenHeartTrace,
  thresholds,
  thresholdsNeedRefresh,
  onRefreshThresholds,
}: {
  state: AppState;
  month: string;
  selectedDate: string;
  onMonthChange: (value: string) => void;
  onSelectDate: (value: string) => void;
  contributionForLog: (log: DailyLog) => number;
  onAddLog: () => void;
  onEditLog: (id: string) => void;
  onDeleteLog: (id: string) => void;
  onSaveAssessment: (date: string, assessment: DayAssessment) => void;
  onOpenSummary: () => void;
  onOpenHeartTrace: (id: string) => void;
  thresholds: DayScoreThresholds;
  thresholdsNeedRefresh: boolean;
  onRefreshThresholds: () => void;
}) {
  const [year, monthNumber] = month.split("-").map(Number);
  const calendarGridRef = useRef<HTMLDivElement>(null);
  const firstDay = new Date(Date.UTC(year, monthNumber - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const offset = (firstDay.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array(offset).fill(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${month}-${String(day).padStart(2, "0")}`);
  }
  while (cells.length % 7) cells.push(null);
  const periodDates = new Set(calendarPeriodIndices(cells, state.plan.start, state.plan.end)
    .map((index: number) => cells[index]));

  const selectedLogs = state.logs.filter((log) => log.date === selectedDate);
  const selectedAssessment = state.dayAssessments?.[selectedDate];
  const selectedSummary = selectedAssessment?.note?.trim() || "";
  const monthLogs = state.logs.filter((log) => log.date.startsWith(month));
  const monthMinutes = monthLogs.reduce((sum, log) => sum + log.duration, 0);
  const monthContribution = round(
    monthLogs.reduce((sum, log) => sum + contributionForLog(log), 0),
  );
  const scoreOptions = dayScoreOptions(thresholds);
  const currentPlanDays = daysBetween(state.plan.start, state.plan.end);
  const currentPlanDailyAverage = round(100 / currentPlanDays, 4);
  const hasSavedThresholds = validDayScoreThresholds(state.dayScoreThresholds);

  function shiftMonth(delta: number) {
    const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
    onMonthChange(
      `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
    );
  }

  return (
    <div className="page-wrap view-page">
      <div className="view-title">
        <div>
          <span>每日投入与进度</span>
          <h1>学习日历</h1>
          <p>查看每天的学习时长、进度贡献和记录内容。</p>
        </div>
        <button className="primary-action" onClick={onAddLog}>
          {selectedDate < todayIso() ? "＋ 补记这一天" : "＋ 记录今天"}
        </button>
      </div>

      <div className="calendar-layout">
        <section className="calendar-card">
          <header className="calendar-toolbar">
            <button onClick={() => shiftMonth(-1)} aria-label="上个月">←</button>
            <h2>{year}年 {monthNumber}月</h2>
            <button onClick={() => shiftMonth(1)} aria-label="下个月">→</button>
          </header>

          <div className="calendar-summary">
            <span>本月投入 <b>{round(monthMinutes / 60)} 小时</b></span>
            <span>总计划贡献 <b>{signedPercent(monthContribution)}</b></span>
            <span>留下记录 <b>{monthLogs.length} 条</b></span>
          </div>

          <div className="day-score-legend" aria-label="过往日期总评图例">
            <b>过去日迹</b>
            {scoreOptions.map((score) => (
              <span
                key={score.level}
                data-short={score.short}
                data-range={score.mobileRange}
              >
                <i className={`score-${score.level}`} />
                <span>{score.name}</span>
                <small>{score.contributionRange}</small>
              </span>
            ))}
          </div>

          <div className="weekday-row">
            {["一", "二", "三", "四", "五", "六", "日"].map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>

          <div className="calendar-grid" ref={calendarGridRef}>
            {cells.map((date, index) => {
              if (!date) return <div className="day-cell empty" key={`empty-${index}`} />;
              const logs = state.logs.filter((log) => log.date === date);
              const heartTraces = (state.heartTraces || []).filter(
                (trace) => trace.date === date,
              );
              const minutes = logs.reduce((sum, log) => sum + log.duration, 0);
              const rawContribution = logs.reduce(
                (sum, log) => sum + contributionForLog(log),
                0,
              );
              const contribution = round(rawContribution);
              const isPast = date < todayIso();
              const automaticLevel = automaticDayScore(
                rawContribution,
                thresholds,
              );
              const storedAssessment = state.dayAssessments?.[date];
              const effectiveLevel = storedAssessment?.manual
                ? storedAssessment.level
                : automaticLevel;
              const scoreName = scoreOptions[effectiveLevel - 1].name;
              const timeLabel =
                minutes > 0
                  ? minutes >= 60
                    ? `${round(minutes / 60)} 小时`
                    : `${minutes} 分钟`
                  : logs.some((log) => log.kind === "adjustment")
                    ? "进度校准"
                    : "0 分钟";
              const shortTimeLabel =
                minutes > 0
                  ? minutes >= 60
                    ? `${round(minutes / 60)}h`
                    : `${minutes}m`
                  : "校准";
              return (
                <button
                  key={date}
                  className={`day-cell ${isPast ? `is-past score-${effectiveLevel}` : ""} ${selectedDate === date ? "selected" : ""} ${todayIso() === date ? "today" : ""}`}
                  onClick={() => onSelectDate(date)}
                  aria-label={`${formatDate(date, true)}${periodDates.has(date) ? "，总计划周期内" : ""}${isPast ? `，总评：${scoreName}` : ""}${logs.length ? `，${timeLabel}，总计划贡献${contribution}%` : ""}`}
                >
                  <span>{Number(date.slice(-2))}</span>
                  {isPast && <em className="day-scribble" aria-hidden="true" />}
                  {storedAssessment?.manual && <em className="manual-score">自评</em>}
                  {heartTraces.length > 0 && (
                    <em className="heart-trace-mark" aria-label={`${heartTraces.length} 篇心迹`}>
                      ✦
                    </em>
                  )}
                  {logs.length > 0 && (
                    <div>
                      <b data-short={shortTimeLabel}>
                        <span>{timeLabel}</span>
                      </b>
                      <i title={signedPercent(contribution)}>{signedPercent(contribution)}</i>
                    </div>
                  )}
                </button>
              );
            })}
            <CalendarPeriodContour gridRef={calendarGridRef} cells={cells}
              start={state.plan.start} end={state.plan.end} />
          </div>

          <section
            className={`day-threshold-sync calendar-threshold-footer ${thresholdsNeedRefresh ? "needs-refresh" : ""}`}
            aria-label="日迹评分阈值"
          >
            <div>
              <span>日迹评分基准</span>
              <strong>
                第 4 档从 {formatContributionThreshold(thresholds.dailyAverage)}% 开始
              </strong>
              <p>
                当前按 {thresholds.totalDays} 天计划计算：100% ÷ {thresholds.totalDays} 天
                ＝每日 {formatContributionThreshold(thresholds.dailyAverage)}%。达到它，代表当天处于按期完成的平均水平。
              </p>
              {thresholdsNeedRefresh && (
                <small>
                  {hasSavedThresholds
                    ? `总计划日期已改变。当前计划为 ${currentPlanDays} 天，同步后第 4 档将从 ${formatContributionThreshold(currentPlanDailyAverage)}% 开始。`
                    : "这组阈值是根据当前总计划生成的预览，请确认同步后保存为正式评分标准。"}
                </small>
              )}
            </div>
            <button type="button" onClick={onRefreshThresholds}>
              ↻ {thresholdsNeedRefresh ? "同步计划阈值" : "重新计算阈值"}
            </button>
          </section>
        </section>

        <aside className="day-detail">
          <div className="day-detail-head">
            <span>{formatDate(selectedDate, true)}</span>
            <h2>{selectedDate === todayIso() ? "今天" : "这一天"}</h2>
          </div>
          {selectedDate < todayIso() ? (
            <DayAssessmentEditor
              key={selectedDate}
              date={selectedDate}
              automaticLevel={automaticDayScore(
                selectedLogs.reduce(
                  (sum, log) => sum + contributionForLog(log),
                  0,
                ),
                thresholds,
              )}
              scoreOptions={scoreOptions}
              assessment={selectedAssessment}
              onSave={onSaveAssessment}
            />
          ) : selectedDate === todayIso() ? (
            <div className="day-rating-pending">
              <span>今日尚在进行</span>
              <p>今天结束后，系统会根据总计划贡献自动生成日迹总评。</p>
            </div>
          ) : null}
          {(state.heartTraces || []).some((trace) => trace.date === selectedDate) && (
            <section className="calendar-heart-traces">
              <header>
                <span>这一天的心迹</span>
                <small>
                  {(state.heartTraces || []).filter((trace) => trace.date === selectedDate).length} 篇
                </small>
              </header>
              {(state.heartTraces || [])
                .filter((trace) => trace.date === selectedDate)
                .map((trace) => (
                  <button key={trace.id} onClick={() => onOpenHeartTrace(trace.id)}>
                    <span>
                      <b>{trace.title || (trace.body ? trace.body.slice(0, 18) : "这一天的影像")}</b>
                      <small>
                        {trace.body ? trace.body.slice(0, 42) : `${trace.images.length} 张图片`}
                      </small>
                    </span>
                    <i>{trace.images.length ? `${trace.images.length} 图` : "文字"} →</i>
                  </button>
                ))}
            </section>
          )}
          {selectedLogs.length ? (
            <div className="day-log-stack">
              {selectedLogs.map((log) => {
                const goal = state.goals.find((item) => item.id === log.goalId);
                return (
                  <article key={log.id}>
                    <header>
                      <span style={{ background: goal ? displayGoalColor(goal.color) : undefined }} />
                      <div>
                        <b>{goal?.name}</b>
                        <small>
                          {log.kind === "adjustment"
                            ? goal && isLegacyQuantityAdjustment(log, goal)
                              ? `旧百分比校准 · ${signedPercent(log.confirmed)} · 当前折算约 ${roundGoalAmount(goal, quantityAmountForLog(log, goal))} ${goal.unit}，待确认`
                              : goal && log.adjustmentMode === "quantity"
                                ? `数量校准 · ${quantityAmountForLog(log, goal) > 0 ? "+" : ""}${roundGoalAmount(goal, quantityAmountForLog(log, goal))} ${goal.unit} · ${signedPercent(progressPercentForLog(log, goal))}`
                                : `进度校准 · 累计调整 ${signedPercent(log.confirmed)}`
                            : `${log.duration} 分钟 · 任务推进 ${signedPercent(progressPercentForLog(log, state.goals))}`}
                        </small>
                      </div>
                      <strong>{signedPercent(contributionForLog(log))}</strong>
                    </header>
                    {log.content && <p>{log.content}</p>}
                    {log.reflection && <blockquote>{log.reflection}</blockquote>}
                    <div className="day-log-actions">
                      <button onClick={() => onEditLog(log.id)}>
                        {log.kind === "adjustment" ? "修改校准" : "修改记录"}
                      </button>
                      <button className="danger-link" onClick={() => onDeleteLog(log.id)}>
                        删除记录
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : selectedDate > todayIso() ? (
            <div className="empty-day">
              <span>○</span>
              <p>这一天还没有到来。</p>
              <button onClick={() => onSelectDate(todayIso())}>返回今天</button>
            </div>
          ) : (
            <div className="empty-day">
              <span>○</span>
              <p>这一天还没有留下记录。</p>
              <button onClick={onAddLog}>
                {selectedDate === todayIso() ? "记录一次推进" : "补记一次推进"}
              </button>
            </div>
          )}
          {selectedSummary ? (
            <article className="day-summary-record" aria-label="当天总结">
              <header>
                <div>
                  <span>当天总结</span>
                  <small>与这一天共同保存</small>
                </div>
                {selectedDate <= todayIso() && (
                  <button
                    type="button"
                    onClick={onOpenSummary}
                  >
                    修改总结
                  </button>
                )}
              </header>
              <p>{selectedSummary}</p>
            </article>
          ) : selectedDate <= todayIso() ? (
            <button
              type="button"
              className="day-summary-entry"
              onClick={onOpenSummary}
            >
              <span>当天总结</span>
              <strong>写当天总结</strong>
              <small>留下一段只属于这一天的复盘。</small>
            </button>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function DayAssessmentEditor({
  date,
  automaticLevel,
  assessment,
  scoreOptions,
  onSave,
}: {
  date: string;
  automaticLevel: DayScore;
  assessment?: DayAssessment;
  scoreOptions: DayScoreOption[];
  onSave: (date: string, assessment: DayAssessment) => void;
}) {
  const [level, setLevel] = useState<DayScore>(
    assessment?.manual ? assessment.level : automaticLevel,
  );
  const [manual, setManual] = useState(Boolean(assessment?.manual));
  const [saved, setSaved] = useState(false);
  const [changed, setChanged] = useState(false);
  const effectiveLevel = manual ? level : automaticLevel;
  const active = scoreOptions[effectiveLevel - 1];

  function saveAssessment(nextManual = manual) {
    onSave(date, {
      level: nextManual ? level : automaticLevel,
      note: assessment?.note || "",
      manual: nextManual,
      updatedAt: new Date().toISOString(),
    });
    setSaved(true);
    setChanged(false);
  }

  function useAutomaticAssessment() {
    setManual(false);
    saveAssessment(false);
  }

  return (
    <section className="day-assessment" data-update-pending={changed ? "" : undefined}>
      <header>
        <div>
          <span>当日总评</span>
          <strong className={`score-${effectiveLevel}`}>{active.name}</strong>
        </div>
        <small>{manual ? "你的评价" : "系统自动评价"}</small>
      </header>
      <p>
        {active.description}。这一档对应总计划贡献
        <b>{active.contributionRange}</b>，你也可以选择更符合实际的一档。
      </p>
      <div className="day-score-picker" role="radiogroup" aria-label="修改当日总评">
        {scoreOptions.map((score) => (
          <button
            type="button"
            role="radio"
            aria-checked={effectiveLevel === score.level}
            className={`score-${score.level} ${effectiveLevel === score.level ? "active" : ""}`}
            key={score.level}
            onClick={() => {
              setLevel(score.level);
              setManual(true);
              setSaved(false);
              setChanged(true);
            }}
            title={`${score.name}：总计划贡献 ${score.contributionRange}`}
          >
            <i />
            <span>{score.level}</span>
            <small>{score.contributionRange}</small>
          </button>
        ))}
      </div>
      <p className="day-assessment-mode-note">
        {manual
          ? "当前采用你的评价。保存评价不会改动当天总结。"
          : "当前采用系统评价。当天总结由下方的独立入口保存。"}
      </p>
      <footer>
        {manual && (
          <button type="button" onClick={useAutomaticAssessment}>改用系统评价</button>
        )}
        <button
          type="button"
          className="save-day-score"
          onClick={() => saveAssessment()}
        >
          {saved ? "已保存" : "保存评价"}
        </button>
      </footer>
    </section>
  );
}

function DaySummaryModal({
  date,
  initial,
  onClose,
  onSave,
}: {
  date: string;
  initial: string;
  onClose: () => void;
  onSave: (note: string) => void;
}) {
  const [note, setNote] = useState(initial);
  const trimmed = note.trim();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!trimmed) return;
    onSave(trimmed);
  }

  return (
    <ModalShell
      eyebrow="每日复盘"
      title={initial.trim() ? "修改当天总结" : "写下当天总结"}
      onClose={onClose}
      className="day-summary-modal"
    >
      <form className="modal-form day-summary-form" onSubmit={submit}>
        <div className="day-summary-modal-date">
          <span>日期</span>
          <strong>{formatDate(date, true)}</strong>
        </div>
        <label className="day-summary-field">
          <span>当天总结</span>
          <textarea
            autoFocus
            rows={8}
            maxLength={6000}
            value={note}
            placeholder="写下这一天发生了什么、你如何看待它，或者想留给之后的自己什么。"
            onChange={(event) => setNote(event.target.value)}
          />
          <small>{note.length} / 6000</small>
        </label>
        <footer className="modal-footer">
          <button type="button" onClick={onClose}>取消</button>
          <button type="submit" className="primary-action" disabled={!trimmed}>
            保存总结
          </button>
        </footer>
      </form>
    </ModalShell>
  );
}

const HEART_IMAGE_RENDER_REVISION = 2;

function heartImageUrl(image: HeartTraceImage, attempt = 0) {
  return `/api/heart-images?key=${encodeURIComponent(image.key)}&rev=${HEART_IMAGE_RENDER_REVISION}&retry=${attempt}`;
}

function HeartImageAsset({
  image,
  alt,
  loading = "lazy",
  onClick,
}: {
  image: HeartTraceImage;
  alt: string;
  loading?: "eager" | "lazy";
  onClick?: (event: React.MouseEvent<HTMLImageElement>) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setAttempt(0);
    setFailed(false);
  }, [image.key]);

  if (failed) {
    return (
      <span className="heart-image-fallback" role="status">
        <b>照片暂时未加载</b>
        <small>照片记录仍已保留，稍后刷新页面即可再次尝试。</small>
      </span>
    );
  }

  return (
    <img
      src={heartImageUrl(image, attempt)}
      alt={alt}
      loading={loading}
      decoding="async"
      onClick={onClick}
      onError={() => {
        if (attempt === 0) setAttempt(1);
        else setFailed(true);
      }}
    />
  );
}

function heartMonthLabel(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  return `${year}年${monthNumber}月`;
}

function HeartTraceView({
  traces,
  onAdd,
  onOpen,
  onRandom,
}: {
  traces: HeartTrace[];
  onAdd: () => void;
  onOpen: (id: string) => void;
  onRandom: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "favorite" | "images">("all");
  const sorted = [...traces].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
  const visible = sorted.filter((trace) =>
    filter === "favorite"
      ? trace.favorite
      : filter === "images"
        ? trace.images.length > 0
        : true,
  );
  const grouped = visible.reduce<Record<string, HeartTrace[]>>((result, trace) => {
    const month = trace.date.slice(0, 7);
    result[month] = [...(result[month] || []), trace];
    return result;
  }, {});
  const firstDate = [...traces].sort((a, b) => a.date.localeCompare(b.date))[0]?.date;
  const spanDays = firstDate ? daysBetween(firstDate, todayIso()) : 0;

  return (
    <div className="page-wrap view-page heart-page">
      <div className="view-title heart-view-title">
        <div>
          <span>写给自己的话</span>
          <h1>心迹</h1>
          <p>保存奋进时的心路、影像与那些不愿遗忘的瞬间。</p>
        </div>
        <button className="primary-action" onClick={onAdd}>＋ 写下一篇</button>
      </div>

      <section className="heart-overview">
        <div>
          <small>已经留下</small>
          <strong>{traces.length}<i>篇</i></strong>
        </div>
        <div>
          <small>一路跨越</small>
          <strong>{spanDays}<i>天</i></strong>
        </div>
        <p>
          不要求连续，也不计算完成率。只让真实留下的片段，在时间里慢慢发亮。
        </p>
        <button onClick={onRandom} disabled={!traces.length}>↻ 随机回看</button>
      </section>

      <div className="heart-filter" role="group" aria-label="筛选心迹">
        <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>全部</button>
        <button className={filter === "favorite" ? "active" : ""} onClick={() => setFilter("favorite")}>珍藏</button>
        <button className={filter === "images" ? "active" : ""} onClick={() => setFilter("images")}>有图片</button>
      </div>

      {visible.length ? (
        <div className="heart-sky">
          {Object.entries(grouped).map(([month, monthTraces]) => (
            <section className="heart-month" key={month}>
              <header>
                <span>{heartMonthLabel(month)}</span>
                <small>{monthTraces.length} 篇心迹</small>
              </header>
              <div className="heart-wall">
                {monthTraces.map((trace) => (
                  <button
                    type="button"
                    className={`heart-card ${trace.images.length ? "with-image" : "text-only"} ${trace.favorite ? "favorite" : ""}`}
                    key={trace.id}
                    onClick={() => onOpen(trace.id)}
                  >
                    <div className="heart-card-copy">
                      <time>{formatDate(trace.date, true)}</time>
                      {trace.favorite && <span>珍藏</span>}
                      {trace.title && <h2>{trace.title}</h2>}
                      {trace.body && <p>{trace.body}</p>}
                      {!trace.title && !trace.body && <p className="image-only-note">这一天留下的影像</p>}
                    </div>
                    {trace.images.length > 0 && (
                      <div className="heart-card-cover">
                        <HeartImageAsset image={trace.images[0]} alt={trace.title || "心迹代表图片"} />
                        {trace.images.length > 1 && <b>共 {trace.images.length} 张 · 详情查看全部</b>}
                      </div>
                    )}
                    <footer>
                      <span>{trace.images.length ? `${trace.images.length} 张图片` : "文字记录"}</span>
                      <i>查看与管理 →</i>
                    </footer>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <section className="heart-empty">
          <span>✦</span>
          <h2>{traces.length ? "这里还没有符合筛选的心迹" : "第一篇心迹，从此刻开始"}</h2>
          <p>
            {traces.length
              ? "换一个筛选条件，重新看见已经留下的片段。"
              : "写下一句话，或者留下一张照片。以后回望时，它会成为此刻真实存在过的证据。"}
          </p>
          {!traces.length && <button className="primary-action" onClick={onAdd}>写下第一篇</button>}
        </section>
      )}
    </div>
  );
}

function TimelineView({
  state,
  onAdd,
  onEdit,
  onDelete,
  onSaveGoal,
  onRemoveGoal,
}: {
  state: AppState;
  onAdd: () => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onSaveGoal: (phaseId: string, entry: PhaseGoalExpectation) => void;
  onRemoveGoal: (phaseId: string, goalId: string) => void;
}) {
  const roots = state.phases
    .filter((phase) => !phase.parentId)
    .sort((a, b) => a.start.localeCompare(b.start));

  function phaseContribution(phase: Phase) {
    const breakdown = contributionBreakdownForRange(
      state.logs,
      state.goals,
      phase.start,
      phase.end,
    );
    return {
      work: round(breakdown.work),
      adjustment: round(breakdown.adjustment),
      total: round(breakdown.total),
    };
  }

  function expectation(phase: Phase) {
    const summary = phaseExpectationSummary(phase, state.goals);
    return { ...summary, label: summary.total === null ? "未设置" : `${round(summary.total, 2)}%${summary.incomplete ? "（部分）" : ""}` };
  }

  return (
    <div className="page-wrap view-page">
      <div className="view-title">
        <div>
          <span>按时间安排阶段</span>
          <h1>阶段计划</h1>
          <p>自由创建主阶段和子阶段，清楚比较时间进度与实际完成情况。</p>
        </div>
        <button className="primary-action" onClick={onAdd}>＋ 新建阶段</button>
      </div>

      <section className="timeline-board">
        <header>
          <div>
            <span>{formatDate(state.plan.start, true)}</span>
            <b>{state.plan.name}</b>
            <span>{formatDate(state.plan.end, true)}</span>
          </div>
          <div className="master-line">
            <i style={{ width: `${timeProgress(state.plan.start, state.plan.end)}%` }} />
            {todayIso() >= state.plan.start && todayIso() <= state.plan.end && (
              <span style={{ left: `${timeProgress(state.plan.start, state.plan.end)}%` }}>今天</span>
            )}
          </div>
        </header>

        <div className="phase-tracks">
          {roots.map((phase) => {
            const children = state.phases
              .filter((item) => item.parentId === phase.id)
              .sort((a, b) => a.start.localeCompare(b.start));
            const contribution = phaseContribution(phase);
            const actual = contribution.total;
            const expected = expectation(phase);
            const phaseTimeElapsed = timeProgress(phase.start, phase.end);
            const contributionCompletion = clamp(
              expected.total !== null && expected.total > 0 && !expected.incomplete ? actual / expected.total * 100 : 0,
            );
            return (
              <div className="phase-group" key={phase.id}>
                <div className="phase-label">
                  <div>
                    <span>{formatDate(phase.start)}—{formatDate(phase.end)}</span>
                    <h2>{phase.name}</h2>
                    <p>{phase.goal}</p>
                  </div>
                  <div className="phase-meta">
                    <PhaseSummary hours={phaseInvestedHours(phase, state.logs)} actual={actual} expected={expected.label} />
                    <div className="phase-actions">
                      <button onClick={() => onEdit(phase.id)}>编辑</button>
                      <button
                        className="danger-text"
                        onClick={() => onDelete(phase.id)}
                      >
                        删除
                      </button>
                    </div>
                  </div>
                </div>
                <div className="phase-progress-stack">
                  <div className="phase-progress-row time">
                    <div className="phase-progress-caption">
                      <span>时间已行</span>
                      <b>{round(phaseTimeElapsed)}%</b>
                    </div>
                    <div className="phase-track">
                      <span
                        className="phase-band root time"
                        role="progressbar" aria-label={`${phase.name}的时间进度`} aria-valuenow={phaseTimeElapsed} aria-valuemin={0} aria-valuemax={100}
                        title={`${phase.name} 时间已行 ${round(phaseTimeElapsed)}%，按北京时间完整过去的天数计算`}
                      >
                        <i style={{ width: `${phaseTimeElapsed}%` }} />
                      </span>
                    </div>
                  </div>
                  <div className="phase-progress-row contribution">
                    <div className="phase-progress-caption">
                      <span>计划贡献</span>
                      <b>{actual}% / {expected.label}</b>
                    </div>
                    <div className="phase-track">
                      <span
                        className="phase-band root contribution"
                        title={`${phase.name} 已贡献 ${actual}%，期望贡献 ${expected.label}`}
                      >
                        <i style={{ width: `${contributionCompletion}%` }} />
                      </span>
                    </div>
                  </div>
                </div>
                <PhaseGoalProgress phase={phase} goals={state.goals} logs={state.logs} onSave={(entry) => onSaveGoal(phase.id, entry)} onRemove={(goalId) => onRemoveGoal(phase.id, goalId)} />
                {children.map((child) => {
                  const childContribution = phaseContribution(child);
                  const childExpected = expectation(child);
                  const childTimeElapsed = timeProgress(child.start, child.end);
                  const childContributionCompletion = clamp(
                    childExpected.total !== null && childExpected.total > 0 && !childExpected.incomplete ? childContribution.total / childExpected.total * 100 : 0,
                  );
                  return (
                    <div className="child-phase" key={child.id}>
                      <div className="child-phase-label">
                        <div className="child-phase-heading">
                          <b>{child.name}</b>
                          <small>{formatDate(child.start)}—{formatDate(child.end)}</small>
                        </div>
                        <div className="phase-meta">
                          <PhaseSummary hours={phaseInvestedHours(child, state.logs)} actual={childContribution.total} expected={childExpected.label} />
                        </div>
                      </div>
                      <div className="phase-progress-stack compact">
                        <div className="phase-progress-row time">
                          <div className="phase-progress-caption">
                            <span>时间已行</span>
                            <b>{round(childTimeElapsed)}%</b>
                          </div>
                          <div className="phase-track">
                            <span
                              className="phase-band child time"
                              role="progressbar" aria-label={`${child.name}的时间进度`} aria-valuenow={childTimeElapsed} aria-valuemin={0} aria-valuemax={100}
                              title={`${child.name} 时间已行 ${round(childTimeElapsed)}%，按北京时间完整过去的天数计算`}
                            >
                              <i style={{ width: `${childTimeElapsed}%` }} />
                            </span>
                          </div>
                        </div>
                        <div className="phase-progress-row contribution">
                          <div className="phase-progress-caption">
                            <span>计划贡献</span>
                            <b>{childContribution.total}% / {childExpected.label}</b>
                          </div>
                          <div className="phase-track">
                            <span
                              className="phase-band child contribution"
                              title={`${child.name} 已贡献 ${childContribution.total}%，期望贡献 ${childExpected.label}`}
                            >
                              <i style={{ width: `${childContributionCompletion}%` }} />
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="child-phase-actions">
                        <button onClick={() => onEdit(child.id)}>编辑</button>
                        <button
                          className="danger-text"
                          onClick={() => onDelete(child.id)}
                        >
                          删除
                        </button>
                      </div>
                      <PhaseGoalProgress phase={child} goals={state.goals} logs={state.logs} onSave={(entry) => onSaveGoal(child.id, entry)} onRemove={(goalId) => onRemoveGoal(child.id, goalId)} />
                    </div>
                  );
                })}
              </div>
            );
          })}
          {!roots.length && (
            <div className="timeline-empty">
              <span>○</span>
              <h2>还没有阶段安排</h2>
              <p>先创建一个有明确起止日期的阶段，让计划开始形成时间结构。</p>
              <button className="primary-action" onClick={onAdd}>
                创建第一个阶段
              </button>
            </div>
          )}
        </div>
      </section>

      <section className="timeline-note">
        <span>图表说明</span>
        <p>
          每条进度都以所属阶段为参照：上方蓝色为时间已行，按北京时间完整过去的阶段天数计算，今天不会提前算作已经过完；下方橙色为已贡献与期望贡献的比值。目标达成率区域也按同一顺序显示所属阶段的时间进度和该目标的期望达成进度。
          日常推进与进度校正按发生日期归入阶段，正向校正增加贡献，回调校正扣除贡献。主阶段与子阶段分别使用自己的日期范围；日期重叠时，同一记录会进入两级观察，不能把两级贡献相加。
        </p>
      </section>
    </div>
  );
}

function GoalsView({
  state,
  goalProgress,
  totalProgress,
  onAdd,
  onEdit,
  onDelete,
  onNormalizeWeights,
  onCalibrate,
  onAddLog,
  onHistory,
  onEditLegacyAdjustment,
}: {
  state: AppState;
  goalProgress: Record<string, number>;
  totalProgress: number;
  onAdd: () => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onNormalizeWeights: () => void;
  onCalibrate: (id: string) => void;
  onAddLog: (goalId: string) => void;
  onHistory: (id: string) => void;
  onEditLegacyAdjustment: (id: string) => void;
}) {
  const weightTotal = round(
    state.goals.reduce((sum, goal) => sum + goal.weight, 0),
  );
  return (
    <div className="page-wrap view-page">
      <div className="view-title">
        <div>
          <span>任务与完成情况</span>
          <h1>目标进度</h1>
          <p>为每项目标设置任务量、重要度、难度和权重，统一汇总总进度。</p>
        </div>
        <button className="primary-action" onClick={onAdd}>＋ 创建目标</button>
      </div>

      <section className="goal-overview">
        <div className="goal-overview-number">
          <span>总目标进度</span>
          <strong>{totalProgress}<i>%</i></strong>
        </div>
        <div>
          <p>当前权重合计</p>
          <div className="weight-refresh-line">
            <h2 className={weightTotal === 100 ? "" : "warning"}>{weightTotal}%</h2>
            <button
              onClick={onNormalizeWeights}
              disabled={!state.goals.length || weightTotal === 100}
              aria-label="刷新并归一化任务权重"
            >
              ↻ 刷新权重
            </button>
          </div>
          <small>
            {weightTotal === 100
              ? "权重结构完整"
              : "按现有相对比例自动归一化到 100%"}
          </small>
        </div>
        <div>
          <p>目标数量</p>
          <h2>{state.goals.length} 项</h2>
          <small>保持少而清楚，比不断拆分更重要</small>
        </div>
      </section>

      <div className="goal-card-grid">
        {state.goals.map((goal, index) => {
          const progress = round(goalProgress[goal.id] || 0);
          const snapshot = goalProgressSnapshot(goal, state.logs);
          const completedAmount = roundGoalAmount(goal, snapshot.effectiveAmount);
          const measurementMode = goalMeasurementMode(goal);
          const firstLegacyAdjustment = state.logs.find(
            (log) => log.goalId === goal.id && isLegacyQuantityAdjustment(log, goal),
          );
          return (
            <article className="goal-card" key={goal.id}>
              <header>
                <span className="goal-index">0{index + 1}</span>
                <div className="goal-card-actions">
                  <button onClick={() => onEdit(goal.id)}>编辑</button>
                  <button onClick={() => onDelete(goal.id)}>删除</button>
                </div>
              </header>
              <div className="goal-card-title">
                <span style={{ background: displayGoalColor(goal.color) }} />
                <div>
                  <h2>{goal.name}</h2>
                  <p>
                    {measurementMode === "quantity"
                      ? `有效完成 ${completedAmount} / ${goal.target} ${goal.unit}`
                      : `当前确认 ${progress}%`}
                  </p>
                  <small className={`goal-measurement-badge ${measurementMode}`}>
                    {measurementMode === "quantity" ? "按实际数量自动重算" : "按判断进度确认"}
                  </small>
                  {measurementMode === "judgment" && (
                    <small className={`goal-understanding-status ${goal.understanding ? "synced" : "pending"}`}>
                      {goal.understanding
                        ? `规划理解已同步 · ${goal.understanding.summary}`
                        : "尚未建立统一判断口径；可到“规划”重新分析并确认草案"}
                    </small>
                  )}
                  {measurementMode === "quantity" &&
                    (Math.abs(snapshot.quantityAdjustmentAmount) > 0.0001 || snapshot.legacyAdjustmentCount > 0) && (
                    <div className="goal-amount-breakdown">
                      {Math.abs(snapshot.quantityAdjustmentAmount) > 0.0001 && (
                        <span className={snapshot.quantityAdjustmentAmount < 0 ? "negative" : ""}>
                          数量校准 {snapshot.quantityAdjustmentAmount > 0 ? "+" : ""}{roundGoalAmount(goal, snapshot.quantityAdjustmentAmount)} {goal.unit}
                        </span>
                      )}
                      {snapshot.legacyAdjustmentCount > 0 && (
                        <span className="legacy">
                          <span>
                            旧百分比校准 {signedPercent(snapshot.legacyAdjustmentPercent)} · 折算约 {roundGoalAmount(goal, snapshot.legacyEquivalentAmount)} {goal.unit}，待确认
                          </span>
                          {firstLegacyAdjustment && (
                            <button type="button" onClick={() => onEditLegacyAdjustment(firstLegacyAdjustment.id)}>
                              确认旧校准数量
                            </button>
                          )}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div
                className="goal-dial"
                style={{
                  background: `conic-gradient(${displayGoalColor(goal.color)} ${progress * 3.6}deg, var(--paper-deep) 0deg)`,
                }}
              >
                <div><strong>{progress}%</strong><span>当前进度</span></div>
              </div>
              <div className="goal-dimensions">
                <div className="goal-score-row">
                  <span>重要度</span>
                  <ScoreDisplay kind="importance" value={goal.importance} />
                </div>
                <div className="goal-score-row">
                  <span>难度</span>
                  <ScoreDisplay kind="difficulty" value={goal.difficulty} />
                </div>
                <div><span>总计划权重</span><b>{goal.weight}%</b></div>
                <div><span>已贡献总计划</span><b>{round(progress * goal.weight / 100)}%</b></div>
              </div>
              <div className="goal-card-footer-actions">
                <button className="goal-history-button" onClick={() => onHistory(goal.id)}>
                  查询历史进度
                </button>
                <button className="goal-calibrate-button" onClick={() => onCalibrate(goal.id)}>
                  校准当前进度
                </button>
                <button className="goal-record-button" onClick={() => onAddLog(goal.id)}>
                  记录一次推进
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

type PlanningApiResponse = {
  assistantMessage: string;
  questions: string[];
  draft: PlanningDraft;
  source: "ai";
};

type PlanningApiError = {
  error?: string;
  issue?: AiServiceIssue;
};

function PlanningView({
  state,
  workspace,
  goalProgress,
  sharedContext,
  onWorkspaceChange,
  onApply,
  onViewGoals,
  onAiIssue,
  onRemember,
}: {
  state: AppState;
  workspace: PlanningWorkspace;
  goalProgress: Record<string, number>;
  sharedContext: SharedPlanContext;
  onWorkspaceChange: (workspace: PlanningWorkspace, expected?: PlanningWorkspace) => boolean;
  onApply: (draft: PlanningDraft) => void;
  onViewGoals: () => void;
  onAiIssue: (issue: AiServiceIssue | null) => void;
  onRemember: (
    entries: Array<{
      source: AiMemorySource;
      role: "user" | "assistant";
      content: string;
      goalId?: string;
    }>,
  ) => void;
}) {
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [localAiIssue, setLocalAiIssue] = useState<AiServiceIssue | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const draft = workspace.draft;
  const goalImpacts = planningGoalImpacts(state, draft) as Array<{
    before: Goal | undefined; after: Goal; previousProgress: number; afterProgress: number;
    rebaseline: boolean; initial: boolean; retained: boolean; recordEffect: string;
  }>;

  const currentStateForAi = {
    plan: state.plan,
    goals: state.goals.map((goal) => ({
      ...goal,
      currentProgress: round(goalProgress[goal.id] || 0),
    })),
    phases: state.phases,
    recentEvidence: state.logs.slice(-20).map((log) => ({
      date: log.date,
      goalId: log.goalId,
      duration: log.duration,
      amount: log.amount,
      content: log.content,
      confirmed: round(progressPercentForLog(log, state.goals)),
      kind: log.kind || "work",
    })),
  };

  async function requestPlanning(mode: "analyze" | "revise") {
    const userInstruction = instruction.trim();
    if (!workspace.document.trim()) {
      setError("先写下你的总计划，AI 才能开始整理。");
      return;
    }
    if (mode === "revise" && !userInstruction) return;
    setBusy(true);
    setError("");
    setLocalAiIssue(null);
    setShowPreview(false);

    const nextMessages =
      mode === "revise"
        ? [
            ...workspace.messages,
            {
              id: uid("planning-message"),
              role: "user" as const,
              content: userInstruction,
            },
          ]
        : [];

    try {
      const response = await fetch("/api/planning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          document: workspace.document,
          conversation: nextMessages.map(({ role, content }) => ({
            role,
            content,
          })),
          currentState: currentStateForAi,
          currentDraft: mode === "revise" ? draft : null,
          today: todayIso(),
          sharedContext,
        }),
      });
      const payload = (await response.json()) as
        | PlanningApiResponse
        | PlanningApiError;
      if (!response.ok || !("draft" in payload)) {
        const failure = payload as PlanningApiError;
        if (failure.issue) {
          setLocalAiIssue(failure.issue);
          onAiIssue(failure.issue);
        }
        setError(
          failure.error || "AI 暂时没有完成分析，请稍后再试。",
        );
        return;
      }

      setLocalAiIssue(null);
      onAiIssue(null);
      const applied = onWorkspaceChange({
        ...workspace,
        analyzedDocument: workspace.document,
        messages: [
          ...nextMessages,
          {
            id: uid("planning-message"),
            role: "assistant",
            content: payload.assistantMessage,
          },
        ],
        questions: payload.questions,
        draft: payload.draft,
        appliedAt: null,
      }, workspace);
      if (!applied) {
        setError("等待 AI 时规划内容已有更新，请使用当前内容重新分析。");
        return;
      }
      onRemember([
        {
          source: "planning",
          role: "user",
          content:
            mode === "revise"
              ? userInstruction
              : `总计划文档：${workspace.document}`,
        },
        {
          source: "planning",
          role: "assistant",
          content: payload.assistantMessage,
        },
      ]);
      setInstruction("");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "AI 暂时没有完成分析，请稍后再试。",
      );
    } finally {
      setBusy(false);
    }
  }

  const createdGoals = goalImpacts.filter((impact) => !impact.before);
  const updatedGoals = goalImpacts.filter((impact) => impact.before && !impact.retained);
  const matchedPhase = (phase: PlanningDraft["phases"][number]) =>
    state.phases.find((existing) => existing.id === phase.existingPhaseId) ||
    state.phases.find((existing) => existing.name.trim() === phase.name.trim());
  const createdPhases = draft?.phases.filter((phase) => !matchedPhase(phase)) || [];
  const updatedPhases = draft?.phases.filter((phase) => matchedPhase(phase)) || [];
  const initialProgressGoals = goalImpacts.filter((impact) => impact.initial).map((impact) => impact.after);
  const weightTotal = round(
    draft?.goals.reduce((sum, goal) => sum + goal.weight, 0) || 0,
  );
  const draftStale =
    Boolean(draft) && workspace.analyzedDocument !== workspace.document;

  function applyDraft() {
    if (!draft) return;
    onApply(draft);
    setShowPreview(false);
  }

  return (
    <div className="page-wrap view-page planning-page" data-update-pending={busy || instruction.trim() || showPreview ? "" : undefined}>
      <div className="view-title">
        <div>
          <span>从想法到可执行计划</span>
          <h1>规划台</h1>
          <p>
            先自由写下所有想做的事。AI 会先复述理解和关键假设，再提炼目标、阶段与工作量。
          </p>
        </div>
        <button className="text-action planning-goals-link" onClick={onViewGoals}>
          查看正式目标 →
        </button>
      </div>

      <section className="planning-principle">
        <strong>一条主流程</strong>
        <span>写计划</span>
        <i>→</i>
        <span>AI 复述理解</span>
        <i>→</i>
        <span>预览修改</span>
        <i>→</i>
        <span>确认应用</span>
          <small>数量型目标保留实际数量并自动重算；判断型目标只有在你确认草案后才写入重新定标记录。</small>
      </section>

      <div className="planning-workspace-grid">
        <section className="planning-document-card">
          <header>
            <div>
              <span>01</span>
              <h2>我的总计划</h2>
            </div>
            <small>{workspace.document.length} 字</small>
          </header>
          <p>
            可以像写笔记一样输入目标、截止日期、已经完成的部分和每周可投入时间。若修改了判断型目标的完成标准，也可直接说明“按新标准重新估算已有进度”。
          </p>
          <textarea
            rows={16}
            value={workspace.document}
            onChange={(event) =>
              onWorkspaceChange({
                ...workspace,
                document: event.target.value,
                appliedAt: null,
              })
            }
            placeholder="例如：四周内完成一份社区步道手册，包括 24 张植物观察卡、6 张路线示意图和一份可打印的版面。"
          />
          <button
            className="primary-action"
            onClick={() => requestPlanning("analyze")}
            disabled={busy || !workspace.document.trim()}
          >
            {busy
              ? "AI 正在理解计划…"
              : draft
                ? "重新分析整份计划"
                : "让 AI 理解并整理"}
          </button>
          <small className="ai-call-hint">
            每次分析整份计划会调用一次 DeepSeek API。
          </small>
        </section>

        <section className="planning-dialog-card">
          <header>
            <div>
              <span>02</span>
              <h2>AI 理解与规划</h2>
            </div>
            <small>{draft ? "草案已生成 · DeepSeek" : "使用 DeepSeek API"}</small>
          </header>

          <div className="planning-dialog-body">
            {workspace.messages.length ? (
              workspace.messages.map((message) => (
                <article
                  key={message.id}
                  className={`planning-message ${message.role}`}
                >
                  <span>{message.role === "assistant" ? "AI" : "我"}</span>
                  <p>{message.content}</p>
                </article>
              ))
            ) : (
              <div className="planning-dialog-empty">
                <b>先写，不必先算。</b>
                <p>
                  AI 会先复述它理解的目标、边界和容量，再生成草案；理解不对时可以直接纠正。
                </p>
              </div>
            )}

            {workspace.questions.length > 0 && (
              <div className="planning-questions">
                <span>建议你补充</span>
                {workspace.questions.map((question, index) => (
                  <p key={`${question}-${index}`}>
                    <b>{index + 1}</b>
                    {question}
                  </p>
                ))}
              </div>
            )}
          </div>

          {draft && (
            <div className="planning-reply">
              <textarea
                rows={3}
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                placeholder="直接告诉 AI 如何调整，例如：这周先补齐路线示意图，把排版移到下周。"
              />
              <button
                className="advice-button"
                onClick={() => requestPlanning("revise")}
                disabled={busy || !instruction.trim()}
              >
                {busy ? "正在更新…" : "发送并更新草案"}
              </button>
              <small className="ai-call-hint">
                每次发送修改都会调用一次 DeepSeek API。
              </small>
            </div>
          )}

          {localAiIssue ? (
            <AiInlineNotice issue={localAiIssue} />
          ) : (
            error && <p className="planning-error">{error}</p>
          )}
        </section>
      </div>

      {draft && (
        <section className="planning-draft">
          {draftStale && (
            <div className="planning-stale">
              <b>总计划文字已经改变</b>
              <span>请先点击“重新分析整份计划”，再预览或应用草案。</span>
            </div>
          )}
          <div className="planning-section-title">
            <div>
              <span>03</span>
              <h2>计划草案</h2>
              <p>
                {workspace.appliedAt
                  ? "这份草案已经应用；继续对话或修改原文会生成新的待确认版本。"
                  : "这里还不是正式数据。你可以继续通过上方对话调整。"}
              </p>
            </div>
            <div className={Math.abs(weightTotal - 100) < 0.2 ? "valid" : "warning"}>
              权重合计 <b>{weightTotal}%</b>
            </div>
          </div>

          <div className="draft-plan-summary">
            <div>
              <small>总计划</small>
              <h3>{draft.plan.name}</h3>
              <p>{draft.plan.description}</p>
            </div>
            <b>
              {formatDate(draft.plan.start, true)}—{formatDate(draft.plan.end, true)}
            </b>
          </div>

          <div className="planning-goal-table">
            <div className="planning-goal-head">
              <span>目标与完成标准</span>
              <span>预计投入</span>
              <span>重要 / 难度</span>
              <span>建议权重</span>
            </div>
            {draft.goals.map((goal) => (
              <article key={goal.tempId}>
                <div className="draft-goal-name">
                  <i style={{ background: displayGoalColor(goal.color) }} />
                  <div>
                    <h3>{goal.name}</h3>
                    <p>
                      {goal.target} {goal.unit}
                      {goal.deadline ? ` · 截止 ${formatDate(goal.deadline)}` : ""}
                    </p>
                    <small>{goal.rationale}</small>
                    {goal.measurementMode === "judgment" && goal.understanding && (
                      <small className="draft-goal-understanding">
                        <b>统一判断口径</b>
                        {goal.understanding.summary}；完成边界：{goal.understanding.completionDefinition}
                      </small>
                    )}
                  </div>
                </div>
                <div>
                  <strong>{goal.estimatedHours}</strong>
                  <small>小时 · 信心{goal.confidence}</small>
                </div>
                <div className="draft-score-pair">
                  <ScoreDisplay kind="importance" value={goal.importance} compact />
                  <ScoreDisplay kind="difficulty" value={goal.difficulty} compact />
                </div>
                <div className="draft-weight">
                  <strong>{goal.weight}%</strong>
                  {goal.currentProgress > 0 && (
                    <small>已有进度 {goal.currentProgress}%</small>
                  )}
                </div>
              </article>
            ))}
          </div>

          {draft.phases.length > 0 && (
            <div className="planning-phase-list">
              <header>
                <h3>建议阶段</h3>
                <span>{draft.phases.length} 个</span>
              </header>
              {draft.phases.map((phase) => (
                <article key={phase.tempId}>
                  <span>{formatDate(phase.start)}—{formatDate(phase.end)}</span>
                  <div>
                    <b>{phase.name}</b>
                    <p>{phase.goal}</p>
                  </div>
                  <strong>{phase.targetShare}%</strong>
                </article>
              ))}
            </div>
          )}

          {draft.notes.length > 0 && (
            <div className="planning-notes">
              <b>AI 的估算说明</b>
              {draft.notes.map((note, index) => (
                <p key={`${note}-${index}`}>{note}</p>
              ))}
            </div>
          )}

          <div className="planning-apply-bar">
            <div>
              <b>
                {workspace.appliedAt
                  ? "这份草案已经写入正式计划"
                  : "正式应用前再看一遍会发生什么"}
              </b>
              <p>
                {workspace.appliedAt
                  ? "你仍然可以在目标和阶段页面逐项修改。"
                  : "未出现在草案中的已有目标和阶段不会被删除；已有每日记录始终保留。"}
              </p>
            </div>
            {workspace.appliedAt ? (
              <button className="primary-action" onClick={onViewGoals}>
                查看正式目标
              </button>
            ) : (
              <button
                className="primary-action"
                onClick={() => setShowPreview((current) => !current)}
                disabled={draftStale}
              >
                {showPreview ? "收起修改预览" : "预览将要修改的内容"}
              </button>
            )}
          </div>

          {showPreview && (
            <div className="planning-change-preview">
              <div className="change-summary-grid">
                <article>
                  <span>新建</span>
                  <strong>{createdGoals.length}</strong>
                  <p>项目标</p>
                </article>
                <article>
                  <span>更新</span>
                  <strong>{updatedGoals.length}</strong>
                  <p>项目标</p>
                </article>
                <article>
                  <span>新建</span>
                  <strong>{createdPhases.length}</strong>
                  <p>个阶段</p>
                </article>
                <article>
                  <span>更新</span>
                  <strong>{updatedPhases.length}</strong>
                  <p>个阶段</p>
                </article>
              </div>
              <div className="planning-impact-list">
                <h3>逐项修改前 → 修改后</h3>
                <p>下面的权重已包含全部正式目标的归一化结果；保留目标也可能随之调整权重。</p>
                <article><b>总计划</b><span>{state.plan.name} → {draft.plan.name.trim() || state.plan.name}</span><span>{state.plan.start} — {state.plan.end} → {draft.plan.start || state.plan.start} — {draft.plan.end || state.plan.end}</span><span>{state.plan.description || "未填写宗旨"} → {draft.plan.description.trim() || state.plan.description || "未填写宗旨"}</span></article>
                {goalImpacts.map((impact) => <article key={impact.after.id}>
                  <b>{impact.before?.name || "新建目标"} → {impact.after.name}{impact.retained ? "（保留）" : ""}</b>
                  <span>目标量：{impact.before ? `${impact.before.target} ${impact.before.unit}` : "无"} → {impact.after.target} {impact.after.unit}</span>
                  <span>权重：{impact.before?.weight ?? 0}% → {impact.after.weight}% · 累计进度：{impact.previousProgress}% → {impact.afterProgress}%</span>
                  <span>完成标准：{impact.before?.understanding?.completionDefinition || (impact.before ? `完成 ${impact.before.target} ${impact.before.unit}` : "未建立")} → {impact.after.understanding?.completionDefinition || `完成 ${impact.after.target} ${impact.after.unit}`}</span>
                  <small>{impact.recordEffect}</small>
                </article>)}
                {draft.phases.map((phase) => {
                  const old = state.phases.find((item) => item.id === phase.existingPhaseId) || state.phases.find((item) => item.name.trim() === phase.name.trim());
                  return <article key={phase.tempId}><b>{old?.name || "新建阶段"} → {phase.name}</b><span>{old ? `${old.start} — ${old.end}` : "未安排"} → {phase.start || draft.plan.start} — {phase.end || draft.plan.end}</span><span>计划贡献：{old?.targetShare ?? 0}% → {clamp(Number(phase.targetShare) || 0)}%</span><span>阶段目标：{old?.goal || "未填写"} → {phase.goal || "未填写"}</span><small>层级：{old?.parentId ? state.phases.find((item) => item.id === old.parentId)?.name || "子阶段" : "主阶段"} → {phase.parentTempId ? draft.phases.find((item) => item.tempId === phase.parentTempId)?.name || "子阶段" : "主阶段"}</small></article>;
                })}
              </div>
              <div className="change-detail">
                <p>
                  <b>总计划：</b>
                  将更新为“{draft.plan.name}”，周期为{" "}
                  {formatDate(draft.plan.start, true)} 至{" "}
                  {formatDate(draft.plan.end, true)}。
                </p>
                <p>
                  <b>权重：</b>
                  应用时会把全部正式目标自动归一化到 100%，避免总进度口径失真。
                </p>
                {initialProgressGoals.length > 0 && (
                  <p>
                    <b>已有进度：</b>
                    将为 {initialProgressGoals.map((goal) => goal.name).join("、")}{" "}
                    建立初始化记录，表示使用前已有成果；记录日期为今天，现有汇总仍会按日期归属，实际影响见上方明细。
                  </p>
                )}
                <p>
                  <b>历史保护：</b>
                  历史记录保留；数量型目标按新总量重算百分比，判断型目标在你确认后可能新增重新定标记录。
                </p>
              </div>
              <footer>
                <button onClick={() => setShowPreview(false)}>返回继续调整</button>
                <button className="primary-action" onClick={applyDraft}>
                  确认并应用计划
                </button>
              </footer>
            </div>
          )}

        </section>
      )}
    </div>
  );
}

function ModalShell({
  title,
  eyebrow,
  onClose,
  children,
  className = "",
  busy = false,
}: {
  title: string;
  eyebrow: string;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  busy?: boolean;
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (!busy && event.target === event.currentTarget) onClose();
    }}>
      <section
        className={`modal-panel ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header>
          <div>
            <span>{eyebrow}</span>
            <h2>{title}</h2>
          </div>
          <button onClick={onClose} disabled={busy} aria-label="关闭">×</button>
        </header>
        {children}
      </section>
    </div>
  );
}

type HeartDraftImage =
  | { kind: "stored"; id: string; image: HeartTraceImage }
  | { kind: "pending"; id: string; file: File; preview: string };

const HEART_IMAGE_MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const HEART_IMAGE_TARGET_BYTES = 1.5 * 1024 * 1024;
const HEART_IMAGE_MAX_EDGE = 1800;

function heartImageErrorMessage(response: Response, serverMessage = "") {
  if (response.status === 413) {
    return "图片仍然过大，未能上传。请减少图片数量后重试，或改用尺寸更小的图片。";
  }
  return serverMessage || "图片暂时无法保存，请检查网络后重试。";
}

async function readHeartImageResponse(response: Response) {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return (await response.json().catch(() => ({}))) as {
      images?: HeartTraceImage[];
      error?: string;
    };
  }
  await response.text().catch(() => "");
  return {
    error: heartImageErrorMessage(response),
  };
}

async function optimizeHeartImage(file: File) {
  if (file.size <= HEART_IMAGE_TARGET_BYTES) return file;

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("图片无法读取"));
    });

    const sourceWidth = image.naturalWidth;
    const sourceHeight = image.naturalHeight;
    const scale = Math.min(1, HEART_IMAGE_MAX_EDGE / Math.max(sourceWidth, sourceHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("浏览器无法处理图片");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    let bestBlob: Blob | null = null;
    for (const quality of [0.86, 0.76, 0.66, 0.56]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (!blob) continue;
      bestBlob = blob;
      if (blob.size <= HEART_IMAGE_TARGET_BYTES) break;
    }
    if (!bestBlob) throw new Error("浏览器无法生成优化后的图片");

    const baseName = file.name.replace(/\.[^.]+$/, "") || "心迹图片";
    return new File([bestBlob], `${baseName}-优化.jpg`, {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch {
    if (file.size <= 4 * 1024 * 1024) return file;
    throw new Error("这张图片过大且无法自动优化，请换一张图片或先截屏后再粘贴。");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function HeartTraceComposer({
  initial,
  onClose,
  onSave,
}: {
  initial?: HeartTrace;
  onClose: () => void;
  onSave: (trace: HeartTrace) => void;
}) {
  const [date, setDate] = useState(initial?.date || todayIso());
  const [title, setTitle] = useState(initial?.title || "");
  const [body, setBody] = useState(initial?.body || "");
  const [favorite, setFavorite] = useState(Boolean(initial?.favorite));
  const [images, setImages] = useState<HeartDraftImage[]>(
    (initial?.images || []).map((image) => ({
      kind: "stored" as const,
      id: image.id,
      image,
    })),
  );
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState("");
  const [readingClipboard, setReadingClipboard] = useState(false);
  const imageRef = useRef(images);

  useEffect(() => {
    imageRef.current = images;
  }, [images]);

  useEffect(
    () => () => {
      imageRef.current.forEach((image) => {
        if (image.kind === "pending") URL.revokeObjectURL(image.preview);
      });
    },
    [],
  );

  function queueImageFiles(files: File[]) {
    if (!files.length) return;
    if (images.length + files.length > 6) {
      setError(`还可以加入 ${Math.max(0, 6 - images.length)} 张图片；每篇心迹最多保存 6 张图片。`);
      return;
    }
    const invalid = files.find(
      (file) =>
        !file.type.startsWith("image/") || file.size > HEART_IMAGE_MAX_SOURCE_BYTES,
    );
    if (invalid) {
      setError("请选择图片文件，并确保每张原图不超过 25 MB；较大的手机照片会在保存时自动优化。");
      return;
    }
    setError("");
    setImages((current) => [
      ...current,
      ...files.map((file) => ({
        kind: "pending" as const,
        id: uid("heart-pending"),
        file,
        preview: URL.createObjectURL(file),
      })),
    ]);
  }

  function addImages(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    queueImageFiles(files);
  }

  function pasteClipboardImages(event: React.ClipboardEvent<HTMLFormElement>) {
    const files = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));
    if (!files.length) return;
    event.preventDefault();
    queueImageFiles(files);
  }

  async function readClipboardImages() {
    if (!navigator.clipboard?.read) {
      setError("当前浏览器不支持按钮读取图片。请在这个窗口中按 ⌘V 或 Ctrl+V，或继续使用“选择文件”。");
      return;
    }
    setReadingClipboard(true);
    setError("");
    try {
      const clipboardItems = await navigator.clipboard.read();
      const files: File[] = [];
      for (const item of clipboardItems) {
        const imageType = item.types.find((type) => type.startsWith("image/"));
        if (!imageType) continue;
        const blob = await item.getType(imageType);
        const subtype = imageType.split("/")[1]?.replace("jpeg", "jpg") || "png";
        files.push(
          new File(
            [blob],
            `剪贴板图片-${Date.now()}-${files.length + 1}.${subtype}`,
            { type: imageType },
          ),
        );
      }
      if (!files.length) {
        setError("剪贴板中没有可读取的图片。请先复制一张图片或截图，再重新粘贴。");
        return;
      }
      queueImageFiles(files);
    } catch {
      setError("浏览器没有获得剪贴板图片权限。你仍可在这个窗口中按 ⌘V 或 Ctrl+V 直接粘贴。");
    } finally {
      setReadingClipboard(false);
    }
  }

  function removeImage(id: string) {
    setImages((current) => {
      const target = current.find((image) => image.id === id);
      if (target?.kind === "pending") {
        URL.revokeObjectURL(target.preview);
      }
      return current.filter((image) => image.id !== id);
    });
  }

  function moveImage(index: number, direction: -1 | 1) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= images.length) return;
    setImages((current) => {
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!body.trim() && !images.length) {
      setError("写下一段话，或者至少加入一张图片后再保存。");
      return;
    }
    setUploading(true);
    setUploadProgress("");
    setError("");
    const uploadedDuringSave: HeartTraceImage[] = [];
    try {
      const pending = images.filter(
        (image): image is Extract<HeartDraftImage, { kind: "pending" }> =>
          image.kind === "pending",
      );
      for (const [index, image] of pending.entries()) {
        setUploadProgress(`正在处理第 ${index + 1} / ${pending.length} 张图片…`);
        const optimizedFile = await optimizeHeartImage(image.file);
        const formData = new FormData();
        formData.append("images", optimizedFile);
        const response = await fetch("/api/heart-images", {
          method: "POST",
          body: formData,
        });
        const payload = await readHeartImageResponse(response);
        if (!response.ok || !payload.images?.[0]) {
          throw new Error(heartImageErrorMessage(response, payload.error));
        }
        uploadedDuringSave.push(payload.images[0]);
      }

      let uploadIndex = 0;
      const finalImages = images.map((image) => {
        if (image.kind === "stored") return image.image;
        const uploadedImage = uploadedDuringSave[uploadIndex];
        uploadIndex += 1;
        return uploadedImage;
      });
      const now = new Date().toISOString();
      onSave(
        {
          id: initial?.id || uid("heart-trace"),
          date,
          title: title.trim(),
          body: body.trim(),
          images: finalImages,
          favorite,
          createdAt: initial?.createdAt || now,
          updatedAt: now,
        },
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "心迹暂时无法保存，请稍后重试。");
      setUploading(false);
      setUploadProgress("");
    }
  }

  return (
    <ModalShell
      title={initial ? "修改这篇心迹" : "写下一篇心迹"}
      eyebrow="写给自己的话"
      onClose={onClose}
      busy={uploading}
      className="heart-compose-modal"
    >
      <form className="heart-compose-form" onSubmit={submit} onPaste={pasteClipboardImages}>
        <div className="heart-compose-fields">
          <label>
            <span>日期</span>
            <input type="date" value={date} max={todayIso()} onChange={(event) => setDate(event.target.value)} required />
          </label>
          <label>
            <span>标题（可选）</span>
            <input value={title} maxLength={80} placeholder="例如：写给刚刚开始的自己" onChange={(event) => setTitle(event.target.value)} />
          </label>
        </div>

        <label className="heart-body-field">
          <span>想对自己说的话（可选）</span>
          <textarea
            value={body}
            rows={7}
            maxLength={6000}
            placeholder="此刻发生了什么？你想把什么留给以后的自己？"
            onChange={(event) => setBody(event.target.value)}
          />
          <small>{body.length} / 6000</small>
        </label>

        <section className="heart-image-editor">
          <header>
            <div>
              <span>图片（可选）</span>
              <small>可直接按 ⌘V / Ctrl+V 粘贴 · 大图保存时自动优化 · 文字会始终显示在图片之前 · 最多 6 张</small>
            </div>
            <div className="heart-image-actions">
              <button
                type="button"
                className="heart-clipboard-button"
                onClick={readClipboardImages}
                disabled={readingClipboard || images.length >= 6}
              >
                {readingClipboard ? "正在读取…" : "粘贴剪贴板图片"}
              </button>
              <label>
                ＋ 选择文件
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={images.length >= 6}
                  onChange={addImages}
                />
              </label>
            </div>
          </header>
          {images.length ? (
            <div className="heart-image-drafts">
              {images.map((image, index) => (
                <article key={image.id}>
                  {image.kind === "stored" ? (
                    <HeartImageAsset image={image.image} alt={`已保存图片 ${index + 1}`} />
                  ) : (
                    <img src={image.preview} alt={`待保存图片 ${index + 1}`} />
                  )}
                  <div>
                    <button type="button" onClick={() => moveImage(index, -1)} disabled={index === 0} aria-label="向前移动图片">←</button>
                    <button type="button" onClick={() => moveImage(index, 1)} disabled={index === images.length - 1} aria-label="向后移动图片">→</button>
                    <button type="button" onClick={() => removeImage(image.id)}>删除</button>
                  </div>
                  <span>{index + 1}</span>
                </article>
              ))}
            </div>
          ) : (
            <div className="heart-image-empty heart-paste-zone" tabIndex={0}>
              <kbd>⌘V</kbd>
              <strong>直接粘贴剪贴板图片</strong>
              <p>先复制图片或完成截图，再在这里按 ⌘V / Ctrl+V；也可以使用上方按钮读取剪贴板。</p>
            </div>
          )}
        </section>

        <label className="heart-favorite-toggle">
          <input type="checkbox" checked={favorite} onChange={(event) => setFavorite(event.target.checked)} />
          <span>标记为珍藏</span>
          <small>随机回看时会优先遇见珍藏内容</small>
        </label>

        {error && <p className="heart-form-error" role="alert">{error}</p>}
        <footer className="modal-actions">
          <button type="button" onClick={onClose}>取消</button>
          <button className="primary-action" type="submit" disabled={uploading}>
            {uploading ? uploadProgress || "正在保存…" : "保存心迹"}
          </button>
        </footer>
      </form>
    </ModalShell>
  );
}

function HeartTraceDetailModal({
  trace,
  traces,
  onClose,
  onEdit,
  onToggleFavorite,
  onDelete,
  onNavigate,
}: {
  trace?: HeartTrace;
  traces: HeartTrace[];
  onClose: () => void;
  onEdit: () => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
  onNavigate: (id: string) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [activeImage, setActiveImage] = useState<HeartTraceImage | null>(null);
  if (!trace) return null;
  const ordered = [...traces].sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
  );
  const index = ordered.findIndex((item) => item.id === trace.id);
  const previous = index > 0 ? ordered[index - 1] : undefined;
  const next = index >= 0 && index < ordered.length - 1 ? ordered[index + 1] : undefined;

  return (
    <ModalShell
      title="心迹详情"
      eyebrow={formatFullDate(trace.date)}
      onClose={onClose}
      className="heart-detail-modal"
    >
      <article className="heart-detail-content">
        <header>
          <span>{trace.favorite ? "已珍藏" : "私人心迹"}</span>
          <button onClick={onToggleFavorite}>{trace.favorite ? "取消珍藏" : "☆ 标记为珍藏"}</button>
        </header>

        <section className="heart-detail-copy">
          {trace.title && <h2>{trace.title}</h2>}
          {trace.body ? (
            <p>{trace.body}</p>
          ) : (
            <p className="heart-detail-image-note">这一天没有留下文字，只留下了这些影像。</p>
          )}
        </section>

        {trace.images.length > 0 && (
          <section className="heart-detail-gallery" aria-label={`共 ${trace.images.length} 张心迹图片，均按完整比例展示`}>
            {trace.images.map((image, imageIndex) => (
              <button
                key={image.id}
                onClick={() => setActiveImage(image)}
                aria-label={`图片 ${imageIndex + 1} / ${trace.images.length}，点击可选放大`}
              >
                <HeartImageAsset image={image} alt={`${trace.title || "心迹"}，图片 ${imageIndex + 1}`} />
                <span>图片 {imageIndex + 1} / {trace.images.length} · 可选放大</span>
              </button>
            ))}
          </section>
        )}

        <nav className="heart-detail-nav" aria-label="前后心迹">
          <button disabled={!previous} onClick={() => previous && onNavigate(previous.id)}>← 上一篇</button>
          <span>{index + 1} / {ordered.length}</span>
          <button disabled={!next} onClick={() => next && onNavigate(next.id)}>下一篇 →</button>
        </nav>

        {confirmDelete ? (
          <section className="heart-delete-confirm" role="alert">
            <div>
              <strong>确认删除这篇心迹？</strong>
              <p>文字和上传的图片都将被删除，无法恢复。</p>
            </div>
            <button onClick={() => setConfirmDelete(false)}>保留</button>
            <button className="danger" onClick={onDelete}>确认删除</button>
          </section>
        ) : (
          <footer className="heart-detail-management">
            <span>管理这篇心迹</span>
            <button onClick={onEdit}>修改这篇</button>
            <button className="danger-text" onClick={() => setConfirmDelete(true)}>删除这篇</button>
          </footer>
        )}
      </article>

      {activeImage && (
        <div className="heart-lightbox" role="dialog" aria-label="查看心迹大图" onClick={() => setActiveImage(null)}>
          <button onClick={() => setActiveImage(null)} aria-label="关闭大图">×</button>
          <HeartImageAsset
            image={activeImage}
            alt={trace.title || "心迹图片"}
            loading="eager"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
    </ModalShell>
  );
}

function isImportableAppState(value: unknown): value is AppState {
  return looksLikeAppState(value);
}

function formatBackupTime(timestamp: number) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: BEIJING_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(timestamp));
}

function DataCenterModal({
  focusLocalCopies,
  state,
  portfolio,
  syncState,
  persistPortfolio,
  getCurrentPortfolio,
  loadedPortfolio,
  onClose,
  onApplyPortfolio,
}: {
  focusLocalCopies: boolean;
  state: AppState;
  portfolio: PlanPortfolio;
  syncState: "loading" | "saved" | "saving" | "offline";
  onClose: () => void;
  persistPortfolio: (portfolio: PlanPortfolio, backupRevision?: string) => Promise<Response>;
  getCurrentPortfolio: () => PlanPortfolio;
  loadedPortfolio?: PlanPortfolio;
  onApplyPortfolio: (portfolio: PlanPortfolio, revision: string, previous: PlanPortfolio) => void;
}) {
  const [backups, setBackups] = useState<DataBackup[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [restoreId, setRestoreId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    name: string;
    portfolio: PlanPortfolio;
  } | null>(null);
  const [exportRange, setExportRange] = useState(() => ({
    start: state.plan.start,
    end: todayIso() < state.plan.end ? todayIso() : state.plan.end,
  }));

  const localCopies = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focusLocalCopies || loading) return;
    localCopies.current?.scrollIntoView({ block: "nearest" });
    localCopies.current?.focus({ preventScroll: true });
  }, [focusLocalCopies, loading]);

  async function readPayload(response: Response) {
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) return {};
    return await response.json().catch(() => ({})) as Record<string, unknown>;
  }

  async function loadBackups() {
    setLoading(true);
    try {
      const response = await fetch("/api/backups");
      const payload = await readPayload(response) as { backups?: DataBackup[]; error?: string };
      if (!response.ok) throw new Error(payload.error || "暂时无法读取备份记录。");
      setBackups(payload.backups || []);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "暂时无法读取备份记录。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/backups")
      .then(async (response) => {
        const contentType = response.headers.get("content-type") || "";
        const payload = contentType.includes("application/json")
          ? await response.json().catch(() => ({})) as { backups?: DataBackup[]; error?: string }
          : {};
        if (!response.ok) throw new Error(payload.error || "暂时无法读取备份记录。");
        if (active) {
          setBackups(payload.backups || []);
          setError("");
        }
      })
      .catch((caught) => {
        if (active) {
          setError(caught instanceof Error ? caught.message : "暂时无法读取备份记录。");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function saveCurrentState() {
    const current = getCurrentPortfolio();
    const response = await persistPortfolio(current);
    const { revision } = await response.json() as { revision: string };
    return { current, revision };
  }

  async function createBackup(reason: "manual" | "before_import" = "manual") {
    const saved = await saveCurrentState();
    const response = await fetch("/api/backups", {
      method: "POST",
      headers: { "Content-Type": "application/json", "If-Match": saved.revision },
      body: JSON.stringify({ reason }),
    });
    const payload = await readPayload(response) as { backup?: DataBackup; error?: string };
    if (!response.ok || !payload.backup) {
      throw new Error(payload.error || "完整备份没有完成，请稍后重试。");
    }
    return { backup: payload.backup, ...saved };
  }

  async function handleCreateBackup() {
    setWorking("create");
    setError("");
    setNotice("");
    try {
      const { backup } = await createBackup();
      if (backupCompleteness(backup.stats).status !== "complete") throw new Error("备份点已建立，但附件完整性未通过核验，请查看数量提示。");
      setBackups((current) => [backup, ...current].slice(0, 30));
      setNotice("完整备份已经建立，数据、心迹图片与总计划总结副本均已保存。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "完整备份没有完成，请稍后重试。");
    } finally {
      setWorking("");
    }
  }

  async function restoreBackup(id: string) {
    setWorking(`restore:${id}`);
    setError("");
    setNotice("");
    try {
      const { current, revision } = await saveCurrentState();
      const response = await fetch("/api/backups", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "If-Match": revision },
        body: JSON.stringify({ id }),
      });
      const payload = await readPayload(response) as {
        state?: unknown;
        revision?: string;
        safetyBackup?: DataBackup;
        error?: string;
      };
      if (!response.ok || !payload.state || typeof payload.revision !== "string") {
        throw new Error(payload.error || "未能确认恢复结果，请重新读取本地数据。");
      }
      onApplyPortfolio(upgradeStoredPortfolio(payload.state), payload.revision, current);
      setRestoreId(null);
      setNotice(payload.safetyBackup ? "已经恢复到所选备份；恢复前的数据也已自动另存一份。" : "已经从所选备份恢复计划。");
      await loadBackups();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "未能确认恢复结果，请重新读取本地数据。");
    } finally {
      setWorking("");
    }
  }

  async function deleteBackup(id: string) {
    setWorking(`delete:${id}`);
    setError("");
    try {
      const response = await fetch("/api/backups", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const payload = await readPayload(response) as { error?: string };
      if (!response.ok) throw new Error(payload.error || "备份暂时无法删除。");
      setBackups((current) => current.filter((backup) => backup.id !== id));
      setDeleteId(null);
      setNotice("这个备份点及其文件副本已经删除。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "备份暂时无法删除。");
    } finally {
      setWorking("");
    }
  }

  function downloadDataCopy() {
    const exportedAt = new Date().toISOString();
    const payload = JSON.stringify({
      product: "博望之火",
      version: APP_RELEASE.version,
      exportedAt,
      timeZone: BEIJING_TIME_ZONE,
      portfolio,
    }, null, 2);
    const url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `博望之火-数据副本-${todayIso()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice("数据副本已开始下载；心迹图片与总结文档原文件请以完整备份为准。");
  }

  async function downloadPlanWord() {
    setWorking("word-export");
    setError("");
    setNotice("");
    try {
      if (!exportRange.start || !exportRange.end || exportRange.start > exportRange.end) {
        throw new Error("请确认 Word 文档的记录起止日期。");
      }
      const { downloadPlanAnalysisWord } = await import("./lib/plan-word-export");
      const filename = await downloadPlanAnalysisWord(state, {
        rangeStart: exportRange.start,
        rangeEnd: exportRange.end,
        onProgress: (message: string) => setNotice(message),
      });
      setNotice(`可编辑 Word 已开始下载：${filename}`);
    } catch (caught) {
      setNotice("");
      setError(caught instanceof Error ? caught.message : "Word 文档暂时无法生成，请稍后重试。");
    } finally {
      setWorking("");
    }
  }

  async function chooseImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setNotice("");
    if (file.size > 10 * 1024 * 1024) {
      setError("数据文件超过 10 MB，无法导入。请确认选择的是博望之火 JSON 数据副本。");
      return;
    }
    try {
      const parsed = JSON.parse(await file.text()) as { portfolio?: unknown; state?: unknown } | unknown;
      const candidate = parsed && typeof parsed === "object" && "portfolio" in parsed
        ? (parsed as { portfolio: unknown }).portfolio
        : parsed && typeof parsed === "object" && "state" in parsed
          ? (parsed as { state: unknown }).state
          : parsed;
      if (!looksLikePlanPortfolio(candidate) && !isImportableAppState(candidate)) {
        throw new Error("invalid backup");
      }
      setPendingImport({ name: file.name, portfolio: upgradeStoredPortfolio(candidate) });
    } catch {
      setError("无法识别这个文件。请选择由“下载数据副本”生成的 JSON 文件。");
    }
  }

  async function applyImport() {
    if (!pendingImport) return;
    setWorking("import");
    setError("");
    try {
      const { current, revision: backupRevision } = await createBackup("before_import");
      if (getCurrentPortfolio() !== current) throw new Error("本页在备份期间已有修改，请同步后重试导入。");
      const imported = upgradeStoredPortfolio(pendingImport.portfolio);
      const response = await persistPortfolio(imported, backupRevision);
      const { revision } = await response.json() as { revision: string };
      onApplyPortfolio(imported, revision, current);
      setPendingImport(null);
      setNotice("数据副本已经导入；导入前的数据也已自动备份。");
      await loadBackups();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "数据没有导入，请稍后重试。");
    } finally {
      setWorking("");
    }
  }

  const reasonLabel = (reason: DataBackup["reason"]) =>
    reason === "manual" ? "手动备份" : reason === "before_restore" ? "恢复前保护" : "导入前保护";

  return (
    <ModalShell
      title="数据与版本中心"
      eyebrow="备份、恢复与版本"
      onClose={onClose}
      busy={Boolean(working)}
      className="data-center-modal"
    >
      <div className="data-center-content">
        <section className="release-card">
          <div>
            <span>当前软件版本</span>
            <strong>第 {APP_RELEASE.version} 版</strong>
            <p>{APP_RELEASE.name} · {APP_RELEASE.date}</p>
          </div>
          <i className={syncState}>{syncState === "saved" ? "数据已同步" : syncState === "offline" ? "同步异常" : "正在同步"}</i>
        </section>

        <section className="backup-section cloud-backups">
          <header>
            <div>
              <span>完整备份点</span>
              <h3>同时保存数据、心迹图片与计划总结</h3>
              <p>恢复前会自动再备份一次当前状态，避免覆盖后无法返回。保留最近 30 个备份点，新备份成功后清理较旧备份及其副本；单次最多核验 220 个图片与总结附件。</p>
            </div>
            <button className="primary-action" onClick={handleCreateBackup} disabled={Boolean(working)}>
              {working === "create" ? "正在完整备份…" : "＋ 创建完整备份"}
            </button>
          </header>

          {loading ? (
            <div className="backup-empty">正在读取备份记录…</div>
          ) : backups.length ? (
            <div className="backup-list">
              {backups.map((backup) => (
                <article key={backup.id}>
                  <div className="backup-main">
                    <span>{reasonLabel(backup.reason)} · 第 {backup.appVersion} 版</span>
                    <strong>{backup.label}</strong>
                    <small className={`backup-integrity ${backupCompleteness(backup.stats).status}`}>{backupCompleteness(backup.stats).label}</small>
                    <time>{formatBackupTime(backup.createdAt)}（北京时间）</time>
                  </div>
                  <div className="backup-stats">
                    <span><b>{backup.stats.plans || 1}</b> 个总计划</span>
                    <span><b>{backup.stats.goals}</b> 个目标</span>
                    <span><b>{backup.stats.logs}</b> 条记录</span>
                    <span><b>{backup.stats.heartTraces}</b> 篇心迹</span>
                    <span className={backup.stats.images === backup.stats.copiedImages ? "complete" : "warning"}>
                      <b>{backup.stats.copiedImages}/{backup.stats.images}</b> 张图片
                    </span>
                    {(backup.stats.documents || 0) > 0 && (
                      <span className={backup.stats.documents === backup.stats.copiedDocuments ? "complete" : "warning"}>
                        <b>{backup.stats.copiedDocuments || 0}/{backup.stats.documents}</b> 份总结
                      </span>
                    )}
                  </div>
                  <div className="backup-actions">
                    {deleteId === backup.id ? (
                      <>
                        <span>确认永久删除？</span>
                        <button onClick={() => setDeleteId(null)}>保留</button>
                        <button className="danger" onClick={() => deleteBackup(backup.id)} disabled={Boolean(working)}>确认删除</button>
                      </>
                    ) : restoreId === backup.id ? (
                      <>
                        <span>恢复会替换全部总计划。当前状态会先自动备份；历史备份的附件将重新核验。</span>
                        <button onClick={() => setRestoreId(null)}>取消</button>
                        <button className="restore" onClick={() => restoreBackup(backup.id)} disabled={Boolean(working)}>
                          {working === `restore:${backup.id}` ? "正在恢复…" : "确认恢复"}
                        </button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => setDeleteId(backup.id)}>删除</button>
                        <button className="restore" onClick={() => setRestoreId(backup.id)}>恢复这个备份</button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="backup-empty">
              <strong>还没有完整备份</strong>
              <p>现在创建第一份，作为数据、图片与计划总结的初始恢复点。</p>
            </div>
          )}
        </section>

        <section className="backup-section analysis-export">
          <header>
            <div>
              <span>计划分析文档</span>
              <h3>导出当前总计划的可编辑 Word</h3>
              <p>只读取现有数据，不调用 DeepSeek；当前仅导出“{state.plan.name}”，不会混入其他总计划。</p>
            </div>
            <button
              className="word-export-action"
              onClick={downloadPlanWord}
              disabled={Boolean(working)}
            >
              {working === "word-export" ? "正在生成 Word…" : "导出计划分析 Word"}
            </button>
          </header>

          <div className="analysis-export-body">
            <div className="analysis-export-range">
              <label>
                <span>记录开始</span>
                <input
                  type="date"
                  value={exportRange.start}
                  min={state.plan.start}
                  max={state.plan.end}
                  onChange={(event) => setExportRange({ ...exportRange, start: event.target.value })}
                />
              </label>
              <i>至</i>
              <label>
                <span>记录结束</span>
                <input
                  type="date"
                  value={exportRange.end}
                  min={state.plan.start}
                  max={state.plan.end}
                  onChange={(event) => setExportRange({ ...exportRange, end: event.target.value })}
                />
              </label>
            </div>
            <div className="analysis-export-includes" aria-label="Word 文档包含内容">
              <span>计划总览</span>
              <span>目标与权重</span>
              <span>阶段安排</span>
              <span>每日汇总</span>
              <span>紧凑推进明细</span>
              <span>计划期间心迹与图片</span>
              <span>已上传的计划总结</span>
              <span>复盘提纲</span>
            </div>
            <p className="analysis-export-privacy">
              心迹按当前总计划的完整起止日期收录（含图片），不受上方记录区间缩短影响；有计划总结时一并加入。Word 总结提取正文、表格与图片，PDF 附原页和可提取文字。不导出 API Key、登录凭据、激励库与 AI 共享记忆。
            </p>
          </div>
        </section>

        <section className="backup-section offline-copy">
          <header>
            <div>
              <span>离线数据副本</span>
              <h3>下载或导入 JSON 文件</h3>
              <p>适合额外保存在电脑中；它包含全部总计划、文字数据和文件索引，图片与总结原文件仍以完整备份为准。</p>
            </div>
            <div>
              <button onClick={downloadDataCopy}>下载数据副本</button>
              <label>
                导入数据副本
                <input type="file" accept=".json,application/json" disabled={Boolean(working)} onChange={chooseImportFile} />
              </label>
            </div>
          </header>
          <section className="local-copies" ref={localCopies} tabIndex={-1} aria-labelledby="local-copies-title">
            <h4 id="local-copies-title">浏览器本地副本</h4>
            <UnsentDraftDownloads savedPortfolio={syncState === "saved" ? portfolio : loadedPortfolio} />
          </section>
          {pendingImport && (
            <div className="import-confirm">
              <div>
                <strong>准备导入：{pendingImport.name}</strong>
                <p>导入前会自动创建完整备份；确认后才会替换当前数据。</p>
              </div>
              <button onClick={() => setPendingImport(null)}>取消</button>
              <button className="restore" onClick={applyImport} disabled={Boolean(working)}>
                {working === "import" ? "正在导入…" : "确认导入"}
              </button>
            </div>
          )}
        </section>

        {(error || notice) && (
          <p className={`data-center-message ${error ? "error" : "success"}`} role="status">
            {error || notice}
          </p>
        )}
      </div>
    </ModalShell>
  );
}

function MotivationLibraryModal({
  library,
  onClose,
  onChange,
}: {
  library: MotivationItem[];
  onClose: () => void;
  onChange: (library: MotivationItem[]) => void;
}) {
  const emptyForm = (): MotivationItem => ({
    id: uid("motivation"),
    kind: "自写",
    text: "",
    source: "",
    action: "",
  });
  const [form, setForm] = useState<MotivationItem | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase("zh-CN");
  const visibleLibrary = normalizedQuery
    ? library.filter((item) =>
        [item.text, item.source, item.action]
          .join("\n")
          .toLocaleLowerCase("zh-CN")
          .includes(normalizedQuery),
      )
    : library;

  function startNew() {
    setForm(emptyForm());
    setIsNew(true);
    setDeleteConfirmId(null);
  }

  function startEdit(item: MotivationItem) {
    setForm({ ...item });
    setIsNew(false);
    setDeleteConfirmId(null);
  }

  function cancelEdit() {
    setForm(null);
    setIsNew(false);
  }

  function saveItem(event: FormEvent) {
    event.preventDefault();
    if (!form?.text.trim()) return;
    const nextItem = {
      ...form,
      text: form.text.trim(),
      source: form.source.trim(),
      action: form.action.trim(),
    };
    onChange(
      isNew
        ? [...library, nextItem]
        : library.map((item) => (item.id === nextItem.id ? nextItem : item)),
    );
    cancelEdit();
  }

  function deleteItem(id: string) {
    onChange(library.filter((item) => item.id !== id));
    if (form?.id === id) cancelEdit();
    setDeleteConfirmId(null);
  }

  function restoreDefaults() {
    onChange(DEFAULT_MOTIVATIONS.map((item) => ({ ...item })));
    setDeleteConfirmId(null);
    cancelEdit();
  }

  return (
    <ModalShell
      title="管理每日激励"
      eyebrow="个人内容库"
      onClose={onClose}
      className="motivation-library-modal"
    >
      <div className="motivation-manager">
        <div className="motivation-manager-head">
          <div>
            <strong>{library.length} 条内容</strong>
            <p>每天自动选取一条，也可以随时“换一句”。所有内容都能自己修改。</p>
          </div>
          <button className="primary-action" onClick={startNew}>
            ＋ 新增激励
          </button>
        </div>

        {form && (
          <form className="motivation-editor" onSubmit={saveItem}>
            <header>
              <div>
                <span>{isNew ? "新增内容" : "修改内容"}</span>
                <h3>{isNew ? "写下一条新的激励" : "编辑这条激励的全部内容"}</h3>
              </div>
              <button type="button" onClick={cancelEdit}>取消</button>
            </header>
            <div className="motivation-editor-grid">
              <label>
                <span>内容类型</span>
                <select
                  value={form.kind}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      kind: event.target.value as MotivationKind,
                    })
                  }
                >
                  <option value="自写">自写</option>
                  <option value="名言">名言</option>
                  <option value="事迹">人物札记</option>
                </select>
              </label>
              <label>
                <span>作者或出处（可选）</span>
                <input
                  value={form.source}
                  placeholder="例如：《论语·泰伯》 / 人物传记或演讲"
                  onChange={(event) =>
                    setForm({ ...form, source: event.target.value })
                  }
                />
              </label>
            </div>
            <label>
              <span>激励内容</span>
              <textarea
                required
                rows={4}
                value={form.text}
                placeholder="写下一句话、一则人物札记，或你此刻真正想提醒自己的内容。"
                onChange={(event) =>
                  setForm({ ...form, text: event.target.value })
                }
              />
            </label>
            <label>
              <span>行动启示（可选）</span>
              <textarea
                rows={2}
                value={form.action}
                placeholder="这段内容希望提醒你采取什么行动？"
                onChange={(event) =>
                  setForm({ ...form, action: event.target.value })
                }
              />
            </label>
            <footer>
              <button type="button" onClick={cancelEdit}>取消</button>
              <button className="primary-action" type="submit">保存内容</button>
            </footer>
          </form>
        )}

        {library.length > 0 && (
          <label className="motivation-library-search">
            <span>检索内容库</span>
            <input
              type="search"
              value={query}
              placeholder="搜索原文、出处或行动启示"
              onChange={(event) => setQuery(event.target.value)}
            />
            <small>显示 {visibleLibrary.length} / {library.length} 条</small>
          </label>
        )}

        {library.length ? (
          visibleLibrary.length ? (
            <div className="motivation-library-list">
            {visibleLibrary.map((item, index) => (
              <article
                className={form?.id === item.id ? "active" : ""}
                key={item.id}
              >
                <div className="motivation-library-index">
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <i>{item.kind === "事迹" ? "人物札记" : item.kind}</i>
                </div>
                <div className="motivation-library-copy">
                  <blockquote>{item.text}</blockquote>
                  <p>{item.source || "由我写下"}</p>
                  {item.action && <small>行动启示：{item.action}</small>}
                </div>
                <div className="motivation-library-actions">
                  <button onClick={() => startEdit(item)}>编辑</button>
                  {deleteConfirmId === item.id ? (
                    <>
                      <button
                        className="danger"
                        onClick={() => deleteItem(item.id)}
                      >
                        确认删除
                      </button>
                      <button onClick={() => setDeleteConfirmId(null)}>取消</button>
                    </>
                  ) : (
                    <button
                      className="danger-text"
                      onClick={() => setDeleteConfirmId(item.id)}
                    >
                      删除
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          ) : (
            <div className="motivation-search-empty">
              <strong>没有找到相关内容</strong>
              <p>换一个关键词，或清除搜索后查看全部 {library.length} 条。</p>
              <button onClick={() => setQuery("")}>清除搜索</button>
            </div>
          )
        ) : (
          <div className="motivation-library-empty">
            <span>✦</span>
            <strong>还没有激励内容</strong>
            <p>可以添加第一条自己的内容，也可以恢复系统内置的名言与人物札记。</p>
            <div>
              <button className="primary-action" onClick={startNew}>添加第一条</button>
              <button onClick={restoreDefaults}>恢复内置内容</button>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}

type DailyRecommendationApiResponse = {
  content: string;
  advisor: string;
  source: "ai";
};

function DailyRecommendationModal({
  initial,
  sharedContext,
  onClose,
  onSave,
  onAiIssue,
  onRemember,
}: {
  initial: DailyRecommendation;
  sharedContext: SharedPlanContext;
  onClose: () => void;
  onSave: (recommendation: DailyRecommendation) => void;
  onAiIssue: (issue: AiServiceIssue | null) => void;
  onRemember: (
    entries: Array<{
      source: AiMemorySource;
      role: "user" | "assistant";
      content: string;
      goalId?: string;
    }>,
  ) => void;
}) {
  const [content, setContent] = useState(initial.content);
  const [advisor, setAdvisor] = useState(initial.advisor);
  const [source, setSource] = useState<DailyRecommendation["source"]>(
    initial.source,
  );
  const [instruction, setInstruction] = useState("");
  const [asking, setAsking] = useState(false);
  const [serviceIssue, setServiceIssue] = useState<AiServiceIssue | null>(null);
  const [error, setError] = useState("");

  async function askAi() {
    if (!content.trim()) return;
    setAsking(true);
    setError("");
    setServiceIssue(null);
    try {
      const response = await fetch("/api/daily-recommendation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: initial.date,
          currentContent: content,
          instruction: instruction.trim(),
          sharedContext,
        }),
      });
      const payload = (await response.json()) as
        | DailyRecommendationApiResponse
        | { error?: string; issue?: AiServiceIssue };
      if (!response.ok || !("content" in payload)) {
        const failure = payload as { error?: string; issue?: AiServiceIssue };
        if (failure.issue) {
          setServiceIssue(failure.issue);
          onAiIssue(failure.issue);
        }
        setError(failure.error || "AI 暂时无法调整，但你仍可手动编辑并保存。");
        return;
      }
      setContent(payload.content);
      setAdvisor(payload.advisor);
      setSource("ai");
      setInstruction("");
      setServiceIssue(null);
      onAiIssue(null);
      onRemember([
        {
          source: "daily-recommendation",
          role: "user",
          content: instruction.trim()
            ? `当前今日安排：${content}\n调整要求：${instruction.trim()}`
            : `请评估并调整今天的安排：${content}`,
        },
        {
          source: "daily-recommendation",
          role: "assistant",
          content: `今日安排：${payload.content}\n参谋判断：${payload.advisor}`,
        },
      ]);
    } catch {
      setError("AI 暂时无法调整，但你仍可手动编辑并保存。");
    } finally {
      setAsking(false);
    }
  }

  function save() {
    const finalContent = content.trim();
    if (!finalContent) return;
    const finalSource = source === "ai" ? "ai" : "manual";
    const recommendation: DailyRecommendation = {
      date: initial.date,
      content: finalContent,
      advisor:
        advisor.trim() ||
        "这是你为今天确认的安排。完成后再用实际记录校准后续节奏。",
      source: finalSource,
      updatedAt: new Date().toISOString(),
    };
    if (finalSource === "manual") {
      onRemember([
        {
          source: "manual",
          role: "user",
          content: `我确认的今日安排：${finalContent}`,
        },
      ]);
    }
    onSave(recommendation);
  }

  return (
    <ModalShell
      title="调整今日推荐"
      eyebrow="同一计划参谋"
      onClose={onClose}
      className="daily-recommendation-modal"
    >
      <div className="modal-form daily-recommendation-form">
        <section className="shared-memory-note">
          <span>共享计划记忆</span>
          <p>这里与规划台、每日进度估算使用同一个 DeepSeek 模型，并读取同一份计划、进度、近期记录与已保存的关键对话。</p>
        </section>

        <label>
          <span>今天准备完成什么</span>
          <textarea
            rows={6}
            value={content}
            placeholder="每行写一个具体动作，例如：核对 3 张观察卡"
            onChange={(event) => {
              setContent(event.target.value);
              setSource("manual");
              setAdvisor(
                "这是你正在手动调整的版本。可以直接保存；若要检查它是否有利于按期完成，请再让 AI 评估一次。",
              );
            }}
          />
          <small className="field-help">可以直接修改并保存，不需要调用 AI。</small>
        </label>

        <label>
          <span>告诉 AI 怎么调整（可选）</span>
          <textarea
            rows={3}
            value={instruction}
            placeholder="例如：今天只有 30 分钟，先核对东段步道的观察卡。"
            onChange={(event) => setInstruction(event.target.value)}
          />
        </label>

        <div className="recommendation-ai-action">
          <button
            type="button"
            className="advice-button"
            onClick={askAi}
            disabled={asking || !content.trim()}
          >
            {asking ? "计划参谋正在判断…" : "让 AI 评估并调整"}
          </button>
          <small>每次点击调用一次 DeepSeek API；打开窗口和手动保存不会调用。</small>
        </div>

        {serviceIssue ? (
          <AiInlineNotice issue={serviceIssue} />
        ) : (
          error && <p className="advice-error">{error}</p>
        )}

        <section className="recommendation-advisor">
          <span>{source === "ai" ? "AI 参谋判断" : "当前说明"}</span>
          <p>{advisor}</p>
        </section>

        <footer className="modal-footer">
          <button type="button" onClick={onClose}>取消</button>
          <button
            type="button"
            className="primary-action"
            onClick={save}
            disabled={!content.trim()}
          >
            保存今日安排
          </button>
        </footer>
      </div>
    </ModalShell>
  );
}

function LogModal({
  goals,
  plan,
  logs,
  sharedContext,
  initial,
  defaultDate,
  defaultGoalId,
  onClose,
  onSave,
  onAiIssue,
  onRemember,
}: {
  goals: Goal[];
  plan: Plan;
  logs: DailyLog[];
  sharedContext: SharedPlanContext;
  initial?: DailyLog;
  defaultDate: string;
  defaultGoalId: string | null;
  onClose: () => void;
  onSave: (log: DailyLog) => void;
  onAiIssue: (issue: AiServiceIssue | null) => void;
  onRemember: (
    entries: Array<{
      source: AiMemorySource;
      role: "user" | "assistant";
      content: string;
      goalId?: string;
    }>,
  ) => void;
}) {
  const [form, setForm] = useState({
    date: initial?.date || defaultDate,
    goalId: initial?.goalId || defaultGoalId || goals[0]?.id || "",
    duration: numericDraft(initial?.duration, "60"),
    amount: numericDraft(initial?.amount),
    content: initial?.content || "",
    reflection: initial?.reflection || "",
    selfEstimate: numericDraft(initial?.selfEstimate),
    confirmed: numericDraft(initial?.confirmed),
  });
  const [advice, setAdvice] = useState<Advice | null>(
    initial
      ? {
          low: initial.aiLow,
          high: initial.aiHigh,
          recommended: initial.confirmed,
          rationale: initial.rationale,
          nextStep: initial.nextStep,
          source: initial.adviceSource,
        }
      : null,
  );
  const [asking, setAsking] = useState(false);
  const [serviceIssue, setServiceIssue] = useState<AiServiceIssue | null>(null);
  const [adviceError, setAdviceError] = useState("");
  const goal = goals.find((item) => item.id === form.goalId);
  const quantityMode = Boolean(goal && goalMeasurementMode(goal) === "quantity");
  const enteredAmount = parsedNumericDraft(form.amount);
  const automaticQuantityProgress =
    goal && quantityMode && enteredAmount !== null
      ? quantityProgressPercent(goal, enteredAmount)
      : null;
  const automaticPlanContribution =
    goal && automaticQuantityProgress !== null
      ? automaticQuantityProgress * goal.weight / 100
      : null;

  async function askAdvice() {
    if (!goal || quantityMode || form.content.trim().length < 4) return;
    setAsking(true);
    setAdviceError("");
    setServiceIssue(null);
    try {
      const response = await fetch("/api/advice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan,
          goal,
          amount: numericValue(form.amount),
          duration: numericValue(form.duration),
          content: form.content,
          reflection: form.reflection,
          selfEstimate: numericValue(form.selfEstimate),
          focusedGoalContext: focusedGoalAiContext(goal, sharedContext),
        }),
      });
      const payload = (await response.json()) as Advice | { error?: string };
      if (!response.ok || !("recommended" in payload)) {
        throw new Error("error" in payload && payload.error ? payload.error : "advice failed");
      }
      const next: Advice = payload;
      setServiceIssue(next.serviceIssue || null);
      onAiIssue(next.serviceIssue || null);
      setAdvice(next);
      setForm((current) => ({
        ...current,
        confirmed: numericDraft(next.recommended),
      }));
      onRemember([
        {
          source: "progress-advice",
          role: "user",
          goalId: goal.id,
          content: `${goal.name}：${form.content.trim() || `投入 ${numericValue(form.duration)} 分钟${parsedNumericDraft(form.amount) !== null ? `，完成 ${numericValue(form.amount)}${goal.unit}` : ""}`}${form.reflection ? `；总结：${form.reflection}` : ""}`,
        },
        {
          source: "progress-advice",
          role: "assistant",
          goalId: goal.id,
          content: `${next.rationale} 下一步：${next.nextStep}`,
        },
      ]);
    } catch (error) {
      setAdviceError(
        error instanceof Error && error.message !== "advice failed"
          ? error.message
          : "暂时无法取得参考值。你填写的内容仍然保留，可以稍后再试。",
      );
    } finally {
      setAsking(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const confirmed = parsedNumericDraft(form.confirmed);
    if (!goal || (quantityMode ? automaticQuantityProgress === null : confirmed === null)) return;
    const finalConfirmed = quantityMode
      ? automaticQuantityProgress || 0
      : clamp(confirmed || 0);
    const resolvedAdvice: Advice = quantityMode ? {
      low: finalConfirmed,
      high: finalConfirmed,
      recommended: finalConfirmed,
      rationale: `按实际完成 ${roundGoalAmount(goal, numericValue(form.amount))} ${goal.unit} ÷ 总目标 ${roundGoalAmount(goal, goal.target)} ${goal.unit} 自动计算。`,
      nextStep: "继续记录实际完成数量；总目标量改变时，历史进度会自动按新标准重算。",
      source: "rule",
    } : advice || {
      low: finalConfirmed,
      high: finalConfirmed,
      recommended: finalConfirmed,
      rationale: "本次未调用 DeepSeek，最终进度由用户直接确认。",
      nextStep: "继续按实际完成情况记录；需要校准时，再补充成果说明并获取 AI 参考。",
      source: "rule",
    };
    onSave({
      id: initial?.id || uid("log"),
      ...form,
      duration: numericValue(form.duration),
      amount: numericValue(form.amount),
      selfEstimate: quantityMode ? finalConfirmed : numericValue(form.selfEstimate),
      confirmed: finalConfirmed,
      aiLow: resolvedAdvice.low,
      aiHigh: resolvedAdvice.high,
      rationale: resolvedAdvice.rationale,
      nextStep: resolvedAdvice.nextStep,
      adviceSource: resolvedAdvice.source,
    });
  }

  return (
    <ModalShell title={initial ? "修改学习记录" : "记录学习成果"} eyebrow="每日记录" onClose={onClose}>
      <form className="modal-form" onSubmit={submit}>
        <div className="field-row two">
          <label>
            <span>日期</span>
            <input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
          </label>
          <label>
            <span>属于哪个目标</span>
            <select value={form.goalId} onChange={(event) => {
              setForm({
                ...form,
                goalId: event.target.value,
                amount: "",
                selfEstimate: "",
                confirmed: "",
              });
              setAdvice(null);
            }}>
              {goals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        </div>

        {goal && goalMeasurementMode(goal) === "judgment" && (
          <section className={`goal-context-note ${goal.understanding ? "synced" : "pending"}`}>
            <span>{goal.understanding ? "本次 AI 使用规划中的统一目标理解" : "本次 AI 将优先读取与该目标相关的规划对话"}</span>
            <p>
              {goal.understanding
                ? `${goal.understanding.summary} 完成边界：${goal.understanding.completionDefinition}`
                : "在“规划”中重新分析并确认草案后，会进一步保存完成定义、计入范围、证据标准和进度锚点，使之后的估算口径更加稳定。"}
            </p>
          </section>
        )}

        <div className="field-row two">
          <label>
            <span>投入时长（分钟）</span>
            <input
              type="number"
              min="0"
              inputMode="decimal"
              placeholder="例如：60"
              value={form.duration}
              onFocus={selectNumericInput}
              onChange={(event) =>
                setForm({ ...form, duration: event.target.value })
              }
            />
          </label>
          <label>
            <span>完成数量{goal ? `（${goal.unit}）` : ""}</span>
            <input
              type="number"
              min="0"
              step="0.1"
              inputMode="decimal"
              placeholder="可留空"
              value={form.amount}
              onFocus={selectNumericInput}
              onChange={(event) => {
                const nextAmount = event.target.value;
                const parsedAmount = parsedNumericDraft(nextAmount);
                const nextProgress =
                  goal && quantityMode && parsedAmount !== null
                    ? quantityProgressPercent(goal, parsedAmount)
                    : null;
                setForm({
                  ...form,
                  amount: nextAmount,
                  selfEstimate: quantityMode ? numericDraft(nextProgress) : form.selfEstimate,
                  confirmed: quantityMode ? numericDraft(nextProgress) : form.confirmed,
                });
                setAdvice(null);
              }}
            />
          </label>
        </div>

        <label>
          <span>今天完成了什么（可选）</span>
          <textarea
            rows={4}
            placeholder="需要留痕或获取 AI 参考时再填写，例如：学习第 51—100 页，完成例题。"
            value={form.content}
            onChange={(event) => {
              setForm({ ...form, content: event.target.value });
              setAdvice(null);
            }}
          />
          <small className="field-help">不填写也能直接确认并保存最终进度。</small>
        </label>

        <label>
          <span>一句总结或阻碍（可选）</span>
          <textarea
            rows={2}
            placeholder="哪里理解得更清楚？哪里仍然卡住？"
            value={form.reflection}
            onChange={(event) => setForm({ ...form, reflection: event.target.value })}
          />
        </label>

        {quantityMode && goal ? (
          <section className="quantity-auto-estimate">
            <div>
              <span>按实际数量自动预估</span>
              <strong>
                {automaticQuantityProgress === null
                  ? "填写完成数量后立即显示"
                  : `本目标 +${round(automaticQuantityProgress, automaticQuantityProgress < 1 ? 2 : 1)}%`}
              </strong>
              <p>
                {automaticPlanContribution === null
                  ? `计算公式：本次完成数量 ÷ ${roundGoalAmount(goal, goal.target)} ${goal.unit}`
                  : `折算总计划贡献 +${round(automaticPlanContribution, automaticPlanContribution < 1 ? 2 : 1)}%；无需调用 DeepSeek。`}
              </p>
            </div>
            <span className="quantity-rule-badge">规则计算</span>
          </section>
        ) : (
          <div className="estimate-line">
            <label>
              <span>我的初步估算</span>
              <div className="number-suffix">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  inputMode="decimal"
                  placeholder="可留空"
                  value={form.selfEstimate}
                  onFocus={selectNumericInput}
                  onChange={(event) =>
                    setForm({ ...form, selfEstimate: event.target.value })
                  }
                />
                <i>%</i>
              </div>
            </label>
            <div className="ai-advice-action">
              <button
                type="button"
                className="advice-button"
                onClick={askAdvice}
                disabled={asking || form.content.trim().length < 4}
              >
                {asking ? "AI 正在估算…" : "获取 AI 参考值（可选）"}
              </button>
              <small>
                {form.content.trim().length < 4
                  ? "判断型目标需先写明本次实际成果，避免只按耗时猜测。"
                  : "仅点击此按钮时调用一次 DeepSeek API"}
              </small>
            </div>
          </div>
        )}

        {serviceIssue ? (
          <AiInlineNotice issue={serviceIssue} fallbackAvailable />
        ) : (
          adviceError && <p className="advice-error">{adviceError}</p>
        )}

        {advice && (
          <section className="advice-result">
            <header>
              <span>{advice.source === "ai" ? "AI 参考" : "基础估算"}</span>
              <strong>建议 {advice.low}%—{advice.high}%</strong>
            </header>
            <p>{advice.rationale}</p>
            <div><b>下一步</b><span>{advice.nextStep}</span></div>
          </section>
        )}

        <div className={`confirm-estimate ${quantityMode ? "automatic" : ""}`}>
          <div>
            <span>{quantityMode ? "最终值由数量确定" : "最终由你确认"}</span>
            <p>
              {quantityMode
                ? "修改完成数量即可同步修正；若要校正既往累计结果，请使用目标页的进度校准。"
                : "无需等待 AI，可以直接填写；参考值也不会限制你的最终判断。"}
            </p>
          </div>
          <label className="number-suffix large">
            <input
              type="number"
              min="0"
              max="100"
              step="0.1"
              inputMode="decimal"
              placeholder={quantityMode ? "等待数量" : "直接填写"}
              value={quantityMode ? numericDraft(automaticQuantityProgress) : form.confirmed}
              readOnly={quantityMode}
              onFocus={selectNumericInput}
              onChange={(event) =>
                setForm({ ...form, confirmed: event.target.value })
              }
            />
            <i>%</i>
          </label>
        </div>

        <footer className="modal-footer">
          <button type="button" onClick={onClose}>取消</button>
          <button
            className="primary-action"
            type="submit"
            disabled={quantityMode
              ? automaticQuantityProgress === null
              : parsedNumericDraft(form.confirmed) === null}
          >
            确认并保存记录
          </button>
        </footer>
      </form>
    </ModalShell>
  );
}

type GoalDayHistory = {
  date: string;
  duration: number;
  amount: number;
  confirmed: number;
  contribution: number;
  workProgress: number;
  adjustmentProgress: number;
  logs: DailyLog[];
};

function GoalHistoryModal({
  goal,
  state,
  currentProgress,
  onClose,
}: {
  goal?: Goal;
  state: AppState;
  currentProgress: number;
  onClose: () => void;
}) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const heatmapScroll = useRef<HTMLDivElement>(null);
  const goalId = goal?.id || "";
  const goalLogs = state.logs
    .filter((log) => log.goalId === goalId)
    .sort((a, b) => a.date.localeCompare(b.date));
  const dailyMap = new Map<string, GoalDayHistory>();

  goalLogs.forEach((log) => {
    const progress = progressPercentForLog(log, state.goals);
    const current = dailyMap.get(log.date) || {
      date: log.date,
      duration: 0,
      amount: 0,
      confirmed: 0,
      contribution: 0,
      workProgress: 0,
      adjustmentProgress: 0,
      logs: [],
    };
    current.duration += Math.max(0, log.duration || 0);
    current.amount += goal ? quantityAmountForLog(log, goal) : (log.amount || 0);
    current.confirmed += progress;
    current.contribution += weightedContributionForLog(log, state.goals);
    if (log.kind === "adjustment") {
      current.adjustmentProgress += progress;
    } else {
      current.workProgress += progress;
    }
    current.logs.push(log);
    dailyMap.set(log.date, current);
  });

  const dailyRows = Array.from(dailyMap.values())
    .map((day) => ({
      ...day,
      duration: round(day.duration),
      amount: goal ? roundGoalAmount(goal, day.amount) : round(day.amount),
      confirmed: round(day.confirmed),
      contribution: round(day.contribution),
      workProgress: round(day.workProgress),
      adjustmentProgress: round(day.adjustmentProgress),
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const totalDuration = dailyRows.reduce((sum, day) => sum + day.duration, 0);
  const planDates = enumerateIsoDates(state.plan.start, state.plan.end);
  const leadingHeatmapCells = mondayFirstWeekday(state.plan.start);
  const monthMarkers = planDates.flatMap((date, index) => index === 0 || date.slice(8) === "01" ? [{ date, column: Math.floor((index + leadingHeatmapCells) / 7) }] : []);
  const visibleMonthMarkers = monthMarkers.filter((item, index) => index === monthMarkers.length - 1 || monthMarkers[index + 1].column - item.column >= 3);
  const heatmapWeeks = Math.ceil((planDates.length + leadingHeatmapCells) / 7);
  function selectHeatmapDate(date: string) {
    setSelectedDate(date);
    const index = planDates.indexOf(date);
    if (index >= 0) heatmapScroll.current?.querySelector<HTMLButtonElement>(`[data-date="${date}"]`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: "auto" });
  }
  const orderedPhases = (() => {
    const roots = state.phases
      .filter((phase) => !phase.parentId)
      .sort((a, b) => a.start.localeCompare(b.start));
    const ordered = roots.flatMap((root) => [
      root,
      ...state.phases
        .filter((phase) => phase.parentId === root.id)
        .sort((a, b) => a.start.localeCompare(b.start)),
    ]);
    const included = new Set(ordered.map((phase) => phase.id));
    return [
      ...ordered,
      ...state.phases
        .filter((phase) => !included.has(phase.id))
        .sort((a, b) => a.start.localeCompare(b.start)),
    ];
  })();
  const phaseRows = orderedPhases.map((phase) => {
    const logs = goalLogs.filter(
      (log) => log.date >= phase.start && log.date <= phase.end,
    );
    return {
      phase,
      duration: logs.reduce((sum, log) => sum + Math.max(0, log.duration || 0), 0),
      progress: logs.reduce(
        (sum, log) => sum + progressPercentForLog(log, state.goals),
        0,
      ),
      contribution: logs.reduce(
        (sum, log) => sum + weightedContributionForLog(log, state.goals),
        0,
      ),
      days: new Set(logs.map((log) => log.date)).size,
    };
  });
  const maxPhaseDuration = Math.max(0, ...phaseRows.map((row) => row.duration));
  const selectedDay = selectedDate ? dailyMap.get(selectedDate) : undefined;

  if (!goal) return null;

  return (
    <ModalShell
      title={`「${goal.name}」历史进度`}
      eyebrow="目标档案"
      onClose={onClose}
      className="goal-history-modal"
    >
      <div className="goal-history-content">
        <section className="goal-history-summary" aria-label="目标历史摘要">
          <div>
            <span>当前累计进度</span>
            <strong>{round(currentProgress)}%</strong>
          </div>
          <div>
            <span>累计投入</span>
            <strong className="duration-value">{formatDuration(totalDuration)}</strong>
          </div>
          <div>
            <span>留下记录</span>
            <strong>{dailyRows.length} 天</strong>
          </div>
          <div>
            <span>已贡献总计划</span>
            <strong>{round(currentProgress * goal.weight / 100)}%</strong>
          </div>
        </section>

        <section className="goal-history-section goal-history-heatmap-section">
          <header>
            <div>
              <span>时间全貌</span>
              <h3>总计划投入热力图</h3>
            </div>
            <small>{formatDate(state.plan.start)} — {formatDate(state.plan.end)}</small>
          </header>
          <p className="goal-history-explanation">
            每个方格代表一天，按绝对投入时间每小时递进一档：未投入最浅，投入越久颜色越深。点击方格可查看当天汇总；只有进度校准而没有计时时，以橙色轮廓标出。未来日期用斜纹表示；月份标记用于定位，选中后可用方向键逐日或逐周移动。
          </p>
          <div className="heatmap-jump-controls">
            <button type="button" onClick={() => selectHeatmapDate(todayIso() < state.plan.start ? state.plan.start : todayIso() > state.plan.end ? state.plan.end : todayIso())}>定位今天</button>
            <label>定位月份<select defaultValue="" onChange={(event) => { if (event.target.value) selectHeatmapDate(event.target.value); }}><option value="">选择月份</option>{monthMarkers.map((item) => <option key={item.date} value={item.date}>{heartMonthLabel(item.date.slice(0, 7))}</option>)}</select></label>
          </div>
          <div className="goal-heatmap-shell">
            <div className="goal-heatmap-weekdays" aria-hidden="true">
              {['一', '二', '三', '四', '五', '六', '日'].map((day) => <span key={day}>{day}</span>)}
            </div>
            <div className="goal-heatmap-scroll" ref={heatmapScroll}>
              <div className="goal-heatmap-months" style={{ width: `${heatmapWeeks * 24}px` }} aria-label="热力图月份">{visibleMonthMarkers.map((item) => <span key={item.date} style={{ left: `${item.column * 24}px` }}>{item.date.slice(0, 7).replace("-", "/")}</span>)}</div>
              <div className="goal-heatmap-grid" role="grid" aria-label={`${goal.name}总计划投入热力图`}>
                {Array.from({ length: leadingHeatmapCells }).map((_, index) => (
                  <i className="goal-heatmap-blank" key={`blank-${index}`} aria-hidden="true" />
                ))}
                {planDates.map((date) => {
                  const day = dailyMap.get(date);
                  const duration = day?.duration || 0;
                  const level = hourlyHeatmapLevel(duration);
                  const hasProgress = Boolean(day && Math.abs(day.confirmed) > 0.0001);
                  return (
                    <button
                      type="button"
                      key={date}
                      role="gridcell"
                      data-date={date}
                      tabIndex={date === (selectedDate && planDates.includes(selectedDate) ? selectedDate : planDates.includes(todayIso()) ? todayIso() : state.plan.start) ? 0 : -1}
                      onKeyDown={(event) => {
                        const delta = event.key === "ArrowRight" ? 7 : event.key === "ArrowLeft" ? -7 : event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
                        if (!delta && event.key !== "Home" && event.key !== "End") return;
                        event.preventDefault();
                        const index = planDates.indexOf(date);
                        const next = event.key === "Home" ? 0 : event.key === "End" ? planDates.length - 1 : Math.max(0, Math.min(planDates.length - 1, index + delta));
                        selectHeatmapDate(planDates[next]);
                        heatmapScroll.current?.querySelector<HTMLButtonElement>(`[data-date="${planDates[next]}"]`)?.focus({ preventScroll: true });
                      }}
                      aria-selected={selectedDate === date}
                      className={`goal-heatmap-cell level-${level}${hasProgress ? " has-progress" : ""}${selectedDate === date ? " active" : ""}${date > todayIso() ? " future" : ""}${date === todayIso() ? " heatmap-today" : ""}`}
                      aria-label={`${formatFullDate(date)}${date > todayIso() ? "，尚未到来" : ""}，投入${formatDuration(duration)}，目标推进${signedPercent(day?.confirmed || 0)}`}
                      title={`${date}${date > todayIso() ? " · 尚未到来" : ""} · ${formatDuration(duration)} · ${signedPercent(day?.confirmed || 0)}`}
                      onClick={() => selectHeatmapDate(date)}
                    />
                  );
                })}
              </div>
            </div>
          </div>
          <div className="goal-heatmap-legend" aria-label="投入热力图颜色说明">
            {[
              { tone: 0, label: "未投入" },
              { tone: 1, label: "0–1h" },
              { tone: 2, label: "1–2h" },
              { tone: 3, label: "2–3h" },
              { tone: 4, label: "3–4h" },
              { tone: 5, label: ">4h" },
            ].map((item) => (
              <span className="goal-heatmap-legend-item" key={item.tone}>
                <i className={`level-${item.tone}`} />
                <b>{item.label}</b>
              </span>
            ))}
          </div>
          {selectedDate && (
            <div className="goal-heatmap-selection">
              <div>
                <span>{formatFullDate(selectedDate)}</span>
                <strong className="duration-value">{selectedDay ? formatDuration(selectedDay.duration) : "没有投入记录"}</strong>
              </div>
              <div>
                <span>完成数量</span>
                <strong>{round(selectedDay?.amount || 0)} {goal.unit}</strong>
              </div>
              <div>
                <span>目标推进</span>
                <strong>{signedPercent(selectedDay?.confirmed || 0)}</strong>
              </div>
              <div>
                <span>总计划贡献</span>
                <strong>{signedPercent(selectedDay?.contribution || 0)}</strong>
              </div>
            </div>
          )}
        </section>

        <section className="goal-history-section">
          <header>
            <div>
              <span>阶段归纳</span>
              <h3>各阶段投入情况</h3>
            </div>
            <small>按记录发生日期归入对应阶段</small>
          </header>
          {phaseRows.length ? (
            <div className="goal-phase-history-grid">
              {phaseRows.map(({ phase, duration, progress, contribution, days }) => {
                const intensity = maxPhaseDuration > 0
                  ? clamp(duration / maxPhaseDuration * 100)
                  : 0;
                return (
                  <article
                    key={phase.id}
                    className={phase.parentId ? "goal-phase-history-card child" : "goal-phase-history-card"}
                  >
                    <header>
                      <div>
                        <span>{phase.parentId ? "子阶段" : "主阶段"}</span>
                        <h4>{phase.name}</h4>
                      </div>
                      <small>{formatDate(phase.start)}—{formatDate(phase.end)}</small>
                    </header>
                    <div className="goal-phase-history-metrics">
                      <div><span>累计投入</span><strong className="duration-value">{formatDuration(duration)}</strong></div>
                      <div><span>有记录</span><strong>{days} 天</strong></div>
                      <div><span>目标推进</span><strong>{signedPercent(round(progress))}</strong></div>
                      <div><span>总计划贡献</span><strong>{signedPercent(round(contribution))}</strong></div>
                    </div>
                    <div className="goal-phase-intensity">
                      <span>相对投入强度</span>
                      <div><i style={{ width: `${intensity}%`, background: displayGoalColor(goal.color) }} /></div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="goal-history-empty">尚未创建阶段。创建阶段后，历史记录会自动按日期归入对应阶段。</div>
          )}
        </section>

        <section className="goal-history-section">
          <header>
            <div>
              <span>日期明细</span>
              <h3>逐日推进记录</h3>
            </div>
            <small>同一天多次记录已合并展示，并保留原始明细</small>
          </header>
          {dailyRows.length ? (
            <div className="goal-daily-history-list">
              {dailyRows.map((day) => (
                <article className="goal-daily-history-card" key={day.date}>
                  <header>
                    <div>
                      <span>{formatFullDate(day.date)}</span>
                      <small>{day.logs.length} 条记录</small>
                    </div>
                    <strong className={day.confirmed < 0 ? "negative" : ""}>{signedPercent(day.confirmed)}</strong>
                  </header>
                  <div className="goal-daily-history-metrics">
                    <div><span>投入</span><strong className="duration-value">{formatDuration(day.duration)}</strong></div>
                    <div><span>完成数量</span><strong>{day.amount} {goal.unit}</strong></div>
                    <div><span>目标推进</span><strong>{signedPercent(day.confirmed)}</strong></div>
                    <div><span>总计划贡献</span><strong>{signedPercent(day.contribution)}</strong></div>
                  </div>
                  {Math.abs(day.adjustmentProgress) > 0.0001 && (
                    <p className="goal-daily-history-breakdown">
                      日常推进 {signedPercent(day.workProgress)} · 进度校准 {signedPercent(day.adjustmentProgress)}
                    </p>
                  )}
                  <div className="goal-daily-log-details">
                    {day.logs.map((log) => (
                      <div key={log.id}>
                        <header>
                          <span className={log.kind === "adjustment" ? "adjustment" : "work"}>
                            {log.kind === "adjustment"
                              ? isLegacyQuantityAdjustment(log, goal)
                                ? "旧百分比校准 · 待确认"
                                : log.adjustmentMode === "quantity"
                                  ? "数量校准"
                                  : "进度校准"
                              : "日常推进"}
                          </span>
                          <small>
                            {formatDuration(log.duration || 0)} · {roundGoalAmount(goal, quantityAmountForLog(log, goal))} {goal.unit} · {signedPercent(progressPercentForLog(log, state.goals))}
                          </small>
                        </header>
                        {isLegacyQuantityAdjustment(log, goal) && (
                          <p className="legacy-log-note">
                            旧记录为 {signedPercent(log.confirmed)}，当前折算约 {roundGoalAmount(goal, quantityAmountForLog(log, goal))} {goal.unit}；请在日历中修改这条校准以确认实际数量。
                          </p>
                        )}
                        {log.content && <p>{log.content}</p>}
                        {log.reflection && <blockquote>{log.reflection}</blockquote>}
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="goal-history-empty">
              这个目标还没有历史记录。以后在“日历”中记录推进或校准目标进度后，这里会自动形成时间档案。
            </div>
          )}
        </section>
      </div>
    </ModalShell>
  );
}

function ProgressModal({
  goal,
  currentProgress,
  logs,
  onClose,
  onSave,
}: {
  goal?: Goal;
  currentProgress: number;
  logs: DailyLog[];
  onClose: () => void;
  onSave: (date: string, progress: number, note: string) => void;
}) {
  const quantityMode = goal ? goalMeasurementMode(goal) === "quantity" : false;
  const initialSnapshot = goal ? goalProgressSnapshot(goal, logs) : null;
  const [valueInput, setValueInput] = useState(
    numericDraft(
      quantityMode && goal
        ? roundGoalAmount(goal, initialSnapshot?.effectiveAmount || 0)
        : round(currentProgress),
    ),
  );
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  if (!goal) return null;
  const datedSnapshot = goalProgressSnapshot(
    goal,
    logs.filter((log) => log.date <= date),
  );
  const baseProgress = clamp(datedSnapshot.progress);
  const baseAmount = roundGoalAmount(goal, datedSnapshot.effectiveAmount);
  const parsedValue = parsedNumericDraft(valueInput);
  const desiredAmount = quantityMode
    ? roundGoalAmount(goal, clamp(parsedValue ?? baseAmount, 0, goal.target))
    : 0;
  const progress = quantityMode
    ? clamp(goal.target > 0 ? desiredAmount / goal.target * 100 : 0)
    : clamp(parsedValue ?? baseProgress);
  const amountDelta = quantityMode
    ? roundGoalAmount(goal, desiredAmount - datedSnapshot.effectiveAmount)
    : roundGoalAmount(goal, goal.target * (progress - baseProgress) / 100);
  const delta = round(progress - baseProgress);

  function changeDate(nextDate: string) {
    setDate(nextDate);
    const nextSnapshot = goalProgressSnapshot(
      goal,
      logs.filter((log) => log.date <= nextDate),
    );
    setValueInput(numericDraft(
      quantityMode
        ? roundGoalAmount(goal, nextSnapshot.effectiveAmount)
        : round(clamp(nextSnapshot.progress)),
    ));
  }

  return (
    <ModalShell title={`校准「${goal.name}」进度`} eyebrow="进度校准" onClose={onClose}>
      <form
        className="modal-form progress-calibration-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (parsedValue === null) return;
          onSave(date, progress, note);
        }}
      >
        <section className="progress-calibration-summary">
          <div>
            <span>{quantityMode ? "该日原累计数量" : "该日原累计进度"}</span>
            <strong>{quantityMode ? `${baseAmount} ${goal.unit}` : `${round(baseProgress)}%`}</strong>
          </div>
          <i>→</i>
          <div>
            <span>{quantityMode ? "校准后累计数量" : "校准后累计进度"}</span>
            <strong>{quantityMode ? `${desiredAmount} ${goal.unit}` : `${round(progress)}%`}</strong>
          </div>
        </section>

        <div className="progress-direct-input">
          <span>{quantityMode ? `直接填写累计完成数量（${goal.unit}）` : "直接填写累计进度"}</span>
          <div>
            <input
              type="range"
              min="0"
              max={quantityMode ? goal.target : 100}
              step={quantityMode ? 10 ** -goalAmountPrecision(goal) : 0.1}
              value={quantityMode ? desiredAmount : progress}
              aria-label={quantityMode ? "校准后累计数量滑杆" : "校准后累计进度滑杆"}
              onChange={(event) => setValueInput(event.target.value)}
            />
            <label className="number-suffix large">
              <input
                type="number"
                min="0"
                max={quantityMode ? goal.target : 100}
                step={quantityMode ? 10 ** -goalAmountPrecision(goal) : 0.1}
                inputMode="decimal"
                placeholder={quantityMode ? `输入累计${goal.unit}数` : "输入 0–100"}
                value={valueInput}
                aria-label={quantityMode ? "校准后累计数量" : "校准后累计进度"}
                onFocus={selectNumericInput}
                onChange={(event) => setValueInput(event.target.value)}
                onBlur={() => {
                  const value = parsedNumericDraft(valueInput);
                  if (value !== null) {
                    setValueInput(numericDraft(
                      quantityMode
                        ? roundGoalAmount(goal, clamp(value, 0, goal.target))
                        : clamp(value),
                    ));
                  }
                }}
              />
              <i>{quantityMode ? goal.unit : "%"}</i>
            </label>
          </div>
          {quantityMode && (
            <label className="calibration-percent-reference">
              <span>也可按百分比换算</span>
              <span className="number-suffix">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  inputMode="decimal"
                  value={numericDraft(round(progress))}
                  aria-label="按百分比换算校准数量"
                  onFocus={selectNumericInput}
                  onChange={(event) => {
                    const nextPercent = parsedNumericDraft(event.target.value);
                    if (nextPercent !== null) {
                      setValueInput(numericDraft(roundGoalAmount(
                        goal,
                        goal.target * clamp(nextPercent) / 100,
                      )));
                    }
                  }}
                />
                <i>%</i>
              </span>
            </label>
          )}
        </div>

        <div className={`calibration-delta ${delta < 0 ? "down" : ""}`}>
          <span>本次校准差值</span>
          <strong>{signedPercent(delta)}</strong>
          <p>
            {quantityMode
              ? `将${delta >= 0 ? "补充" : "回调"} ${Math.abs(amountDelta)} ${goal.unit}，百分比由数量自动换算。`
              : `相当于${delta >= 0 ? "补充" : "回调"}约 ${Math.abs(amountDelta)} ${goal.unit}。`}
          </p>
        </div>

        <label>
          <span>校准日期</span>
          <input
            type="date"
            max={todayIso()}
            value={date}
            onChange={(event) => changeDate(event.target.value)}
          />
        </label>

        <label>
          <span>现实依据或说明（建议填写）</span>
          <textarea
            rows={3}
            value={note}
            placeholder="例如：核对教材目录后，实际已经完成第 1—4 章；此前漏记了两周的学习。"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>

        <div className="calibration-history-note">
          <b>{quantityMode ? "数量是唯一事实，百分比自动生成" : "不会改写过去记录"}</b>
          <p>
            {quantityMode
              ? `系统会按上面的日期新增一条“数量校准”，使当日累计完成量达到你填写的 ${desiredAmount} ${goal.unit}；目标页、日历、阶段、历史记录和 Word 导出会同步重算。`
              : "系统会按上面的日期新增一条“进度校准”历史，使累计进度达到你填写的数值。以后仍可在目标页再次校准。"}
          </p>
        </div>

        <footer className="modal-footer">
          <button type="button" onClick={onClose}>取消</button>
          <button
            className="primary-action"
            type="submit"
            disabled={
              !date || parsedValue === null || (quantityMode ? Math.abs(amountDelta) < 0.0001 : Math.abs(delta) < 0.05)
            }
          >
            {quantityMode ? "保存数量校准" : "保存进度校准"}
          </button>
        </footer>
      </form>
    </ModalShell>
  );
}

function AdjustmentEditModal({
  initial,
  goals,
  logs,
  onClose,
  onSave,
}: {
  initial?: DailyLog;
  goals: Goal[];
  logs: DailyLog[];
  onClose: () => void;
  onSave: (log: DailyLog) => void;
}) {
  const initialGoal = goals.find((goal) => goal.id === initial?.goalId);
  const initialBaseSnapshot = initialGoal && initial
    ? goalProgressSnapshot(
        initialGoal,
        logs.filter((log) => log.id !== initial.id && log.date <= initial.date),
      )
    : null;
  const initialQuantityMode = initialGoal
    ? goalMeasurementMode(initialGoal) === "quantity"
    : false;
  const initialLegacy = Boolean(
    initialGoal && initial && isLegacyQuantityAdjustment(initial, initialGoal),
  );
  const initialQuantityDelta = initialGoal && initial
    ? quantityAmountForLog(initial, initialGoal)
    : 0;
  const initialDesiredValue = initialQuantityMode && initialGoal
    ? roundGoalAmount(
        initialGoal,
        (initialBaseSnapshot?.effectiveAmount || 0) + initialQuantityDelta,
      )
    : round(clamp((initialBaseSnapshot?.progress || 0) + (initial?.confirmed || 0)));
  const [goalId, setGoalId] = useState(initial?.goalId || goals[0]?.id || "");
  const [valueInput, setValueInput] = useState(numericDraft(initialDesiredValue));
  const [date, setDate] = useState(initial?.date || todayIso());
  const [note, setNote] = useState(initial?.reflection || "");

  if (!initial || initial.kind !== "adjustment") return null;
  const goal = goals.find((item) => item.id === goalId);
  if (!goal) return null;
  const quantityMode = goalMeasurementMode(goal) === "quantity";

  const logsWithoutCurrent = logs.filter((log) => log.id !== initial.id);
  const logsAtCalibrationDate = logsWithoutCurrent.filter((log) => log.date <= date);
  const baseSnapshot = goalProgressSnapshot(goal, logsAtCalibrationDate);
  const baseProgress = round(clamp(baseSnapshot.progress));
  const baseAmount = roundGoalAmount(goal, baseSnapshot.effectiveAmount);
  const parsedValue = parsedNumericDraft(valueInput);
  const desiredAmount = quantityMode
    ? roundGoalAmount(goal, clamp(parsedValue ?? baseAmount, 0, goal.target))
    : 0;
  const progress = quantityMode
    ? clamp(goal.target > 0 ? desiredAmount / goal.target * 100 : 0)
    : clamp(parsedValue ?? baseProgress);
  const amountDelta = quantityMode
    ? roundGoalAmount(goal, desiredAmount - baseSnapshot.effectiveAmount)
    : 0;
  const delta = round(progress - baseProgress);
  const previousSavedProgress = initialQuantityMode && initialGoal
    ? round(clamp(initialGoal.target > 0 ? initialDesiredValue / initialGoal.target * 100 : 0))
    : round(clamp((initialBaseSnapshot?.progress || 0) + initial.confirmed));
  const contributionDelta = round(delta * (goal.weight / 100));

  function selectGoal(nextGoalId: string) {
    const nextGoal = goals.find((item) => item.id === nextGoalId);
    const nextSnapshot = nextGoal
      ? goalProgressSnapshot(
          nextGoal,
          logsWithoutCurrent.filter((log) => log.date <= date),
        )
      : null;
    setGoalId(nextGoalId);
    setValueInput(numericDraft(
      nextGoal && goalMeasurementMode(nextGoal) === "quantity"
        ? roundGoalAmount(nextGoal, nextSnapshot?.effectiveAmount || 0)
        : round(clamp(nextSnapshot?.progress || 0)),
    ));
  }

  return (
    <ModalShell title="修改进度校准" eyebrow="校准记录编辑" onClose={onClose}>
      <form
        className="modal-form progress-calibration-form adjustment-edit-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (
            !date ||
            parsedValue === null ||
            (quantityMode ? Math.abs(amountDelta) < 0.0001 : Math.abs(delta) < 0.05)
          ) return;
          const direction = delta > 0 ? "补充" : "回调";
          onSave({
            ...initial,
            date,
            goalId,
            duration: 0,
            amount: quantityMode ? amountDelta : 0,
            content: quantityMode
              ? `数量校准：有效完成量由 ${baseAmount} ${goal.unit} 调整为 ${desiredAmount} ${goal.unit}。`
              : `进度校准：累计进度由 ${baseProgress}% 调整为 ${round(progress)}%。`,
            reflection: note.trim(),
            selfEstimate: delta,
            aiLow: delta,
            aiHigh: delta,
            confirmed: delta,
            rationale: quantityMode
              ? `用户修改并确认了这条数量校准记录，直接${direction} ${Math.abs(amountDelta)} ${goal.unit}；校准日期为 ${formatDate(date, true)}。`
              : `用户修改了这条进度校准记录，直接${direction} ${Math.abs(delta)}% 的累计进度；校准日期为 ${formatDate(date, true)}。`,
            nextStep: "从修改后的累计进度继续记录新的实际成果。",
            adviceSource: "rule",
            kind: "adjustment",
            adjustmentMode: quantityMode ? "quantity" : "percent",
          });
        }}
      >
        <section className="adjustment-edit-intro">
          <b>{quantityMode ? "修改的是校准后的累计数量" : "修改的是校准后的累计进度"}</b>
          <p>
            系统会先暂时移除这条旧校准，只依据校准日期当天及以前的其他记录重新计算基线，再保存新的差值；不会把后来的推进或旧校准重复叠加。
          </p>
        </section>

        {initialLegacy && initialGoal?.id === goalId && (
          <section className="legacy-calibration-conversion">
            <b>这是一条旧版百分比校准</b>
            <p>
              原记录为 {signedPercent(initial.confirmed)}，按当前总量折算约 {roundGoalAmount(initialGoal, initialQuantityDelta)} {initialGoal.unit}。
              保存后会正式转换为实际数量；系统不会在你确认前静默改写历史。
            </p>
          </section>
        )}

        <div className="form-grid two">
          <label>
            <span>所属目标</span>
            <select value={goalId} onChange={(event) => selectGoal(event.target.value)}>
              {goals.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span>校准日期</span>
            <input
              type="date"
              max={todayIso()}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
        </div>

        <section className="progress-calibration-summary">
          <div>
            <span>{quantityMode ? "移除旧校准后的数量基线" : "移除旧校准后的基线"}</span>
            <strong>{quantityMode ? `${baseAmount} ${goal.unit}` : `${baseProgress}%`}</strong>
          </div>
          <i>→</i>
          <div>
            <span>{quantityMode ? "修改后累计数量" : "修改后累计进度"}</span>
            <strong>{quantityMode ? `${desiredAmount} ${goal.unit}` : `${round(progress)}%`}</strong>
          </div>
        </section>

        <div className="progress-direct-input">
          <span>{quantityMode ? `直接填写修改后的累计数量（${goal.unit}）` : "直接填写修改后的累计进度"}</span>
          <div>
            <input
              type="range"
              min="0"
              max={quantityMode ? goal.target : 100}
              step={quantityMode ? 10 ** -goalAmountPrecision(goal) : 0.1}
              value={quantityMode ? desiredAmount : progress}
              aria-label={quantityMode ? "修改后累计数量滑杆" : "修改后累计进度滑杆"}
              onChange={(event) => setValueInput(event.target.value)}
            />
            <label className="number-suffix large">
              <input
                type="number"
                min="0"
                max={quantityMode ? goal.target : 100}
                step={quantityMode ? 10 ** -goalAmountPrecision(goal) : 0.1}
                inputMode="decimal"
                placeholder={quantityMode ? `输入累计${goal.unit}数` : "输入 0–100"}
                value={valueInput}
                aria-label={quantityMode ? "修改后累计数量" : "修改后累计进度"}
                onFocus={selectNumericInput}
                onChange={(event) => setValueInput(event.target.value)}
                onBlur={() => {
                  const value = parsedNumericDraft(valueInput);
                  if (value !== null) {
                    setValueInput(numericDraft(
                      quantityMode
                        ? roundGoalAmount(goal, clamp(value, 0, goal.target))
                        : clamp(value),
                    ));
                  }
                }}
              />
              <i>{quantityMode ? goal.unit : "%"}</i>
            </label>
          </div>
        </div>

        <div className={`calibration-delta ${delta < 0 ? "down" : ""}`}>
          <span>保存为新的校准差值</span>
          <strong>{signedPercent(delta)}</strong>
          <p>
            {quantityMode
              ? `数量差值为 ${amountDelta > 0 ? "+" : ""}${amountDelta} ${goal.unit}；对总计划贡献 ${signedPercent(contributionDelta)}；原记录校准后的累计进度为 ${previousSavedProgress}%。`
              : `对总计划的贡献为 ${signedPercent(contributionDelta)}；原记录校准后的累计值为 ${previousSavedProgress}%。`}
          </p>
        </div>

        <label>
          <span>现实依据或说明（可选）</span>
          <textarea
            rows={3}
            value={note}
            placeholder="说明为什么需要修改这条校准，以及新的现实依据。"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>

        <div className="calibration-history-note">
          <b>{quantityMode ? "保存后全站按数量重新计算" : "日期和阶段也会同步更新"}</b>
          <p>
            修改日期后，这次校准会改归到新日期所在的阶段；目标历史、日历、阶段贡献、总进度和 Word 导出都会使用修改后的记录。
          </p>
        </div>

        <footer className="modal-footer">
          <button type="button" onClick={onClose}>取消</button>
          <button
            className="primary-action"
            type="submit"
            disabled={!date || parsedValue === null || (quantityMode ? Math.abs(amountDelta) < 0.0001 : Math.abs(delta) < 0.05)}
          >
            保存修改
          </button>
        </footer>
      </form>
    </ModalShell>
  );
}

function GoalModal({
  initial,
  goalCount,
  onClose,
  onSave,
}: {
  initial?: Goal;
  goalCount: number;
  onClose: () => void;
  onSave: (goal: Goal) => void;
}) {
  type GoalDraft = Omit<Goal, "target" | "weight"> & {
    target: NumericDraft;
    weight: NumericDraft;
  };
  const [form, setForm] = useState<GoalDraft>(() =>
    initial
      ? {
          ...initial,
          target: numericDraft(initial.target),
          weight: numericDraft(initial.weight),
        }
      : {
          id: uid("goal"),
          name: "",
          target: "",
          unit: "%",
          importance: 3,
          difficulty: 3,
          weight: "",
          color: COLOR_OPTIONS[goalCount % COLOR_OPTIONS.length].value,
          measurementMode: "judgment",
        },
  );
  const originalTarget = initial?.target || null;
  const nextTarget = parsedNumericDraft(form.target);
  const targetChanged = Boolean(
    initial && nextTarget !== null && Math.abs(nextTarget - initial.target) > 0.0001,
  );
  const mode = goalMeasurementMode(form);
  const unitForcesQuantity = goalMeasurementMode({ unit: form.unit }) === "quantity";
  return (
    <ModalShell title={initial ? "修改目标" : "创建目标"} eyebrow="目标设置" onClose={onClose}>
      <form className="modal-form" onSubmit={(event) => {
        event.preventDefault();
        onSave({
          ...form,
          target: numericValue(form.target, 1),
          importance: Number(form.importance),
          difficulty: Number(form.difficulty),
          weight: clamp(numericValue(form.weight)),
          measurementMode: mode,
          understanding: mode === "judgment" ? form.understanding : undefined,
        });
      }}>
        <label>
          <span>目标名称</span>
          <input required placeholder="例如：整理植物观察卡" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        </label>
        <div className="field-row two">
          <label>
            <span>总目标量</span>
            <input
              type="number"
              min="1"
              step="0.1"
              inputMode="decimal"
              required
              placeholder="例如：500"
              value={form.target}
              onFocus={selectNumericInput}
              onChange={(event) =>
                setForm({ ...form, target: event.target.value })
              }
            />
          </label>
          <label><span>单位</span><input required placeholder="页、篇、次、%" value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} /></label>
        </div>
        <fieldset className="measurement-mode-fieldset">
          <legend>进度计算方式</legend>
          <label className={mode === "quantity" ? "active" : ""}>
            <input
              type="radio"
              name="measurement-mode"
              checked={mode === "quantity"}
              onChange={() => setForm({ ...form, measurementMode: "quantity" })}
            />
            <span><b>按实际数量自动重算</b><small>适合页、题、天、次等。历史数量不变，百分比随总目标量更新。</small></span>
          </label>
          <label className={mode === "judgment" ? "active" : ""}>
            <input
              type="radio"
              name="measurement-mode"
              checked={mode === "judgment"}
              disabled={unitForcesQuantity}
              onChange={() => setForm({ ...form, measurementMode: "judgment" })}
            />
            <span>
              <b>按判断进度确认</b>
              <small>
                {unitForcesQuantity
                  ? `“${form.unit}”是明确数量单位，系统会固定使用实际数量计算。`
                  : "适合无法用数量直接衡量的目标，由你或规划 AI 确认百分比。"}
              </small>
            </span>
          </label>
        </fieldset>
        {targetChanged && (
          <section className={`target-change-preview ${mode}`}>
            <b>总目标量将由 {originalTarget} 改为 {nextTarget} {form.unit}</b>
            <p>
              {mode === "quantity"
                ? "保存后，所有有实际完成数量的历史记录会立刻按新总量重算；日历、阶段、目标历史、总进度、推荐和 Word 导出都会同步。历史数量不会被改写。"
                : "判断型目标不会用算式强行改写历史。若完成标准也发生变化，请到“规划”与同一位 AI 参谋重新定标；确认草案后再写入一条校准记录。"}
            </p>
          </section>
        )}
        <div className="score-selector-row">
          <ScoreSelector kind="importance" value={form.importance} onChange={(importance) => setForm({ ...form, importance })} />
          <ScoreSelector kind="difficulty" value={form.difficulty} onChange={(difficulty) => setForm({ ...form, difficulty })} />
        </div>
        <label>
          <span>总计划权重 %</span>
          <input
            type="number"
            min="0"
            max="100"
            step="0.1"
            inputMode="decimal"
            placeholder="可留空，之后可刷新权重"
            value={form.weight}
            onFocus={selectNumericInput}
            onChange={(event) =>
              setForm({ ...form, weight: event.target.value })
            }
          />
        </label>
        <label>
          <span>识别颜色</span>
          <div className="color-picker" role="group" aria-label="选择目标颜色">
            {COLOR_OPTIONS.map((color) => (
              <button
                type="button"
                key={color.value}
                className={displayGoalColor(form.color) === color.value ? "active" : ""}
                style={{ background: color.value }}
                onClick={() => setForm({ ...form, color: color.value })}
                aria-label={`选择${color.name}`}
                title={color.name}
              />
            ))}
          </div>
        </label>
        <footer className="modal-footer">
          <button type="button" onClick={onClose}>取消</button>
          <button className="primary-action" type="submit">保存目标</button>
        </footer>
      </form>
    </ModalShell>
  );
}

function PhaseModal({
  plan,
  phases,
  goals,
  initial,
  onClose,
  onSave,
  onDelete,
}: {
  plan: Plan;
  phases: Phase[];
  goals: Goal[];
  initial?: Phase;
  onClose: () => void;
  onSave: (phase: Phase) => void;
  onDelete?: () => void;
}) {
  type PhaseDraft = Omit<Phase, "targetShare"> & {
    targetShare: NumericDraft;
  };
  const [form, setForm] = useState<PhaseDraft>(() =>
    initial
      ? { ...initial, targetShare: numericDraft(initial.targetShare) }
      : {
          id: uid("phase"),
          name: "",
          start: plan.start,
          end: plan.end,
          targetShare: "",
          goal: "",
          parentId: null,
          goalExpectations: [],
        },
  );
  return (
    <ModalShell title={initial ? "修改阶段" : "创建阶段"} eyebrow="阶段设置" onClose={onClose}>
      <form className="modal-form" onSubmit={(event) => {
        event.preventDefault();
        onSave({
          ...form,
          targetShare: clamp(numericValue(form.targetShare)),
          parentId: form.parentId || null,
        });
      }}>
        <label><span>阶段名称</span><input required placeholder="例如：基础建立期、练习巩固期" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <div className="field-row two">
          <label><span>开始日期</span><input type="date" required value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} /></label>
          <label><span>结束日期</span><input type="date" required value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} /></label>
        </div>
        <div className="field-row two">
          <label>
            <span>所属上级阶段（可选）</span>
            <select value={form.parentId || ""} onChange={(event) => setForm({ ...form, parentId: event.target.value || null })}>
              <option value="">作为主阶段</option>
              {phases.filter((phase) => phase.id !== form.id && !phase.parentId).map((phase) => <option key={phase.id} value={phase.id}>{phase.name}</option>)}
            </select>
          </label>
          {!form.goalExpectations && <label>
            <span>预计承担总进度 %（可选）</span>
            <input
              type="number"
              min="0"
              max="100"
              step="0.1"
              inputMode="decimal"
              placeholder="可留空"
              value={form.targetShare}
              onFocus={selectNumericInput}
              onChange={(event) =>
                setForm({ ...form, targetShare: event.target.value })
              }
            />
          </label>}
        </div>
        {form.goalExpectations && <small className="field-help">期望贡献 {phaseExpectationSummary(form, goals).total === null ? "未设置" : `${round(phaseExpectationSummary(form, goals).total!, 2)}%`} · 保存后可在阶段页面添加或编辑目标期望。</small>}
        <label><span>阶段目标</span><textarea rows={3} placeholder="写下这一阶段结束时希望完成的核心成果。" value={form.goal} onChange={(event) => setForm({ ...form, goal: event.target.value })} /></label>
        <footer className="modal-footer phase-modal-footer">
          {initial && onDelete && (
            <button
              className="phase-delete-trigger"
              type="button"
              onClick={onDelete}
            >
              删除这个阶段
            </button>
          )}
          <div>
            <button type="button" onClick={onClose}>取消</button>
            <button className="primary-action" type="submit">保存阶段</button>
          </div>
        </footer>
      </form>
    </ModalShell>
  );
}

function PhaseDeleteModal({
  phase,
  childCount,
  onClose,
  onConfirm,
}: {
  phase?: Phase;
  childCount: number;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!phase) return null;
  return (
    <ModalShell
      title="确认删除阶段"
      eyebrow="安全确认"
      onClose={onClose}
      className="phase-delete-modal"
    >
      <div className="phase-delete-confirm">
        <span className="phase-delete-mark">×</span>
        <div>
          <small>{phase.parentId ? "子阶段" : "主阶段"}</small>
          <h3>删除“{phase.name}”？</h3>
          <p>
            {formatDate(phase.start, true)}—{formatDate(phase.end, true)}
          </p>
        </div>

        <section className={childCount ? "has-children" : ""}>
          <b>{childCount ? `这个阶段下还有 ${childCount} 个子阶段` : "每日记录与目标数据不会受到影响"}</b>
          <p>
            {childCount
              ? "删除主阶段后，这些子阶段会被保留，并自动提升为主阶段，避免误删其内容。"
              : "这里只会删除这一条阶段安排；该时间范围内已经填写的每日记录、进度与目标仍会保留。"}
          </p>
        </section>

        <footer>
          <button type="button" onClick={onClose}>暂不删除</button>
          <button className="confirm-phase-delete" type="button" onClick={onConfirm}>
            确认删除阶段
          </button>
        </footer>
      </div>
    </ModalShell>
  );
}

function planSpaceProgress(planSpace: PlanSpace) {
  const { goals, logs } = planSpace.state;
  return round(goals.reduce((sum, goal) => {
    return sum + clamp(goalProgressSnapshot(goal, logs).progress) * (goal.weight / 100);
  }, 0));
}

function planSpaceStatusLabel(planSpace: PlanSpace) {
  if (planSpace.status === "archived") return "已归档";
  const today = todayIso();
  if (today < planSpace.state.plan.start) return "尚未开始";
  if (today > planSpace.state.plan.end) return "已结束";
  return "进行中";
}

function PlanManagerModal({
  portfolio,
  onClose,
  onSwitch,
  onCreate,
  onEdit,
  onToggleArchive,
  onDelete,
  onOpenSummary,
}: {
  portfolio: PlanPortfolio;
  onClose: () => void;
  onSwitch: (id: string) => void;
  onCreate: (plan: Plan) => void;
  onEdit: (id: string) => void;
  onToggleArchive: (id: string) => void;
  onDelete: (id: string) => Promise<void>;
  onOpenSummary: (id: string) => void;
}) {
  const today = todayIso();
  const [creating, setCreating] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Plan>({
    name: "",
    start: today,
    end: today,
    description: "",
  });
  const orderedPlans = [...portfolio.plans].sort((a, b) => {
    if (a.status !== b.status) return a.status === "open" ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
  const openCount = portfolio.plans.filter((item) => item.status === "open").length;

  async function confirmDelete(id: string) {
    setWorking(true);
    setError("");
    try {
      await onDelete(id);
      setDeleteId(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "这个总计划暂时无法删除。");
    } finally {
      setWorking(false);
    }
  }

  return (
    <ModalShell
      title="总计划管理"
      eyebrow="切换与独立存档"
      onClose={onClose}
      busy={working}
      className="plan-manager-modal"
    >
      <div className="plan-manager-content" inert={working}>
        <section className="plan-manager-intro">
          <div>
            <strong>每个总计划都是一份独立档案</strong>
            <p>目标、阶段、日历、心迹、规划对话和 AI 记忆只属于各自的总计划。</p>
          </div>
          <button className="primary-action" onClick={() => setCreating((value) => !value)}>
            {creating ? "收起" : "＋ 新建总计划"}
          </button>
        </section>

        {creating && (
          <form className="plan-create-form" onSubmit={(event) => {
            event.preventDefault();
            if (form.end < form.start) {
              setError("结束日期不能早于开始日期。");
              return;
            }
            onCreate({ ...form, name: form.name.trim(), description: form.description.trim() });
          }}>
            <label>
              <span>计划名称</span>
              <input required autoFocus value={form.name} placeholder="例如：春季社区手册" onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </label>
            <div className="field-row two">
              <label><span>开始日期</span><input type="date" required value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} /></label>
              <label><span>结束日期</span><input type="date" required value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} /></label>
            </div>
            <label>
              <span>一句话宗旨（可选）</span>
              <textarea rows={2} value={form.description} placeholder="这段时间最想完成什么？" onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </label>
            <footer>
              <span>创建后会进入完全空白的新计划，不复制当前目标或记录。</span>
              <button className="primary-action" type="submit">创建并进入</button>
            </footer>
          </form>
        )}

        <div className="plan-space-list">
          {orderedPlans.map((planSpace) => {
            const isActive = planSpace.id === portfolio.activePlanId;
            const plan = planSpace.state.plan;
            const imageCount = (planSpace.state.heartTraces || []).reduce((sum, trace) => sum + trace.images.length, 0);
            return (
              <article key={planSpace.id} className={`${isActive ? "active" : ""} ${planSpace.status}`}>
                <div className="plan-space-main">
                  <span>{isActive ? "当前总计划" : planSpaceStatusLabel(planSpace)}</span>
                  <strong>{plan.name}</strong>
                  <time>{formatDate(plan.start, true)}—{formatDate(plan.end, true)}</time>
                  {plan.description && <p>{plan.description}</p>}
                </div>
                <div className="plan-space-metrics">
                  <span><b>{planSpaceProgress(planSpace)}%</b> 总进度</span>
                  <span><b>{planSpace.state.goals.length}</b> 个目标</span>
                  <span><b>{planSpace.state.logs.length}</b> 条记录</span>
                  <span><b>{(planSpace.state.heartTraces || []).length}</b> 篇心迹</span>
                  {imageCount > 0 && <span><b>{imageCount}</b> 张图片</span>}
                  <span className={planSpace.state.planSummary ? "summary-ready" : ""}>
                    <b>{planSpace.state.planSummary ? "已存档" : "未上传"}</b> 计划总结
                  </span>
                </div>
                <div className="plan-space-actions">
                  {deleteId === planSpace.id ? (
                    <div className="plan-delete-confirm">
                      <p>将删除这份计划的全部目标、日历记录、心迹和图片。系统会先自动建立完整备份。</p>
                      <button onClick={() => setDeleteId(null)} disabled={working}>取消</button>
                      <button className="danger" onClick={() => confirmDelete(planSpace.id)} disabled={working}>
                        {working ? "正在保护并删除…" : "确认删除"}
                      </button>
                    </div>
                  ) : (
                    <>
                      {!isActive && <button className="switch" onClick={() => onSwitch(planSpace.id)}>切换到此计划</button>}
                      {isActive && <button className="switch" disabled>正在查看</button>}
                      <button className={planSpace.state.planSummary ? "summary" : ""} onClick={() => onOpenSummary(planSpace.id)}>
                        {planSpace.state.planSummary ? "查看总结" : "添加总结"}
                      </button>
                      <button onClick={() => onEdit(planSpace.id)}>编辑周期</button>
                      <button
                        onClick={() => onToggleArchive(planSpace.id)}
                        disabled={planSpace.status === "open" && openCount <= 1}
                        title={planSpace.status === "open" && openCount <= 1 ? "至少保留一个未归档计划" : undefined}
                      >
                        {planSpace.status === "archived" ? "恢复计划" : "归档"}
                      </button>
                      <button className="danger-text" onClick={() => setDeleteId(planSpace.id)} disabled={portfolio.plans.length <= 1}>删除</button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        {error && <p className="plan-manager-error" role="alert">{error}</p>}
      </div>
    </ModalShell>
  );
}

const PLAN_SUMMARY_DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function formatDocumentSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function acceptedPlanSummaryFile(file: File) {
  const name = file.name.toLowerCase();
  return name.endsWith(".pdf") || name.endsWith(".docx");
}

function PlanSummaryModal({
  planSpace,
  onClose,
  onSave,
  onClear,
}: {
  planSpace?: PlanSpace;
  onClose: () => void;
  onSave: (document: PlanSummaryDocument) => Promise<void>;
  onClear: () => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [working, setWorking] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const summaryDocument = planSpace?.state.planSummary;

  function stageFile(file: File | undefined) {
    setError("");
    setNotice("");
    if (!file) return false;
    if (!acceptedPlanSummaryFile(file)) {
      setError("请选择 .docx Word 文档或 .pdf 文档。");
      return false;
    }
    if (!file.size || file.size > 25 * 1024 * 1024) {
      setError("总结文档需小于 25 MB。");
      return false;
    }
    setStagedFile(file);
    return true;
  }

  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      const file = [...(event.clipboardData?.files || [])].find(acceptedPlanSummaryFile);
      if (file && stageFile(file)) event.preventDefault();
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, []);

  if (!planSpace) return null;

  async function pasteFromClipboard() {
    setError("");
    setNotice("");
    try {
      if (!navigator.clipboard?.read) throw new Error("clipboard unavailable");
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((candidate) => candidate === "application/pdf" || candidate === PLAN_SUMMARY_DOCX_TYPE);
        if (!type) continue;
        const blob = await item.getType(type);
        const extension = type === "application/pdf" ? "pdf" : "docx";
        if (stageFile(new File([blob], `剪贴板中的总计划总结.${extension}`, { type }))) return;
      }
      setError("浏览器没有从剪贴板读取到 Word/PDF 文件。可直接按 ⌘V；若仍未识别，请拖入文件或选择文件。 ");
    } catch {
      setError("浏览器未授权读取剪贴板文件。可直接按 ⌘V；若仍未识别，请拖入文件或选择文件。");
    }
  }

  async function uploadDocument() {
    if (!stagedFile) return;
    setWorking("upload");
    setError("");
    setNotice("");
    const previousKey = summaryDocument?.key;
    try {
      const formData = new FormData();
      formData.append("document", stagedFile);
      const response = await fetch("/api/plan-summary", { method: "POST", body: formData });
      const payload = await response.json().catch(() => ({})) as { document?: PlanSummaryDocument; error?: string };
      if (!response.ok || !payload.document) throw new Error(payload.error || "总结文档没有保存成功。");
      await onSave(payload.document);
      setStagedFile(null);
      setNotice(previousKey ? "原总结已替换，新文档已经保存。" : "总计划总结已经保存，可以直接在这里阅读。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "总结文档没有保存成功。");
    } finally {
      setWorking("");
    }
  }

  async function deleteDocument() {
    if (!summaryDocument) return;
    setWorking("delete");
    setError("");
    try {
      await onClear();
      setConfirmDelete(false);
      setNotice("这份总结文档已经删除。此前的完整备份不会受到影响。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "总结文档暂时无法删除。");
    } finally {
      setWorking("");
    }
  }

  const uploadZone = (
    <section
      className={`plan-summary-upload-zone ${dragging ? "dragging" : ""}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        stageFile([...event.dataTransfer.files][0]);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        hidden
        onChange={(event) => {
          stageFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <span>DOC</span>
      <strong>{summaryDocument ? "换一份新的正式总结" : "上传这份计划的正式总结"}</strong>
      <p>从 Finder 复制 Word/PDF 后在此按 ⌘V，也可以拖入文件或手动选择。</p>
      <div>
        <button type="button" onClick={pasteFromClipboard}>粘贴剪贴板文件</button>
        <button type="button" onClick={() => inputRef.current?.click()}>选择文件</button>
      </div>
      <small>支持 .docx 与 .pdf，最大 25 MB；每个总计划保留一份正式总结。</small>
    </section>
  );

  return (
    <ModalShell
      title="总计划总结"
      eyebrow={`${planSpace.state.plan.name} · ${formatDate(planSpace.state.plan.start, true)}—${formatDate(planSpace.state.plan.end, true)}`}
      onClose={onClose}
      busy={Boolean(working)}
      className="plan-summary-modal"
    >
      <div className="plan-summary-content">
        {stagedFile ? (
          <section className="plan-summary-staged">
            <span>{stagedFile.name.toLowerCase().endsWith(".pdf") ? "PDF" : "WORD"}</span>
            <div>
              <small>{summaryDocument ? "即将替换现有总结" : "等待确认上传"}</small>
              <strong>{stagedFile.name}</strong>
              <p>{formatDocumentSize(stagedFile.size)} · 确认前不会保存或覆盖任何内容</p>
            </div>
            <button onClick={() => setStagedFile(null)} disabled={Boolean(working)}>取消</button>
            <button className="primary-action" onClick={uploadDocument} disabled={Boolean(working)}>
              {working === "upload" ? "正在保存…" : summaryDocument ? "确认替换并保存" : "确认上传并保存"}
            </button>
          </section>
        ) : summaryDocument ? (
          <>
            <section className="plan-summary-toolbar">
              <div>
                <span>{summaryDocument.type === "application/pdf" ? "PDF" : "WORD"}</span>
                <div>
                  <strong>{summaryDocument.name}</strong>
                  <small>{formatDocumentSize(summaryDocument.size)} · {formatFullDate(summaryDocument.uploadedAt.slice(0, 10))}上传</small>
                </div>
              </div>
              <div>
                <button onClick={pasteFromClipboard}>粘贴替换</button>
                <button onClick={() => inputRef.current?.click()}>选择替换</button>
                <a href={`/api/plan-summary?key=${encodeURIComponent(summaryDocument.key)}&download=1`}>下载原文件</a>
                <button className="danger-text" onClick={() => setConfirmDelete(true)}>删除</button>
              </div>
              <input
                ref={inputRef}
                type="file"
                accept=".docx,.pdf"
                hidden
                onChange={(event) => { stageFile(event.target.files?.[0]); event.target.value = ""; }}
              />
            </section>
            {confirmDelete && (
              <section className="plan-summary-delete-confirm">
                <span>确认删除“{summaryDocument.name}”？完整备份中的副本不会被删除。</span>
                <button onClick={() => setConfirmDelete(false)}>保留</button>
                <button className="danger" onClick={deleteDocument} disabled={Boolean(working)}>
                  {working === "delete" ? "正在删除…" : "确认删除"}
                </button>
              </section>
            )}
            <section className="plan-summary-reader">
              {summaryDocument.type === "application/pdf" ? (
                <iframe title={summaryDocument.name} src={`/api/plan-summary?key=${encodeURIComponent(summaryDocument.key)}`} />
              ) : (
                <WordPlanSummaryReader document={summaryDocument} />
              )}
            </section>
          </>
        ) : uploadZone}

        {notice && <p className="plan-summary-notice" role="status">{notice}</p>}
        {error && <p className="plan-summary-error" role="alert">{error}</p>}
      </div>
    </ModalShell>
  );
}

function PlanModal({
  initial,
  onClose,
  onSave,
}: {
  initial: Plan;
  onClose: () => void;
  onSave: (plan: Plan) => void;
}) {
  const [form, setForm] = useState(initial);
  return (
    <ModalShell title="编辑当前总计划" eyebrow="名称与周期" onClose={onClose}>
      <form className="modal-form" onSubmit={(event) => {
        event.preventDefault();
        onSave(form);
      }}>
        <label><span>计划名称</span><input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <div className="field-row two">
          <label><span>开始日期</span><input type="date" required value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} /></label>
          <label><span>结束日期</span><input type="date" required value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} /></label>
        </div>
        <label><span>总计划说明</span><textarea rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
        <footer className="modal-footer">
          <button type="button" onClick={onClose}>取消</button>
          <button className="primary-action" type="submit">保存总计划</button>
        </footer>
      </form>
    </ModalShell>
  );
}
