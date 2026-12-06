import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { BODY_RANGES, BODY_SITES, LENGTH_UNITS } from "../../lib/data/shared/body";
import { CATEGORIES, DEFAULT_UNITS, EQUIPMENT, LOAD_MODES, MOVEMENT_PATTERNS, TRACK_TYPES, sqlList } from "../../lib/data/shared/exercise-meta";
import { TEMPLATE_LIMITS } from "../../lib/data/shared/template";
import { user } from "./auth";

// ตารางของแอปใน R1 (ADR 0003 ข้อ 3) — กติกา ADR 0001: id เป็น uuid สร้างในโค้ด · เวลาเป็น timestamptz(3) ·
// enum เป็น text + CHECK · ไม่มี default ที่เป็นฟังก์ชันฝั่ง DB
// ทุกตารางที่มี user_id ถูกลบเมื่อลบ user (ON DELETE CASCADE) — เกตเทสต์ลบบัญชีวนตารางเหล่านี้อัตโนมัติ

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const num = (v: number) => sql.raw(String(v));

/** ตัวนับของ rate limit ที่ Better Auth ทำให้ไม่ได้ (ADR 0002 ข้อ 3) — key เป็น hash ไม่เก็บอีเมล/IP ดิบ */
export const authThrottle = pgTable(
  "auth_throttle",
  {
    key: text("key").primaryKey(),
    windowStartedAt: instant("window_started_at").notNull(),
    count: integer("count").notNull(),
    expiresAt: instant("expires_at").notNull(),
  },
  (t) => [index("auth_throttle_expires_at_idx").on(t.expiresAt), check("auth_throttle_count_check", sql`${t.count} >= 0`)],
);

export const consentRecord = pgTable(
  "consent_record",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    noticeVersion: text("notice_version").notNull(),
    acceptedAt: instant("accepted_at").notNull(),
    locale: text("locale").notNull(),
  },
  (t) => [
    // บันทึกซ้ำเวอร์ชันเดิมไม่เกิดแถวใหม่ (upsert)
    unique("consent_record_user_version_unique").on(t.userId, t.noticeVersion),
    check("consent_record_locale_check", sql`${t.locale} IN ('th', 'en')`),
  ],
);

export const profile = pgTable(
  "profile",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // ภาษาของอีเมล OTP ครั้งถัดไป (boss D2) — ภาษาของแอปยังผูกกับเบราว์เซอร์
    locale: text("locale").notNull(),
    weightUnit: text("weight_unit").notNull(),
    lengthUnit: text("length_unit").notNull(),
    distanceUnit: text("distance_unit").notNull(),
    theme: text("theme").notNull().default("system"),
    restSeconds: integer("rest_seconds").notNull().default(90),
    birthYear: integer("birth_year").notNull(),
    heightM: doublePrecision("height_m").notNull(),
    heightInput: doublePrecision("height_input").notNull(),
    heightUnit: text("height_unit").notNull(),
    // JSON array ของคีย์เป้าหมาย เก็บเป็น text (ADR 0003: ข้อยกเว้นเดียวของ JSON) · parse ด้วย zod
    goals: text("goals").notNull(),
    experience: text("experience"),
    onboardedAt: instant("onboarded_at").notNull(),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    clientUpdatedAt: instant("client_updated_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId], name: "profile_pkey" }),
    check("profile_locale_check", sql`${t.locale} IN ('th', 'en')`),
    check("profile_weight_unit_check", sql`${t.weightUnit} IN ('kg', 'lb')`),
    check("profile_length_unit_check", sql`${t.lengthUnit} IN ('cm', 'in')`),
    check("profile_distance_unit_check", sql`${t.distanceUnit} IN ('km', 'mi')`),
    check("profile_height_unit_check", sql`${t.heightUnit} IN ('cm', 'in')`),
    check("profile_theme_check", sql`${t.theme} IN ('system', 'light', 'dark')`),
    check("profile_experience_check", sql`${t.experience} IS NULL OR ${t.experience} IN ('new', 'some', 'regular')`),
    check("profile_rest_seconds_check", sql`${t.restSeconds} >= 0`),
  ],
);

