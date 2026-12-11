import {
  AlignmentType,
  BorderStyle,
  Bookmark,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  InternalHyperlink,
  PageNumber,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableOfContents,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

import { planHeartTraces } from "./plan-export-attachments.js";
import { phaseExpectationSummary } from "./phase-goals.js";

import { buildDayScoreThresholds, validDayScoreThresholds, effectiveDayAssessment } from "./day-assessment.js";

import { BEIJING_TIME_ZONE, beijingToday, completedPlanTimePercent } from "./beijing-time.js";
import {
  goalMeasurementMode,
  goalProgressSnapshot,
  isLegacyQuantityAdjustment,
  progressPercentForLog,
  quantityAmountForLog,
  roundGoalAmount,
  weightedContributionForLog,
} from "./progress-contribution.js";

const PAGE_WIDTH_DXA = 12_240;
const PAGE_HEIGHT_DXA = 15_840;
const CONTENT_WIDTH_DXA = 9_360;
const BRAND_BLUE = "4056C8";
const DARK_BLUE = "233150";
const MUTED_BLUE = "66738E";
const PALE_BLUE = "E8EEF5";
const PALE_ORANGE = "FFF2EA";
const BORDER_COLOR = "CAD3E3";
const DOCUMENT_FONT = {
  ascii: "PingFang SC",
  hAnsi: "PingFang SC",
  eastAsia: "PingFang SC",
  cs: "PingFang SC",
};
const CHAPTERS = ["一、计划总览", "二、目标结构与当前状态", "三、阶段安排与区间归属", "四、按日执行全貌", "五、推进明细", "六、计划期间的心迹", "七、总计划总结", "八、复盘问题与分析提示"];

const safeNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const clamp = (value, min = 0, max = 100) =>
  Math.min(max, Math.max(min, safeNumber(value)));

const round = (value, digits = 1) => Number(safeNumber(value).toFixed(digits));

const signedPercent = (value) => `${value > 0 ? "+" : ""}${round(value)}%`;

const minutesLabel = (minutes) => {
  const safeMinutes = Math.max(0, Math.round(safeNumber(minutes)));
  const hours = Math.floor(safeMinutes / 60);
  const rest = safeMinutes % 60;
  if (!hours) return `${rest} 分钟`;
  if (!rest) return `${hours} 小时`;
  return `${hours} 小时 ${rest} 分`;
};

const dateLabel = (date) => date ? date.replaceAll("-", "/") : "—";

function orderedPhases(phases) {
  const roots = phases
    .filter((phase) => !phase.parentId)
    .sort((a, b) => a.start.localeCompare(b.start));
  const result = roots.flatMap((root) => [
    root,
    ...phases
      .filter((phase) => phase.parentId === root.id)
      .sort((a, b) => a.start.localeCompare(b.start)),
  ]);
  const included = new Set(result.map((phase) => phase.id));
  return [
    ...result,
    ...phases
      .filter((phase) => !included.has(phase.id))
      .sort((a, b) => a.start.localeCompare(b.start)),
  ];
}

function normalizeRange(state, rangeStart, rangeEnd) {
  const start = rangeStart || state.plan.start;
  const end = rangeEnd || beijingToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    throw new Error("请选择有效的导出日期范围。");
  }
  if (start > end) throw new Error("导出开始日期不能晚于结束日期。");
  return { start, end };
}

