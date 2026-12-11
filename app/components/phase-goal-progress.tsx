"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { completedPlanTimePercent } from "../lib/beijing-time";
import { goalAmountPrecision, goalMeasurementMode, goalProgressSnapshot, roundGoalAmount } from "../lib/progress-contribution";
import { phaseGoalEntries, phaseGoalExpectedProgress, phaseGoalProgress, phaseGoalRemaining } from "../lib/phase-goals";

export type PhaseGoalExpectation = { goalId: string; expectedAmount: number | null; note: string };
type Phase = { id: string; name: string; start: string; end: string; goalExpectations?: PhaseGoalExpectation[] };
type Goal = { id: string; name: string; target: number; unit: string; weight: number; measurementMode?: "quantity" | "judgment" };
type Log = { goalId: string; date: string; amount: number; confirmed: number; kind?: "work" | "adjustment"; adjustmentMode?: "quantity" | "percent" };
type Draft = { kind: "add" | "edit" | "delete"; goalId: string; amount: string; note: string };

const format = (value: number) => Number(value.toFixed(2)).toString();
const signed = (value: number) => `${value > 0 ? "+" : ""}${format(value)}%`;

export default function PhaseGoalProgress({ phase, goals, logs, onSave, onRemove }: {
  phase: Phase; goals: Goal[]; logs: Log[];
  onSave: (entry: PhaseGoalExpectation) => void;
  onRemove: (goalId: string) => void;
}) {
  const entries = phaseGoalEntries(phase, goals) as PhaseGoalExpectation[];
  const [draft, setDraft] = useState<Draft | null>(null);
  const available = goals.filter((goal) => !entries.some((entry) => entry.goalId === goal.id));
  const elapsed = completedPlanTimePercent(phase.start, phase.end);
  return (
    <section className="phase-goals" data-phase-id={phase.id} aria-label={`${phase.name}的目标推进`}>
      <header className="phase-goals-header">
        <h3>目标推进</h3>
        <button type="button" disabled={!available.length} onClick={() => setDraft({ kind: "add", goalId: available[0].id, amount: "", note: "" })}>＋ 添加目标</button>
      </header>
      {entries.length ? <>
        <div className="phase-goal-columns" aria-hidden="true"><span>目标</span><span>期望推进</span><span>实际推进</span><span>达成率</span><span>操作</span></div>
        {entries.map((entry) => {
          const goal = goals.find((goal) => goal.id === entry.goalId)!;
          const quantity = goalMeasurementMode(goal) === "quantity";
          const actual = phaseGoalProgress(phase, goal, logs);
          const expected = phaseGoalExpectedProgress(goal, entry);
          const rate = expected !== null && expected > 0 ? actual.progress / expected * 100 : null;
          const expectedAmount = Number(entry.expectedAmount);
          const suffix = quantity ? goal.unit : "%";
          const amount = (value: number) => quantity ? format(roundGoalAmount(goal, value)) : signed(value);
          return <article className="phase-goal-row" key={goal.id} data-goal-id={goal.id}>
            <div className="phase-goal-name"><h4>{goal.name}</h4>{entry.note && <p>{entry.note}</p>}</div>
            <div className="phase-goal-expected"><small className="phase-goal-mobile-label">期望推进</small>
              <strong>{expected === null ? "—" : <>{amount(expectedAmount)}{quantity && <small> {suffix}</small>}</>}</strong>
              <div className="phase-goal-metrics">{expected === null ? "未设置期望" : <><span>占目标 <b>{signed(expected)}</b></span><span>总计划 <b>{signed(expected * goal.weight / 100)}</b></span></>}</div>
            </div>
            <div className="phase-goal-actual"><small className="phase-goal-mobile-label">实际推进</small>
              <strong>{amount(actual.amount)}{quantity && <small> {suffix}</small>}</strong>
              <div className="phase-goal-metrics"><span>目标 <b>{signed(actual.progress)}</b></span><span>总计划 <b>{signed(actual.contribution)}</b></span></div>
            </div>
            <div className="phase-goal-rate"><small className="phase-goal-mobile-label">达成率</small><strong>{rate === null ? "—" : `${format(rate)}%`}</strong>
              <small className="phase-goal-gap">{expected === null ? "未设置期望" : expected === 0 ? (actual.progress > 0 ? "已有额外推进" : "未安排推进") : rate! >= 100 ? "已达到期望" : `还差 ${quantity ? format(roundGoalAmount(goal, expectedAmount - actual.amount)) : format(expected - actual.progress)} ${suffix}`}</small>
              <div className="phase-goal-meters">
                <div className="phase-goal-meter time" role="progressbar" aria-label={`${phase.name}的时间进度`} aria-valuenow={elapsed} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${elapsed}%` }} /></div>
                <div className="phase-goal-meter achievement" role="progressbar" aria-label={`${goal.name}的期望达成率`} aria-valuenow={rate === null ? undefined : Math.max(0, Math.min(100, rate))} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${rate === null ? 0 : Math.max(0, Math.min(100, rate))}%` }} /></div>
              </div>
            </div>
            <div className="phase-goal-actions"><button type="button" aria-label={`编辑${goal.name}的期望`} onClick={() => setDraft({ kind: "edit", goalId: goal.id, amount: entry.expectedAmount === null ? "" : String(entry.expectedAmount), note: entry.note || "" })}>编辑</button>
              <button type="button" className="remove" aria-label={`删除${goal.name}的阶段安排`} onClick={() => setDraft({ kind: "delete", goalId: goal.id, amount: "", note: "" })}>删除</button></div>
          </article>;
        })}
      </> : <p className="phase-goals-empty">{goals.length ? "尚未添加目标" : "先在目标页创建目标"}</p>}
      {draft && <PhaseGoalEditor key={`${draft.kind}-${draft.goalId}`} phase={phase} goals={goals} logs={logs} available={available} initial={draft} onClose={() => setDraft(null)} onSave={(entry) => { onSave(entry); setDraft(null); }} onRemove={(goalId) => { onRemove(goalId); setDraft(null); }} />}
    </section>
  );
}

