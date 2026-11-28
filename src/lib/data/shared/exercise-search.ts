import { SEARCH_TERMS_SEPARATOR, type Category } from "./exercise-meta";

// ค้นท่าฝั่งไคลเอนต์ (R2 + CR5: Smart Offline Search + Fuzzy + Filter 2 แถว + Popularity Ranking)
// ฟังก์ชันบริสุทธิ์ ไม่แตะเครือข่าย/DOM (ทำงานออฟไลน์ 100%)
// normalize: NFC → ตัวเล็ก → ตัดวรรณยุกต์/เครื่องหมายไทย U+0E47–U+0E4E → ตัดช่องว่าง ขีด วรรคตอน
// จับคู่ข้าม: name, name_th, search_terms (คั่นด้วย |), equipment (EN/TH), primary_muscles (EN/TH)
// อันดับเมื่อมีคำค้น (น้อย = ดี):
//  1. ท่าที่เพิ่งใช้ล่าสุดที่ตรงแบบไม่ใช่ fuzzy (ถ้าส่ง recentIds) — เรียงตามเวลาล่าสุด
//  2. tier การจับคู่:
//     EXACT (0) → EXACT_STRIPPED/Alias (1) → WORD_PRIMARY (2, คำที่ 0–1 หลังตัดอุปกรณ์นำหน้า) →
//     WORD_LATER (3, คำที่ ≥ 2) → MULTI_WORD (4, ครบทุกคำค้นสลับตำแหน่งได้) →
//     META (5, ตรงอุปกรณ์/กล้ามเนื้อหลัก) → SUBSTRING (6, กลางคำ) → FUZZY (201–202, พิมพ์ผิด 1–2 ตัว)
//  3. popularity_rank สูง→ต่ำ (ค่าเริ่ม 50)
//  4. ลำดับคำที่ตรง (คำต้นก่อน) · ท่าของฉันก่อนคลัง · อุปกรณ์นำหน้า (barbell < dumbbell < อื่นๆ) · จำนวนคำ · ความยาวชื่อ · ตัวอักษร · id

export type SearchableExercise = {
  id: string;
  name: string;
  name_th: string | null;
  search_terms: string | null;
  /** null = คลังกลาง · ไม่ null = ท่าของฉัน */
  owner_user_id: string | null;
  category: Category | string;
  archived_at: string | null;
  equipment?: string | null;
  primary_muscles?: readonly string[] | null;
  popularity_rank?: number | null;
  movement_pattern?: string | null;
};

const ASCII_ONLY = /^[\x00-\x7f]*$/;
const ASCII_NON_WORD = /[^a-z0-9]+/;
const THAI_MARKS = /[็-๎]/gu;
const NON_WORD = /[^\p{L}\p{N}\p{M}]+/u;
const DEFAULT_POPULARITY = 50;

function tokenize(text: string): string[] {
  if (ASCII_ONLY.test(text)) {
    const parts = text.toLowerCase().split(ASCII_NON_WORD);
    const out: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].length > 0) out.push(parts[i]);
    }
    return out;
  }
  return text.normalize("NFC").toLowerCase().replace(THAI_MARKS, "").split(NON_WORD).filter(Boolean);
}

export function normalizeQuery(text: string): string {
  return tokenize(text).join("");
}

// คำอุปกรณ์ที่นำหน้าชื่อท่า — ตัดออกก่อนนับว่าคำค้นตรงกับคำที่เท่าไร
const EQUIP_WORDS = new Set(["barbell", "dumbbell", "kettlebell", "cable", "machine", "smith", "ez", "band", "bands", "bb", "db", "kb"]);
// ไทยไม่มีช่องว่างคั่นคำ จึงตัดเป็นคำนำหน้าของคำ (ผ่าน normalize แล้ว)
const THAI_EQUIP_PREFIXES = [
  "บาร์เบลล์",
  "บาร์เบล",
  "ดัมเบลล์",
  "ดัมเบล",
  "เคตเทิลเบลล์",
  "เคตเทิลเบล",
  "เคเบิล",
  "สมิธ",
  "สมิท",
  "เครื่อง",
  "ยางยืด",
  "อีแซด",
]
  .map(normalizeQuery)
  .sort((a, b) => b.length - a.length);

