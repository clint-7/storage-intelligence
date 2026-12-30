import { useEffect, useMemo, useRef, useState } from "react";
import type { TreemapNode } from "../types";
import { formatBytes, formatCount, shortenPath } from "../lib/format";

interface Item {
  node: TreemapNode;
  value: number;
}

interface Rect {
  item: Item;
  x: number;
  y: number;
  w: number;
  h: number;
}

const PALETTE = [
  "#0ea5e9",
  "#8b5cf6",
  "#10b981",
  "#f59e0b",
  "#14b8a6",
  "#ec4899",
  "#06b6d4",
  "#84cc16",
  "#f97316",
  "#6366f1",
];

function colorFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  const base = PALETTE[hash % PALETTE.length];
  return base;
}

function worst(row: number[], side: number): number {
  const sum = row.reduce((a, b) => a + b, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  if (sum <= 0 || min <= 0) return Number.POSITIVE_INFINITY;
  return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
}

function layoutRow(row: Item[], x: number, y: number, w: number, h: number, out: Rect[]): [number, number, number, number] {
  const sum = row.reduce((a, b) => a + b.value, 0);
  if (sum <= 0) return [x, y, w, h];
  if (w >= h) {
    const rw = sum / h;
    let yy = y;
    for (const item of row) {
      const rh = (item.value / sum) * h;
      out.push({ item, x, y: yy, w: rw, h: rh });
      yy += rh;
    }
    return [x + rw, y, Math.max(0, w - rw), h];
  }
  const rh = sum / w;
  let xx = x;
  for (const item of row) {
    const rw = (item.value / sum) * w;
    out.push({ item, x: xx, y, w: rw, h: rh });
    xx += rw;
  }
  return [x, y + rh, w, Math.max(0, h - rh)];
}

function squarify(items: Item[], x: number, y: number, w: number, h: number, out: Rect[]): void {
  if (items.length === 0 || w <= 0 || h <= 0) return;
  const side = Math.min(w, h);
  const first = items[0];
  const rest = items.slice(1);
  // Greedy: accumulate the current row while the worst aspect ratio improves.
  let row: Item[] = [first];
  let remaining = rest;
  while (remaining.length > 0) {
    const candidate = remaining[0];
    const currentWorst = worst(
      row.map((r) => r.value),
      side
    );
    const nextWorst = worst(
      [...row, candidate].map((r) => r.value),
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
 * Interactive squarified treemap. Shows the children of `node`; clicking a folder
 * calls onDrill so the page can move into it.
 */
export default function Treemap({ node, onDrill }: { node: TreemapNode; onDrill: (node: TreemapNode) => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 480 });
  const [hover, setHover] = useState<TreemapNode | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const items: Item[] = useMemo(() => {
    const children = [...node.children].sort((a, b) => b.sizeBytes - a.sizeBytes);
    if (children.length === 0) return [{ node, value: Math.max(1, node.sizeBytes) }];
    return children.map((c) => ({ node: c, value: Math.max(1, c.sizeBytes) }));
  }, [node]);

  const rects = useMemo(() => {
    const out: Rect[] = [];
    // Leave a small inner padding for labels.
    const pad = 2;
    squarify(items, pad, pad, Math.max(0, size.w - pad * 2), Math.max(0, size.h - pad * 2), out);
    return out;
  }, [items, size]);

  // The backend collapses a chain with a single child folder. If the only block shown
  // is a folder that sits one level deeper, say so under the map.
  const singleChildNote =
    items.length === 1 && items[0].node.path !== node.path ? items[0].node.name : null;

  return (
    <div className="relative">
      <div
        ref={containerRef}
        className="relative h-[480px] w-full overflow-hidden rounded-xl border border-white/5 bg-ink-950"
      >
        {rects.map((r) => {
          const n = r.item.node;
          const color = colorFor(n.name);
          const showLabel = r.w > 72 && r.h > 34;
          const clickable = n.children.length > 0 && n.path !== node.path;
          return (
            <button
              key={n.path}
              className="group absolute overflow-hidden rounded-[5px] border border-ink-950/70 p-1.5 text-left transition-[filter] hover:brightness-125 focus:outline-none focus:ring-2 focus:ring-white/60"
              style={{
                left: r.x,
                top: r.y,
                width: Math.max(0, r.w - 2),
                height: Math.max(0, r.h - 2),
                backgroundColor: color,
                cursor: clickable ? "pointer" : "default",
              }}
              title={`${n.path}\n${formatBytes(n.sizeBytes)} · ${formatCount(n.fileCount)} files${
                clickable ? "\nClick to open this folder" : ""
              }`}
              onClick={() => clickable && onDrill(n)}
              onMouseEnter={() => setHover(n)}
              onMouseLeave={() => setHover((h) => (h && h.path === n.path ? null : h))}
            >
              {showLabel && (
                <>
                  <div className="truncate text-[12px] font-semibold text-white drop-shadow">{n.name}</div>
                  <div className="truncate text-[11px] text-white/85 drop-shadow">{formatBytes(n.sizeBytes)}</div>
                </>
              )}
            </button>
          );
        })}
        {node.children.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">
            This folder has no subfolders in the scan (or they are below the size filter).
          </div>
        )}
      </div>
      <div className="mt-2 flex min-h-[36px] items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2 text-xs">
        {hover ? (
          <div className="min-w-0">
            <div className="truncate font-medium text-slate-200">{shortenPath(hover.path, 90)}</div>
            <div className="muted">
              {formatBytes(hover.sizeBytes)} · {formatCount(hover.fileCount)} files in this folder and below
            </div>
          </div>
        ) : (
          <div className="muted">
            Hover a block for details. Click a folder to open it in the map.
            {singleChildNote && <span> Showing folders inside {singleChildNote}.</span>}
          </div>
        )}
      </div>
    </div>
  );
}
