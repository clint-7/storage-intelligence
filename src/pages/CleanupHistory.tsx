import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, History, RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage, formatBytes, formatDateTime, shortenPath } from "../lib/format";
import type { CleanupRecord } from "../types";
import { Badge, Card, EmptyState, ErrorBanner, InfoNote, Spinner } from "../components/ui";

export default function CleanupHistory() {
  const [records, setRecords] = useState<CleanupRecord[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .listCleanupHistory(100)
      .then((res) => {
        if (alive) setRecords(res);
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
  }, [reloadKey]);

  const totalFreed = (records ?? []).reduce((a, r) => a + r.freedBytes, 0);
  const totalItems = (records ?? []).reduce((a, r) => a + r.items.filter((i) => i.success).length, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Cleanup History</h1>
          <p className="muted mt-1 text-sm">Every cleanup you confirmed, with what moved to the Recycle Bin.</p>
        </div>
        <button className="btn-secondary" onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      <InfoNote>
        Cleanup never runs on its own. Each action needs your review and confirmation, moves files only to the Windows
        Recycle Bin, and is recorded here. Blocked items (system files, folders, paths outside scope) are kept and
        shown with the reason.
      </InfoNote>

      {error && <ErrorBanner message={error} onRetry={() => setReloadKey((k) => k + 1)} />}

      {loading && !records && (
        <Card className="card-pad">
          <Spinner label="Loading cleanup history..." />
        </Card>
      )}

      {records && (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Card className="card-pad">
              <div className="label">Cleanup actions</div>
              <div className="mt-1 text-2xl font-semibold text-slate-100">{records.length}</div>
            </Card>
            <Card className="card-pad">
              <div className="label">Items sent to Recycle Bin</div>
              <div className="mt-1 text-2xl font-semibold text-slate-100">{totalItems}</div>
            </Card>
            <Card className="card-pad">
              <div className="label">Space freed</div>
              <div className="mt-1 text-2xl font-semibold text-accent-green">{formatBytes(totalFreed)}</div>
            </Card>
          </div>

          <Card className="card-pad">
            {records.length === 0 ? (
              <EmptyState
                icon={<History size={24} />}
                title="No cleanup yet"
                description="Go to Large Files, Unused Files, Duplicates or Temp & Cache, select items, and use Review cleanup."
              />
            ) : (
              <div className="space-y-2">
                {records.map((r) => {
                  const open = expanded.has(r.id);
                  const ok = r.items.filter((i) => i.success).length;
                  const failed = r.items.length - ok;
                  return (
                    <div key={r.id} className="rounded-xl border border-white/5">
                      <button
                        className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-white/[0.03]"
                        onClick={() => {
                          setExpanded((prev) => {
                            const next = new Set(prev);
                            if (next.has(r.id)) next.delete(r.id);
                            else next.add(r.id);
                            return next;
                          });
                        }}
                      >
                        <div className="flex items-center gap-2.5">
                          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                          <div>
                            <div className="text-sm font-medium text-slate-100">{formatDateTime(r.createdAt)}</div>
                            <div className="muted text-xs">
                              {ok} moved to Recycle Bin{failed > 0 ? ` · ${failed} kept` : ""}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge tone={r.status === "completed" ? "green" : r.status === "partial" ? "amber" : "red"}>
                            {r.status}
                          </Badge>
                          <Badge tone="green">{formatBytes(r.freedBytes)} freed</Badge>
                        </div>
                      </button>
                      {open && (
                        <div className="border-t border-white/5 px-4 py-2">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr>
                                <th className="table-head py-2">Item</th>
                                <th className="table-head py-2">Size</th>
                                <th className="table-head py-2">Result</th>
                              </tr>
                            </thead>
                            <tbody>
                              {r.items.map((item, idx) => (
                                <tr key={idx} className="border-t border-white/5 align-top">
                                  <td className="py-2 pr-3">
                                    <div className="font-medium text-slate-200">{item.name}</div>
                                    <div className="muted break-all font-mono text-[11px]">
                                      {shortenPath(item.path, 90)}
                                    </div>
                                  </td>
                                  <td className="whitespace-nowrap py-2 pr-3 text-slate-300">
                                    {formatBytes(item.sizeBytes)}
                                  </td>
                                  <td className="py-2">
                                    <span className={item.success ? "text-accent-green" : "text-accent-red"}>
                                      {item.message}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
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
    </div>
  );
}