export const place = pgTable(
  "place",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // CR3: ลิงก์ Google Maps (ตรวจ host ที่แอป/เซิร์ฟเวอร์) · null = ไม่ได้ใส่
    mapUrl: text("map_url"),
    lastUsedAt: instant("last_used_at"),
    archivedAt: instant("archived_at"),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    clientUpdatedAt: instant("client_updated_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (t) => [
    // ให้ลูก (workout_session ใน R3) ผูก composite FK (place_id, user_id) ได้
    unique("place_id_user_id_unique").on(t.id, t.userId),
    index("place_user_id_updated_at_idx").on(t.userId, t.updatedAt),
    check("place_map_url_check", sql`${t.mapUrl} IS NULL OR char_length(${t.mapUrl}) BETWEEN 1 AND 500`),
  ],
);

export const bodyEntry = pgTable(
  "body_entry",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    measuredAt: instant("measured_at").notNull(),
    localDate: date("local_date", { mode: "string" }).notNull(),
    weightKg: doublePrecision("weight_kg").notNull(),
    weightInput: doublePrecision("weight_input").notNull(),
    weightUnit: text("weight_unit").notNull(),
    // R4 (migration 0008): ไขมัน % และมวลกล้ามเนื้อ (ใช้ weight_unit ร่วมกับน้ำหนัก)
    bodyFatPct: doublePrecision("body_fat_pct"),
    muscleKg: doublePrecision("muscle_kg"),
    muscleInput: doublePrecision("muscle_input"),
    // R4.1 (migration 0009): Abdo Fat / Visceral Fat Level — ตัวเลขไม่มีหน่วย 1–59
    visceralFat: doublePrecision("visceral_fat"),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    clientUpdatedAt: instant("client_updated_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (t) => [
    unique("body_entry_id_user_id_unique").on(t.id, t.userId),
    index("body_entry_user_id_updated_at_idx").on(t.userId, t.updatedAt),
    index("body_entry_user_id_local_date_idx").on(t.userId, t.localDate),
    check("body_entry_weight_unit_check", sql`${t.weightUnit} IN ('kg', 'lb')`),
    check(
      "body_entry_weight_range_check",
      sql`(${t.weightUnit} = 'kg' AND ${t.weightInput} BETWEEN ${num(BODY_RANGES.weight.kg.min)} AND ${num(BODY_RANGES.weight.kg.max)}) OR (${t.weightUnit} = 'lb' AND ${t.weightInput} BETWEEN ${num(BODY_RANGES.weight.lb.min)} AND ${num(BODY_RANGES.weight.lb.max)})`,
    ),
    check(
      "body_entry_body_fat_pct_check",
      sql`${t.bodyFatPct} IS NULL OR ${t.bodyFatPct} BETWEEN ${num(BODY_RANGES.bodyFatPct.min)} AND ${num(BODY_RANGES.bodyFatPct.max)}`,
    ),
    check(
      "body_entry_muscle_pair_check",
      sql`(${t.muscleKg} IS NULL AND ${t.muscleInput} IS NULL) OR (${t.muscleKg} IS NOT NULL AND ${t.muscleInput} IS NOT NULL)`,
    ),
    check(
      "body_entry_muscle_range_check",
      sql`${t.muscleInput} IS NULL OR (${t.weightUnit} = 'kg' AND ${t.muscleInput} BETWEEN ${num(BODY_RANGES.muscle.kg.min)} AND ${num(BODY_RANGES.muscle.kg.max)}) OR (${t.weightUnit} = 'lb' AND ${t.muscleInput} BETWEEN ${num(BODY_RANGES.muscle.lb.min)} AND ${num(BODY_RANGES.muscle.lb.max)})`,
    ),
    check("body_entry_local_date_check", sql`${t.localDate} >= '${sql.raw(BODY_RANGES.localDateMin)}'`),
    check(
      "body_entry_visceral_fat_check",
      sql`${t.visceralFat} IS NULL OR ${t.visceralFat} BETWEEN ${num(BODY_RANGES.visceralFat.min)} AND ${num(BODY_RANGES.visceralFat.max)}`,
    ),
  ],
);