// คำค้นแทนอุปกรณ์และกล้ามเนื้อหลัก (EN/TH · normalize แล้ว)
const EQUIPMENT_SEARCH_TERMS: Record<string, readonly string[]> = {
  barbell: ["barbell", "bb", "บาร์เบล", "บาร์เบลล์"],
  dumbbell: ["dumbbell", "db", "ดัมเบล", "ดัมเบลล์"],
  kettlebell: ["kettlebell", "kb", "เคตเทิลเบล", "เคตเทิลเบลล์"],
  machine: ["machine", "เครื่อง"],
  cable: ["cable", "เคเบิล", "สายเคเบิล"],
  smith_machine: ["smith", "smith machine", "สมิธ", "สมิท", "สมิธแมชชีน"],
  band: ["band", "bands", "ยางยืด"],
  bodyweight: ["bodyweight", "body weight", "bw", "น้ำหนักตัว"],
  other: ["other", "อื่นๆ"],
};

const MUSCLE_SEARCH_TERMS: Record<string, readonly string[]> = {
  chest: ["chest", "pec", "pecs", "อก"],
  lats: ["lats", "lat", "ปีก", "หลัง"],
  upper_back: ["upper back", "middle back", "back", "หลังบน", "หลัง"],
  lower_back: ["lower back", "หลังล่าง"],
  traps: ["traps", "trap", "บ่า"],
  shoulders: ["shoulders", "shoulder", "delt", "delts", "ไหล่"],
  biceps: ["biceps", "bicep", "หน้าแขน", "ไบเซ็ป"],
  triceps: ["triceps", "tricep", "หลังแขน", "ไตรเซ็ป"],
  forearms: ["forearms", "forearm", "แขนท่อนล่าง"],
  quadriceps: ["quadriceps", "quads", "quad", "หน้าขา", "ต้นขาด้านหน้า"],
  hamstrings: ["hamstrings", "hamstring", "hams", "หลังขา", "ต้นขาด้านหลัง"],
  glutes: ["glutes", "glute", "ก้น", "สะโพก"],
  calves: ["calves", "calf", "น่อง"],
  abductors: ["abductors", "abductor", "สะโพกข้าง"],
  adductors: ["adductors", "adductor", "ต้นขาด้านใน"],
  abdominals: ["abdominals", "abs", "core", "ท้อง", "หน้าท้อง", "แกนกลาง"],
  neck: ["neck", "คอ"],
};

const NORMALIZED_EQUIP_TERMS: Record<string, readonly string[]> = Object.fromEntries(
  Object.entries(EQUIPMENT_SEARCH_TERMS).map(([k, list]) => [k, list.map(normalizeQuery)]),
);
const NORMALIZED_MUSCLE_TERMS: Record<string, readonly string[]> = Object.fromEntries(
  Object.entries(MUSCLE_SEARCH_TERMS).map(([k, list]) => [k, list.map(normalizeQuery)]),
);

type Stripped = { words: string[]; equip: string | null };

/** ตัดคำอุปกรณ์ที่นำหน้า (ซ้ำได้ เช่น "Smith Machine ...") · equip = คำอุปกรณ์คำแรกที่ถูกตัด */
function stripLeadingEquipment(tokens: string[]): Stripped {
  let start = 0;
  let equip: string | null = null;
  let firstOverride: string | null = null;
  while (tokens.length - start > 1) {
    const w = tokens[start];
    if (EQUIP_WORDS.has(w)) {
      equip ??= w;
      start++;
      continue;
    }
    if (w.charCodeAt(0) >= 0x0e00) {
      for (let i = 0; i < THAI_EQUIP_PREFIXES.length; i++) {
        const p = THAI_EQUIP_PREFIXES[i];
        if (w.length > p.length && w.startsWith(p)) {
          equip ??= p;
          firstOverride = w.slice(p.length);
          break;
        }
      }
    }
    break;
  }
  if (start === 0 && firstOverride === null) return { words: tokens, equip };
  const words = tokens.slice(start);
  if (firstOverride !== null) words[0] = firstOverride;
  return { words, equip };
}

