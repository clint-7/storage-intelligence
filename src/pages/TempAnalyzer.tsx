import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Trash2, Trash } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage, formatBytes, formatCount } from "../lib/format";
import type { ScanRecord, TempReport } from "../types";
import { Badge, Card, EmptyState, ErrorBanner, InfoNote, Spinner, StatCard } from "../components/ui";
import FileTable from "../components/FileTable";
import CleanupDialog from "../components/CleanupDialog";

export default function TempAnalyzer({
  scan,
  onGoScan,
  setToast,
}: {
  scan: ScanRecord | null;
  onGoScan: () => void;
  setToast: (message: string | null) => void;
}) {
  const [report, setReport] = useState<TempReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setSelected(new Set());
    setExpanded(new Set());
  }, [scan?.id]);

  useEffect(() => {
    if (!scan) {
      setReport(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .getTempReport(scan.id)
      .then((res) => {
        if (alive) {
          setReport(res);
          // Open the largest bucket by default so the page is useful at once.
          if (res.buckets.length > 0) setExpanded(new Set([res.buckets[0].key]));
        }
      })
      .catch((e) => {
        if (alive) setError(errorMessage(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [scan, reloadKey]);

  const toggle = useCallback((path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const togglePaths = useCallback((paths: string[], select: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const p of paths) {
        if (select) next.add(p);
        else next.delete(p);
      }
      return next;
    });
  }, []);

  const knownPaths = useMemo(() => {
    const set = new Set<string>();
    for (const b of report?.buckets ?? []) for (const i of b.items) set.add(i.path);
    return set;
  }, [report]);

  const selectedPaths = useMemo(() => [...selected].filter((p) => knownPaths.has(p)), [selected, knownPaths]);

  if (!scan) {
    return (
      <div className="space-y-6">
        <PageTitle />
        <Card>
          <EmptyState
            icon={<Trash size={26} />}
            title="No scan selected"
            description="Run a scan first. Temp and cache files are found during the scan inside known locations."
            action={
              <button className="btn-primary" onClick={onGoScan}>
                Go to Drive Scan
              </button>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageTitle />

      {error && <ErrorBanner message={error} onRetry={() => setReloadKey((k) => k + 1)} />}
      {loading && !report && (
        <Card className="card-pad">
          <Spinner label="Loading temp and cache report..." />
        </Card>
      )}

      {report && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label="Temp & cache files"
              value={formatCount(report.totalCount)}
              sub="Inside known temp and cache folders"
              icon={<Trash size={20} />}
              tone="amber"
            />
            <StatCard
              label="Potential space"
              value={formatBytes(report.totalBytes)}
              sub="All listed items together"
              icon={<Trash2 size={20} />}
              tone="violet"
            />
            <StatCard
              label="Locations found"
              value={formatCount(report.buckets.length)}
              sub="Temp and cache categories with files"
            />
          </div>

          <InfoNote tone="warn">
            Temp and cache files are safe to remove in most cases, but running apps can hold them open. The app shows
            the 15 largest files per category. Only files inside known Windows temp and cache folders are listed here.
            Files in protected system folders stay blocked in cleanup.
          </InfoNote>

          {report.buckets.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Trash size={24} />}
                title="No temp or cache files found"
                description="This scan did not include known temp or cache folders. Scan your system drive (usually C:) or your user profile to include them."
              />
            </Card>
          ) : (
            <Card className="card-pad space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm text-slate-300">
                  {selectedPaths.length > 0 ? (
                    <>
                      <span className="font-semibold text-slate-100">{selectedPaths.length}</span> files selected
                    </>
                  ) : (
                    "Open a category and select files you want to review."
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {selectedPaths.length > 0 && (
                    <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setSelected(new Set())}>
                      Clear selection
                    </button>
                  )}
                  <button className="btn-primary" disabled={selectedPaths.length === 0} onClick={() => setCleanupOpen(true)}>
                    <Trash2 size={15} /> Review cleanup ({selectedPaths.length})
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {report.buckets.map((b) => {
                  const open = expanded.has(b.key);
                  const selectedInBucket = b.items.filter((i) => selected.has(i.path)).length;
                  const shownPaths = b.items.map((i) => i.path);
                  return (
                    <div key={b.key} className="rounded-xl border border-white/5">
                      <button
                        className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-white/[0.03]"
                        onClick={() => {
                          setExpanded((prev) => {
                            const next = new Set(prev);
                            if (next.has(b.key)) next.delete(b.key);
                            else next.add(b.key);
                            return next;
                          });
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                          <div>
                            <div className="text-sm font-medium text-slate-100">{b.label}</div>
                            <div className="muted text-xs">{b.description}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {selectedInBucket > 0 && <Badge tone="blue">{selectedInBucket} selected</Badge>}
                          <Badge>{formatCount(b.count)} files</Badge>
                          <Badge tone="amber">{formatBytes(b.sizeBytes)}</Badge>
                        </div>
                      </button>
                      {open && (
                        <div className="border-t border-white/5 px-4 py-3">
                          <div className="mb-2 flex flex-wrap items-center gap-2">
                            <button
                              className="btn-secondary px-2.5 py-1 text-xs"
                              onClick={() => togglePaths(shownPaths, true)}
                            >
                              Select these {b.items.length} files ({formatBytes(b.items.reduce((a, i) => a + i.sizeBytes, 0))})
                            </button>
                            <button
                              className="btn-secondary px-2.5 py-1 text-xs"
                              onClick={() => togglePaths(shownPaths, false)}
                            >
                              Select none
                            </button>
                            {b.count > b.items.length && (
                              <span className="muted text-xs">
                                Showing the {b.items.length} largest of {formatCount(b.count)} files
                              </span>
                            )}
                          </div>
                          <FileTable
                            rows={b.items}
                            selected={selected}
                            onToggle={toggle}
                            onToggleAll={(_paths, select) => togglePaths(shownPaths, select)}
                            showModified
                            onError={setToast}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </>
      )}

      {cleanupOpen && (
        <CleanupDialog
          open
          scanId={scan.id}
          paths={selectedPaths}
          onClose={() => {
            setCleanupOpen(false);
            setSelected(new Set());
            setReloadKey((k) => k + 1);
          }}
          onDone={(res) => {
            setSelected(new Set());
            setReloadKey((k) => k + 1);
            setToast(
              res.failed.length === 0
                ? `${res.removed.length} items moved to the Recycle Bin (${formatBytes(res.freedBytes)}).`
                : `${res.removed.length} moved, ${res.failed.length} could not be moved.`
            );
          }}
        />
      )}
    </div>
  );
}

function PageTitle() {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Temp & Cache</h1>
      <p className="muted mt-1 text-sm">Temporary files and caches inside known folders, grouped by location.</p>
    </div>
  );
}
