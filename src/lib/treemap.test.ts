import { describe, expect, it } from "vitest";
import { layoutTreemap } from "./treemap";

describe("layoutTreemap", () => {
  it("shows every folder with an area that matches its size", () => {
    const sizes = [87.4e9, 14.8e9, 13.9e9, 7.22e9, 2.39e9, 199e6, 71.9e6];
    const items = sizes.map((value, i) => ({ node: `f${i}`, value }));
    const W = 1000;
    const H = 500;
    const rects = layoutTreemap(items, 0, 0, W, H);

    expect(rects.length).toBe(items.length);

    const total = sizes.reduce((a, b) => a + b, 0);
    for (const r of rects) {
      expect(r.w).toBeGreaterThan(0);
      expect(r.h).toBeGreaterThan(0);
      expect(r.x).toBeGreaterThanOrEqual(-0.001);
      expect(r.y).toBeGreaterThanOrEqual(-0.001);
      expect(r.x + r.w).toBeLessThanOrEqual(W + 0.001);
      expect(r.y + r.h).toBeLessThanOrEqual(H + 0.001);
      const idx = Number(r.node.slice(1));
      expect((r.w * r.h) / (W * H)).toBeCloseTo(sizes[idx] / total, 3);
    }

    const area = rects.reduce((a, r) => a + r.w * r.h, 0);
    expect(area).toBeCloseTo(W * H, 0);
  });

  it("returns no rectangles for an empty list or a zero area", () => {
    expect(layoutTreemap([], 0, 0, 100, 100)).toEqual([]);
    expect(layoutTreemap([{ node: "a", value: 1 }], 0, 0, 0, 100)).toEqual([]);
  });
});
