import emissionFactors from "../../src/scoring/emission_factors_uk.json";
import { haversineDistanceKm } from "../../src/scoring/haversine";
import type { WidgetPlace } from "./payload";

export type TravelMode = "walk" | "cycle" | "rail" | "bus" | "ev" | "car";
export type Grade = "A" | "B" | "C" | "D" | "E" | "F" | "G";

export type ModeEstimate = {
  mode: TravelMode;
  /** One way, door to door. */
  minutes: number;
  annualKg: number;
  annualCost: number;
};

export type Commute = {
  /** One way, along roads or rails. */
  km: number;
  days: number;
  chosen: ModeEstimate;
  /** Every realistic way to make this trip, lowest carbon first. */
  options: ModeEstimate[];
  /** Set when the visitor's usual mode makes no sense at this distance. */
  replacedMode?: TravelMode;
  isTooFar: boolean;
};

export const TRAVEL_MODES: readonly TravelMode[] = ["walk", "cycle", "rail", "bus", "ev", "car"];
export const GRADES: readonly Grade[] = ["A", "B", "C", "D", "E", "F", "G"];

/** Matches WORK_WEEKS_PER_YEAR in the extension's calculator. */
export const WEEKS_PER_YEAR = 46;
const HOURS_PER_WORKING_DAY = 7.5;
/** Roads and rails wander: add 30% to the straight line. */
const DETOUR_FACTOR = 1.3;
const KM_PER_MILE = 1.609344;

/** Grade A stops at 100 kg a year; each grade after that doubles. */
const GRADE_A_MAX_KG = 100;

/** National Travel Survey 2025: 1,031 commuting miles over 112 trips per person. */
const AVERAGE_COMMUTE_KM = (1031 / 112) * KM_PER_MILE;

const TOO_FAR_MINUTES = 120;
const MAX_WALK_KM = 5;
const MAX_CYCLE_KM = 16;
const MAX_BUS_KM = 35;
const MIN_RAIL_KM = 3;
/** Without station data, only suggest a train for trips long enough to be likely. */
const MIN_RAIL_KM_WITHOUT_STATIONS = 8;
const MAX_STATION_KM = 5;
const STATION_WALK_KM = 1.5;

const KG_PER_KM: Record<TravelMode, number> = {
  ...emissionFactors.modes,
  // Average battery car on UK grid electricity. Provisional: check against the DESNZ tables.
  ev: 0.045,
};

const COST = {
  /** HMRC advisory fuel rate, petrol 1,401-2,000cc, from 1 December 2026: 19p a mile. */
  carPerKm: 0.19 / KM_PER_MILE,
  /** HMRC advisory electric rate, home charging, from 1 December 2026: 7p a mile. */
  evPerKm: 0.07 / KM_PER_MILE,
  /** ORR 2025-26: £12.3bn passenger revenue over 68bn passenger km. */
  railPerKm: 12.3 / 68,
  railMinimumFare: 2.5,
  /** £2 single fare cap, England outside London, 1 January to 31 December 2027. */
  busSingle: 2,
};

function minutesAt(km: number, kmPerHour: number): number {
  return (km / kmPerHour) * 60;
}

/** Travel time where speed picks up as the trip gets longer. */
function minutesOverStages(km: number, stages: Array<[lengthKm: number, kmPerHour: number]>): number {
  let remaining = km;
  let minutes = 0;
  for (const [lengthKm, kmPerHour] of stages) {
    const stage = Math.min(remaining, lengthKm);
    minutes += minutesAt(stage, kmPerHour);
    remaining -= stage;
  }
  return minutes;
}

function stationAccessMinutes(place: WidgetPlace): number {
  const km = (place.station?.km ?? 1) * DETOUR_FACTOR;
  return minutesAt(km, km <= STATION_WALK_KM ? 5 : 20);
}

function estimateMinutes(
  mode: TravelMode,
  km: number,
  home: WidgetPlace,
  job: WidgetPlace,
): number {
  switch (mode) {
    case "walk":
      return minutesAt(km, 5);
    case "cycle":
      return minutesAt(km, 16);
    case "bus":
      return 10 + minutesAt(km, 20);
    case "rail":
      return (
        stationAccessMinutes(home) +
        8 +
        minutesOverStages(km, [
          [30, 60],
          [120, 110],
          [Infinity, 150],
        ]) +
        stationAccessMinutes(job)
      );
    default:
      return (
        5 +
        minutesOverStages(km, [
          [8, 28],
          [22, 50],
          [Infinity, 85],
        ])
      );
  }
}

