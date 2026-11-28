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
import type { WireMyExercise, WirePlace } from "@/lib/data/shared/sync";
import type { OutboxEntity, OutboxOp } from "./types";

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
