import { describe, expect, it } from "vitest";
import { WORKOUT_LIMITS, workoutSessionDataSchema, setRecordDataSchema, sessionExerciseDataSchema, type WireSession } from "@/lib/data/shared/workout";
import type { WireTemplate } from "@/lib/data/shared/template";
import {
  addExercise,
  addSet,
  checkSet,
  discardSession,
  draftFromWire,
  dropRowsFromDraft,
  EMPTY_SET_VALUES,
  finishSession,
  newSessionDraft,
  parseDraft,
  removeExercise,
  resumeDecision,
  seedDraftFromSession,
  seedDraftFromTemplate,
  setStopwatch,
  swapExerciseInSession,
  uncheckSet,
  updateSet,
  uncheckedCount,
  type ActiveSessionDraft,
  type DraftSet,
} from "./session";

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const H = 60 * 60 * 1000;
const at = (iso: string) => Date.parse(iso);

function bench(d: ActiveSessionDraft, now: number) {
  let c = addExercise(d, { id: U(10), exercise_id: U(99), exercise_name: "Bench press", exercise_name_th: "เบนช์เพรส", track_type: "weight_reps", load_mode: "external" }, now);
  c = addSet(c.draft!, U(10), { id: U(20), values: { ...EMPTY_SET_VALUES, weight_input: 20, weight_unit: "kg", reps: 10 } }, now);
  return c.draft!;
}

describe("ร่างเซสชัน → คิว (ADR 0004 ข้อ 6)", () => {
  it("เพิ่มท่า/แถวแนะนำ ไม่ส่งอะไร · ✓ แรกส่ง session → session_exercise → set ตามลำดับ (ผ่าน zod)", () => {
    const now = at("2026-11-24T10:00:00Z");
    const d0 = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now, timeZone: "Asia/Bangkok" });
    const d1 = bench(d0, now);
    const c = checkSet(d1, U(10), U(20), now + 60_000);
    expect(c.writes.map((w) => `${w.entity}:${w.action}`)).toEqual(["workout_session:upsert", "session_exercise:upsert", "set_record:upsert"]);
    expect(c.writes.every((w) => w.create)).toBe(true);
    expect(workoutSessionDataSchema.safeParse(c.writes[0].data).success).toBe(true);
    expect(sessionExerciseDataSchema.safeParse(c.writes[1].data).success).toBe(true);
    expect(setRecordDataSchema.safeParse(c.writes[2].data).success).toBe(true);
    expect(c.writes[2].display).toMatchObject({ exercise_name: "Bench press", track_type: "weight_reps" });
    // เซ็ตที่สอง: ส่งแค่เซ็ต
    const d2 = addSet(c.draft!, U(10), { id: U(21), values: { ...EMPTY_SET_VALUES, weight_input: 20, weight_unit: "kg", reps: 8 } }, now).draft!;
    expect(checkSet(d2, U(10), U(21), now).writes.map((w) => w.entity)).toEqual(["set_record"]);
  });

  it("แก้ค่าเซ็ตที่ติ๊กแล้ว = upsert ทั้งแถว · ยังไม่ติ๊ก = ไม่ส่ง", () => {
    const now = 0;
    const d = bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now, timeZone: "UTC" }), now);
    expect(updateSet(d, U(10), U(20), { reps: 12 }, now).writes).toEqual([]);
    const c = checkSet(d, U(10), U(20), now);
    const u = updateSet(c.draft!, U(10), U(20), { reps: 12 }, now);
    expect(u.writes).toHaveLength(1);
    expect(u.writes[0].data).toMatchObject({ reps: 12, weight_input: 20, weight_unit: "kg", duration_s: null });
  });

  it("เอาติ๊กออก = delete เซ็ตนั้น · แถวกลับเป็นแนะนำด้วย id ใหม่", () => {
    const d = bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: 0, timeZone: "UTC" }), 0);
    const c = checkSet(d, U(10), U(20), 0);
    const u = uncheckSet(c.draft!, U(10), U(20), U(30), 0);
    expect(u.writes).toEqual([expect.objectContaining({ entity: "set_record", id: U(20), action: "delete" })]);
    expect(u.draft!.exercises[0].sets[0]).toMatchObject({ id: U(30), completed_at: null, queued: false });
  });

  it("จบโดยไม่มีเซ็ต = ทิ้งในเครื่อง ไม่ส่ง · ทิ้งเซสชันที่ยังไม่ส่ง = ไม่ส่ง", () => {
    const d = bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: 0, timeZone: "UTC" }), 0);
    expect(finishSession(d, 1000)).toEqual({ draft: null, writes: [] });
    expect(discardSession(d)).toEqual({ draft: null, writes: [] });
    const sent = checkSet(d, U(10), U(20), 0).draft!;
    expect(discardSession(sent).writes).toEqual([expect.objectContaining({ entity: "workout_session", action: "delete" })]);
  });

  it("จบ: ended_at ไม่เกิน started_at + 24 ชม. (ผ่าน CHECK)", () => {
    const now = at("2026-11-24T10:00:00Z");
    const d = checkSet(bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now, timeZone: "UTC" }), now), U(10), U(20), now).draft!;
    const w = finishSession(d, now + 30 * H).writes[0];
    expect(w.data!.ended_at).toBe("2026-11-25T10:00:00.000Z");
    expect(workoutSessionDataSchema.safeParse(w.data).success).toBe(true);
  });

  it("ลบท่าที่ส่งแล้ว = delete session_exercise (เซิร์ฟเวอร์ลบเซ็ตให้) · ยังไม่ส่ง = ไม่ส่ง", () => {
    const d = bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: 0, timeZone: "UTC" }), 0);
    expect(removeExercise(d, U(10), 0).writes).toEqual([]);
    const sent = checkSet(d, U(10), U(20), 0).draft!;
    expect(removeExercise(sent, U(10), 0).writes.map((w) => `${w.entity}:${w.action}`)).toEqual(["session_exercise:delete"]);
  });
});

