import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Copy, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage, formatBytes, formatCount, shortenPath } from "../lib/format";
import type { DuplicateSummary, FileRow, ScanRecord } from "../types";
import { Badge, Card, EmptyState, ErrorBanner, InfoNote, Spinner, StatCard } from "../components/ui";
import FileTable from "../components/FileTable";
import CleanupDialog from "../components/CleanupDialog";

export default function Duplicates({
  scan,
  onGoScan,
  setToast,
}: {
  scan: ScanRecord | null;
  onGoScan: () => void;
  setToast: (message: string | null) => void;
}) {
  const [summary, setSummary] = useState<DuplicateSummary | null>(null);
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
      setSummary(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .getDuplicates(scan.id)
      .then((res) => {
        if (alive) setSummary(res);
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

  const allMembers = useMemo(() => {
    const map = new Map<string, FileRow>();
    for (const g of summary?.groups ?? []) for (const m of g.members) map.set(m.path, m);
    return map;
  }, [summary]);

  const toggle = useCallback((path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const toggleGroup = useCallback(
    (groupPaths: string[], select: boolean) => {
      setSelected((prev) => {
        const next = new Set(prev);
        for (const p of groupPaths) {
          if (select) next.add(p);
          else next.delete(p);
        }
        return next;
      });
    },
    []
  );

  const selectedPaths = useMemo(
    () => [...selected].filter((p) => allMembers.has(p)),
    [selected, allMembers]
  );

  if (!scan) {
    return (
      <div className="space-y-6">
        <PageTitle />
        <Card>
          <EmptyState
            icon={<Copy size={26} />}
            title="No scan selected"
            description="Run a scan first. Duplicate detection runs at the end of every completed scan."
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
      {loading && !summary && (
        <Card className="card-pad">
          <Spinner label="Loading duplicate groups..." />
        </Card>
      )}

      {summary && !summary.done && (
        <InfoNote tone="warn">
          Duplicate analysis did not run for this scan. This happens when a scan was cancelled, hit the file limit, or
          encountered a database error. Run a new scan to find duplicates.
        </InfoNote>
      )}

      {summary && summary.done && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label="Duplicate groups"
              value={formatCount(summary.groupCount)}
              sub="Groups of files with identical content"
              icon={<Copy size={20} />}
              tone="violet"
            />
            <StatCard
              label="Space you could free"
              value={formatBytes(summary.wastedBytes)}
              sub="Extra copies beyond one file per group"
              icon={<Trash2 size={20} />}
              tone="amber"
            />
            <StatCard
              label="Files in groups"
              value={formatCount(allMembers.size)}
              sub="Compared by size, partial hash and full SHA-256"
              icon={<Copy size={20} />}
            />
          </div>

          <InfoNote>
            Two files are marked as duplicates only when their size and their full SHA-256 content hash match. File
            names and dates are not used. The "Suggested to keep" file is outside temp/cache folders and has the
            shortest path. You can change any choice.
          </InfoNote>

          <Card className="card-pad space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm text-slate-300">
                {selectedPaths.length > 0 ? (
                  <>
                    <span className="font-semibold text-slate-100">{selectedPaths.length}</span> files selected
                  </>
                ) : (
                  "Select copies you no longer need. Keep at least one copy of each group."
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

            {summary.groups.length === 0 ? (
              <EmptyState
                icon={<Copy size={24} />}
                title="No duplicates found"
                description="No files with identical content were found in this scan."
              />
            ) : (
              <div className="space-y-2">
                {summary.groups.map((g) => {
                  const open = expanded.has(g.id);
                  const copies = g.members.filter((m) => m.path !== g.keepSuggestion);
                  const selectedInGroup = g.members.filter((m) => selected.has(m.path)).length;
                  return (
                    <div key={g.id} className="rounded-xl border border-white/5">
                      <button
                        className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-white/[0.03]"
                        onClick={() => {
                          setExpanded((prev) => {
                            const next = new Set(prev);
                            if (next.has(g.id)) next.delete(g.id);
                            else next.add(g.id);
                            return next;
                          });
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-slate-100">
                              {g.members[0]?.name ?? "Files"} <span className="muted">and {g.members.length - 1} more</span>
                            </div>
                            <div className="muted truncate font-mono text-[11px]">
                              {shortenPath(g.members.find((m) => m.path === g.keepSuggestion)?.path ?? g.members[0]?.path ?? "", 70)}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {selectedInGroup > 0 && <Badge tone="blue">{selectedInGroup} selected</Badge>}
                          <Badge>{g.members.length} copies</Badge>
                          <Badge tone="amber">{formatBytes(g.sizeBytes)} each</Badge>
                          <Badge tone="violet">waste {formatBytes(g.wastedBytes)}</Badge>
                        </div>
                      </button>
                      {open && (
                        <div className="border-t border-white/5 px-4 py-3">
                          <div className="mb-2 flex flex-wrap items-center gap-2">
                            <button
                              className="btn-secondary px-2.5 py-1 text-xs"
                              onClick={() => toggleGroup(copies.map((m) => m.path), true)}
                            >
                              Select all copies except suggested keep ({copies.length})
                            </button>
                            <button
                              className="btn-secondary px-2.5 py-1 text-xs"
                              onClick={() => toggleGroup(g.members.map((m) => m.path), false)}
                            >
                              Select none
                            </button>
                            <span className="muted font-mono text-[10px]" title={`SHA-256: ${g.hash}`}>
                              SHA-256: {g.hash.slice(0, 16)}...
                            </span>
                          </div>
                          <FileTable
                            rows={g.members}
                            selected={selected}
                            onToggle={toggle}
                            onToggleAll={(paths, select) => toggleGroup(paths, select)}
                            keepSuggestion={g.keepSuggestion}
                            onError={setToast}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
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
      <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Duplicates</h1>
      <p className="muted mt-1 text-sm">Files with identical content, found by hash comparison.</p>
    </div>
  );
}
