import assert from "node:assert/strict";
import test from "node:test";
import { calendarPeriodIndices, calendarPeriodPaths } from "../app/lib/calendar-period-contour.js";

function monthCells(year, month) {
  const offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const cells = Array(offset).fill(null);
  for (let day = 1; day <= new Date(Date.UTC(year, month, 0)).getUTCDate(); day++) {
    cells.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  while (cells.length % 7) cells.push(null);
  return cells;
}
const geometry = { cellWidth: 80, cellHeight: 112, columnGap: 12, rowGap: 12, originX: 16, originY: 8 };
const corners = path => [...path.matchAll(/Q /g)].length;

test("period membership includes both endpoints and clips to actual month dates", () => {
  const cells = monthCells(2026, 10);
  const dates = calendarPeriodIndices(cells, "2026-10-08", "2026-11-24").map(i => cells[i]);
  assert.equal(dates.length, 24);
  assert.equal(dates[0], "2026-10-08");
  assert.equal(dates.at(-1), "2026-10-31");
  const november = monthCells(2026, 11);
  assert.equal(calendarPeriodIndices(november, "2026-10-08", "2026-11-24").length, 24);
});

test("leap day, cross-year plans and single-day plans use calendar dates without timezone shifts", () => {
  const february = monthCells(2028, 2);
  assert.deepEqual(calendarPeriodIndices(february, "2028-02-29", "2028-02-29").map(i => february[i]), ["2028-02-29"]);
  const january = monthCells(2027, 1);
  assert.equal(calendarPeriodIndices(january, "2026-12-30", "2027-01-02").length, 2);
});

test("out-of-period months and invalid dates produce no contour", () => {
  const cells = monthCells(2026, 10);
  for (const [start, end] of [["2026-11-01", "2026-11-30"], ["2026-10-09", "2026-10-08"], ["2026-02-30", "2026-10-08"], ["", "2026-10-08"]]) {
    assert.deepEqual(calendarPeriodIndices(cells, start, end), []);
  }
  assert.deepEqual(calendarPeriodPaths([], geometry), []);
});

test("shared internal boundaries vanish for adjacent days and full weeks", () => {
  for (const indices of [[0], [0, 1], Array.from({ length: 21 }, (_, i) => i)]) {
    const paths = calendarPeriodPaths(indices, geometry);
    assert.equal(paths.length, 1);
    assert.equal(corners(paths[0]), 4);
    assert.match(paths[0], / Z$/);
    assert.doesNotMatch(paths[0], /NaN|Infinity/);
  }
});

test("a midweek start and end form one stepped outline with no weekly dividing lines", () => {
  const cells = monthCells(2026, 10);
  const indices = calendarPeriodIndices(cells, "2026-10-08", "2026-10-24");
  const paths = calendarPeriodPaths(indices, geometry);
  assert.equal(indices.length, 17);
  assert.equal(paths.length, 1);
  assert.equal(corners(paths[0]), 8);
});

test("short plans wrapping Sunday to Monday do not enclose unrelated dates", () => {
  const paths = calendarPeriodPaths([5, 6, 7, 8], geometry);
  assert.equal(paths.length, 2);
  assert.ok(paths.every(path => corners(path) === 4));
});

test("fractional geometry stays finite, while zero-size pre-layout geometry is ignored", () => {
  assert.doesNotMatch(calendarPeriodPaths([10, 11, 12, 13, 14, 15], { ...geometry, cellWidth: 43.125 })[0], /NaN|Infinity/);
  assert.deepEqual(calendarPeriodPaths([0], { ...geometry, cellWidth: 0 }), []);
});

test("every contiguous interval in a six-week grid encloses exactly its date tiles", () => {
  const pointInPolygon = (x, y, polygon) => {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [ax, ay] = polygon[i], [bx, by] = polygon[j];
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  };
  for (let start = 0; start < 42; start++) {
    for (let end = start; end < 42; end++) {
      const paths = calendarPeriodPaths(Array.from({ length: end - start + 1 }, (_, i) => start + i), geometry);
      const polygons = paths.map(path => {
        const values = path.match(/-?\d+(?:\.\d+)?/g).map(Number);
        return Array.from({ length: values.length / 2 }, (_, i) => values.slice(i * 2, i * 2 + 2));
      });
      for (let index = 0; index < 42; index++) {
        const x = geometry.originX + (index % 7) * (geometry.cellWidth + geometry.columnGap) + geometry.cellWidth / 2;
        const y = geometry.originY + Math.floor(index / 7) * (geometry.cellHeight + geometry.rowGap) + geometry.cellHeight / 2;
        assert.equal(polygons.some(polygon => pointInPolygon(x, y, polygon)), index >= start && index <= end,
          `interval ${start}–${end}, tile ${index}`);
      }
    }
  }
});
