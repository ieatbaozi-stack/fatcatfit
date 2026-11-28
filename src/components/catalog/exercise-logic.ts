// ตรรกะบริสุทธิ์ของจอท่าออกกำลังกาย (R2 + CR5) — ไม่มี React/DOM เพื่อเทสต์ได้ตรงๆ

import {
  CATEGORIES,
  CATEGORY_DEFAULT_MUSCLES,
  EXERCISE_LIMITS,
  TRACK_TYPES,
  isCategory,
  isDefaultUnit,
  isEquipment,
  isMovementPattern,
  isMuscle,
  loadModeAllowed,
  type Category,
  type DefaultUnit,
  type Equipment,
  type LoadMode,
  type MovementPattern,
  type Muscle,
  type TrackType,
} from "@/lib/data/shared/exercise-meta";
import type { CatalogExercise, WireExercise } from "@/lib/data/shared/sync";
import type { LocalView } from "@/lib/offline/client";

export type Locale = "th" | "en";

/** หมวดในแถวกรอง (CR5 D2): 11 หมวดเดิม + แทรก `glutes` หลัง `legs` (กรองจาก primary_muscles) */
export type FilterCategory = Category | "glutes";

export const FILTER_CATEGORIES: readonly FilterCategory[] = [
  "chest",
  "back",
  "shoulders",
  "arms",
  "legs",
  "glutes",
  "core",
  "full_body",
  "cardio",
  "sport",
  "mobility",
  "other",
] as const;

export const isFilterCategory = (v: unknown): v is FilterCategory => v === "glutes" || isCategory(v);

/** ลำดับชิปอุปกรณ์ในแถวกรอง 2 (CR5 D2 · เรียงตามความถี่ในยิมพาณิชย์) */
export const FILTER_EQUIPMENT: readonly Equipment[] = [
  "machine",
  "dumbbell",
  "barbell",
  "cable",
  "smith_machine",
  "bodyweight",
  "kettlebell",
  "band",
  "other",
] as const;

/** แถวที่จอค้นใช้: คลังกลาง (owner null) + ท่าของฉัน */
export type ExerciseRow = (CatalogExercise | WireExercise) & { owner_user_id: string | null };

export const isMine = (e: Pick<ExerciseRow, "owner_user_id">): boolean => e.owner_user_id !== null;

/**
 * ชื่อที่แสดงตาม D3 (UX 12.5)
 * - ไทย · คลัง: บรรทัด 1 = name_th บรรทัด 2 = name (ไม่มี name_th = name บรรทัดเดียว)
 * - อังกฤษ · คลัง: name อย่างเดียว
 * - ท่าของฉัน: ชื่อที่ผู้ใช้พิมพ์ (ไม่แปล) · บรรทัด 2 เป็น "ของฉัน · หมวด · ชนิด" (component เติมข้อความ)
 */
export function displayNames(e: Pick<ExerciseRow, "name" | "name_th" | "owner_user_id">, locale: Locale): { primary: string; secondary: "english" | "mine" | null; english: string } {
  if (isMine(e)) return { primary: e.name, secondary: "mine", english: e.name };
  if (locale === "th" && e.name_th && e.name_th.trim() !== "") return { primary: e.name_th, secondary: "english", english: e.name };
  return { primary: e.name, secondary: null, english: e.name };
}

const collators: Record<Locale, Intl.Collator> = {
  th: new Intl.Collator("th", { sensitivity: "base", numeric: true }),
  en: new Intl.Collator("en", { sensitivity: "base", numeric: true }),
};

