import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import Sidebar, { type PageKey } from "./components/Sidebar";
import Dashboard from "./pages/Dashboard";
import Scan from "./pages/Scan";
import LargeFiles from "./pages/LargeFiles";
import UnusedFiles from "./pages/UnusedFiles";
import Duplicates from "./pages/Duplicates";
import TempAnalyzer from "./pages/TempAnalyzer";
import TreemapPage from "./pages/TreemapPage";
import CleanupHistory from "./pages/CleanupHistory";
import AiAdvisor from "./pages/AiAdvisor";
import SettingsPage from "./pages/Settings";
import { api } from "./lib/api";
import { errorMessage } from "./lib/format";
import type { AppInfo, DashboardStats, DriveInfo, ScanRecord, Settings } from "./types";
import { Spinner } from "./components/ui";

const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  largeFileThresholdMb: 100,
  unusedDays: 180,
  duplicateMinSizeKb: 4,
  skipSystemDirs: true,
  maxFilesPerScan: 750000,
  ai: {
    enabled: false,
    provider: "openai",
    model: "gpt-4o-mini",
    baseUrl: "",
    ollamaEndpoint: "http://127.0.0.1:11434",
    includeLargeFileNames: false,
    saveHistory: true,
  },
};

function applyTheme(theme: Settings["theme"]) {
  const root = document.documentElement;
  let dark = true;
  if (theme === "light") dark = false;
  else if (theme === "system") dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  root.classList.toggle("dark", dark);
  root.classList.toggle("light", !dark);
}

