import { z } from "zod";
import { stripControlChars } from "./exercise-meta";
import { isWorkingSet, serverManaged, UUID_ANY, UUID_V4, type SetKind } from "./workout";

// รูปแบบบนสาย + เพดาน + Routine Sync ของเทมเพลตการฝึก (R4 · ADR 0003 ข้อ 3.4 · R4_CONTRACT.md)

export const TEMPLATE_ENTITIES = ["workout_template", "template_exercise"] as const;
export type TemplateEntity = (typeof TEMPLATE_ENTITIES)[number];

/** เพดานและช่วงค่าของเทมเพลต (R4 D7 · ADR 0003 ข้อ 3.4) — ที่เดียว ใช้ร่วม zod / schema / UI */
export const TEMPLATE_LIMITS = {
  nameMax: 80,
  /** ไม่จำกัดจำนวนที่ใช้งานต่อคน · เพดานรวมกันสแปมนับแถวที่ลบแล้วด้วย */
  templatesTotal: 2000,
  exercisesPerTemplate: 40,
  templateExercisesTotal: 50_000,
  positionMax: 1000,
  setCountMin: 1,
  setCountMax: 100,
} as const;

const uuid4 = z.string().regex(UUID_V4);
const exerciseRef = z.string().regex(UUID_ANY);
const iso = z.iso.datetime();

// ---------------- zod (strictObject) ----------------

export const workoutTemplateDataSchema = z.strictObject({
  ...serverManaged,
  name: z
    .string()
    .transform(stripControlChars)
    .pipe(z.string().trim().min(1).max(TEMPLATE_LIMITS.nameMax)),
  last_used_at: iso.nullable().optional(),
});
export type WorkoutTemplateData = z.infer<typeof workoutTemplateDataSchema>;

export const templateExerciseDataSchema = z.strictObject({
  ...serverManaged,
  template_id: uuid4,
  exercise_id: exerciseRef,
  position: z.number().int().min(0).max(TEMPLATE_LIMITS.positionMax),
  set_count: z.number().int().min(TEMPLATE_LIMITS.setCountMin).max(TEMPLATE_LIMITS.setCountMax),
});
export type TemplateExerciseData = z.infer<typeof templateExerciseDataSchema>;

// ---------------- รูปแถวบนสาย (bootstrap) ----------------

export type WireTemplateExercise = {
  id: string;
  template_id: string;
  exercise_id: string;
  position: number;
  set_count: number;
  exercise_name: string;
  exercise_name_th: string | null;
  track_type: string;
  load_mode: string;
  is_unilateral: boolean;
  /** ท่าของฉันถูก Soft Delete ไปแล้ว (picker/start ข้าม · edit แสดงป้ายให้ลบ/เปลี่ยน) */
  exercise_deleted: boolean;
  created_at: string;
  updated_at: string;
  client_updated_at: string;
};

export type WireTemplate = {
  id: string;
  name: string;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
  client_updated_at: string;
  exercises: WireTemplateExercise[];
};

// ---------------- Post-Workout Routine Sync (R4 D2 · ADR 0004 ข้อ 4) ----------------

export type RoutineSessionExerciseInput = {
  exercise_id: string;
  position?: number;
  sets: readonly { set_kind: SetKind }[];
};

export type RoutineTemplateExerciseInput = {
  id: string;
  exercise_id: string;
  position?: number;
  set_count: number;
};

export type RoutineDesiredItem = {
  exercise_id: string;
  position: number;
  set_count: number;
};

export type RoutineUpsertOp = {
  id: string;
  exercise_id: string;
  position: number;
  set_count: number;
  reused: boolean;
};

