import { describe, expect, it } from "vitest";
import {
  averageCarCommuteKg,
  Commute,
  estimateCommute,
  estimateTakeHomePay,
  gradeFor,
  TravelMode,
} from "../../widget/src/commute";
import {
  buildDirectionsUrl,
  compareWithAverage,
  describeCost,
  describeReplacedMode,
  formatCostPerYear,
  formatMinutes,
  formatPlace,
  suggestImprovement,
  suggestQuestions,
  summariseEmployer,
  summarisePayGap,
} from "../../widget/src/copy";
import type { WidgetPlace } from "../../widget/src/payload";

const KM_PER_DEGREE_LATITUDE = 111.195;
const home: WidgetPlace = {
  name: "Home",
  lat: 53,
  lon: -2,
  station: { name: "Home Road", km: 0.5 },
};

/** A job this many straight-line km due north of home. */
function jobAt(km: number, station: WidgetPlace["station"] = { name: "Job Central", km: 0.5 }) {
  return { name: "Job", lat: 53 + km / KM_PER_DEGREE_LATITUDE, lon: -2, station };
}

const modes = (commute: Commute): TravelMode[] => commute.options.map((option) => option.mode);
const option = (commute: Commute, mode: TravelMode) =>
  commute.options.find((entry) => entry.mode === mode);

describe("widget commute estimates", () => {
  it("adds 30% to the straight line and counts both ways for 46 weeks", () => {
    const commute = estimateCommute(home, jobAt(10), "car", 3);
    expect(commute.km).toBeCloseTo(13, 1);
    // 13 km x 2 trips x 3 days x 46 weeks x 0.16591 kg
    expect(commute.chosen.annualKg).toBeCloseTo(595, -1);
    // 3,588 km at 19p a mile
    expect(commute.chosen.annualCost).toBeCloseTo(424, -1);
  });

  it("scales with the days in the workplace", () => {
    const one = estimateCommute(home, jobAt(10), "car", 1);
    const five = estimateCommute(home, jobAt(10), "car", 5);
    expect(five.chosen.annualKg).toBeCloseTo(one.chosen.annualKg * 5, 5);
    expect(five.chosen.minutes).toBe(one.chosen.minutes);
  });

  it("only offers ways to travel that make sense for the distance", () => {
    expect(modes(estimateCommute(home, jobAt(1), "car", 3))).toEqual([
      "walk",
      "cycle",
      "bus",
      "ev",
      "car",
    ]);
    expect(modes(estimateCommute(home, jobAt(20), "car", 3))).toEqual(["rail", "bus", "ev", "car"]);
    expect(modes(estimateCommute(home, jobAt(60), "car", 3))).toEqual(["rail", "ev", "car"]);
  });

  it("leaves out the train when a station is missing, far away or shared", () => {
    const far = jobAt(20, { name: "Distant Halt", km: 12 });
    const shared = jobAt(4, { name: "Home Road", km: 3 });
    expect(modes(estimateCommute(home, far, "car", 3))).not.toContain("rail");
    expect(modes(estimateCommute(home, shared, "car", 3))).not.toContain("rail");
    const noStation = { ...jobAt(4), station: undefined };
    expect(modes(estimateCommute(home, noStation, "car", 3))).not.toContain("rail");
  });

  it("swaps an impossible usual mode for public transport and says so", () => {
    const commute = estimateCommute(home, jobAt(30), "walk", 3);
    expect(commute.chosen.mode).toBe("rail");
    expect(commute.replacedMode).toBe("walk");
    expect(describeReplacedMode(commute)).toBe("Too far to walk, so we've used train instead.");
    expect(describeReplacedMode(estimateCommute(home, jobAt(30), "car", 3))).toBeUndefined();
  });

  it("flags trips of more than two hours by every route", () => {
    expect(estimateCommute(home, jobAt(60), "car", 3).isTooFar).toBe(false);
    const commute = estimateCommute(home, jobAt(400), "car", 3);
    expect(commute.isTooFar).toBe(true);
    expect(suggestImprovement(commute)).toContain("a move rather than a commute");
  });

  it("never charges less than the minimum train fare", () => {
    const rail = option(estimateCommute(home, jobAt(4), "car", 1), "rail");
    expect(rail?.annualCost).toBeCloseTo(2.5 * 2 * 46, 5);
  });

  it.each([
    [0, "A"],
    [100, "A"],
    [100.1, "B"],
    [200, "B"],
    [400, "C"],
    [800, "D"],
    [1_600, "E"],
    [3_200, "F"],
    [3_201, "G"],
    [50_000, "G"],
  ])("grades %d kg as %s", (kg, grade) => {
    expect(gradeFor(kg)).toBe(grade);
  });

  it("matches published take-home pay within a few pounds", () => {
    // £30,000: £3,486 tax and £1,394.40 National Insurance.
    expect(estimateTakeHomePay(30_000)).toBeCloseTo(25_119.6, 1);
    // £60,000: £11,432 tax and £3,210.60 National Insurance.
    expect(estimateTakeHomePay(60_000)).toBeCloseTo(45_357.4, 1);
    // £130,000: no personal allowance left.
    expect(estimateTakeHomePay(130_000)).toBeCloseTo(130_000 - 44_703 - 4_610.6, 1);
  });
});

