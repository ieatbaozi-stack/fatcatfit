import { describe, expect, it } from "vitest";
import { formatAxisValue, layoutPoints, nearestIndex, yScaleBody, yScaleExercise } from "./chart-scale";

describe("yScaleExercise", () => {
  it("ปัดออกถึงขั้น 5 และจำนวนขั้นเป็นเลขคู่", () => {
    const [lo, hi] = yScaleExercise([62, 71, 85], 5);
    expect(lo % 5).toBe(0);
    expect(lo).toBeLessThanOrEqual(62);
    expect(hi).toBeGreaterThanOrEqual(85);
  });
  it("ค่าเดียวกันหมดยังได้ช่วง", () => {
    const [lo, hi] = yScaleExercise([50, 50], 5);
    expect(hi).toBeGreaterThan(lo);
  });
  it("ไม่ต่ำกว่า 0", () => {
    expect(yScaleExercise([1, 2], 5)[0]).toBeGreaterThanOrEqual(0);
  });
});

describe("yScaleBody", () => {
  it("ช่วงอย่างน้อย minSpan ครอบข้อมูล", () => {
    const [lo, hi] = yScaleBody([72.1, 72.9], 6);
    expect(hi - lo).toBeGreaterThanOrEqual(6);
    expect(lo).toBeLessThanOrEqual(72.1);
    expect(hi).toBeGreaterThanOrEqual(72.9);
  });
});

describe("formatAxisValue", () => {
  it("เวลาเป็น m:ss · พันย่อ k", () => {
    expect(formatAxisValue(90, "clock", "th")).toBe("1:30");
    expect(formatAxisValue(3500, "number", "en")).toBe("3.5k");
    expect(formatAxisValue(60, "number", "en")).toBe("60");
  });
});

describe("layoutPoints", () => {
  const pts = (n: number, rec: (i: number) => boolean) => Array.from({ length: n }, (_, i) => ({ t: i, v: i, record: rec(i) }));
  it("จุดห่าง ≥ 12px: ดาวทุกจุดสถิติ", () => {
    const g = layoutPoints(pts(5, (i) => i === 2 || i === 4), 320, 0, 4, 0, 4, true);
    expect(g.dense).toBe(false);
    expect(g.stars).toEqual([false, false, true, false, true]);
  });
  it("จุดชิดกัน: ดาวเฉพาะสถิติล่าสุด", () => {
    const g = layoutPoints(pts(100, (i) => i % 10 === 5), 320, 0, 99, 0, 99, true);
    expect(g.dense).toBe(true);
    expect(g.stars.filter(Boolean)).toHaveLength(1);
    expect(g.stars[95]).toBe(true);
  });
  it("accentRecords=false ไม่มีดาว", () => {
    expect(layoutPoints(pts(3, () => true), 320, 0, 2, 0, 2, false).stars.some(Boolean)).toBe(false);
  });
});

describe("nearestIndex", () => {
  it("เลือกจุดที่ใกล้ที่สุด", () => {
    expect(nearestIndex([10, 50, 90], 60)).toBe(1);
    expect(nearestIndex([10, 50, 90], 200)).toBe(2);
  });
});
