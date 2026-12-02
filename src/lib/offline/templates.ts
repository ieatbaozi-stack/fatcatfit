// มุมมองและแผนเขียนของเทมเพลตการฝึก (R4 · ADR 0004 ข้อ 4) — ฟังก์ชันบริสุทธิ์ ไม่มี I/O

import { isCatalogId } from "@/lib/data/shared/exercise-meta";
import type { CatalogResponse, WireMyExercise } from "@/lib/data/shared/sync";
import {
  diffSessionAgainstTemplate,
  TEMPLATE_LIMITS,
  templateExerciseDataSchema,
  workoutTemplateDataSchema,
  type RoutineSessionExerciseInput,
  type WireTemplate,
  type WireTemplateExercise,
} from "@/lib/data/shared/template";
import { UUID_V4 } from "@/lib/data/shared/workout";
import type { DraftExercise } from "./session";
import type { OpDisplay, OutboxOp, WriteIntent } from "./types";

export type TemplateExerciseInput = {
  id?: string;
  exercise_id: string;
  set_count: number;
};

export type SaveTemplateInput = {
  id?: string;
  name: string;
  exercises: readonly TemplateExerciseInput[];
};

export type PlannedWrite = Omit<WriteIntent, "client_updated_at">;

type ExerciseMeta = {
  exercise_name: string;
  exercise_name_th: string | null;
  track_type: string;
  load_mode: string;
  is_unilateral: boolean;
  exercise_deleted: boolean;
};

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const parseMs = (iso: string | null): number => {
  if (!iso) return Number.NEGATIVE_INFINITY;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
};

function sortTemplateExercises(list: readonly WireTemplateExercise[]): WireTemplateExercise[] {
  return [...list].sort((a, b) => a.position - b.position || cmpStr(a.id, b.id));
}

function sortTemplates(list: readonly WireTemplate[]): WireTemplate[] {
  return [...list].sort((a, b) => {
    const aUsed = parseMs(a.last_used_at);
    const bUsed = parseMs(b.last_used_at);
    if (aUsed !== bUsed) return bUsed - aUsed;
    const uDiff = parseMs(b.updated_at) - parseMs(a.updated_at);
    if (uDiff !== 0) return uDiff;
    return cmpStr(b.id, a.id);
  });
}

function buildMetaLookup(
  catalog: Pick<CatalogResponse, "exercises"> | null,
  myExercises: readonly WireMyExercise[],
  deletedExIds: ReadonlySet<string>,
) {
  const myById = new Map(myExercises.map((e) => [e.id, e]));
  const catById = new Map((catalog?.exercises ?? []).map((e) => [e.id, e]));

  return (exerciseId: string, fallback?: Partial<ExerciseMeta>): ExerciseMeta => {
    const mine = myById.get(exerciseId);
    if (mine) {
      return {
        exercise_name: mine.name,
        exercise_name_th: mine.name_th,
        track_type: mine.track_type,
        load_mode: mine.load_mode,
        is_unilateral: mine.is_unilateral,
        exercise_deleted: false,
      };
    }
    const cat = catById.get(exerciseId);
    if (cat) {
      return {
        exercise_name: cat.name,
        exercise_name_th: cat.name_th,
        track_type: cat.track_type,
        load_mode: cat.load_mode,
        is_unilateral: cat.is_unilateral,
        exercise_deleted: false,
      };
    }
    if (deletedExIds.has(exerciseId) && !isCatalogId(exerciseId)) {
      return {
        exercise_name: fallback?.exercise_name ?? "",
        exercise_name_th: fallback?.exercise_name_th ?? null,
        track_type: fallback?.track_type ?? "weight_reps",
        load_mode: fallback?.load_mode ?? "external",
        is_unilateral: fallback?.is_unilateral ?? false,
        exercise_deleted: true,
      };
    }
    return {
      exercise_name: fallback?.exercise_name ?? "",
      exercise_name_th: fallback?.exercise_name_th ?? null,
      track_type: fallback?.track_type ?? "weight_reps",
      load_mode: fallback?.load_mode ?? "external",
      is_unilateral: fallback?.is_unilateral ?? false,
      exercise_deleted: fallback?.exercise_deleted ?? false,
    };
  };
}

