import "server-only";
import type { sessionExercise, setRecord, workoutSession } from "@/db/schema";
import type { WireSession, WireSessionExercise, WireSet } from "@/lib/data/shared/workout";

// Shared wire-session serialization used by GET /api/bootstrap and GET /api/history

export type SessionRow = typeof workoutSession.$inferSelect;
export type SessionExRow = typeof sessionExercise.$inferSelect;
export type SetRow = typeof setRecord.$inferSelect;

const iso = (d: Date) => d.toISOString();

export const wireSet = (r: SetRow): WireSet => ({
  id: r.id,
  session_exercise_id: r.sessionExerciseId,
  position: r.position,
  set_kind: r.setKind as WireSet["set_kind"],
  completed_at: iso(r.completedAt),
  weight_kg: r.weightKg,
  weight_input: r.weightInput,
  weight_unit: r.weightUnit,
  reps: r.reps,
  duration_s: r.durationS,
  distance_m: r.distanceM,
  distance_input: r.distanceInput,
  distance_unit: r.distanceUnit,
  speed_mps: r.speedMps,
  speed_input: r.speedInput,
  speed_unit: r.speedUnit,
  incline_pct: r.inclinePct,
  created_at: iso(r.createdAt),
  updated_at: iso(r.updatedAt),
  client_updated_at: iso(r.clientUpdatedAt),
});

export const setOrder = (a: WireSet, b: WireSet) =>
  a.position - b.position || (a.completed_at < b.completed_at ? -1 : a.completed_at > b.completed_at ? 1 : a.id < b.id ? -1 : 1);

export function pushToMap<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

export function buildWireSessions(
  sessions: SessionRow[],
  seBySession: Map<string, SessionExRow[]>,
  setsBySe: Map<string, SetRow[]>,
  placeNames: Map<string, string>,
  deletedPlaceIds: ReadonlySet<string>,
  deletedExIds: ReadonlySet<string>,
): WireSession[] {
  return sessions.map((s) => {
    const exRows = seBySession.get(s.id) ?? [];
    const exercises: WireSessionExercise[] = exRows.map((r) => ({
      id: r.id,
      session_id: r.sessionId,
      exercise_id: r.exerciseId,
      position: r.position,
      exercise_name: r.exerciseName,
      exercise_name_th: r.exerciseNameTh,
      exercise_deleted: deletedExIds.has(r.exerciseId),
      track_type: r.trackType,
      load_mode: r.loadMode,
      created_at: iso(r.createdAt),
      updated_at: iso(r.updatedAt),
      client_updated_at: iso(r.clientUpdatedAt),
      sets: (setsBySe.get(r.id) ?? []).map(wireSet).sort(setOrder),
    }));
    return {
      id: s.id,
      place_id: s.placeId,
      place_name: placeNames.get(s.placeId) ?? "",
      place_deleted: deletedPlaceIds.has(s.placeId),
      started_at: iso(s.startedAt),
      ended_at: s.endedAt ? iso(s.endedAt) : null,
      local_date: s.localDate,
      time_zone: s.timeZone,
      template_id: s.templateId,
      created_at: iso(s.createdAt),
      updated_at: iso(s.updatedAt),
      client_updated_at: iso(s.clientUpdatedAt),
      exercises,
    };
  });
}
