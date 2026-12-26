import { describe, expect, it } from "vitest";
import {
  cleanHybridLocation,
  findWorkplaceDays,
  htmlToText,
  readAnnualPay,
} from "../../widget/src/job_text";

describe("workplace days in ad text", () => {
  it.each([
    ["2 days a week in the office", 2],
    ["You'll spend 2 days a week in our Manchester office", 2],
    ["2-3 days per week on site", 3],
    ["two to three days in our Leeds office", 3],
    ["in the office 2 days a week", 2],
    ["office at least three days a week", 3],
    ["3 days a week from home", 2],
    ["up to 2 days working from home", 3],
    ["4 days remote", 1],
  ])("reads %j as %d", (text, days) => {
    expect(findWorkplaceDays(text)).toEqual({ days });
  });

  it("knows a hybrid job without a number is still hybrid", () => {
    expect(findWorkplaceDays("Hybrid working available")).toEqual({});
    expect(findWorkplaceDays("Hybrid: 2 days a month in the office")).toEqual({});
  });

  it.each([
    "25 days holiday",
    "Full time, 5 days a week",
    "30 days annual leave and a lovely office",
    "5 days a week from home",
    "",
  ])("finds nothing in %j", (text) => {
    expect(findWorkplaceDays(text)).toBeUndefined();
  });
});

describe("hybrid locations", () => {
  it.each([
    ["Hybrid remote in Leeds", "Leeds"],
    ["Leeds (Hybrid)", "Leeds"],
    ["Hybrid - Manchester", "Manchester"],
    ["Bristol, hybrid working", "Bristol"],
    ["Remote", "Remote"],
    ["Hybrid", ""],
  ])("turns %j into %j", (text, expected) => {
    expect(cleanHybridLocation(text)).toBe(expected);
  });
});

describe("ad details", () => {
  it("strips markup from descriptions", () => {
    expect(htmlToText("<p>Help&nbsp;us</p><ul><li>forecast</li></ul>")).toBe("Help us forecast");
  });

  it("turns schema.org pay into pounds a year", () => {
    const pay = (value: unknown, currency = "GBP") => readAnnualPay({ currency, value });
    expect(pay({ minValue: 30_000, maxValue: 40_000, unitText: "YEAR" })).toBe(35_000);
    expect(pay({ value: "£2,500", unitText: "MONTH" })).toBe(30_000);
    expect(pay({ value: 15, unitText: "HOUR" })).toBe(29_250);
    expect(pay(28_000)).toBe(28_000);
    expect(pay({ value: 30_000 }, "EUR")).toBeUndefined();
    expect(pay({ value: 12, unitText: "YEAR" })).toBeUndefined();
    expect(pay({ value: 30_000, unitText: "FORTNIGHT" })).toBeUndefined();
    expect(readAnnualPay(null)).toBeUndefined();
  });
});