/** เรียงตามชื่อที่แสดง (โหมดไทย = name_th · อังกฤษ = name) */
export function compareByDisplay(a: ExerciseRow, b: ExerciseRow, locale: Locale): number {
  return collators[locale].compare(displayNames(a, locale).primary, displayNames(b, locale).primary) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** ท่าเรียงของหมวดเดียว (ไม่มีคำค้น): ท่าของฉันก่อน แล้วท่าคลัง — ภายในกลุ่มตามตัวอักษรของชื่อที่แสดง */
export function sortForBrowse<T extends ExerciseRow>(items: readonly T[], locale: Locale): T[] {
  return [...items].sort((a, b) => Number(isMine(b)) - Number(isMine(a)) || compareByDisplay(a, b, locale));
}

/** ตัดช่องว่างหัวท้าย + ไม่เกิน 80 ตัว (คำที่ส่งต่อไปฟอร์ม · CR5 D3) */
export function clampName(text: string): string {
  return Array.from(text.trim()).slice(0, EXERCISE_LIMITS.nameMax).join("");
}

export const PAGE_SIZE = 50;

// ---- Quick-Create auto-inference (CR5 D5) ----

export type QuickCreateDefaults = {
  category: Category;
  primary_muscles: Muscle[];
  track_type: TrackType;
  load_mode: LoadMode;
  default_unit: DefaultUnit | null;
};

// Pull-up / chin-up / dip (EN + Thai escaped to keep source free of inline Thai copy)
const BW_PLUS_PATTERN = /pull[\s-]?up|chin[\s-]?up|\bdips?\b|\u0e14\u0e36\u0e07\u0e02\u0e49\u0e2d|\u0e14\u0e34\u0e1b|\u0e14\u0e34\u0e1e/i;

function defaultUnitForEquipment(equipment: Equipment | null, track: TrackType): DefaultUnit | null {
  if (track !== "weight_reps" && track !== "weight_duration") return null;
  if (equipment === "dumbbell" || equipment === "machine" || equipment === "cable") return "lb";
  if (equipment === "barbell" || equipment === "smith_machine") return "kg";
  return null;
}

/**
 * เดาค่าตั้งต้นของ Quick-Create 3 ช่อง (CR5 D5):
 * - `glutes` → `category: "legs"` + `primary_muscles: ["glutes"]` (ผ่าน DB CHECK)
 * - `cardio` / `sport` / `mobility` → `duration`
 * - `bodyweight` + pull-up/chin-up/dip → `weight_reps` / `bodyweight_plus`
 * - `bodyweight` ท่าอื่น → `reps_only` / `external`
 * - อื่นๆ → `weight_reps` / `external`
 * - `default_unit`: `lb` (dumbbell/machine/cable) · `kg` (barbell/smith_machine) · `null` (อื่นๆ)
 */
export function inferQuickCreateDefaults(name: string, equipment: Equipment | null, muscleChoice: FilterCategory): QuickCreateDefaults {
  const category: Category = muscleChoice === "glutes" ? "legs" : muscleChoice;
  const primary_muscles: Muscle[] = muscleChoice === "glutes" ? ["glutes"] : [...CATEGORY_DEFAULT_MUSCLES[category]];

  let track_type: TrackType = "weight_reps";
  let load_mode: LoadMode = "external";

  if (category === "cardio" || category === "sport" || category === "mobility") {
    track_type = "duration";
    load_mode = "external";
  } else if (equipment === "bodyweight") {
    if (BW_PLUS_PATTERN.test(name)) {
      track_type = "weight_reps";
      load_mode = "bodyweight_plus";
    } else {
      track_type = "reps_only";
      load_mode = "external";
    }
  }

  return {
    category,
    primary_muscles,
    track_type,
    load_mode,
    default_unit: defaultUnitForEquipment(equipment, track_type),
  };
}

// ---- ฟอร์ม ----

export type FormValues = {
  name: string;
  category: Category | null;
  track: TrackType | null;
  loadMode: LoadMode;
  unilateral: boolean;
  equipment: Equipment | null;
  movementPattern: MovementPattern | null;
  primaryMuscles: Muscle[];
  secondaryMuscles: Muscle[];
  defaultUnit: DefaultUnit | null;
  parentExerciseId: string | null;
};

export const EMPTY_FORM: FormValues = {
  name: "",
  category: null,
  track: null,
  loadMode: "external",
  unilateral: false,
  equipment: null,
  movementPattern: null,
  primaryMuscles: [],
  secondaryMuscles: [],
  defaultUnit: null,
  parentExerciseId: null,
};

/** ชนิดที่แสดงสวิตช์ "จดข้างละ" (ระยะ+เวลา กับลู่วิ่งซ่อนและส่ง false — ตรงกับ zod ฝั่งเซิร์ฟเวอร์) */
export const UNILATERAL_TRACKS: readonly TrackType[] = ["weight_reps", "reps_only", "duration", "weight_duration"];
export const showsUnilateral = (t: TrackType | null): boolean => t !== null && UNILATERAL_TRACKS.includes(t);
export const showsLoadMode = (t: TrackType | null): boolean => t === "weight_reps";

/** เปลี่ยนชนิดการจด: ล้างค่าที่ใช้ไม่ได้กับชนิดใหม่ (load_mode กลับเป็น external · ข้างละ = false ถ้าชนิดไม่รองรับ) */
export function withTrack(v: FormValues, track: TrackType): FormValues {
  return {
    ...v,
    track,
    loadMode: loadModeAllowed(track, v.loadMode) ? v.loadMode : "external",
    unilateral: showsUnilateral(track) ? v.unilateral : false,
  };
}

const cleanMuscles = (list: readonly string[] | undefined, max: number): Muscle[] =>
  (list ?? []).filter((m): m is Muscle => isMuscle(m)).slice(0, max);

export function valuesOf(e: Pick<ExerciseRow, "name" | "category" | "track_type" | "load_mode" | "is_unilateral" | "equipment" | "movement_pattern" | "primary_muscles" | "secondary_muscles" | "default_unit" | "parent_exercise_id">): FormValues {
  return {
    name: clampName(e.name),
    category: (CATEGORIES as readonly string[]).includes(e.category) ? (e.category as Category) : null,
    track: (TRACK_TYPES as readonly string[]).includes(e.track_type) ? (e.track_type as TrackType) : null,
    loadMode: e.load_mode as LoadMode,
    unilateral: e.is_unilateral,
    equipment: isEquipment(e.equipment) ? e.equipment : null,
    movementPattern: isMovementPattern(e.movement_pattern) ? e.movement_pattern : null,
    primaryMuscles: cleanMuscles(e.primary_muscles, 4),
    secondaryMuscles: cleanMuscles(e.secondary_muscles, 6),
    defaultUnit: isDefaultUnit(e.default_unit) ? e.default_unit : null,
    parentExerciseId: typeof e.parent_exercise_id === "string" ? e.parent_exercise_id : null,
  };
}

/** ค่าตั้งต้นสำหรับคัดลอกเป็นท่าใหม่ (Duplicate · CR5 D5): pre-fill ค่าครบและตั้ง parent_exercise_id ชี้ไปท่าต้นแบบ */
export function duplicateValuesOf(src: ExerciseRow): FormValues {
  return {
    ...valuesOf(src),
    name: clampName(src.name),
    parentExerciseId: src.id,
  };
}

export const normalizeName = (s: string): string => s.trim().normalize("NFC").toLowerCase();

export function isFormValid(v: FormValues): boolean {
  const len = Array.from(v.name.trim()).length;
  return len >= 1 && len <= EXERCISE_LIMITS.nameMax && v.category !== null && v.track !== null;
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

export function isDirty(a: FormValues, b: FormValues): boolean {
  return (
    a.name.trim() !== b.name.trim() ||
    a.category !== b.category ||
    a.track !== b.track ||
    a.loadMode !== b.loadMode ||
    a.unilateral !== b.unilateral ||
    a.equipment !== b.equipment ||
    a.movementPattern !== b.movementPattern ||
    !sameList(a.primaryMuscles, b.primaryMuscles) ||
    !sameList(a.secondaryMuscles, b.secondaryMuscles) ||
    a.defaultUnit !== b.defaultUnit ||
    a.parentExerciseId !== b.parentExerciseId
  );
}

/** ชื่อซ้ำกับท่าของฉันอื่น (ไม่สนตัวพิมพ์ · นับในกรุ · ไม่นับตัวเอง) — เตือนไม่บล็อก */
export function hasDuplicateName(name: string, mine: readonly Pick<WireExercise, "id" | "name">[], selfId: string | null): boolean {
  const n = normalizeName(name);
  if (n === "") return false;
  return mine.some((e) => e.id !== selfId && normalizeName(e.name) === n);
}

/** data ของ push exercise (ช่องที่ไคลเอนต์ตั้งได้เท่านั้น) · ค่าต้องผ่าน isFormValid ก่อน */
export function toPushData(v: FormValues): Record<string, unknown> {
  if (!v.track || !v.category) throw new Error("form incomplete");
  return {
    name: v.name.trim(),
    track_type: v.track,
    load_mode: showsLoadMode(v.track) ? v.loadMode : "external",
    is_unilateral: showsUnilateral(v.track) ? v.unilateral : false,
    category: v.category,
    equipment: v.equipment,
    ...(v.movementPattern ? { movement_pattern: v.movementPattern } : {}),
    ...(v.primaryMuscles.length > 0 ? { primary_muscles: v.primaryMuscles } : {}),
    ...(v.secondaryMuscles.length > 0 ? { secondary_muscles: v.secondaryMuscles } : {}),
    ...(v.defaultUnit ? { default_unit: v.defaultUnit } : {}),
    ...(v.parentExerciseId ? { parent_exercise_id: v.parentExerciseId } : {}),
  };
}

/**
 * ท่าของฉันมีประวัติไหม (D8 · UX 13.6): has_history จาก bootstrap หรือมีเซ็ตที่ติ๊กแล้วของท่านี้ในเครื่อง (เซสชันที่เล่นอยู่ + ที่ค้างส่งในคิว)
 * ท่าที่อยู่ในเซสชันแต่ยังไม่มีเซ็ตติ๊ก = ยังไม่มีประวัติ
 */
export function exerciseHasHistory(row: { id: string; has_history?: boolean }, view: Pick<LocalView, "ops" | "activeSession">): boolean {
  if (row.has_history) return true;
  if (view.activeSession?.exercises.some((e) => e.exercise_id === row.id && e.sets.some((s) => s.completed_at !== null))) return true;
  return view.ops.some((op) => op.entity === "set_record" && op.action === "upsert" && op.display?.exercise_id === row.id);
}
