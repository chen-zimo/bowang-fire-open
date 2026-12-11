function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function calendarPeriodIndices(cells, start, end) {
  if (!validDate(start) || !validDate(end) || start > end) return [];
  return cells.flatMap((date, index) =>
    date && date >= start && date <= end ? [index] : [],
  );
}

/** Trace the union of date tiles. Shared edges disappear; separate islands stay separate. */
export function calendarPeriodPaths(indices, geometry) {
  const { cellWidth, cellHeight, columnGap, rowGap, originX, originY } = geometry;
  if (![cellWidth, cellHeight, columnGap, rowGap, originX, originY].every(Number.isFinite)
    || cellWidth <= 0 || cellHeight <= 0 || columnGap < 0 || rowGap < 0) return [];
  const covered = new Set(indices.filter(index => Number.isInteger(index) && index >= 0));
  const edges = new Map();
  const key = (x, y) => `${x},${y}`;
  const add = (ax, ay, bx, by) => {
    const vertex = key(ax, ay);
    const outgoing = edges.get(vertex) || [];
    outgoing.push({ a: [ax, ay], b: [bx, by] });
    edges.set(vertex, outgoing);
  };
  const direction = edge => edge.b[0] > edge.a[0] ? 0 : edge.b[1] > edge.a[1] ? 1
    : edge.b[0] < edge.a[0] ? 2 : 3;
  for (const index of covered) {
    const x = index % 7, y = Math.floor(index / 7);
    if (y === 0 || !covered.has(index - 7)) add(x, y, x + 1, y);
    if (x === 6 || !covered.has(index + 1)) add(x + 1, y, x + 1, y + 1);
    if (!covered.has(index + 7)) add(x + 1, y + 1, x, y + 1);
    if (x === 0 || !covered.has(index - 1)) add(x, y + 1, x, y);
  }
  const paths = [];
  const format = point => point.map(value => Number(value.toFixed(3))).join(" ");
  while (edges.size) {
    let current = edges.values().next().value[0];
    const firstVertex = key(...current.a);
    const points = [];
    while (current) {
      points.push(current.a);
      const vertex = key(...current.a);
      const remaining = edges.get(vertex).filter(edge => edge !== current);
      if (remaining.length) edges.set(vertex, remaining);
      else edges.delete(vertex);
      if (key(...current.b) === firstVertex) break;
      const incoming = direction(current);
      const outgoing = edges.get(key(...current.b)) || [];
      // At a diagonal touch, turn right to close each island rather than bridge them.
      current = outgoing.find(edge => (direction(edge) - incoming + 4) % 4 === 1)
        || outgoing[0];
    }
    const corners = points.filter((point, i) => {
      const prev = points[(i + points.length - 1) % points.length];
      const next = points[(i + 1) % points.length];
      return (point[0] - prev[0]) * (next[1] - point[1])
        !== (point[1] - prev[1]) * (next[0] - point[0]);
    }).map(([x, y]) => [
      originX + x * (cellWidth + columnGap) - columnGap / 2,
      originY + y * (cellHeight + rowGap) - rowGap / 2,
    ]);
    const rounded = corners.map((point, i) => {
      const prev = corners[(i + corners.length - 1) % corners.length];
      const next = corners[(i + 1) % corners.length];
      const before = Math.hypot(prev[0] - point[0], prev[1] - point[1]);
      const after = Math.hypot(next[0] - point[0], next[1] - point[1]);
      const radius = Math.min(6, before / 2, after / 2);
      return {
        point,
        enter: point.map((value, axis) => value + (prev[axis] - value) * radius / before),
        exit: point.map((value, axis) => value + (next[axis] - value) * radius / after),
      };
    });
    paths.push(`M ${format(rounded[0].enter)} ${rounded.map(({ point, enter, exit }, i) =>
      `${i ? `L ${format(enter)} ` : ""}Q ${format(point)} ${format(exit)}`,
    ).join(" ")} Z`);
  }
  return paths;
}
