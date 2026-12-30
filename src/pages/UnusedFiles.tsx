import { useCallback, useEffect, useMemo, useState } from "react";
import { History, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage, formatBytes, formatCount } from "../lib/format";
import type { FilePage, FileRow, ScanRecord } from "../types";
import { Card, EmptyState, ErrorBanner, InfoNote, Pagination, Spinner } from "../components/ui";
import FileTable from "../components/FileTable";
import CleanupDialog from "../components/CleanupDialog";

const PAGE_SIZE = 50;

export default function UnusedFiles({
  scan,
  defaultDays,
  accessNote,
  onGoScan,
  setToast,
}: {
  scan: ScanRecord | null;
  defaultDays: number;
  accessNote: string;
  onGoScan: () => void;
  setToast: (message: string | null) => void;
}) {
  const [days, setDays] = useState(defaultDays);
  const [page, setPage] = useState(0);
  const [data, setData] = useState<FilePage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setDays(defaultDays);
  }, [defaultDays]);

  useEffect(() => {
    setSelected(new Set());
    setPage(0);
  }, [scan?.id, days]);

  const accessReliable = data?.accessTimeReliable ?? scan?.accessTimeReliable ?? false;

  useEffect(() => {
    if (!scan) {
      setData(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .getScanFiles({
        scanId: scan.id,
        minSizeBytes: 1,
        // Use last-access time only when Windows is verified to update it.
        // Otherwise fall back to last-modified time and label it clearly.
        accessedBeforeDays: accessReliable ? days : null,
        modifiedBeforeDays: accessReliable ? null : days,
        sort: accessReliable ? "accessed" : "modified",
        descending: true,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      })
      .then((res) => {
        if (alive) setData(res);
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
  }, [scan, days, page, accessReliable, reloadKey]);

  const toggle = useCallback((path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const toggleAll = useCallback((paths: string[], select: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const p of paths) {
        if (select) next.add(p);
        else next.delete(p);
      }
      return next;
    });
  }, []);

  const selectedRows = useMemo(() => {
    const map = new Map<string, FileRow>();
    for (const r of data?.items ?? []) if (selected.has(r.path)) map.set(r.path, r);
    return [...map.values()];
  }, [data, selected]);

  if (!scan) {
    return (
      <div className="space-y-6">
        <PageTitle />
        <Card>
          <EmptyState
            icon={<History size={26} />}
            title="No scan selected"
            description="Run a scan first. Unused file candidates are listed from the active scan."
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

      <InfoNote tone={accessReliable ? "ok" : "warn"}>
        {accessReliable ? (
          <>
            Windows is set to update last-access times. Files not accessed in the last {days} days are listed below.
          </>
        ) : (
          <>
            <strong>Access information unavailable.</strong> Windows does not update last-access times on this PC, so
            the app cannot know when a file was last opened. The list below shows files not <em>modified</em> in the
            last {days} days as a cautious estimate. {accessNote}
          </>
        )}
      </InfoNote>

      <Card className="card-pad">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <label className="label mb-1.5 block">
              {accessReliable ? "Not accessed in the last (days)" : "Not modified in the last (days)"}
            </label>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                className="input w-32"
                value={days}
                onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 1))}
              />
              {[30, 90, 180, 365].map((d) => (
                <button
                  key={d}
                  className={`btn-secondary px-2.5 py-1 text-xs ${days === d ? "border-accent/50 text-sky-200" : ""}`}
                  onClick={() => setDays(d)}
                >
                  {d}d
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="muted text-sm">
              {data ? (
                <>
                  <span className="font-medium text-slate-200">{formatCount(data.total)}</span> files ·{" "}
                  <span className="font-medium text-slate-200">{formatBytes(data.totalBytes)}</span>
                </>
              ) : (
                "Loading..."
              )}
            </div>
            {selected.size > 0 && (
              <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setSelected(new Set())}>
                Clear ({selected.size})
              </button>
            )}
            <button className="btn-primary" disabled={selectedRows.length === 0} onClick={() => setCleanupOpen(true)}>
              <Trash2 size={15} /> Review cleanup ({selectedRows.length})
            </button>
          </div>
        </div>
      </Card>

      {error && <ErrorBanner message={error} onRetry={() => setReloadKey((k) => k + 1)} />}

      <Card className="card-pad">
        {loading && !data ? (
          <Spinner label="Loading unused file candidates..." />
        ) : (
          <>
            <FileTable
              rows={data?.items ?? []}
              selected={selected}
              onToggle={toggle}
              onToggleAll={toggleAll}
              showModified
              showAccessed
              accessedReliable={accessReliable}
              onError={setToast}
            />
            {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />}
          </>
        )}
        <InfoNote>
          Old files can still be important, for example archives, backups or documents you rarely open. Review every
          item before you confirm cleanup. Allowed files go to the Recycle Bin.
        </InfoNote>
      </Card>

      {cleanupOpen && (
        <CleanupDialog
          open
          scanId={scan.id}
          paths={selectedRows.map((r) => r.path)}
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
      <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Unused Files</h1>
      <p className="muted mt-1 text-sm">Find files you have not used for a long time, using honest date data.</p>
    </div>
  );
}
