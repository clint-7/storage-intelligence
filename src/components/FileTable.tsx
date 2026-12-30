import { FolderOpen } from "lucide-react";
import type { FileRow } from "../types";
import { formatBytes, formatCount, formatTimestamp, shortenPath } from "../lib/format";
import { api } from "../lib/api";
import { Badge, Checkbox } from "./ui";

export default function FileTable({
  rows,
  selected,
  onToggle,
  onToggleAll,
  showModified = false,
  showAccessed = false,
  accessedReliable = false,
  keepSuggestion,
  onError,
}: {
  rows: FileRow[];
  selected: Set<string>;
  onToggle: (path: string) => void;
  onToggleAll?: (paths: string[], select: boolean) => void;
  showModified?: boolean;
  showAccessed?: boolean;
  accessedReliable?: boolean;
  keepSuggestion?: string;
  onError?: (message: string) => void;
}) {
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.path));
  const someSelected = rows.some((r) => selected.has(r.path));

  async function reveal(path: string) {
    try {
      await api.revealInExplorer(path);
    } catch (e) {
      onError?.(typeof e === "string" ? e : "Could not open File Explorer.");
    }
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead>
          <tr className="border-b border-white/5">
            <th className="w-9 px-3 py-2">
              {onToggleAll && (
                <Checkbox
                  checked={allSelected}
                  indeterminate={!allSelected && someSelected}
                  onChange={(v) => onToggleAll(rows.map((r) => r.path), v)}
                />
              )}
            </th>
            <th className="table-head px-3 py-2">File</th>
            <th className="table-head px-3 py-2">Category</th>
            <th className="table-head px-3 py-2 text-right">Size</th>
            {showModified && <th className="table-head px-3 py-2">Modified</th>}
            {showAccessed && (
              <th className="table-head px-3 py-2" title={accessedReliable ? "" : "Access information unavailable on this PC"}>
                Last accessed
              </th>
            )}
            <th className="table-head px-3 py-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.id}-${row.path}`} className="border-b border-white/5 last:border-0 hover:bg-white/[0.03]">
              <td className="px-3 py-2 align-top">
                <Checkbox checked={selected.has(row.path)} onChange={() => onToggle(row.path)} />
              </td>
              <td className="max-w-[380px] px-3 py-2 align-top">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate font-medium text-slate-100" title={row.name}>
                    {row.name}
                  </span>
                  {keepSuggestion === row.path && <Badge tone="green">Suggested to keep</Badge>}
                  {row.isTemp && <Badge tone="amber">Temp</Badge>}
                  {row.isCache && <Badge tone="violet">Cache</Badge>}
                </div>
                <div className="muted mt-0.5 break-all font-mono text-[11px]" title={row.path}>
                  {shortenPath(row.path, 80)}
                </div>
              </td>
              <td className="whitespace-nowrap px-3 py-2 align-top text-xs text-slate-400">{row.category}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right align-top font-medium text-slate-200">
                {formatBytes(row.sizeBytes)}
              </td>
              {showModified && (
                <td className="whitespace-nowrap px-3 py-2 align-top text-xs text-slate-400">
                  {formatTimestamp(row.modifiedAt)}
                </td>
              )}
              {showAccessed && (
                <td className="whitespace-nowrap px-3 py-2 align-top text-xs">
                  {accessedReliable ? (
                    <span className="text-slate-400">{formatTimestamp(row.accessedAt)}</span>
                  ) : (
                    <span className="text-accent-amber">Access information unavailable</span>
                  )}
                </td>
              )}
              <td className="px-3 py-2 text-right align-top">
                <button
                  className="btn-ghost px-2 py-1 text-xs"
                  title="Show in File Explorer"
                  onClick={() => reveal(row.path)}
                >
                  <FolderOpen size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && (
        <div className="muted px-3 py-10 text-center text-sm">No files match the current filters.</div>
      )}
      {rows.length > 0 && (
        <div className="muted px-3 pt-2 text-[11px]">
          Showing {formatCount(rows.length)} rows on this page.
        </div>
      )}
    </div>
  );
}
