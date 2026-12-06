// สิ่งที่แสดงบนจอ = snapshot (ผลล่าสุดของ bootstrap) ทับด้วยรายการในคิวที่ยังไม่ส่ง (ADR 0004 ข้อ 2) — ฟังก์ชันบริสุทธิ์
// รายการที่ส่งไม่ผ่านไม่อยู่ในคิวแล้ว → ไม่ถูกทับ (จอแสดงค่าของเซิร์ฟเวอร์)

import {
  isDefaultUnit,
  isMovementPattern,
  isMuscle,
  parsePipeList,
  type DefaultUnit,
  type MovementPattern,
  type Muscle,
} from "@/lib/data/shared/exercise-meta";
import { REST_SECONDS_LIMITS, type WireMyExercise, type WirePlace, type WireProfile } from "@/lib/data/shared/sync";
import {
  computeSetDerived,
  DISTANCE_UNITS,
  SET_KINDS,
  SPEED_UNITS,
  WEIGHT_UNITS,
  type SetKind,
  type WireSession,
  type WireSet,
} from "@/lib/data/shared/workout";
import type { OutboxEntity, OutboxOp } from "./types";

export { overlayBodyEntries } from "./body";
export { overlayTemplates } from "./templates";

/** ทับแถวด้วยคิวตามลำดับ seq: upsert = รวมช่อง (แถวใหม่ใช้ make) · delete = เอาออก */
export function overlayRows<T extends { id: string }>(
  rows: T[],
  entity: OutboxEntity,
  ops: OutboxOp[],
  make: (id: string, data: Record<string, unknown>, at: string) => T,
  merge?: (base: T, data: Record<string, unknown>, at: string) => T,
): T[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    if (op.entity !== entity) continue;
    if (op.action === "delete") byId.delete(op.id);
    else if (op.data) {
      const base = byId.get(op.id);
      byId.set(
        op.id,
        base
          ? merge
            ? merge(base, op.data, op.client_updated_at)
            : ({ ...base, ...op.data, id: op.id, client_updated_at: op.client_updated_at } as T)
          : make(op.id, op.data, op.client_updated_at),
      );
    }
  }
  return [...byId.values()];
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const movementPattern = (v: unknown): MovementPattern | null => (isMovementPattern(v) ? v : null);
const defaultUnit = (v: unknown): DefaultUnit | null => (isDefaultUnit(v) ? v : null);
const popularityRank = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v) : 50;

function muscles(v: unknown): Muscle[] {
  if (Array.isArray(v)) return v.filter((m): m is Muscle => isMuscle(m));
  if (typeof v === "string") return parsePipeList(v).filter((m): m is Muscle => isMuscle(m));
  return [];
}

function definedEntries(d: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d)) if (v !== undefined) out[k] = v;
  return out;
}

export function overlayPlaces(rows: WirePlace[], ops: OutboxOp[]): WirePlace[] {
  return overlayRows(rows, "place", ops, (id, d, at) => ({
    id,
    name: str(d.name) ?? "",
    map_url: str(d.map_url),
    has_sessions: false,
    last_used_at: str(d.last_used_at),
    archived_at: str(d.archived_at),
    created_at: at,
    updated_at: at,
    client_updated_at: at,
  }));
}

export function overlayMyExercises(rows: WireMyExercise[], ops: OutboxOp[], ownerUserId = "local"): WireMyExercise[] {
  return overlayRows(
    rows,
    "exercise",
    ops,
    (id, d, at) => ({
      id,
      owner_user_id: ownerUserId,
      name: str(d.name) ?? "",
      name_th: null,
      search_terms: null,
      track_type: str(d.track_type) ?? "weight_reps",
      load_mode: str(d.load_mode) ?? "external",
      is_unilateral: d.is_unilateral === true,
      category: str(d.category) ?? "other",
      equipment: str(d.equipment),
      movement_pattern: movementPattern(d.movement_pattern),
      primary_muscles: muscles(d.primary_muscles),
      secondary_muscles: muscles(d.secondary_muscles),
      popularity_rank: popularityRank(d.popularity_rank),
      default_unit: defaultUnit(d.default_unit),
      parent_exercise_id: str(d.parent_exercise_id),
      source_dataset: null,
      source_ref: null,
      license: null,
      attribution: null,
      met: null,
      archived_at: str(d.archived_at),
      created_at: at,
      updated_at: at,
      client_updated_at: at,
      has_history: false,
    }),
    (base, d, at) => ({
      ...base,
      ...definedEntries(d),
      id: base.id,
      owner_user_id: base.owner_user_id ?? ownerUserId,
      movement_pattern: d.movement_pattern !== undefined ? movementPattern(d.movement_pattern) : (base.movement_pattern ?? null),
      primary_muscles: d.primary_muscles !== undefined ? muscles(d.primary_muscles) : (base.primary_muscles ?? []),
      secondary_muscles: d.secondary_muscles !== undefined ? muscles(d.secondary_muscles) : (base.secondary_muscles ?? []),
      popularity_rank: d.popularity_rank !== undefined ? popularityRank(d.popularity_rank) : (base.popularity_rank ?? 50),
      default_unit: d.default_unit !== undefined ? defaultUnit(d.default_unit) : (base.default_unit ?? null),
      parent_exercise_id: d.parent_exercise_id !== undefined ? str(d.parent_exercise_id) : (base.parent_exercise_id ?? null),
      client_updated_at: at,
    }),
  );
}

