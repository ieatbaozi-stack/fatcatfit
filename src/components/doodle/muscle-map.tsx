// Minimalist anatomical muscle highlight map (Studio Minimal · CR5 D8 · DESIGN.md)
// Pure inline SVG showing side-by-side front & back human silhouettes, 100% offline.
// Uses only CSS custom properties from globals.css so Light & Soft Charcoal Dark adapt automatically.
// Zero <defs> / IDs -> safe for unlimited simultaneous instances on the same page with zero ID collisions.
// No "use client": works in both Server Components and Client Components.

export const MUSCLE_MAP_REGIONS = [
  "chest",
  "lats",
  "upper_back",
  "lower_back",
  "traps",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "quadriceps",
  "hamstrings",
  "glutes",
  "calves",
  "abductors",
  "adductors",
  "abdominals",
  "neck",
] as const;

export type MuscleMapRegion = (typeof MUSCLE_MAP_REGIONS)[number];

export type MuscleMapProps = {
  primary?: readonly string[] | null;
  secondary?: readonly string[] | null;
  /** "list" = neutral ink/ink-3 (NEVER orange — respects DESIGN.md max 1 orange #F9A03A per screen); "detail" = larger crisp emphasis (can use subtle primary accent or high-contrast ink) */
  variant?: "list" | "detail";
  size?: number;
  /** Optional fallback category when primary/secondary are empty (e.g. cardio/sport/mobility/full_body/other) */
  category?: string | null;
  className?: string;
  label?: string;
};

type CubicSegment = readonly [number, number, number, number, number, number];
type RegionPaths = {
  readonly front?: readonly string[];
  readonly back?: readonly string[];
};

const FRONT_CX = 31;
const BACK_CX = 89;

const VALID_MUSCLES = new Set<string>(MUSCLE_MAP_REGIONS);
const FULL_BODY_CATEGORIES = new Set(["full_body", "cardio", "sport", "mobility"]);