/**
 * ทับ `snapshot.templates` ด้วย `workout_template` / `template_exercise` / `exercise` ในคิว:
 * - เติม metadata ท่า (`exercise_name`, `track_type`, `load_mode`, `is_unilateral`, `exercise_deleted`) จาก `catalog` / `myExercises`
 * - เรียงท่าในเทมเพลตตาม `position, id` · เรียงเทมเพลตตาม `last_used_at DESC NULLS LAST, updated_at DESC`
 */
export function overlayTemplates(
  snapshotTemplates: readonly WireTemplate[],
  ops: readonly OutboxOp[],
  catalog: Pick<CatalogResponse, "exercises"> | null,
  myExercises: readonly WireMyExercise[],
): WireTemplate[] {
  const byId = new Map<string, WireTemplate>();
  for (const t of snapshotTemplates) {
    byId.set(t.id, { ...t, exercises: t.exercises.map((e) => ({ ...e })) });
  }

  const deletedExIds = new Set<string>();
  const sortedOps = [...ops].sort((a, b) => a.seq - b.seq);
  for (const op of sortedOps) {
    if (op.entity === "exercise" && op.action === "delete") deletedExIds.add(op.id);
  }
  const enrich = buildMetaLookup(catalog, myExercises, deletedExIds);

  for (const op of sortedOps) {
    if (op.entity === "workout_template") {
      if (op.action === "delete") {
        byId.delete(op.id);
      } else if (op.data) {
        const d = op.data;
        const base = byId.get(op.id);
        const name = typeof d.name === "string" ? d.name : (base?.name ?? "");
        const lastUsed =
          "last_used_at" in d && d.last_used_at !== undefined
            ? d.last_used_at === null
              ? null
              : typeof d.last_used_at === "string"
                ? d.last_used_at
                : (base?.last_used_at ?? null)
            : (base?.last_used_at ?? null);
        byId.set(op.id, {
          id: op.id,
          name,
          last_used_at: lastUsed,
          created_at: base?.created_at ?? op.client_updated_at,
          updated_at: op.client_updated_at,
          client_updated_at: op.client_updated_at,
          exercises: base?.exercises ?? [],
        });
      }
    } else if (op.entity === "template_exercise") {
      if (op.action === "delete") {
        for (const tpl of byId.values()) {
          if (tpl.exercises.some((e) => e.id === op.id)) {
            tpl.exercises = tpl.exercises.filter((e) => e.id !== op.id);
          }
        }
      } else if (op.data) {
        const d = op.data;
        const tplId =
          typeof d.template_id === "string"
            ? d.template_id
            : [...byId.values()].find((t) => t.exercises.some((e) => e.id === op.id))?.id;
        if (!tplId) continue;
        const tpl = byId.get(tplId);
        if (!tpl) continue;
        const cur = tpl.exercises.find((e) => e.id === op.id);
        const pos = typeof d.position === "number" && Number.isInteger(d.position) && d.position >= 0 ? d.position : (cur?.position ?? 0);
        const setCount =
          typeof d.set_count === "number" && Number.isInteger(d.set_count) && d.set_count >= 1
            ? d.set_count
            : (cur?.set_count ?? 1);
        if (cur) {
          tpl.exercises = tpl.exercises.map((e) =>
            e.id === op.id
              ? { ...e, position: pos, set_count: setCount, updated_at: op.client_updated_at, client_updated_at: op.client_updated_at }
              : e,
          );
        } else if (typeof d.exercise_id === "string") {
          const meta = enrich(d.exercise_id);
          tpl.exercises = [
            ...tpl.exercises,
            {
              id: op.id,
              template_id: tplId,
              exercise_id: d.exercise_id,
              position: pos,
              set_count: setCount,
              ...meta,
              created_at: op.client_updated_at,
              updated_at: op.client_updated_at,
              client_updated_at: op.client_updated_at,
            },
          ];
        }
      }
    }
  }

  return sortTemplates(
    [...byId.values()].map((t) => ({
      ...t,
      exercises: sortTemplateExercises(t.exercises.map((e) => ({ ...e, ...enrich(e.exercise_id, e) }))),
    })),
  );
}

