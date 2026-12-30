import { useEffect, useState } from "react";
import { CheckCircle2, ShieldAlert, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage, formatBytes, shortenPath } from "../lib/format";
import type { CleanupPreview, CleanupResult } from "../types";
import { Badge, Checkbox, ErrorBanner, InfoNote, Modal, Spinner } from "./ui";

/**
 * Reviewed cleanup dialog. It previews every path through the backend, shows which
 * items are allowed or blocked and why, needs an explicit confirmation, then sends
 * the allowed files to the Windows Recycle Bin.
 */
export default function CleanupDialog({
  open,
  scanId,
  paths,
  onClose,
  onDone,
}: {
  open: boolean;
  scanId: string | null;
  paths: string[];
  onClose: () => void;
  onDone: (result: CleanupResult) => void;
}) {
  // Snapshot the requested paths on mount. The parent may clear its selection
  // after the cleanup finishes; that must not reload this dialog.
  const [target] = useState<string[]>(() => [...paths]);
  const [preview, setPreview] = useState<CleanupPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CleanupResult | null>(null);

  useEffect(() => {
    if (!open) {
      setPreview(null);
      setError(null);
      setConfirmed(false);
      setRunning(false);
      setResult(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    setResult(null);
    setConfirmed(false);
    api
      .previewCleanup(scanId, target)
      .then((p) => {
        if (alive) setPreview(p);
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
  }, [open, scanId, target]);

  async function run() {
    if (!preview || !confirmed) return;
    setRunning(true);
    setError(null);
    try {
      const allowed = preview.items.filter((i) => i.status === "allowed").map((i) => i.path);
      const res = await api.executeCleanup({ scanId, paths: allowed, confirmation: true });
      setResult(res);
      onDone(res);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRunning(false);
    }
  }

  if (!open) return null;

  return (
    <Modal title="Review cleanup" onClose={onClose} wide>
      {loading && <Spinner label="Checking selected items..." />}
      {error && <ErrorBanner message={error} />}

      {!loading && preview && !result && (
        <div className="space-y-4">
          <InfoNote tone="info">
            Allowed items are moved to the <strong>Windows Recycle Bin</strong>. Nothing is deleted
            permanently. You can restore files from the Recycle Bin if you change your mind.
          </InfoNote>

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-white/5 bg-white/5 p-3">
              <div className="label">Selected</div>
              <div className="mt-1 text-lg font-semibold">{preview.totalCount}</div>
              <div className="muted text-xs">{formatBytes(preview.totalBytes)}</div>
            </div>
            <div className="rounded-xl border border-accent-green/20 bg-accent-green/5 p-3">
              <div className="label text-accent-green">Will go to Recycle Bin</div>
              <div className="mt-1 text-lg font-semibold text-accent-green">{preview.allowedCount}</div>
              <div className="muted text-xs">{formatBytes(preview.allowedBytes)}</div>
            </div>
            <div className="rounded-xl border border-accent-red/20 bg-accent-red/5 p-3">
              <div className="label text-accent-red">Blocked (kept)</div>
              <div className="mt-1 text-lg font-semibold text-accent-red">{preview.blockedCount}</div>
              <div className="muted text-xs">{formatBytes(preview.blockedBytes)}</div>
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto rounded-xl border border-white/5">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-ink-850">
                <tr>
                  <th className="table-head px-3 py-2">Item</th>
                  <th className="table-head px-3 py-2">Size</th>
                  <th className="table-head px-3 py-2">Decision</th>
                </tr>
              </thead>
              <tbody>
                {preview.items.map((item, idx) => (
                  <tr key={`${item.path}-${idx}`} className="border-t border-white/5 align-top">
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-200">{item.name}</div>
                      <div className="muted break-all font-mono text-[11px]">{shortenPath(item.path, 90)}</div>
                      <div className="muted mt-0.5 text-[11px]">{item.reason}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-300">{formatBytes(item.sizeBytes)}</td>
                    <td className="px-3 py-2">
                      {item.status === "allowed" ? (
                        <Badge tone="green">
                          <Trash2 size={11} /> Recycle Bin
                        </Badge>
                      ) : (
                        <Badge tone="red">
                          <ShieldAlert size={11} /> Blocked
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {preview.allowedCount === 0 ? (
            <InfoNote tone="warn">None of the selected items can be cleaned. They are all blocked by the safety rules.</InfoNote>
          ) : (
            <>
              <Checkbox
                checked={confirmed}
                onChange={setConfirmed}
                label={
                  <span>
                    I reviewed these {preview.allowedCount} items and agree to move them to the Recycle Bin.
                  </span>
                }
              />
              <div className="flex justify-end gap-2">
                <button className="btn-secondary" onClick={onClose} disabled={running}>
                  Cancel
                </button>
                <button className="btn-primary" onClick={run} disabled={!confirmed || running}>
                  {running ? "Moving to Recycle Bin..." : `Move ${preview.allowedCount} items to Recycle Bin`}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {result && (
        <div className="space-y-4">
          <InfoNote tone={result.failed.length === 0 ? "ok" : "warn"}>
            <div className="flex items-center gap-2 font-medium">
              <CheckCircle2 size={16} /> Cleanup finished
            </div>
            <div className="mt-1">
              {result.removed.length} items moved to the Recycle Bin. {formatBytes(result.freedBytes)} freed.{" "}
              {result.failed.length > 0 && `${result.failed.length} items could not be moved.`}
            </div>
          </InfoNote>
          {result.failed.length > 0 && (
            <div className="max-h-48 overflow-y-auto rounded-xl border border-white/5 p-3 text-xs">
              {result.failed.map((f, i) => (
                <div key={i} className="border-b border-white/5 py-1.5 last:border-0">
                  <div className="font-medium text-slate-200">{f.name}</div>
                  <div className="text-accent-red">{f.message}</div>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end">
            <button className="btn-primary" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
