import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, or } from "drizzle-orm";
import {
  bodyEntry,
  bodyMeasurement,
  exercise,
  place,
  profile,
  sessionExercise,
  setRecord,
  templateExercise,
  userExercisePref,
  workoutSession,
  workoutTemplate,
} from "@/db/schema";
import type { AppDb } from "@/db/types";
import { getCatalogVersion } from "@/lib/data/server/catalog";
import { buildWireBodyEntries, type BodyMeasurementRow } from "@/lib/data/server/wire-body";
import { buildWireSessions, pushToMap, setOrder, wireSet, type SessionExRow, type SessionRow, type SetRow } from "@/lib/data/server/wire-sessions";
import { isDefaultUnit, isMovementPattern, isMuscle, parsePipeList, type LoadMode, type TrackType } from "@/lib/data/shared/exercise-meta";
import type { BootstrapResponse, WireMyExercise, WirePlace, WireProfile } from "@/lib/data/shared/sync";
import type { WireTemplate, WireTemplateExercise } from "@/lib/data/shared/template";
import { isWorkingSet, type ExerciseSummary, type SetKind, type WireExercisePref } from "@/lib/data/shared/workout";
import { addSetToBests, emptyBests, type StatSet } from "@/lib/stats/bests";

// GET /api/bootstrap (ADR 0004 ข้อ 2 · R3a: + has_history / has_sessions / active_sessions / recent_sessions / exercise_summaries)
// ทุก query กรองด้วย userId ที่ได้จาก requireUser และ deleted_at IS NULL (รวมแถวที่เก็บเข้ากรุ ไม่รวมแถวที่ลบ)
// อ่านแต่ละตารางครั้งเดียวด้วย index (user_id) แล้วประกอบในหน่วยความจำ — ไม่ join หลายรอบ (เร็วทั้งบน Neon และ PGlite)

const iso = (d: Date) => d.toISOString();
const DAY_MS = 24 * 60 * 60 * 1000;
/** ประวัติใน snapshot: 60 วันตาม local_date (เผื่อเขตเวลาอีก 1 วัน) */
const RECENT_DAYS = 60;
const SUMMARY_DAYS = 90;