type PreparedText = {
  tokens: string[];
  rawJoined: string;
  words: string[];
  joined: string;
  equip: string | null;
};

type PreparedExercise<T extends SearchableExercise = SearchableExercise> = {
  e: T;
  nameP: PreparedText | null;
  thP: PreparedText | null;
  termPs: PreparedText[];
};

function prepareText(text: string | null | undefined): PreparedText | null {
  if (!text) return null;
  const tokens = tokenize(text);
  if (tokens.length === 0) return null;
  const rawJoined = tokens.join("");
  const { words, equip } = stripLeadingEquipment(tokens);
  const joined = words === tokens ? rawJoined : words.join("");
  return { tokens, rawJoined, words, joined, equip };
}

function prepareExercise<T extends SearchableExercise>(e: T): PreparedExercise<T> {
  const nameP = prepareText(e.name);
  const thP = prepareText(e.name_th);
  const termPs: PreparedText[] = [];
  if (e.search_terms) {
    const parts = e.search_terms.split(SEARCH_TERMS_SEPARATOR);
    for (let i = 0; i < parts.length; i++) {
      const p = prepareText(parts[i]);
      if (p) termPs.push(p);
    }
  }
  return { e, nameP, thP, termPs };
}

const EXACT = 0;
const EXACT_STRIPPED = 1;
const WORD_PRIMARY = 2; // ขึ้นต้นคำที่ 0 หรือ 1 หลังตัดอุปกรณ์นำหน้า
const WORD_LATER = 3; // ขึ้นต้นคำที่ ≥ 2
const MULTI_WORD = 4; // ครบทุกคำค้น (สลับลำดับคำได้ เช่น "reverse hack" → "Hack Squat (Reverse)")
const META_MATCH = 5; // ตรงกับอุปกรณ์หรือกล้ามเนื้อหลัก
const SUBSTRING = 6; // กลางคำ
export const FUZZY_BASE = 200; // + ระยะแก้ไข (1 หรือ 2)

type MatchScore = { tier: number; wordPos: number };

const better = (a: MatchScore | null, b: MatchScore | null): MatchScore | null => {
  if (!a) return b;
  if (!b) return a;
  if (b.tier !== a.tier) return b.tier < a.tier ? b : a;
  return b.wordPos < a.wordPos ? b : a;
};

/** ระดับความตรงของข้อความที่เตรียมแล้วกับคำค้น (ไม่มี fuzzy) */
function scorePreparedText(p: PreparedText | null, q: string, allowExact: boolean): MatchScore | null {
  if (!p) return null;
  if (allowExact && p.rawJoined === q) return { tier: EXACT, wordPos: 0 };
  if (p.joined === q) return { tier: EXACT_STRIPPED, wordPos: 0 };
  const firstIdx = p.joined.indexOf(q);
  if (firstIdx === -1) return null;

  const words = p.words;
  const starts: number[] = new Array(words.length);
  let at = 0;
  for (let i = 0; i < words.length; i++) {
    starts[i] = at;
    at += words[i].length;
  }
  let best: MatchScore | null = null;
  for (let i = firstIdx; i !== -1; i = p.joined.indexOf(q, i + 1)) {
    let k = -1;
    let wordIdx = words.length - 1;
    for (let j = 0; j < starts.length; j++) {
      if (starts[j] === i) {
        k = j;
        wordIdx = j;
        break;
      }
      if (starts[j] > i) {
        wordIdx = j - 1;
        break;
      }
    }
    const candidate: MatchScore =
      k !== -1
        ? { tier: k <= 1 ? WORD_PRIMARY : WORD_LATER, wordPos: k }
        : { tier: SUBSTRING, wordPos: wordIdx };
    best = better(best, candidate);
    if (best && best.tier === WORD_PRIMARY && best.wordPos === 0) break;
  }
  return best;
}