/** Round coordinates cleanly to keep inline SVG markup compact. */
function fmt(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/**
 * Builds a bilaterally symmetric closed SVG path centered on x = 0
 * from a top-center startY down the right contour to bottom-center endY.
 */
function buildSymmetricClosedPath(startY: number, segments: readonly CubicSegment[]): string {
  const parts: string[] = [`M 0 ${fmt(startY)}`];
  for (const [c1x, c1y, c2x, c2y, px, py] of segments) {
    parts.push(`C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(px)} ${fmt(py)}`);
  }
  for (let i = segments.length - 1; i >= 0; i--) {
    const [c1x, c1y, c2x, c2y] = segments[i];
    const prevX = i === 0 ? 0 : segments[i - 1][4];
    const prevY = i === 0 ? startY : segments[i - 1][5];
    parts.push(`C ${fmt(-c2x)} ${fmt(c2y)} ${fmt(-c1x)} ${fmt(c1y)} ${fmt(-prevX)} ${fmt(prevY)}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

/**
 * Mirrors an SVG path across x = 0 (supports M, L, Q, C, Z commands).
 * Ensures exact bilateral symmetry for paired left/right muscle regions.
 */
function mirrorX(d: string): string {
  const tokens = d.trim().split(/\s+/);
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const cmd = tokens[i++];
    out.push(cmd);
    if (cmd === "Z" || cmd === "z") continue;
    const pairs = cmd === "C" ? 3 : cmd === "Q" ? 2 : 1;
    for (let p = 0; p < pairs; p++) {
      const x = Number(tokens[i++]);
      const y = Number(tokens[i++]);
      out.push(fmt(-x), fmt(y));
    }
  }
  return out.join(" ");
}

/** Returns a symmetric [right, left] pair of SVG paths from one right-side contour. */
function pair(rightD: string): readonly [string, string] {
  return [rightD, mirrorX(rightD)] as const;
}

// ---- Base Silhouettes (centered on x = 0, y in [4, 116]) ----

const HEAD_PATH = buildSymmetricClosedPath(4.0, [
  [3.4, 4.0, 5.4, 6.4, 5.4, 10.2],
  [5.4, 13.7, 4.1, 16.5, 2.1, 17.6],
  [1.3, 18.0, 0.7, 18.2, 0.0, 18.2],
]);

const BODY_PATH = buildSymmetricClosedPath(17.6, [
  // Neck & upper shoulder slope
  [1.4, 17.6, 2.5, 17.6, 2.8, 18.2],
  [2.9, 19.8, 3.2, 21.1, 4.6, 21.9],
  [6.8, 22.9, 9.4, 23.3, 12.0, 23.6],
  // Deltoid cap & outer arm
  [14.8, 24.0, 16.5, 25.9, 16.8, 29.4],
  [17.0, 33.0, 17.6, 37.2, 18.4, 41.8],
  [19.0, 45.0, 20.0, 47.8, 20.8, 51.4],
  [21.4, 54.2, 21.6, 56.6, 21.4, 58.6],
  // Minimalist hand silhouette
  [22.5, 60.2, 23.0, 62.6, 22.3, 64.5],
  [21.8, 65.7, 20.4, 65.8, 19.7, 64.6],
  [19.0, 63.4, 18.7, 61.2, 18.3, 58.8],
  // Inner arm & armpit crease
  [17.3, 55.2, 15.9, 51.4, 14.9, 46.8],
  [14.1, 43.0, 13.3, 38.6, 12.5, 34.4],
  [12.1, 32.8, 11.7, 32.5, 11.4, 33.6],
  // Torso ribcage, waist & hip
  [11.1, 37.8, 10.5, 42.2, 9.5, 47.2],
  [9.2, 49.8, 9.6, 52.4, 10.7, 55.2],
  [11.8, 58.2, 12.4, 61.2, 12.3, 65.0],
  // Outer thigh, knee & calf
  [12.1, 70.6, 11.4, 76.6, 10.3, 82.6],
  [9.8, 85.4, 9.6, 88.0, 9.9, 90.6],
  [10.6, 94.0, 10.8, 97.8, 10.0, 101.8],
  [9.3, 105.2, 8.4, 108.2, 8.1, 110.4],
  // Grounded minimalist foot
  [9.2, 112.2, 9.8, 114.0, 9.4, 115.2],
  [8.9, 116.0, 5.1, 116.0, 4.6, 115.2],
  [4.1, 114.2, 4.3, 112.2, 4.8, 110.2],
  // Inner calf, knee & thigh
  [4.6, 107.0, 4.2, 102.8, 3.9, 98.4],
  [3.7, 94.6, 4.1, 91.4, 4.5, 88.4],
  [4.7, 85.6, 4.4, 82.6, 3.8, 78.6],
  [3.0, 73.6, 2.1, 68.6, 1.3, 64.6],
  [1.0, 63.8, 0.5, 63.5, 0.0, 63.5],
]);

// Subtle non-textual orientation cues shown only in "detail" variant (clavicle/knees on front, spine/heels on back)
const FRONT_DETAIL_LINES: readonly string[] = [
  "M -7.6 25.0 Q 0 26.2 7.6 25.0",
  "M -8.2 87.2 Q -7.0 88.2 -5.8 87.2",
  "M 5.8 87.2 Q 7.0 88.2 8.2 87.2",
];

const BACK_DETAIL_LINES: readonly string[] = [
  "M 0 24.4 L 0 55.2",
  "M -8.2 87.6 Q -7.0 86.9 -5.8 87.6",
  "M 5.8 87.6 Q 7.0 86.9 8.2 87.6",
];

// ---- All 17 Normalized Muscle Region Paths (centered on x = 0 per figure) ----

const MUSCLE_PATHS: Record<MuscleMapRegion, RegionPaths> = {
  neck: {
    front: ["M -2.2 18.8 Q 0 19.6 2.2 18.8 L 2.7 23.6 Q 0 24.4 -2.7 23.6 Z"],
    back: ["M -2.3 18.6 Q 0 19.2 2.3 18.6 L 2.6 21.8 Q 0 22.3 -2.6 21.8 Z"],
  },
  traps: {
    front: pair("M 3.3 21.2 C 5.2 22.2 7.6 23.0 10.1 23.6 L 9.0 25.2 C 6.8 24.9 4.7 24.5 3.4 23.8 Z"),
    back: [
      "M -3.0 22.2 C -5.4 22.9 -7.8 23.6 -9.8 24.5 C -8.0 26.8 -5.4 28.6 -3.8 31.4 C -2.4 34.4 -1.2 37.2 0 39.2 C 1.2 37.2 2.4 34.4 3.8 31.4 C 5.4 28.6 8.0 26.8 9.8 24.5 C 7.8 23.6 5.4 22.9 3.0 22.2 Q 0 22.9 -3.0 22.2 Z",
    ],
  },
  shoulders: {
    front: pair(
      "M 10.8 24.3 C 13.5 24.5 15.6 26.3 16.0 29.2 C 16.2 31.4 15.6 33.4 14.2 34.4 C 12.5 33.2 11.4 31.0 10.6 28.4 C 10.2 26.6 10.3 25.1 10.8 24.3 Z",
    ),
    back: pair(
      "M 10.7 24.4 C 13.5 24.6 15.6 26.4 16.0 29.2 C 16.2 31.4 15.5 33.4 14.1 34.3 C 12.4 33.0 11.2 30.8 10.4 28.2 C 10.1 26.5 10.2 25.2 10.7 24.4 Z",
    ),
  },
  chest: {
    front: pair(
      "M 0.9 26.4 C 3.8 26.0 7.4 26.3 9.8 27.6 C 10.7 29.8 10.9 32.8 10.3 35.5 C 9.0 37.1 5.4 37.5 1.4 36.7 C 0.8 34.0 0.7 29.6 0.9 26.4 Z",
    ),
  },
  upper_back: {
    back: pair(
      "M 9.6 27.7 C 10.6 29.5 11.0 32.0 10.7 34.6 C 9.1 36.0 6.2 37.5 3.1 38.3 C 3.8 35.7 4.8 32.8 6.4 30.4 C 7.6 28.9 8.6 28.1 9.6 27.7 Z",
    ),
  },
  lats: {
    front: pair(
      "M 10.5 36.2 C 10.7 38.6 10.1 42.2 9.0 45.6 C 8.0 44.8 7.6 42.4 8.0 38.8 C 8.6 37.4 9.5 36.6 10.5 36.2 Z",
    ),
    back: pair(
      "M 10.6 35.6 C 10.8 38.4 10.0 43.0 8.8 47.2 C 8.0 48.6 7.4 49.4 6.6 49.8 C 5.4 48.0 4.6 45.6 4.0 43.2 C 3.5 41.6 3.3 40.2 3.3 39.4 C 6.2 38.6 8.8 37.2 10.6 35.6 Z",
    ),
  },
  lower_back: {
    back: pair(
      "M 0.9 44.2 C 2.3 44.5 3.6 46.2 4.6 48.6 C 5.6 51.0 6.0 53.4 5.6 54.8 C 4.1 55.2 2.2 55.0 0.9 54.4 Z",
    ),
  },
  abdominals: {
    front: [
      // Upper paired rectus segments
      ...pair("M 0.8 38.7 C 2.8 38.6 5.0 38.9 6.6 39.6 C 6.5 41.1 6.4 42.2 6.2 43.2 C 4.4 43.5 2.4 43.5 0.8 43.2 Z"),
      // Mid paired rectus segments
      ...pair("M 0.8 44.2 C 2.6 44.2 4.6 44.3 6.0 44.6 C 5.9 46.2 5.8 47.6 5.6 48.9 C 3.9 49.2 2.2 49.2 0.8 48.9 Z"),
      // Lower tapered abdominal shield
      "M -5.4 50.0 C -3.2 49.8 3.2 49.8 5.4 50.0 C 5.0 53.0 3.2 56.4 0 58.2 C -3.2 56.4 -5.0 53.0 -5.4 50.0 Z",
    ],
  },
  biceps: {
    front: pair(
      "M 14.8 35.0 C 16.3 35.4 17.3 37.6 17.5 40.6 C 17.6 42.9 17.2 44.8 16.4 45.4 C 15.1 44.6 14.3 42.2 13.8 39.0 C 13.6 37.0 14.0 35.6 14.8 35.0 Z",
    ),
  },
  triceps: {
    back: pair(
      "M 14.8 35.0 C 16.3 35.4 17.4 37.6 17.6 40.6 C 17.7 42.9 17.2 44.8 16.4 45.5 C 15.0 44.7 14.2 42.2 13.8 39.0 C 13.6 37.0 14.0 35.6 14.8 35.0 Z",
    ),
  },
  forearms: {
    front: pair(
      "M 17.0 46.8 C 18.6 46.9 19.7 48.8 20.2 51.8 C 20.6 54.6 20.8 56.8 20.5 58.0 C 19.8 58.4 19.2 58.1 18.8 56.8 C 18.0 54.0 16.9 50.8 16.2 48.2 C 16.1 47.4 16.4 46.9 17.0 46.8 Z",
    ),
    back: pair(
      "M 17.0 46.8 C 18.6 46.9 19.7 48.8 20.2 51.8 C 20.6 54.6 20.8 56.8 20.5 58.0 C 19.8 58.4 19.2 58.1 18.8 56.8 C 18.0 54.0 16.9 50.8 16.2 48.2 C 16.1 47.4 16.4 46.9 17.0 46.8 Z",
    ),
  },
  glutes: {
    back: pair(
      "M 0.9 56.6 C 3.8 56.0 7.2 56.6 9.1 58.8 C 9.8 61.6 9.6 65.2 8.5 67.5 C 6.6 68.7 3.2 68.5 1.2 66.7 C 0.7 64.0 0.7 59.6 0.9 56.6 Z",
    ),
  },
  abductors: {
    front: pair(
      "M 10.6 56.6 C 11.4 58.0 11.8 60.8 11.7 64.2 C 11.6 66.6 11.2 68.4 10.6 69.2 C 9.9 68.0 9.6 65.2 9.7 61.8 C 9.8 59.2 10.1 57.5 10.6 56.6 Z",
    ),
    back: pair(
      "M 10.3 56.8 C 11.3 58.0 11.8 60.6 11.7 63.6 C 11.6 65.4 11.1 66.8 10.5 67.4 C 10.0 65.6 10.0 62.2 9.8 59.0 C 9.8 57.8 9.9 57.2 10.3 56.8 Z",
    ),
  },
  adductors: {
    front: pair(
      "M 2.3 65.0 C 3.4 64.9 4.2 65.6 4.4 67.4 C 4.4 71.0 4.3 74.8 4.1 77.6 C 3.4 75.6 2.8 71.8 2.2 67.4 C 2.1 66.0 2.1 65.3 2.3 65.0 Z",
    ),
    back: pair(
      "M 2.5 68.8 C 3.4 69.0 4.0 69.8 4.2 71.2 C 4.2 74.0 4.1 76.2 3.9 77.8 C 3.3 76.0 2.8 72.8 2.4 70.0 Z",
    ),
  },
  quadriceps: {
    front: pair(
      "M 6.0 61.6 C 7.7 61.8 8.8 63.4 9.2 66.8 C 9.6 69.6 10.6 71.8 10.4 76.4 C 10.1 79.8 9.6 82.6 8.9 84.4 C 7.9 85.2 6.1 85.2 5.4 84.0 C 4.9 80.0 4.9 74.2 5.2 68.0 C 5.4 64.4 5.6 62.4 6.0 61.6 Z",
    ),
  },
  hamstrings: {
    back: pair(
      "M 5.0 69.8 C 7.2 69.6 9.3 69.2 10.4 70.4 C 10.4 75.2 9.8 80.4 8.9 84.4 C 7.9 85.2 6.0 85.2 5.2 84.2 C 4.8 80.0 4.8 74.8 5.0 69.8 Z",
    ),
  },
  calves: {
    front: pair(
      "M 7.8 91.0 C 9.2 91.8 10.0 94.6 9.7 98.2 C 9.3 102.0 8.4 104.8 7.6 106.2 C 6.6 104.0 6.2 99.6 6.4 95.2 C 6.6 92.8 7.1 91.4 7.8 91.0 Z",
    ),
    back: pair(
      "M 7.2 89.6 C 9.0 90.0 10.1 92.6 9.9 96.4 C 9.5 100.6 8.3 104.6 7.0 107.4 C 5.8 104.8 5.0 100.6 4.7 96.4 C 4.6 92.8 5.6 90.0 7.2 89.6 Z",
    ),
  },
};

function normalizeMuscles(list: readonly string[] | null | undefined): Set<MuscleMapRegion> {
  const out = new Set<MuscleMapRegion>();
  if (!list) return out;
  for (const raw of list) {
    const key = raw.trim().toLowerCase();
    if (VALID_MUSCLES.has(key)) out.add(key as MuscleMapRegion);
  }
  return out;
}

export function MuscleMap({
  primary,
  secondary,
  variant = "list",
  size,
  category,
  className,
  label,
}: MuscleMapProps) {
  const resolvedSize = size ?? (variant === "detail" ? 168 : 48);
  const primarySet = normalizeMuscles(primary);
  const secondarySet = normalizeMuscles(secondary);
  // Primary always takes precedence if a muscle appears in both lists.
  for (const m of primarySet) secondarySet.delete(m);

  const hasMuscles = primarySet.size > 0 || secondarySet.size > 0;
  const normalizedCategory = category?.trim().toLowerCase() ?? "";
  const isFullBodyFallback = !hasMuscles && FULL_BODY_CATEGORIES.has(normalizedCategory);
  const fallbackAttr = hasMuscles ? undefined : isFullBodyFallback ? "full-body" : "neutral";

  const trimmedLabel = label?.trim();
  const a11y = trimmedLabel
    ? { role: "img" as const, "aria-label": trimmedLabel }
    : { "aria-hidden": true as const };

  const isDetail = variant === "detail";

  // Studio Minimal color tokens (DESIGN.md D8):
  // - variant="list": STRICTLY monochrome neutral tokens (NEVER --accent / orange).
  // - variant="detail": focused single-exercise sheet uses --accent for primary muscles.
  const primaryFill = isDetail ? "var(--accent)" : "var(--ink)";
  const primaryStroke = isDetail ? "var(--on-accent)" : "none";
  const primaryStrokeOpacity = isDetail ? 0.28 : undefined;
  const primaryStrokeWidth = isDetail ? 0.7 : undefined;

  const secondaryFill = "var(--ink-3)";
  const secondaryFillOpacity = isDetail ? 0.58 : 0.48;
  const secondaryStroke = isDetail ? "var(--line-strong)" : "none";
  const secondaryStrokeWidth = isDetail ? 0.55 : undefined;

  const inactiveStroke = isDetail ? "var(--line)" : "none";
  const inactiveStrokeWidth = isDetail ? 0.6 : undefined;

  const fullBodyFill = isDetail ? "var(--accent)" : "var(--ink-3)";
  const fullBodyFillOpacity = isDetail ? 0.22 : 0.28;
  const fullBodyStroke = isDetail ? "var(--accent)" : "var(--ink-3)";
  const fullBodyStrokeOpacity = isDetail ? 0.72 : 0.52;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 120 120"
      width={resolvedSize}
      height={resolvedSize}
      focusable="false"
      className={className}
      data-variant={variant}
      data-fallback={fallbackAttr}
      {...a11y}
    >
      {/* Base Front + Back human silhouettes */}
      <g
        data-layer="silhouette"
        fill="var(--surface-2)"
        stroke="var(--line-strong)"
        strokeWidth={1.35}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g transform={`translate(${FRONT_CX} 0)`}>
          <path d={HEAD_PATH} />
          <path d={BODY_PATH} />
        </g>
        <g transform={`translate(${BACK_CX} 0)`}>
          <path d={HEAD_PATH} />
          <path d={BODY_PATH} />
        </g>
      </g>

      {/* Subtle full-body wash when category is cardio / sport / mobility / full_body and no muscles specified */}
      {isFullBodyFallback ? (
        <g
          data-layer="full-body-fallback"
          fill={fullBodyFill}
          fillOpacity={fullBodyFillOpacity}
          stroke={fullBodyStroke}
          strokeOpacity={fullBodyStrokeOpacity}
          strokeWidth={1.25}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={BODY_PATH} transform={`translate(${FRONT_CX} 0)`} />
          <path d={BODY_PATH} transform={`translate(${BACK_CX} 0)`} />
        </g>
      ) : null}

      {/* Subtle non-textual Front/Back orientation hairlines in detail view */}
      {isDetail ? (
        <g
          data-layer="orientation"
          fill="none"
          stroke="var(--line)"
          strokeWidth={0.85}
          strokeLinecap="round"
        >
          <g transform={`translate(${FRONT_CX} 0)`}>
            {FRONT_DETAIL_LINES.map((d, idx) => (
              <path key={idx} d={d} />
            ))}
          </g>
          <g transform={`translate(${BACK_CX} 0)`}>
            {BACK_DETAIL_LINES.map((d, idx) => (
              <path key={idx} d={d} />
            ))}
          </g>
        </g>
      ) : null}

      {/* All 17 normalized muscle region groups */}
      <g data-layer="muscles" strokeLinejoin="round" strokeLinecap="round">
        {MUSCLE_MAP_REGIONS.map((muscle) => {
          const isPrimary = primarySet.has(muscle);
          const isSecondary = secondarySet.has(muscle);
          const paths = MUSCLE_PATHS[muscle];

          const fill = isPrimary ? primaryFill : isSecondary ? secondaryFill : "none";
          const fillOpacity = isSecondary ? secondaryFillOpacity : undefined;
          const stroke = isPrimary ? primaryStroke : isSecondary ? secondaryStroke : inactiveStroke;
          const strokeOpacity = isPrimary ? primaryStrokeOpacity : undefined;
          const strokeWidth = isPrimary
            ? primaryStrokeWidth
            : isSecondary
              ? secondaryStrokeWidth
              : inactiveStrokeWidth;

          return (
            <g
              key={muscle}
              data-muscle={muscle}
              data-primary={isPrimary ? "true" : undefined}
              data-secondary={isSecondary ? "true" : undefined}
              fill={fill}
              fillOpacity={fillOpacity}
              stroke={stroke}
              strokeOpacity={strokeOpacity}
              strokeWidth={strokeWidth}
            >
              {paths.front?.map((d, idx) => (
                <path key={`f${idx}`} d={d} transform={`translate(${FRONT_CX} 0)`} />
              ))}
              {paths.back?.map((d, idx) => (
                <path key={`b${idx}`} d={d} transform={`translate(${BACK_CX} 0)`} />
              ))}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
