import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { normalizeEmployerName } from "../src/employer/normalize";

type PayGapRow = [name: string, medianGap: number, sizeIndex: number];

export type PayGapSnapshot = {
  meta: { report_year: string; typical_gap: number; sizes: string[] };
  employers: PayGapRow[];
};

export type PayGap = {
  /** The company that filed the report, which may not be the name in the ad. */
  reportedBy: string;
  matchConfidence: "exact" | "likely";
  /** Median hourly gap in percent. Positive means women earn less. */
  medianPercent: number;
  /** The middle employer's gap, for comparison. */
  typicalPercent: number;
  reportYear: string;
  employees?: string;
};

const SNAPSHOT_PATH = ["gender_pay_gap", "employers.json"];
/** Words that tell apart companies in one group, not one employer from another. */
const GROUP_WORDS = new Set([
  "britain",
  "employment",
  "england",
  "europe",
  "gb",
  "great",
  "international",
  "management",
  "operations",
  "services",
  "stores",
  "trading",
  "uk",
]);

/** A missing snapshot only switches this check off. */
export function loadPayGapSnapshot(): PayGapSnapshot | null {
  for (const root of [resolve("server", "data"), resolve("data")]) {
    try {
      return JSON.parse(readFileSync(resolve(root, ...SNAPSHOT_PATH), "utf-8")) as PayGapSnapshot;
    } catch {
      // Try the next place.
    }
  }
  console.warn("[PayGap] Unable to load snapshot");
  return null;
}

/** "Octopus Energy Limited", but not "Octopus Energy Group Limited". */
function strictKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+(?:ltd|limited|plc|llp)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** "Tesco Stores Limited" -> "tesco". */
function groupKey(name: string): string {
  const words = normalizeEmployerName(name).replace(/^the /, "").split(" ");
  while (words.length > 1 && GROUP_WORDS.has(words[words.length - 1])) {
    words.pop();
  }
  return normalizeEmployerName(words.join(" "));
}

function buildIndex(rows: PayGapRow[], toKey: (name: string) => string) {
  const index = new Map<string, PayGapRow[]>();
  for (const row of rows) {
    const key = toKey(row[0]);
    if (key) {
      index.set(key, [...(index.get(key) ?? []), row]);
    }
  }
  return index;
}

/** One clear answer, or the clearly biggest company. Never a coin toss. */
function pickOne(rows: PayGapRow[]): PayGapRow | undefined {
  const [first, second] = [...rows].sort((a, b) => b[2] - a[2]);
  return !second || first[2] > second[2] ? first : undefined;
}

export function createPayGapLookup(snapshot: PayGapSnapshot | null) {
  if (!snapshot) {
    return () => undefined;
  }
  const { meta, employers } = snapshot;
  const levels = [
    { toKey: strictKey, matchConfidence: "exact" },
    { toKey: normalizeEmployerName, matchConfidence: "exact" },
    { toKey: groupKey, matchConfidence: "likely" },
  ].map((level) => ({ ...level, index: buildIndex(employers, level.toKey) }));

  return (employer: string): PayGap | undefined => {
    for (const { toKey, index, matchConfidence } of levels) {
      const rows = index.get(toKey(employer));
      if (!rows) {
        continue;
      }
      const match = pickOne(rows);
      return (
        match && {
          reportedBy: match[0],
          matchConfidence: matchConfidence as PayGap["matchConfidence"],
          medianPercent: match[1],
          typicalPercent: meta.typical_gap,
          reportYear: meta.report_year,
          employees: meta.sizes[match[2]],
        }
      );
    }
    return undefined;
  };
}