// ---------------- Fuzzy Match (Damerau-Levenshtein) ----------------

let dlPrev2 = new Uint16Array(128);
let dlPrev1 = new Uint16Array(128);
let dlCurr = new Uint16Array(128);

/** ระยะแก้ไข Damerau-Levenshtein (OSA) พร้อม early-exit เมื่อเกิน maxDist */
export function damerauLevenshtein(a: string, b: string, maxDist: number): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  if (m === 0) return n;
  if (n === 0) return m;
  if (a === b) return 0;

  if (dlCurr.length <= n) {
    const size = Math.max(n + 1, dlCurr.length * 2);
    dlPrev2 = new Uint16Array(size);
    dlPrev1 = new Uint16Array(size);
    dlCurr = new Uint16Array(size);
  }

  for (let j = 0; j <= n; j++) dlPrev1[j] = j;

  for (let i = 1; i <= m; i++) {
    dlCurr[0] = i;
    let rowMin = i;
    const ai = a.charCodeAt(i - 1);
    const aiPrev = i > 1 ? a.charCodeAt(i - 2) : -1;

    for (let j = 1; j <= n; j++) {
      const bj = b.charCodeAt(j - 1);
      const cost = ai === bj ? 0 : 1;
      let val = dlPrev1[j] + 1;
      const ins = dlCurr[j - 1] + 1;
      if (ins < val) val = ins;
      const sub = dlPrev1[j - 1] + cost;
      if (sub < val) val = sub;

      if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && aiPrev === bj) {
        const trans = dlPrev2[j - 2] + 1;
        if (trans < val) val = trans;
      }

      dlCurr[j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxDist) return maxDist + 1;

    const tmp = dlPrev2;
    dlPrev2 = dlPrev1;
    dlPrev1 = dlCurr;
    dlCurr = tmp;
  }

  return dlPrev1[n];
}

/** ระยะพิมพ์ผิดสูงสุดที่ยอมรับ: 4–6 ตัว = 1 · ≥ 7 ตัว = 2 · < 4 ตัว = ไม่ทำ fuzzy */
function maxFuzzyDist(len: number): number {
  if (len >= 7) return 2;
  if (len >= 4) return 1;
  return 0;
}

function matchesMetaTerm(e: SearchableExercise, q: string): boolean {
  const check = (m: string) => m.length > 0 && (m === q || m.startsWith(q) || (q.length >= 3 && m.includes(q)));
  if (e.equipment) {
    const eqTerms = NORMALIZED_EQUIP_TERMS[e.equipment];
    if (eqTerms) {
      for (let i = 0; i < eqTerms.length; i++) if (check(eqTerms[i])) return true;
    } else if (check(normalizeQuery(e.equipment))) {
      return true;
    }
  }
  const muscles = e.primary_muscles;
  if (muscles) {
    for (let i = 0; i < muscles.length; i++) {
      const mTerms = NORMALIZED_MUSCLE_TERMS[muscles[i]];
      if (mTerms) {
        for (let j = 0; j < mTerms.length; j++) if (check(mTerms[j])) return true;
      } else if (check(normalizeQuery(muscles[i]))) {
        return true;
      }
    }
  }
  return false;
}

function tokenMatchesWordList(qt: string, words: readonly string[]): boolean {
  const allowSub = qt.length >= 3;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.startsWith(qt) || (allowSub && w.includes(qt))) return true;
  }
  return false;
}

function tokenMatchesExercise(pe: PreparedExercise, qt: string): boolean {
  if (pe.nameP && tokenMatchesWordList(qt, pe.nameP.tokens)) return true;
  if (pe.thP && tokenMatchesWordList(qt, pe.thP.tokens)) return true;
  for (let i = 0; i < pe.termPs.length; i++) {
    if (tokenMatchesWordList(qt, pe.termPs[i].tokens)) return true;
  }
  return matchesMetaTerm(pe.e, qt);
}

