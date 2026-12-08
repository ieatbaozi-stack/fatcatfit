import "server-only";
import { Zip, ZipDeflate } from "fflate";
import { and, asc, eq, getTableColumns, gt, isNull, or, sql, type SQL } from "drizzle-orm";
import { getTableConfig, type AnyPgColumn, type AnyPgTable } from "drizzle-orm/pg-core";
import pkg from "../../../../package.json";
import {
  account,
  bodyEntry,
  bodyMeasurement,
  consentRecord,
  exercise,
  place,
  profile,
  sessionExercise,
  setRecord,
  templateExercise,
  user,
  userExercisePref,
  workoutSession,
  workoutTemplate,
} from "@/db/schema";
import type { AppDb } from "@/db/types";
import { CSV_BOM, csvRow, type CsvValue } from "@/lib/data/server/export-csv";

// GET /api/me/export (ADR 0010 · R5 D12–D14) — ZIP ของ CSV 1 ไฟล์ต่อตาราง + README.txt สร้างที่เซิร์ฟเวอร์แบบ stream
// ทุก query กรองด้วย user_id ที่ได้จาก requireUser · อ่านใน transaction READ ONLY + REPEATABLE READ เดียว (ทุกไฟล์ตรงกันที่เวลาเดียว)
// ไม่ถือทั้งไฟล์ในหน่วยความจำ: อ่านทีละ ≤ EXPORT_BATCH_ROWS แถว เรียงตาม id แล้วเขียนลง ZIP · มี backpressure จากผู้อ่านคำตอบ

export const EXPORT_BATCH_ROWS = 5_000;
/** ผู้อ่านไม่ดึงข้อมูลเกินเวลานี้ = เลิกส่งออก */
export const EXPORT_STALL_MS = 30_000;

type Row = Record<string, unknown>;

type TableSpec = {
  /** ชื่อไฟล์ (ไม่รวม .csv) = ชื่อตารางในฐานข้อมูล */
  name: string;
  table: AnyPgTable;
  /** หัวคอลัมน์ (ชื่อคอลัมน์ในฐานข้อมูล) ตามลำดับ — ต้องครบทุกคอลัมน์ที่ไม่อยู่ใน EXPORT_EXCLUDED_COLUMNS (เกตเทสต์) */
  columns: readonly string[];
  /** คอลัมน์ช่วยอ่านต่อท้ายที่ไม่ใช่คอลัมน์ของตาราง (E5) */
  extra?: readonly string[];
  /** แปลงค่าก่อนเขียน (เช่น goals JSON → รายการคั่น |) */
  transform?: Readonly<Record<string, (v: unknown) => CsvValue>>;
  /** ดึงแถวชุดถัดไปของผู้ใช้ (เรียงตาม id · after = id สุดท้ายของชุดก่อน) · ตารางแถวเดียวคืนครั้งเดียวแล้วไม่ถูกเรียกอีก */
  fetch: (db: AppDb, userId: string, after: string | null, limit: number) => Promise<Row[]>;
  single?: boolean;
};

// ---------- รายการตัดออก (ADR 0010 ข้อ 2) — ตารางใหม่/คอลัมน์ใหม่ที่ไม่อยู่ในรายการใดรายการหนึ่งทำให้เกตเทสต์แดง ----------

/** ตารางที่มี user_id/owner_user_id แต่ตัดออกโดยตั้งใจ */
export const EXPORT_EXCLUDED_TABLES: Readonly<Record<string, string>> = {
  session: "token + IP + user agent ของ session ที่ยังใช้ได้ = ความลับของการเข้าสู่ระบบ",
  app_admin: "สิทธิ์ระบบของแอดมิน ไม่ใช่ข้อมูลของผู้ใช้",
};

/** ตารางที่ไม่มี user_id (ไม่ผูกกับผู้ใช้รายคน) */
export const EXPORT_NO_USER_TABLES: Readonly<Record<string, string>> = {
  verification: "รหัส OTP ชั่วคราว ผูกกับอีเมลด้วย identifier ไม่ใช่ user_id",
  auth_throttle: "ตัวนับ rate limit (key เป็น hash)",
  rate_limit: "ตัวนับ rate limit ของ Better Auth (key เป็น hash)",
  invite_code: "โค้ดเชิญของแอดมิน (เก็บเฉพาะ hash · ป้ายตั้งโดยแอดมิน)",
  deleted_account: "รายการบัญชีที่ลบแล้ว (SHA-256 ทางเดียวของรหัสบัญชีที่ไม่มีอยู่แล้ว + เวลาลบ) — ไม่ใช่ข้อมูลของผู้ใช้ที่ยังอยู่ (R6 D14)",
};

