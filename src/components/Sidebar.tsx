import type { ReactNode } from "react";
import {
  Bot,
  Copy,
  Files,
  FolderSearch,
  HardDriveDownload,
  History,
  LayoutDashboard,
  Map,
  Settings as SettingsIcon,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { ScanRecord } from "../types";
import { formatDateTime } from "../lib/format";

export type PageKey =
  | "dashboard"
  | "scan"
  | "large"
  | "unused"
  | "duplicates"
  | "temp"
  | "treemap"
  | "cleanup"
  | "ai"
  | "settings";

export const NAV_ITEMS: { key: PageKey; label: string; icon: ReactNode; group: string }[] = [
  { key: "dashboard", label: "Dashboard", icon: <LayoutDashboard size={18} />, group: "Overview" },
  { key: "scan", label: "Drive Scan", icon: <FolderSearch size={18} />, group: "Overview" },
  { key: "large", label: "Large Files", icon: <Files size={18} />, group: "Find" },
  { key: "unused", label: "Unused Files", icon: <History size={18} />, group: "Find" },
  { key: "duplicates", label: "Duplicates", icon: <Copy size={18} />, group: "Find" },
  { key: "temp", label: "Temp & Cache", icon: <Trash2 size={18} />, group: "Find" },
  { key: "treemap", label: "Storage Map", icon: <Map size={18} />, group: "Understand" },
  { key: "cleanup", label: "Cleanup History", icon: <HardDriveDownload size={18} />, group: "Act" },
  { key: "ai", label: "AI Advisor", icon: <Bot size={18} />, group: "Act" },
  { key: "settings", label: "Settings", icon: <SettingsIcon size={18} />, group: "Act" },
];

export default function Sidebar({
  page,
  onPage,
  scans,
  activeScanId,
  onSelectScan,
}: {
  page: PageKey;
  onPage: (page: PageKey) => void;
  scans: ScanRecord[];
  activeScanId: string | null;
  onSelectScan: (id: string) => void;
}) {
  const groups: string[] = [];
  for (const item of NAV_ITEMS) if (!groups.includes(item.group)) groups.push(item.group);
  const active = scans.find((s) => s.id === activeScanId);

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-white/5 bg-ink-900/70">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 text-ink-950 shadow-lg shadow-sky-500/20">
          <Sparkles size={20} />
        </div>
        <div>
          <div className="text-sm font-semibold tracking-tight text-slate-100">Storage Intelligence</div>
          <div className="text-[11px] text-slate-500">Understand every byte</div>
        </div>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-3 pb-4">
        {groups.map((group) => (
          <div key={group}>
            <div className="px-2 pb-1.5 pt-2 text-[10px] font-semibold uppercase tracking-widest text-slate-600">
              {group}
            </div>
            <div className="space-y-0.5">
              {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
                const selected = page === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => onPage(item.key)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors ${
                      selected
                        ? "bg-accent/15 font-medium text-sky-200"
                        : "text-slate-400 hover:bg-white/5 hover:text-slate-100"
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/5 p-4">
        <div className="label mb-1.5">Active scan</div>
        {scans.length === 0 ? (
          <div className="text-xs text-slate-500">No scans yet. Start one in Drive Scan.</div>
        ) : (
          <>
            <select
              className="input text-xs"
              value={activeScanId ?? ""}
              onChange={(e) => onSelectScan(e.target.value)}
            >
              {scans.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} · {formatDateTime(s.startedAt)}
                </option>
              ))}
            </select>
            {active && (
              <div className="mt-2 text-[11px] text-slate-500">
                {active.status === "completed"
                  ? `Completed · ${active.filesScanned.toLocaleString()} files`
                  : active.status === "running"
                    ? "Scan is running..."
                    : `Status: ${active.status}`}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
