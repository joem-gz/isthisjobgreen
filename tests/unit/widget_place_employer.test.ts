import { describe, expect, it } from "vitest";
import { createPayGapLookup, loadPayGapSnapshot } from "../../server/gender_pay_gap";
import { loadSbtiSnapshot } from "../../server/sbti_snapshot";
import { loadTravelData } from "../../server/travel_data";
import { createWidgetEmployerLookup } from "../../server/widget_employer";
import {
  createWidgetService,
  WidgetScoreRequest,
  WidgetScoreResponse,
} from "../../server/widget_service";

const service = createWidgetService(
  {
    partners: [
      {
        key: "valid",
        name: "Test",
        origins: ["*"],
        rateLimit: { windowMs: 60_000, max: 1_000 },
      },
    ],
  },
  {
    travelData: loadTravelData(),
    lookupEmployer: createWidgetEmployerLookup(
      loadSbtiSnapshot(),
      createPayGapLookup(loadPayGapSnapshot()),
    ),
  },
);

function score(request: WidgetScoreRequest): WidgetScoreResponse {
  const result = service.handleScoreRequest(request, {
    apiKey: "valid",
    origin: null,
    ip: "127.0.0.1",
  });
  expect(result.status).toBe(200);
  return result.body as WidgetScoreResponse;
}

describe("widget API place", () => {
  it("returns where the job is, with its nearest station", () => {
    expect(score({ locationName: "Cambridge" })).toMatchObject({
      status: "ok",
      place: {
        name: "Cambridge",
        area: "Cambridgeshire",
        station: { name: "Cambridge" },
      },
    });
  });

  it.each([
    ["M14", "M14"],
    ["m14", "M14"],
    ["M14 5TQ", "M14"],
    ["Manchester, M14", "M14"],
    ["London, EC1", "EC1"],
  ])("resolves postcode districts in %s", (locationName, name) => {
    expect(score({ locationName }).place?.name).toBe(name);
  });

  it("falls back to a station name for places the OS index does not list", () => {
    expect(score({ locationName: "Canary Wharf" }).place).toMatchObject({
      name: "Canary Wharf",
      station: { km: 0 },
    });
  });

  it("leaves the place out when there is nothing to commute to", () => {
    expect(score({ locationName: "Remote" }).place).toBeUndefined();
    expect(score({ locationName: "Atlantis" }).place).toBeUndefined();
    expect(score({ locationName: "ZZ99" }).place).toBeUndefined();
  });

  it("omits a station when none is close enough to use", () => {
    const place = score({ locationName: "Stornoway" }).place;
    expect(place?.name).toBe("Stornoway");
    expect(place).not.toHaveProperty("station");
  });
});

describe("widget API employer signals", () => {
  it("reports an approved science-based target", () => {
    expect(
      score({ locationName: "London", employer: "Octopus Energy Ltd" }).employerSignals,
    ).toEqual({
      name: "Octopus Energy Ltd",
      target: "set",
      matchedName: "Octopus Energy Group Limited",
      matchConfidence: "exact",
      alignment: "1.5°C",
      nearTermYear: 2034,
      netZeroYear: 2040,
      payGap: {
        // Not the parent, Octopus Energy Group Limited, which files its own report.
        reportedBy: "Octopus Energy Limited",
        matchConfidence: "exact",
        medianPercent: 1.3,
        typicalPercent: 8,
        reportYear: "2025-26",
        employees: "1,000 to 4,999",
      },
    });
  });

  it("says when an employer is not on the list, and stays quiet without one", () => {
    expect(score({ locationName: "London", employer: "Bob's Bikes" }).employerSignals).toEqual({
      name: "Bob's Bikes",
      target: "not_listed",
    });
    expect(score({ locationName: "London" }).employerSignals).toBeUndefined();
  });

  it("includes employer signals for remote roles", () => {
    expect(
      score({ remoteFlag: true, employer: "Octopus Energy Group Limited" }),
    ).toMatchObject({ status: "wfh", employerSignals: { target: "set" } });
  });
});

describe("gender pay gap lookup", () => {
  const sizes = ["250 to 499", "20,000 or more"];
  const lookup = createPayGapLookup({
    meta: { report_year: "2025-26", typical_gap: 8, sizes },
    employers: [
      ["Acme Stores Limited", 4.8, 1],
      ["Acme Insurance Limited", 17, 0],
      ["Birch Limited", 3, 0],
      ["Birch Group plc", 9, 0],
      ["Cedar Services Limited", 1, 0],
      ["Cedar UK Limited", 2, 0],
      ["Dove Services Limited", 5, 0],
      ["Dove UK Limited", 6, 1],
    ],
  });

  it.each([
    ["Acme Stores Ltd", "Acme Stores Limited", "exact"],
    ["Acme", "Acme Stores Limited", "likely"],
    ["ACME PLC", "Acme Stores Limited", "likely"],
    ["Birch", "Birch Limited", "exact"],
    ["Dove", "Dove UK Limited", "likely"],
  ])("matches %s to %s", (employer, reportedBy, matchConfidence) => {
    expect(lookup(employer)).toMatchObject({ reportedBy, matchConfidence });
  });

  it.each(["Cedar", "Acme Foods", "Elm", "Limited", ""])(
    "says nothing about %j rather than guess",
    (employer) => {
      expect(lookup(employer)).toBeUndefined();
    },
  );

  it("switches off without a snapshot", () => {
    expect(createPayGapLookup(null)("Acme")).toBeUndefined();
  });
});
