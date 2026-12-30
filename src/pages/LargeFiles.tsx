import { useCallback, useEffect, useMemo, useState } from "react";
import { Files, Search, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage, formatBytes, formatCount } from "../lib/format";
import type { FilePage, FileRow, ScanRecord } from "../types";
import { Card, EmptyState, ErrorBanner, InfoNote, Pagination, Spinner } from "../components/ui";
import FileTable from "../components/FileTable";
import CleanupDialog from "../components/CleanupDialog";

const PAGE_SIZE = 50;
const CATEGORIES = ["Images", "Videos", "Audio", "Documents", "Archives", "Installers", "Code", "Data", "Other"];

export default function LargeFiles({
  scan,
  defaultThresholdMb,
  onGoScan,
  setToast,
}: {
  scan: ScanRecord | null;
  defaultThresholdMb: number;
  onGoScan: () => void;
  setToast: (message: string | null) => void;
}) {
  const [thresholdMb, setThresholdMb] = useState(defaultThresholdMb);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [category, setCategory] = useState<string>("");
  const [sort, setSort] = useState<"size" | "modified" | "name">("size");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<FilePage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setThresholdMb(defaultThresholdMb);
  }, [defaultThresholdMb]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setSelected(new Set());
    setPage(0);
  }, [scan?.id, thresholdMb, category, sort]);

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
        search: debouncedSearch || null,
        categories: category ? [category] : null,
        minSizeBytes: Math.max(1, thresholdMb) * 1024 * 1024,
        sort,
        descending: sort !== "name",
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
  }, [scan, thresholdMb, debouncedSearch, category, sort, page, reloadKey]);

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
            icon={<Files size={26} />}
            title="No scan selected"
            description="Run a scan first. Large files are listed from the active scan."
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

      <Card className="card-pad space-y-4">
        <div className="grid gap-3 md:grid-cols-4">
          <div>
            <label className="label mb-1.5 block">Minimum size (MB)</label>
            <input
              type="number"
              min={1}
              className="input"
              value={thresholdMb}
              onChange={(e) => setThresholdMb(Math.max(1, Number(e.target.value) || 1))}
            />
          </div>
          <div>
            <label className="label mb-1.5 block">Category</label>
            <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label mb-1.5 block">Sort by</label>
            <select
              className="input"
              value={sort}
              onChange={(e) => setSort(e.target.value as "size" | "modified" | "name")}
            >
              <option value="size">Size (largest first)</option>
              <option value="modified">Modified (newest first)</option>
              <option value="name">Name (A-Z)</option>
            </select>
          </div>
          <div>
            <label className="label mb-1.5 block">Search name or path</label>
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-3 top-2.5 text-slate-500" />
              <input
                className="input pl-9"
                placeholder="e.g. video"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="muted text-sm">
            {data ? (
              <>
                <span className="font-medium text-slate-200">{formatCount(data.total)}</span> files of at least{" "}
                {thresholdMb} MB · <span className="font-medium text-slate-200">{formatBytes(data.totalBytes)}</span>{" "}
                total
              </>
            ) : (
              "Loading..."
            )}
          </div>
          <div className="flex items-center gap-2">
            {selected.size > 0 && (
              <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setSelected(new Set())}>
                Clear selection ({selected.size})
              </button>
            )}
            <button
              className="btn-primary"
              disabled={selectedRows.length === 0}
              onClick={() => setCleanupOpen(true)}
            >
              <Trash2 size={15} /> Review cleanup ({selectedRows.length})
            </button>
          </div>
        </div>
      </Card>

      {error && <ErrorBanner message={error} onRetry={() => setReloadKey((k) => k + 1)} />}

      <Card className="card-pad">
        {loading && !data ? (
          <Spinner label="Loading large files..." />
        ) : (
          <>
            <FileTable
              rows={data?.items ?? []}
              selected={selected}
              onToggle={toggle}
              onToggleAll={toggleAll}
              showModified
              onError={setToast}
            />
            {data && (
              <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
            )}
          </>
        )}
        <InfoNote>
          Selecting a file here does not change it. Cleanup always opens a review step and sends allowed files to the
          Windows Recycle Bin only after you confirm.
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
      <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Large Files</h1>
      <p className="muted mt-1 text-sm">Find the files that use the most space in the active scan.</p>
    </div>
  );
}
