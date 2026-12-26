import {
  averageCarCommuteKg,
  Commute,
  estimateTakeHomePay,
  Grade,
  ModeEstimate,
  TravelMode,
  WEEKS_PER_YEAR,
  workingDaysTravelling,
} from "./commute";
import type { ComparedJob, ComparedValue } from "./comparison";
import type { WorkplaceDays } from "./job_text";
import type { WidgetEmployerSignals, WidgetPayGap, WidgetPlace } from "./payload";
import type { SavedJob } from "./shortlist";

export const MODE_LABELS: Record<TravelMode, string> = {
  walk: "Walk",
  cycle: "Cycle",
  rail: "Train",
  bus: "Bus",
  ev: "Electric car",
  car: "Car",
};

const MODE_PHRASES: Record<TravelMode, string> = {
  walk: "on foot",
  cycle: "by bike",
  rail: "by train",
  bus: "by bus",
  ev: "by electric car",
  car: "by car",
};

const MODE_ACTIONS: Record<TravelMode, string> = {
  walk: "Walking",
  cycle: "Cycling",
  rail: "Taking the train",
  bus: "Taking the bus",
  ev: "Driving an electric car",
  car: "Driving",
};

const GRADE_LABELS: Record<Grade, string> = {
  A: "Very light",
  B: "Light",
  C: "Fairly light",
  D: "Middling",
  E: "Heavy",
  F: "Very heavy",
  G: "Extreme",
};

const MAX_EXTRA_MINUTES = 25;
const WORTHWHILE_CUT = 0.25;

function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString("en-GB");
}

/** Estimates this rough do not deserve three significant figures. */
export function roundKg(kg: number): number {
  return roundTo(kg, kg < 100 ? 5 : 10);
}

export function formatKg(kg: number): string {
  return `${formatNumber(roundKg(kg))} kg`;
}

export function formatBadgeKg(kg: number): string {
  return `${formatNumber(kg)} kgCO2e/yr`;
}

export function roundMinutes(minutes: number): number {
  return Math.max(5, roundTo(minutes, 5));
}