export function buildPlanExportSnapshot(state, options = {}) {
  const range = normalizeRange(state, options.rangeStart, options.rangeEnd);
  const goals = state.goals || [];
  const allLogs = state.logs || [];
  const logs = allLogs
    .filter((log) => log.date >= range.start && log.date <= range.end)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const goalById = new Map(goals.map((goal) => [goal.id, goal]));
  const goalProgress = Object.fromEntries(
    goals.map((goal) => [
      goal.id,
      clamp(goalProgressSnapshot(goal, allLogs).progress),
    ]),
  );
  const totalProgress = round(
    goals.reduce(
      (sum, goal) => sum + safeNumber(goalProgress[goal.id]) * (safeNumber(goal.weight) / 100),
      0,
    ),
  );

  const goalRows = goals.map((goal, index) => {
    const rangeLogs = logs.filter((log) => log.goalId === goal.id);
    const progress = round(goalProgress[goal.id]);
    const progressSnapshot = goalProgressSnapshot(goal, allLogs);
    const completedAmount = roundGoalAmount(goal, progressSnapshot.effectiveAmount);
    return {
      index: index + 1,
      ...goal,
      progress,
      completedAmount,
      progressSnapshot,
      rangeDuration: rangeLogs.reduce((sum, log) => sum + Math.max(0, safeNumber(log.duration)), 0),
      rangeProgress: round(
        rangeLogs.reduce((sum, log) => sum + progressPercentForLog(log, goal), 0),
      ),
      rangeContribution: round(rangeLogs.reduce(
        (sum, log) => sum + weightedContributionForLog(log, goals),
        0,
      )),
    };
  });

  const thresholds = validDayScoreThresholds(state.dayScoreThresholds) ? state.dayScoreThresholds : buildDayScoreThresholds(state.plan);
  const evaluationToday = beijingToday(new Date(options.exportedAt || new Date().toISOString()));
  const dailyMap = new Map();
  for (const log of logs) {
    const current = dailyMap.get(log.date) || {
      date: log.date,
      duration: 0,
      progress: 0,
      contribution: 0,
      goalIds: new Set(),
      contents: [],
      reflections: [],
      records: 0,
      goalProgress: {},
    };
    current.duration += Math.max(0, safeNumber(log.duration));
    current.progress += progressPercentForLog(log, goals);
    current.goalProgress[log.goalId] = (current.goalProgress[log.goalId] || 0) + progressPercentForLog(log, goals);
    current.contribution += weightedContributionForLog(log, goals);
    current.goalIds.add(log.goalId);
    if (log.content?.trim()) current.contents.push(log.content.trim());
    if (log.reflection?.trim()) current.reflections.push(log.reflection.trim());
    current.records += 1;
    dailyMap.set(log.date, current);
  }

  for (const [date, assessment] of Object.entries(state.dayAssessments || {})) {
    if (date < range.start || date > range.end || (!assessment.manual && !assessment.note?.trim()) || dailyMap.has(date)) continue;
    dailyMap.set(date, { date, duration: 0, progress: 0, contribution: 0, goalIds: new Set(), goalProgress: {}, contents: [], reflections: [], records: 0 });
  }

  const dailyRows = [...dailyMap.values()]
    .map((day) => {
      const assessment = state.dayAssessments?.[day.date];
      return {
        ...day,
        progress: round(day.progress),
        contribution: round(day.contribution),
        goals: [...day.goalIds].map((id) => goalById.get(id)?.name || "已删除目标"),
        goalProgressLabel: Object.entries(day.goalProgress).map(([id, value]) => `${goalById.get(id)?.name || "已删除目标"} ${signedPercent(value)}`).join("\n") || "无推进记录",
        assessment: effectiveDayAssessment(day.date, day.contribution, assessment, thresholds, evaluationToday),
        summary: assessment?.note?.trim() || "",
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const phaseRows = orderedPhases(state.phases || []).map((phase) => {
    const phaseLogs = logs.filter((log) => log.date >= phase.start && log.date <= phase.end);
    const level = phase.parentId ? "子阶段" : "主阶段";
    return {
      ...phase,
      targetShare: phaseExpectationSummary(phase, goals).total ?? 0,
      expectedContribution: phaseExpectationSummary(phase, goals),
      level,
      duration: phaseLogs.reduce((sum, log) => sum + Math.max(0, safeNumber(log.duration)), 0),
      contribution: round(phaseLogs.reduce(
        (sum, log) => sum + weightedContributionForLog(log, goals),
        0,
      )),
      activeDays: new Set(phaseLogs.map((log) => log.date)).size,
      timeProgress: round(completedPlanTimePercent(phase.start, phase.end, range.end)),
    };
  });

  const recordRows = logs.map((log, index) => {
    const goal = goalById.get(log.goalId);
    return {
      index: index + 1,
      ...log,
      goalName: goal?.name || "已删除目标",
      unit: goal?.unit || "",
      contribution: round(weightedContributionForLog(log, goals)),
      progress: round(progressPercentForLog(log, goals)),
      measurementMode: goal ? goalMeasurementMode(goal) : "judgment",
      effectiveAmount: goal && goalMeasurementMode(goal) === "quantity"
        ? roundGoalAmount(goal, quantityAmountForLog(log, goal))
        : safeNumber(log.amount),
      legacyQuantityAdjustment: Boolean(goal && isLegacyQuantityAdjustment(log, goal)),
      kindName: log.kind === "adjustment"
        ? goal && isLegacyQuantityAdjustment(log, goal)
          ? "旧百分比校准（待确认数量）"
          : log.adjustmentMode === "quantity"
            ? "数量校准"
            : "进度校正"
        : "日常推进",
    };
  });

  return {
    product: "博望之火",
    timeZone: BEIJING_TIME_ZONE,
    exportedAt: options.exportedAt || new Date().toISOString(),
    range,
    plan: state.plan,
    goals: goalRows,
    phases: phaseRows,
    days: dailyRows,
    records: recordRows,
    heartTraces: planHeartTraces(state),
    planSummary: state.planSummary ? { name: state.planSummary.name, type: state.planSummary.type } : null,
    metrics: {
      totalProgress,
      planTimeProgress: round(completedPlanTimePercent(state.plan.start, state.plan.end, range.end)),
      totalDuration: logs.reduce((sum, log) => sum + Math.max(0, safeNumber(log.duration)), 0),
      totalContribution: round(logs.reduce(
        (sum, log) => sum + weightedContributionForLog(log, goals),
        0,
      )),
      activeDays: new Set(logs.map((log) => log.date)).size,
      recordCount: logs.length,
    },
  };
}

function borders(color = BORDER_COLOR) {
  return {
    top: { style: BorderStyle.SINGLE, size: 4, color },
    bottom: { style: BorderStyle.SINGLE, size: 4, color },
    left: { style: BorderStyle.SINGLE, size: 4, color },
    right: { style: BorderStyle.SINGLE, size: 4, color },
    insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color },
    insideVertical: { style: BorderStyle.SINGLE, size: 4, color },
  };
}

function text(value, options = {}) {
  return new TextRun({ text: String(value ?? ""), font: DOCUMENT_FONT, ...options });
}

function bodyParagraph(value, options = {}) {
  return new Paragraph({
    style: "BodyText",
    ...options,
    children: options.children || [text(value)],
  });
}

function labelValue(label, value) {
  return new Paragraph({
    style: "BodyText",
    children: [
      text(`${label}：`, { bold: true, color: DARK_BLUE }),
      text(value || "—"),
    ],
  });
}

function heading(value, level = HeadingLevel.HEADING_1, options = {}) {
  const chapter = CHAPTERS.indexOf(value);
  return new Paragraph({
    heading: level,
    ...options,
    children: chapter >= 0
      ? [new Bookmark({ id: `chapter-${chapter + 1}`, children: [text(value)] })]
      : [text(value)],
  });
}

function sectionLabel(value) {
  return new Paragraph({
    spacing: { before: 80, after: 80 },
    children: [text(value, { bold: true, color: BRAND_BLUE, size: 18, allCaps: false })],
  });
}

function tableCell(value, width, options = {}) {
  const children = Array.isArray(value)
    ? value
    : [new Paragraph({
        style: "TableText",
        alignment: options.alignment || AlignmentType.LEFT,
        children: [text(value, { bold: options.bold, color: options.color })],
      })];
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    shading: options.fill ? { type: ShadingType.CLEAR, fill: options.fill } : undefined,
    verticalAlign: "center",
    children,
  });
}

