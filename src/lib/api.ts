// Typed wrappers around the Tauri commands in src-tauri/src/lib.rs.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AiAnalysis,
  AiPayloadPreview,
  AiShareOptions,
  AppInfo,
  CleanupPreview,
  CleanupRecord,
  CleanupRequest,
  CleanupResult,
  ConnectionStatus,
  DashboardStats,
  DriveInfo,
  DuplicateSummary,
  FilePage,
  FileQuery,
  ScanProgress,
  ScanRecord,
  ScanRequest,
  Settings,
  TempReport,
  TreemapNode,
} from "../types";

export const api = {
  appInfo: () => invoke<AppInfo>("get_app_info"),
  listDrives: () => invoke<DriveInfo[]>("list_drives"),
  listScans: (limit = 30) => invoke<ScanRecord[]>("list_scans", { limit }),
  getScan: (scanId: string) => invoke<ScanRecord>("get_scan", { scanId }),
  startScan: (request: ScanRequest) => invoke<ScanRecord>("start_scan", { request }),
  cancelScan: () => invoke<void>("cancel_scan"),
  getScanFiles: (query: FileQuery) => invoke<FilePage>("get_scan_files", { query }),
  getDuplicates: (scanId: string) => invoke<DuplicateSummary>("get_duplicates", { scanId }),
  getTempReport: (scanId: string) => invoke<TempReport>("get_temp_report", { scanId }),
  getTreemap: (scanId: string, maxDepth = 4, minSizeBytes = 1024 * 1024) =>
    invoke<TreemapNode>("get_treemap", { scanId, maxDepth, minSizeBytes }),
  getDashboard: (scanId: string) => invoke<DashboardStats>("get_dashboard", { scanId }),
  previewCleanup: (scanId: string | null, paths: string[]) =>
    invoke<CleanupPreview>("preview_cleanup", { scanId, paths }),
  executeCleanup: (request: CleanupRequest) => invoke<CleanupResult>("execute_cleanup", { request }),
  listCleanupHistory: (limit = 50) => invoke<CleanupRecord[]>("list_cleanup_history", { limit }),
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<Settings>("save_settings", { settings }),
  aiKeyStatus: () => invoke<Record<string, boolean>>("ai_key_status"),
  saveAiKey: (provider: string, key: string) => invoke<void>("save_ai_key", { provider, key }),
  deleteAiKey: (provider: string) => invoke<boolean>("delete_ai_key", { provider }),
  buildAiPayload: (options: AiShareOptions) => invoke<AiPayloadPreview>("build_ai_payload", { options }),
  aiAnalyze: (payloadJson: string, question: string | null, consent: boolean) =>
    invoke<AiAnalysis>("ai_analyze", { payloadJson, question, consent }),
  testAiConnection: () => invoke<ConnectionStatus>("test_ai_connection"),
  listAiAnalyses: (limit = 20) => invoke<AiAnalysis[]>("list_ai_analyses", { limit }),
  deleteAiAnalysis: (id: string) => invoke<void>("delete_ai_analysis", { id }),
  revealInExplorer: (path: string) => invoke<void>("reveal_in_explorer", { path }),
  openFolder: (path: string) => invoke<void>("open_folder", { path }),
  onScanProgress: (handler: (progress: ScanProgress) => void): Promise<UnlistenFn> =>
    listen<ScanProgress>("scan-progress", (event) => handler(event.payload)),
};
