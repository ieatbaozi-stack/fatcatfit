import { expect, type Locator, type Page } from "@playwright/test";
import { msg } from "../helpers";

// ตัวช่วยของหน้าจดหลัง CR6.1 (K1 แป้นตัวเลขของแอป · T1–T3 ลำดับติ๊ก) — ใช้ร่วมกันใน cr6 / cr6-1 / r3a
// ช่องตัวเลขเป็นปุ่ม (ไม่ใช่ <input>) · ชื่อ = log.pad.cell "{หัวช่อง} · {เซ็ต}: {ค่า}" · ค่าที่เห็นอ่านจากข้อความในปุ่ม

type L = "th" | "en";
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** ปุ่มช่องตัวเลข (ป้ายเริ่มด้วยชื่อช่อง เช่น "Weight kg · Set 1: 40") */
export const cell = (scope: Page | Locator, l: L, field: string) =>
  scope.locator("[data-pad-cell]").and(scope.getByRole("button", { name: new RegExp(`^${esc(msg(l, `log.field.${field}`))}`) }));

/** แป้นตัวเลข (role=group) */
export const pad = (page: Page, l: L) => page.getByRole("group", { name: msg(l, "log.pad.label"), exact: true });
export const padOpen = (page: Page) => page.locator("[data-num-pad]").getAttribute("data-open").then((v) => v === "1");
export const padKey = (page: Page, l: L, key: "next" | "hide" | "del" | "dot" | "minus" | "plus" | string, step?: string) => {
  const g = pad(page, l);
  switch (key) {
    case "next":
      return g.getByRole("button", { name: msg(l, "log.pad.next"), exact: true });
    case "hide":
      return g.getByRole("button", { name: msg(l, "log.pad.hideLabel"), exact: true });
    case "del":
      return g.getByRole("button", { name: msg(l, "log.pad.delete"), exact: true });
    case "dot":
      return g.getByRole("button", { name: msg(l, "log.pad.dot"), exact: true });
    case "minus":
      return g.getByRole("button", { name: msg(l, "log.pad.minus").replace("{step}", step ?? ""), exact: true });
    case "plus":
      return g.getByRole("button", { name: msg(l, "log.pad.plus").replace("{step}", step ?? ""), exact: true });
    default:
      return g.getByRole("button", { name: key, exact: true });
  }
};

/** ซ่อนแป้น (⌄) */
export async function hidePad(page: Page, l: L) {
  await padKey(page, l, "hide").click();
  await expect(page.locator("[data-num-pad]")).toHaveAttribute("data-open", "0");
}

/** แตะช่อง → กดเลขบนแป้นของแอป (เวลา "1:30" = กด 1 3 0) → ⌄ ซ่อน (เก็บค่า) */
export async function enterValue(page: Page, l: L, loc: Locator, value: string) {
  await loc.click();
  await expect(page.locator("[data-num-pad]")).toHaveAttribute("data-open", "1");
  for (const ch of value.replace(/:/g, "")) await padKey(page, l, ch === "." ? "dot" : ch).click();
  await hidePad(page, l);
}

/** ข้อความที่เห็นในช่อง (ค่าจริงหรือตัวจาง) */
export const cellText = async (loc: Locator) => ((await loc.textContent()) ?? "").replace(/ /g, "").trim();

/** ✓ ของแถวที่มีป้าย n ทุกสถานะ (ติ๊กได้ / ติ๊กล่าสุด / ติ๊กแล้ว) · แถวที่ "ยังไม่ถึงตา" ใช้ tickAt */
export const tickN = (scope: Page | Locator, l: L, n: string | number) =>
  scope.getByRole("button", {
    name: new RegExp(`^(${[msg(l, "log.tick"), msg(l, "log.gate.untick"), msg(l, "log.gate.done")].map((s) => esc(s).replace("\\{n\\}", esc(String(n))).replace("{n}", esc(String(n)))).join("|")})$`),
  });

/** ✓ ของแถวลำดับ i (0 = บนสุด) ในท่า */
export const tickAt = (sec: Locator, i: number) => sec.locator("[data-set-wrap]").nth(i).locator("button[aria-pressed]");

// ---------------- CR6.2: กล่องยืนยัน (P3 P6 P7 P12) · ปุ่มจบท้ายรายการ ----------------

/** กล่องยืนยันชิ้นกลาง (แผ่นล่าง role=dialog) */
export const confirmBox = (page: Page) => page.getByRole("dialog");

/** แตะ "เริ่ม" → กล่องยืนยัน → "เริ่มเลย" → หน้าจด (P3) */
export async function startSession(page: Page, l: L) {
  await page.getByRole("button", { name: msg(l, "log.start"), exact: true }).click();
  await confirmBox(page).getByRole("button", { name: msg(l, "log.startConfirm.ok"), exact: true }).click();
  await expect(page).toHaveURL(/\/log$/);
}

/** ปุ่ม "จบการฝึก" ท้ายรายการ (P7) */
export const finishBtn = (page: Page, l: L) => page.getByRole("button", { name: msg(l, "log.finishWorkout"), exact: true });

/** จบการฝึก: แตะปุ่มท้ายรายการ → ยืนยัน "จบการฝึก" ในกล่อง */
export async function finishAndConfirm(page: Page, l: L) {
  await finishBtn(page, l).click();
  await confirmBox(page).getByRole("button", { name: msg(l, "log.finishConfirm.ok"), exact: true }).click();
}

/** ถอนติ๊ก (P6): แตะ ✓ ของแถวที่ติ๊กล่าสุด → ยืนยัน "เอาติ๊กออก" */
export async function untick(page: Page, l: L, tickBtn: Locator) {
  await tickBtn.click();
  await confirmBox(page).getByRole("button", { name: msg(l, "log.untickConfirm.ok"), exact: true }).click();
  await expect(tickBtn).toHaveAttribute("aria-pressed", "false");
}

/** ข้ามพัก (P12): แตะ "ข้าม" → ยืนยัน "ข้าม" */
export async function skipRest(page: Page, l: L) {
  await page.locator("[data-rest-skip]").click();
  await confirmBox(page).getByRole("button", { name: msg(l, "log.rest.skipConfirm.ok"), exact: true }).click();
}
