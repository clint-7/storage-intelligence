import { useEffect, useMemo, useRef, useState } from "react";
import type { TreemapNode } from "../types";
import { formatBytes, formatCount, shortenPath } from "../lib/format";
import { layoutTreemap } from "../lib/treemap";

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

  const items = useMemo(() => {
    const children = [...node.children].sort((a, b) => b.sizeBytes - a.sizeBytes);
    if (children.length === 0) return [{ node, value: Math.max(1, node.sizeBytes) }];
    return children.map((c) => ({ node: c, value: Math.max(1, c.sizeBytes) }));
  }, [node]);

  const rects = useMemo(() => {
    // Leave a small inner padding for labels.
    const pad = 2;
    return layoutTreemap(items, pad, pad, Math.max(0, size.w - pad * 2), Math.max(0, size.h - pad * 2));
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
          const n = r.node;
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