function scoreExact(pe: PreparedExercise, q: string, qTokens: readonly string[]): MatchScore | null {
  let best = scorePreparedText(pe.nameP, q, true);
  if (best && best.tier === EXACT) return best;
  best = better(best, scorePreparedText(pe.thP, q, true));
  if (best && best.tier === EXACT) return best;
  for (let i = 0; i < pe.termPs.length; i++) {
    best = better(best, scorePreparedText(pe.termPs[i], q, false));
  }
  // ตรวจ multi-token (ทุกคำค้นต้องขึ้นต้นคำในท่า แม้สลับลำดับคำ เช่น "reverse hack" ↔ "Hack Squat (Reverse)")
  if ((!best || best.tier > MULTI_WORD) && qTokens.length >= 2) {
    let all = true;
    for (let i = 0; i < qTokens.length; i++) {
      if (!tokenMatchesExercise(pe, qTokens[i])) {
        all = false;
        break;
      }
    }
    if (all) best = better(best, { tier: MULTI_WORD, wordPos: 0 });
  }
  // ตรวจอุปกรณ์และกล้ามเนื้อหลัก (EN/TH)
  if ((!best || best.tier > META_MATCH) && matchesMetaTerm(pe.e, q)) {
    best = better(best, { tier: META_MATCH, wordPos: 0 });
  }
  return best;
}

function fuzzyDistanceOnPrepared(p: PreparedText | null, q: string, maxD: number): number | null {
  if (!p) return null;
  let best = maxD + 1;
  const qLen = q.length;

  if (Math.abs(p.joined.length - qLen) <= maxD) {
    const d = damerauLevenshtein(q, p.joined, maxD);
    if (d < best) best = d;
    if (best <= 1) return best;
  }

  const words = p.words;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (Math.abs(w.length - qLen) <= maxD) {
      const d = damerauLevenshtein(q, w, Math.min(maxD, best - 1));
      if (d < best) best = d;
      if (best <= 1) return best;
    }
    if (qLen >= 6 && i + 1 < words.length) {
      const pairLen = w.length + words[i + 1].length;
      if (Math.abs(pairLen - qLen) <= maxD) {
        const d = damerauLevenshtein(q, w + words[i + 1], Math.min(maxD, best - 1));
        if (d < best) best = d;
        if (best <= 1) return best;
      }
    }
  }

  return best <= maxD ? best : null;
}

function bestTokenFuzzyDist(pe: PreparedExercise, qt: string, tMax: number): number {
  let best = tMax + 1;
  const qtLen = qt.length;
  const scan = (words: readonly string[]) => {
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (w.startsWith(qt)) {
        best = 0;
        return;
      }
      if (tMax > 0 && Math.abs(w.length - qtLen) <= tMax) {
        const d = damerauLevenshtein(qt, w, Math.min(tMax, best - 1));
        if (d < best) best = d;
      }
    }
  };
  if (pe.nameP) scan(pe.nameP.tokens);
  if (best === 0) return 0;
  if (pe.thP) scan(pe.thP.tokens);
  if (best === 0) return 0;
  for (let i = 0; i < pe.termPs.length; i++) {
    scan(pe.termPs[i].tokens);
    if (best === 0) return 0;
  }
  return best;
}