export function formatMinutes(value: number): string {
  const minutes = roundMinutes(value);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function roundCost(value: number): number {
  return roundTo(value, value < 1_000 ? 10 : 50);
}

export function formatCost(value: number): string {
  const rounded = roundCost(value);
  return rounded === 0 ? "Free" : `£${formatNumber(rounded)}`;
}

export function formatCostPerYear(value: number): string {
  return roundCost(value) === 0 ? "Free" : `${formatCost(value)} a year`;
}

export function formatPlace(place: WidgetPlace): string {
  return place.area && !place.area.includes(place.name) && !place.name.includes(place.area)
    ? `${place.name}, ${place.area}`
    : place.name;
}

export function formatDays(days: number): string {
  return `${days} ${days === 1 ? "day" : "days"} a week`;
}

export function describeMode(mode: TravelMode): string {
  return MODE_PHRASES[mode];
}

export function describeGrade(grade: Grade): string {
  return `${GRADE_LABELS[grade]} footprint`;
}

/** Scale people can picture, rather than a bare number of kilograms. */
export function compareWithAverage(commute: Commute): string {
  const ratio = commute.chosen.annualKg / averageCarCommuteKg(commute.days);
  const average = "the average commute by car";
  if (ratio === 0) {
    return "No travel emissions at all.";
  }
  if (ratio < 0.06) {
    return `A sliver of ${average}.`;
  }
  const steps: Array<[limit: number, text: string]> = [
    [0.15, `About a tenth of ${average}.`],
    [0.29, `About a quarter of ${average}.`],
    [0.42, `About a third of ${average}.`],
    [0.62, `About half of ${average}.`],
    [0.85, `About three quarters of ${average}.`],
    [1.2, `About the same as ${average}.`],
    [1.75, `About one and a half times ${average}.`],
    [2.5, `About twice ${average}.`],
  ];
  const step = steps.find(([limit]) => ratio < limit);
  return step ? step[1] : `About ${formatNumber(ratio)} times ${average}.`;
}

export function describeTime(commute: Commute): string {
  const days = workingDaysTravelling(roundMinutes(commute.chosen.minutes), commute.days);
  const rounded = Math.max(1, Math.round(days));
  return `Adds up to ${rounded} working ${rounded === 1 ? "day" : "days"} a year`;
}

const COST_NOTES: Record<TravelMode, string> = {
  walk: "Just the shoe leather",
  cycle: "Once you have a bike",
  rail: "At average fares",
  bus: "At the £2 fare cap",
  ev: "Charging at home, no parking",
  car: "Fuel only, no parking",
};

export function describeCost(commute: Commute, annualPay: number | undefined): string {
  const { annualCost, mode } = commute.chosen;
  if (annualPay && annualCost > 0) {
    const share = Math.round((annualCost / estimateTakeHomePay(annualPay)) * 100);
    return `${share < 1 ? "Under 1" : `About ${share}`}% of take-home pay`;
  }
  return COST_NOTES[mode];
}

function findSwap(commute: Commute): ModeEstimate | undefined {
  const { chosen, options } = commute;
  const lighter = options.filter(
    (option) =>
      option.annualKg <= chosen.annualKg * (1 - WORTHWHILE_CUT) &&
      option.minutes <= chosen.minutes + MAX_EXTRA_MINUTES,
  );
  const shared = lighter.filter((option) => option.mode !== "ev");
  // Quickest realistic swap first: the one people might actually make.
  return [...(shared.length > 0 ? shared : lighter)].sort((a, b) => a.minutes - b.minutes)[0];
}

/** One useful nudge: a better way to travel, or what a day at home is worth. */
export function suggestImprovement(commute: Commute): string {
  const { chosen, days } = commute;
  if (commute.isTooFar) {
    return "Every route takes more than two hours each way, so this looks like a move rather than a commute.";
  }
  if (chosen.annualKg === 0) {
    return "Zero carbon, no fares and a bit of exercise. Hard to beat.";
  }
  const swap = findSwap(commute);
  if (swap) {
    const saving = roundCost(chosen.annualCost) - roundCost(swap.annualCost);
    const extra = roundMinutes(swap.minutes) - roundMinutes(chosen.minutes);
    const money =
      saving > 0
        ? ` and save ${formatCost(saving)}`
        : saving < 0
          ? `, for ${formatCost(-saving)} more`
          : "";
    const time =
      extra > 0
        ? ` It takes about ${extra} min longer each way.`
        : extra < 0
          ? ` It's about ${-extra} min quicker each way, too.`
          : " It takes about the same time.";
    return `${MODE_ACTIONS[swap.mode]} would cut ${formatKg(chosen.annualKg - swap.annualKg)} a year${money}.${time}`;
  }
  if (days > 1) {
    const hours = Math.round((roundMinutes(chosen.minutes) * 2 * WEEKS_PER_YEAR) / 60);
    return `One more day a week at home would give you back about ${hours} hours a year and cut ${formatKg(chosen.annualKg / days)}.`;
  }
  return "One day a week keeps this light. Worth checking the ad means it.";
}

export function describeReplacedMode(commute: Commute): string | undefined {
  if (!commute.replacedMode) {
    return undefined;
  }
  const reasons: Partial<Record<TravelMode, string>> = {
    walk: "Too far to walk",
    cycle: "A long way to cycle every day",
    bus: "Too far by local bus",
    rail: "No handy train for this trip",
  };
  return `${reasons[commute.replacedMode] ?? "Not practical here"}, so we've used ${MODE_LABELS[commute.chosen.mode].toLowerCase()} instead.`;
}

export type EmployerSummary = {
  tone: "good" | "partial" | "neutral" | "warning";
  headline: string;
  detail: string;
};

export function summariseEmployer(signals: WidgetEmployerSignals): EmployerSummary {
  switch (signals.target) {
    case "set": {
      const years = [
        signals.nearTermYear && `cuts due by ${signals.nearTermYear}`,
        signals.netZeroYear && `net zero by ${signals.netZeroYear}`,
      ].filter(Boolean);
      return {
        tone: "good",
        headline: signals.alignment
          ? `Approved climate target, in line with ${signals.alignment}`
          : "Approved climate target",
        detail: `Checked by the Science Based Targets initiative${years.length > 0 ? `: ${years.join(", ")}` : ""}.`,
      };
    }
    case "committed":
      return {
        tone: "partial",
        headline: "Has promised a climate target",
        detail:
          "It has signed up to the Science Based Targets initiative, but its target isn't approved yet.",
      };
    case "removed":
      return {
        tone: "warning",
        headline: "Climate commitment removed",
        detail:
          "The Science Based Targets initiative lists its commitment as removed. Worth asking what happened.",
      };
    default:
      return {
        tone: "neutral",
        headline: "No approved climate target found",
        // Anyone filing a pay gap report is a sizeable employer, often part of a group.
        detail: signals.payGap
          ? "We couldn't find it on the Science Based Targets list. A parent company may be listed instead, so it's worth asking."
          : "It isn't on the Science Based Targets list. Most small employers aren't, so treat this as a question to ask rather than a red flag.",
      };
  }
}

/** The same facts, short enough for a column in the comparison. */
export function describeTargetBriefly(job: SavedJob): { value: string; note?: string } {
  if (job.viaAgency) {
    return { value: "Unknown", note: "Ad is from an agency" };
  }
  switch (job.employerSignals?.target) {
    case "set": {
      const { alignment } = job.employerSignals;
      return { value: "Approved", note: alignment && `In line with ${alignment}` };
    }
    case "committed":
      return { value: "Signed up", note: "Not approved yet" };
    case "removed":
      return { value: "Removed", note: "Worth asking why" };
    case "not_listed":
      return { value: "None found" };
    default:
      return { value: "Not checked" };
  }
}

/** What women earn there for every £1 men earn, in pence. */
export function womensPence(gapPercent: number): number {
  return Math.round(100 - gapPercent);
}

export function formatPence(pence: number): string {
  return pence < 100 ? `${pence}p` : `£${(pence / 100).toFixed(2)}`;
}

export function summarisePayGap(payGap: WidgetPayGap): { headline: string; details: string[] } {
  const pence = womensPence(payGap.medianPercent);
  const { employees, reportYear, typicalPercent } = payGap;
  const staff = employees
    ? ` (${employees.charAt(0).toLowerCase()}${employees.slice(1)} staff)`
    : "";
  const typical =
    typicalPercent === undefined
      ? ""
      : ` The typical employer reports ${formatPence(womensPence(typicalPercent))}.`;
  const details = [
    `Median hourly pay across everyone, not people in the same job.${typical}`,
    `Filed by ${payGap.reportedBy}${staff}${reportYear ? ` for ${reportYear}` : ""}.`,
  ];
  if (payGap.matchConfidence === "likely") {
    details[1] += " Check it's the same company.";
  }
  return {
    headline:
      pence === 100
        ? "Women and men earn about the same"
        : `Women earn ${formatPence(pence)} for every £1 men earn`,
    details,
  };
}

export function suggestQuestions(input: {
  commute?: Commute;
  isRemote: boolean;
  workplaceDays?: WorkplaceDays;
  employer?: WidgetEmployerSignals;
  viaAgency: boolean;
}): string[] {
  const questions: string[] = [];
  if (input.viaAgency) {
    questions.push("Who is the employer, and can you share their climate plans?");
  }
  if (input.isRemote) {
    questions.push("Is the role fully remote for good, or are there regular trips to an office?");
  } else if (input.workplaceDays?.days) {
    questions.push(
      `The ad mentions ${formatDays(input.workplaceDays.days)} in the workplace. Is that fixed, or up to the team?`,
    );
  } else if (input.workplaceDays) {
    questions.push("The ad says hybrid. How many days a week is that in practice?");
  } else {
    questions.push("How many days a week are people expected in the workplace?");
  }

  switch (input.commute?.chosen.mode) {
    case "rail":
    case "bus":
      questions.push("Do you offer a season ticket loan or help with travel costs?");
      break;
    case "walk":
    case "cycle":
      questions.push("Is there a cycle-to-work scheme, secure bike parking and a shower?");
      break;
    case "car":
    case "ev":
      questions.push("Is there EV charging or a car-share scheme on site?");
      break;
  }

  if (!input.viaAgency) {
    switch (input.employer?.target) {
      case "set":
        questions.push(
          input.employer.nearTermYear
            ? `How would this role help you hit your ${input.employer.nearTermYear} climate target?`
            : "How would this role help you hit your climate target?",
        );
        break;
      case "committed":
        questions.push("When do you expect your science-based target to be approved?");
        break;
      case "removed":
        questions.push("Your science-based target commitment was removed. What's the plan now?");
        break;
      default:
        questions.push("Do you measure your carbon footprint, and is there a target to cut it?");
    }
    const { medianPercent = 0, typicalPercent = 0 } = input.employer?.payGap ?? {};
    if (medianPercent > typicalPercent) {
      questions.push(
        `Your pay gap report has women earning ${formatPence(womensPence(medianPercent))} for every £1 men earn. What's changing?`,
      );
    }
  }
  return questions;
}

export const BEST_LABELS: Record<ComparedValue, string> = {
  hours: "Least travel",
  cost: "Cheapest",
  kg: "Lightest",
  moneyLeft: "Most left",
};

const WIN_PHRASES: Record<ComparedValue, string> = {
  hours: "the least travel",
  cost: "the cheapest trip",
  kg: "the lightest footprint",
  moneyLeft: "the most money left over",
};

export function countJobs(count: number): string {
  return `${count} ${count === 1 ? "job" : "jobs"}`;
}

function joinWords(words: string[]): string {
  return words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** The trade-off in a sentence or two, so nobody has to do sums across a table. */
export function describeShortlist(
  entries: ComparedJob[],
  best: Partial<Record<ComparedValue, ComparedJob>>,
): string {
  if (entries.length === 0) {
    return "Nothing here yet. Use the bookmark on a job to add it.";
  }
  if (entries.length === 1) {
    return "Shortlist one or two more jobs to see them side by side.";
  }
  const nameOf = ({ job }: ComparedJob) =>
    job.employer && entries.some((other) => other.job !== job && other.job.title === job.title)
      ? `${job.title} at ${job.employer}`
      : job.title;
  const sentences: string[] = [];
  const { hours: easiest, moneyLeft: richest } = best;

  if (easiest && richest && easiest !== richest && easiest.moneyLeft !== undefined) {
    const extraMoney = (richest.moneyLeft ?? 0) - easiest.moneyLeft;
    const extraHours = (richest.hours ?? 0) - (easiest.hours ?? 0);
    sentences.push(
      `${nameOf(richest)} leaves you £${formatNumber(extraMoney)} a year better off than ${nameOf(easiest)}, but takes ${formatNumber(extraHours)} more hours of travel.`,
      `That's about £${formatNumber(Math.max(1, extraMoney / extraHours))} for each extra hour.`,
    );
  } else {
    for (const entry of entries) {
      const wins = (Object.keys(WIN_PHRASES) as ComparedValue[]).filter(
        (key) => best[key] === entry,
      );
      if (wins.length > 0) {
        sentences.push(`${nameOf(entry)} has ${joinWords(wins.map((key) => WIN_PHRASES[key]))}.`);
      }
    }
    if (sentences.length === 0 && entries.filter((entry) => entry.hours !== undefined).length > 1) {
      sentences.push("There's nothing between them on travel. It comes down to the job itself.");
    }
  }

  const tooFar = entries.filter((entry) => entry.isTooFar);
  if (tooFar.length > 0) {
    sentences.push(
      `${joinWords(tooFar.map(nameOf))} ${tooFar.length === 1 ? "is" : "are"} more than two hours away each way, so ${tooFar.length === 1 ? "it's" : "they're"} more of a move than a commute.`,
    );
  }
  return sentences.join(" ");
}

export function buildDirectionsUrl(
  home: WidgetPlace,
  job: WidgetPlace,
  mode: TravelMode,
): string {
  const travelModes: Record<TravelMode, string> = {
    walk: "walking",
    cycle: "bicycling",
    rail: "transit",
    bus: "transit",
    ev: "driving",
    car: "driving",
  };
  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  url.searchParams.set("origin", `${formatPlace(home)}, UK`);
  url.searchParams.set("destination", `${formatPlace(job)}, UK`);
  url.searchParams.set("travelmode", travelModes[mode]);
  return url.toString();
}

export const METHOD_SECTIONS: ReadonlyArray<[term: string, description: string]> = [
  [
    "Distance",
    "The straight line between your area and the job's town or postcode, plus 30% because roads and rails wander. It isn't a planned route.",
  ],
  [
    "Time",
    "Typical door-to-door speeds for each way of travelling, plus the walk or bus to your nearest station for trains. Check live times before you decide.",
  ],
  [
    "Cost",
    `${WEEKS_PER_YEAR} working weeks a year. Car: 19p a mile for petrol. Electric car: 7p a mile, charged at home. Train: 18p a km, the average fare, with a £2.50 minimum. Bus: the £2 single cap in England outside London, so expect different fares elsewhere. Parking, insurance and wear aren't included.`,
  ],
  [
    "Carbon",
    "UK government conversion factors, multiplied by the distance you'd travel in a year. Working from home counts as zero, which ignores heating and power at home.",
  ],
  [
    "Grade",
    "A is up to 100 kg a year. Each grade after that is double the last, up to G for more than 3,200 kg. It rates the commute, not the job or the employer.",
  ],
  [
    "Take-home pay",
    "The middle of the pay range in the ad, after 2026-27 income tax and National Insurance in England. Pensions, student loans and Scottish rates aren't included.",
  ],
  [
    "Employer climate target",
    "Whether the employer appears in the Science Based Targets initiative's list (January 2026 snapshot). It shows a public promise, not a measured footprint.",
  ],
  [
    "Gender pay gap",
    "From the government's gender pay gap service, 2025-26 reports. Employers with 250 or more staff must file one. We show median hourly pay, and which company filed it, only when the match is clear.",
  ],
  [
    "Your privacy",
    "Your area, travel choices and shortlist are saved in this browser, for this site only. We only ever send the first half of a postcode, and never alongside the job you're looking at.",
  ],
];

export const METHOD_SOURCES: ReadonlyArray<[label: string, url: string]> = [
  [
    "UK government GHG conversion factors",
    "https://www.gov.uk/government/collections/government-conversion-factors-for-company-reporting",
  ],
  ["HMRC advisory fuel rates, December 2026", "https://www.gov.uk/guidance/advisory-fuel-rates"],
  [
    "ORR passenger rail usage, 2025-26",
    "https://dataportal.orr.gov.uk/statistics/usage/passenger-rail-usage/",
  ],
  ["£2 bus fare cap, 2027", "https://www.gov.uk/government/speeches/2-bus-fares-from-january-2027"],
  [
    "National Travel Survey 2025",
    "https://www.gov.uk/government/statistics/national-travel-survey-2025",
  ],
  ["SBTi target dashboard", "https://sciencebasedtargets.org/target-dashboard"],
  ["Gender pay gap service", "https://gender-pay-gap.service.gov.uk/"],
  ["NaPTAN rail stations", "https://www.gov.uk/government/publications/national-public-transport-access-node-schema"],
];

export const METHOD_NOTICE =
  "Contains OS data © Crown copyright and database right 2026. Contains Royal Mail data © Royal Mail copyright and database right 2026. Contains ONS, Department for Transport and other public sector information licensed under the Open Government Licence v3.0.";