/** id ของแถวที่มีในคิว (ไว้แสดง "ค้างส่ง" รายแถวถ้าต้องการ) */
export function pendingRowIds(ops: OutboxOp[], entity: OutboxEntity): Set<string> {
  return new Set(ops.filter((o) => o.entity === entity).map((o) => o.id));
}

const isWeightUnit = (v: unknown): v is "kg" | "lb" => v === "kg" || v === "lb";
const isLengthUnit = (v: unknown): v is "cm" | "in" => v === "cm" || v === "in";
const isDistanceUnit = (v: unknown): v is "km" | "mi" => v === "km" || v === "mi";
const isValidRestSeconds = (v: unknown): v is number =>
  typeof v === "number" &&
  Number.isInteger(v) &&
  v >= REST_SECONDS_LIMITS.min &&
  v <= REST_SECONDS_LIMITS.max &&
  v % REST_SECONDS_LIMITS.step === 0;
const isSetKind = (v: unknown): v is SetKind => typeof v === "string" && (SET_KINDS as readonly string[]).includes(v);

const optFiniteNum = (d: Record<string, unknown>, key: string, fallback: number | null): number | null => {
  if (!(key in d) || d[key] === undefined) return fallback;
  if (d[key] === null) return null;
  return typeof d[key] === "number" && Number.isFinite(d[key]) ? d[key] : fallback;
};

const optInt = (d: Record<string, unknown>, key: string, fallback: number | null): number | null => {
  if (!(key in d) || d[key] === undefined) return fallback;
  if (d[key] === null) return null;
  return typeof d[key] === "number" && Number.isInteger(d[key]) ? d[key] : fallback;
};

const optUnit = <T extends string>(
  d: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  fallback: string | null,
): T | null => {
  if (!(key in d) || d[key] === undefined) {
    return fallback !== null && (allowed as readonly string[]).includes(fallback) ? (fallback as T) : null;
  }
  if (d[key] === null) return null;
  return typeof d[key] === "string" && (allowed as readonly string[]).includes(d[key]) ? (d[key] as T) : null;
};

/** Overlay queued/settled `profile` upserts onto `snapshot.profile` in seq order (updates only units, rest_seconds, client_updated_at) */
export function overlayProfile(base: WireProfile | null, ops: readonly OutboxOp[]): WireProfile | null {
  if (!base) return null;
  let cur = base;
  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    if (op.entity !== "profile" || op.action !== "upsert" || !op.data) continue;
    const d = op.data;
    cur = {
      ...cur,
      ...(isWeightUnit(d.weight_unit) ? { weight_unit: d.weight_unit } : {}),
      ...(isLengthUnit(d.length_unit) ? { length_unit: d.length_unit } : {}),
      ...(isDistanceUnit(d.distance_unit) ? { distance_unit: d.distance_unit } : {}),
      ...(isValidRestSeconds(d.rest_seconds) ? { rest_seconds: d.rest_seconds } : {}),
      client_updated_at: op.client_updated_at,
    };
  }
  return cur;
}

/** ทับค่าเซ็ตด้วย data ของ op `set_record` (คำนวณ SI ใหม่ด้วย computeSetDerived) · ใช้ร่วมกับสถิติในเครื่อง (progress.ts) */
export function overlayWireSet(st: WireSet, d: Record<string, unknown>, at: string): WireSet {
  const weight_input = optFiniteNum(d, "weight_input", st.weight_input);
  const weight_unit = optUnit(d, "weight_unit", WEIGHT_UNITS, st.weight_unit);
  const distance_input = optFiniteNum(d, "distance_input", st.distance_input);
  const distance_unit = optUnit(d, "distance_unit", DISTANCE_UNITS, st.distance_unit);
  const speed_input = optFiniteNum(d, "speed_input", st.speed_input);
  const speed_unit = optUnit(d, "speed_unit", SPEED_UNITS, st.speed_unit);
  const derived = computeSetDerived({
    weight_input,
    weight_unit,
    distance_input,
    distance_unit,
    speed_input,
    speed_unit,
  });
  return {
    ...st,
    set_kind: isSetKind(d.set_kind) ? d.set_kind : st.set_kind,
    position: typeof d.position === "number" && Number.isInteger(d.position) && d.position >= 0 ? d.position : st.position,
    completed_at: typeof d.completed_at === "string" ? d.completed_at : st.completed_at,
    weight_input,
    weight_unit,
    weight_kg: derived.weight_kg,
    reps: optInt(d, "reps", st.reps),
    duration_s: optInt(d, "duration_s", st.duration_s),
    distance_input,
    distance_unit,
    distance_m: derived.distance_m,
    speed_input,
    speed_unit,
    speed_mps: derived.speed_mps,
    incline_pct: optFiniteNum(d, "incline_pct", st.incline_pct),
    client_updated_at: at,
  };
}