function dataTable(headers, rows, widths) {
  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    borders: borders(),
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map((header, index) => tableCell(header, widths[index], {
          fill: PALE_BLUE,
          bold: true,
          color: DARK_BLUE,
        })),
      }),
      ...rows.map((row, rowIndex) => new TableRow({
        children: row.map((value, index) => tableCell(value, widths[index], {
          fill: rowIndex % 2 ? "F8FAFD" : "FFFFFF",
        })),
      })),
    ],
  });
}

function emptyNotice(message) {
  return bodyParagraph(message, {
    spacing: { before: 80, after: 140 },
    children: [text(message, { color: MUTED_BLUE, italics: true })],
  });
}

function compactRecordNote(record) {
  const parts = [];
  if (record.content?.trim()) parts.push(`完成内容：${record.content.trim()}`);
  if (record.reflection?.trim()) parts.push(`总结或阻碍：${record.reflection.trim()}`);
  if (!parts.length) return null;
  return new Paragraph({
    style: "BodyText",
    bullet: { level: 0 },
    children: [
      text(`${dateLabel(record.date)} · ${record.goalName}：`, { bold: true, color: DARK_BLUE }),
      text(parts.join("；")),
    ],
  });
}

function metricCell(label, value, fill) {
  return tableCell([
    new Paragraph({
      spacing: { after: 40 },
      children: [text(label, { color: MUTED_BLUE, size: 18 })],
    }),
    new Paragraph({
      children: [text(value, { bold: true, color: DARK_BLUE, size: 28 })],
    }),
  ], CONTENT_WIDTH_DXA / 3, { fill });
}

