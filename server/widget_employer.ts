import type { PayGap } from "./gender_pay_gap";
import { matchSbtiCompany, SbtiSnapshot } from "./sbti_snapshot";

export type WidgetEmployerTarget = "set" | "committed" | "removed" | "not_listed";

export type WidgetEmployerSignals = {
  name: string;
  target: WidgetEmployerTarget;
  matchedName?: string;
  matchConfidence?: "exact" | "likely";
  alignment?: string;
  nearTermYear?: number;
  netZeroYear?: number;
  payGap?: PayGap;
};

const TARGET_BY_STATUS: Record<string, WidgetEmployerTarget> = {
  "Targets set": "set",
  Committed: "committed",
  "Commitment removed": "removed",
};

function parseYear(value: string | null): number | undefined {
  const match = value?.match(/20\d{2}/);
  return match ? Number(match[0]) : undefined;
}

/** Looks an employer up in the bundled SBTi and pay gap snapshots. No network call. */
export function createWidgetEmployerLookup(
  snapshot: SbtiSnapshot | null,
  lookupPayGap: (employer: string) => PayGap | undefined = () => undefined,
) {
  return (employer: string): WidgetEmployerSignals | undefined => {
    const name = employer.trim();
    if (!snapshot || !name) {
      return undefined;
    }
    const payGap = lookupPayGap(name);
    const match = matchSbtiCompany(name, snapshot);
    const target = TARGET_BY_STATUS[match.near_term_status ?? ""];
    if (match.match_status === "no_match" || !target) {
      return { name, target: "not_listed", payGap };
    }

    const signals: WidgetEmployerSignals = {
      name,
      target,
      matchedName: match.matched_company_name ?? undefined,
      matchConfidence: match.match_status === "matched" ? "exact" : "likely",
      payGap,
    };
    if (target === "set") {
      // "1.5°C/Well-below 2°C" lists one entry per target; the first covers direct emissions.
      signals.alignment = match.near_term_target_classification?.split("/")[0];
      signals.nearTermYear = parseYear(match.near_term_target_year);
      if (match.net_zero_status === "Targets set") {
        signals.netZeroYear = parseYear(match.net_zero_year);
      }
    }
    return signals;
  };
}