describe("ข้ามเที่ยงคืน (เกณฑ์ 9 ส่วน unit · Asia/Bangkok)", () => {
  it("เริ่ม 23:50 · ✓ 00:20 · จบ 00:40 → local_date = วันที่เริ่ม ทุกครั้งที่ส่ง", () => {
    const start = at("2026-11-24T16:50:00Z"); // 23:50 เวลาไทย
    const d0 = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: start, timeZone: "Asia/Bangkok" });
    expect(d0.session.local_date).toBe("2026-11-24");
    const c = checkSet(bench(d0, start), U(10), U(20), start + 30 * 60_000);
    const f = finishSession(c.draft!, start + 50 * 60_000);
    for (const w of [c.writes[0], f.writes[0]]) {
      expect(w.data).toMatchObject({ local_date: "2026-11-24", time_zone: "Asia/Bangkok" });
      expect(workoutSessionDataSchema.safeParse(w.data).success).toBe(true);
    }
  });

  it("เปลี่ยน time zone ของเครื่องกลางเซสชันไม่เปลี่ยนวัน (ร่างเก็บค่าเดิม)", () => {
    const start = at("2026-11-24T16:50:00Z");
    const d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: start, timeZone: "Asia/Bangkok" });
    const c = checkSet(bench(d, start), U(10), U(20), start + 3 * H);
    expect(c.writes[0].data).toMatchObject({ local_date: "2026-11-24", time_zone: "Asia/Bangkok" });
  });
});

