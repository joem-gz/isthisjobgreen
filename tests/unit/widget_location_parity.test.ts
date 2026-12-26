import { describe, expect, it } from "vitest";
import {
  createWidgetService,
  WidgetScoreRequest,
  WidgetScoreResponse,
} from "../../server/widget_service";
import { classifyLocation } from "../../src/geo/location_classifier";
import { resolvePlaceFromLocationTokens } from "../../src/geo/place_resolver";

// The widget used to resolve place names in the browser and send lat/lon. It now
// sends only locationName; these tests pin that the server yields the same result.
function legacyClientRequest(locationName: string): WidgetScoreRequest | null {
  const classification = classifyLocation(locationName);
  if (classification.kind !== "place") {
    return null;
  }
  const resolved = resolvePlaceFromLocationTokens(classification.tokens);
  if (resolved.kind === "unresolved") {
    return null;
  }
  return { locationName: resolved.chosenName, lat: resolved.lat, lon: resolved.lon };
}

function score(request: WidgetScoreRequest) {
  const service = createWidgetService({
    partners: [{ key: "valid", name: "Test", origins: ["*"] }],
  });
  const result = service.handleScoreRequest(
    { title: "Analyst", employer: "Acme", remoteFlag: false, ...request },
    { apiKey: "valid", origin: null, ip: "127.0.0.1" },
  );
  expect(result.status).toBe(200);
  return result.body as WidgetScoreResponse;
}

/** Only a lookup by name can add the county label; everything else must match. */
function withoutArea(response: WidgetScoreResponse) {
  return { ...response, place: response.place && { ...response.place, area: undefined } };
}

describe("widget server-side location resolution parity", () => {
  it.each([
    "London",
    "Manchester",
    "Bristol, UK",
    "Leeds, West Yorkshire",
    "Edinburgh, Scotland",
    "Cardiff",
  ])("scores %s the same as client-resolved coordinates", (locationName) => {
    const legacy = legacyClientRequest(locationName);
    expect(legacy).not.toBeNull();

    const serverResolved = score({ locationName });
    expect(serverResolved).toMatchObject({ status: "ok" });
    expect(withoutArea(serverResolved)).toEqual(
      withoutArea(score(legacy as WidgetScoreRequest)),
    );
  });

  it("reports unresolvable places as no-data, matching the old local result", () => {
    expect(legacyClientRequest("Atlantis")).toBeNull();
    expect(score({ locationName: "Atlantis" })).toEqual({
      status: "no_data",
      badgeText: "No data",
      reason: "Cannot resolve place",
    });
  });
});
