import { useEffect, useState } from "react";
import { FolderOpen, Home, Map } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage, formatBytes, formatCount, shortenPath } from "../lib/format";
import type { ScanRecord, TreemapNode } from "../types";
import { Card, EmptyState, ErrorBanner, InfoNote, Spinner } from "../components/ui";
import Treemap from "../components/Treemap";

export default function TreemapPage({
  scan,
  onGoScan,
  setToast,
}: {
  scan: ScanRecord | null;
  onGoScan: () => void;
  setToast: (message: string | null) => void;
}) {
  const [root, setRoot] = useState<TreemapNode | null>(null);
  const [trail, setTrail] = useState<TreemapNode[]>([]);
  const [minMb, setMinMb] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!scan) {
      setRoot(null);
      setTrail([]);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .getTreemap(scan.id, 7, Math.max(0.1, minMb) * 1024 * 1024)
      .then((res) => {
        if (alive) {
          setRoot(res);
          setTrail([]);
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
  }, [scan, minMb, reloadKey]);

  const current = trail.length > 0 ? trail[trail.length - 1] : root;

  async function openCurrent() {
    if (!current) return;
    try {
      await api.openFolder(current.path);
    } catch (e) {
      setToast(typeof e === "string" ? e : "Could not open the folder.");
    }
  }

  if (!scan) {
    return (
      <div className="space-y-6">
        <PageTitle />
        <Card>
          <EmptyState
            icon={<Map size={26} />}
            title="No scan selected"
            description="Run a scan first. The storage map is built from folder totals recorded during the scan."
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

      <Card className="card-pad space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="label mb-1.5">Current folder</div>
            <div className="truncate font-mono text-xs text-slate-300" title={current?.path}>
              {current ? shortenPath(current.path, 80) : "—"}
            </div>
            {current && (
              <div className="muted mt-1 text-xs">
                {formatBytes(current.sizeBytes)} · {formatCount(current.fileCount)} files in this folder and below
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="muted text-xs">Hide blocks under (MB)</label>
            <input
              type="number"
              min={1}
              className="input w-24"
              value={minMb}
              onChange={(e) => setMinMb(Math.max(0.1, Number(e.target.value) || 1))}
            />
            <button className="btn-secondary" onClick={openCurrent} disabled={!current}>
              <FolderOpen size={15} /> Open in Explorer
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            className="btn-ghost px-2 py-1"
            onClick={() => setTrail([])}
            disabled={trail.length === 0}
            title="Back to scan root"
          >
            <Home size={13} /> {root?.name ?? "Root"}
          </button>
          {trail.map((node, idx) => (
            <span key={`${idx}-${node.path}`} className="flex items-center gap-1.5">
              <span className="text-slate-600">/</span>
              <button
                className="btn-ghost px-2 py-1"
                onClick={() => setTrail(trail.slice(0, idx + 1))}
                disabled={idx === trail.length - 1}
              >
                {node.name}
              </button>
            </span>
          ))}
        </div>
      </Card>

      {error && <ErrorBanner message={error} onRetry={() => setReloadKey((k) => k + 1)} />}

      <Card className="card-pad">
        {loading && !root ? (
          <Spinner label="Building the storage map..." />
        ) : current ? (
          <Treemap
            node={current}
            onDrill={(node) => {
              if (node.children.length === 0) return;
              // If the clicked node is the current root itself, do nothing.
              if (node.path === current.path) return;
              // The root is shown by the Home button, so it never enters the trail.
              const base = trail.length > 0 ? trail : [];
              setTrail([...base, node]);
            }}
          />
        ) : null}
        <div className="mt-3">
          <InfoNote>
            Each block is a folder. Its area is the total size of every file inside it, including subfolders. Click a
            block to go into that folder. Folders smaller than the size limit are hidden.
          </InfoNote>
        </div>
      </Card>
    </div>
  );
}

function PageTitle() {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Storage Map</h1>
      <p className="muted mt-1 text-sm">An interactive treemap of folder sizes in the active scan.</p>
    </div>
  );
}