describe("กลับมาทำต่อ D5 (เกณฑ์ 13 ส่วน unit)", () => {
  const start = at("2026-11-24T10:00:00Z");
  const withSet = (setAt: number) => checkSet(bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: start, timeZone: "UTC" }), start), U(10), U(20), setAt).draft!;

  it("≤ 3 ชม. หลังเซ็ตสุดท้าย → resume", () => {
    expect(resumeDecision(withSet(start + H), start + 4 * H)).toEqual({ kind: "resume" });
  });

  it("> 3 ชม. → ask พร้อมเวลาเซ็ตสุดท้าย", () => {
    expect(resumeDecision(withSet(start + H), start + 4 * H + 1)).toEqual({ kind: "ask", endAt: start + H });
  });

  it("> 24 ชม. → auto_end ที่ min(เซ็ตสุดท้าย, started_at + 24 ชม.)", () => {
    expect(resumeDecision(withSet(start + H), start + 25 * H)).toEqual({ kind: "auto_end", endAt: start + H });
  });

  it("> 24 ชม. ไม่มีเซ็ต → auto_end endAt null (ทิ้งเงียบ)", () => {
    const d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: start, timeZone: "UTC" });
    expect(resumeDecision(d, start + 25 * H)).toEqual({ kind: "auto_end", endAt: null });
  });

  it("เซสชันค้างจากอีกเครื่อง → ร่างที่ถือว่าส่งแล้ว (✓ ต่อส่งแค่เซ็ต)", () => {
    const ws = {
      id: U(1),
      place_id: U(2),
      place_name: "ยิม",
      started_at: "2026-11-24T10:00:00.000Z",
      ended_at: null,
      local_date: "2026-11-24",
      time_zone: "UTC",
      template_id: null,
      created_at: "",
      updated_at: "",
      client_updated_at: "",
      exercises: [
        { id: U(10), session_id: U(1), exercise_id: U(99), position: 0, exercise_name: "Bench", exercise_name_th: null, track_type: "weight_reps", load_mode: "external", created_at: "", updated_at: "", client_updated_at: "", sets: [] },
      ],
    };
    const d = draftFromWire(ws as never, start);
    const c = addSet(d, U(10), { id: U(40), values: { ...EMPTY_SET_VALUES, weight_input: 30, weight_unit: "kg", reps: 5 } }, start).draft!;
    expect(checkSet(c, U(10), U(40), start).writes.map((w) => w.entity)).toEqual(["set_record"]);
  });
});

describe("อื่นๆ", () => {
  it("ทิ้งรายการที่ส่งไม่ผ่าน → เอาแถวออกจากร่าง · ทิ้งเซสชัน = ร่างหาย", () => {
    const d = checkSet(bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: 0, timeZone: "UTC" }), 0), U(10), U(20), 0).draft!;
    expect(dropRowsFromDraft(d, [{ entity: "set_record", id: U(20) }])!.exercises[0].sets).toEqual([]);
    expect(dropRowsFromDraft(d, [{ entity: "workout_session", id: U(1) }])).toBeNull();
  });

  it("parseDraft: รุ่นไม่รู้จัก/รูปเสีย = null · round-trip JSON ได้", () => {
    const d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: 0, timeZone: "UTC" });
    expect(parseDraft(JSON.parse(JSON.stringify(d)))).toEqual(d);
    expect(parseDraft({ v: 2 })).toBeNull();
    expect(parseDraft(null)).toBeNull();
  });

  it("CR5 D7: draftFromWire และ parseDraft คง exercise_deleted / place_deleted และอ่านร่าง v1 เดิมได้", () => {
    const now = at("2026-11-28T10:00:00Z");
    const ws = {
      id: U(1),
      place_id: U(2),
      place_name: "ยิมเก่า",
      place_deleted: true,
      started_at: "2026-11-28T10:00:00.000Z",
      ended_at: null,
      local_date: "2026-11-28",
      time_zone: "UTC",
      template_id: null,
      created_at: "",
      updated_at: "",
      client_updated_at: "",
      exercises: [
        {
          id: U(10),
          session_id: U(1),
          exercise_id: U(99),
          position: 0,
          exercise_name: "Deleted Custom",
          exercise_name_th: null,
          exercise_deleted: true,
          track_type: "weight_reps",
          load_mode: "external",
          created_at: "",
          updated_at: "",
          client_updated_at: "",
          sets: [],
        },
        {
          id: U(11),
          session_id: U(1),
          exercise_id: U(98),
          position: 1,
          exercise_name: "Bench",
          exercise_name_th: "เบนช์",
          exercise_deleted: false,
          track_type: "weight_reps",
          load_mode: "external",
          created_at: "",
          updated_at: "",
          client_updated_at: "",
          sets: [],
        },
      ],
    };
    const d = draftFromWire(ws as never, now);
    expect(d.session.place_deleted).toBe(true);
    expect(d.exercises[0].exercise_deleted).toBe(true);
    expect(d.exercises[1].exercise_deleted).toBe(false);
    const roundTripped = parseDraft(JSON.parse(JSON.stringify(d)));
    expect(roundTripped).toEqual(d);

    // ร่างเก่าหรือค่าที่ผิดชนิด: กรองออกอย่างปลอดภัย
    const malformed = JSON.parse(JSON.stringify(d));
    malformed.session.place_deleted = "yes";
    malformed.exercises[0].exercise_deleted = 1;
    const cleaned = parseDraft(malformed)!;
    expect(cleaned.session.place_deleted).toBeUndefined();
    expect(cleaned.exercises[0].exercise_deleted).toBeUndefined();
    expect(cleaned.exercises[1].exercise_deleted).toBe(false);
  });
});

