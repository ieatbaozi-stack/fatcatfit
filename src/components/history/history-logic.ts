// Pure logic for the History tab and detail view (R3b · UX 20.1–20.2) — no React/DOM
// Handles session merging, month grouping, chronological PR replay, set value formatting, and duration parsing.

import { isLoadMode, isTrackType, type LoadMode, type TrackType } from "@/lib/data/shared/exercise-meta";
import type { WirePlace } from "@/lib/data/shared/sync";
import { computeSetDerived, isValidTimeZone, isWorkingSet, setRecordDataSchema, validateSetFields, type ExerciseBests, type SetKind, type WireSession, type WireSessionExercise, type WireSet } from "@/lib/data/shared/workout";
import { addSetToBests, bySetOrder, emptyBests, recordsFor, type StatKind, type StatSet } from "@/lib/stats/bests";
import type { SetValues } from "@/lib/offline/session";
import { formatClock } from "@/lib/offline/timer";
import { columnsOf, fmtNum, getField, onlyColumns, unitLabel, valuesFromWire, type DisplayUnits, type PadTarget } from "@/components/log/set-logic";

const GREGORY_TH = "th-TH-u-ca-gregory-nu-latn";
const EN_DATE = "en-US";
const EN_SHORT = "en-GB";

/** Sort comparator: newest-first (local_date DESC, started_at DESC, id DESC) */
export function compareSessionsDesc(a: WireSession, b: WireSession): number {
  if (a.local_date !== b.local_date) return a.local_date > b.local_date ? -1 : 1;
  if (a.started_at !== b.started_at) return a.started_at > b.started_at ? -1 : 1;
  return a.id > b.id ? -1 : a.id < b.id ? 1 : 0;
}

/** Sort comparator: oldest-first (local_date ASC, started_at ASC, id ASC) */
export function compareSessionsAsc(a: WireSession, b: WireSession): number {
  return -compareSessionsDesc(a, b);
}

/** Merge recent sessions (snapshot + overlay) with paginated older sessions; keep only finished, deduplicated, newest-first */
export function mergeHistorySessions(recent: readonly WireSession[], older: readonly WireSession[]): WireSession[] {
  const byId = new Map<string, WireSession>();
  for (const s of older) {
    if (s.ended_at !== null) byId.set(s.id, s);
  }
  // Recent sessions win on duplicates because they include live outbox overlays
  for (const s of recent) {
    if (s.ended_at !== null) byId.set(s.id, s);
  }
  return [...byId.values()].sort(compareSessionsDesc);
}

export type MonthGroup = {
  key: string;
  label: string;
  sessions: WireSession[];
};