/** วางแผนเขียนเทมเพลต (สร้าง/แก้ไข) พร้อม diff + FIFO reuse UUID ของ `template_exercise` (delete ก่อน upsert) */
export function planTemplateSave(p: {
  input: SaveTemplateInput;
  existing: WireTemplate | undefined;
  knownInSnapshot: (id: string) => boolean;
  newId: () => string;
  exerciseDisplay: (exerciseId: string) => Pick<OpDisplay, "exercise_id" | "exercise_name" | "exercise_name_th">;
}): { ok: true; id: string; writes: PlannedWrite[] } | { ok: false; reason: "invalid" } {
  const { input, existing, knownInSnapshot, newId, exerciseDisplay } = p;
  if (input.id !== undefined && !UUID_V4.test(input.id)) return { ok: false, reason: "invalid" };
  const tplId = input.id ?? newId();
  if (input.exercises.length > TEMPLATE_LIMITS.exercisesPerTemplate) return { ok: false, reason: "invalid" };

  const isCreate = !existing && !knownInSnapshot(tplId) && input.id === undefined;
  const tplParsed = workoutTemplateDataSchema.safeParse({
    name: input.name,
    ...(existing ? {} : { last_used_at: null }),
  });
  if (!tplParsed.success) return { ok: false, reason: "invalid" };

  const parsedItems: { id?: string; exercise_id: string; position: number; set_count: number }[] = [];
  for (let i = 0; i < input.exercises.length; i++) {
    const item = input.exercises[i];
    if (item.id !== undefined && !UUID_V4.test(item.id)) return { ok: false, reason: "invalid" };
    const exParsed = templateExerciseDataSchema.safeParse({
      template_id: tplId,
      exercise_id: item.exercise_id,
      position: i,
      set_count: item.set_count,
    });
    if (!exParsed.success) return { ok: false, reason: "invalid" };
    parsedItems.push({
      id: item.id,
      exercise_id: exParsed.data.exercise_id,
      position: exParsed.data.position,
      set_count: exParsed.data.set_count,
    });
  }

  const existingExercises = existing?.exercises ?? [];
  const usedIds = new Set<string>();
  const matchedByIndex = new Map<number, WireTemplateExercise>();

  // 1) จับคู่แถวที่ระบุ id เดิมและ exercise_id ตรงกันก่อน
  const existingById = new Map(existingExercises.map((e) => [e.id, e]));
  for (let i = 0; i < parsedItems.length; i++) {
    const item = parsedItems[i];
    if (!item.id) continue;
    const match = existingById.get(item.id);
    if (match && match.exercise_id === item.exercise_id && !usedIds.has(match.id)) {
      usedIds.add(match.id);
      matchedByIndex.set(i, match);
    }
  }

  // 2) ที่เหลือจับคู่แบบ FIFO ตาม exercise_id เพื่อคง UUID เดิม
  const fifoByEx = new Map<string, WireTemplateExercise[]>();
  for (const ex of sortTemplateExercises(existingExercises)) {
    if (usedIds.has(ex.id)) continue;
    const list = fifoByEx.get(ex.exercise_id);
    if (list) list.push(ex);
    else fifoByEx.set(ex.exercise_id, [ex]);
  }
  for (let i = 0; i < parsedItems.length; i++) {
    if (matchedByIndex.has(i)) continue;
    const match = fifoByEx.get(parsedItems[i].exercise_id)?.shift();
    if (match) {
      usedIds.add(match.id);
      matchedByIndex.set(i, match);
    }
  }

  const tplName = tplParsed.data.name;
  const writes: PlannedWrite[] = [
    {
      entity: "workout_template",
      id: tplId,
      action: "upsert",
      data: tplParsed.data,
      ...(isCreate ? { create: true } : {}),
      display: { template_name: tplName, intent: existing ? "edit" : "create" },
    },
  ];

  // ลบแถวที่ไม่ได้ใช้ก่อนเพิ่มแถวใหม่ เพื่อไม่ชนเพดาน 40 ท่า/เทมเพลตระหว่างเปลี่ยนท่า
  for (const ex of existingExercises) {
    if (!usedIds.has(ex.id)) {
      writes.push({
        entity: "template_exercise",
        id: ex.id,
        action: "delete",
        data: null,
        display: { ...exerciseDisplay(ex.exercise_id), template_name: tplName, intent: "delete" },
      });
    }
  }

  for (let i = 0; i < parsedItems.length; i++) {
    const item = parsedItems[i];
    const match = matchedByIndex.get(i);
    if (match) {
      if (match.position !== item.position || match.set_count !== item.set_count) {
        writes.push({
          entity: "template_exercise",
          id: match.id,
          action: "upsert",
          data: {
            template_id: tplId,
            exercise_id: item.exercise_id,
            position: item.position,
            set_count: item.set_count,
          },
          display: { ...exerciseDisplay(item.exercise_id), template_name: tplName, intent: "edit" },
        });
      }
    } else {
      writes.push({
        entity: "template_exercise",
        id: newId(),
        action: "upsert",
        data: {
          template_id: tplId,
          exercise_id: item.exercise_id,
          position: item.position,
          set_count: item.set_count,
        },
        create: true,
        display: { ...exerciseDisplay(item.exercise_id), template_name: tplName, intent: "create" },
      });
    }
  }

  return { ok: true, id: tplId, writes };
}