describe("swapExerciseInSession (CR5 D6)", () => {
  const replacement = {
    id: U(200),
    name: "Hack Squat (Machine)",
    name_th: "แฮ็กสควอท (เครื่อง)",
    track_type: "weight_reps" as const,
    load_mode: "external" as const,
  };
  const firstSet: DraftSet = {
    ...EMPTY_SET_VALUES,
    id: U(300),
    position: 5,
    set_kind: "normal",
    weight_input: 60,
    weight_unit: "kg",
    reps: 10,
    completed_at: "2026-11-28T10:00:00.000Z", // ต้องถูกล้างเป็น null
    queued: true, // ต้องถูกล้างเป็น false
  };

  it("ไม่พบ targetRowId → คืน null", () => {
    const d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: 0, timeZone: "UTC" });
    expect(swapExerciseInSession(d, U(999), replacement, U(50), firstSet, 100)).toBeNull();
  });

  it("กรณี A (0 เซ็ตที่ติ๊ก): แทนที่ในตำแหน่งเดิมและ index เดิม · ล้าง stopwatch ของแถวเดิม · ไม่ส่งอะไรถ้ายังไม่เข้าคิว", () => {
    const d0 = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: 0, timeZone: "UTC" });
    let d = addExercise(d0, { id: U(10), exercise_id: U(90), exercise_name: "Squat (V-Squat Machine)", exercise_name_th: "วีสควอท", track_type: "weight_reps", load_mode: "external" }, 0).draft!;
    d = addSet(d, U(10), { id: U(20), values: { ...EMPTY_SET_VALUES, weight_input: 50, weight_unit: "kg", reps: 10 } }, 0).draft!;
    d = addExercise(d, { id: U(11), exercise_id: U(91), exercise_name: "Leg Curl", exercise_name_th: null, track_type: "weight_reps", load_mode: "external" }, 0).draft!;
    d = setStopwatch(d, { started_at: 10, stopped_at: null, exercise_row_id: U(10), set_id: U(20) }, 10).draft!;

    const res = swapExerciseInSession(d, U(10), replacement, U(50), firstSet, 500)!;
    expect(res).not.toBeNull();
    expect(res.replacedInPlace).toBe(true);
    expect(res.focusRowId).toBe(U(50));
    expect(res.change.writes).toEqual([]);
    expect(res.change.draft!.stopwatch).toBeNull();
    expect(res.change.draft!.updated_at).toBe(500);
    expect(res.change.draft!.exercises.map((e) => [e.id, e.position, e.exercise_id])).toEqual([
      [U(50), 0, U(200)],
      [U(11), 1, U(91)],
    ]);
    expect(res.change.draft!.exercises[0]).toMatchObject({
      exercise_name: "Hack Squat (Machine)",
      exercise_name_th: "แฮ็กสควอท (เครื่อง)",
      queued: false,
      sets: [{ id: U(300), position: 0, completed_at: null, queued: false, weight_input: 60, weight_unit: "kg", reps: 10 }],
    });
  });

  it("กรณี A (แถวเดิมเคยเข้าคิวแล้ว เช่นติ๊กแล้วเอาติ๊กออก): ส่ง delete session_exercise ของแถวเดิม และไม่ยุ่ง stopwatch ของแถวอื่น", () => {
    const d0 = bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: 0, timeZone: "UTC" }), 0);
    const checked = checkSet(d0, U(10), U(20), 100).draft!;
    const unchecked = uncheckSet(checked, U(10), U(20), U(25), 200).draft!;
    // stopwatch อยู่บนแถวอื่น
    const withSw = setStopwatch(unchecked, { started_at: 200, stopped_at: null, exercise_row_id: U(999), set_id: U(888) }, 200).draft!;

    const res = swapExerciseInSession(withSw, U(10), replacement, U(50), firstSet, 300)!;
    expect(res.replacedInPlace).toBe(true);
    expect(res.change.writes).toEqual([expect.objectContaining({ entity: "session_exercise", id: U(10), action: "delete", data: null })]);
    expect(res.change.draft!.stopwatch).toEqual(withSw.stopwatch);
    expect(res.change.draft!.exercises).toHaveLength(1);
    expect(res.change.draft!.exercises[0].id).toBe(U(50));
  });

  it("กรณี B (มีเซ็ตที่ติ๊ก ≥ 1): คงท่าเดิมและเซ็ตเดิมครบถ้วน · เพิ่มท่าทดแทนต่อท้ายด้วย position ถัดไป", () => {
    const d0 = bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: 0, timeZone: "UTC" }), 0);
    let d = checkSet(d0, U(10), U(20), 100).draft!;
    d = addExercise(d, { id: U(11), exercise_id: U(91), exercise_name: "Leg Curl", exercise_name_th: null, track_type: "weight_reps", load_mode: "external" }, 100).draft!;
    d = setStopwatch(d, { started_at: 100, stopped_at: null, exercise_row_id: U(10), set_id: U(20) }, 100).draft!;

    const res = swapExerciseInSession(d, U(10), replacement, U(50), firstSet, 400)!;
    expect(res).not.toBeNull();
    expect(res.replacedInPlace).toBe(false);
    expect(res.focusRowId).toBe(U(50));
    expect(res.change.writes).toEqual([]);
    expect(res.change.draft!.stopwatch).toEqual(d.stopwatch);
    expect(res.change.draft!.exercises).toHaveLength(3);
    // ท่าเดิมอยู่ครบไม่โดนแก้
    expect(res.change.draft!.exercises[0]).toEqual(d.exercises[0]);
    expect(res.change.draft!.exercises[1]).toEqual(d.exercises[1]);
    // ท่าทดแทนต่อท้ายด้วย position = max(positions) + 1 = 2
    expect(res.change.draft!.exercises[2]).toMatchObject({
      id: U(50),
      exercise_id: U(200),
      position: 2,
      queued: false,
      sets: [{ id: U(300), position: 0, completed_at: null, queued: false }],
    });
  });

  it("กรณี B เมื่อครบเพดาน WORKOUT_LIMITS.exercisesPerSession → คืน null", () => {
    let d = bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: 0, timeZone: "UTC" }), 0);
    d = checkSet(d, U(10), U(20), 100).draft!;
    for (let i = 1; i < WORKOUT_LIMITS.exercisesPerSession; i++) {
      d = addExercise(
        d,
        { id: U(1000 + i), exercise_id: U(2000 + i), exercise_name: `Ex ${i}`, exercise_name_th: null, track_type: "reps_only", load_mode: "external" },
        100,
      ).draft!;
    }
    expect(d.exercises).toHaveLength(WORKOUT_LIMITS.exercisesPerSession);
    expect(swapExerciseInSession(d, U(10), replacement, U(50), firstSet, 200)).toBeNull();
  });
});

