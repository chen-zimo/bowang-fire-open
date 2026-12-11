import assert from "node:assert/strict";
import test from "node:test";
import { phaseGoalEntries, phaseGoalExpectedProgress, phaseExpectationSummary, phaseGoalProgress, phaseGoalRemaining, upsertPhaseGoal, removePhaseGoal } from "../app/lib/phase-goals.js";
import { contributionBreakdownForRange } from "../app/lib/progress-contribution.js";
import { buildPlanExportSnapshot } from "../app/lib/plan-word-export.js";
import { readState, writeState } from "../app/lib/state-storage.js";
import { sqliteD1 } from "./sqlite-d1.mjs";

const goals = [{ id: "q", name: "刷题", unit: "题", target: 200, weight: 60 }, { id: "j", name: "项目", unit: "%", target: 100, weight: 40 }];
const phase = { id: "p", name: "巩固期", start: "2026-10-12", end: "2026-10-18", targetShare: 30, parentId: null, goal: "巩固知识" };
const entry = { goalId: "q", expectedAmount: 40, note: "复盘错题\n完成第二章" };
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-8, `${a} != ${b}`);

test("quantity expectations and judgment increments share the existing weighting rule", () => {
  const p = upsertPhaseGoal(upsertPhaseGoal(phase, entry), { goalId: "j", expectedAmount: 10, note: "能完整演示" });
  assert.equal(phaseGoalExpectedProgress(goals[0], entry), 20);
  assert.equal(phaseGoalExpectedProgress(goals[1], p.goalExpectations[1]), 10);
  near(phaseExpectationSummary(p, goals).total, 16);
  const changed = [{ ...goals[0], target: 400, weight: 50 }, { ...goals[1], weight: 50 }];
  near(phaseExpectationSummary(p, changed).total, 10);
  assert.equal(p.goalExpectations[0].expectedAmount, 40);
  assert.equal(p.goalExpectations[0].note, entry.note);
});

test("actual rows include both boundary dates and signed corrections without changing raw records", () => {
  const logs = [
    { goalId:"q", date:"2026-10-11", amount:60, confirmed:30 },
    { goalId:"q", date:"2026-10-12", amount:24, confirmed:999 },
    { goalId:"q", date:"2026-10-18", amount:-4, confirmed:-2, kind:"adjustment", adjustmentMode:"quantity" },
    { goalId:"q", date:"2026-10-17", amount:0, confirmed:5, kind:"adjustment" },
    { goalId:"q", date:"2026-10-19", amount:100, confirmed:50 },
    { goalId:"j", date:"2026-10-18", amount:0, confirmed:8 },
  ];
  const before = structuredClone(logs);
  const q = phaseGoalProgress(phase, goals[0], logs), j = phaseGoalProgress(phase, goals[1], logs);
  near(q.progress, 15); near(q.amount, 30); near(q.contribution, 9);
  near(j.progress,8); near(j.amount,8); near(j.contribution,3.2);
  near(q.contribution+j.contribution, contributionBreakdownForRange(logs, goals, phase.start, phase.end).total);
  assert.deepEqual(logs,before);
  near(phaseGoalRemaining(phase,goals[0],logs),140);
});

test("remaining quantity is measured before the phase and rounded down to the unit precision", () => {
  assert.equal(phaseGoalRemaining(phase, goals[0], [{ goalId:"q",date:"2026-10-01",amount:200,confirmed:100 }]),0);
  assert.equal(phaseGoalRemaining(phase, goals[1], [{ goalId:"j",date:"2026-10-01",confirmed:28.6 }]),71.4);
  const fractional = { ...goals[0], target:10,unit:"小时",measurementMode:"quantity" };
  assert.equal(phaseGoalRemaining(phase,fractional,[{goalId:"q",date:"2026-10-01",amount:1.25,confirmed:12.5}]),8.7);
});

test("blank, zero, legacy shares and deleting the last arrangement remain distinct", () => {
  assert.deepEqual(phaseExpectationSummary(phase,goals), {total:30,incomplete:false,legacy:true});
  const zero = upsertPhaseGoal(phase,{...entry,expectedAmount:0});
  assert.deepEqual(phaseExpectationSummary(zero,goals),{total:0,incomplete:false,legacy:false});
  const blank = upsertPhaseGoal(zero,{goalId:"j",expectedAmount:null,note:""});
  assert.deepEqual(phaseExpectationSummary(blank,goals),{total:0,incomplete:true,legacy:false});
  const empty = removePhaseGoal(zero,"q");
  assert.deepEqual(empty.goalExpectations,[]);
  assert.equal(phaseExpectationSummary(empty,goals).total,null);
  assert.equal(empty.targetShare,30);
  assert.equal(phaseGoalExpectedProgress({...goals[0],target:0},entry),null);
});

test("editing preserves the phase and note, and stale or duplicate references do not double count", () => {
  const added=upsertPhaseGoal(phase,entry);
  const changed=upsertPhaseGoal(added,{...entry,expectedAmount:50,note:"自定义备注"});
  assert.equal(changed.goalExpectations.length,1);
  assert.equal(added.goalExpectations[0].expectedAmount,40);
  assert.equal(phase.goalExpectations,undefined);
  const duplicate={...changed,goalExpectations:[...changed.goalExpectations,entry,{goalId:"missing",expectedAmount:50,note:"旧引用"}]};
  assert.equal(phaseGoalEntries(duplicate,goals).length,1);
  near(phaseExpectationSummary(duplicate,goals).total,15);
  assert.equal(phaseExpectationSummary(duplicate,goals.filter(g=>g.id!=="q")).total,null);
});

test("saved phase notes and expectations survive reload and historical state; old phases still load", async () => {
  const db=sqliteD1();
  try {
    const before={schemaVersion:2,activePlanId:"plan",plans:[{id:"plan",state:{plan:{name:"测试",start:phase.start,end:phase.end},goals,logs:[],phases:[phase]}}]};
    const put=(state,revision)=>writeState(db,new Request("https://example.test/api/state",{method:"PUT",headers:{"If-Match":revision},body:JSON.stringify(state)}));
    const first=await(await put(before,"0")).json();
    const after=structuredClone(before);after.plans[0].state.phases[0]=upsertPhaseGoal(phase,entry);
    assert.equal((await put(after,first.revision)).status,200);
    const read=await(await readState(db,new Request("https://example.test/api/state"))).json();
    assert.deepEqual(read.state,after);
    assert.deepEqual(JSON.parse(JSON.stringify(read.state)),after);
    const old=await(await readState(db,new Request(`https://example.test/api/state?revision=${first.revision}`))).json();
    assert.deepEqual(old.state,before);
    assert.equal(phaseExpectationSummary(old.state.plans[0].state.phases[0],goals).total,30);
  } finally {db.database.close();}
});

test("Word snapshot uses the derived expectation instead of a stale manually entered share", () => {
  const state={plan:{name:"测试",start:phase.start,end:phase.end},goals,logs:[],phases:[upsertPhaseGoal(phase,entry)]};
  const snapshot=buildPlanExportSnapshot(state,{rangeStart:phase.start,rangeEnd:phase.end,exportedAt:"2026-10-19T00:00:00Z"});
  near(snapshot.phases[0].targetShare,12);
  assert.equal(snapshot.phases[0].goalExpectations[0].note,entry.note);
});