function parseGoals(text: string): string[] {
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

type Acc = {
  kind: { track_type: TrackType; load_mode: LoadMode };
  bests: ReturnType<typeof emptyBests>;
  seen: Set<string>;
  sessions90: Set<string>;
  lastAt: Date;
  lastSe: string;
};

export async function getBootstrap(db: AppDb, userId: string, now: Date): Promise<BootstrapResponse> {
  const cutoff = new Date(now.getTime() - (RECENT_DAYS + 1) * DAY_MS).toISOString().slice(0, 10);

  // อ่านข้อมูลของผู้ใช้ทีละตารางแบบ flat index scan (ไม่มี join ซ้ำซ้อน)
  const [[p], allPlaceRows, exRows, sessionRows, seRows, setRows, prefRows, templateRows, teRows, recentBodyInitial, catalogVersion] = await Promise.all([
    db.select().from(profile).where(eq(profile.userId, userId)).limit(1),
    db.select().from(place).where(eq(place.userId, userId)).orderBy(asc(place.createdAt), asc(place.id)),
    db.select().from(exercise).where(and(eq(exercise.ownerUserId, userId), isNull(exercise.deletedAt))).orderBy(asc(exercise.name), asc(exercise.id)),
    db.select().from(workoutSession).where(and(eq(workoutSession.userId, userId), isNull(workoutSession.deletedAt))).orderBy(asc(workoutSession.startedAt), asc(workoutSession.id)),
    db
      .select()
      .from(sessionExercise)
      .where(and(eq(sessionExercise.userId, userId), isNull(sessionExercise.deletedAt)))
      .orderBy(asc(sessionExercise.position), asc(sessionExercise.createdAt), asc(sessionExercise.id)),
    db.select().from(setRecord).where(and(eq(setRecord.userId, userId), isNull(setRecord.deletedAt))),
    db
      .select()
      .from(userExercisePref)
      .where(and(eq(userExercisePref.userId, userId), isNull(userExercisePref.deletedAt)))
      .orderBy(asc(userExercisePref.exerciseId)),
    db
      .select()
      .from(workoutTemplate)
      .where(and(eq(workoutTemplate.userId, userId), isNull(workoutTemplate.deletedAt)))
      .orderBy(asc(workoutTemplate.createdAt), asc(workoutTemplate.id)),
    db
      .select()
      .from(templateExercise)
      .where(and(eq(templateExercise.userId, userId), isNull(templateExercise.deletedAt)))
      .orderBy(asc(templateExercise.position), asc(templateExercise.createdAt), asc(templateExercise.id)),
    db
      .select()
      .from(bodyEntry)
      .where(and(eq(bodyEntry.userId, userId), isNull(bodyEntry.deletedAt), gte(bodyEntry.localDate, cutoff)))
      .orderBy(desc(bodyEntry.localDate), desc(bodyEntry.measuredAt), desc(bodyEntry.id)),
    getCatalogVersion(db),
  ]);

  // ถ้า 60 วันล่าสุดว่าง ให้ดึงแถวล่าสุด 1 แถว (สำหรับเติมค่าเริ่มต้นในฟอร์มร่างกาย)
  const bodyRows =
    recentBodyInitial.length > 0
      ? recentBodyInitial
      : await db
          .select()
          .from(bodyEntry)
          .where(and(eq(bodyEntry.userId, userId), isNull(bodyEntry.deletedAt)))
          .orderBy(desc(bodyEntry.localDate), desc(bodyEntry.measuredAt), desc(bodyEntry.id))
          .limit(1);

  const bodyMeasRows =
    bodyRows.length > 0
      ? await db
          .select()
          .from(bodyMeasurement)
          .where(
            and(
              eq(bodyMeasurement.userId, userId),
              isNull(bodyMeasurement.deletedAt),
              inArray(bodyMeasurement.bodyEntryId, bodyRows.map((r) => r.id)),
            ),
          )
          .orderBy(asc(bodyMeasurement.createdAt), asc(bodyMeasurement.id))
      : [];

  const placeRows = allPlaceRows.filter((r) => r.deletedAt === null);
  const placeNames = new Map(allPlaceRows.map((r) => [r.id, r.name]));
  const deletedPlaceIds = new Set(allPlaceRows.filter((r) => r.deletedAt !== null).map((r) => r.id));

  // แยก active / recent sessions และเก็บ map สำหรับอ้างอิง O(1)
  const hasSessions = new Set<string>();
  const sessionById = new Map<string, SessionRow>();
  const activeRows: SessionRow[] = [];
  const recentRows: SessionRow[] = [];
  const needChildSessions = new Set<string>();
  for (const s of sessionRows) {
    hasSessions.add(s.placeId);
    sessionById.set(s.id, s);
    if (s.endedAt === null) {
      activeRows.push(s);
      needChildSessions.add(s.id);
    } else if (s.localDate >= cutoff) {
      recentRows.push(s);
      needChildSessions.add(s.id);
    }
  }

  // จัดกลุ่ม session_exercise
  const seById = new Map<string, SessionExRow>();
  const seBySession = new Map<string, SessionExRow[]>();
  const referencedExIds = new Set<string>();
  for (const se of seRows) {
    seById.set(se.id, se);
    referencedExIds.add(se.exerciseId);
    if (needChildSessions.has(se.sessionId)) pushToMap(seBySession, se.sessionId, se);
  }
  for (const te of teRows) {
    referencedExIds.add(te.exerciseId);
  }

  // ดึง metadata + deletedAt ปัจจุบันของท่าที่อ้างถึง (ทั้งเซสชันและเทมเพลต รวมท่าคลังและท่าที่ถูกลบ) เฉพาะ id ที่ยังไม่มีใน exRows
  type ExMeta = {
    name: string;
    nameTh: string | null;
    trackType: string;
    loadMode: string;
    isUnilateral: boolean;
    deleted: boolean;
  };
  const curExBy = new Map<string, ExMeta>();
  for (const e of exRows) {
    curExBy.set(e.id, {
      name: e.name,
      nameTh: e.nameTh,
      trackType: e.trackType,
      loadMode: e.loadMode,
      isUnilateral: e.isUnilateral,
      deleted: false,
    });
  }
  const deletedExIds = new Set<string>();
  const missingExIds = [...referencedExIds].filter((id) => !curExBy.has(id));
  if (missingExIds.length > 0) {
    const extra = await db
      .select({
        id: exercise.id,
        name: exercise.name,
        nameTh: exercise.nameTh,
        trackType: exercise.trackType,
        loadMode: exercise.loadMode,
        isUnilateral: exercise.isUnilateral,
        deletedAt: exercise.deletedAt,
      })
      .from(exercise)
      .where(and(inArray(exercise.id, missingExIds), or(isNull(exercise.ownerUserId), eq(exercise.ownerUserId, userId))));
    for (const c of extra) {
      const deleted = c.deletedAt !== null;
      curExBy.set(c.id, {
        name: c.name,
        nameTh: c.nameTh,
        trackType: c.trackType,
        loadMode: c.loadMode,
        isUnilateral: c.isUnilateral,
        deleted,
      });
      if (deleted) deletedExIds.add(c.id);
    }
  }

  // วน set_record รอบเดียว: หา hasHistory, จัดกลุ่มเซ็ตของ active/recent, และสรุป exercise_summaries
  const since = now.getTime() - SUMMARY_DAYS * DAY_MS;
  const hasHistory = new Set<string>();
  const setsBySe = new Map<string, SetRow[]>();
  const acc = new Map<string, Acc>();

  for (const r of setRows) {
    const se = seById.get(r.sessionExerciseId);
    if (!se) continue;
    hasHistory.add(se.exerciseId);
    if (needChildSessions.has(se.sessionId)) pushToMap(setsBySe, r.sessionExerciseId, r);

    const ses = sessionById.get(se.sessionId);
    if (!ses || ses.endedAt === null) continue;
    const c = curExBy.get(se.exerciseId);
    if (!c || c.trackType !== se.trackType || c.loadMode !== se.loadMode) continue;

    let a = acc.get(se.exerciseId);
    if (!a) {
      a = {
        kind: { track_type: c.trackType as TrackType, load_mode: c.loadMode as LoadMode },
        bests: emptyBests(),
        seen: new Set(),
        sessions90: new Set(),
        lastAt: r.completedAt,
        lastSe: se.id,
      };
      acc.set(se.exerciseId, a);
    }
    if (ses.startedAt.getTime() >= since) a.sessions90.add(se.sessionId);
    // ท่าในเซสชันที่ทำล่าสุด = ที่มีเซ็ตติ๊กล่าสุด
    if (r.completedAt > a.lastAt || (r.completedAt.getTime() === a.lastAt.getTime() && se.id > a.lastSe)) {
      a.lastAt = r.completedAt;
      a.lastSe = se.id;
    }
    // ตัดค่าเซ็ตทำงาน (normal/drop/failure) ที่ซ้ำกันก่อนส่งเข้า addSetToBests (ผลเท่าเดิมทุกประการ แต่ลดการคำนวณ frontier มหาศาล)
    if (isWorkingSet(r.setKind as SetKind)) {
      const key = `${r.weightKg ?? ""}|${r.reps ?? ""}|${r.durationS ?? ""}|${r.distanceM ?? ""}|${r.inclinePct ?? ""}`;
      if (!a.seen.has(key)) {
        a.seen.add(key);
        a.bests = addSetToBests(a.kind, a.bests, {
          id: "",
          completed_at: "",
          position: 0,
          set_kind: r.setKind as SetKind,
          weight_kg: r.weightKg,
          reps: r.reps,
          duration_s: r.durationS,
          distance_m: r.distanceM,
          incline_pct: r.inclinePct,
        } satisfies StatSet);
      }
    }
  }

  // เก็บเซ็ตของ lastSe ที่ไม่ได้อยู่ใน active/recent (กรณีครั้งล่าสุดของท่านั้นเก่ากว่า 60 วัน)
  const lastSeSet = new Set<string>();
  for (const a of acc.values()) {
    if (!setsBySe.has(a.lastSe)) lastSeSet.add(a.lastSe);
  }
  if (lastSeSet.size > 0) {
    for (const r of setRows) {
      if (lastSeSet.has(r.sessionExerciseId)) pushToMap(setsBySe, r.sessionExerciseId, r);
    }
  }

  const wireProfile: WireProfile | null = p
    ? {
        locale: p.locale as "th" | "en",
        weight_unit: p.weightUnit,
        length_unit: p.lengthUnit,
        distance_unit: p.distanceUnit,
        theme: p.theme,
        rest_seconds: p.restSeconds,
        birth_year: p.birthYear,
        height_m: p.heightM,
        height_input: p.heightInput,
        height_unit: p.heightUnit,
        goals: parseGoals(p.goals),
        experience: p.experience,
        updated_at: iso(p.updatedAt),
        client_updated_at: iso(p.clientUpdatedAt),
      }
    : null;

  const places: WirePlace[] = placeRows.map((r) => ({
    id: r.id,
    name: r.name,
    map_url: r.mapUrl,
    has_sessions: hasSessions.has(r.id),
    last_used_at: r.lastUsedAt ? iso(r.lastUsedAt) : null,
    archived_at: r.archivedAt ? iso(r.archivedAt) : null,
    created_at: iso(r.createdAt),
    updated_at: iso(r.updatedAt),
    client_updated_at: iso(r.clientUpdatedAt),
  }));

  const myExercises: WireMyExercise[] = exRows.map((r) => ({
    id: r.id,
    owner_user_id: r.ownerUserId,
    name: r.name,
    name_th: r.nameTh,
    search_terms: r.searchTerms,
    track_type: r.trackType,
    load_mode: r.loadMode,
    is_unilateral: r.isUnilateral,
    category: r.category,
    equipment: r.equipment,
    movement_pattern: isMovementPattern(r.movementPattern) ? r.movementPattern : null,
    primary_muscles: parsePipeList(r.primaryMuscles).filter(isMuscle),
    secondary_muscles: parsePipeList(r.secondaryMuscles).filter(isMuscle),
    popularity_rank: r.popularityRank,
    default_unit: isDefaultUnit(r.defaultUnit) ? r.defaultUnit : null,
    parent_exercise_id: r.parentExerciseId,
    source_dataset: r.sourceDataset,
    source_ref: r.sourceRef,
    license: r.license,
    attribution: r.attribution,
    met: r.met,
    has_history: hasHistory.has(r.id),
    archived_at: r.archivedAt ? iso(r.archivedAt) : null,
    created_at: iso(r.createdAt),
    updated_at: iso(r.updatedAt),
    client_updated_at: iso(r.clientUpdatedAt),
  }));

  const exerciseSummaries: ExerciseSummary[] = [...acc.entries()]
    .map(([exerciseId, a]) => ({
      exercise_id: exerciseId,
      last_used_at: iso(a.lastAt),
      sessions_90d: a.sessions90.size,
      last_sets: (setsBySe.get(a.lastSe) ?? []).map(wireSet).sort(setOrder),
      bests: a.bests,
    }))
    .sort((x, y) => (x.exercise_id < y.exercise_id ? -1 : 1));

  // CR6: ค่าตั้งต่อท่า (รวมของท่าที่ถูก Soft Delete) · ไม่ส่ง deleted_at / client_updated_at
  const exercisePrefs: WireExercisePref[] = prefRows.map((r) => ({
    id: r.id,
    exercise_id: r.exerciseId,
    weight_unit: r.weightUnit as WireExercisePref["weight_unit"],
    note: r.note,
    updated_at: iso(r.updatedAt),
  }));

  // R4: เทมเพลตพร้อมท่า (และ metadata ท่า/สถานะ Soft Delete)
  const teByTemplate = new Map<string, WireTemplateExercise[]>();
  for (const r of teRows) {
    const meta = curExBy.get(r.exerciseId);
    pushToMap(teByTemplate, r.templateId, {
      id: r.id,
      template_id: r.templateId,
      exercise_id: r.exerciseId,
      position: r.position,
      set_count: r.setCount,
      exercise_name: meta?.name ?? "",
      exercise_name_th: meta?.nameTh ?? null,
      track_type: meta?.trackType ?? "weight_reps",
      load_mode: meta?.loadMode ?? "external",
      is_unilateral: meta?.isUnilateral ?? false,
      exercise_deleted: meta?.deleted ?? false,
      created_at: iso(r.createdAt),
      updated_at: iso(r.updatedAt),
      client_updated_at: iso(r.clientUpdatedAt),
    });
  }
  const templates: WireTemplate[] = templateRows.map((t) => ({
    id: t.id,
    name: t.name,
    last_used_at: t.lastUsedAt ? iso(t.lastUsedAt) : null,
    created_at: iso(t.createdAt),
    updated_at: iso(t.updatedAt),
    client_updated_at: iso(t.clientUpdatedAt),
    exercises: teByTemplate.get(t.id) ?? [],
  }));

  // R4: บันทึกร่างกาย 60 วันล่าสุด (หรือล่าสุด 1 แถวเมื่อว่าง) พร้อมสัดส่วน
  const measByEntry = new Map<string, BodyMeasurementRow[]>();
  for (const m of bodyMeasRows) pushToMap(measByEntry, m.bodyEntryId, m);
  const recentBodyEntries = buildWireBodyEntries(bodyRows, measByEntry);

  return {
    profile: wireProfile,
    places,
    my_exercises: myExercises,
    active_sessions: buildWireSessions(activeRows, seBySession, setsBySe, placeNames, deletedPlaceIds, deletedExIds),
    recent_sessions: buildWireSessions(recentRows, seBySession, setsBySe, placeNames, deletedPlaceIds, deletedExIds),
    exercise_summaries: exerciseSummaries,
    exercise_prefs: exercisePrefs,
    templates,
    recent_body_entries: recentBodyEntries,
    recent_since: cutoff,
    catalog_version: catalogVersion,
    server_time: iso(now),
  };
}
