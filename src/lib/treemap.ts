// Squarified treemap layout. Values are sizes in any unit (for example bytes);
// the layout converts them to pixel area before it places the rectangles.

export interface LayoutInput<T> {
  node: T;
  value: number;
}

export interface LayoutRect<T> {
  node: T;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface AreaItem<T> {
  item: LayoutInput<T>;
  area: number;
}

function worst(row: number[], side: number): number {
  const sum = row.reduce((a, b) => a + b, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  if (sum <= 0 || min <= 0 || side <= 0) return Number.POSITIVE_INFINITY;
  return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
}

function layoutRow<T>(
  row: AreaItem<T>[],
  x: number,
  y: number,
  w: number,
  h: number,
  out: LayoutRect<T>[]
): [number, number, number, number] {
  const sum = row.reduce((a, b) => a + b.area, 0);
  if (sum <= 0) return [x, y, w, h];
  if (w >= h) {
    const rw = sum / h;
    let yy = y;
    for (const item of row) {
      const rh = (item.area / sum) * h;
      out.push({ node: item.item.node, x, y: yy, w: rw, h: rh });
      yy += rh;
    }
    return [x + rw, y, Math.max(0, w - rw), h];
  }
  const rh = sum / w;
  let xx = x;
  for (const item of row) {
    const rw = (item.area / sum) * w;
    out.push({ node: item.item.node, x: xx, y, w: rw, h: rh });
    xx += rw;
  }
  return [x, y + rh, w, Math.max(0, h - rh)];
}

function squarify<T>(
  items: AreaItem<T>[],
  x: number,
  y: number,
  w: number,
  h: number,
  out: LayoutRect<T>[]
): void {
  if (items.length === 0 || w <= 0 || h <= 0) return;
  const side = Math.min(w, h);
  const first = items[0];
  const rest = items.slice(1);
  // Greedy: accumulate the current row while the worst aspect ratio improves.
  let row: AreaItem<T>[] = [first];
  let remaining = rest;
  while (remaining.length > 0) {
    const candidate = remaining[0];
    const currentWorst = worst(
      row.map((r) => r.area),
      side
    );
    const nextWorst = worst(
      [...row, candidate].map((r) => r.area),
      side
    );
    if (nextWorst <= currentWorst) {
      row.push(candidate);
      remaining = remaining.slice(1);
    } else {
      break;
    }
  }
  const [nx, ny, nw, nh] = layoutRow(row, x, y, w, h, out);
  squarify(remaining, nx, ny, nw, nh, out);
}

/**
 * Lay out items inside the rectangle (x, y, w, h). Each rectangle gets an area
 * that is proportional to its value, so all items are visible.
 */
export function layoutTreemap<T>(
  items: LayoutInput<T>[],
  x: number,
  y: number,
  w: number,
  h: number
): LayoutRect<T>[] {
  const out: LayoutRect<T>[] = [];
  if (items.length === 0 || w <= 0 || h <= 0) return out;
  const sorted = [...items].sort((a, b) => b.value - a.value);
  const total = sorted.reduce((a, b) => a + Math.max(0, b.value), 0);
  if (total <= 0) return out;
  // Pixel area per value unit. Without this, byte sizes would be used as pixels.
  const scale = (w * h) / total;
  const areas: AreaItem<T>[] = sorted.map((item) => ({
    item,
    area: Math.max(0, item.value) * scale,
  }));
  squarify(areas, x, y, w, h, out);
  return out;
}