// ---------------- R4: สัดส่วนร่างกาย (ADR 0003 ข้อ 3.4 · migration 0008) ----------------
export const bodyMeasurement = pgTable(
  "body_measurement",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // เปลี่ยนไม่ได้หลัง insert · composite FK → body_entry
    bodyEntryId: uuid("body_entry_id").notNull(),
    // เปลี่ยนไม่ได้หลัง insert
    site: text("site").notNull(),
    valueM: doublePrecision("value_m").notNull(),
    valueInput: doublePrecision("value_input").notNull(),
    valueUnit: text("value_unit").notNull(),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    clientUpdatedAt: instant("client_updated_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (t) => [
    foreignKey({
      columns: [t.bodyEntryId, t.userId],
      foreignColumns: [bodyEntry.id, bodyEntry.userId],
      name: "body_measurement_body_entry_user_fk",
    }).onDelete("cascade"),
    // 1 แถวที่ใช้งานต่อ (body_entry, site) — tombstone ไม่ขวางการสร้างแถวใหม่
    uniqueIndex("body_measurement_entry_site_active_idx").on(t.bodyEntryId, t.site).where(sql`${t.deletedAt} IS NULL`),
    index("body_measurement_user_id_updated_at_idx").on(t.userId, t.updatedAt),
    index("body_measurement_body_entry_id_idx").on(t.bodyEntryId),
    check("body_measurement_site_check", sql`${t.site} IN (${sql.raw(sqlList(BODY_SITES))})`),
    check("body_measurement_value_unit_check", sql`${t.valueUnit} IN (${sql.raw(sqlList(LENGTH_UNITS))})`),
    check(
      "body_measurement_value_range_check",
      sql`(${t.valueUnit} = 'cm' AND ${t.valueInput} BETWEEN ${num(BODY_RANGES.measurement.cm.min)} AND ${num(BODY_RANGES.measurement.cm.max)}) OR (${t.valueUnit} = 'in' AND ${t.valueInput} BETWEEN ${num(BODY_RANGES.measurement.in.min)} AND ${num(BODY_RANGES.measurement.in.max)})`,
    ),
  ],
);


