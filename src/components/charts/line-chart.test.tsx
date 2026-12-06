// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LineChart } from "./line-chart";

afterEach(cleanup);

function chart(onSelect = vi.fn(), selected = 1) {
  render(
    <LineChart
      points={[
        { t: 0, v: 10 },
        { t: 5, v: 20, record: true },
        { t: 10, v: 15 },
      ]}
      lo={0}
      hi={20}
      xMin={0}
      xMax={10}
      xTicks={[{ t: 0, text: "a", anchor: "start" }]}
      formatY={(v) => String(v)}
      selected={selected}
      onSelect={onSelect}
      title="สรุปกราฟ"
      sliderLabel="เลือกครั้ง"
      valueText={(i) => `จุด ${i + 1}`}
      accentRecords
    />,
  );
  return onSelect;
}

describe("LineChart", () => {
  it("มี slider อ่านค่าได้ + title ของรูป", () => {
    chart();
    const s = screen.getByRole("slider", { name: "เลือกครั้ง" });
    expect(s.getAttribute("aria-valuenow")).toBe("2");
    expect(s.getAttribute("aria-valuemax")).toBe("3");
    expect(s.getAttribute("aria-valuetext")).toBe("จุด 2");
    expect(screen.getByRole("img").textContent).toContain("สรุปกราฟ");
  });
  it("แป้นพิมพ์ ←/→/Home/End", () => {
    const on = chart();
    const s = screen.getByRole("slider");
    fireEvent.keyDown(s, { key: "ArrowLeft" });
    expect(on).toHaveBeenLastCalledWith(0);
    fireEvent.keyDown(s, { key: "ArrowRight" });
    expect(on).toHaveBeenLastCalledWith(2);
    fireEvent.keyDown(s, { key: "End" });
    expect(on).toHaveBeenLastCalledWith(2);
    fireEvent.keyDown(s, { key: "Home" });
    expect(on).toHaveBeenLastCalledWith(0);
  });
  it("แตะ = pan-y และไม่มีสี hex ฝังใน SVG", () => {
    chart();
    expect(screen.getByRole("slider").className).toContain("touch-pan-y");
    expect(document.body.innerHTML).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
});