function attachmentBlocks(blocks, width = CONTENT_WIDTH_DXA) {
  return blocks.flatMap((block) => {
    if (block.kind === "image") {
      const maxWidth = width / 15 - 16;
      const scale = Math.min(1, maxWidth / block.width, 650 / block.height);
      return [new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new ImageRun({ data: block.data, type: block.type, transformation: { width: Math.max(1, Math.round(block.width * scale)), height: Math.max(1, Math.round(block.height * scale)) }, altText: { title: block.label || "附件图片", description: block.label || "附件图片", name: block.label || "附件图片" } })],
        spacing: { before: 80, after: 120 },
      })];
    }
    if (block.kind === "table") {
      const columns = Math.max(1, ...block.rows.map((row) => row.reduce((sum, cell) => sum + cell.span, 0)));
      return [new Table({
        width: { size: width, type: WidthType.DXA }, layout: TableLayoutType.FIXED, borders: borders(),
        rows: block.rows.map((row) => new TableRow({ children: row.map((cell) => {
          const cellWidth = Math.floor(width * cell.span / columns);
          const contents = attachmentBlocks(cell.blocks, cellWidth - 240);
          return new TableCell({ columnSpan: cell.span, width: { size: cellWidth, type: WidthType.DXA }, margins: { top: 80, bottom: 80, left: 120, right: 120 }, children: [...contents, new Paragraph("")] });
        }) })),
      }), bodyParagraph("")];
    }
    // Explicit paragraphs preserve original newlines instead of collapsing them.
    return String(block.text || "").split(/\r?\n/).map((line) => block.heading
      ? heading(line, HeadingLevel.HEADING_3)
      : bodyParagraph(line, block.bullet ? { bullet: { level: 0 } } : {}));
  });
}