describe("CR6: ประเภทเซ็ต drop/failure + uncheckedCount", () => {
  const now = at("2026-11-29T10:00:00Z");

  it("addSet / updateSet / checkSet ส่ง set_kind drop และ failure ผ่าน zod · เปลี่ยนชนิดเซ็ตที่ติ๊กแล้ว = upsert ใหม่", () => {
    const d0 = bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now, timeZone: "Asia/Bangkok" }), now);
    const d1 = addSet(d0, U(10), { id: U(21), values: { ...EMPTY_SET_VALUES, weight_input: 15, weight_unit: "kg", reps: 12 }, set_kind: "drop" }, now).draft!;
    expect(d1.exercises[0].sets[1].set_kind).toBe("drop");
    const c = checkSet(d1, U(10), U(21), now + 1000);
    const w = c.writes.find((x) => x.entity === "set_record")!;
    expect(w.data).toMatchObject({ set_kind: "drop" });
    expect(setRecordDataSchema.safeParse(w.data).success).toBe(true);
    const u = updateSet(c.draft!, U(10), U(21), { set_kind: "failure" }, now + 2000);
    expect(u.writes).toHaveLength(1);
    expect(u.writes[0].data).toMatchObject({ set_kind: "failure" });
    expect(setRecordDataSchema.safeParse(u.writes[0].data).success).toBe(true);
    // แถวที่ยังไม่ติ๊ก เปลี่ยนชนิด = ร่างเท่านั้น ไม่ส่ง
    expect(updateSet(c.draft!, U(10), U(20), { set_kind: "warmup" }, now + 3000).writes).toEqual([]);
  });

  it("draftFromWire / parseDraft คง drop/failure", () => {
    const d0 = bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now, timeZone: "Asia/Bangkok" }), now);
    const d1 = updateSet(d0, U(10), U(20), { set_kind: "failure" }, now).draft!;
    expect(parseDraft(JSON.parse(JSON.stringify(d1)))!.exercises[0].sets[0].set_kind).toBe("failure");
  });

  it("uncheckedCount นับเซ็ตที่ยังไม่ติ๊กทุกท่า · finishSession ไม่ส่งเซ็ตเหล่านั้น (พฤติกรรมเดิม)", () => {
    let d = bench(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now, timeZone: "Asia/Bangkok" }), now);
    expect(uncheckedCount(d)).toBe(1);
    d = addSet(d, U(10), { id: U(21), values: EMPTY_SET_VALUES }, now).draft!;
    d = addExercise(d, { id: U(11), exercise_id: U(98), exercise_name: "Row", exercise_name_th: null, track_type: "weight_reps", load_mode: "external" }, now).draft!;
    d = addSet(d, U(11), { id: U(30), values: EMPTY_SET_VALUES, set_kind: "warmup" }, now).draft!;
    expect(uncheckedCount(d)).toBe(3);
    d = checkSet(d, U(10), U(20), now + 1000).draft!;
    expect(uncheckedCount(d)).toBe(2);
    const f = finishSession(d, now + 5000);
    expect(f.draft).toBeNull();
    expect(f.writes.map((x) => `${x.entity}:${x.action}`)).toEqual(["workout_session:upsert"]);
    expect(uncheckedCount(newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now }))).toBe(0);
  });
});

