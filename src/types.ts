// Shared types. These mirror the Rust models in src-tauri/src/model.rs.

export type FileCategory =
  | "Images"
  | "Videos"
  | "Audio"
  | "Documents"
  | "Archives"
  | "Installers"
  | "Code"
  | "Data"
  | "Other";

export interface DriveInfo {
  id: string;
  name: string;
  mountPoint: string;
  fileSystem: string;
  kind: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  isRemovable: boolean;
  isSystem: boolean;
}

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  dataDir: string;
  databasePath: string;
  accessTimeReliable: boolean;
  accessTimeNote: string;
}

export type ScanStatus = "running" | "completed" | "cancelled" | "failed";

export interface ScanRequest {
  rootPath: string;
  label?: string | null;
  maxFiles?: number | null;
}

export interface ScanRecord {
  id: string;
  rootPath: string;
  label: string;
  startedAt: string;
  finishedAt: string | null;
  status: ScanStatus;
  filesScanned: number;
  dirsScanned: number;
  totalBytes: number;
  duplicatesDone: boolean;
  error: string | null;
  accessTimeReliable: boolean;
}

export type ScanPhase =
  | "preparing"
  | "walking"
  | "saving"
  | "duplicates"
  | "hashing"
  | "done"
  | "cancelled"
  | "error";

export interface ScanProgress {
  scanId: string;
  phase: ScanPhase;
  filesScanned: number;
  dirsScanned: number;
  bytesScanned: number;
  currentPath: string;
  message: string;
  percent: number | null;
}

export type FileSort = "size" | "modified" | "accessed" | "name";

export interface FileQuery {
  scanId: string;
  search?: string | null;
  categories?: string[] | null;
  minSizeBytes?: number | null;
  maxSizeBytes?: number | null;
  modifiedBeforeDays?: number | null;
  accessedBeforeDays?: number | null;
  tempOnly?: boolean | null;
  sort?: FileSort;
  descending?: boolean;
  limit: number;
  offset: number;
}

export interface FileRow {
  id: number;
  path: string;
  name: string;
  ext: string;
  category: FileCategory | string;
  sizeBytes: number;
  modifiedAt: number;
  accessedAt: number;
  isTemp: boolean;
  isCache: boolean;
}

export interface FilePage {
  total: number;
  totalBytes: number;
  items: FileRow[];
  accessTimeReliable: boolean;
}

export interface DuplicateGroup {
  id: string;
  hash: string;
  sizeBytes: number;
  wastedBytes: number;
  keepSuggestion: string;
  members: FileRow[];
}

export interface DuplicateSummary {
  scanId: string;
  done: boolean;
  groupCount: number;
  wastedBytes: number;
  groups: DuplicateGroup[];
  accessTimeReliable: boolean;
}

export interface TempBucket {
  key: string;
  label: string;
  description: string;
  count: number;
  sizeBytes: number;
  items: FileRow[];
}

export interface TempReport {
  scanId: string;
  rootPath: string;
  totalCount: number;
  totalBytes: number;
  buckets: TempBucket[];
  accessTimeReliable: boolean;
}

export interface TreemapNode {
  name: string;
  path: string;
  sizeBytes: number;
  fileCount: number;
  isDir: boolean;
  category: string | null;
  children: TreemapNode[];
}

export type CleanupStatus = "allowed" | "blocked";

export interface CleanupItem {
  path: string;
  name: string;
  sizeBytes: number;
  category: string;
  isDir: boolean;
  exists: boolean;
  status: CleanupStatus;
  reason: string;
  isTemp: boolean;
  isCache: boolean;
}

export interface CleanupPreview {
  items: CleanupItem[];
  allowedCount: number;
  allowedBytes: number;
  blockedCount: number;
  blockedBytes: number;
  totalCount: number;
  totalBytes: number;
}

export interface CleanupRequest {
  scanId: string | null;
  paths: string[];
  confirmation: boolean;
}

export interface CleanupOutcome {
  path: string;
  name: string;
  sizeBytes: number;
  success: boolean;
  message: string;
}

export interface CleanupResult {
  removed: CleanupOutcome[];
  failed: CleanupOutcome[];
  freedBytes: number;
  totalRequested: number;
  historyId: string;
}

export interface CleanupRecord {
  id: string;
  createdAt: string;
  scanId: string | null;
  itemCount: number;
  freedBytes: number;
  status: string;
  items: CleanupOutcome[];
}

export interface AiSettings {
  enabled: boolean;
  provider: string;
  model: string;
  baseUrl: string;
  ollamaEndpoint: string;
  includeLargeFileNames: boolean;
  saveHistory: boolean;
}

export interface Settings {
  theme: "dark" | "light" | "system";
  largeFileThresholdMb: number;
  unusedDays: number;
  duplicateMinSizeKb: number;
  skipSystemDirs: boolean;
  maxFilesPerScan: number;
  ai: AiSettings;
}

export interface AiShareOptions {
  scanId: string;
  includeDrives: boolean;
  includeCategories: boolean;
  includeLargeFiles: boolean;
  includeDuplicates: boolean;
  includeTemp: boolean;
  includeFolderSummary: boolean;
  question?: string | null;
}

export interface AiPayloadPreview {
  payloadJson: string;
  summaryText: string;
  redactions: string[];
  bytes: number;
}

export interface AiAnalysis {
  id: string;
  createdAt: string;
  provider: string;
  model: string;
  question: string;
  response: string;
  payloadBytes: number;
}

export interface ConnectionStatus {
  ok: boolean;
  message: string;
  latencyMs: number | null;
}

export interface DashboardStats {
  scan: ScanRecord;
  categoryCounts: { category: string; count: number; sizeBytes: number }[];
  duplicateGroupCount: number;
  duplicateWastedBytes: number;
  tempCount: number;
  tempBytes: number;
  largeCount: number;
  largeBytes: number;
  unusedCount: number;
  unusedBytes: number;
  topFolders: { name: string; sizeBytes: number }[];
}