/** วางแผน Post-Workout Routine Sync (D2 · FIFO UUID-reuse) + อัปเดต `last_used_at` */
export function planRoutineSync(p: {
  template: WireTemplate;
  sessionExercises: readonly (DraftExercise | RoutineSessionExerciseInput)[];
  nowIso: string;
  newId: () => string;
  exerciseDisplay: (exerciseId: string) => Pick<OpDisplay, "exercise_id" | "exercise_name" | "exercise_name_th">;
}): PlannedWrite[] {
  const { template, sessionExercises, nowIso, newId, exerciseDisplay } = p;
  const completedInputs: RoutineSessionExerciseInput[] = sessionExercises.map((ex) => ({
    exercise_id: ex.exercise_id,
    position: ex.position,
    sets: ex.sets.filter((s) => !("completed_at" in s) || s.completed_at !== null),
  }));
  const diff = diffSessionAgainstTemplate(completedInputs, template.exercises, newId);

  const writes: PlannedWrite[] = [
    {
      entity: "workout_template",
      id: template.id,
      action: "upsert",
      data: { name: template.name, last_used_at: nowIso },
      display: { template_name: template.name, intent: "edit" },
    },
  ];

  const exByTeId = new Map(template.exercises.map((e) => [e.id, e.exercise_id]));
  for (const id of diff.deletes) {
    const exId = exByTeId.get(id);
    writes.push({
      entity: "template_exercise",
      id,
      action: "delete",
      data: null,
      display: { ...(exId ? exerciseDisplay(exId) : {}), template_name: template.name, intent: "delete" },
    });
  }
  for (const u of diff.upserts) {
    writes.push({
      entity: "template_exercise",
      id: u.id,
      action: "upsert",
      data: {
        template_id: template.id,
        exercise_id: u.exercise_id,
        position: u.position,
        set_count: u.set_count,
      },
      ...(!u.reused ? { create: true } : {}),
      display: { ...exerciseDisplay(u.exercise_id), template_name: template.name, intent: u.reused ? "edit" : "create" },
    });
  }
  return writes;
}
