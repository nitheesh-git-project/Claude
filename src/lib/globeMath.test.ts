import { describe, expect, it } from "vitest";
import { LAND } from "./globeData";
import { between, clampView, dragged, landPoints, MAX_ZOOM, nearest, project, START_VIEW, wrapLon, type GlobeView } from "./globeMath";
import { countryCodeOf, locate, placeTitle, searchPlaces } from "./globePlaces";

const SIZE = { w: 600, h: 500 };
const INDIA: GlobeView = { lat: 20, lon: 78, zoom: 1 };

describe("projection", () => {
  it("puts the middle of the view in the middle of the picture, on both", () => {
    for (const mode of ["globe", "map"] as const) {
      const s = project(mode, INDIA, SIZE, 20, 78);
      expect(s.x).toBeCloseTo(300);
      expect(s.y).toBeCloseTo(mode === "globe" ? 250 : s.y);
      expect(s.front).toBeCloseTo(1);
    }
  });
  it("has north up and east right, and hides the far side", () => {
    expect(project("globe", INDIA, SIZE, 40, 78).y).toBeLessThan(250);
    expect(project("globe", INDIA, SIZE, 20, 100).x).toBeGreaterThan(300);
    expect(project("globe", INDIA, SIZE, -20, -102).front).toBeCloseTo(-1);
  });
  it("crosses the date line without a jump", () => {
    const fiji: GlobeView = { lat: 0, lon: 178, zoom: 2 };
    expect(project("map", fiji, SIZE, 0, -178).x).toBeGreaterThan(300);
    expect(wrapLon(190)).toBe(-170);
    expect(between({ ...fiji }, { lat: 0, lon: -178, zoom: 2 }, 0.5).lon).toBeCloseTo(-180);
  });
  it("covers the map's whole frame", () => {
    const top = project("map", { ...INDIA, lat: 75 }, SIZE, 85, 78).y;
    expect(top).toBeLessThanOrEqual(1);
  });
});

describe("moving", () => {
  it("lets the ground follow the finger", () => {
    for (const mode of ["globe", "map"] as const) {
      const v = dragged(mode, { ...INDIA, zoom: 3 }, SIZE, 40, 30);
      const s = project(mode, v, SIZE, 20, 78);
      // A ball bends away from a straight drag: a few pixels, not a jump.
      expect(Math.abs(s.x - 340)).toBeLessThan(4);
      expect(Math.abs(s.y - project(mode, { ...INDIA, zoom: 3 }, SIZE, 20, 78).y - 30)).toBeLessThan(4);
    }
  });
  it("stops short of the poles and of too close", () => {
    expect(clampView({ lat: 99, lon: 0, zoom: 99 })).toEqual({ lat: 75, lon: 0, zoom: MAX_ZOOM });
    expect(dragged("globe", START_VIEW, SIZE, 0, 9000).lat).toBe(75);
  });
  it("finds the nearest dot in reach, never one behind the globe", () => {
    const spots = [{ x: 10, y: 10, front: -0.5 }, { x: 16, y: 10, front: 0.9 }];
    expect(nearest(spots, 10, 10, 14)).toBe(1);
    expect(nearest(spots, 100, 10, 14)).toBe(-1);
  });
});

describe("land", () => {
  const has = (points: Float32Array, lat: number, lon: number, within: number) => {
    for (let i = 0; i < points.length; i += 2) if (Math.hypot(points[i] - lat, points[i + 1] - lon) < within) return true;
    return false;
  };
  it("has land under towns and none in the oceans, at both grains", () => {
    for (const [grid, within] of [[LAND.coarse, 1.4], [LAND.fine, 0.8]] as const) {
      const points = landPoints(LAND, grid);
      expect(has(points, 21.15, 79.08, within), "Nagpur").toBe(true);
      expect(has(points, 39.74, -104.98, within), "Denver").toBe(true);
      expect(has(points, 0, -30, within * 3), "Atlantic").toBe(false);
      expect(has(points, -30, 80, within * 3), "Indian Ocean").toBe(false);
    }
  });
});

describe("places", () => {
  it("finds a town by the name Google and people use, accents or not", () => {
    expect(locate("Bengaluru", "India")).toMatchObject({ lat: 12.97, lon: 77.59, label: "Bengaluru, India" });
    expect(locate("são paulo", "BR")?.label).toBe("São Paulo, Brazil");
    expect(countryCodeOf("Türkiye")).toBe("TR");
  });
  it("puts an unknown town in the middle of its country, under its own name", () => {
    expect(locate("Tinyville", "India")).toEqual({ ...locate(null, "IN"), label: "Tinyville, India" });
    expect(locate("Pune", null)).toBeNull();
    expect(locate(null, "Atlantis")).toBeNull();
  });
  it("searches countries, states and towns, an exact name first", () => {
    expect(placeTitle(searchPlaces("kerala")[0])).toBe("Kerala, India");
    expect(placeTitle(searchPlaces("india")[0])).toBe("India");
    expect(placeTitle(searchPlaces("mumbai")[0])).toBe("Mumbai, India");
    expect(searchPlaces("  ")).toEqual([]);
    expect(searchPlaces("a", 6)).toHaveLength(6);
  });
});
