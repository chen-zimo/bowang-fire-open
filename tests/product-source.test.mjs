import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  beijingToday,
  completedPlanTimePercent,
  inclusiveCalendarDays,
} from "../app/lib/beijing-time.js";
import {
  CLASSIC_MOTIVATION_COUNTS,
  CLASSIC_MOTIVATIONS,
} from "../app/lib/classic-motivations.js";
import {
  actualAmountForGoal,
  contributionBreakdownForRange,
  goalProgressSnapshot,
  goalMeasurementMode,
  goalProgressForLogs,
  isLegacyQuantityAdjustment,
  progressPercentForLog,
  quantityAmountForLog,
  quantityProgressPercent,
  weightedContributionForLog,
} from "../app/lib/progress-contribution.js";
import { buildPlanExportSnapshot } from "../app/lib/plan-word-export.js";

const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
const phaseSummary = await readFile(new URL("../app/components/phase-summary.tsx", import.meta.url), "utf8");
const dayAssessment = await readFile(new URL("../app/lib/day-assessment.js", import.meta.url), "utf8");
const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
const uiRefresh = await readFile(
  new URL("../app/ui-refresh.css", import.meta.url),
  "utf8",
);
const planningRoute = await readFile(
  new URL("../app/api/planning/route.ts", import.meta.url),
  "utf8",
);
const adviceRoute = await readFile(
  new URL("../app/api/advice/route.ts", import.meta.url),
  "utf8",
);
const planSummaryRoute = await readFile(
  new URL("../app/api/plan-summary/route.ts", import.meta.url),
  "utf8",
);
const dailyRecommendationRoute = await readFile(
  new URL("../app/api/daily-recommendation/route.ts", import.meta.url),
  "utf8",
);
const heartImagesRoute = await readFile(
  new URL("../app/api/heart-images/route.ts", import.meta.url),
  "utf8",
);
const backupsRoute = await readFile(
  new URL("../app/api/backups/route.ts", import.meta.url),
  "utf8",
);
const stateAttachments = await readFile(new URL("../app/lib/state-attachments.js", import.meta.url), "utf8");
const stateStorage = await readFile(new URL("../app/lib/state-storage.js", import.meta.url), "utf8");
const stateRoute = await readFile(
  new URL("../app/api/state/route.ts", import.meta.url),
  "utf8",
);
const dbSchema = await readFile(
  new URL("../db/schema.ts", import.meta.url),
  "utf8",
);
const aiService = await readFile(
  new URL("../app/lib/ai-service.ts", import.meta.url),
  "utf8",
);
const beijingTime = await readFile(
  new URL("../app/lib/beijing-time.js", import.meta.url),
  "utf8",
);
const planWordExport = await readFile(
  new URL("../app/lib/plan-word-export.js", import.meta.url),
  "utf8",
);
const planExportFixture = JSON.parse(
  await readFile(new URL("./fixtures/plan-export-state.json", import.meta.url), "utf8"),
);
const viteConfig = await readFile(new URL("../vite.config.ts", import.meta.url), "utf8");

test("ships the product rather than the starter preview", () => {
  assert.match(page, /博望之火/);
  assert.match(page, /时间已行/);
  assert.match(page, /目标已进/);
  assert.doesNotMatch(page, /_sites-preview|codex-preview/);
});

test("uses product metadata and isolated local storage", () => {
  assert.match(layout, /博望之火｜个人规划与复盘/);
  assert.match(viteConfig, /binding: "DB"/);
  assert.match(viteConfig, /binding: "MEDIA"/);
  assert.match(viteConfig, /remoteBindings: false/);
  assert.match(viteConfig, /const host = "127\.0\.0\.1"/);
  assert.doesNotMatch(viteConfig, /\.openai\/hosting\.json/);
});

