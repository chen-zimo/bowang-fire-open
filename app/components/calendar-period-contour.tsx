"use client";

import { useEffect, useState, type RefObject } from "react";
import { calendarPeriodIndices, calendarPeriodPaths } from "../lib/calendar-period-contour";

type Contour = { width: number; height: number; paths: string[] };

export default function CalendarPeriodContour({ gridRef, cells, start, end }: {
  gridRef: RefObject<HTMLDivElement | null>;
  cells: (string | null)[];
  start: string;
  end: string;
}) {
  const indices = calendarPeriodIndices(cells, start, end);
  const membership = indices.join(",");
  const [contour, setContour] = useState<Contour | null>(null);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || !membership) {
      setContour(null);
      return;
    }
    const covered = membership.split(",").map(Number);
    const measure = () => {
      const cell = grid.querySelector<HTMLElement>(".day-cell:not(.empty)");
      if (!cell) return;
      const bounds = grid.getBoundingClientRect();
      const cellBounds = cell.getBoundingClientRect();
      const styles = getComputedStyle(grid);
      const next = {
        width: bounds.width,
        height: bounds.height,
        paths: calendarPeriodPaths(covered, {
          cellWidth: cellBounds.width,
          cellHeight: cellBounds.height,
          columnGap: parseFloat(styles.columnGap),
          rowGap: parseFloat(styles.rowGap),
          originX: parseFloat(styles.paddingLeft),
          originY: parseFloat(styles.paddingTop),
        }),
      };
      setContour(previous => previous?.width === next.width && previous.height === next.height
        && previous.paths.join("|") === next.paths.join("|") ? previous : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    const cell = grid.querySelector(".day-cell:not(.empty)");
    if (cell) observer.observe(cell);
    return () => observer.disconnect();
  }, [gridRef, membership]);

  if (!membership || !contour || !contour.paths.length) return null;
  return (
    <svg className="calendar-period-contour" aria-hidden="true" focusable="false"
      viewBox={`0 0 ${contour.width} ${contour.height}`}>
      {contour.paths.map((path, index) => <path key={index} d={path} />)}
    </svg>
  );
}
