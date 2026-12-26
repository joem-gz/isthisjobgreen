import {
  Commute,
  estimateCommute,
  estimateTakeHomePay,
  WEEKS_PER_YEAR,
} from "./commute";
import { roundCost, roundKg, roundMinutes } from "./copy";
import type { Preferences } from "./preferences";
import type { SavedJob } from "./shortlist";

export type ComparedJob = {
  job: SavedJob;
  isRemote: boolean;
  /** Missing for remote jobs, and until we know where home is. */
  commute?: Commute;
  isTooFar: boolean;
  /**
   * Rounded the way they are shown, so sums on screen add up. Missing when we can't
   * work them out, or when the trip is too long to be a commute.
   */
  hours?: number;
  cost?: number;
  kg?: number;
  moneyLeft?: number;
};

const HOURS_STEP = 5;

function compareJob(job: SavedJob, preferences: Preferences): ComparedJob {
  const { place, annualPay } = job;
  const isRemote = !place;
  const commute =
    place && preferences.home
      ? estimateCommute(
          preferences.home,
          place,
          preferences.mode,
          job.workplaceDays?.days ?? preferences.days,
        )
      : undefined;
  const result: ComparedJob = { job, isRemote, commute, isTooFar: Boolean(commute?.isTooFar) };
  if (isRemote) {
    result.hours = 0;
    result.cost = 0;
    result.kg = 0;
  } else if (commute && !commute.isTooFar) {
    const { chosen, days } = commute;
    const hours = (roundMinutes(chosen.minutes) * 2 * days * WEEKS_PER_YEAR) / 60;
    result.hours = Math.round(hours / HOURS_STEP) * HOURS_STEP;
    result.cost = roundCost(chosen.annualCost);
    result.kg = roundKg(chosen.annualKg);
  }
  if (annualPay && result.cost !== undefined) {
    result.moneyLeft = roundCost(estimateTakeHomePay(annualPay) - result.cost);
  }
  return result;
}

export function compareJobs(jobs: SavedJob[], preferences: Preferences): ComparedJob[] {
  return jobs.map((job) => compareJob(job, preferences));
}

export type ComparedValue = "hours" | "cost" | "kg" | "moneyLeft";

/** The one clear winner. A tie, or nothing to compare against, has none. */
export function findBest(entries: ComparedJob[], key: ComparedValue): ComparedJob | undefined {
  const known = entries.filter((entry) => entry[key] !== undefined);
  const values = known.map((entry) => entry[key] as number);
  const best = key === "moneyLeft" ? Math.max(...values) : Math.min(...values);
  const winners = known.filter((entry) => entry[key] === best);
  return known.length > 1 && winners.length === 1 ? winners[0] : undefined;
}