describe("R4: template_id + seedDraftFromTemplate + seedDraftFromSession", () => {
  const now = at("2026-12-02T09:00:00Z");

  it("template_id ส่งใน workout_session upsert ทั้ง checkSet และ finishSession · คงใน draftFromWire และ parseDraft", () => {
    const d0 = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now, timeZone: "Asia/Bangkok", templateId: U(77), templateName: "Push Day" });
    const d1 = bench(d0, now);
    const c = checkSet(d1, U(10), U(20), now + 1000);
    expect(c.writes[0].data).toMatchObject({ template_id: U(77) });
    expect(workoutSessionDataSchema.safeParse(c.writes[0].data).success).toBe(true);

    const f = finishSession(c.draft!, now + 5000);
    expect(f.writes[0].data).toMatchObject({ template_id: U(77) });
    expect(workoutSessionDataSchema.safeParse(f.writes[0].data).success).toBe(true);

    expect(parseDraft(JSON.parse(JSON.stringify(d0)))).toEqual(d0);
    const wire: WireSession = {
      id: U(1),
      place_id: U(2),
      place_name: "ยิม",
      started_at: "2026-12-02T09:00:00.000Z",
      ended_at: null,
      local_date: "2026-12-02",
      time_zone: "Asia/Bangkok",
      template_id: U(77),
      created_at: "",
      updated_at: "",
      client_updated_at: "",
      exercises: [],
    };
    expect(draftFromWire(wire, now).session.template_id).toBe(U(77));
  });

  it("seedDraftFromTemplate: ข้ามท่าที่ exercise_deleted=true (D3) · สร้าง set_count แถว normal ยังไม่ติ๊ก", () => {
    let seq = 100;
    const tpl: WireTemplate = {
      id: U(50),
      name: "Upper",
      last_used_at: null,
      created_at: "",
      updated_at: "",
      client_updated_at: "",
      exercises: [
        {
          id: U(51),
          template_id: U(50),
          exercise_id: U(90),
          position: 1,
          set_count: 3,
          exercise_name: "Row",
          exercise_name_th: "กรรเชียง",
          track_type: "weight_reps",
          load_mode: "external",
          is_unilateral: false,
          exercise_deleted: false,
          created_at: "",
          updated_at: "",
          client_updated_at: "",
        },
        {
          id: U(52),
          template_id: U(50),
          exercise_id: U(91),
          position: 0,
          set_count: 2,
          exercise_name: "Deleted Ex",
          exercise_name_th: null,
          track_type: "weight_reps",
          load_mode: "external",
          is_unilateral: false,
          exercise_deleted: true,
          created_at: "",
          updated_at: "",
          client_updated_at: "",
        },
      ],
    };

    const res = seedDraftFromTemplate({
      sessionId: U(1),
      placeId: U(2),
      placeName: "ยิม",
      template: tpl,
      now,
      timeZone: "UTC",
      newId: () => U(++seq),
    });
    expect(res.skippedDeletedCount).toBe(1);
    expect(res.draft.session.template_id).toBe(U(50));
    expect(res.draft.session.template_name).toBe("Upper");
    expect(res.draft.exercises).toHaveLength(1);
    expect(res.draft.exercises[0].exercise_id).toBe(U(90));
    expect(res.draft.exercises[0].position).toBe(0);
    expect(res.draft.exercises[0].sets).toHaveLength(3);
    expect(res.draft.exercises[0].sets.every((s) => s.set_kind === "normal" && s.completed_at === null && !s.queued)).toBe(true);
  });

  it("seedDraftFromSession (ทำซ้ำครั้งก่อน D4): template_id=null · ข้ามท่าที่ถูกลบ · คง set_kind W/normal/D/F ทุกแถวยังไม่ติ๊ก", () => {
    let seq = 200;
    const prev: WireSession = {
      id: U(10),
      place_id: U(2),
      place_name: "ยิม",
      started_at: "2026-12-01T09:00:00.000Z",
      ended_at: "2026-12-01T10:00:00.000Z",
      local_date: "2026-12-01",
      time_zone: "UTC",
      template_id: U(50),
      created_at: "",
      updated_at: "",
      client_updated_at: "",
      exercises: [
        {
          id: U(11),
          session_id: U(10),
          exercise_id: U(95),
          position: 0,
          exercise_name: "Deleted",
          exercise_name_th: null,
          exercise_deleted: true,
          track_type: "weight_reps",
          load_mode: "external",
          created_at: "",
          updated_at: "",
          client_updated_at: "",
          sets: [
            {
              id: U(12),
              session_exercise_id: U(11),
              position: 0,
              set_kind: "normal",
              completed_at: "2026-12-01T09:10:00.000Z",
              weight_kg: 40,
              weight_input: 40,
              weight_unit: "kg",
              reps: 10,
              duration_s: null,
              distance_m: null,
              distance_input: null,
              distance_unit: null,
              speed_mps: null,
              speed_input: null,
              speed_unit: null,
              incline_pct: null,
              created_at: "",
              updated_at: "",
              client_updated_at: "",
            },
          ],
        },
        {
          id: U(13),
          session_id: U(10),
          exercise_id: U(96),
          position: 1,
          exercise_name: "Bench",
          exercise_name_th: "เบนช์",
          exercise_deleted: false,
          track_type: "weight_reps",
          load_mode: "external",
          created_at: "",
          updated_at: "",
          client_updated_at: "",
          sets: (["warmup", "normal", "drop", "failure"] as const).map((kind, idx) => ({
            id: U(20 + idx),
            session_exercise_id: U(13),
            position: idx,
            set_kind: kind,
            completed_at: "2026-12-01T09:20:00.000Z",
            weight_kg: 60,
            weight_input: 60,
            weight_unit: "kg",
            reps: 8,
            duration_s: null,
            distance_m: null,
            distance_input: null,
            distance_unit: null,
            speed_mps: null,
            speed_input: null,
            speed_unit: null,
            incline_pct: null,
            created_at: "",
            updated_at: "",
            client_updated_at: "",
          })),
        },
      ],
    };

    const res = seedDraftFromSession({
      sessionId: U(1),
      placeId: U(2),
      placeName: "ยิม",
      source: prev,
      now,
      timeZone: "UTC",
      newId: () => U(++seq),
    });
    expect(res.skippedDeletedCount).toBe(1);
    expect(res.draft.session.template_id).toBeNull();
    expect(res.draft.exercises).toHaveLength(1);
    expect(res.draft.exercises[0].position).toBe(0);
    expect(res.draft.exercises[0].sets.map((s) => s.set_kind)).toEqual(["warmup", "normal", "drop", "failure"]);
    expect(res.draft.exercises[0].sets.every((s) => s.completed_at === null && !s.queued)).toBe(true);
  });
});