export function buildPlanAnalysisDocument(state, options = {}) {
  const snapshot = buildPlanExportSnapshot(state, options);
  const attachments = options.attachments || { hearts: snapshot.heartTraces, summary: null };
  if ((!options.attachments && snapshot.heartTraces.some((trace) => trace.images.length)) || (snapshot.planSummary && !attachments.summary)) {
    throw new Error("附件尚未读取完成，请使用完整导出流程生成 Word。");
  }
  const exportedBeijing = new Intl.DateTimeFormat("zh-CN", {
    timeZone: BEIJING_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(snapshot.exportedAt));
  const children = [];

  children.push(
    new Paragraph({
      spacing: { after: 120 },
      children: [text("博望之火 · 计划执行档案", { bold: true, color: BRAND_BLUE, size: 20 })],
    }),
    new Paragraph({
      spacing: { after: 180 },
      children: [text(snapshot.plan.name, { bold: true, color: DARK_BLUE, size: 34 })],
    }),
    bodyParagraph("这份可编辑档案汇集了当前计划、推进记录、计划期间的心迹与已上传的计划总结。任务进度按推进记录计算，心迹与总结供复盘阅读。", {
      spacing: { after: 180, line: 320 },
    }),
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      borders: borders("D8DEEA"),
      rows: [new TableRow({
        children: [
          metricCell("当前总目标进度", `${snapshot.metrics.totalProgress}%`, PALE_BLUE),
          metricCell("记录区间投入", minutesLabel(snapshot.metrics.totalDuration), "F5F2FF"),
          metricCell("记录区间总计划贡献", signedPercent(snapshot.metrics.totalContribution), PALE_ORANGE),
        ],
      })],
    }),
    bodyParagraph(
      `推进记录范围：${dateLabel(snapshot.range.start)}—${dateLabel(snapshot.range.end)} · ${snapshot.metrics.activeDays} 个活跃日 · ${snapshot.metrics.recordCount} 条记录 · 生成于 ${exportedBeijing}（北京时间）`,
      { spacing: { before: 140, after: 160 } },
    ),
    heading("阅读范围与数字口径", HeadingLevel.HEADING_2),
    labelValue("当前累计状态", `生成时全部现有记录汇总，生成于 ${exportedBeijing}（北京时间），不会截断为所选区间末日。`),
    labelValue("区间执行与时间进度", `${dateLabel(snapshot.range.start)}—${dateLabel(snapshot.range.end)}；时间已行计算截至记录区间末日。每日评价按生成当天判断，今日显示进行中。`),
    labelValue("心迹与总结", `心迹覆盖完整计划 ${dateLabel(snapshot.plan.start)}—${dateLabel(snapshot.plan.end)}；总结采用当前上传文件，均不参与进度计算。`),
    new Paragraph({ children: [text("目录", { bold: true, color: BRAND_BLUE, size: 28 })], spacing: { before: 160, after: 120 } }),
    ...CHAPTERS.map((title, index) => bodyParagraph("", {
      spacing: { after: 40, line: 260 },
      children: [new InternalHyperlink({ anchor: `chapter-${index + 1}`, children: [text(title, { color: BRAND_BLUE, size: 20, underline: {} })] })],
    })),
    bodyParagraph("以上章节入口可直接点击。下方自动目录可在 Word 中右键更新域，在 WPS 中更新目录，生成页码与子标题；标题导航同样可以跳转章节。"),
    new TableOfContents("章节目录", { hyperlink: true, headingStyleRange: "1-2" }),
    heading("一、计划总览", HeadingLevel.HEADING_1),
    labelValue("计划名称", snapshot.plan.name),
    labelValue("计划起止", `${dateLabel(snapshot.plan.start)}—${dateLabel(snapshot.plan.end)}`),
    labelValue("时间已行", `${snapshot.metrics.planTimeProgress}%（按北京时间的完整已过天数计算）`),
    labelValue("计划说明", snapshot.plan.description || "未填写"),
  );

  children.push(
    heading("二、目标结构与当前状态", HeadingLevel.HEADING_1),
    snapshot.goals.length
      ? dataTable(
          ["目标", "当前状态", "当前进度", "所选区间执行", "权重 · 重要度 · 难度"],
          snapshot.goals.map((goal) => [
            goal.name,
            goalMeasurementMode(goal) === "quantity"
              ? `有效累计 ${goal.completedAmount} / ${round(goal.target)} ${goal.unit}${goal.progressSnapshot.legacyAdjustmentCount ? `\n含旧校准折算约 ${roundGoalAmount(goal, goal.progressSnapshot.legacyEquivalentAmount)} ${goal.unit}（待确认）` : ""}`
              : "判断型目标，按进度证据确认",
            `${goal.progress}%`,
            `推进 ${signedPercent(goal.rangeProgress)}\n贡献 ${signedPercent(goal.rangeContribution)}\n投入 ${minutesLabel(goal.rangeDuration)}`,
            `${round(goal.weight)}% · ${goal.importance}/5 · ${goal.difficulty}/5`,
          ]),
          [1900, 2360, 1000, 2200, 1900],
        )
      : emptyNotice("当前计划还没有目标。"),
    bodyParagraph("进度口径：数量型目标按有效累计数量与最新目标总量动态换算；判断型目标按规划中确认的完成定义和进度证据判断。", {
      spacing: { before: 100, after: 120 },
    }),
  );

  const judgmentGoalProfiles = snapshot.goals.filter(
    (goal) => goalMeasurementMode(goal) === "judgment" && goal.understanding,
  );
  if (judgmentGoalProfiles.length) {
    children.push(sectionLabel("判断型目标的统一理解口径"));
    for (const goal of judgmentGoalProfiles) {
      const understanding = goal.understanding;
      children.push(
        heading(goal.name, HeadingLevel.HEADING_2),
        labelValue("目标实质", understanding.summary),
        labelValue("完成定义", understanding.completionDefinition),
        labelValue("计入范围", (understanding.includedWork || []).join("；") || "未单独列出"),
        labelValue("排除范围", (understanding.excludedWork || []).join("；") || "未单独列出"),
        labelValue("推进证据", (understanding.evidenceSignals || []).join("；") || "未单独列出"),
        labelValue(
          "进度锚点",
          (understanding.progressAnchors || [])
            .map((anchor) => `${anchor.progress}%：${anchor.meaning}`)
            .join("；") || "未单独列出",
        ),
      );
    }
  }

  children.push(
    heading("三、阶段安排与区间归属", HeadingLevel.HEADING_1),
    snapshot.phases.length
      ? dataTable(
          ["阶段", "时间范围", "阶段目标", "时间与计划占比", "所选区间执行"],
          snapshot.phases.map((phase) => [
            `${phase.level}\n${phase.name}`,
            `${dateLabel(phase.start)}—${dateLabel(phase.end)}`,
            phase.goal || "未填写",
            `时间已行 ${phase.timeProgress}%\n期望贡献 ${phase.expectedContribution.total === null ? "未设置" : `${round(phase.targetShare)}%${phase.expectedContribution.incomplete ? "（部分）" : ""}`}`,
            `${minutesLabel(phase.duration)} · ${phase.activeDays} 个活跃日\n贡献 ${signedPercent(phase.contribution)}`,
          ]),
          [1500, 1800, 2500, 1700, 1860],
        )
      : emptyNotice("当前计划还没有阶段安排。"),
    bodyParagraph("阶段贡献按记录日期归属：只要推进或进度校正发生在阶段时间内，就会计入该阶段。若主阶段与子阶段时间重叠，同一条记录会同时出现在两级阶段中，用于分别观察宏观与细分阶段。", {
      spacing: { before: 100, after: 120 },
    }),
  );

  children.push(
    heading("四、按日执行全貌", HeadingLevel.HEADING_1),
    sectionLabel(`${dateLabel(snapshot.range.start)}—${dateLabel(snapshot.range.end)} · 每日汇总`),
    snapshot.days.length
      ? dataTable(
          ["日期", "投入", "涉及目标", "逐目标推进", "总计划贡献", "当日总评与总结"],
          snapshot.days.map((day) => [
            dateLabel(day.date),
            minutesLabel(day.duration),
            day.goals.join("、"),
            day.goalProgressLabel,
            signedPercent(day.contribution),
            `${day.assessment}${day.summary ? `\n${day.summary}` : ""}`,
          ]),
          [1100, 900, 1300, 1900, 1100, 3060],
        )
      : emptyNotice("所选日期范围内还没有推进记录。计划结构仍已保留，可在日后追加记录后重新导出。"),
  );

  children.push(
    heading("五、推进明细", HeadingLevel.HEADING_1),
    bodyParagraph("数值记录集中在一张表中，便于按日期或目标分析；只有实际填写过的文字说明才会在表后列出。"),
  );
  if (snapshot.records.length) {
    children.push(dataTable(
      ["日期", "目标", "类型", "投入", "完成量", "目标推进", "总贡献"],
      snapshot.records.map((record) => [
        dateLabel(record.date),
        record.goalName,
        record.kindName,
        minutesLabel(record.duration),
        record.measurementMode === "quantity" && Math.abs(record.effectiveAmount) > 0.0001
          ? `${record.effectiveAmount > 0 ? "+" : ""}${record.effectiveAmount} ${record.unit}${record.legacyQuantityAdjustment ? "（折算待确认）" : ""}`
          : record.amount ? `${round(record.amount)} ${record.unit}` : "—",
        signedPercent(record.progress),
        signedPercent(record.contribution),
      ]),
      [1050, 1800, 1250, 1100, 1550, 1300, 1310],
    ));
    const recordNotes = snapshot.records.map(compactRecordNote).filter(Boolean);
    if (recordNotes.length) {
      children.push(sectionLabel("已填写的成果与总结"), ...recordNotes);
    }
  } else {
    children.push(emptyNotice("所选日期范围内没有推进明细。"));
  }

  children.push(
    heading("六、计划期间的心迹", HeadingLevel.HEADING_1),
    bodyParagraph(`收录当前总计划 ${dateLabel(snapshot.plan.start)}—${dateLabel(snapshot.plan.end)} 内的心迹，共 ${attachments.hearts.length} 篇；不随推进记录筛选区间缩短。`),
  );
  if (!attachments.hearts.length) children.push(emptyNotice("当前总计划期间没有心迹。"));
  for (const trace of attachments.hearts) {
    children.push(heading(`${dateLabel(trace.date)} ${trace.title || "未命名心迹"}`, HeadingLevel.HEADING_2));
    if (trace.body) children.push(...attachmentBlocks([{ kind: "paragraph", text: trace.body }]));
    for (const image of trace.images) {
      children.push(sectionLabel(image.label || "心迹图片"));
      children.push(...attachmentBlocks([image]));
    }
  }
  children.push(heading("七、总计划总结", HeadingLevel.HEADING_1));
  if (attachments.summary) {
    const summary = attachments.summary;
    children.push(labelValue("原文件", summary.name));
    children.push(bodyParagraph(summary.format === "PDF"
      ? "以下按原文件页序附入 PDF 页面及可提取的文字；扫描页以图片呈现。"
      : "以下为上传 Word 的正文、表格和图片，文字可继续编辑；排版已适配本分析文档，复杂格式请以原文件为准。"));
    if (summary.notes.length) children.push(bodyParagraph(`原文件转换提示：${summary.notes.join("；")}`));
    children.push(...attachmentBlocks(summary.blocks));
  } else children.push(emptyNotice("当前总计划未添加计划总结文档。"));

  children.push(
    heading("八、复盘问题与分析提示", HeadingLevel.HEADING_1),
    bodyParagraph("可沿着下面的问题逐项复盘，引用具体日期、目标和数值。若使用外部工具辅助分析，请先核对准备分享的记录和附件。"),
    heading("建议分析的四个问题", HeadingLevel.HEADING_2),
    ...[
      "按日期识别投入时长、任务推进和总计划贡献的波动，并指出可能的转折点。",
      "比较各目标的权重、当前进度和实际投入，找出资源分配失衡或被忽视的目标。",
      "结合阶段安排、心迹及上传的计划总结，区分本人感受与执行数据，判断当前主要是节奏、任务估算还是目标结构问题，并区分日常推进与进度校正。",
      "给出未来 7 天的具体安排：每天做什么、优先级如何、应减少什么。",
    ].map((item) => new Paragraph({
      style: "BodyText",
      bullet: { level: 0 },
      children: [text(item)],
    })),
    heading("可直接使用的首轮提示", HeadingLevel.HEADING_2),
    bodyParagraph("请把这份文档视为我的计划与执行证据库。先准确复述计划结构和各目标状态，再结合心迹和上传的计划总结，按日期识别投入、推进与状态的变化，并列出仍缺少的信息。之后与我对话，帮助我判断状态波动、任务估算和资源分配，最后提出未来 7 天的具体调整；所有结论尽量引用日期、目标与数值，证据不足时请标注为推测。", {
      shading: { type: ShadingType.CLEAR, fill: PALE_ORANGE },
      indent: { left: 180, right: 180 },
      spacing: { before: 80, after: 160, line: 320 },
    }),
    heading("口径与隐私说明", HeadingLevel.HEADING_2),
    bodyParagraph("本档案导出当前计划、目标、阶段、当日评价、推进记录、计划起止日期内的心迹文字与图片，以及当前计划已上传的总结。不包含 DeepSeek API Key、登录凭据、备份文件、每日激励库与 AI 共享记忆。导出操作不会调用 DeepSeek API。"),
  );

  return new Document({
    features: { updateFields: true },
    creator: "博望之火",
    title: `${snapshot.plan.name} · 计划执行档案`,
    subject: "计划与推进记录分析",
    description: "供个人复盘使用的可编辑 Word 档案",
    styles: {
      default: {
        document: {
          run: { font: DOCUMENT_FONT, size: 22, color: "2F3B56" },
          paragraph: { spacing: { after: 120, line: 300 } },
        },
      },
      paragraphStyles: [
        {
          id: "BodyText",
          name: "Body Text",
          basedOn: "Normal",
          next: "BodyText",
          run: { font: DOCUMENT_FONT, size: 22, color: "2F3B56" },
          paragraph: { spacing: { after: 120, line: 300 } },
        },
        {
          id: "TableText",
          name: "Table Text",
          basedOn: "Normal",
          next: "TableText",
          run: { font: DOCUMENT_FONT, size: 18, color: "34415C" },
          paragraph: { spacing: { after: 0, line: 240 } },
        },
        {
          id: "Heading1",
          name: "Heading 1",
          basedOn: "Normal",
          next: "BodyText",
          quickFormat: true,
          run: { font: DOCUMENT_FONT, size: 32, bold: true, color: BRAND_BLUE },
          paragraph: { spacing: { before: 260, after: 120 }, outlineLevel: 0, keepNext: true },
        },
        {
          id: "Heading2",
          name: "Heading 2",
          basedOn: "Normal",
          next: "BodyText",
          quickFormat: true,
          run: { font: DOCUMENT_FONT, size: 26, bold: true, color: BRAND_BLUE },
          paragraph: { spacing: { before: 200, after: 100 }, outlineLevel: 1, keepNext: true },
        },
        {
          id: "Heading3",
          name: "Heading 3",
          basedOn: "Normal",
          next: "BodyText",
          quickFormat: true,
          run: { font: DOCUMENT_FONT, size: 24, bold: true, color: DARK_BLUE },
          paragraph: { spacing: { before: 160, after: 80 }, outlineLevel: 2, keepNext: true },
        },
      ],
    },
    sections: [{
      properties: {
        page: {
          size: { width: PAGE_WIDTH_DXA, height: PAGE_HEIGHT_DXA },
          margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
        },
      },
      headers: {
        default: new Header({
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [text("博望之火 · 计划执行档案", { color: "8A94A9", size: 16 })],
          })],
        }),
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              text("博望之火  ·  ", { color: "8A94A9", size: 16 }),
              text("第 ", { color: "8A94A9", size: 16 }),
              new TextRun({ children: [PageNumber.CURRENT], color: "8A94A9", size: 16 }),
              text(" 页", { color: "8A94A9", size: 16 }),
            ],
          })],
        }),
      },
      children,
    }],
  });
}

export function planAnalysisFilename(state, rangeEnd = beijingToday()) {
  const safeName = String(state.plan?.name || "总计划")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 42) || "总计划";
  return `博望之火-${safeName}-截至${rangeEnd}.docx`;
}

export async function createPlanAnalysisBlob(state, options = {}) {
  const { loadPlanExportAttachments } = await import("./plan-export-attachments.js");
  const attachments = options.attachments || await loadPlanExportAttachments(state, options.onProgress);
  options.onProgress?.("正在生成 Word…");
  return await Packer.toBlob(buildPlanAnalysisDocument(state, { ...options, attachments }));
}

export async function downloadPlanAnalysisWord(state, options = {}) {
  const range = normalizeRange(state, options.rangeStart, options.rangeEnd);
  const blob = await createPlanAnalysisBlob(state, {
    ...options,
    rangeStart: range.start,
    rangeEnd: range.end,
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = planAnalysisFilename(state, range.end);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  return link.download;
}