export type RoutineSyncDiff = {
  /** ลำดับ exercise_id หรือจำนวนเซ็ตทำงานต่างจากเทมเพลตเดิมหรือไม่ */
  changed: boolean;
  /** เป้าหมายที่สรุปจากท่าที่ติ๊ก ≥ 1 เซ็ต (ตำแหน่ง 0..N-1) */
  desired: RoutineDesiredItem[];
  /** รายการที่ต้อง upsert เข้า template_exercise เมื่อเลือก "อัปเดตเทมเพลตเดิม" (คง UUID เดิมแบบ FIFO) */
  upserts: RoutineUpsertOp[];
  /** id ของ template_exercise เดิมที่ไม่ได้ใช้ต่อ ต้องลบแบบ Soft Delete */
  deletes: string[];
};

/**
 * นับจำนวนเซ็ตสำหรับ Routine Sync ตาม D2:
 * นับเฉพาะเซ็ตทำงาน (`set_kind !== 'warmup'`) และ fallback เป็นจำนวนเซ็ตทั้งหมดถ้ามีแต่วอร์มอัพ
 */
export function effectiveTemplateSetCount(sets: readonly { set_kind: SetKind }[]): number {
  if (sets.length === 0) return 0;
  const working = sets.filter((s) => isWorkingSet(s.set_kind)).length;
  const raw = working > 0 ? working : sets.length;
  return Math.min(TEMPLATE_LIMITS.setCountMax, Math.max(TEMPLATE_LIMITS.setCountMin, raw));
}

function sortByPosition<T extends { position?: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

/**
 * เทียบเซสชันที่จบแล้วกับเทมเพลตเดิม และวางแผน FIFO UUID-reuse สำหรับอัปเดต `template_exercise`
 * - คงลำดับตาม `position` (ข้ามท่าที่ไม่มีเซ็ตติ๊ก)
 * - การเพิ่ม/ลดเฉพาะเซ็ตวอร์มอัพ (เมื่อยังมีเซ็ตทำงานเท่าเดิม) ไม่ถือว่าเปลี่ยน (`changed = false`)
 */
export function diffSessionAgainstTemplate(
  sessionExercises: readonly RoutineSessionExerciseInput[],
  templateExercises: readonly RoutineTemplateExerciseInput[],
  newId: () => string = () => crypto.randomUUID(),
): RoutineSyncDiff {
  const desired: RoutineDesiredItem[] = [];
  for (const ex of sortByPosition(sessionExercises)) {
    const count = effectiveTemplateSetCount(ex.sets);
    if (count === 0) continue;
    desired.push({
      exercise_id: ex.exercise_id,
      position: desired.length,
      set_count: count,
    });
  }

  const orderedExisting = sortByPosition(templateExercises);
  const changed =
    desired.length !== orderedExisting.length ||
    desired.some((d, i) => d.exercise_id !== orderedExisting[i].exercise_id || d.set_count !== orderedExisting[i].set_count);

  if (!changed) {
    return { changed: false, desired, upserts: [], deletes: [] };
  }

  // จับคู่แถวเดิมตาม exercise_id แบบ FIFO เพื่อคง UUID เดิม
  const queues = new Map<string, RoutineTemplateExerciseInput[]>();
  for (const existing of orderedExisting) {
    const q = queues.get(existing.exercise_id);
    if (q) q.push(existing);
    else queues.set(existing.exercise_id, [existing]);
  }

  const upserts: RoutineUpsertOp[] = [];
  const reusedIds = new Set<string>();
  for (const item of desired) {
    const match = queues.get(item.exercise_id)?.shift();
    if (match) {
      reusedIds.add(match.id);
      if (match.position !== item.position || match.set_count !== item.set_count) {
        upserts.push({
          id: match.id,
          exercise_id: item.exercise_id,
          position: item.position,
          set_count: item.set_count,
          reused: true,
        });
      }
    } else {
      upserts.push({
        id: newId(),
        exercise_id: item.exercise_id,
        position: item.position,
        set_count: item.set_count,
        reused: false,
      });
    }
  }

  const deletes = orderedExisting.filter((e) => !reusedIds.has(e.id)).map((e) => e.id);
  return { changed: true, desired, upserts, deletes };
}
