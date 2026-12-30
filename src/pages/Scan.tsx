import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen, HardDrive, Play, Square, RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import { formatBytes, formatCount, percent, shortenPath } from "../lib/format";
import type { DriveInfo, ScanProgress, ScanRecord } from "../types";
import { Card, ErrorBanner, InfoNote, ProgressBar, Spinner } from "../components/ui";

const PHASE_LABEL: Record<string, string> = {
  preparing: "Preparing",
  walking: "Reading file details",
  saving: "Saving folder totals",
  duplicates: "Preparing duplicate analysis",
  hashing: "Comparing file content",
  done: "Finished",
  cancelled: "Cancelled",
  error: "Failed",
};

export default function Scan({
  drives,
  runningScan,
  onScanStarted,
  onScanFinished,
  setToast,
}: {
  drives: DriveInfo[];
  runningScan: ScanRecord | null;
  onScanStarted: (scan: ScanRecord) => void;
  onScanFinished: () => void;
  setToast: (message: string | null) => void;
}) {
  const [folder, setFolder] = useState("");
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    api
      .onScanProgress((p) => {
        setProgress(p);
        if (p.phase === "done" || p.phase === "cancelled" || p.phase === "error") {
          onScanFinished();
          if (p.phase === "done") setToast(`Scan finished: ${formatCount(p.filesScanned)} files, ${formatBytes(p.bytesScanned)}.`);
          if (p.phase === "error") setError(p.message);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      if (unlisten) unlisten();
    };
  }, [onScanFinished, setToast]);

  async function pickFolder() {
    try {
      const selected = await open({ directory: true, multiple: false, title: "Choose a folder to scan" });
      if (typeof selected === "string") setFolder(selected);
    } catch (e) {
      setError(typeof e === "string" ? e : "Could not open the folder picker.");
    }
  }

  async function start(rootPath: string, label?: string) {
    setError(null);
    setStarting(true);
    try {
      const scan = await api.startScan({ rootPath, label: label ?? null });
      setProgress({
        scanId: scan.id,
        phase: "preparing",
        filesScanned: 0,
        dirsScanned: 0,
        bytesScanned: 0,
        currentPath: scan.rootPath,
        message: "Preparing scan...",
        percent: null,
      });
      onScanStarted(scan);
    } catch (e) {
      setError(typeof e === "string" ? e : "Could not start the scan.");
    } finally {
      setStarting(false);
    }
  }

  async function cancel() {
    try {
      await api.cancelScan();
    } catch (e) {
      setError(typeof e === "string" ? e : "Could not cancel the scan.");
    }
  }

  const active = runningScan !== null;
  const activeProgress = progress && runningScan && progress.scanId === runningScan.id ? progress : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Drive Scan</h1>
        <p className="muted mt-1 text-sm">
          Read file names, sizes, dates and folder totals. The scan does not follow links and does not change files.
        </p>
      </div>

      {error && <ErrorBanner message={error} />}

      {active && runningScan && (
        <Card className="card-pad space-y-4 border-accent/30">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Spinner label="" />
                Scanning {runningScan.label}
                <span className="muted font-mono text-xs">{shortenPath(runningScan.rootPath, 50)}</span>
              </div>
              <div className="muted mt-1 text-xs">
                {PHASE_LABEL[activeProgress?.phase ?? "preparing"] ?? "Working"}
                {activeProgress?.message ? ` — ${activeProgress.message}` : ""}
              </div>
            </div>
            <button className="btn-danger" onClick={cancel}>
              <Square size={14} /> Cancel scan
            </button>
          </div>
          <ProgressBar
            value={activeProgress?.percent ?? (activeProgress?.phase === "walking" ? 8 : 4)}
            tone={activeProgress?.phase === "hashing" ? "blue" : "blue"}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <MiniStat label="Files found" value={formatCount(activeProgress?.filesScanned ?? 0)} />
            <MiniStat label="Folders" value={formatCount(activeProgress?.dirsScanned ?? 0)} />
            <MiniStat label="Size so far" value={formatBytes(activeProgress?.bytesScanned ?? 0)} />
          </div>
          {activeProgress?.currentPath && (
            <div className="muted truncate font-mono text-[11px]" title={activeProgress.currentPath}>
              {activeProgress.phase === "hashing" ? "Current file: " : "Last file: "}
              {activeProgress.currentPath}
            </div>
          )}
          {activeProgress?.percent !== null && activeProgress?.percent !== undefined && (
            <div className="muted text-xs">{percent(activeProgress.percent, 100).toFixed(0)}% of the current phase</div>
          )}
        </Card>
      )}

      {!active && progress && (progress.phase === "done" || progress.phase === "cancelled") && (
        <InfoNote tone={progress.phase === "done" ? "ok" : "warn"}>
          {progress.phase === "done"
            ? `Last scan finished: ${formatCount(progress.filesScanned)} files (${formatBytes(progress.bytesScanned)}) in ${formatCount(progress.dirsScanned)} folders.`
            : "The last scan was cancelled. Files recorded before the cancel are kept."}
        </InfoNote>
      )}

      <Card className="card-pad space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Scan a folder</h2>
          <p className="muted text-xs">Scan a folder such as Downloads, or any folder you choose.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            className="input min-w-[260px] flex-1 font-mono text-xs"
            placeholder="C:\Users\you\Downloads"
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
          />
          <button className="btn-secondary" onClick={pickFolder} disabled={active}>
            <FolderOpen size={15} /> Browse...
          </button>
          <button className="btn-primary" onClick={() => start(folder)} disabled={active || starting || !folder.trim()}>
            <Play size={15} /> Scan folder
          </button>
        </div>
        <InfoNote>
          A full drive scan can take a few minutes and creates a local database of file names and sizes. Temporary
          and cache files are detected only inside known Windows temp and cache folders.
        </InfoNote>
      </Card>

      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Drives on this PC</h2>
          <button
            className="btn-ghost px-2 py-1 text-xs"
            onClick={() => onScanFinished()}
            title="Refresh scan status"
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {drives.map((d) => {
            const p = percent(d.usedBytes, d.totalBytes);
            return (
              <Card key={d.id} className="card-pad space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="rounded-xl bg-accent/10 p-2.5 text-accent">
                      <HardDrive size={18} />
                    </div>
                    <div>
                      <div className="font-semibold text-slate-100">{d.mountPoint}</div>
                      <div className="muted text-xs">
                        {d.name || "Local disk"} · {d.fileSystem} · {d.kind}
                        {d.isRemovable ? " · Removable" : ""}
                      </div>
                    </div>
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-300">
                    <span>{formatBytes(d.usedBytes)} used</span>
                    <span>{formatBytes(d.freeBytes)} free</span>
                  </div>
                  <ProgressBar value={p} tone={p > 90 ? "red" : p > 75 ? "amber" : "blue"} />
                  <div className="muted mt-1 text-[11px]">
                    {formatBytes(d.totalBytes)} total · {p.toFixed(1)}% used
                  </div>
                </div>
                <button
                  className="btn-primary w-full"
                  disabled={active || starting}
                  onClick={() => start(d.mountPoint, `Drive ${d.mountPoint}`)}
                >
                  <Play size={15} /> Scan {d.mountPoint}
                </button>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2">
      <div className="label">{label}</div>
      <div className="mt-0.5 font-semibold text-slate-100">{value}</div>
    </div>
  );
}
