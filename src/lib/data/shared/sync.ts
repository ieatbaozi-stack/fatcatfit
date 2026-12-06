import { z } from "zod";
import { BODY_ENTITIES, type WireBodyEntry } from "./body";
import { normalizeMapUrl } from "./map-link";
import { TEMPLATE_ENTITIES, type WireTemplate } from "./template";
import { UUID_ANY, WORKOUT_ENTITIES, type ExerciseSummary, type WireExercisePref, type WireSession, type WorkoutRejectCode } from "./workout";
import {
  CATEGORIES,
  DEFAULT_UNITS,
  EQUIPMENT,
  EXERCISE_LIMITS,
  LOAD_MODES,
  MOVEMENT_PATTERNS,
  MUSCLES,
  TRACK_TYPES,
  loadModeAllowed,
  stripControlChars,
  type DefaultUnit,
  type MovementPattern,
  type Muscle,
} from "./exercise-meta";

// รูปแบบบนสายของ POST /api/sync/push (ADR 0004 ข้อ 3–4) — ใช้ร่วมไคลเอนต์ (คิว/ฟอร์ม) กับเซิร์ฟเวอร์ (ตัดสินจริง)
// R2 รับ `place` `exercise` · R3a เพิ่ม `workout_session` `session_exercise` `set_record` · CR6 เพิ่ม `user_exercise_pref` · R3b เพิ่ม `profile` · ชื่อช่องบนสายเป็น snake_case · data = ทั้งแถว (ที่ไคลเอนต์ตั้งได้)

export const PUSH_VERSION = 1;
export const PUSH_LIMITS = {
  /** รายการต่อคำขอ (ADR 0004 ข้อ 3: ไคลเอนต์ส่งครั้งละไม่เกิน 50) */
  maxOps: 100,
  /** ขนาด body สูงสุด (ไบต์) */
  maxBodyBytes: 262_144,
  /** client_updated_at ล้ำอนาคตเกินนี้ = bad_clock (ADR 0004 ข้อ 4) */
  maxFutureMs: 24 * 60 * 60 * 1000,
} as const;

export const PUSH_ENTITIES = ["place", "exercise", "profile", ...WORKOUT_ENTITIES, ...TEMPLATE_ENTITIES, ...BODY_ENTITIES] as const;
export type PushEntity = (typeof PUSH_ENTITIES)[number];
export const PUSH_ACTIONS = ["upsert", "delete"] as const;

/** code ปฏิเสธถาวรของ R2 (ADR 0004 ข้อ 4 + `limit_reached`) */
export type PushRejectCode = "invalid" | "id_conflict" | "bad_clock" | "limit_reached" | WorkoutRejectCode;
export type PushStatus = "applied" | "stale" | "rejected";
export type PushResult = { op_id: string | null; status: PushStatus; code?: PushRejectCode };
export type PushResponse = { results: PushResult[]; server_time: string };

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const uuid = z.string().regex(UUID_V4);
const iso = z.iso.datetime();
// ตัดอักขระควบคุม/bidi ก่อนตรวจความยาว
const name = z
  .string()
  .transform(stripControlChars)
  .pipe(z.string().trim().min(1).max(EXERCISE_LIMITS.nameMax));

export const pushBodySchema = z.object({
  v: z.number().int().min(1),
  ops: z.array(z.unknown()).max(PUSH_LIMITS.maxOps),
});

export const pushOpSchema = z.object({
  op_id: z.string().min(1).max(64),
  entity: z.string(),
  id: uuid,
  action: z.enum(PUSH_ACTIONS),
  data: z.unknown().optional(),
  client_updated_at: iso,
});
export type PushOp = z.infer<typeof pushOpSchema>;

// ช่องที่เซิร์ฟเวอร์ตั้งเอง — ไคลเอนต์ส่งกลับมา (เช่นสะท้อนแถวจาก bootstrap) ได้ แต่ถูกเพิกเฉย
const serverManaged = {
  id: z.unknown().optional(),
  created_at: z.unknown().optional(),
  updated_at: z.unknown().optional(),
  client_updated_at: z.unknown().optional(),
  deleted_at: z.unknown().optional(),
};