/** Format YYYY-MM as localized month + Gregorian year (e.g. "พฤศจิกายน 2026" / "November 2026") */
export function formatMonthHeading(monthKey: string, locale: string): string {
  const [yStr, mStr] = monthKey.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return monthKey;
  const date = new Date(Date.UTC(year, month - 1, 15, 12, 0, 0));
  return new Intl.DateTimeFormat(locale === "th" ? GREGORY_TH : EN_DATE, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Group newest-first sessions by YYYY-MM */
export function groupSessionsByMonth(sessions: readonly WireSession[], locale: string): MonthGroup[] {
  const groups: MonthGroup[] = [];
  const byKey = new Map<string, MonthGroup>();
  for (const s of sessions) {
    const key = s.local_date.slice(0, 7);
    let g = byKey.get(key);
    if (!g) {
      g = { key, label: formatMonthHeading(key, locale), sessions: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    g.sessions.push(s);
  }
  return groups;
}

/** Extract numeric day ("15") and short weekday ("อา" / "Sun") from YYYY-MM-DD */
export function formatCardDay(localDate: string, locale: string): { day: string; weekday: string } {
  const [yStr, mStr, dStr] = localDate.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const dayNum = Number(dStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(dayNum)) {
    return { day: localDate, weekday: "" };
  }
  const utcNoon = new Date(Date.UTC(year, month - 1, dayNum, 12, 0, 0));
  const tag = locale === "th" ? GREGORY_TH : EN_DATE;
  const weekday = new Intl.DateTimeFormat(tag, { weekday: "short", timeZone: "UTC" }).format(utcNoon);
  return { day: String(dayNum), weekday };
}

/** Format session date + start–end time for the detail screen (e.g. "อา 15 พ.ย. 2026 · 17:05–17:57") */
export function formatDetailDateTime(session: Pick<WireSession, "local_date" | "started_at" | "ended_at" | "time_zone">, locale: string): string {
  const [yStr, mStr, dStr] = session.local_date.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const dayNum = Number(dStr);
  const tag = locale === "th" ? GREGORY_TH : EN_SHORT;
  const datePart =
    Number.isFinite(year) && Number.isFinite(month) && Number.isFinite(dayNum)
      ? new Intl.DateTimeFormat(tag, {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(Date.UTC(year, month - 1, dayNum, 12, 0, 0)))
      : session.local_date;

  const tz = isValidTimeZone(session.time_zone) ? session.time_zone : undefined;
  const fmtClock = (iso: string | null) => {
    if (!iso) return "";
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    return new Intl.DateTimeFormat(tag, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      ...(tz ? { timeZone: tz } : {}),
    }).format(ms);
  };

  const start = fmtClock(session.started_at);
  const end = fmtClock(session.ended_at);
  if (start && end) return `${datePart} · ${start}–${end}`;
  if (start) return `${datePart} · ${start}`;
  return datePart;
}

/** Duration in minutes (underMin = true when < 60 seconds) */
export function sessionDurationMinutes(session: Pick<WireSession, "started_at" | "ended_at">): { underMin: boolean; minutes: number } {
  const start = Date.parse(session.started_at);
  const end = session.ended_at ? Date.parse(session.ended_at) : start;
  const diffMs = Math.max(0, Number.isFinite(end - start) ? end - start : 0);
  const minutes = Math.floor(diffMs / 60_000);
  return { underMin: minutes < 1, minutes };
}

/** Exercise and set counts for the list card (all sets including warmup count per R3 D2) */
export function sessionSummaryCounts(session: Pick<WireSession, "exercises">): { exercises: number; sets: number } {
  const sets = session.exercises.reduce((sum, ex) => sum + ex.sets.length, 0);
  return { exercises: session.exercises.length, sets };
}

/** Unique exercise categories in position order (for reusing titleOfCategories from session-title.ts) */
export function wireSessionCategories(
  session: Pick<WireSession, "exercises">,
  categoryOf: (exerciseId: string) => string | undefined,
): string[] {
  const out: string[] = [];
  for (const ex of [...session.exercises].sort((a, b) => a.position - b.position)) {
    const c = categoryOf(ex.exercise_id);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

/** Set labels ("W" | "D" | "F" | "1".."N") sorted by position (normal sets numbered sequentially) */
export function wireSetLabels(sets: readonly Pick<WireSet, "id" | "position" | "set_kind">[]): Map<string, string> {
  const out = new Map<string, string>();
  let n = 0;
  for (const s of [...sets].sort((a, b) => a.position - b.position)) {
    out.set(s.id, s.set_kind === "warmup" ? "W" : s.set_kind === "drop" ? "D" : s.set_kind === "failure" ? "F" : String(++n));
  }
  return out;
}

function wireSetToStatSet(s: WireSet): StatSet {
  // Fallback to computeSetDerived if SI fields are missing on any synthetic/overlaid set
  const derived =
    (s.weight_input !== null && s.weight_kg === null) ||
    (s.distance_input !== null && s.distance_m === null)
      ? computeSetDerived({
          weight_input: s.weight_input,
          weight_unit: (s.weight_unit as "kg" | "lb" | null) ?? null,
          distance_input: s.distance_input,
          distance_unit: (s.distance_unit as "km" | "mi" | null) ?? null,
          speed_input: s.speed_input,
          speed_unit: (s.speed_unit as "kmh" | "mph" | null) ?? null,
        })
      : null;

  return {
    id: s.id,
    completed_at: s.completed_at,
    position: s.position,
    set_kind: s.set_kind,
    weight_kg: s.weight_kg ?? derived?.weight_kg ?? null,
    reps: s.reps,
    duration_s: s.duration_s,
    distance_m: s.distance_m ?? derived?.distance_m ?? null,
    incline_pct: s.incline_pct,
  };
}

export type HistoryPrResult = {
  /** IDs of working sets that strictly beat prior history bests */
  prSetIds: Set<string>;
  /** IDs of finished sessions containing at least one PR set */
  prSessionIds: Set<string>;
};

/**
 * Chronologically replay finished sessions (oldest -> newest) using `src/lib/stats/bests.ts`.
 * - Warmup sets never earn a star and do not update bests.
 * - First session containing working sets for an exercise does NOT earn a star (R3 D3).
 * - Subsequent working sets strictly beating prior bests earn a star.
 * - Recomputes immediately when sets are edited/deleted retroactively.
 */
export function computeHistoryPrs(
  sessions: readonly WireSession[],
  currentKinds?: ReadonlyMap<string, StatKind>,
): HistoryPrResult {
  const prSetIds = new Set<string>();
  const prSessionIds = new Set<string>();
  const stateByEx = new Map<string, { hasPriorWorking: boolean; bests: ExerciseBests }>();

  const chronological = sessions.filter((s) => s.ended_at !== null).sort(compareSessionsAsc);

  for (const session of chronological) {
    // Group exercises by exercise_id within the same session so the first session never beats itself
    const exercisesByExId = new Map<string, WireSessionExercise[]>();
    for (const ex of [...session.exercises].sort((a, b) => a.position - b.position)) {
      const list = exercisesByExId.get(ex.exercise_id) ?? [];
      list.push(ex);
      exercisesByExId.set(ex.exercise_id, list);
    }

    for (const [exerciseId, exRows] of exercisesByExId) {
      const curKind = currentKinds?.get(exerciseId);
      const state = stateByEx.get(exerciseId) ?? { hasPriorWorking: false, bests: emptyBests() };
      const priorHasWorking = state.hasPriorWorking;
      let bests = state.bests;
      let sessionHadWorking = false;

      for (const ex of exRows) {
        if (!isTrackType(ex.track_type) || !isLoadMode(ex.load_mode)) continue;
        // Contract: ignore sets whose copied track_type/load_mode no longer matches current exercise definition
        if (curKind && (curKind.track_type !== ex.track_type || curKind.load_mode !== ex.load_mode)) continue;

        const kind: StatKind = { track_type: ex.track_type, load_mode: ex.load_mode };
        const sets = [...ex.sets].map(wireSetToStatSet).sort(bySetOrder);

        for (const statSet of sets) {
          if (isWorkingSet(statSet.set_kind)) sessionHadWorking = true;
          const records = priorHasWorking ? recordsFor(kind, bests, statSet) : [];
          if (records.length > 0) {
            prSetIds.add(statSet.id);
            prSessionIds.add(session.id);
          }
          bests = addSetToBests(kind, bests, statSet);
        }
      }

      stateByEx.set(exerciseId, {
        hasPriorWorking: priorHasWorking || sessionHadWorking,
        bests,
      });
    }
  }

  return { prSetIds, prSessionIds };
}

export type HistoryFormatLabels = {
  bodyweightOnly: string;
  repsCount: (count: number) => string;
  inclineLabel: (pct: string) => string;
  perSide: string;
};

/** Format a WireSet in the user's current profile display units (UX 20.2 · R3 D6) */
export function formatHistorySetValue(
  trackType: TrackType,
  loadMode: LoadMode,
  set: WireSet,
  units: DisplayUnits,
  locale: string,
  labels: HistoryFormatLabels,
  isUnilateral = false,
): string {
  const v = valuesFromWire(set, units);
  const wNum = v.weight_input !== null ? fmtNum(v.weight_input, locale, 2) : null;
  const wUnit = unitLabel(v.weight_unit ?? units.weight);
  const wText = wNum !== null ? `${wNum} ${wUnit}` : null;
  const repsText = v.reps !== null ? fmtNum(v.reps, locale, 0) : null;
  const timeText = v.duration_s !== null ? formatClock(v.duration_s) : null;
  const distText =
    v.distance_input !== null
      ? `${v.distance_input.toLocaleString(locale === "th" ? "th-TH-u-nu-latn" : "en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })} ${unitLabel(v.distance_unit ?? units.distance)}`
      : null;
  const speedText = v.speed_input !== null ? `${fmtNum(v.speed_input, locale, 1)} ${unitLabel(v.speed_unit ?? units.speed)}` : null;
  const incText = v.incline_pct !== null ? labels.inclineLabel(fmtNum(v.incline_pct, locale, 1)) : null;

  let main = "";
  switch (trackType) {
    case "weight_reps": {
      let wt: string | null = wText;
      if (loadMode === "bodyweight_plus") {
        wt = v.weight_input !== null && v.weight_input > 0 ? `+${wText}` : labels.bodyweightOnly;
      } else if (loadMode === "assisted") {
        wt = wText !== null ? `−${wText}` : null;
      }
      main = [wt, repsText !== null ? `× ${repsText}` : null].filter(Boolean).join(" ");
      break;
    }
    case "reps_only":
      main = v.reps !== null ? labels.repsCount(v.reps) : "";
      break;
    case "duration":
      main = timeText ?? "";
      break;
    case "distance_duration":
      main = [distText, timeText].filter(Boolean).join(" · ");
      break;
    case "weight_duration":
      main = [wText, timeText].filter(Boolean).join(" · ");
      break;
    case "incline_speed_duration":
      main = [speedText, incText, timeText].filter(Boolean).join(" · ");
      break;
  }

  if (isUnilateral && main && trackType !== "distance_duration" && trackType !== "incline_speed_duration") {
    return `${main} ${labels.perSide}`;
  }
  return main;
}

/**
 * Parse a human-entered duration string for retroactive set editing:
 * - "" -> null
 * - "90" -> 90
 * - "1:30" -> 90
 * - "1:05:30" -> 3930
 * - invalid -> NaN
 */
export function parseDurationText(raw: string): number | null {
  const s = raw.trim();
  if (s === "") return null;
  if (/^\d+$/.test(s)) return Number(s);
  const parts = s.split(":");
  if (parts.length === 2 && /^\d+$/.test(parts[0]) && /^\d{1,2}$/.test(parts[1])) {
    const m = Number(parts[0]);
    const sec = Number(parts[1]);
    return sec < 60 ? m * 60 + sec : Number.NaN;
  }
  if (parts.length === 3 && /^\d+$/.test(parts[0]) && /^\d{1,2}$/.test(parts[1]) && /^\d{1,2}$/.test(parts[2])) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const sec = Number(parts[2]);
    return m < 60 && sec < 60 ? h * 3600 + m * 60 + sec : Number.NaN;
  }
  return Number.NaN;
}

export type OlderSessionEdit =
  | { kind: "deleteSession"; sessionId: string }
  | { kind: "changePlace"; sessionId: string; place: Pick<WirePlace, "id" | "name"> }
  | { kind: "updateSet"; sessionId: string; set: WireSet }
  | { kind: "deleteSet"; sessionId: string; setId: string };

/** Optimistically apply retroactive edits/deletes to paginated >60d sessions kept in React state */
export function applyOlderSessionEdit(older: readonly WireSession[], edit: OlderSessionEdit): WireSession[] {
  switch (edit.kind) {
    case "deleteSession":
      return older.filter((s) => s.id !== edit.sessionId);
    case "changePlace":
      return older.map((s) =>
        s.id === edit.sessionId ? { ...s, place_id: edit.place.id, place_name: edit.place.name, place_deleted: false } : s,
      );
    case "updateSet":
      return older.map((s) =>
        s.id === edit.sessionId
          ? {
              ...s,
              exercises: s.exercises.map((ex) =>
                ex.id === edit.set.session_exercise_id
                  ? { ...ex, sets: ex.sets.map((st) => (st.id === edit.set.id ? edit.set : st)) }
                  : ex,
              ),
            }
          : s,
      );
    case "deleteSet":
      return older.map((s) =>
        s.id === edit.sessionId
          ? {
              ...s,
              exercises: s.exercises.map((ex) =>
                ex.sets.some((st) => st.id === edit.setId) ? { ...ex, sets: ex.sets.filter((st) => st.id !== edit.setId) } : ex,
              ),
            }
          : s,
      );
  }
}

// ---------------- R3b.1: Inline NumPad Drafts & Navigation ----------------

export type SetDraft = {
  kind: SetKind;
  values: SetValues;
};

/** Baseline draft values for a WireSet converted to current profile units */
export function draftBaseOf(set: WireSet, trackType: TrackType, units: DisplayUnits): SetDraft {
  return {
    kind: set.set_kind,
    values: onlyColumns(valuesFromWire(set, units), trackType),
  };
}

/** True when kind or any displayed column differs from the baseline set */
export function isSetDraftDirty(base: SetDraft, draft: SetDraft, trackType: TrackType): boolean {
  if (base.kind !== draft.kind) return true;
  for (const f of columnsOf(trackType)) {
    if (getField(base.values, f) !== getField(draft.values, f)) return true;
  }
  return false;
}

/** Strict wire payload for `writeEntity("set_record", ...)` */
export function buildSetPayload(set: WireSet, draft: SetDraft, trackType: TrackType) {
  const cleaned = onlyColumns(draft.values, trackType);
  return {
    session_exercise_id: set.session_exercise_id,
    position: set.position,
    set_kind: draft.kind,
    completed_at: set.completed_at,
    weight_input: cleaned.weight_input,
    weight_unit: cleaned.weight_unit,
    reps: cleaned.reps,
    duration_s: cleaned.duration_s,
    distance_input: cleaned.distance_input,
    distance_unit: cleaned.distance_unit,
    speed_input: cleaned.speed_input,
    speed_unit: cleaned.speed_unit,
    incline_pct: cleaned.incline_pct,
  };
}

/** True when draft passes strict schema and D4 track_type/load_mode range validation */
export function isSetDraftValid(set: WireSet, draft: SetDraft, trackType: TrackType, loadMode: LoadMode): boolean {
  const payload = buildSetPayload(set, draft, trackType);
  const parsed = setRecordDataSchema.safeParse(payload);
  if (!parsed.success) return false;
  return validateSetFields(parsed.data, trackType, loadMode).length === 0;
}

/** Next editable numeric cell across columns -> sets -> exercises (null at the very end) */
export function nextHistoryPadTarget(
  exercises: readonly Pick<WireSessionExercise, "id" | "position" | "track_type" | "sets">[],
  cur: PadTarget,
): PadTarget | null {
  const flat: PadTarget[] = [];
  for (const ex of [...exercises].sort((a, b) => a.position - b.position)) {
    const track: TrackType = isTrackType(ex.track_type) ? ex.track_type : "weight_reps";
    const cols = columnsOf(track);
    for (const s of [...ex.sets].sort((a, b) => a.position - b.position)) {
      for (const f of cols) {
        flat.push({ exId: ex.id, setId: s.id, field: f });
      }
    }
  }
  const idx = flat.findIndex((t) => t.exId === cur.exId && t.setId === cur.setId && t.field === cur.field);
  if (idx < 0 || idx + 1 >= flat.length) return null;
  return flat[idx + 1];
}
