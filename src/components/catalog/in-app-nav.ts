import type { ExerciseRow } from "./exercise-logic";

// จำว่าผู้ใช้เข้าฟอร์มจากในแอป (จอค้นตั้งค่านี้ตอน mount) — ฟอร์มกลับด้วย history ได้เฉพาะกรณีนี้
// เปิดฟอร์มตรงๆ/มาจากเว็บอื่น history.back() จะพาออกนอกแอป → ใช้ replace ไปจอค้นแทน
let inApp = false;
export const markInApp = (): void => {
  inApp = true;
};
export const cameFromApp = (): boolean => inApp;
export const resetInApp = (): void => {
  inApp = false;
};

// หน้าแก้ท่าใช้ path คงที่ `/me/exercises/edit` (เปิดออฟไลน์ได้ · ADR 0005) — id ของท่าที่กำลังแก้จำไว้ในเครื่อง (แท็บนี้)
const EDIT_KEY = "fcf:edit-exercise";
export const EXERCISE_EDIT_HREF = "/me/exercises/edit";
let editId: string | null = null;

export function setEditExerciseId(id: string): void {
  editId = id;
  try {
    sessionStorage.setItem(EDIT_KEY, id);
  } catch {
    // ใช้ตัวแปรในหน่วยความจำ
  }
}

export function getEditExerciseId(): string | null {
  try {
    return sessionStorage.getItem(EDIT_KEY) ?? editId;
  } catch {
    return editId;
  }
}

// คัดลอกเป็นท่าใหม่ (CR5 D5): เก็บท่าต้นแบบไว้ส่งต่อให้ NewExerciseForm (ใช้คู่ #duplicate=<id> เพื่อทน StrictMode และรีโหลด)
const DUPLICATE_KEY = "fcf:duplicate-exercise";
let duplicateSource: ExerciseRow | null = null;

export function setDuplicateExerciseSource(ex: ExerciseRow): void {
  duplicateSource = ex;
  try {
    sessionStorage.setItem(DUPLICATE_KEY, JSON.stringify(ex));
  } catch {
    // ใช้ตัวแปรในหน่วยความจำ
  }
}

export function consumeDuplicateExerciseSource(expectedId?: string | null): ExerciseRow | null {
  let src = duplicateSource;
  if (!src) {
    try {
      const raw = sessionStorage.getItem(DUPLICATE_KEY);
      if (raw) src = JSON.parse(raw) as ExerciseRow;
    } catch {
      src = null;
    }
  }
  if (expectedId && src && src.id !== expectedId) return null;
  duplicateSource = null;
  try {
    sessionStorage.removeItem(DUPLICATE_KEY);
  } catch {
    // ข้าม
  }
  return src;
}