describe("widget wording", () => {
  it("rounds times, costs and places for reading", () => {
    expect([3, 32, 60, 84, 120].map(formatMinutes)).toEqual([
      "5 min",
      "30 min",
      "1 h",
      "1 h 25 min",
      "2 h",
    ]);
    expect([0, 4, 424, 2_612].map(formatCostPerYear)).toEqual([
      "Free",
      "Free",
      "£420 a year",
      "£2,600 a year",
    ]);
    expect(formatPlace({ name: "Newport", area: "Wales", lat: 0, lon: 0 })).toBe("Newport, Wales");
    expect(formatPlace({ name: "London", area: "London", lat: 0, lon: 0 })).toBe("London");
  });

  it("compares like with like: the same number of days", () => {
    // The average commute is about 14.8 km each way, so 11.4 km in a straight line.
    const average = estimateCommute(home, jobAt(11.4), "car", 5);
    expect(average.chosen.annualKg / averageCarCommuteKg(5)).toBeCloseTo(1, 1);
    expect(compareWithAverage(average)).toBe("About the same as the average commute by car.");
    expect(compareWithAverage(estimateCommute(home, jobAt(11.4), "car", 1))).toBe(
      "About the same as the average commute by car.",
    );
    expect(compareWithAverage(estimateCommute(home, jobAt(60), "car", 3))).toBe(
      "About 5 times the average commute by car.",
    );
    expect(compareWithAverage(estimateCommute(home, jobAt(3), "cycle", 3))).toBe(
      "No travel emissions at all.",
    );
  });

  it("puts the cost next to the advertised pay when there is one", () => {
    const commute = estimateCommute(home, jobAt(10), "car", 5);
    expect(describeCost(commute, undefined)).toBe("Fuel only, no parking");
    expect(describeCost(commute, 30_000)).toBe("About 3% of take-home pay");
    expect(describeCost(commute, 200_000)).toBe("About 1% of take-home pay");
    expect(describeCost(estimateCommute(home, jobAt(3), "cycle", 5), 30_000)).toBe(
      "Once you have a bike",
    );
  });

  it("suggests a realistic swap, with the trade-off in time and money", () => {
    const tip = suggestImprovement(estimateCommute(home, jobAt(7), "car", 3));
    expect(tip).toMatch(/^(Cycling|Taking the (train|bus)) would cut \d+ kg a year/);
    expect(tip).toMatch(/each way|same time/);
    expect(suggestImprovement(estimateCommute(home, jobAt(3), "cycle", 3))).toContain("Hard to beat");
    expect(suggestImprovement(estimateCommute(home, jobAt(60), "rail", 3))).toMatch(
      /^One more day a week at home would give you back about \d+ hours a year/,
    );
  });

  it("links to live directions for the chosen way to travel", () => {
    const url = new URL(
      buildDirectionsUrl(
        { ...home, name: "M20", area: "Didsbury" },
        { ...jobAt(10), name: "Leeds & Co" },
        "rail",
      ),
    );
    expect(url.origin).toBe("https://www.google.com");
    expect(url.searchParams.get("origin")).toBe("M20, Didsbury, UK");
    expect(url.searchParams.get("destination")).toBe("Leeds & Co, UK");
    expect(url.searchParams.get("travelmode")).toBe("transit");
  });

  it("does not hold a missing climate target against small employers", () => {
    const summary = summariseEmployer({ name: "Corner Shop", target: "not_listed" });
    expect(summary.tone).toBe("neutral");
    expect(summary.detail).toContain("a question to ask rather than a red flag");
    const bigEmployer = summariseEmployer({
      name: "Big Co",
      target: "not_listed",
      payGap: { reportedBy: "Big Co Limited", matchConfidence: "exact", medianPercent: 5 },
    });
    expect(bigEmployer.detail).toContain("A parent company may be listed instead");
    expect(bigEmployer.detail).not.toContain("small employers");
    expect(
      summariseEmployer({ name: "Big Co", target: "set", nearTermYear: 2030, netZeroYear: 2045 })
        .detail,
    ).toBe("Checked by the Science Based Targets initiative: cuts due by 2030, net zero by 2045.");
    expect(summariseEmployer({ name: "Big Co", target: "removed" }).tone).toBe("warning");
  });

  it.each([
    [17, "Women earn 83p for every £1 men earn"],
    [0.3, "Women and men earn about the same"],
    [-10.4, "Women earn £1.10 for every £1 men earn"],
  ])("puts a pay gap of %d% in pence", (medianPercent, headline) => {
    const summary = summarisePayGap({
      reportedBy: "Acme Stores Limited",
      matchConfidence: "likely",
      medianPercent,
      typicalPercent: 8,
      reportYear: "2025-26",
      employees: "Less than 250",
    });
    expect(summary.headline).toBe(headline);
    expect(summary.details).toEqual([
      "Median hourly pay across everyone, not people in the same job. The typical employer reports 92p.",
      "Filed by Acme Stores Limited (less than 250 staff) for 2025-26. Check it's the same company.",
    ]);
  });

  it("only raises a pay gap that is wider than usual", () => {
    const ask = (medianPercent: number) =>
      suggestQuestions({
        isRemote: true,
        viaAgency: false,
        employer: {
          name: "Acme",
          target: "set",
          payGap: { reportedBy: "Acme", matchConfidence: "exact", medianPercent, typicalPercent: 8 },
        },
      }).at(-1);
    expect(ask(20)).toBe(
      "Your pay gap report has women earning 80p for every £1 men earn. What's changing?",
    );
    expect(ask(4)).toBe("How would this role help you hit your climate target?");
  });

  it("asks about what the ad leaves out", () => {
    expect(
      suggestQuestions({
        commute: estimateCommute(home, jobAt(30), "rail", 3),
        isRemote: false,
        workplaceDays: {},
        employer: { name: "Big Co", target: "committed" },
        viaAgency: false,
      }),
    ).toEqual([
      "The ad says hybrid. How many days a week is that in practice?",
      "Do you offer a season ticket loan or help with travel costs?",
      "When do you expect your science-based target to be approved?",
    ]);
    expect(suggestQuestions({ isRemote: true, viaAgency: true })).toEqual([
      "Who is the employer, and can you share their climate plans?",
      "Is the role fully remote for good, or are there regular trips to an office?",
    ]);
  });
});
