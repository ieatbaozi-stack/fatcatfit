// @vitest-environment jsdom
// English test descriptions to comply with the i18n gate on src/components.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MuscleMap, MUSCLE_MAP_REGIONS } from "@/components/doodle";

afterEach(cleanup);

const HEX = /#[0-9a-fA-F]{3,8}\b/;
const ALLOWED_TOKENS = new Set([
  "none",
  "currentColor",
  "var(--surface-2)",
  "var(--paper-2)",
  "var(--line)",
  "var(--line-strong)",
  "var(--ink)",
  "var(--ink-2)",
  "var(--ink-3)",
  "var(--accent)",
  "var(--on-accent)",
]);

const svgOf = (container: HTMLElement) => container.querySelector("svg") as SVGSVGElement;

describe("<MuscleMap>", () => {
  it("renders front and back silhouettes plus all 17 normalized muscle regions with valid paths", () => {
    const { container } = render(<MuscleMap primary={["glutes", "quadriceps"]} secondary={["hamstrings"]} />);
    const svg = svgOf(container);
    expect(svg).not.toBeNull();
    expect(svg.getAttribute("viewBox")).toBe("0 0 120 120");

    // Silhouette layer has front + back head & body paths
    const silhouettePaths = svg.querySelectorAll('[data-layer="silhouette"] path');
    expect(silhouettePaths.length).toBe(4);

    // All 17 normalized regions are present and have non-empty valid geometry
    const regionGroups = [...svg.querySelectorAll("[data-muscle]")];
    expect(regionGroups.map((g) => g.getAttribute("data-muscle"))).toEqual([...MUSCLE_MAP_REGIONS]);
    expect(regionGroups).toHaveLength(17);

    for (const group of regionGroups) {
      const paths = [...group.querySelectorAll("path")];
      expect(paths.length, group.getAttribute("data-muscle") ?? "").toBeGreaterThan(0);
      for (const p of paths) {
        const d = p.getAttribute("d") ?? "";
        expect(d).toMatch(/^M\s/);
        expect(d).not.toContain("NaN");
        expect(d).not.toContain("undefined");
      }
    }
  });

  it("highlights primary (glutes, quadriceps) and secondary (hamstrings) muscles with data attributes", () => {
    const { container } = render(
      <MuscleMap primary={["glutes", "quadriceps"]} secondary={["hamstrings", "glutes", "unknown_muscle"]} />,
    );
    const svg = svgOf(container);

    const primaryEls = [...svg.querySelectorAll('[data-primary="true"]')];
    const secondaryEls = [...svg.querySelectorAll('[data-secondary="true"]')];

    expect(primaryEls.map((e) => e.getAttribute("data-muscle")).sort()).toEqual(["glutes", "quadriceps"]);
    // glutes appears in both primary and secondary -> primary takes precedence
    expect(secondaryEls.map((e) => e.getAttribute("data-muscle"))).toEqual(["hamstrings"]);
    expect(svg.hasAttribute("data-fallback")).toBe(false);
  });

  it("variant=list (default) has zero orange accent styling and uses neutral ink tokens", () => {
    const { container } = render(
      <MuscleMap primary={["glutes", "quadriceps"]} secondary={["hamstrings"]} />,
    );
    const svg = svgOf(container);
    const html = container.innerHTML;

    expect(svg.getAttribute("data-variant")).toBe("list");
    expect(svg.getAttribute("width")).toBe("48");
    expect(svg.getAttribute("height")).toBe("48");

    // Strictly zero orange / accent token or literal colors in list mode (DESIGN.md D8)
    expect(html).not.toContain("--accent");
    expect(html).not.toContain("var(--on-accent)");
    expect(html.toLowerCase()).not.toContain("f9a03a");
    expect(html).not.toMatch(HEX);
    expect(html).not.toMatch(/rgba?\(|hsla?\(/);

    const glutes = svg.querySelector('[data-muscle="glutes"]');
    const quads = svg.querySelector('[data-muscle="quadriceps"]');
    const hams = svg.querySelector('[data-muscle="hamstrings"]');
    const chest = svg.querySelector('[data-muscle="chest"]');

    expect(glutes?.getAttribute("fill")).toBe("var(--ink)");
    expect(quads?.getAttribute("fill")).toBe("var(--ink)");
    expect(hams?.getAttribute("fill")).toBe("var(--ink-3)");
    expect(chest?.getAttribute("fill")).toBe("none");
  });

  it("variant=detail highlights primary clearly with accent token and supports custom size/className", () => {
    const { container } = render(
      <MuscleMap
        variant="detail"
        primary={["glutes", "quadriceps"]}
        secondary={["hamstrings"]}
        className="mx-auto"
      />,
    );
    const svg = svgOf(container);
    const html = container.innerHTML;

    expect(svg.getAttribute("data-variant")).toBe("detail");
    expect(svg.getAttribute("width")).toBe("168");
    expect(svg.getAttribute("height")).toBe("168");
    expect(svg.getAttribute("class")).toBe("mx-auto");

    // Only CSS tokens, zero literal hex/rgb/hsl
    expect(html).not.toMatch(HEX);
    expect(html).not.toMatch(/rgba?\(|hsla?\(/);
    for (const [, val] of html.matchAll(/(?:fill|stroke)="([^"]*)"/g)) {
      expect(ALLOWED_TOKENS.has(val), `unexpected color token: ${val}`).toBe(true);
    }

    const glutes = svg.querySelector('[data-muscle="glutes"]');
    const hams = svg.querySelector('[data-muscle="hamstrings"]');
    expect(glutes?.getAttribute("fill")).toBe("var(--accent)");
    expect(hams?.getAttribute("fill")).toBe("var(--ink-3)");
  });

  it("respects explicit size prop for both variants", () => {
    const { container, rerender } = render(<MuscleMap size={56} primary={["chest"]} />);
    expect(svgOf(container).getAttribute("width")).toBe("56");
    expect(svgOf(container).getAttribute("height")).toBe("56");

    rerender(<MuscleMap variant="detail" size={200} primary={["chest"]} />);
    expect(svgOf(container).getAttribute("width")).toBe("200");
    expect(svgOf(container).getAttribute("height")).toBe("200");
  });

  it.each(["full_body", "cardio", "sport", "mobility"])(
    "renders subtle full-body fallback for category=%s when muscles are empty",
    (category) => {
      const { container } = render(<MuscleMap primary={[]} secondary={[]} category={category} />);
      const svg = svgOf(container);
      expect(svg.getAttribute("data-fallback")).toBe("full-body");
      expect(svg.querySelector('[data-layer="full-body-fallback"]')).not.toBeNull();
      expect(svg.querySelectorAll('[data-primary="true"]')).toHaveLength(0);
      expect(svg.querySelectorAll('[data-secondary="true"]')).toHaveLength(0);
      // Still zero orange in default list variant
      expect(container.innerHTML).not.toContain("--accent");
    },
  );

  it("renders clean neutral silhouette when primary/secondary are empty and category is other or omitted", () => {
    const { container, rerender } = render(<MuscleMap />);
    let svg = svgOf(container);
    expect(svg.getAttribute("data-fallback")).toBe("neutral");
    expect(svg.querySelector('[data-layer="silhouette"]')?.querySelectorAll("path").length).toBe(4);
    expect(svg.querySelector('[data-layer="full-body-fallback"]')).toBeNull();
    expect(svg.querySelectorAll('[data-primary="true"]')).toHaveLength(0);
    expect(svg.querySelectorAll('[data-secondary="true"]')).toHaveLength(0);

    rerender(<MuscleMap primary={null} secondary={null} category="other" />);
    svg = svgOf(container);
    expect(svg.getAttribute("data-fallback")).toBe("neutral");
    expect(svg.querySelector('[data-layer="full-body-fallback"]')).toBeNull();
  });

  it("handles accessibility: aria-hidden when label is omitted, role=img + aria-label when label is provided", () => {
    const { container, rerender } = render(<MuscleMap primary={["glutes"]} />);
    let svg = svgOf(container);
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.hasAttribute("role")).toBe(false);
    expect(svg.hasAttribute("aria-label")).toBe(false);

    rerender(<MuscleMap primary={["glutes"]} label="Glutes and hamstrings" />);
    svg = svgOf(container);
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe("Glutes and hamstrings");
    expect(svg.hasAttribute("aria-hidden")).toBe(false);
  });

  it("renders multiple instances on the same page with zero duplicate SVG IDs", () => {
    const { container } = render(
      <>
        <MuscleMap primary={["chest"]} secondary={["triceps", "shoulders"]} />
        <MuscleMap primary={["lats", "upper_back"]} secondary={["biceps", "forearms"]} />
        <MuscleMap variant="detail" primary={["glutes", "quadriceps"]} secondary={["hamstrings", "calves"]} />
        <MuscleMap category="cardio" />
      </>,
    );
    const ids = [...container.querySelectorAll("[id]")].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(container.querySelectorAll("svg")).toHaveLength(4);
  });
});