// strictObject: ช่องอื่นที่ไม่รู้จัก (owner_user_id, user_id, source_*, license, attribution, met ฯลฯ) = invalid ทั้งรายการ
export const placeDataSchema = z.strictObject({
  ...serverManaged,
  name,
  // CR3: ไม่ส่ง = คงเดิม · null = ล้าง · ไม่ผ่านตัวตรวจลิงก์ Google Maps = invalid
  map_url: z
    .string()
    .transform((v, ctx) => {
      const n = normalizeMapUrl(v);
      if (n === null) ctx.addIssue({ code: "custom", message: "invalid_map_url" });
      return n ?? "";
    })
    .nullable()
    .optional(),
  last_used_at: iso.nullable().optional(),
  archived_at: iso.nullable().optional(),
});
export type PlaceData = z.infer<typeof placeDataSchema>;

export const exerciseDataSchema = z
  .strictObject({
    ...serverManaged,
    name,
    track_type: z.enum(TRACK_TYPES),
    load_mode: z.enum(LOAD_MODES).default("external"),
    is_unilateral: z.boolean().default(false),
    category: z.enum(CATEGORIES),
    equipment: z.enum(EQUIPMENT).nullable().optional(),
    movement_pattern: z.enum(MOVEMENT_PATTERNS).nullable().optional(),
    primary_muscles: z.array(z.enum(MUSCLES)).max(4).optional(),
    secondary_muscles: z.array(z.enum(MUSCLES)).max(6).optional(),
    default_unit: z.enum(DEFAULT_UNITS).nullable().optional(),
    parent_exercise_id: z.string().regex(UUID_ANY).nullable().optional(),
    archived_at: iso.nullable().optional(),
  })
  .refine((d) => loadModeAllowed(d.track_type, d.load_mode), { path: ["load_mode"] })
  // ฟอร์มแสดงสวิตช์ "ข้างละ" เฉพาะ 4 ชนิดที่เหลือ — วิ่ง/ปั่น (distance_duration) และลู่วิ่ง (incline_speed_duration) ตั้งไม่ได้
  .refine((d) => !d.is_unilateral || (d.track_type !== "distance_duration" && d.track_type !== "incline_speed_duration"), {
    path: ["is_unilateral"],
  });
export type ExerciseData = z.infer<typeof exerciseDataSchema>;

/** เวลาพักตั้งต้นที่อนุญาต (R3 D1): 0 = ปิด · 15..600 วิ ทีละ 15 วิ */
export const REST_SECONDS_LIMITS = { min: 0, step: 15, max: 600 } as const;

const isConsistentUnitSet = (d: { weight_unit: "kg" | "lb"; length_unit: "cm" | "in"; distance_unit: "km" | "mi" }) =>
  (d.weight_unit === "kg" && d.length_unit === "cm" && d.distance_unit === "km") ||
  (d.weight_unit === "lb" && d.length_unit === "in" && d.distance_unit === "mi");

// R3b: push `profile` รับเฉพาะชุดหน่วย (D6: kg/cm/km หรือ lb/in/mi เท่านั้น) และ rest_seconds (D1) · ช่องอื่น (user_id, locale, birth_year ฯลฯ) = invalid (strictObject)
export const profileDataSchema = z
  .strictObject({
    ...serverManaged,
    weight_unit: z.enum(["kg", "lb"]),
    length_unit: z.enum(["cm", "in"]),
    distance_unit: z.enum(["km", "mi"]),
    rest_seconds: z
      .number()
      .int()
      .min(REST_SECONDS_LIMITS.min)
      .max(REST_SECONDS_LIMITS.max)
      .refine((v) => v % REST_SECONDS_LIMITS.step === 0, { message: "invalid_rest_step" }),
  })
  .refine(isConsistentUnitSet, { path: ["weight_unit"], message: "mixed_unit_set" });
export type ProfileData = z.infer<typeof profileDataSchema>;

// ---- รูปแถวบนสายของ GET /api/bootstrap และ GET /api/catalog ----

export type WirePlace = {
  id: string;
  name: string;
  map_url: string | null;
  /** R3: มีเซสชันที่ไม่ถูกลบ → ลบไม่ได้ (เก็บเข้ากรุได้) */
  has_sessions: boolean;
  last_used_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  client_updated_at: string;
};