/**
 * Overlay queued/settled retroactive edits and deletes onto `recent_sessions` in seq order:
 * - `workout_session` delete / upsert (existing session; refreshes place_name & place_deleted: false when found in `places`)
 * - `session_exercise` delete
 * - `set_record` delete / upsert (existing set; recomputes SI fields via `computeSetDerived`)
 */
export function overlayRecentSessions(
  rows: readonly WireSession[],
  places: readonly WirePlace[],
  ops: readonly OutboxOp[],
): WireSession[] {
  const sorted = [...ops].sort((a, b) => a.seq - b.seq);
  const relevant = sorted.filter(
    (op) =>
      op.entity === "workout_session" ||
      op.entity === "session_exercise" ||
      op.entity === "set_record" ||
      (op.entity === "exercise" && op.action === "delete"),
  );
  if (relevant.length === 0) return [...rows];

  const placeById = new Map(places.map((p) => [p.id, p]));
  let sessions: WireSession[] = [...rows];

  for (const op of relevant) {
    if (op.entity === "workout_session") {
      if (op.action === "delete") {
        sessions = sessions.filter((s) => s.id !== op.id);
      } else if (op.data) {
        const d = op.data;
        sessions = sessions.map((s) => {
          if (s.id !== op.id) return s;
          const nextPlaceId = str(d.place_id) ?? s.place_id;
          const place = placeById.get(nextPlaceId);
          const ended_at =
            !("ended_at" in d) || d.ended_at === undefined
              ? s.ended_at
              : d.ended_at === null
                ? null
                : typeof d.ended_at === "string"
                  ? d.ended_at
                  : s.ended_at;
          return {
            ...s,
            place_id: nextPlaceId,
            ...(place ? { place_name: place.name, place_deleted: false } : {}),
            started_at: str(d.started_at) ?? s.started_at,
            ended_at,
            local_date: str(d.local_date) ?? s.local_date,
            time_zone: str(d.time_zone) ?? s.time_zone,
            client_updated_at: op.client_updated_at,
          };
        });
      }
    } else if (op.entity === "session_exercise") {
      if (op.action === "delete") {
        sessions = sessions.map((s) =>
          s.exercises.some((e) => e.id === op.id)
            ? { ...s, exercises: s.exercises.filter((e) => e.id !== op.id) }
            : s,
        );
      }
    } else if (op.entity === "set_record") {
      if (op.action === "delete") {
        sessions = sessions.map((s) =>
          s.exercises.some((e) => e.sets.some((st) => st.id === op.id))
            ? {
                ...s,
                exercises: s.exercises.map((e) =>
                  e.sets.some((st) => st.id === op.id) ? { ...e, sets: e.sets.filter((st) => st.id !== op.id) } : e,
                ),
              }
            : s,
        );
      } else if (op.data) {
        const d = op.data;
        sessions = sessions.map((s) =>
          s.exercises.some((e) => e.sets.some((st) => st.id === op.id))
            ? {
                ...s,
                exercises: s.exercises.map((e) =>
                  e.sets.some((st) => st.id === op.id)
                    ? { ...e, sets: e.sets.map((st) => (st.id === op.id ? overlayWireSet(st, d, op.client_updated_at) : st)) }
                    : e,
                ),
              }
            : s,
        );
      }
    } else if (op.entity === "exercise" && op.action === "delete") {
      sessions = sessions.map((s) =>
        s.exercises.some((e) => e.exercise_id === op.id && !e.exercise_deleted)
          ? { ...s, exercises: s.exercises.map((e) => (e.exercise_id === op.id ? { ...e, exercise_deleted: true } : e)) }
          : s,
      );
    }
  }
  return sessions;
}

/**
 * Overlay queued/settled `workout_session` finishes and deletes onto `snapshot.active_sessions`.
 * Prevents a session just finished or deleted locally from re-appearing in `ResumeGate` before the next bootstrap arrives.
 */
export function overlayActiveSessions(rows: readonly WireSession[], ops: readonly OutboxOp[]): WireSession[] {
  if (rows.length === 0) return [];
  const inactive = new Set<string>();
  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    if (op.entity !== "workout_session") continue;
    if (op.action === "delete") {
      inactive.add(op.id);
    } else if (op.data && "ended_at" in op.data && op.data.ended_at !== undefined) {
      if (op.data.ended_at === null) inactive.delete(op.id);
      else inactive.add(op.id);
    }
  }
  return rows.filter((s) => !inactive.has(s.id));
}
