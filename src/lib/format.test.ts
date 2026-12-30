import { describe, expect, it } from "vitest";
import { daysSince, formatBytes, percent, shortenPath } from "./format";

describe("formatBytes", () => {
  it("formats zero and negative values", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(-5)).toBe("0 B");
  });
  it("formats binary units", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.00 KB");
    expect(formatBytes(1024 * 1024 * 10)).toBe("10.0 MB");
    expect(formatBytes(1024 * 1024 * 1024 * 2.5)).toBe("2.50 GB");
  });
});

describe("percent", () => {
  it("clamps to the 0-100 range", () => {
    expect(percent(50, 100)).toBe(50);
    expect(percent(150, 100)).toBe(100);
    expect(percent(1, 0)).toBe(0);
  });
});

describe("daysSince", () => {
  it("returns null for invalid timestamps", () => {
    expect(daysSince(0)).toBeNull();
    expect(daysSince(null)).toBeNull();
  });
  it("computes whole days", () => {
    const now = 1_700_000_000_000;
    expect(daysSince(now / 1000 - 3 * 86400, now)).toBe(3);
  });
});

describe("shortenPath", () => {
  it("keeps short paths unchanged", () => {
    expect(shortenPath("C:\\a\\b.txt", 40)).toBe("C:\\a\\b.txt");
  });
  it("shortens long paths and keeps the end", () => {
    const long = "C:\\Users\\someone\\AppData\\Local\\" + "x".repeat(80) + "\\file.bin";
    const out = shortenPath(long, 40);
    expect(out.length).toBeLessThanOrEqual(43);
    expect(out.endsWith("file.bin")).toBe(true);
    expect(out).toContain("...");
  });
});
