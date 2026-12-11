import assert from "node:assert/strict";
import test from "node:test";
import { phaseInvestedHours } from "../app/lib/phase-goals.js";

const phase = { start: "2026-10-12", end: "2026-10-18" };

test("phase hours include both dates and all work goals without counting calibration", () => {
  const logs = [
    { date: "2026-10-11", duration: 600 },
    { date: "2026-10-12", goalId: "a", duration: 60, kind: "work" },
    { date: "2026-10-18", goalId: "b", duration: 30 },
    { date: "2026-10-18", duration: 80, kind: "adjustment" },
    { date: "2026-10-19", duration: 900 },
  ];
  const before = structuredClone(logs);
  assert.equal(phaseInvestedHours(phase, logs), 1.5);
  assert.deepEqual(logs, before);
  assert.equal(phaseInvestedHours({ start: "2026-10-18", end: "2026-10-18" }, logs), .5);
});

test("overlapping parent and child phases calculate independently without adding child totals", () => {
  const child = { start: "2026-10-13", end: "2026-10-15" };
  const logs = [{ date: "2026-10-12", duration: 30 }, { date: "2026-10-14", duration: 90 }];
  assert.equal(phaseInvestedHours(phase, logs), 2);
  assert.equal(phaseInvestedHours(child, logs), 1.5);
});

test("hours follow added, edited, moved and deleted logs and changed phase dates", () => {
  let logs = [{ date: "2026-10-12", duration: 60 }];
  assert.equal(phaseInvestedHours(phase, logs), 1);
  logs = [...logs, { date: "2026-10-18", duration: 30 }];
  assert.equal(phaseInvestedHours(phase, logs), 1.5);
  logs = logs.map((log, index) => index ? { ...log, duration: 90 } : log);
  assert.equal(phaseInvestedHours(phase, logs), 2.5);
  logs = logs.map((log, index) => index ? { ...log, date: "2026-10-19" } : log);
  assert.equal(phaseInvestedHours(phase, logs), 1);
  assert.equal(phaseInvestedHours({ ...phase, end: "2026-10-19" }, logs), 2.5);
  assert.equal(phaseInvestedHours(phase, logs.slice(1)), 0);
});

test("missing or invalid durations never corrupt hours; small durations retain their precision", () => {
  const logs = [0, -15, undefined, null, NaN, Infinity, "broken", 1].map(duration => ({ date: phase.start, duration }));
  logs.push({ duration: 200 });
  assert.equal(phaseInvestedHours(phase, logs), 1 / 60);
  assert.equal(phaseInvestedHours(phase, []), 0);
  assert.equal(phaseInvestedHours({ ...phase, start: "" }, logs), 0);
  assert.equal(phaseInvestedHours({ ...phase, end: "2026-10-01" }, logs), 0);
});