export default function App() {
  const [page, setPage] = useState<PageKey>("dashboard");
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [activeScanId, setActiveScanId] = useState<string | null>(() => localStorage.getItem("si.activeScan"));
  const [booted, setBooted] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsRevision, setStatsRevision] = useState(0);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((message: string | null) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    if (message) {
      toastTimer.current = window.setTimeout(() => setToast(null), 5000);
    }
  }, []);

  const refreshScans = useCallback(async () => {
    try {
      const list = await api.listScans(50);
      setScans(list);
      setActiveScanId((current) => {
        if (current && list.some((s) => s.id === current)) return current;
        const finished = list.find((s) => s.status === "completed");
        const next = finished?.id ?? list[0]?.id ?? null;
        if (next) localStorage.setItem("si.activeScan", next);
        return next;
      });
    } catch {
      // Keep the previous list when a refresh fails.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        const [info, s, list, d] = await Promise.all([
          api.appInfo(),
          api.getSettings(),
          api.listScans(50),
          api.listDrives(),
        ]);
        if (cancelled) return;
        setAppInfo(info);
        setSettings(s);
        setScans(list);
        setDrives(d);
        setActiveScanId((current) => {
          if (current && list.some((x) => x.id === current)) return current;
          const finished = list.find((x) => x.status === "completed");
          const next = finished?.id ?? list[0]?.id ?? null;
          if (next) localStorage.setItem("si.activeScan", next);
          return next;
        });
      } catch (e) {
        if (!cancelled) setBootError(errorMessage(e));
      } finally {
        if (!cancelled) setBooted(true);
      }
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    applyTheme(settings.theme);
    if (settings.theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => applyTheme("system");
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [settings.theme]);

  // Live scan events: refresh the scan list when a scan starts, ends or fails.
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    api
      .onScanProgress((p) => {
        if (p.phase === "done" || p.phase === "cancelled" || p.phase === "error") {
          refreshScans();
          setStatsRevision((r) => r + 1);
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      if (unlisten) unlisten();
    };
  }, [refreshScans]);

  const runningScan = useMemo(() => scans.find((s) => s.status === "running") ?? null, [scans]);

  // Poll while a scan runs so progress counters and the final record stay fresh.
  useEffect(() => {
    if (!runningScan) return;
    const timer = window.setInterval(() => {
      refreshScans();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [runningScan, refreshScans]);

  const activeScan = useMemo(() => scans.find((s) => s.id === activeScanId) ?? null, [scans, activeScanId]);

  // Load dashboard stats for the completed active scan.
  useEffect(() => {
    if (!activeScan || activeScan.status !== "completed") {
      setStats(null);
      setStatsError(null);
      setStatsLoading(false);
      return;
    }
    let alive = true;
    setStatsLoading(true);
    setStatsError(null);
    api
      .getDashboard(activeScan.id)
      .then((res) => {
        if (alive) setStats(res);
      })
      .catch((e) => {
        if (alive) setStatsError(errorMessage(e));
      })
      .finally(() => {
        if (alive) setStatsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [activeScan, statsRevision]);

  const selectScan = useCallback((id: string) => {
    setActiveScanId(id);
    localStorage.setItem("si.activeScan", id);
  }, []);

  const onScanStarted = useCallback((scan: ScanRecord) => {
    setScans((prev) => [scan, ...prev.filter((s) => s.id !== scan.id)]);
    setActiveScanId(scan.id);
    localStorage.setItem("si.activeScan", scan.id);
  }, []);

  const onScanFinished = useCallback(() => {
    refreshScans();
    setStatsRevision((r) => r + 1);
  }, [refreshScans]);

  if (!booted) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Starting Storage Intelligence..." />
      </div>
    );
  }

  return (
    <div className="flex h-full overflow-hidden">
      <Sidebar
        page={page}
        onPage={setPage}
        scans={scans}
        activeScanId={activeScanId}
        onSelectScan={selectScan}
      />
      <main className="relative flex-1 overflow-y-auto">
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 flex max-w-md items-start gap-2 rounded-xl border border-accent/30 bg-ink-850 px-4 py-3 text-sm text-slate-100 shadow-2xl">
            <span className="flex-1">{toast}</span>
            <button onClick={() => setToast(null)} className="text-slate-500 hover:text-slate-200" aria-label="Dismiss">
              <X size={15} />
            </button>
          </div>
        )}
        <div className="mx-auto max-w-[1400px] px-6 py-6">
          {bootError && page !== "settings" && (
            <div className="mb-4 rounded-xl border border-accent-red/30 bg-accent-red/10 px-4 py-3 text-sm text-red-200">
              Could not load app data: {bootError}. Open Settings to review app info, or restart the app.
            </div>
          )}

          {page === "dashboard" && (
            <Dashboard
              stats={stats}
              loading={statsLoading}
              error={statsError}
              onRefresh={() => setStatsRevision((r) => r + 1)}
              drives={drives}
              scans={scans}
              onSelectScan={(id, target) => {
                selectScan(id);
                if (target) setPage(target);
              }}
              onPage={setPage}
              setToast={showToast}
            />
          )}
          {page === "scan" && (
            <Scan
              drives={drives}
              runningScan={runningScan}
              onScanStarted={onScanStarted}
              onScanFinished={onScanFinished}
              setToast={showToast}
            />
          )}
          {page === "large" && (
            <LargeFiles
              scan={activeScan}
              defaultThresholdMb={settings.largeFileThresholdMb}
              onGoScan={() => setPage("scan")}
              setToast={showToast}
            />
          )}
          {page === "unused" && (
            <UnusedFiles
              scan={activeScan}
              defaultDays={settings.unusedDays}
              accessNote={appInfo?.accessTimeNote ?? ""}
              onGoScan={() => setPage("scan")}
              setToast={showToast}
            />
          )}
          {page === "duplicates" && (
            <Duplicates scan={activeScan} onGoScan={() => setPage("scan")} setToast={showToast} />
          )}
          {page === "temp" && (
            <TempAnalyzer scan={activeScan} onGoScan={() => setPage("scan")} setToast={showToast} />
          )}
          {page === "treemap" && (
            <TreemapPage scan={activeScan} onGoScan={() => setPage("scan")} setToast={showToast} />
          )}
          {page === "cleanup" && <CleanupHistory />}
          {page === "ai" && (
            <AiAdvisor
              scan={activeScan}
              settings={settings}
              onOpenSettings={() => setPage("settings")}
              setToast={showToast}
            />
          )}
          {page === "settings" && (
            <SettingsPage
              settings={settings}
              appInfo={appInfo}
              onSaved={(s) => {
                setSettings(s);
                setStatsRevision((r) => r + 1);
                refreshScans();
              }}
              setToast={showToast}
            />
          )}
        </div>
      </main>
    </div>
  );
}