const NOT_EXPORTED_ID = "ภายใน — ไม่มีความหมายต่อผู้ใช้";
const ALWAYS_NULL_OWN = "เป็น null เสมอสำหรับท่าของผู้ใช้ (ช่องของคลังกลาง)";
const OWNER = "คือผู้ขอส่งออกเสมอ";
const TOMBSTONE = "แถวที่ลบแล้วไม่ถูกส่ง จึงเป็น null เสมอ (E4)";

/** คอลัมน์ที่ตัดออกต่อตาราง พร้อมเหตุผล */
export const EXPORT_EXCLUDED_COLUMNS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  user: { invite_code_id: NOT_EXPORTED_ID },
  account: {
    id: NOT_EXPORTED_ID,
    account_id: "ตัวระบุของผู้ให้บริการ (เช่น รหัสบัญชี Google)",
    user_id: OWNER,
    access_token: "ความลับ",
    refresh_token: "ความลับ",
    id_token: "ความลับ",
    access_token_expires_at: "ความลับ (อายุ token)",
    refresh_token_expires_at: "ความลับ (อายุ token)",
    scope: "สิทธิ์ที่ขอจากผู้ให้บริการ — ไม่ใช่ข้อมูลของผู้ใช้",
    password: "ความลับ (hash)",
    updated_at: NOT_EXPORTED_ID,
  },
  consent_record: { user_id: OWNER },
  profile: { user_id: OWNER },
  place: { user_id: OWNER },
  exercise: {
    owner_user_id: OWNER,
    source_dataset: ALWAYS_NULL_OWN,
    source_ref: ALWAYS_NULL_OWN,
    license: ALWAYS_NULL_OWN,
    attribution: ALWAYS_NULL_OWN,
    met: ALWAYS_NULL_OWN,
  },
  workout_session: { user_id: OWNER, deleted_at: TOMBSTONE },
  session_exercise: { user_id: OWNER, deleted_at: TOMBSTONE },
  set_record: { user_id: OWNER, deleted_at: TOMBSTONE },
  user_exercise_pref: { user_id: OWNER, deleted_at: TOMBSTONE },
  workout_template: { user_id: OWNER, deleted_at: TOMBSTONE },
  template_exercise: { user_id: OWNER, deleted_at: TOMBSTONE },
  body_entry: { user_id: OWNER, deleted_at: TOMBSTONE },
  body_measurement: { user_id: OWNER, deleted_at: TOMBSTONE },
};

/** คอลัมน์ช่วยอ่านที่เพิ่มท้ายไฟล์ (E5) — ไม่ใช่คอลัมน์ของตาราง */
export const EXPORT_EXTRA_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  set_record: ["session_id", "local_date", "exercise_id", "exercise_name"],
};

// ---------- ตัวช่วยดึงข้อมูล ----------

const colsOf = (t: AnyPgTable): Record<string, AnyPgColumn> => getTableColumns(t) as Record<string, AnyPgColumn>;
const afterId = (id: AnyPgColumn, after: string | null): SQL | undefined => (after === null ? undefined : gt(id, after));

/** แถวของตารางเดียวที่กรองด้วย user_id (เรียง id) · extra = เงื่อนไขเพิ่ม (เช่น ไม่ถูกลบ) */
function simpleFetch(table: AnyPgTable, userCol: AnyPgColumn, extra?: SQL): TableSpec["fetch"] {
  const idCol = colsOf(table).id;
  return (db, userId, after, limit) =>
    db
      .select()
      .from(table)
      .where(and(eq(userCol, userId), extra, afterId(idCol, after)))
      .orderBy(asc(idCol))
      .limit(limit) as unknown as Promise<Row[]>;
}

const notDeleted = (t: AnyPgTable): SQL => isNull(colsOf(t).deletedAt);

// ---------- ตารางที่ส่งออก (ADR 0010 ข้อ 2) ----------

