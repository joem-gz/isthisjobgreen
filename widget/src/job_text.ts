/** How often the ad says people travel in. `days` is missing when it only says "hybrid". */
export type WorkplaceDays = { days?: number };

const MAX_TEXT_LENGTH = 20_000;
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
const COUNT = "([1-5]|one|two|three|four|five)";
const DAYS = `${COUNT}(?:\\s*(?:-|–|to|or)\\s*${COUNT})?\\s*days?`;
const PER_WEEK = "(?:\\s*(?:a|per|each|every|\\/)\\s*week)?";
const OFFICE = "(?:office|on[- ]?site|site|workplace|hq|headquarters)";

const OFFICE_DAYS = [
  // "2-3 days a week in our Leeds office", "2 days on site"
  new RegExp(`\\b${DAYS}${PER_WEEK}\\s+(?:(?:in|at|from|on|working|spent|attendance)\\s+){0,2}(?:the\\s+|our\\s+|an?\\s+)?(?:[\\w-]+\\s+){0,2}?${OFFICE}\\b`, "i"),
  // "in the office 2 days a week"
  new RegExp(`\\b${OFFICE}\\s+(?:for\\s+|at\\s+least\\s+|a\\s+minimum\\s+of\\s+)?${DAYS}\\b`, "i"),
];
const HOME_DAYS = new RegExp(
  `\\b${DAYS}${PER_WEEK}\\s+(?:(?:working|spent)\\s+)?(?:(?:from|at)\\s+home|remote(?:ly)?|wfh)\\b`,
  "i",
);
const LESS_THAN_WEEKLY = /\b(?:month|fortnight|quarter|year)/i;

export function htmlToText(value: string): string {
  return value
    .slice(0, MAX_TEXT_LENGTH)
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toNumber(value: string | undefined): number | undefined {
  return value ? (NUMBER_WORDS[value.toLowerCase()] ?? Number(value)) : undefined;
}

/** Upper end of a range: better to over-state the travel than to under-sell it. */
function highestCount(match: RegExpMatchArray): number {
  return Math.max(toNumber(match[1]) ?? 0, toNumber(match[2]) ?? 0);
}

export function findWorkplaceDays(text: string): WorkplaceDays | undefined {
  const source = text.slice(0, MAX_TEXT_LENGTH);
  for (const pattern of OFFICE_DAYS) {
    const match = source.match(pattern);
    if (match) {
      return LESS_THAN_WEEKLY.test(match[0]) ? {} : { days: highestCount(match) };
    }
  }
  const home = source.match(HOME_DAYS);
  if (home) {
    const homeDays = Math.min(toNumber(home[1]) ?? 5, toNumber(home[2]) ?? 5);
    return homeDays < 5 ? { days: 5 - homeDays } : undefined;
  }
  return /\bhybrid\b/i.test(source) ? {} : undefined;
}

/** "Hybrid remote in Leeds" is a job in Leeds, not a remote one. */
export function cleanHybridLocation(locationName: string): string {
  if (!/\bhybrid\b/i.test(locationName)) {
    return locationName;
  }
  return locationName
    .replace(/\bhybrid(?:[\s/-]+(?:remote|working|work|role))*(?:\s+(?:in|at|from))?\b/gi, " ")
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:|/–-]+|[\s,;:|/–-]+$/g, "")
    .trim();
}

const PAY_PERIODS_PER_YEAR: Record<string, number> = {
  YEAR: 1,
  MONTH: 12,
  WEEK: 52,
  DAY: 260,
  HOUR: 37.5 * 52,
};
const MIN_ANNUAL_PAY = 8_000;
const MAX_ANNUAL_PAY = 500_000;

function readAmount(value: unknown): number | undefined {
  const parsed = typeof value === "string" ? Number(value.replace(/[£,\s]/g, "")) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/** Midpoint of a schema.org `baseSalary`, as pounds a year. */
export function readAnnualPay(baseSalary: unknown): number | undefined {
  if (typeof baseSalary !== "object" || baseSalary === null) {
    return undefined;
  }
  const salary = baseSalary as Record<string, unknown>;
  if (typeof salary.currency !== "string" || salary.currency.toUpperCase() !== "GBP") {
    return undefined;
  }
  const value = (
    typeof salary.value === "object" && salary.value !== null ? salary.value : salary
  ) as Record<string, unknown>;
  const amounts = [value.minValue, value.maxValue].map(readAmount).filter((v) => v !== undefined);
  const amount =
    amounts.length > 0
      ? amounts.reduce((sum, entry) => sum + entry, 0) / amounts.length
      : readAmount(value.value);
  const unit = String(value.unitText ?? salary.unitText ?? "YEAR").toUpperCase();
  const annual = amount && amount * (PAY_PERIODS_PER_YEAR[unit] ?? NaN);
  return annual && annual >= MIN_ANNUAL_PAY && annual <= MAX_ANNUAL_PAY ? annual : undefined;
}

const AMOUNT = "£\\s?(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d{1,2}))?(k)?";
const PAY = new RegExp(
  `${AMOUNT}(?:\\s*(?:-|–|—|to|and)\\s*${AMOUNT.replace("£", "£?")})?(?!\\d|[.,]\\d)`,
  "gi",
);
const PAY_PERIOD = /^\s*(?:gross\s*)?(?:an?|per|\/|p\.?)\s*(hour|hr|h|day|d|week|wk|w|month|m|annum|year|yr|a)\b/i;
const PAY_PERIOD_UNITS: Record<string, string> = {
  h: "HOUR",
  d: "DAY",
  w: "WEEK",
  m: "MONTH",
  a: "YEAR",
  y: "YEAR",
};
/** Money that isn't the salary: "£5,000 joining bonus", "£50k OTE", "£2m turnover". */
const NOT_PAY =
  /^\s*(?:m|mn|million|bn|billion|(?:[a-z-]+\s+){0,2}(?:bonus|allowance|ote|budget|turnover|revenue|funding|fund|voucher|discount))\b/i;

function readTextAmount(whole: string, pence: string | undefined, thousands: string | undefined) {
  return Number(`${whole.replace(/,/g, "")}.${pence ?? 0}`) * (thousands ? 1_000 : 1);
}

/** Pay as people write it in a listing: "£36,000 to £42,000", "£45-50k", "£14.50 an hour". */
export function findAnnualPay(text: string): number | undefined {
  const source = text.slice(0, MAX_TEXT_LENGTH);
  for (const match of source.matchAll(PAY)) {
    const [whole, low, lowPence, lowK, high, highPence, highK] = match;
    const rest = source.slice(match.index + whole.length);
    if (NOT_PAY.test(rest)) {
      continue;
    }
    // In "£45-50k" the k counts for both.
    const lowAmount = readTextAmount(low, lowPence, lowK ?? (Number(low) < 1_000 ? highK : undefined));
    const highAmount = high ? readTextAmount(high, highPence, highK) : lowAmount;
    // In "£42,000 - 2 days a week" the 2 isn't money.
    const amount = highAmount >= lowAmount ? (lowAmount + highAmount) / 2 : lowAmount;
    const period = rest.match(PAY_PERIOD)?.[1].charAt(0).toLowerCase();
    const annual = amount * PAY_PERIODS_PER_YEAR[period ? PAY_PERIOD_UNITS[period] : "YEAR"];
    if (annual >= MIN_ANNUAL_PAY && annual <= MAX_ANNUAL_PAY) {
      return annual;
    }
  }
  return undefined;
}
