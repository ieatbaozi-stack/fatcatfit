// ระบบแนะนำท่าทดแทน (Auto-Swap) ฝั่งไคลเอนต์ — ฟังก์ชันบริสุทธิ์ ทำงานออฟไลน์ 100% (CR5 D6)
// ลำดับกลุ่มความคล้าย (น้อย = ดีกว่า):
//  0. movement_pattern ตรงกัน + primary_muscles ซ้อนกัน ≥ 1 มัด (หลัก)
//  1. movement_pattern ตรงกัน (แม้ยังไม่มี primary_muscles ซ้อน)
//  2. primary_muscles ซ้อนกัน ≥ 1 มัด ใน category เดียวกัน
//  3. category เดียวกัน (เฉพาะเมื่อท่าปัจจุบันไม่มี movement_pattern)
// ภายในกลุ่มเดียวกันเรียงตาม: popularity_rank สูง→ต่ำ (ค่าเริ่ม 50) → จำนวนกล้ามเนื้อที่ซ้อนกันมาก→น้อย → name → id

export type SimilarExercise = {
  id: string;
  name: string;
  category: string;
  movement_pattern?: string | null;
  primary_muscles?: readonly string[] | null;
  secondary_muscles?: readonly string[] | null;
  popularity_rank?: number | null;
  archived_at?: string | null;
  deleted_at?: string | null;
};

const DEFAULT_POPULARITY = 50;
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

function countOverlap(a: ReadonlySet<string>, b: readonly string[] | null | undefined): number {
  if (a.size === 0 || !b || b.length === 0) return 0;
  const seen = new Set<string>();
  let n = 0;
  for (const m of b) {
    if (a.has(m) && !seen.has(m)) {
      seen.add(m);
      n++;
    }
  }
  return n;
}

const popOf = (e: SimilarExercise): number => (typeof e.popularity_rank === "number" ? e.popularity_rank : DEFAULT_POPULARITY);

/** หาท่าทดแทนที่คล้ายกับ `current` สูงสุด `limit` ท่า (ค่าเริ่มต้น 8) — กรองตัวเอง ท่าในกรุ และท่าที่ถูกลบออก */
export function findSimilarExercises<T extends SimilarExercise>(all: readonly T[], current: SimilarExercise, limit = 8): T[] {
  if (limit <= 0) return [];
  const curPattern = current.movement_pattern ?? null;
  const curMuscles = new Set(current.primary_muscles ?? []);

  type Candidate = { e: T; bucket: number; popularity: number; overlap: number };
  const matches: Candidate[] = [];

  for (const e of all) {
    if (e.id === current.id) continue;
    if (e.archived_at != null || e.deleted_at != null) continue;

    const ePattern = e.movement_pattern ?? null;
    const samePattern = curPattern !== null && ePattern === curPattern;
    const overlap = countOverlap(curMuscles, e.primary_muscles);
    const sameCategory = e.category === current.category;

    let bucket: number | null = null;
    if (samePattern && overlap >= 1) bucket = 0;
    else if (samePattern) bucket = 1;
    else if (overlap >= 1 && sameCategory) bucket = 2;
    else if (curPattern === null && sameCategory) bucket = 3;

    if (bucket !== null) {
      matches.push({ e, bucket, popularity: popOf(e), overlap });
    }
  }

  matches.sort(
    (a, b) =>
      a.bucket - b.bucket ||
      b.popularity - a.popularity ||
      b.overlap - a.overlap ||
      collator.compare(a.e.name, b.e.name) ||
      (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0),
  );

  return matches.slice(0, limit).map((m) => m.e);
}