// ท่าออกกำลังกาย (R2 · ADR 0003 ข้อ 2–3 · contract R2) — owner_user_id null = คลังกลาง (อ่านได้ทุกคน เขียนผ่านสคริปต์ seed เท่านั้น)
// ท่าของฉัน = owner_user_id ของผู้ใช้ · ลบบัญชีแล้วหายด้วย cascade · คลังกลางไม่เคยลบ (เลิกใช้ = archived_at)
export const exercise = pgTable(
  "exercise",
  {
    id: uuid("id").primaryKey(),
    ownerUserId: uuid("owner_user_id").references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    nameTh: text("name_th"),
    // คำค้นสะกดอื่น คั่นด้วย | (ไม่ใช้ JSON)
    searchTerms: text("search_terms"),
    trackType: text("track_type").notNull(),
    loadMode: text("load_mode").notNull(),
    isUnilateral: boolean("is_unilateral").notNull(),
    category: text("category").notNull(),
    equipment: text("equipment"),
    // CR5: รูปแบบการเคลื่อนไหว + กล้ามเนื้อหลัก/รอง (คั่นด้วย | ไม่ใช้ JSON) + ความนิยม + หน่วยแนะนำ + ท่าต้นแบบ (Duplicate/Variant)
    movementPattern: text("movement_pattern"),
    primaryMuscles: text("primary_muscles"),
    secondaryMuscles: text("secondary_muscles"),
    popularityRank: integer("popularity_rank").notNull().default(50),
    defaultUnit: text("default_unit"),
    parentExerciseId: uuid("parent_exercise_id"),
    sourceDataset: text("source_dataset"),
    sourceRef: text("source_ref"),
    license: text("license"),
    attribution: text("attribution"),
    met: doublePrecision("met"),
    archivedAt: instant("archived_at"),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    clientUpdatedAt: instant("client_updated_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (t) => [
    foreignKey({
      columns: [t.parentExerciseId],
      foreignColumns: [t.id],
      name: "exercise_parent_exercise_id_fk",
    }).onDelete("set null"),
    index("exercise_owner_user_id_updated_at_idx").on(t.ownerUserId, t.updatedAt),
    index("exercise_movement_pattern_idx").on(t.movementPattern),
    check("exercise_name_check", sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check("exercise_name_th_check", sql`${t.nameTh} IS NULL OR char_length(${t.nameTh}) BETWEEN 1 AND 80`),
    check("exercise_track_type_check", sql`${t.trackType} IN (${sql.raw(sqlList(TRACK_TYPES))})`),
    check("exercise_load_mode_check", sql`${t.loadMode} IN (${sql.raw(sqlList(LOAD_MODES))})`),
    check("exercise_load_mode_track_check", sql`${t.loadMode} = 'external' OR ${t.trackType} = 'weight_reps'`),
    check("exercise_category_check", sql`${t.category} IN (${sql.raw(sqlList(CATEGORIES))})`),
    check("exercise_equipment_check", sql`${t.equipment} IS NULL OR ${t.equipment} IN (${sql.raw(sqlList(EQUIPMENT))})`),
    check(
      "exercise_movement_pattern_check",
      sql`${t.movementPattern} IS NULL OR ${t.movementPattern} IN (${sql.raw(sqlList(MOVEMENT_PATTERNS))})`,
    ),
    check("exercise_popularity_rank_check", sql`${t.popularityRank} BETWEEN 0 AND 100`),
    check("exercise_default_unit_check", sql`${t.defaultUnit} IS NULL OR ${t.defaultUnit} IN (${sql.raw(sqlList(DEFAULT_UNITS))})`),
    // คลังกลางต้องมีชื่อไทยและเครดิตครบทุกแถว · ท่าของฉันห้ามมีช่องที่มา/MET (เซิร์ฟเวอร์ตั้งเอง = null) · คลังกลางไม่มี tombstone
    check(
      "exercise_catalog_fields_check",
      sql`${t.ownerUserId} IS NOT NULL OR (${t.nameTh} IS NOT NULL AND ${t.sourceDataset} IS NOT NULL AND ${t.sourceRef} IS NOT NULL AND ${t.license} IS NOT NULL AND ${t.attribution} IS NOT NULL AND ${t.deletedAt} IS NULL)`,
    ),
    check(
      "exercise_own_fields_check",
      sql`${t.ownerUserId} IS NULL OR (${t.sourceDataset} IS NULL AND ${t.sourceRef} IS NULL AND ${t.license} IS NULL AND ${t.attribution} IS NULL AND ${t.met} IS NULL)`,
    ),
  ],
);

// ---------------- R3a: เซสชันออกกำลังกาย (ADR 0003 ข้อ 3 · contract R3 "API & ชนิดข้อมูล") ----------------
// ช่วงค่าตรงกับ SET_RANGES (contract D4) · ช่องที่ต้องมี/ห้ามมีตาม track_type ตรวจที่เซิร์ฟเวอร์กับสำเนาใน session_exercise
// (CHECK ข้ามตารางไม่ได้) · แถวทั้งสามตารางมี user_id + composite FK → ฐานข้อมูลกันผูกลูกเข้ากับข้อมูลของคนอื่น

export const workoutSession = pgTable(
  "workout_session",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    placeId: uuid("place_id").notNull(),
    startedAt: instant("started_at").notNull(),
    // null = ยังเล่นอยู่
    endedAt: instant("ended_at"),
    // วันที่ท้องถิ่นตอนเริ่ม (ADR 0003 ข้อ 1) + time zone IANA
    localDate: date("local_date", { mode: "string" }).notNull(),
    timeZone: text("time_zone").notNull(),
    // R4: เทมเพลตต้นทาง (UUID v4 ของ :me ยอมรับแถวที่ tombstone · ไม่มี FK)
    templateId: uuid("template_id"),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    clientUpdatedAt: instant("client_updated_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (t) => [
    unique("workout_session_id_user_id_unique").on(t.id, t.userId),
    foreignKey({ columns: [t.placeId, t.userId], foreignColumns: [place.id, place.userId], name: "workout_session_place_user_fk" }),
    index("workout_session_user_id_updated_at_idx").on(t.userId, t.updatedAt),
    index("workout_session_user_id_local_date_idx").on(t.userId, t.localDate),
    index("workout_session_place_id_idx").on(t.placeId),
    // เซสชันที่เล่นอยู่ (bootstrap active_sessions)
    index("workout_session_user_id_active_idx").on(t.userId).where(sql`${t.endedAt} IS NULL AND ${t.deletedAt} IS NULL`),
    check("workout_session_time_zone_check", sql`char_length(${t.timeZone}) BETWEEN 1 AND 64`),
    check(
      "workout_session_span_check",
      sql`${t.endedAt} IS NULL OR (${t.endedAt} >= ${t.startedAt} AND ${t.endedAt} <= ${t.startedAt} + interval '24 hours')`,
    ),
  ],
);

export const sessionExercise = pgTable(
  "session_exercise",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    // เปลี่ยนไม่ได้ · อ้างท่าคลังหรือท่าของ user (NO ACTION — ท่าไม่ถูกลบจริงเมื่อมีประวัติ)
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercise.id),
    position: integer("position").notNull(),
    // สำเนา ณ ตอนบันทึก (เซิร์ฟเวอร์คัดลอกจากแถว exercise)
    exerciseName: text("exercise_name").notNull(),
    exerciseNameTh: text("exercise_name_th"),
    trackType: text("track_type").notNull(),
    loadMode: text("load_mode").notNull(),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    clientUpdatedAt: instant("client_updated_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (t) => [
    unique("session_exercise_id_user_id_unique").on(t.id, t.userId),
    foreignKey({
      columns: [t.sessionId, t.userId],
      foreignColumns: [workoutSession.id, workoutSession.userId],
      name: "session_exercise_session_user_fk",
    }).onDelete("cascade"),
    index("session_exercise_user_id_updated_at_idx").on(t.userId, t.updatedAt),
    index("session_exercise_user_id_exercise_id_idx").on(t.userId, t.exerciseId),
    index("session_exercise_session_id_idx").on(t.sessionId),
    check("session_exercise_position_check", sql`${t.position} BETWEEN 0 AND 1000`),
    check("session_exercise_name_check", sql`char_length(${t.exerciseName}) BETWEEN 1 AND 80`),
    check("session_exercise_name_th_check", sql`${t.exerciseNameTh} IS NULL OR char_length(${t.exerciseNameTh}) BETWEEN 1 AND 80`),
    check("session_exercise_track_type_check", sql`${t.trackType} IN (${sql.raw(sqlList(TRACK_TYPES))})`),
    check("session_exercise_load_mode_check", sql`${t.loadMode} IN (${sql.raw(sqlList(LOAD_MODES))})`),
    check("session_exercise_load_mode_track_check", sql`${t.loadMode} = 'external' OR ${t.trackType} = 'weight_reps'`),
  ],
);

export const setRecord = pgTable(
  "set_record",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sessionExerciseId: uuid("session_exercise_id").notNull(),
    position: integer("position").notNull(),
    setKind: text("set_kind").notNull(),
    // ส่งเฉพาะเซ็ตที่ติ๊กแล้ว
    completedAt: instant("completed_at").notNull(),
    weightKg: doublePrecision("weight_kg"),
    weightInput: doublePrecision("weight_input"),
    weightUnit: text("weight_unit"),
    reps: integer("reps"),
    durationS: integer("duration_s"),
    distanceM: doublePrecision("distance_m"),
    distanceInput: doublePrecision("distance_input"),
    distanceUnit: text("distance_unit"),
    speedMps: doublePrecision("speed_mps"),
    speedInput: doublePrecision("speed_input"),
    speedUnit: text("speed_unit"),
    inclinePct: doublePrecision("incline_pct"),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    clientUpdatedAt: instant("client_updated_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (t) => [
    foreignKey({
      columns: [t.sessionExerciseId, t.userId],
      foreignColumns: [sessionExercise.id, sessionExercise.userId],
      name: "set_record_session_exercise_user_fk",
    }).onDelete("cascade"),
    index("set_record_user_id_updated_at_idx").on(t.userId, t.updatedAt),
    index("set_record_session_exercise_id_position_idx").on(t.sessionExerciseId, t.position),
    // ค่าครั้งก่อน/สถิติ
    index("set_record_user_id_completed_at_idx").on(t.userId, t.completedAt),
    check("set_record_position_check", sql`${t.position} BETWEEN 0 AND 1000`),
    // CR6 (migration 0007): เพิ่ม drop / failure · ค่าเดียวกับ SET_KINDS ใน workout.ts
    check("set_record_set_kind_check", sql`${t.setKind} IN ('normal', 'warmup', 'drop', 'failure')`),
    // ค่า / หน่วย / ค่ามาตรฐาน ต้องมาครบชุดหรือว่างทั้งชุด
    check(
      "set_record_weight_set_check",
      sql`(${t.weightKg} IS NULL AND ${t.weightInput} IS NULL AND ${t.weightUnit} IS NULL) OR (${t.weightKg} IS NOT NULL AND ${t.weightInput} IS NOT NULL AND ${t.weightUnit} IS NOT NULL)`,
    ),
    check(
      "set_record_distance_set_check",
      sql`(${t.distanceM} IS NULL AND ${t.distanceInput} IS NULL AND ${t.distanceUnit} IS NULL) OR (${t.distanceM} IS NOT NULL AND ${t.distanceInput} IS NOT NULL AND ${t.distanceUnit} IS NOT NULL)`,
    ),
    check(
      "set_record_speed_set_check",
      sql`(${t.speedMps} IS NULL AND ${t.speedInput} IS NULL AND ${t.speedUnit} IS NULL) OR (${t.speedMps} IS NOT NULL AND ${t.speedInput} IS NOT NULL AND ${t.speedUnit} IS NOT NULL)`,
    ),
    // ช่วงค่า D4
    check(
      "set_record_weight_range_check",
      sql`${t.weightUnit} IS NULL OR (${t.weightUnit} = 'kg' AND ${t.weightInput} BETWEEN 0 AND 1000) OR (${t.weightUnit} = 'lb' AND ${t.weightInput} BETWEEN 0 AND 2200)`,
    ),
    check("set_record_reps_check", sql`${t.reps} IS NULL OR ${t.reps} BETWEEN 1 AND 1000`),
    check("set_record_duration_check", sql`${t.durationS} IS NULL OR ${t.durationS} BETWEEN 1 AND 86400`),
    check(
      "set_record_distance_range_check",
      sql`${t.distanceUnit} IS NULL OR (${t.distanceUnit} = 'km' AND ${t.distanceInput} BETWEEN 0.01 AND 1000) OR (${t.distanceUnit} = 'mi' AND ${t.distanceInput} BETWEEN 0.01 AND 620)`,
    ),
    check(
      "set_record_speed_range_check",
      sql`${t.speedUnit} IS NULL OR (${t.speedUnit} = 'kmh' AND ${t.speedInput} BETWEEN 0.1 AND 40) OR (${t.speedUnit} = 'mph' AND ${t.speedInput} BETWEEN 0.1 AND 25)`,
    ),
    check("set_record_incline_check", sql`${t.inclinePct} IS NULL OR ${t.inclinePct} BETWEEN 0 AND 40`),
  ],
);

// ---------------- CR6: ค่าตั้งต่อคนต่อท่า (ADR 0003 ข้อ 3.3 · contract CR6 D6 D7 D8) ----------------
// ท่าคลังเป็นแถวกลางที่ทุกคนใช้ร่วม จึงเก็บหน่วย/โน้ตของคนหนึ่งลง exercise ไม่ได้ · exercise_id ว่าเป็นท่าคลังหรือท่าของ me ตรวจในโค้ด

export const userExercisePref = pgTable(
  "user_exercise_pref",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // เปลี่ยนไม่ได้หลัง insert
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercise.id, { onDelete: "cascade" }),
    // null = ยังไม่เคยเลือก
    weightUnit: text("weight_unit"),
    // ข้อความที่ผู้ใช้พิมพ์ — ห้ามลงล็อก
    note: text("note"),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    clientUpdatedAt: instant("client_updated_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (t) => [
    unique("user_exercise_pref_id_user_id_unique").on(t.id, t.userId),
    // 1 แถวที่ใช้งานต่อ (ผู้ใช้, ท่า) — tombstone ไม่ขวางการสร้างแถวใหม่
    uniqueIndex("user_exercise_pref_user_exercise_active_idx").on(t.userId, t.exerciseId).where(sql`${t.deletedAt} IS NULL`),
    index("user_exercise_pref_user_id_updated_at_idx").on(t.userId, t.updatedAt),
    check("user_exercise_pref_weight_unit_check", sql`${t.weightUnit} IS NULL OR ${t.weightUnit} IN ('kg', 'lb')`),
    check("user_exercise_pref_note_check", sql`${t.note} IS NULL OR char_length(${t.note}) BETWEEN 1 AND 200`),
  ],
);

