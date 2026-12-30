import { RefreshCw, ArrowRight, Files, Copy, Trash2, History, HardDrive, FolderOpen, ScanLine } from "lucide-react";
import { api } from "../lib/api";
import { formatBytes, formatCount, formatDateTime, percent, shortenPath, categoryColor } from "../lib/format";
import type { DashboardStats, DriveInfo, ScanRecord } from "../types";
import { Card, EmptyState, ErrorBanner, Spinner, StatCard } from "../components/ui";
import type { PageKey } from "../components/Sidebar";

export default function Dashboard({
  stats,
  loading,
  error,
  onRefresh,
  drives,
  scans,
  onSelectScan,
  onPage,
  setToast,
}: {
  stats: DashboardStats | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  drives: DriveInfo[];
  scans: ScanRecord[];
  onSelectScan: (id: string, page?: PageKey) => void;
  onPage: (page: PageKey) => void;
  setToast: (message: string | null) => void;
}) {
  const totalCategoryBytes = stats ? stats.categoryCounts.reduce((a, c) => a + c.sizeBytes, 0) : 0;

  async function openFolder(path: string) {
    try {
      await api.openFolder(path);
    } catch (e) {
      setToast(typeof e === "string" ? e : "Could not open the folder.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Dashboard</h1>
          <p className="muted mt-1 text-sm">A map of your storage, based on your latest scan.</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
          <button className="btn-primary" onClick={() => onPage("scan")}>
            <ScanLine size={15} /> New scan
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={onRefresh} />}

      {!stats && !loading && !error && (
        <Card>
          <EmptyState
            icon={<HardDrive size={26} />}
            title="No scan yet"
            description="Scan a drive or folder to see large files, duplicates, temporary data and a storage map. Everything is stored on this PC."
            action={
              <button className="btn-primary" onClick={() => onPage("scan")}>
                Start your first scan
              </button>
            }
          />
        </Card>
      )}

      {loading && !stats && (
        <Card className="card-pad">
          <Spinner label="Loading dashboard..." />
        </Card>
      )}

      {stats && (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <StatCard
              label="Scanned data"
              value={formatBytes(stats.scan.totalBytes)}
              sub={`${formatCount(stats.scan.filesScanned)} files in ${formatCount(stats.scan.dirsScanned)} folders`}
              icon={<HardDrive size={20} />}
            />
            <StatCard
              label="Duplicate waste"
              value={formatBytes(stats.duplicateWastedBytes)}
              sub={
                stats.scan.duplicatesDone
                  ? `${formatCount(stats.duplicateGroupCount)} duplicate groups`
                  : "Duplicate analysis did not run"
              }
              icon={<Copy size={20} />}
              tone="violet"
            />
            <StatCard
              label="Temp & cache"
              value={formatBytes(stats.tempBytes)}
              sub={`${formatCount(stats.tempCount)} temporary files`}
              icon={<Trash2 size={20} />}
              tone="amber"
            />
            <StatCard
              label="Unused candidates"
              value={formatBytes(stats.unusedBytes)}
              sub={`${formatCount(stats.unusedCount)} files not changed in the set period`}
              icon={<History size={20} />}
              tone="green"
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-5">
            <Card className="card-pad xl:col-span-3">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">Space by category</h2>
                  <p className="muted text-xs">What kinds of files use the most space.</p>
                </div>
                <button className="btn-ghost px-2 py-1 text-xs" onClick={() => onPage("treemap")}>
                  Open storage map <ArrowRight size={13} />
                </button>
              </div>
              {stats.categoryCounts.length === 0 ? (
                <div className="muted py-8 text-center text-sm">No files were recorded in this scan.</div>
              ) : (
                <div className="space-y-3">
                  {stats.categoryCounts.map((c) => {
                    const p = percent(c.sizeBytes, totalCategoryBytes);
                    return (
                      <div key={c.category}>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-200">{c.category}</span>
                          <span className="muted">
                            {formatBytes(c.sizeBytes)} · {formatCount(c.count)} files · {p.toFixed(1)}%
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/5">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${Math.max(1, p)}%`, backgroundColor: categoryColor(c.category) }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card className="card-pad xl:col-span-2">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-slate-100">Largest folders</h2>
                <p className="muted text-xs">Top-level folders in {shortenPath(stats.scan.rootPath, 34)}</p>
              </div>
              {stats.topFolders.length === 0 ? (
                <div className="muted py-8 text-center text-sm">No subfolders were found.</div>
              ) : (
                <div className="space-y-2.5">
                  {stats.topFolders.map((f) => (
                    <div key={f.name} className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate text-slate-300" title={f.name}>
                        {f.name}
                      </span>
                      <span className="whitespace-nowrap text-xs font-medium text-slate-200">
                        {formatBytes(f.sizeBytes)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <QuickAction
              title="Large files"
              value={`${formatCount(stats.largeCount)} files`}
              sub={formatBytes(stats.largeBytes)}
              icon={<Files size={18} />}
              onClick={() => onSelectScan(stats.scan.id, "large")}
            />
            <QuickAction
              title="Unused files"
              value={`${formatCount(stats.unusedCount)} files`}
              sub={formatBytes(stats.unusedBytes)}
              icon={<History size={18} />}
              onClick={() => onSelectScan(stats.scan.id, "unused")}
            />
            <QuickAction
              title="Duplicate groups"
              value={`${formatCount(stats.duplicateGroupCount)} groups`}
              sub={formatBytes(stats.duplicateWastedBytes)}
              icon={<Copy size={18} />}
              onClick={() => onSelectScan(stats.scan.id, "duplicates")}
            />
            <QuickAction
              title="Temp & cache"
              value={`${formatCount(stats.tempCount)} files`}
              sub={formatBytes(stats.tempBytes)}
              icon={<Trash2 size={18} />}
              onClick={() => onSelectScan(stats.scan.id, "temp")}
            />
          </div>
        </>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="card-pad">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Drives</h2>
              <p className="muted text-xs">Free and used space on this PC.</p>
            </div>
            <button className="btn-ghost px-2 py-1 text-xs" onClick={() => onPage("scan")}>
              Scan a drive <ArrowRight size={13} />
            </button>
          </div>
          {drives.length === 0 ? (
            <div className="muted text-sm">No drives found.</div>
          ) : (
            <div className="space-y-4">
              {drives.map((d) => {
                const p = percent(d.usedBytes, d.totalBytes);
                return (
                  <div key={d.id}>
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                      <div className="flex min-w-0 items-center gap-2">
                        <HardDrive size={15} className="text-slate-400" />
                        <span className="font-medium text-slate-200">{d.mountPoint}</span>
                        <span className="muted truncate text-xs">
                          {d.name || d.kind} · {d.fileSystem}
                        </span>
                      </div>
                      <span className="whitespace-nowrap text-xs text-slate-300">
                        {formatBytes(d.freeBytes)} free of {formatBytes(d.totalBytes)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/5">
                      <div
                        className={`h-full rounded-full ${p > 90 ? "bg-accent-red" : p > 75 ? "bg-accent-amber" : "bg-accent"}`}
                        style={{ width: `${Math.max(1, p)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="card-pad">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-100">Recent scans</h2>
            <p className="muted text-xs">Choose a scan to make it the active one.</p>
          </div>
          {scans.length === 0 ? (
            <div className="muted text-sm">No scans yet.</div>
          ) : (
            <div className="space-y-2">
              {scans.slice(0, 6).map((s) => (
                <button
                  key={s.id}
                  onClick={() => onSelectScan(s.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/5 px-3 py-2.5 text-left text-sm hover:bg-white/5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-slate-200">{s.label}</span>
                      <span className="muted truncate font-mono text-[11px]">{shortenPath(s.rootPath, 36)}</span>
                    </div>
                    <div className="muted mt-0.5 text-xs">
                      {formatDateTime(s.startedAt)} · {formatCount(s.filesScanned)} files · {formatBytes(s.totalBytes)}
                    </div>
                  </div>
                  <span
                    className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] ${
                      s.status === "completed"
                        ? "bg-accent-green/10 text-accent-green"
                        : s.status === "running"
                          ? "bg-accent/10 text-accent"
                          : "bg-accent-amber/10 text-accent-amber"
                    }`}
                  >
                    {s.status}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>

      {stats && (
        <div className="flex justify-end">
          <button className="btn-ghost text-xs" onClick={() => openFolder(stats.scan.rootPath)}>
            <FolderOpen size={13} /> Open scan folder in Explorer
          </button>
        </div>
      )}
    </div>
  );
}

function QuickAction({
  title,
  value,
  sub,
  icon,
  onClick,
}: {
  title: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="card card-pad flex items-center gap-4 text-left transition-colors hover:border-accent/30 hover:bg-ink-850"
    >
      <div className="rounded-xl bg-accent/10 p-2.5 text-accent">{icon}</div>
      <div className="min-w-0">
        <div className="label">{title}</div>
        <div className="truncate text-lg font-semibold text-slate-100">{value}</div>
        <div className="muted truncate text-xs">{sub}</div>
      </div>
    </button>
  );
}