const toPipeList = (v: unknown): CsvValue => {
  if (typeof v !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(v);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/**
 * แถวของท่า/สถานที่ที่ลบแล้วแต่ยังถูกอ้างจากแถวที่จะส่งออก (E4) — `ref` = แถวที่อ้างถึง ต้องเป็นของ :me และไม่ถูกลบ
 * (และแม่ของมัน `parent` ต้องไม่ถูกลบด้วย เพราะแถวที่แม่ถูกลบจะไม่ถูกส่ง)
 */
const referencedBy = (
  ref: { table: AnyPgTable; fk: AnyPgColumn; userId: AnyPgColumn; deletedAt: AnyPgColumn },
  parent: { table: AnyPgTable; id: AnyPgColumn; userId: AnyPgColumn; deletedAt: AnyPgColumn; fk: AnyPgColumn } | null,
  target: AnyPgColumn,
  userId: string,
): SQL => {
  const parentCond = parent
    ? sql`and exists (select 1 from ${parent.table} where ${parent.id} = ${parent.fk} and ${parent.userId} = ${userId} and ${parent.deletedAt} is null)`
    : sql``;
  return sql`exists (select 1 from ${ref.table} where ${ref.fk} = ${target} and ${ref.userId} = ${userId} and ${ref.deletedAt} is null ${parentCond})`;
};

const refSession = { table: sessionExercise, fk: sessionExercise.exerciseId, userId: sessionExercise.userId, deletedAt: sessionExercise.deletedAt };
const refTemplate = { table: templateExercise, fk: templateExercise.exerciseId, userId: templateExercise.userId, deletedAt: templateExercise.deletedAt };
const refPref = { table: userExercisePref, fk: userExercisePref.exerciseId, userId: userExercisePref.userId, deletedAt: userExercisePref.deletedAt };

export const EXPORT_TABLES: readonly TableSpec[] = [
  {
    name: "user",
    table: user,
    columns: ["id", "name", "email", "email_verified", "image", "created_at", "updated_at"],
    single: true,
    fetch: (db, userId) => db.select().from(user).where(eq(user.id, userId)).limit(1) as unknown as Promise<Row[]>,
  },
  {
    name: "account",
    table: account,
    columns: ["provider_id", "created_at"],
    fetch: simpleFetch(account, account.userId),
  },
  {
    name: "consent_record",
    table: consentRecord,
    columns: ["id", "notice_version", "accepted_at", "locale"],
    fetch: simpleFetch(consentRecord, consentRecord.userId),
  },
  {
    name: "profile",
    table: profile,
    columns: [
      "locale",
      "weight_unit",
      "length_unit",
      "distance_unit",
      "theme",
      "rest_seconds",
      "birth_year",
      "height_m",
      "height_input",
      "height_unit",
      "goals",
      "experience",
      "onboarded_at",
      "created_at",
      "updated_at",
      "client_updated_at",
    ],
    transform: { goals: toPipeList },
    single: true,
    fetch: (db, userId) => db.select().from(profile).where(eq(profile.userId, userId)).limit(1) as unknown as Promise<Row[]>,
  },
  {
    name: "place",
    table: place,
    columns: ["id", "name", "map_url", "last_used_at", "archived_at", "created_at", "updated_at", "client_updated_at", "deleted_at"],
    fetch: (db, userId, after, limit) =>
      db
        .select()
        .from(place)
        .where(
          and(
            eq(place.userId, userId),
            or(isNull(place.deletedAt), referencedBy({ table: workoutSession, fk: workoutSession.placeId, userId: workoutSession.userId, deletedAt: workoutSession.deletedAt }, null, place.id, userId)),
            afterId(place.id, after),
          ),
        )
        .orderBy(asc(place.id))
        .limit(limit) as unknown as Promise<Row[]>,
  },
  {
    name: "exercise",
    table: exercise,
    columns: [
      "id",
      "name",
      "name_th",
      "search_terms",
      "track_type",
      "load_mode",
      "is_unilateral",
      "category",
      "equipment",
      "movement_pattern",
      "primary_muscles",
      "secondary_muscles",
      "popularity_rank",
      "default_unit",
      "parent_exercise_id",
      "archived_at",
      "created_at",
      "updated_at",
      "client_updated_at",
      "deleted_at",
    ],
    fetch: (db, userId, after, limit) =>
      db
        .select()
        .from(exercise)
        .where(
          and(
            eq(exercise.ownerUserId, userId),
            or(
              isNull(exercise.deletedAt),
              referencedBy(refSession, { table: workoutSession, id: workoutSession.id, userId: workoutSession.userId, deletedAt: workoutSession.deletedAt, fk: sessionExercise.sessionId }, exercise.id, userId),
              referencedBy(refTemplate, { table: workoutTemplate, id: workoutTemplate.id, userId: workoutTemplate.userId, deletedAt: workoutTemplate.deletedAt, fk: templateExercise.templateId }, exercise.id, userId),
              referencedBy(refPref, null, exercise.id, userId),
            ),
            afterId(exercise.id, after),
          ),
        )
        .orderBy(asc(exercise.id))
        .limit(limit) as unknown as Promise<Row[]>,
  },
  {
    name: "workout_session",
    table: workoutSession,
    columns: ["id", "place_id", "started_at", "ended_at", "local_date", "time_zone", "template_id", "created_at", "updated_at", "client_updated_at"],
    fetch: simpleFetch(workoutSession, workoutSession.userId, notDeleted(workoutSession)),
  },
  {
    name: "session_exercise",
    table: sessionExercise,
    columns: [
      "id",
      "session_id",
      "exercise_id",
      "position",
      "exercise_name",
      "exercise_name_th",
      "track_type",
      "load_mode",
      "created_at",
      "updated_at",
      "client_updated_at",
    ],
    fetch: (db, userId, after, limit) =>
      db
        .select(colsOf(sessionExercise))
        .from(sessionExercise)
        .innerJoin(workoutSession, and(eq(sessionExercise.sessionId, workoutSession.id), eq(sessionExercise.userId, workoutSession.userId)))
        .where(and(eq(sessionExercise.userId, userId), isNull(sessionExercise.deletedAt), isNull(workoutSession.deletedAt), afterId(sessionExercise.id, after)))
        .orderBy(asc(sessionExercise.id))
        .limit(limit) as unknown as Promise<Row[]>,
  },
  {
    name: "set_record",
    table: setRecord,
    columns: [
      "id",
      "session_exercise_id",
      "position",
      "set_kind",
      "completed_at",
      "weight_kg",
      "weight_input",
      "weight_unit",
      "reps",
      "duration_s",
      "distance_m",
      "distance_input",
      "distance_unit",
      "speed_mps",
      "speed_input",
      "speed_unit",
      "incline_pct",
      "created_at",
      "updated_at",
      "client_updated_at",
    ],
    extra: EXPORT_EXTRA_COLUMNS.set_record,
    fetch: (db, userId, after, limit) =>
      db
        .select({
          ...colsOf(setRecord),
          session_id: sessionExercise.sessionId,
          local_date: workoutSession.localDate,
          exercise_id: sessionExercise.exerciseId,
          exercise_name: sessionExercise.exerciseName,
        })
        .from(setRecord)
        .innerJoin(sessionExercise, and(eq(setRecord.sessionExerciseId, sessionExercise.id), eq(setRecord.userId, sessionExercise.userId)))
        .innerJoin(workoutSession, and(eq(sessionExercise.sessionId, workoutSession.id), eq(sessionExercise.userId, workoutSession.userId)))
        .where(
          and(
            eq(setRecord.userId, userId),
            isNull(setRecord.deletedAt),
            isNull(sessionExercise.deletedAt),
            isNull(workoutSession.deletedAt),
            afterId(setRecord.id, after),
          ),
        )
        .orderBy(asc(setRecord.id))
        .limit(limit) as unknown as Promise<Row[]>,
  },
  {
    name: "user_exercise_pref",
    table: userExercisePref,
    columns: ["id", "exercise_id", "weight_unit", "note", "created_at", "updated_at", "client_updated_at"],
    fetch: simpleFetch(userExercisePref, userExercisePref.userId, notDeleted(userExercisePref)),
  },
  {
    name: "workout_template",
    table: workoutTemplate,
    columns: ["id", "name", "last_used_at", "created_at", "updated_at", "client_updated_at"],
    fetch: simpleFetch(workoutTemplate, workoutTemplate.userId, notDeleted(workoutTemplate)),
  },
  {
    name: "template_exercise",
    table: templateExercise,
    columns: ["id", "template_id", "exercise_id", "position", "set_count", "created_at", "updated_at", "client_updated_at"],
    fetch: (db, userId, after, limit) =>
      db
        .select(colsOf(templateExercise))
        .from(templateExercise)
        .innerJoin(workoutTemplate, and(eq(templateExercise.templateId, workoutTemplate.id), eq(templateExercise.userId, workoutTemplate.userId)))
        .where(and(eq(templateExercise.userId, userId), isNull(templateExercise.deletedAt), isNull(workoutTemplate.deletedAt), afterId(templateExercise.id, after)))
        .orderBy(asc(templateExercise.id))
        .limit(limit) as unknown as Promise<Row[]>,
  },
  {
    name: "body_entry",
    table: bodyEntry,
    columns: [
      "id",
      "measured_at",
      "local_date",
      "weight_kg",
      "weight_input",
      "weight_unit",
      "body_fat_pct",
      "muscle_kg",
      "muscle_input",
      "visceral_fat",
      "created_at",
      "updated_at",
      "client_updated_at",
    ],
    fetch: simpleFetch(bodyEntry, bodyEntry.userId, notDeleted(bodyEntry)),
  },
  {
    name: "body_measurement",
    table: bodyMeasurement,
    columns: ["id", "body_entry_id", "site", "value_m", "value_input", "value_unit", "created_at", "updated_at", "client_updated_at"],
    fetch: (db, userId, after, limit) =>
      db
        .select(colsOf(bodyMeasurement))
        .from(bodyMeasurement)
        .innerJoin(bodyEntry, and(eq(bodyMeasurement.bodyEntryId, bodyEntry.id), eq(bodyMeasurement.userId, bodyEntry.userId)))
        .where(and(eq(bodyMeasurement.userId, userId), isNull(bodyMeasurement.deletedAt), isNull(bodyEntry.deletedAt), afterId(bodyMeasurement.id, after)))
        .orderBy(asc(bodyMeasurement.id))
        .limit(limit) as unknown as Promise<Row[]>,
  },
];

/** ชื่อไฟล์ต่อวัน (UTC) — ไม่มีอีเมล/ชื่อ */
export const exportFileName = (now: Date): string => `fatcatfit-export-${now.toISOString().slice(0, 10)}.zip`;

// ---------- README.txt ----------

const FILE_NOTES: Record<string, { th: string; en: string }> = {
  user: { th: "บัญชีของคุณ", en: "Your account" },
  account: { th: "วิธีเข้าสู่ระบบที่ผูกกับบัญชี (ไม่มีรหัสลับ)", en: "Sign-in methods linked to your account (no secrets)" },
  consent_record: { th: "การยอมรับประกาศความเป็นส่วนตัว", en: "Privacy notice acceptances" },
  profile: { th: "โปรไฟล์และหน่วยที่เลือก", en: "Profile and chosen units" },
  place: { th: "สถานที่ออกกำลังกาย", en: "Workout places" },
  exercise: { th: "ท่าที่คุณสร้างเอง", en: "Exercises you created" },
  workout_session: { th: "เซสชันออกกำลังกาย", en: "Workout sessions" },
  session_exercise: { th: "ท่าที่ทำในแต่ละเซสชัน", en: "Exercises done in each session" },
  set_record: { th: "เซ็ตที่จดไว้", en: "Logged sets" },
  user_exercise_pref: { th: "หน่วยน้ำหนักและโน้ตต่อท่า", en: "Per-exercise unit and note" },
  workout_template: { th: "เทมเพลตการฝึก", en: "Workout templates" },
  template_exercise: { th: "ท่าในเทมเพลต", en: "Exercises in templates" },
  body_entry: { th: "บันทึกร่างกาย (น้ำหนัก ไขมัน กล้ามเนื้อ ไขมันช่องท้อง)", en: "Body entries (weight, fat, muscle, visceral fat)" },
  body_measurement: { th: "สัดส่วนร่างกาย (รวมค่าคอ neck)", en: "Body measurements (including neck)" },
};

export function buildReadme(now: Date, counts: ReadonlyMap<string, number>): string {
  const list = EXPORT_TABLES.map((t) => {
    const n = FILE_NOTES[t.name];
    return `  ${t.name}.csv  (${counts.get(t.name) ?? 0})  ${n?.th ?? ""} / ${n?.en ?? ""}`;
  }).join("\r\n");
  const lines = [
    "Fat Cat Fit - ส่งออกข้อมูลของฉัน / My data export",
    `เวลาส่งออก (UTC) / Exported at (UTC): ${now.toISOString()}`,
    `รุ่นแอป / App version: ${pkg.version}`,
    "",
    "ไฟล์ในชุดนี้ (จำนวนแถว) / Files in this archive (rows):",
    list,
    "",
    "== ภาษาไทย ==",
    "- ทุกไฟล์เป็น CSV แบบ UTF-8 มี BOM จบบรรทัดด้วย CRLF เปิดใน Excel/Numbers/Google Sheets ได้ ถ้าตัวอักษรเพี้ยนให้นำเข้าแบบ UTF-8",
    "- หัวคอลัมน์ใช้ชื่อคอลัมน์ภาษาอังกฤษแบบเดียวกับในฐานข้อมูล ไม่เปลี่ยนตามภาษาแอป",
    "- หน่วยมาตรฐานที่เก็บ: น้ำหนักเป็น kg (*_kg) ระยะเป็นเมตร (*_m, *_m ของสัดส่วนร่างกายด้วย) ความเร็วเป็นเมตร/วินาที (*_mps) เวลาเป็นวินาที (*_s)",
    "  ค่าที่คุณพิมพ์จริงอยู่ในคอลัมน์ *_input คู่กับหน่วยในคอลัมน์ *_unit",
    "- เวลาแบบ instant (*_at) เป็น UTC รูปแบบ ISO 8601 (YYYY-MM-DDTHH:mm:ss.sssZ) ส่วนวันที่ท้องถิ่นดูที่คอลัมน์ local_date และ time_zone",
    "- ท่าที่ทำข้างละ (is_unilateral) เก็บค่าต่อข้าง ไม่คูณ 2",
    "- ข้อความที่ขึ้นต้นด้วย = + - @ จะมีเครื่องหมาย ' นำหน้า เพื่อกัน Excel ตีเป็นสูตร (ลบ ' ออกได้ถ้าต้องการค่าเดิม)",
    "- รายการหลายค่า (เช่น goals, search_terms, primary_muscles) คั่นด้วย |  ค่าว่าง = ไม่มีข้อมูล",
    "- ไม่ส่งแถวที่ลบแล้ว ยกเว้นสถานที่/ท่าของคุณที่ประวัติยังอ้างถึง (มีคอลัมน์ deleted_at)",
    "- set_record.csv มีคอลัมน์ช่วยอ่านท้ายไฟล์: session_id, local_date, exercise_id, exercise_name",
    "- ไม่ส่งข้อมูลการเข้าสู่ระบบที่เป็นความลับ (token รหัสผ่าน IP อุปกรณ์) และตารางภายในของระบบ",
    "- ข้อมูลทุกไฟล์อ่านจากฐานข้อมูล ณ เวลาเดียวกัน (snapshot เดียว)",
    "",
    "== English ==",
    "- Every file is UTF-8 CSV with a BOM and CRLF line endings; it opens in Excel/Numbers/Google Sheets. If characters look wrong, import as UTF-8.",
    "- Column headers are the English database column names and do not change with the app language.",
    "- Stored standard units: weight in kg (*_kg), distance in metres (*_m, including body measurements), speed in metres/second (*_mps), time in seconds (*_s).",
    "  What you typed is in the *_input column with its unit in *_unit.",
    "- Instants (*_at) are UTC in ISO 8601 (YYYY-MM-DDTHH:mm:ss.sssZ); the local calendar day is in local_date with time_zone.",
    "- Unilateral exercises (is_unilateral) store the per-side value; it is not doubled.",
    "- Text starting with = + - @ is prefixed with ' so spreadsheets do not treat it as a formula (remove the ' if you need the original).",
    "- Multi-value fields (goals, search_terms, primary_muscles ...) are separated by |. Empty = no data.",
    "- Deleted rows are not exported, except your places/exercises still referenced by your history (they carry a deleted_at column).",
    "- set_record.csv has helper columns at the end: session_id, local_date, exercise_id, exercise_name.",
    "- Secret sign-in data (tokens, passwords, IP, devices) and internal system tables are not exported.",
    "- All files are read from the database at the same moment (one snapshot).",
    "",
  ];
  return CSV_BOM + lines.join("\r\n");
}

// ---------- stream ----------

class ExportCancelled extends Error {}

const enc = new TextEncoder();

/** แปลงแถวจากฐานข้อมูลเป็นค่า CSV ตามหัวคอลัมน์ (ชื่อคอลัมน์ฐานข้อมูล → property ของ drizzle) */
function rowValues(spec: TableSpec, keyByName: ReadonlyMap<string, string>, row: Row): CsvValue[] {
  const out: CsvValue[] = [];
  for (const name of spec.columns) {
    const raw = row[keyByName.get(name) ?? name];
    out.push((spec.transform?.[name]?.(raw) ?? (raw as CsvValue)) as CsvValue);
  }
  for (const name of spec.extra ?? []) out.push(row[name] as CsvValue);
  return out;
}

export type ExportStats = { bytes: number; ms: number; rows: number };

/**
 * ZIP แบบ stream · ผู้อ่านช้า = หยุดอ่านฐานข้อมูล (backpressure) · ผู้อ่านยกเลิก = rollback แล้วหยุด
 * ถ้าล้มกลางทาง stream error (ZIP ไม่สมบูรณ์ เปิดไม่ได้ → ผู้ใช้กดใหม่) · onDone รับเฉพาะเวลา/ขนาดรวม (ห้ามส่งข้อมูลระบุตัวผู้ใช้ลงล็อก)
 */
export function createExportStream(
  db: AppDb,
  userId: string,
  now: Date,
  opts: { batchRows?: number; stallMs?: number; onDone?: (s: ExportStats) => void } = {},
): ReadableStream<Uint8Array> {
  const batch = opts.batchRows ?? EXPORT_BATCH_ROWS;
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let wake: (() => void) | null = null;
  let cancelled = false;
  let bytes = 0;
  let totalRows = 0;
  const t0 = Date.now();

  // ผู้อ่านหยุดอ่านเกิน EXPORT_STALL_MS (แต่ไม่ยกเลิก) → ปล่อย transaction/connection แล้ว error (กันค้างจนหมด pool)
  const waitDemand = async () => {
    while (!cancelled && (controller.desiredSize ?? 1) <= 0) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stalled = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("export stalled")), opts.stallMs ?? EXPORT_STALL_MS);
      });
      try {
        await Promise.race([new Promise<void>((r) => (wake = r)), stalled]);
      } finally {
        clearTimeout(timer);
      }
    }
    if (cancelled) throw new ExportCancelled();
  };

  const run = async () => {
    await db.transaction(
      async (tx) => {
        const zip = new Zip((err, chunk) => {
          if (err) {
            controller.error(err);
            return;
          }
          if (cancelled) return;
          bytes += chunk.length;
          controller.enqueue(chunk);
        });
        const counts = new Map<string, number>();

        for (const spec of EXPORT_TABLES) {
          const keyByName = new Map(Object.entries(colsOf(spec.table)).map(([key, c]) => [c.name, key]));
          const file = new ZipDeflate(`${spec.name}.csv`, { level: 6 });
          file.mtime = now;
          zip.add(file);
          file.push(enc.encode(CSV_BOM + csvRow([...spec.columns, ...(spec.extra ?? [])])), false);
          let after: string | null = null;
          let n = 0;
          for (;;) {
            const rows = await spec.fetch(tx as unknown as AppDb, userId, after, batch);
            if (rows.length > 0) {
              file.push(enc.encode(rows.map((r) => csvRow(rowValues(spec, keyByName, r))).join("")), false);
              n += rows.length;
              after = (rows[rows.length - 1].id as string | undefined) ?? null;
            }
            await waitDemand();
            if (spec.single || rows.length < batch || after === null) break;
          }
          file.push(new Uint8Array(0), true);
          counts.set(spec.name, n);
          totalRows += n;
        }

        const readme = new ZipDeflate("README.txt", { level: 6 });
        readme.mtime = now;
        zip.add(readme);
        readme.push(enc.encode(buildReadme(now, counts)), true);
        zip.end();
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
  };

  return new ReadableStream<Uint8Array>(
    {
      start(c) {
        controller = c;
        run().then(
          () => {
            if (!cancelled) {
              c.close();
              opts.onDone?.({ bytes, ms: Date.now() - t0, rows: totalRows });
            }
          },
          (e: unknown) => {
            if (!(e instanceof ExportCancelled) && !cancelled) c.error(e);
          },
        );
      },
      pull() {
        wake?.();
        wake = null;
      },
      cancel() {
        cancelled = true;
        wake?.();
        wake = null;
      },
    },
    new CountQueuingStrategy({ highWaterMark: 4 }),
  );
}

/** ตารางใน schema ที่ผู้ขอส่งออกเป็นเจ้าของ (ใช้ในเกตเทสต์) */
export const exportTableNames = (): string[] => EXPORT_TABLES.map((t) => getTableConfig(t.table).name);
