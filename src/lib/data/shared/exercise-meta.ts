// ค่าคงที่ของท่าออกกำลังกาย (R2 · contract D8/D9 · ADR 0003 ข้อ 2) — ที่เดียว
// ใช้ร่วม zod, CHECK ใน schema, สคริปต์ตรวจคลัง และ UI · แก้ค่าในรายการต้องมี migration (CHECK)

/** ชนิดการจด 6 แบบ (ADR 0003 ข้อ 2) */
export const TRACK_TYPES = [
  "weight_reps",
  "reps_only",
  "duration",
  "distance_duration",
  "weight_duration",
  "incline_speed_duration",
] as const;
export type TrackType = (typeof TRACK_TYPES)[number];

/** `external` = น้ำหนักที่ยก · `bodyweight_plus` = น้ำหนักตัว + เพิ่ม · `assisted` = เครื่องช่วยผ่อน — ไม่ใช่ external ได้เฉพาะ weight_reps */
export const LOAD_MODES = ["external", "bodyweight_plus", "assisted"] as const;
export type LoadMode = (typeof LOAD_MODES)[number];

/** หมวด 11 ชิป (D9) — ลำดับนี้คือลำดับชิปในจอค้น */
export const CATEGORIES = [
  "chest",
  "back",
  "shoulders",
  "arms",
  "legs",
  "core",
  "full_body",
  "cardio",
  "sport",
  "mobility",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** อุปกรณ์ (R2 D9 + CR5 D2: เพิ่ม smith_machine) — ไม่ระบุ = null (ไม่มีค่า "unspecified") */
export const EQUIPMENT = [
  "barbell",
  "dumbbell",
  "kettlebell",
  "machine",
  "cable",
  "smith_machine",
  "band",
  "bodyweight",
  "other",
] as const;
export type Equipment = (typeof EQUIPMENT)[number];

/** รูปแบบการเคลื่อนไหว 15 หมวดมาตรฐาน (CR5 · ใช้จับคู่ Auto-Swap ท่าทดแทน) — ไม่ระบุ = null */
export const MOVEMENT_PATTERNS = [
  "squat",
  "hip_hinge",
  "glute_bridge",
  "lunge_unilateral",
  "horizontal_push",
  "incline_push",
  "vertical_push",
  "horizontal_pull",
  "vertical_pull",
  "isolation_chest_fly",
  "isolation_shoulder",
  "isolation_arm_flexion",
  "isolation_arm_extension",
  "isolation_lower",
  "core_stability",
] as const;
export type MovementPattern = (typeof MOVEMENT_PATTERNS)[number];

/** มัดกล้ามเนื้อมาตรฐาน 17 ค่า (CR5 · คั่นด้วย | ในคอลัมน์ primary_muscles / secondary_muscles) */
export const MUSCLES = [
  "chest",
  "lats",
  "upper_back",
  "lower_back",
  "traps",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "quadriceps",
  "hamstrings",
  "glutes",
  "calves",
  "abductors",
  "adductors",
  "abdominals",
  "neck",
] as const;
export type Muscle = (typeof MUSCLES)[number];

/** หน่วยน้ำหนักเริ่มต้นแนะนำของท่า (CR5 D4 · ใช้งานจริงคู่ user_exercise_pref ใน CR6) */
export const DEFAULT_UNITS = ["kg", "lb"] as const;
export type DefaultUnit = (typeof DEFAULT_UNITS)[number];

/** กล้ามเนื้อหลักตั้งต้นต่อหมวด (CR5 D5 · ใช้เดาอัตโนมัติใน Quick-Create) */
export const CATEGORY_DEFAULT_MUSCLES: Record<Category, readonly Muscle[]> = {
  chest: ["chest"],
  back: ["lats", "upper_back"],
  shoulders: ["shoulders"],
  arms: ["biceps", "triceps"],
  legs: ["quadriceps", "glutes"],
  core: ["abdominals"],
  full_body: [],
  cardio: [],
  sport: [],
  mobility: [],
  other: [],
};

export const EXERCISE_LIMITS = {
  /** ชื่อท่า / ชื่อไทย / ชื่อสถานที่ (ตัวอักษร · CR5 D3 ขยายจาก 60 → 80) */
  nameMax: 80,
  /** ท่าของฉันต่อคน (D8) — นับเฉพาะแถวที่ใช้งานอยู่ (ไม่ลบ ไม่เก็บเข้ากรุ) */
  maxMyExercises: 300,
  /** สถานที่ต่อคน (D7) — นับเฉพาะแถวที่ใช้งานอยู่ (ไม่ลบ ไม่เก็บเข้ากรุ) */
  maxPlaces: 30,
  /** เพดานที่สองกันสแปมแถว: นับทุกแถวที่ผู้ใช้เป็นเจ้าของ รวมเก็บเข้ากรุและ tombstone (security M2) */
  maxMyExercisesTotal: 2000,
  maxPlacesTotal: 200,
} as const;

/** id ของท่าคลังกลางเป็น UUID v5 จาก namespace ตายตัว (ไคลเอนต์ push ไม่ได้ — push รับเฉพาะ v4) · R3: exercise_id ที่อ้างคลังใช้ตัวนี้ตรวจ */
export const CATALOG_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isCatalogId = (v: unknown): v is string => typeof v === "string" && CATALOG_ID_REGEX.test(v);

/** ตัดอักขระควบคุม (\p{Cc}) และตัวควบคุมทิศทางข้อความ U+202A–202E, U+2066–2069 และเครื่องหมายทิศทาง U+200E (LRM) U+200F (RLM) U+061C (ALM) ออกจากชื่อที่ผู้ใช้พิมพ์ (security L2) */
const ch = (code: number) => String.fromCharCode(code);
const CONTROL_CHARS = new RegExp(
  `[\\p{Cc}${ch(0x061c)}${ch(0x200e)}${ch(0x200f)}${ch(0x202a)}-${ch(0x202e)}${ch(0x2066)}-${ch(0x2069)}]`,
  "gu",
);
export const stripControlChars = (s: string): string => s.replace(CONTROL_CHARS, "");

/** คำค้นของแถวคลังคั่นด้วยตัวนี้ในคอลัมน์ `search_terms` (ADR 0003: ไม่ใช้ JSON) */
export const SEARCH_TERMS_SEPARATOR = "|";
/** มัดกล้ามเนื้อคั่นด้วยตัวนี้ในคอลัมน์ `primary_muscles` / `secondary_muscles` (ADR 0003: ไม่ใช้ JSON) */
export const MUSCLES_SEPARATOR = "|";

/** แยกสตริงคั่นด้วย `|` เป็นรายการค่าที่ไม่ว่าง (trim แล้ว) */
export function parsePipeList(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .split(MUSCLES_SEPARATOR)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** รวมรายการเป็นสตริงคั่นด้วย `|` (trim, ตัดว่าง, ตัดซ้ำโดยคงลำดับ) · ว่าง = null */
export function packPipeList(items: readonly string[] | null | undefined): string | null {
  if (!items || items.length === 0) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const s = raw.trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out.length > 0 ? out.join(MUSCLES_SEPARATOR) : null;
}

/** ค่าที่ใช้ใน CHECK เป็น `'a', 'b'` */
export const sqlList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(", ");

export const isTrackType = (v: unknown): v is TrackType => (TRACK_TYPES as readonly unknown[]).includes(v);
export const isLoadMode = (v: unknown): v is LoadMode => (LOAD_MODES as readonly unknown[]).includes(v);
export const isCategory = (v: unknown): v is Category => (CATEGORIES as readonly unknown[]).includes(v);
export const isEquipment = (v: unknown): v is Equipment => (EQUIPMENT as readonly unknown[]).includes(v);
export const isMovementPattern = (v: unknown): v is MovementPattern => (MOVEMENT_PATTERNS as readonly unknown[]).includes(v);
export const isMuscle = (v: unknown): v is Muscle => (MUSCLES as readonly unknown[]).includes(v);
export const isDefaultUnit = (v: unknown): v is DefaultUnit => (DEFAULT_UNITS as readonly unknown[]).includes(v);

/** load_mode ที่ไม่ใช่ external ได้เฉพาะ weight_reps (CHECK + zod ใช้กติกาเดียวกัน) */
export function loadModeAllowed(trackType: TrackType, loadMode: LoadMode): boolean {
  return loadMode === "external" || trackType === "weight_reps";
}