// ---------------- R4: เทมเพลตการฝึก (ADR 0003 ข้อ 3.4 · migration 0008) ----------------

export const workoutTemplate = pgTable(
  "workout_template",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    lastUsedAt: instant("last_used_at"),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    clientUpdatedAt: instant("client_updated_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (t) => [
    unique("workout_template_id_user_id_unique").on(t.id, t.userId),
    index("workout_template_user_id_updated_at_idx").on(t.userId, t.updatedAt),
    check("workout_template_name_check", sql`char_length(${t.name}) BETWEEN 1 AND ${num(TEMPLATE_LIMITS.nameMax)}`),
  ],
);

export const templateExercise = pgTable(
  "template_exercise",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // เปลี่ยนไม่ได้หลัง insert · composite FK → workout_template
    templateId: uuid("template_id").notNull(),
    // เปลี่ยนไม่ได้หลัง insert · อ้างท่าคลังหรือท่าของ user (NO ACTION — ท่าเป็น Soft Delete)
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercise.id),
    position: integer("position").notNull(),
    setCount: integer("set_count").notNull(),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    clientUpdatedAt: instant("client_updated_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (t) => [
    foreignKey({
      columns: [t.templateId, t.userId],
      foreignColumns: [workoutTemplate.id, workoutTemplate.userId],
      name: "template_exercise_template_user_fk",
    }).onDelete("cascade"),
    index("template_exercise_user_id_updated_at_idx").on(t.userId, t.updatedAt),
    index("template_exercise_template_id_idx").on(t.templateId),
    check("template_exercise_position_check", sql`${t.position} BETWEEN 0 AND ${num(TEMPLATE_LIMITS.positionMax)}`),
    check("template_exercise_set_count_check", sql`${t.setCount} BETWEEN ${num(TEMPLATE_LIMITS.setCountMin)} AND ${num(TEMPLATE_LIMITS.setCountMax)}`),
  ],
);