function scoreFuzzy(pe: PreparedExercise, q: string, qTokens: readonly string[]): MatchScore | null {
  const maxD = maxFuzzyDist(q.length);
  if (maxD === 0) return null;

  let bestDist = maxD + 1;
  const consider = (d: number | null) => {
    if (d !== null && d < bestDist) bestDist = d;
  };

  consider(fuzzyDistanceOnPrepared(pe.nameP, q, maxD));
  if (bestDist > 1) consider(fuzzyDistanceOnPrepared(pe.thP, q, maxD));
  if (bestDist > 1) {
    for (let i = 0; i < pe.termPs.length; i++) {
      consider(fuzzyDistanceOnPrepared(pe.termPs[i], q, maxD));
      if (bestDist <= 1) break;
    }
  }

  // คำค้นหลายคำที่มีคำพิมพ์ผิด (เช่น "banch press" หรือ "banch incline")
  if (bestDist > 1 && qTokens.length >= 2) {
    let totalDist = 0;
    let allMatched = true;
    for (let i = 0; i < qTokens.length; i++) {
      const qt = qTokens[i];
      const tMax = maxFuzzyDist(qt.length);
      const tokenBest = bestTokenFuzzyDist(pe, qt, tMax);
      if (tokenBest > tMax) {
        allMatched = false;
        break;
      }
      totalDist += tokenBest;
      if (totalDist > maxD) {
        allMatched = false;
        break;
      }
    }
    if (allMatched && totalDist > 0 && totalDist < bestDist) {
      bestDist = totalDist;
    }
  }

  return bestDist <= maxD ? { tier: FUZZY_BASE + bestDist, wordPos: 0 } : null;
}

/** คำนวณ tier ความตรงของท่าหนึ่งกับคำค้น (น้อย = ดี · null = ไม่เจอ) · รองรับทั้งคำค้นดิบและที่ normalize แล้ว */
export function rankExercise(e: SearchableExercise, q: string): number | null {
  const qTokens = tokenize(q);
  const norm = qTokens.join("");
  if (!norm) return null;
  const pe = prepareExercise(e);
  const exact = scoreExact(pe, norm, qTokens);
  if (exact) return exact.tier;
  const fuzzy = scoreFuzzy(pe, norm, qTokens);
  return fuzzy ? fuzzy.tier : null;
}

export type SearchOptions = {
  /** กรองหมวด (ชิป) — รองรับค่าพิเศษ `"glutes"` (CR5 D2: กรอง primary_muscles ที่มี `"glutes"`) */
  category?: string | null;
  /** กรองเฉพาะท่าที่มี glutes ใน primary_muscles (CR5 D2) */
  glutesOnly?: boolean;
  /** กรองอุปกรณ์ (แถว 2 · CR5 D2) */
  equipment?: string | null;
  /** ท่าที่ใช้ล่าสุด (id → timestamp/ลำดับ ยิ่งมากยิ่งล่าสุด · ดันผลที่ตรงขึ้นก่อน) */
  recentIds?: ReadonlyMap<string, number>;
  /** ความถี่การใช้ 90 วัน (id → จำนวนครั้ง · ใช้เรียงเสริมตอนคำค้นว่าง) */
  freq?: ReadonlyMap<string, number>;
  /** แสดงท่าที่เก็บเข้ากรุด้วย (ค่าเริ่มต้น false) */
  includeArchived?: boolean;
  limit?: number;
};

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

type Scored<T> = {
  e: T;
  recentBand: number;
  recentVal: number;
  freqVal: number;
  tier: number;
  popularity: number;
  wordPos: number;
  equip: number;
  words: number;
};

function equipPriority(equip: string | null): number {
  if (equip === "barbell" || equip === "bb") return 0;
  if (equip === "dumbbell" || equip === "db") return 1;
  return 2;
}

function passesFilters(e: SearchableExercise, opts: SearchOptions): boolean {
  if (!opts.includeArchived && e.archived_at) return false;
  const wantGlutes = opts.glutesOnly || opts.category === "glutes";
  if (wantGlutes && !e.primary_muscles?.includes("glutes")) return false;
  if (opts.category && opts.category !== "glutes" && e.category !== opts.category) return false;
  if (opts.equipment && e.equipment !== opts.equipment) return false;
  return true;
}

const popOf = (e: SearchableExercise): number => (typeof e.popularity_rank === "number" ? e.popularity_rank : DEFAULT_POPULARITY);