export type WireExercise = {
  id: string;
  owner_user_id: string | null;
  name: string;
  name_th: string | null;
  search_terms: string | null;
  track_type: string;
  load_mode: string;
  is_unilateral: boolean;
  category: string;
  equipment: string | null;
  movement_pattern?: MovementPattern | null;
  primary_muscles?: Muscle[];
  secondary_muscles?: Muscle[];
  popularity_rank?: number;
  default_unit?: DefaultUnit | null;
  parent_exercise_id?: string | null;
  source_dataset: string | null;
  source_ref: string | null;
  license: string | null;
  attribution: string | null;
  met: number | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  client_updated_at: string;
};

/** ท่าของฉันใน bootstrap (R3/CR5): มีเซ็ตที่ไม่ถูกลบ → ล็อก track_type/load_mode */
export type WireMyExercise = WireExercise & { has_history: boolean };

/** แถวคลังกลางบนสายของ /api/catalog — ไม่มีช่อง sync/เจ้าของ และตัด source_ref/license/attribution/met (ADR 0008 ข้อ 5 · CR5) */
export type CatalogExercise = Omit<
  WireExercise,
  "owner_user_id" | "source_ref" | "license" | "attribution" | "met" | "created_at" | "updated_at" | "client_updated_at"
>;

export type CatalogResponse = { catalog_version: string; exercises: CatalogExercise[] };

export type WireProfile = {
  locale: "th" | "en";
  weight_unit: string;
  length_unit: string;
  distance_unit: string;
  theme: string;
  rest_seconds: number;
  birth_year: number;
  height_m: number;
  height_input: number;
  height_unit: string;
  goals: string[];
  experience: string | null;
  updated_at: string;
  client_updated_at: string;
};

export type BootstrapResponse = {
  profile: WireProfile | null;
  places: WirePlace[];
  my_exercises: WireMyExercise[];
  /** R3: เซสชันที่ยังไม่จบ พร้อมท่าและเซ็ต */
  active_sessions: WireSession[];
  /** R3: เซสชัน 60 วันล่าสุดตาม local_date พร้อมท่าและเซ็ต + ชื่อสถานที่ */
  recent_sessions: WireSession[];
  /** R3: สรุปต่อท่าที่เคยใช้ (ล่าสุด/ความถี่ 90 วัน/เซ็ตครั้งก่อน/สถิติ) */
  exercise_summaries: ExerciseSummary[];
  /** CR6: ค่าตั้งต่อท่าของฉัน (หน่วยน้ำหนัก/โน้ต) เฉพาะที่ยังไม่ถูกลบ */
  exercise_prefs: WireExercisePref[];
  /** R4: เทมเพลตที่ยังไม่ถูกลบ พร้อมท่าและ metadata */
  templates: WireTemplate[];
  /** R4: บันทึกร่างกาย 60 วันล่าสุด (หรือล่าสุด 1 แถวถ้า 60 วันว่าง) พร้อมสัดส่วนที่ยังไม่ถูกลบ */
  recent_body_entries: WireBodyEntry[];
  /**
   * R5: วันแรก (local_date YYYY-MM-DD) ที่ `recent_sessions` และ `recent_body_entries` ครบ — cutoff ตัวเดียวกันทั้งสองรายการ
   * ช่วงที่เริ่ม ≥ ค่านี้คิดในเครื่องจาก snapshot ⊕ คิว · เริ่มก่อนค่านี้ถามเซิร์ฟเวอร์ (/api/stats/*)
   * optional เพราะ snapshot เก่าใน IndexedDB ไม่มีฟิลด์นี้ (ไคลเอนต์ถือว่าไม่มีข้อมูลช่วงเก่าในเครื่อง)
   * หมายเหตุ: เมื่อ 60 วันล่าสุดไม่มีบันทึกร่างกายเลย `recent_body_entries` มีแถวล่าสุด 1 แถวที่เก่ากว่าค่านี้ (ไว้เติมฟอร์ม) — ไม่ได้แปลว่าช่วงก่อนหน้านั้นครบ
   */
  recent_since?: string;
  catalog_version: string;
  server_time: string;
};

/** R3b: คำตอบของ GET /api/history?before=YYYY-MM-DD&limit=30 */
export type HistoryResponse = {
  sessions: WireSession[];
  has_more: boolean;
  next_before: string | null;
};
