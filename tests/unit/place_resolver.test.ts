import { describe, expect, it } from "vitest";
import { resolvePlaceFromLocationTokens } from "../../src/geo/place_resolver";
import mockIndex from "../fixtures/uk_places_index_mock.json";

describe("resolvePlaceFromLocationTokens", () => {
  it("falls back to London when a sub-region is missing", () => {
    const result = resolvePlaceFromLocationTokens(
      ["West London", "London"],
      mockIndex,
    );

    expect(result.kind).toBe("resolved");
    if (result.kind === "resolved") {
      expect(result.chosenName).toBe("London");
    }
  });

  it("disambiguates using a county token", () => {
    const result = resolvePlaceFromLocationTokens(
      ["Newbury", "Berkshire"],
      mockIndex,
    );

    expect(result.kind).toBe("resolved");
    if (result.kind === "resolved") {
      expect(result.chosenName).toBe("Newbury");
      expect(result.lat).toBeCloseTo(51.4017, 4);
    }
  });

  it("returns the first candidate when no disambiguation matches", () => {
    const result = resolvePlaceFromLocationTokens(
      ["Harrow", "Middlesex"],
      mockIndex,
    );

    expect(result.kind).toBe("resolved");
    if (result.kind === "resolved") {
      expect(result.chosenName).toBe("Harrow");
      expect(result.lat).toBeCloseTo(51.579, 4);
    }
  });

  it.each([
    ["Cambridge", "Cambridgeshire", 52.2],
    ["Newport", "Newport", 51.58],
    ["Croydon", "Greater London", 51.37],
    ["Oxford", "Oxfordshire", 51.75],
    ["Newcastle", "North East", 54.98],
    ["Hull", "City of Kingston upon Hull", 53.75],
  ])("prefers the city or town called %s over smaller namesakes", (name, area, lat) => {
    const result = resolvePlaceFromLocationTokens([name]);

    expect(result).toMatchObject({ kind: "resolved", area });
    if (result.kind === "resolved") {
      expect(result.lat).toBeCloseTo(lat, 0);
    }
  });

  it("shows the name that was asked for when the index uses the other language", () => {
    expect(resolvePlaceFromLocationTokens(["bridgend", "Wales"])).toMatchObject({
      chosenName: "Pen-y-bont ar Ogwr",
      displayName: "Bridgend",
    });
  });

  it("still lets a county pick a smaller namesake", () => {
    const result = resolvePlaceFromLocationTokens(["Cambridge", "Gloucestershire"]);
    expect(result).toMatchObject({ kind: "resolved", area: "Gloucestershire" });
    expect(resolvePlaceFromLocationTokens(["Newcastle", "Staffordshire"])).toMatchObject({
      chosenName: "Newcastle-under-Lyme",
    });
  });

  it("returns unresolved when tokens are empty", () => {
    const result = resolvePlaceFromLocationTokens([], mockIndex);
    expect(result).toEqual({ kind: "unresolved", why: "No location tokens provided" });
  });
});