/** ค้นท่า · คำค้นว่าง = คืนทุกท่าตามตัวกรอง เรียงตาม recent/freq → popularity_rank → ชื่อ */
export function searchExercises<T extends SearchableExercise>(items: readonly T[], query: string, opts: SearchOptions = {}): T[] {
  const qTokens = tokenize(query);
  const q = qTokens.join("");
  const recentIds = opts.recentIds;
  const freq = opts.freq;

  // โหมด Browse (ไม่มีคำค้น)
  if (!q) {
    const browsed: Scored<T>[] = [];
    for (let i = 0; i < items.length; i++) {
      const e = items[i];
      if (!passesFilters(e, opts)) continue;
      const rv = recentIds?.get(e.id) ?? 0;
      const fv = freq?.get(e.id) ?? 0;
      browsed.push({
        e,
        recentBand: rv > 0 || fv > 0 ? 0 : 1,
        recentVal: rv,
        freqVal: fv,
        tier: 0,
        popularity: popOf(e),
        wordPos: 0,
        equip: 0,
        words: 0,
      });
    }
    browsed.sort(
      (a, b) =>
        a.recentBand - b.recentBand ||
        b.recentVal - a.recentVal ||
        b.freqVal - a.freqVal ||
        b.popularity - a.popularity ||
        Number(b.e.owner_user_id !== null) - Number(a.e.owner_user_id !== null) ||
        collator.compare(a.e.name, b.e.name) ||
        (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0),
    );
    const out = browsed.map((s) => s.e);
    return opts.limit ? out.slice(0, opts.limit) : out;
  }

  // โหมด Search: รอบแรกตรวจ Exact / Prefix / Multi-word / Meta / Substring (เตรียม token ครั้งเดียวต่อท่า)
  const scored: Scored<T>[] = [];
  const unmatched: PreparedExercise<T>[] = [];
  const canFuzzy = maxFuzzyDist(q.length) > 0;
  const fuzzyThreshold = opts.limit ? opts.limit : 15;

  const pushScored = (pe: PreparedExercise<T>, score: MatchScore) => {
    const e = pe.e;
    const rv = recentIds?.get(e.id) ?? 0;
    const isRecentNonFuzzy = rv > 0 && score.tier < FUZZY_BASE;
    scored.push({
      e,
      recentBand: isRecentNonFuzzy ? 0 : 1,
      recentVal: isRecentNonFuzzy ? rv : 0,
      freqVal: freq?.get(e.id) ?? 0,
      tier: score.tier,
      popularity: popOf(e),
      wordPos: score.wordPos,
      equip: equipPriority(pe.nameP?.equip ?? null),
      words: pe.nameP?.words.length ?? 0,
    });
  };

  for (let i = 0; i < items.length; i++) {
    const e = items[i];
    if (!passesFilters(e, opts)) continue;
    const pe = prepareExercise(e);
    const match = scoreExact(pe, q, qTokens);
    if (match) pushScored(pe, match);
    else if (canFuzzy && scored.length < fuzzyThreshold) unmatched.push(pe);
  }

  // Early-exit: รัน Fuzzy เฉพาะเมื่อคำค้นยาวพอ และผลตรงยังน้อยกว่าเกณฑ์ (คุมความเร็ว < 15 ms บนคลัง ~1,200 ท่า)
  if (canFuzzy && scored.length < fuzzyThreshold) {
    for (let i = 0; i < unmatched.length; i++) {
      const pe = unmatched[i];
      const f = scoreFuzzy(pe, q, qTokens);
      if (f) pushScored(pe, f);
    }
  }

  scored.sort(
    (a, b) =>
      a.recentBand - b.recentBand ||
      b.recentVal - a.recentVal ||
      a.tier - b.tier ||
      b.popularity - a.popularity ||
      a.wordPos - b.wordPos ||
      Number(b.e.owner_user_id !== null) - Number(a.e.owner_user_id !== null) ||
      a.equip - b.equip ||
      a.words - b.words ||
      a.e.name.length - b.e.name.length ||
      collator.compare(a.e.name, b.e.name) ||
      (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0),
  );
  const out = scored.map((s) => s.e);
  return opts.limit ? out.slice(0, opts.limit) : out;
}