test("includes the bounded planning workflow and 36-color goal palette", () => {
  assert.match(page, /规划台/);
  assert.match(page, /预览将要修改的内容/);
  assert.match(page, /确认并应用计划/);
  assert.match(page, /历史记录保留；数量型目标按新总量重算百分比/);
  assert.equal((page.match(/\{ value: "#[0-9a-f]{6}", name:/g) || []).length, 36);
  assert.match(planningRoute, /最多提出 5 个/);
  assert.match(planningRoute, /最终归一化为 100%/);
  assert.match(planningRoute, /不要凭空编造已有进度/);
});

test("makes goal scores legible and gives past days an editable five-level assessment", () => {
  const calendarGridIndex = page.indexOf('className="calendar-grid"');
  const thresholdFooterIndex = page.indexOf("day-threshold-sync calendar-threshold-footer");
  assert.match(page, /核心/);
  assert.match(page, /高难/);
  assert.match(page, /ScoreSelector/);
  assert.match(page, /过去日迹/);
  assert.match(page, /保存评价/);
  assert.match(page, /改用系统评价/);
  assert.match(page, /保存评价不会改动当天总结/);
  assert.match(page, /当天总结由下方的独立入口保存/);
  assert.match(page, /storedAssessment\?\.manual/);
  assert.match(page, /manual: nextManual/);
  assert.match(page, /const selectedSummary = selectedAssessment\?\.note\?\.trim\(\) \|\| ""/);
  assert.match(page, /className="day-summary-record"/);
  assert.match(page, /<p>\{selectedSummary\}<\/p>/);
  assert.match(page, /修改总结/);
  assert.match(uiRefresh, /\.day-summary-record/);
  assert.match(page, /\{heartTraces\.length > 0 && \(/);
  assert.doesNotMatch(page, /delete next\[date\]/);
  assert.equal((page.match(/level: [1-5],/g) || []).length, 5);
  assert.match(dayAssessment, /dailyAverage: Number\(\(100 \/ totalDays\)\.toFixed\(4\)\)/);
  assert.match(dayAssessment, /contribution < dailyAverage \* 0\.5/);
  assert.match(dayAssessment, /contribution < dailyAverage\) return 3/);
  assert.match(dayAssessment, /contribution < dailyAverage \* 1\.5/);
  assert.match(page, /name: "按期推进"/);
  assert.match(page, /达到能够按期完成总计划的日均推进水平/);
  assert.match(page, /同步计划阈值/);
  assert.ok(calendarGridIndex >= 0);
  assert.ok(thresholdFooterIndex > calendarGridIndex);
  assert.match(uiRefresh, /\.calendar-threshold-footer/);
  assert.match(page, /dayScoreThresholdsMatchPlan/);
  assert.match(page, /dayScoreThresholds: buildDayScoreThresholds/);
  assert.match(uiRefresh, /\.score-1 \{ --score-color: #aeb5c5; \}/);
  assert.match(uiRefresh, /\.score-4 \{ --score-color: #ff665c; \}/);
  assert.match(uiRefresh, /\.score-5 \{ --score-color: #c81445; \}/);
  assert.match(page, /总计划贡献/);
  assert.match(page, /修改记录/);
});

test("repairs weights, calibrates dated progress, and refreshes dated motivation", () => {
  assert.match(page, /刷新权重/);
  assert.match(page, /按现有相对比例自动归一化到 100%/);
  assert.match(page, /校准当前进度/);
  assert.match(page, /不会改写过去记录/);
  assert.match(page, /kind: "adjustment"/);
  assert.match(page, /今日激励/);
  assert.match(page, /刷新今日激励/);
  assert.match(page, /formatFullDate/);
  assert.match(page, /BEIJING_TIME_ZONE/);
});

test("shows daily quotations without system-written interpretation or advice", () => {
  const quoteCardStart = page.indexOf('<section className={`quote-card');
  const quoteCardEnd = page.indexOf("</section>", quoteCardStart);
  assert.ok(quoteCardStart >= 0 && quoteCardEnd > quoteCardStart);
  const quoteCard = page.slice(quoteCardStart, quoteCardEnd);
  assert.match(quoteCard, /<blockquote>\{motivation\.text\}<\/blockquote>/);
  assert.match(quoteCard, /motivation\.source \|\| "由我写下"/);
  assert.doesNotMatch(quoteCard, /motivation\.action/);
  assert.doesNotMatch(quoteCard, /行动启示/);
  assert.doesNotMatch(quoteCard, /从这句话出发/);
});

test("lets dated progress adjustments be edited without double-counting the old correction", () => {
  assert.match(page, /\| "progress-edit"/);
  assert.match(page, /function AdjustmentEditModal/);
  assert.match(page, /log\.id !== initial\.id && log\.date <= initial\.date/);
  assert.match(page, /logsWithoutCurrent\.filter\(\(log\) => log\.date <= date\)/);
  assert.match(page, /goalProgressSnapshot\(goal, logsAtCalibrationDate\)/);
  assert.match(page, /content: quantityMode/);
  assert.match(page, /adjustmentMode: quantityMode \? "quantity" : "percent"/);
  assert.match(page, /setSelectedDate\(log\.date\)/);
  assert.match(page, /setCalendarMonth\(log\.date\.slice\(0, 7\)\)/);
  assert.match(page, /log\.kind === "adjustment" \? "修改校准" : "修改记录"/);
  assert.match(page, /修改日期后，这次校准会改归到新日期所在的阶段/);
});

test("attributes work and progress corrections to the phase date range", () => {
  const goals = [
    { id: "math", weight: 60 },
    { id: "english", weight: 40 },
  ];
  const logs = [
    { date: "2026-08-02", goalId: "math", confirmed: 10, kind: "work" },
    { date: "2026-08-03", goalId: "math", confirmed: 5, kind: "adjustment" },
    { date: "2026-08-04", goalId: "english", confirmed: -2, kind: "adjustment" },
    { date: "2026-07-31", goalId: "math", confirmed: 20, kind: "adjustment" },
  ];
  const result = contributionBreakdownForRange(
    logs,
    goals,
    "2026-08-01",
    "2026-08-08",
  );
  assert.equal(weightedContributionForLog(logs[0], goals), 6);
  assert.equal(Number(result.work.toFixed(1)), 6);
  assert.equal(Number(result.adjustment.toFixed(1)), 2.2);
  assert.equal(Number(result.total.toFixed(1)), 8.2);
  assert.match(page, /kind: "adjustment" as const/);
  assert.match(page, /date: todayIso\(\)/);
  assert.match(page, /upgradeProgressAttribution/);
  assert.match(phaseSummary, /实际贡献 \/ 期望贡献/);
  assert.doesNotMatch(page, /className="phase-contribution-detail"/);
  assert.match(page, /className="phase-progress-row contribution"/);
  assert.match(page, /className="phase-progress-row time"/);
  const phaseProgressStart = page.indexOf('<div className="phase-progress-stack">');
  const phaseProgressEnd = page.indexOf('{children.map((child)', phaseProgressStart);
  const phaseProgress = page.slice(phaseProgressStart, phaseProgressEnd);
  assert.ok(
    phaseProgress.indexOf('phase-progress-row time') <
      phaseProgress.indexOf('phase-progress-row contribution'),
  );
  const childProgressStart = page.indexOf('<div className="phase-progress-stack compact">');
  const childProgressEnd = page.indexOf('<div className="child-phase-actions">', childProgressStart);
  const childProgress = page.slice(childProgressStart, childProgressEnd);
  assert.ok(
    childProgress.indexOf('phase-progress-row time') <
      childProgress.indexOf('phase-progress-row contribution'),
  );
  assert.match(page, /timeProgress\(phase\.start, phase\.end\)/);
  assert.match(page, /timeProgress\(child\.start, child\.end\)/);
  assert.match(page, /今天不会提前算作已经过完/);
  assert.match(uiRefresh, /\.phase-band\.time/);
  assert.match(uiRefresh, /linear-gradient\(90deg, #7583ee, #5b6df8\)/);
  assert.match(uiRefresh, /linear-gradient\(90deg, #ff8a4c, #ff5f67\)/);
});

test("counts only fully elapsed Beijing days for plan time progress", () => {
  assert.match(beijingTime, /BEIJING_TIME_ZONE = "Asia\/Shanghai"/);
  assert.match(beijingTime, /if \(currentDate <= start\) return 0/);
  assert.match(beijingTime, /if \(currentDate > end\) return 100/);
  assert.match(beijingTime, /completedCalendarDays\(start, currentDate\)/);
  assert.match(beijingTime, /inclusiveCalendarDays\(start, end\)/);
  assert.match(page, /北京时间 · 完整天数/);
  assert.match(page, /Date\.UTC\(year, monthNumber - 1, 1\)/);
  assert.match(page, /getUTCDay\(\)/);
  assert.match(planningRoute, /date\(input\.today, beijingToday\(\)\)/);
  assert.doesNotMatch(page, /new Date\(`\$\{date\}T00:00:00`\)/);
  assert.doesNotMatch(planningRoute, /toISOString\(\)\.slice\(0, 10\)/);
  assert.equal(inclusiveCalendarDays("2026-08-01", "2026-08-31"), 31);
  assert.equal(completedPlanTimePercent("2026-08-01", "2026-08-31", "2026-08-01"), 0);
  assert.equal(
    Number(completedPlanTimePercent("2026-08-01", "2026-08-31", "2026-08-02").toFixed(1)),
    3.2,
  );
  assert.equal(
    Number(completedPlanTimePercent("2026-08-01", "2026-08-31", "2026-08-31").toFixed(1)),
    96.8,
  );
  assert.equal(completedPlanTimePercent("2026-08-01", "2026-08-31", "2026-09-01"), 100);
  assert.equal(beijingToday(new Date("2026-07-31T16:00:00.000Z")), "2026-08-01");
  assert.match(page, /计划内可用 <b>\{remainingDays\}<\/b> 天（含今天）/);
});

test("opens the calendar on the current Beijing month and selected day", () => {
  assert.match(page, /useState\(\(\) => todayIso\(\)\.slice\(0, 7\)\)/);
  assert.match(page, /function openView\(nextView: View\)/);
  assert.match(page, /if \(nextView === "calendar"\)/);
  assert.match(page, /const beijingToday = todayIso\(\)/);
  assert.match(page, /setCalendarMonth\(beijingToday\.slice\(0, 7\)\)/);
  assert.match(page, /setSelectedDate\(beijingToday\)/);
  assert.equal((page.match(/onClick=\{\(\) => openView\(item\.id\)\}/g) || []).length, 2);
  assert.doesNotMatch(page, /useState\("2026-07"\)/);
});

test("lets the owner manage the complete daily motivation library", () => {
  assert.match(page, /motivationLibrary\?: MotivationItem\[\]/);
  assert.match(page, /管理每日激励/);
  assert.match(page, /新增激励/);
  assert.match(page, /激励内容/);
  assert.match(page, /作者或出处（可选）/);
  assert.match(page, /行动启示（可选）/);
  assert.match(page, /确认删除/);
  assert.match(page, /还没有激励内容/);
  assert.match(page, /恢复内置内容/);
  assert.match(page, /人物札记/);
  assert.match(page, /《论语·泰伯》/);
  assert.match(page, /司马迁《报任安书》与《史记》/);
  assert.match(page, /二十余年间，他并非等待灵感成熟/);
  assert.match(uiRefresh, /\.quote-card::before \{\s*content: none;/);
  assert.match(uiRefresh, /\.quote-card\.story blockquote/);
  assert.match(page, /state\.motivationLibrary === undefined/);
});

test("ships a researched hundred-plus classical motivation library", () => {
  assert.equal(CLASSIC_MOTIVATION_COUNTS.silkLaozi, 70);
  assert.equal(CLASSIC_MOTIVATION_COUNTS.zhuangzi, 30);
  assert.equal(CLASSIC_MOTIVATION_COUNTS.diamondSutra, 5);
  assert.equal(CLASSIC_MOTIVATION_COUNTS.zen, 5);
  assert.equal(CLASSIC_MOTIVATIONS.length, 110);
  assert.equal(new Set(CLASSIC_MOTIVATIONS.map((item) => item.id)).size, 110);
  assert.ok(CLASSIC_MOTIVATIONS.every((item) => item.text && item.source && item.action));
  assert.match(page, /MOTIVATION_LIBRARY_VERSION = 2/);
  assert.match(page, /upgradeMotivationLibrary/);
  assert.match(page, /CLASSIC_MOTIVATIONS\.filter/);
  assert.match(page, /搜索原文、出处或行动启示/);
  assert.match(page, /显示 \{visibleLibrary\.length\} \/ \{library\.length\} 条/);
  assert.match(uiRefresh, /\.motivation-library-search/);
});

test("completes stage editing with protected deletion and child preservation", () => {
  assert.match(page, /删除这个阶段/);
  assert.match(page, /确认删除阶段/);
  assert.match(page, /只会删除这一条阶段安排/);
  assert.match(page, /自动提升为主阶段/);
  assert.match(page, /每日记录与目标数据不会受到影响/);
  assert.match(page, /phase\.parentId === id \? \{ \.\.\.phase, parentId: null \}/);
  assert.match(page, /还没有阶段安排/);
  assert.match(page, /创建第一个阶段/);
});

test("identifies opt-in DeepSeek surfaces and exposes quota failures clearly", () => {
  assert.match(aiService, /process\.env\.BOWANG_ENABLE_AI === "1"/);
  for (const route of [adviceRoute, planningRoute, dailyRecommendationRoute]) {
    assert.match(route, /configuredDeepSeekKey\(\)/);
  }
  const deepSeekCalls = `${adviceRoute}\n${planningRoute}\n${dailyRecommendationRoute}`.match(
    /api\.deepseek\.com\/chat\/completions/g,
  );
  assert.equal(deepSeekCalls?.length, 3);
  assert.match(aiService, /status === 402/);
  assert.match(aiService, /quota_exhausted/);
  assert.match(aiService, /DeepSeek API 余额不足/);
  assert.match(adviceRoute, /serviceIssue: issueForDeepSeekStatus/);
  assert.match(adviceRoute, /\.\.\.fallback/);
  assert.match(planningRoute, /aiIssueResponse/);
  assert.match(dailyRecommendationRoute, /aiIssueResponse/);
  assert.match(page, /DeepSeek 服务提醒/);
  assert.match(page, /每次点击调用一次 DeepSeek API/);
  assert.match(page, /每次分析整份计划会调用一次 DeepSeek API/);
  assert.match(page, /每次发送修改都会调用一次 DeepSeek API/);
  assert.match(page, /下方已自动改用基础规则估算/);
});

test("shares one persistent plan memory across planning, daily recommendations, and progress advice", () => {
  assert.match(page, /aiMemory\?: SharedAiMemory/);
  assert.match(page, /dailyRecommendations\?: Record<string, DailyRecommendation>/);
  assert.match(page, /messages: \[/);
  assert.match(page, /\.slice\(-40\)/);
  assert.match(page, /sharedPlanContext/);
  assert.match(page, /sharedContext,/);
  assert.doesNotMatch(adviceRoute, /shared_plan_context/);
  assert.match(adviceRoute, /focused_goal_context/);
  assert.match(planningRoute, /shared_plan_context/);
  assert.match(dailyRecommendationRoute, /shared_plan_context/);
  assert.match(page, /今日推荐做什么/);
  assert.match(page, /调整推荐/);
  assert.match(page, /让 AI 评估并调整/);
  assert.match(page, /可以直接修改并保存，不需要调用 AI/);
  assert.match(page, /打开窗口和手动保存不会调用/);
  assert.match(page, /dailyBaselineRecommendation/);
  assert.match(dailyRecommendationRoute, /最多 5 行/);
  assert.match(dailyRecommendationRoute, /真实单位/);
  assert.match(dailyRecommendationRoute, /明显过载/);
});

test("shares one structured understanding for every judgment goal across all AI surfaces", () => {
  assert.match(page, /type GoalUnderstanding =/);
  assert.match(page, /understanding\?: GoalUnderstanding/);
  assert.match(page, /focusedGoalAiContext/);
  assert.match(page, /focusedGoalContext: focusedGoalAiContext\(goal, sharedContext\)/);
  assert.match(page, /contextVersion: 2/);
  assert.match(page, /message\.goalId === goal\.id/);
  assert.match(page, /goalId: goal\.id/);
  assert.match(page, /本次 AI 使用规划中的统一目标理解/);
  assert.match(page, /规划理解已同步/);
  assert.match(planningRoute, /每个 judgment 目标都必须生成 understanding/);
  assert.match(planningRoute, /completionDefinition/);
  assert.match(planningRoute, /includedWork/);
  assert.match(planningRoute, /excludedWork/);
  assert.match(planningRoute, /evidenceSignals/);
  assert.match(planningRoute, /progressAnchors/);
  assert.match(adviceRoute, /focused_goal_context/);
  assert.match(adviceRoute, /focused_goal_context 是唯一可信的目标记忆/);
  assert.match(adviceRoute, /严禁输出累计进度/);
  assert.match(dailyRecommendationRoute, /不要在今日推荐中另行发明一套目标含义/);
  assert.match(planWordExport, /判断型目标的统一理解口径/);
  assert.match(uiRefresh, /\.goal-context-note/);
  assert.match(uiRefresh, /\.goal-understanding-status/);
});

test("keeps every numeric field editable before converting it on save", () => {
  assert.match(page, /type NumericDraft = string/);
  assert.match(page, /if \(value\.trim\(\) === ""\) return null/);
  assert.match(page, /const numericValue =/);
  assert.equal((page.match(/type="number"/g) || []).length, 10);
  assert.equal(
    (page.match(/onFocus=\{selectNumericInput\}/g) || []).length,
    10,
  );
  assert.match(page, /amount: numericDraft\(initial\?\.amount\)/);
  assert.match(page, /selfEstimate: numericDraft\(initial\?\.selfEstimate\)/);
  assert.match(page, /target: ""/);
  assert.match(page, /targetShare: ""/);
  assert.doesNotMatch(
    page,
    /setForm\(\{ \.\.\.form, (?:duration|amount|selfEstimate|confirmed|target|weight|targetShare): Number\(event\.target\.value\)/,
  );
});

test("lets daily records skip DeepSeek and save a directly confirmed value", () => {
  assert.match(page, /今天完成了什么（可选）/);
  assert.match(page, /不填写也能直接确认并保存最终进度/);
  assert.match(page, /获取 AI 参考值（可选）/);
  assert.match(page, /仅点击此按钮时调用一次 DeepSeek API/);
  assert.match(page, /无需等待 AI，可以直接填写/);
  assert.match(page, /quantityMode \? "等待数量" : "直接填写"/);
  assert.match(page, /: advice \|\| \{/);
  assert.match(page, /本次未调用 DeepSeek，最终进度由用户直接确认/);
  assert.doesNotMatch(page, /本次直接确认了进度，未填写成果说明/);
  assert.match(page, /automaticQuantityProgress === null/);
  assert.doesNotMatch(page, /disabled=\{!advice \|\| parsedNumericDraft\(form\.confirmed\) === null\}/);
  assert.doesNotMatch(page, /if \(!goal \|\| !advice\) return/);
});

test("merges today's records into the today investment summary", () => {
  const todayStart = page.indexOf("function TodayView");
  const todayEnd = page.indexOf("function CalendarView", todayStart);
  const todayView = page.slice(todayStart, todayEnd);
  assert.match(todayView, /className="today-investment-summary"/);
  assert.match(todayView, /className="today-investment-details"/);
  assert.match(todayView, /今日投入明细/);
  assert.match(todayView, /todayLogs\.map/);
  assert.match(todayView, /log\.kind === "adjustment" \? "进度校准" : formatDuration\(log\.duration\)/);
  assert.doesNotMatch(todayView, /className="today-log-list"/);
  assert.doesNotMatch(todayView, /今天完成的内容/);
  assert.match(uiRefresh, /\.today-investment-details/);
  assert.match(uiRefresh, /\.today-investment-list article/);
});

test("calculates measurable daily progress immediately without DeepSeek", () => {
  assert.match(page, /按实际数量自动预估/);
  assert.match(page, /无需调用 DeepSeek/);
  assert.match(page, /quantityProgressPercent\(goal, parsedAmount\)/);
  assert.match(page, /confirmed: quantityProgressPercent\(goal, log\.amount\)/);
  assert.match(adviceRoute, /goalMeasurementMode\(input\.goal\) === "quantity"/);
  assert.match(adviceRoute, /return Response\.json\(fallback\)/);
  assert.match(adviceRoute, /不调用 AI，也不做主观折损/);
  assert.match(uiRefresh, /\.quantity-auto-estimate/);
});

test("keeps calendar record cards focused by removing repeated advisor blocks", () => {
  assert.doesNotMatch(page, /className="mini-advice"/);
  assert.doesNotMatch(page, /<span>参谋建议<\/span>/);
  assert.doesNotMatch(uiRefresh, /\.mini-advice/);
});

test("builds a private heart-trace wall with text-first image memories", () => {
  const wallStart = page.indexOf("function HeartTraceView");
  const wallEnd = page.indexOf("function TimelineView", wallStart);
  const wall = page.slice(wallStart, wallEnd);
  const detailStart = page.indexOf("function HeartTraceDetailModal");
  const detailEnd = page.indexOf("function MotivationLibraryModal", detailStart);
  const detail = page.slice(detailStart, detailEnd);
  assert.match(page, /id: "heart", label: "心迹", hint: "写给自己"/);
  assert.match(page, /写给今天的自己/);
  assert.match(page, /随机回看/);
  assert.match(page, /标记为珍藏/);
  assert.match(page, /这一天的心迹/);
  assert.match(page, /heartTraces\?: HeartTrace\[\]/);
  assert.match(page, /type="file"[\s\S]{0,120}accept="image\/\*"[\s\S]{0,120}multiple/);
  assert.match(page, /onPaste=\{pasteClipboardImages\}/);
  assert.match(page, /navigator\.clipboard\?\.read/);
  assert.match(page, /event\.clipboardData\.items/);
  assert.match(page, /粘贴剪贴板图片/);
  assert.match(page, /按 ⌘V \/ Ctrl\+V/);
  assert.match(page, /queueImageFiles\(files\)/);
  assert.match(page, /每篇心迹最多保存 6 张图片/);
  assert.match(page, /HEART_IMAGE_MAX_SOURCE_BYTES = 25 \* 1024 \* 1024/);
  assert.match(page, /HEART_IMAGE_TARGET_BYTES = 1\.5 \* 1024 \* 1024/);
  assert.match(page, /HEART_IMAGE_MAX_EDGE = 1800/);
  assert.match(page, /async function optimizeHeartImage/);
  assert.match(page, /canvas\.toBlob\(resolve, "image\/jpeg", quality\)/);
  assert.match(page, /for \(const \[index, image\] of pending\.entries\(\)\)/);
  assert.match(page, /response\.headers\.get\("content-type"\)/);
  assert.match(page, /response\.status === 413/);
  assert.doesNotMatch(page, /method: "DELETE"[\s\S]{0,120}uploadedDuringSave/);
  assert.match(page, /大图保存时自动优化/);
  assert.match(page, /查看与管理 →/);
  assert.match(page, /管理这篇心迹/);
  assert.match(page, /修改这篇/);
  assert.match(page, /删除这篇/);
  assert.match(page, /确认删除这篇心迹/);
  assert.ok(wall.indexOf("heart-card-copy") < wall.indexOf("heart-card-cover"));
  assert.match(wall, /HeartImageAsset image=\{trace\.images\[0\]\}/);
  assert.doesNotMatch(wall, /size-\$\{/);
  assert.ok(detail.indexOf("heart-detail-copy") < detail.indexOf("heart-detail-gallery"));
  assert.match(detail, /图片 \{imageIndex \+ 1\} \/ \{trace\.images\.length\} · 可选放大/);
  assert.match(page, /文字会始终显示在图片之前/);
  assert.match(uiRefresh, /\.heart-wall/);
  assert.match(uiRefresh, /\.heart-card-cover img[\s\S]{0,180}object-fit: contain/);
  assert.match(uiRefresh, /\.heart-detail-gallery img[\s\S]{0,180}height: auto;[\s\S]{0,180}object-fit: contain/);
  assert.match(uiRefresh, /\.heart-image-drafts img[\s\S]{0,180}object-fit: contain/);
  assert.match(uiRefresh, /grid-template-columns: repeat\(6, 1fr\)/);
  assert.match(heartImagesRoute, /env\.MEDIA\.put/);
  assert.match(heartImagesRoute, /env\.MEDIA\.get/);
  assert.match(heartImagesRoute, /env\.MEDIA\.delete/);
  assert.match(heartImagesRoute, /MAX_IMAGE_BYTES = 8 \* 1024 \* 1024/);
});

test("repairs legacy heart-image MIME mismatches and avoids blank image panels", () => {
  assert.match(heartImagesRoute, /function detectedImageType\(buffer: ArrayBuffer\)/);
  assert.match(heartImagesRoute, /bytes\[0\] === 0xff && bytes\[1\] === 0xd8/);
  assert.match(heartImagesRoute, /ascii\(bytes, 1, 3\) === "PNG"/);
  assert.match(heartImagesRoute, /const contentType = detectedImageType\(buffer\)/);
  assert.match(heartImagesRoute, /httpMetadata: \{ contentType \}/);
  assert.match(heartImagesRoute, /if \(contentType\) headers\.set\("Content-Type", contentType\)/);
  assert.match(heartImagesRoute, /headers\.set\("X-Content-Type-Options", "nosniff"\)/);
  assert.match(page, /HEART_IMAGE_RENDER_REVISION = 2/);
  assert.match(page, /function HeartImageAsset/);
  assert.match(page, /if \(attempt === 0\) setAttempt\(1\)/);
  assert.match(page, /照片暂时未加载/);
  assert.match(uiRefresh, /\.heart-image-fallback/);
});

test("saves daily summaries through a dedicated modal without overwriting ratings", () => {
  assert.match(page, /\| "day-summary"/);
  assert.match(page, /function saveDaySummary\(date: string, note: string\)/);
  assert.match(page, /note: previous\?\.note \|\| ""/);
  assert.match(page, /function DaySummaryModal/);
  assert.match(page, /title=\{initial\.trim\(\) \? "修改当天总结" : "写下当天总结"\}/);
  assert.match(page, /className="day-summary-entry"/);
  assert.match(page, />写当天总结</);
  assert.match(page, /onClick=\{onOpenSummary\}/);
  assert.match(page, /saveDaySummary\(selectedDate, note\)/);
  assert.match(page, /maxLength=\{6000\}/);
  assert.doesNotMatch(page, /day-summary-input-/);
  assert.doesNotMatch(page, /保存评价与总结/);
  assert.match(uiRefresh, /\.day-summary-modal/);
  assert.match(uiRefresh, /\.day-summary-entry/);
});

test("provides complete data backups, guarded restore, and offline copies", () => {
  assert.match(page, /数据与版本中心/);
  assert.match(page, /第 \{APP_RELEASE\.version\} 版/);
  assert.match(page, /创建完整备份/);
  assert.match(page, /恢复前会自动再备份一次当前状态/);
  assert.match(page, /下载数据副本/);
  assert.match(page, /导入数据副本/);
  assert.match(page, /before_import/);
  assert.match(page, /isImportableAppState/);
  assert.match(uiRefresh, /\.data-center-modal/);
  assert.match(uiRefresh, /\.backup-list/);
  assert.match(dbSchema, /stateBackups = sqliteTable\("state_backups"/);
  assert.match(page, /import \{ APP_RELEASE \} from "\.\/lib\/app-release"/);
  assert.match(backupsRoute, /const APP_VERSION = APP_RELEASE\.version/);
  assert.match(stateStorage, /version: APP_RELEASE\.version/);
  assert.match(backupsRoute, /data-backups\/\$\{id\}/);
  assert.match(backupsRoute, /await createBackup\("恢复前自动备份", "before_restore", expected, body\.id\)/);
  assert.match(backupsRoute, /env\.MEDIA\.put\(image\.key/);
  assert.match(backupsRoute, /MAX_BACKUPS = 30/);
});

test("keeps level-five calendar data readable without a white inset card", () => {
  assert.match(
    uiRefresh,
    /\.day-cell\.is-past\.score-5 > div\s*\{[\s\S]*?background: transparent;[\s\S]*?box-shadow: none;/,
  );
  assert.doesNotMatch(
    uiRefresh,
    /\.day-cell\.is-past\.score-5 > div\s*\{[\s\S]*?background: rgba\(255, 255, 255, 0\.82\)/,
  );
  assert.match(
    uiRefresh,
    /\.day-cell\.is-past\.score-5 > div b[\s\S]*?text-shadow:/,
  );
});

test("exports an editable Word analysis archive without calling DeepSeek", () => {
  assert.match(page, /导出计划分析 Word/);
  assert.match(page, /记录开始/);
  assert.match(page, /记录结束/);
  assert.match(page, /计划总览/);
  assert.match(page, /目标与权重/);
  assert.match(page, /阶段安排/);
  assert.match(page, /每日汇总/);
  assert.match(page, /紧凑推进明细/);
  assert.match(page, /复盘提纲/);
  assert.match(page, /只读取现有数据，不调用 DeepSeek/);
  assert.match(page, /await import\("\.\/lib\/plan-word-export"\)/);
  assert.match(planWordExport, /buildPlanAnalysisDocument/);
  assert.match(planWordExport, /Packer\.toBlob/);
  assert.match(planWordExport, /复盘问题与分析提示/);
  assert.match(planWordExport, /数值记录集中在一张表中/);
  assert.match(planWordExport, /compactRecordNote/);
  assert.doesNotMatch(planWordExport, /pageBreakHeading/);
  assert.doesNotMatch(planWordExport, /以下记录按日期从早到晚排列/);
  assert.match(planWordExport, /API Key、登录凭据、备份文件、每日激励库/);
  assert.doesNotMatch(planWordExport, /fetch\(/);
  assert.doesNotMatch(planWordExport, /api\.deepseek\.com/);
  assert.match(uiRefresh, /\.analysis-export/);

  const snapshot = buildPlanExportSnapshot(planExportFixture, {
    rangeStart: "2024-04-01",
    rangeEnd: "2024-04-08",
    exportedAt: "2024-04-09T00:00:00.000Z",
  });
  assert.equal(snapshot.goals.length, 3);
  assert.equal(snapshot.phases.length, 3);
  assert.equal(snapshot.records.length, 10);
  assert.equal(snapshot.days.length, 8);
  assert.equal(snapshot.metrics.totalDuration, 370);
  assert.equal(snapshot.goals.find((goal) => goal.id === "instructions")?.completedAmount, 12);
  assert.equal(snapshot.goals.find((goal) => goal.id === "instructions")?.progressSnapshot.legacyAdjustmentCount, 1);
  assert.equal(snapshot.phases.find((phase) => phase.id === "first-pass")?.activeDays, 7);
  assert.equal(snapshot.days.find((day) => day.date === "2024-04-04")?.assessment, "超额推进（系统）");
  assert.ok(snapshot.metrics.totalContribution > 0);
});

test("keeps every total plan as an independently switchable archive", () => {
  assert.match(page, /type PlanPortfolio =/);
  assert.match(page, /schemaVersion: 2/);
  assert.match(page, /activePlanId/);
  assert.match(page, /upgradeStoredPortfolio/);
  assert.match(page, /createBlankPlanState/);
  assert.match(page, /总计划管理/);
  assert.match(page, /每个总计划都是一份独立档案/);
  assert.match(page, /创建后会进入完全空白的新计划/);
  assert.match(page, /目标、阶段、日历、心迹、规划对话和 AI 记忆只属于各自的总计划/);
  assert.match(page, /key=\{`view:[a-z]+:\$\{portfolio\.activePlanId\}`\}/);
  assert.match(page, /persistPortfolio\(current\)/);
  assert.match(page, /至少需要保留一个总计划/);
  assert.match(page, /删除“\$\{target\.state\.plan\.name\}”前自动备份/);
  assert.match(stateAttachments, /function workspaceStates/);
  assert.match(backupsRoute, /plans: workspaces\.length/);
  assert.match(stateStorage, /STATE_ROW_LIMIT_BYTES = 2_000_000/);
  assert.match(uiRefresh, /\.plan-manager-modal/);
  assert.match(uiRefresh, /\.empty-plan-guide/);
});

test("stores one private Word or PDF summary for each total plan", () => {
  assert.match(page, /type PlanSummaryDocument =/);
  assert.match(page, /planSummary\?: PlanSummaryDocument/);
  assert.match(page, /总计划总结/);
  assert.match(page, /粘贴剪贴板文件/);
  assert.match(page, /确认替换并保存/);
  assert.match(page, /WordPlanSummaryReader/);
  assert.match(page, /components\/word-plan-summary-reader/);
  assert.match(page, /下载原文件/);
  assert.match(page, /完整备份中的副本不会被删除/);
  assert.match(planSummaryRoute, /MAX_DOCUMENT_BYTES = 25 \* 1024 \* 1024/);
  assert.match(planSummaryRoute, /plan-summaries\/\$\{id\}/);
  assert.match(planSummaryRoute, /Content-Disposition/);
  assert.match(planSummaryRoute, /env\.MEDIA\.put/);
  assert.doesNotMatch(planSummaryRoute, /env\.MEDIA\.delete/);
  assert.match(stateAttachments, /workspace\.planSummary/);
  assert.match(backupsRoute, /copiedDocuments/);
  assert.match(uiRefresh, /\.plan-summary-modal/);
  assert.match(uiRefresh, /\.word-plan-summary/);
});

test("keeps view keys separate from dialog keys when both refer to the active plan", () => {
  const home = page.slice(page.indexOf("export default function Home"), page.indexOf("function TodayView"));
  const planKeys = Array.from(home.matchAll(/key=\{[^\n]*(?:portfolio\.activePlanId|editingId)[^\n]*\}/g), (match) => match[0]);
  assert.equal(planKeys.length, 8);
  assert.ok(planKeys.every((key) => /key=\{`(?:view|dialog):[a-z-]+:/.test(key)));
  assert.equal(new Set(planKeys).size, planKeys.length);
  assert.match(home, /<PlanSummaryModal\s+key=\{`dialog:summary:\$\{editingId\}`\}/);
});

test("keeps the plan name and horizontal summary controls inside one header frame", () => {
  assert.match(page, /title=\{state\.planSummary \? "查看总计划总结"/);
  assert.match(page, />\s*总结\s*<\/button>/);
  assert.match(uiRefresh, /\.plan-switcher\s*\{[\s\S]*?overflow: hidden;/);
  assert.match(uiRefresh, /\.plan-switcher span\s*\{[\s\S]*?flex: 1 1 auto;[\s\S]*?text-overflow: ellipsis;[\s\S]*?white-space: nowrap;/);
  assert.match(uiRefresh, /\.plan-switcher button\s*\{[\s\S]*?flex: 0 0 auto;[\s\S]*?white-space: nowrap;[\s\S]*?word-break: keep-all;/);
  assert.match(uiRefresh, /@media \(max-width: 700px\)[\s\S]*?\.topbar-tools \.plan-switcher > span\s*\{[\s\S]*?display: block;/);
});

test("organizes each goal history by plan time, phase, and date", () => {
  const calendarStart = page.indexOf("function CalendarView");
  const calendarEnd = page.indexOf("function HeartTraceView", calendarStart);
  const calendarView = page.slice(calendarStart, calendarEnd);

  assert.match(page, /查询历史进度/);
  assert.match(page, /modal === "goal-history"/);
  assert.match(page, /function GoalHistoryModal/);
  assert.match(page, /总计划投入热力图/);
  assert.match(page, /各阶段投入情况/);
  assert.match(page, /逐日推进记录/);
  assert.match(page, /enumerateIsoDates\(state\.plan\.start, state\.plan\.end\)/);
  assert.match(page, /mondayFirstWeekday\(state\.plan\.start\)/);
  assert.match(page, /function hourlyHeatmapLevel/);
  assert.match(page, /Math\.ceil\(safeMinutes \/ 60\)/);
  assert.match(page, /const level = hourlyHeatmapLevel\(duration\)/);
  assert.match(page, /未投入/);
  assert.match(page, /0–1h/);
  assert.match(page, /1–2h/);
  assert.match(page, /2–3h/);
  assert.match(page, /3–4h/);
  assert.match(page, />4h/);
  assert.doesNotMatch(page, /duration \/ maxDailyDuration/);
  assert.match(page, /log\.goalId === goalId/);
  assert.match(page, /weightedContributionForLog\(log, state\.goals\)/);
  assert.match(page, /log\.date >= phase\.start && log\.date <= phase\.end/);
  assert.match(page, /只有进度校准而没有计时时，以橙色轮廓标出/);
  assert.doesNotMatch(calendarView, /查询历史进度/);
  assert.match(uiRefresh, /\.goal-history-modal/);
  assert.match(uiRefresh, /\.goal-heatmap-grid/);
  assert.match(uiRefresh, /\.goal-phase-history-grid/);
  assert.match(uiRefresh, /\.goal-daily-history-list/);
});

test("asks AI to establish semantic understanding before assigning numbers", () => {
  assert.match(planningRoute, /事实提取/);
  assert.match(planningRoute, /语义对齐/);
  assert.match(planningRoute, /时间容量做一致性检查/);
  assert.match(planningRoute, /recentEvidence/);
  assert.match(planningRoute, /assistantMessage 必须先用清楚的中文复述/);
});

test("recalculates measurable history from actual amounts when target totals change", () => {
  const goal = {
    id: "questions",
    target: 200,
    unit: "题",
    weight: 40,
    measurementMode: "quantity",
  };
  const logs = [{ goalId: "questions", amount: 1, confirmed: 0.5, kind: "work" }];
  assert.equal(goalMeasurementMode(goal), "quantity");
  assert.equal(
    goalMeasurementMode({ ...goal, measurementMode: "judgment" }),
    "quantity",
  );
  assert.equal(
    goalMeasurementMode({ target: 100, unit: "%", measurementMode: "quantity" }),
    "judgment",
  );
  assert.equal(quantityProgressPercent(goal, 1), 0.5);
  assert.equal(progressPercentForLog(logs[0], goal), 0.5);
  assert.equal(actualAmountForGoal(goal, logs), 1);
  assert.equal(goalProgressForLogs(goal, logs), 0.5);
  const revised = { ...goal, target: 100 };
  assert.equal(progressPercentForLog(logs[0], revised), 1);
  assert.equal(goalProgressForLogs(revised, logs), 1);
  assert.equal(weightedContributionForLog(logs[0], [revised]), 0.4);
});

test("keeps judgment progress independent and exposes legacy quantity corrections for confirmation", () => {
  const judgment = { id: "research", target: 100, unit: "%", weight: 20, measurementMode: "judgment" };
  const judgmentLog = { goalId: "research", amount: 7, confirmed: 12, kind: "work" };
  assert.equal(progressPercentForLog(judgmentLog, judgment), 12);
  const measurable = { id: "pages", target: 100, unit: "页", weight: 30, measurementMode: "quantity" };
  const correction = { goalId: "pages", amount: 0, confirmed: -2, kind: "adjustment" };
  assert.equal(progressPercentForLog(correction, measurable), -2);
  assert.equal(isLegacyQuantityAdjustment(correction, measurable), true);
  assert.equal(quantityAmountForLog(correction, measurable), -2);
  assert.equal(actualAmountForGoal(measurable, [correction]), -2);
});

test("uses one quantity ledger for daily work, new calibrations, and legacy percentage equivalents", () => {
  const goal = {
    id: "math",
    target: 622,
    unit: "页",
    weight: 25,
    measurementMode: "quantity",
  };
  const logs = [
    { id: "work", date: "2026-07-30", goalId: "math", amount: 62, confirmed: 10, kind: "work" },
    { id: "legacy", date: "2026-07-31", goalId: "math", amount: 0, confirmed: 9.3, kind: "adjustment" },
  ];
  const snapshot = goalProgressSnapshot(goal, logs);
  assert.equal(snapshot.directAmount, 62);
  assert.equal(snapshot.legacyAdjustmentCount, 1);
  assert.equal(Number(snapshot.legacyEquivalentAmount.toFixed(3)), 57.846);
  assert.equal(Number(snapshot.effectiveAmount.toFixed(3)), 119.846);
  assert.equal(Number(snapshot.progress.toFixed(1)), 19.3);

  const confirmedLogs = [
    logs[0],
    {
      ...logs[1],
      amount: 58,
      confirmed: Number((58 / 622 * 100).toFixed(1)),
      adjustmentMode: "quantity",
    },
  ];
  const confirmedSnapshot = goalProgressSnapshot(goal, confirmedLogs);
  assert.equal(confirmedSnapshot.legacyAdjustmentCount, 0);
  assert.equal(confirmedSnapshot.effectiveAmount, 120);
  assert.equal(Number(confirmedSnapshot.progress.toFixed(1)), 19.3);

  const revised = { ...goal, target: 700 };
  const revisedSnapshot = goalProgressSnapshot(revised, confirmedLogs);
  assert.equal(revisedSnapshot.effectiveAmount, 120);
  assert.equal(Number(revisedSnapshot.progress.toFixed(1)), 17.1);
});

test("shows impact previews and lets planning AI rebaseline judgment goals", () => {
  assert.match(page, /进度计算方式/);
  assert.match(page, /按实际数量自动重算/);
  assert.match(page, /按判断进度确认/);
  assert.match(page, /target-change-preview/);
  assert.match(page, /所有有实际完成数量的历史记录会立刻按新总量重算/);
  assert.match(page, /规划 AI 重新定标/);
  assert.match(page, /progressRebaselineLogs/);
  assert.match(page, /goalProgressSnapshot/);
  assert.match(planningRoute, /measurementMode 使用 quantity/);
  assert.match(planningRoute, /measurementMode 使用 judgment/);
  assert.match(planWordExport, /数量型目标按有效累计数量与最新目标总量动态换算/);
});

test("includes only current-plan hearts within the complete plan dates, independent of record range", () => {
  const state = structuredClone(planExportFixture);
  state.plan.start = "2024-04-01";
  state.plan.end = "2024-04-30";
  state.heartTraces = [
    { id: "before", date: "2024-03-31", body: "exclude before", images: [] },
    { id: "end", date: "2024-04-30", title: "期末", body: "最后一天", images: [] },
    { id: "start", date: "2024-04-01", title: "起点", body: "第一天\n第二段", images: [{ key: "heart-traces/image", name: "图.png" }] },
    { id: "after", date: "2024-05-01", body: "exclude after", images: [] },
  ];
  state.planSummary = { key: "plan-summaries/private", name: "总结.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  state.aiMemory = { messages: [{ content: "do not export memory" }] };
  const snapshot = buildPlanExportSnapshot(state, { rangeStart: "2024-04-05", rangeEnd: "2024-04-08" });
  assert.deepEqual(snapshot.heartTraces.map((trace) => trace.id), ["start", "end"]);
  assert.equal(snapshot.heartTraces[0].body, "第一天\n第二段");
  assert.equal(snapshot.heartTraces[0].images.length, 1);
  assert.equal(snapshot.planSummary.name, "总结.docx");
  assert.equal(snapshot.planSummary.key, undefined);
  assert.equal(snapshot.aiMemory, undefined);
  assert.ok(snapshot.records.every((record) => record.date >= "2024-04-05" && record.date <= "2024-04-08"));
  assert.equal(buildPlanExportSnapshot(planExportFixture).heartTraces.length, 0);
  assert.equal(buildPlanExportSnapshot(planExportFixture).planSummary, null);
});

test("attachment failures abort the Word export instead of silently omitting the summary", async () => {
  const { loadPlanExportAttachments } = await import("../app/lib/plan-export-attachments.js");
  const state = { plan: { start: "2026-08-01", end: "2026-08-31" }, planSummary: { key: "plan-summaries/missing", name: "missing.docx" } };
  const previousFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url) => { requests.push(url); return { ok: false, status: 404 }; };
  try {
    await assert.rejects(loadPlanExportAttachments(state), /无法读取计划总结/);
    assert.deepEqual(requests, ["/api/plan-summary?key=plan-summaries%2Fmissing"]);
    await assert.rejects(loadPlanExportAttachments({ ...state, planSummary: { key: "https://outside.example/secret" } }), /地址无效/);
    assert.equal(requests.length, 1);
  } finally { globalThis.fetch = previousFetch; }
});
