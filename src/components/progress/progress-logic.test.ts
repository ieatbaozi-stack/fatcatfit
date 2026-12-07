import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/stats";
import { formatMetric, rangeSince, toDisplay, axisBase } from "./metric-format";
import { axisDateLabel, dayIndex, weekRangeLabel } from "./progress-dates";
import { parseTab } from "./progress-screen";

const KG = { weight: "kg", distance: "km", speed: "kmh" } as const;
const LB = { weight: "lb", distance: "mi", speed: "mph" } as const;
const reps = (n: number) => `${n}r`;

describe("metric-format", () => {
  it("แปลง SI เป็นหน่วยผู้ใช้", () => {
    expect(toDisplay("top_weight_kg", 45.359237, LB)).toBeCloseTo(100, 5);
    expect(toDisplay("total_distance_m", 5000, KG)).toBe(5);
    expect(toDisplay("best_pace_s_per_km", 300, LB)).toBeCloseTo(482.8, 0);
    expect(toDisplay("max_speed_mps", 10 / 3.6, KG)).toBeCloseTo(10, 6);
  });
  it("รูปแบบค่า", () => {
    expect(formatMetric("top_weight_kg", 82.5, KG, "en", reps)).toBe("82.5 kg");
    expect(formatMetric("e1rm_kg", 96.04, KG, "en", reps)).toBe("≈ 96 kg");
    expect(formatMetric("max_added_kg", 12.5, KG, "en", reps)).toBe("+12.5 kg");
    expect(formatMetric("total_duration_s", 1440, KG, "en", reps)).toBe("24:00");
    expect(formatMetric("best_pace_s_per_km", 331, KG, "en", reps)).toBe("5:31 /km");
    expect(formatMetric("max_reps", 9, KG, "en", reps)).toBe("9r");
    expect(formatMetric("volume_kg", 3250.4, KG, "en", reps)).toBe("3,250 kg");
  });
  it("ขั้นแกน: 5 kg / 10 lb", () => {
    expect(axisBase("top_weight_kg", KG)).toBe(5);
    expect(axisBase("top_weight_kg", LB)).toBe(10);
  });
  it("ช่วงเวลา", () => {
    expect(rangeSince("all", "2026-12-07", addDays)).toBeNull();
    expect(rangeSince("1m", "2026-12-07", addDays)).toBe("2026-11-08");
    expect(rangeSince("3m", "2026-12-07", addDays)).toBe("2026-09-08");
  });
});

describe("progress-dates", () => {
  it("ป้ายสัปดาห์ในเดือนเดียว/ข้ามปี", () => {
    expect(weekRangeLabel("2026-12-01", "2026-12-07", "en")).toBe("Dec 1–7, 2026");
    expect(weekRangeLabel("2026-12-01", "2026-12-07", "th")).toContain("1–7");
    expect(weekRangeLabel("2026-12-29", "2027-01-04", "en")).toBe("Dec 29, 2026 – Jan 4, 2027");
  });
  it("ป้ายแกน x", () => {
    const i = dayIndex("2026-11-03");
    expect(axisDateLabel(i, "day", "en")).toBe("Nov 3");
    expect(axisDateLabel(i, "month", "en")).toBe("Nov");
    expect(axisDateLabel(i, "monthYear", "en")).toBe("Nov '26");
  });
});

describe("parseTab", () => {
  it("ค่าเริ่มต้น = สรุป", () => {
    expect(parseTab(null)).toBe("summary");
    expect(parseTab("x")).toBe("summary");
    expect(parseTab("exercise")).toBe("exercise");
    expect(parseTab("body")).toBe("body");
  });
});