function singleCost(mode: TravelMode, km: number): number {
  switch (mode) {
    case "car":
      return km * COST.carPerKm;
    case "ev":
      return km * COST.evPerKm;
    case "rail":
      return Math.max(km * COST.railPerKm, COST.railMinimumFare);
    case "bus":
      return COST.busSingle;
    default:
      return 0;
  }
}

function isRailPractical(km: number, home: WidgetPlace, job: WidgetPlace): boolean {
  if (!home.station || !job.station) {
    return km >= MIN_RAIL_KM_WITHOUT_STATIONS;
  }
  return (
    km >= MIN_RAIL_KM &&
    home.station.name !== job.station.name &&
    home.station.km <= MAX_STATION_KM &&
    job.station.km <= MAX_STATION_KM
  );
}

function isPractical(
  mode: TravelMode,
  km: number,
  home: WidgetPlace,
  job: WidgetPlace,
): boolean {
  switch (mode) {
    case "walk":
      return km <= MAX_WALK_KM;
    case "cycle":
      return km <= MAX_CYCLE_KM;
    case "bus":
      return km <= MAX_BUS_KM;
    case "rail":
      return isRailPractical(km, home, job);
    default:
      return true;
  }
}

export function gradeFor(annualKg: number): Grade {
  if (annualKg <= GRADE_A_MAX_KG) {
    return "A";
  }
  const index = Math.ceil(Math.log2(annualKg / GRADE_A_MAX_KG) - 1e-9);
  return GRADES[Math.min(index, GRADES.length - 1)];
}

export function gradeUpperLimitKg(grade: Grade): number {
  return GRADE_A_MAX_KG * 2 ** GRADES.indexOf(grade);
}

export function averageCarCommuteKg(days: number): number {
  return AVERAGE_COMMUTE_KM * 2 * days * WEEKS_PER_YEAR * KG_PER_KM.car;
}

export function workingDaysTravelling(minutesOneWay: number, days: number): number {
  return (minutesOneWay * 2 * days * WEEKS_PER_YEAR) / 60 / HOURS_PER_WORKING_DAY;
}

export function estimateCommute(
  home: WidgetPlace,
  job: WidgetPlace,
  preferredMode: TravelMode,
  days: number,
): Commute {
  const km =
    haversineDistanceKm({ lat: home.lat, lng: home.lon }, { lat: job.lat, lng: job.lon }) *
    DETOUR_FACTOR;
  const tripsPerYear = 2 * days * WEEKS_PER_YEAR;
  const options = TRAVEL_MODES.filter((mode) => isPractical(mode, km, home, job)).map((mode) => ({
    mode,
    minutes: estimateMinutes(mode, km, home, job),
    annualKg: km * tripsPerYear * KG_PER_KM[mode],
    annualCost: singleCost(mode, km) * tripsPerYear,
  }));

  const preferred = options.find((option) => option.mode === preferredMode);
  // Too far for the usual mode: fall back to public transport, then a car.
  const chosen =
    preferred ??
    options.find((option) => option.mode === "rail") ??
    options.find((option) => option.mode === "bus") ??
    options[options.length - 1];

  return {
    km,
    days,
    chosen,
    options,
    replacedMode: preferred ? undefined : preferredMode,
    isTooFar: options.every((option) => option.minutes > TOO_FAR_MINUTES),
  };
}

/** Rough 2026-27 take-home pay for England, Wales and Northern Ireland, before pension. */
export function estimateTakeHomePay(annualPay: number): number {
  const allowance = Math.max(0, 12_570 - Math.max(0, annualPay - 100_000) / 2);
  const between = (from: number, to: number) => Math.max(0, Math.min(annualPay, to) - from);
  const incomeTax =
    between(allowance, 50_270) * 0.2 +
    between(50_270, 125_140) * 0.4 +
    // The allowance tapers away above £100,000, pulling that slice into higher-rate tax.
    (12_570 - allowance) * 0.2 +
    between(125_140, Infinity) * 0.45;
  const nationalInsurance = between(12_570, 50_270) * 0.08 + between(50_270, Infinity) * 0.02;
  return annualPay - incomeTax - nationalInsurance;
}
