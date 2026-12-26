export type WidgetBreakdown = {
  distanceKm?: number;
  officeDaysPerWeek?: number;
  annualKm?: number;
  emissionFactorKgPerKm?: number;
  annualKgCO2e?: number;
};

export type WidgetStatus = "ok" | "wfh" | "no_data" | "error" | "loading";

/** Where a job (or a visitor's home) is. */
export type WidgetPlace = {
  name: string;
  area?: string;
  lat: number;
  lon: number;
  station?: { name: string; km: number };
};

/** From the employer's yearly gender pay gap report, if it has to file one. */
export type WidgetPayGap = {
  reportedBy: string;
  matchConfidence: "exact" | "likely";
  /** Median hourly gap in percent. Positive means women earn less. */
  medianPercent: number;
  typicalPercent?: number;
  reportYear?: string;
  employees?: string;
};

export type WidgetEmployerSignals = {
  name: string;
  target: "set" | "committed" | "removed" | "not_listed";
  matchedName?: string;
  matchConfidence?: "exact" | "likely";
  alignment?: string;
  nearTermYear?: number;
  netZeroYear?: number;
  payGap?: WidgetPayGap;
};

export type WidgetPayload = {
  status?: WidgetStatus;
  badgeText?: string;
  score?: number;
  breakdown?: WidgetBreakdown;
  reason?: string;
  place?: WidgetPlace;
  employerSignals?: WidgetEmployerSignals;
};

const MAX_BADGE_TEXT_LENGTH = 40;
const MAX_REASON_LENGTH = 160;
const MAX_NAME_LENGTH = 80;
const MAX_ALIGNMENT_LENGTH = 24;
const MAX_PAY_GAP_PERCENT = 100;
const WIDGET_STATUSES: readonly WidgetStatus[] = ["ok", "wfh", "no_data", "error", "loading"];
const EMPLOYER_TARGETS: readonly WidgetEmployerSignals["target"][] = [
  "set",
  "committed",
  "removed",
  "not_listed",
];
const BREAKDOWN_KEYS: readonly (keyof WidgetBreakdown)[] = [
  "distanceKm",
  "officeDaysPerWeek",
  "annualKm",
  "emissionFactorKgPerKm",
  "annualKgCO2e",
];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function cleanString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const collapsed = value.replace(/\s+/g, " ").trim();
  if (!collapsed) {
    return undefined;
  }
  return collapsed.length > maxLength ? `${collapsed.slice(0, maxLength - 1).trimEnd()}…` : collapsed;
}

function cleanYear(value: unknown): number | undefined {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 2015 && value <= 2100
    ? value
    : undefined;
}

export function normalizePlace(value: unknown): WidgetPlace | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const name = cleanString(value.name, MAX_NAME_LENGTH);
  const { lat, lon } = value;
  if (
    !name ||
    !isFiniteNumber(lat) ||
    !isFiniteNumber(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  ) {
    return undefined;
  }
  const place: WidgetPlace = { name, lat, lon };
  const area = cleanString(value.area, MAX_NAME_LENGTH);
  if (area) {
    place.area = area;
  }
  if (isRecord(value.station)) {
    const stationName = cleanString(value.station.name, MAX_NAME_LENGTH);
    if (stationName && isFiniteNumber(value.station.km) && value.station.km >= 0) {
      place.station = { name: stationName, km: value.station.km };
    }
  }
  return place;
}

function isPercent(value: unknown): value is number {
  return isFiniteNumber(value) && Math.abs(value) < MAX_PAY_GAP_PERCENT;
}

function normalizePayGap(value: unknown): WidgetPayGap | undefined {
  if (!isRecord(value) || !isPercent(value.medianPercent)) {
    return undefined;
  }
  const reportedBy = cleanString(value.reportedBy, MAX_NAME_LENGTH);
  if (!reportedBy) {
    return undefined;
  }
  return {
    reportedBy,
    matchConfidence: value.matchConfidence === "exact" ? "exact" : "likely",
    medianPercent: value.medianPercent,
    typicalPercent: isPercent(value.typicalPercent) ? value.typicalPercent : undefined,
    reportYear: cleanString(value.reportYear, MAX_ALIGNMENT_LENGTH),
    employees: cleanString(value.employees, MAX_ALIGNMENT_LENGTH),
  };
}

export function normalizeEmployerSignals(value: unknown): WidgetEmployerSignals | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const name = cleanString(value.name, MAX_NAME_LENGTH);
  const target = EMPLOYER_TARGETS.find((entry) => entry === value.target);
  if (!name || !target) {
    return undefined;
  }
  const signals: WidgetEmployerSignals = { name, target };
  const matchedName = cleanString(value.matchedName, MAX_NAME_LENGTH);
  if (matchedName) {
    signals.matchedName = matchedName;
    signals.matchConfidence = value.matchConfidence === "exact" ? "exact" : "likely";
  }
  const alignment = cleanString(value.alignment, MAX_ALIGNMENT_LENGTH);
  if (alignment) {
    signals.alignment = alignment;
  }
  const nearTermYear = cleanYear(value.nearTermYear);
  if (nearTermYear) {
    signals.nearTermYear = nearTermYear;
  }
  const netZeroYear = cleanYear(value.netZeroYear);
  if (netZeroYear) {
    signals.netZeroYear = netZeroYear;
  }
  const payGap = normalizePayGap(value.payGap);
  if (payGap) {
    signals.payGap = payGap;
  }
  return signals;
}

/**
 * Keeps only known fields with the expected types. SSR attributes and API
 * responses are both untrusted input, so nothing is passed through as-is.
 */
export function normalizePayload(value: unknown): WidgetPayload | null {
  if (!isRecord(value)) {
    return null;
  }

  const payload: WidgetPayload = {};
  if (WIDGET_STATUSES.includes(value.status as WidgetStatus)) {
    payload.status = value.status as WidgetStatus;
  }
  const badgeText = cleanString(value.badgeText, MAX_BADGE_TEXT_LENGTH);
  if (badgeText) {
    payload.badgeText = badgeText;
  }
  const reason = cleanString(value.reason, MAX_REASON_LENGTH);
  if (reason) {
    payload.reason = reason;
  }
  if (isFiniteNumber(value.score)) {
    payload.score = value.score;
  }
  if (isRecord(value.breakdown)) {
    const source = value.breakdown;
    const breakdown: WidgetBreakdown = {};
    for (const key of BREAKDOWN_KEYS) {
      const entry = source[key];
      if (isFiniteNumber(entry)) {
        breakdown[key] = entry;
      }
    }
    payload.breakdown = breakdown;
  }
  const place = normalizePlace(value.place);
  if (place) {
    payload.place = place;
  }
  const employerSignals = normalizeEmployerSignals(value.employerSignals);
  if (employerSignals) {
    payload.employerSignals = employerSignals;
  }
  return payload;
}

export function parsePayload(raw: string | null): WidgetPayload | null {
  if (!raw) {
    return null;
  }
  try {
    return normalizePayload(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function resolveAnnualKg(payload: WidgetPayload): number | undefined {
  const annualKg = payload.score ?? payload.breakdown?.annualKgCO2e;
  return isFiniteNumber(annualKg) && annualKg >= 0 ? annualKg : undefined;
}
