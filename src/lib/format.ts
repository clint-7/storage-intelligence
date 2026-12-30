/** Format a byte count with binary units. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  const digits = value >= 100 || i === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[i]}`;
}

export function formatCount(n: number): string {
  return Number.isFinite(n) ? n.toLocaleString("en-US") : "0";
}

/** Format a Unix-seconds timestamp. Returns "Unknown" for invalid values. */
export function formatTimestamp(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return "Unknown";
  }
  const d = new Date(seconds * 1000);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function daysSince(seconds: number | null | undefined, nowMs: number = Date.now()): number | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return null;
  const diff = nowMs - seconds * 1000;
  if (diff < 0) return 0;
  return Math.floor(diff / 86_400_000);
}

export function percent(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, (part / total) * 100));
}

/** Shorten the middle of a long path, keeping the file name. */
export function shortenPath(path: string, max = 64): string {
  if (path.length <= max) return path;
  const keep = Math.max(8, Math.floor((max - 3) / 2));
  return `${path.slice(0, keep)}...${path.slice(path.length - keep)}`;
}

export const CATEGORY_COLORS: Record<string, string> = {
  Images: "#38bdf8",
  Videos: "#a78bfa",
  Audio: "#f472b6",
  Documents: "#34d399",
  Archives: "#fbbf24",
  Installers: "#fb923c",
  Code: "#22d3ee",
  Data: "#94a3b8",
  Other: "#64748b",
};

export function categoryColor(category: string | null | undefined): string {
  return CATEGORY_COLORS[category ?? "Other"] ?? CATEGORY_COLORS.Other;
}

export function errorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  try {
    return JSON.stringify(err);
  } catch {
    return "Unexpected error";
  }
}