function PhaseGoalEditor({ phase, goals, logs, available, initial, onClose, onSave, onRemove }: {
  phase: Phase; goals: Goal[]; logs: Log[]; available: Goal[]; initial: Draft;
  onClose: () => void; onSave: (entry: PhaseGoalExpectation) => void; onRemove: (goalId: string) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const panel = useRef<HTMLElement>(null);
  const id = useId();
  const goal = goals.find((goal) => goal.id === draft.goalId);
  const quantity = goal && goalMeasurementMode(goal) === "quantity";
  const maximum = goal ? phaseGoalRemaining(phase, goal, logs) : 0;
  const value = draft.amount.trim() === "" ? null : Number(draft.amount);
  const step = quantity && goal ? 10 ** -goalAmountPrecision(goal) : 0.1;
  const valid = value === null || (Number.isFinite(value) && value >= 0 && value <= maximum);
  const expected = goal ? phaseGoalExpectedProgress(goal, { expectedAmount: value }) : null;
  const computable = !quantity || Number(goal?.target) > 0;
  const title = draft.kind === "delete" ? "删除目标安排" : draft.kind === "add" ? "添加目标" : "编辑目标期望";
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const shell = document.querySelector<HTMLElement>(".app-shell");
    const wasInert = shell?.inert;
    if (shell) shell.inert = true;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>("select:not(:disabled),textarea,button")?.focus();
    return () => { document.body.style.overflow = overflow; if (shell) shell.inert = wasInert || false; if (previous?.isConnected) previous.focus(); };
  }, []);
  if (!goal) return null;
  return createPortal(<div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
    <section className="modal-panel phase-goal-editor" ref={panel} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); onClose(); }
      if (event.key !== "Tab") return;
      const controls = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,textarea,select:not(:disabled)') || []);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
      <header><div><span>目标设置</span><h2 id={`${id}-title`}>{title}</h2></div><button type="button" onClick={onClose} aria-label="关闭">×</button></header>
      {draft.kind === "delete" ? <div className="phase-goal-delete"><p>将“{goal.name}”从这个阶段的目标列表中移除？</p><small>总计划中的目标及其实际记录会保留。</small><footer className="modal-footer"><button type="button" onClick={onClose}>取消</button><button type="button" className="danger-action" onClick={() => onRemove(goal.id)}>删除</button></footer></div> :
        <form className="modal-form" onSubmit={(event) => { event.preventDefault(); if (!valid || !computable) return; onSave({ goalId: goal.id, expectedAmount: value, note: draft.note.trim() }); }}>
          <label><span>目标</span><select value={goal.id} disabled={draft.kind === "edit"} onChange={(event) => setDraft({ ...draft, goalId: event.target.value, amount: "" })}>{(draft.kind === "edit" ? [goal] : available).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <small className="phase-goal-context">{quantity ? `总量 ${roundGoalAmount(goal, goal.target)} ${goal.unit}` : "判断型目标"} · 权重 {goal.weight}% · 累计进度 {format(goalProgressSnapshot(goal, logs).progress)}%</small>
          <label><span>备注</span><textarea rows={3} maxLength={1000} placeholder="写下想推进的内容、范围或完成标准" value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} /></label>
          <label><span>{quantity ? "期望推进量" : "期望新增进度"}</span><div className="phase-goal-amount-input"><input type="number" min={0} max={maximum} step={step} inputMode="decimal" placeholder="可留空" value={draft.amount} aria-invalid={!valid} onFocus={(event) => event.currentTarget.select()} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} /><span>{quantity ? goal.unit : "%"}</span></div></label>
          <div className="phase-goal-conversion" aria-live="polite"><span>占目标 <b>{valid && expected !== null ? signed(expected) : "—"}</b></span><span>贡献总计划 <b>{valid && expected !== null ? signed(expected * goal.weight / 100) : "—"}</b></span></div>
          {(!valid || !computable) && <p className="phase-goal-error" role="alert">{!computable ? "请先为这个目标设置有效总量。" : value !== null && value < 0 ? "期望推进量不能为负。" : `期望推进量最多为 ${maximum} ${quantity ? goal.unit : "%"}。`}</p>}
          <footer className="modal-footer"><button type="button" onClick={onClose}>取消</button><button type="submit" className="primary-action" disabled={!valid || !computable}>保存</button></footer>
        </form>}
    </section>
  </div>, document.body);
}
