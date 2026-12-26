import type { WorkplaceDays } from "./job_text";
import {
  cleanString,
  isFiniteNumber,
  isRecord,
  normalizeEmployerSignals,
  normalizePlace,
  WidgetEmployerSignals,
  WidgetPlace,
} from "./payload";
import { createStoredValue, StoredValue } from "./stored_value";

/** What we need to compare a job later, without going back to its page. */
export type SavedJob = {
  title: string;
  employer?: string;
  url?: string;
  /** Missing for remote jobs. */
  place?: WidgetPlace;
  workplaceDays?: WorkplaceDays;
  annualPay?: number;
  viaAgency?: boolean;
  employerSignals?: WidgetEmployerSignals;
};

export type Shortlist = Pick<StoredValue<SavedJob[]>, "get" | "clear" | "subscribe"> & {
  find: (job: SavedJob) => SavedJob | undefined;
  isFull: () => boolean;
  add: (job: SavedJob) => void;
  remove: (job: SavedJob) => void;
  /** Takes in fresher details for a job that is already on the list. */
  refresh: (job: SavedJob) => void;
};

export const SHORTLIST_KEY = "isthisjobgreen:shortlist";
/** More columns than this don't fit on a phone, or in anyone's head. */
export const MAX_SHORTLIST = 3;
const MAX_TEXT_LENGTH = 120;
const MAX_URL_LENGTH = 2_000;
const shortlists = new WeakMap<Document, Shortlist>();

/** Only ordinary web links: stored text must never turn into a `javascript:` link. */
export function cleanJobUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > MAX_URL_LENGTH) {
    return undefined;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Tidies anything job-shaped, so a job compares equal before and after it is stored. */
export function toSavedJob(value: unknown): SavedJob | undefined {
  const title = isRecord(value) && cleanString(value.title, MAX_TEXT_LENGTH);
  if (!isRecord(value) || !title) {
    return undefined;
  }
  const { workplaceDays, annualPay } = value;
  const days = isRecord(workplaceDays) ? workplaceDays.days : undefined;
  return {
    title,
    employer: cleanString(value.employer, MAX_TEXT_LENGTH),
    url: cleanJobUrl(value.url),
    place: normalizePlace(value.place),
    workplaceDays: isRecord(workplaceDays)
      ? isFiniteNumber(days) && [1, 2, 3, 4, 5].includes(days)
        ? { days }
        : {}
      : undefined,
    annualPay: isFiniteNumber(annualPay) && annualPay > 0 ? annualPay : undefined,
    viaAgency: value.viaAgency === true || undefined,
    employerSignals: normalizeEmployerSignals(value.employerSignals),
  };
}

function parseShortlist(value: unknown): SavedJob[] {
  return Array.isArray(value)
    ? value
        .map(toSavedJob)
        .filter((job) => job !== undefined)
        .slice(0, MAX_SHORTLIST)
    : [];
}

function sameText(a: string | undefined, b: string | undefined): boolean {
  return (a ?? "").toLowerCase() === (b ?? "").toLowerCase();
}

/**
 * A card and its job page often differ in tracking parameters or in how they write the
 * place, so either one will do. A link alone won't: some sites use one URL for every job.
 */
export function isSameJob(a: SavedJob, b: SavedJob): boolean {
  return (
    sameText(a.title, b.title) &&
    sameText(a.employer, b.employer) &&
    (sameText(a.place?.name, b.place?.name) || (a.url !== undefined && a.url === b.url))
  );
}

export function getShortlist(doc: Document): Shortlist {
  const existing = shortlists.get(doc);
  if (existing) {
    return existing;
  }
  const { get, set, clear, subscribe } = createStoredValue(doc, SHORTLIST_KEY, parseShortlist);
  const find = (job: SavedJob) => get().find((entry) => isSameJob(entry, job));
  const isFull = () => get().length >= MAX_SHORTLIST;
  const shortlist: Shortlist = {
    get,
    clear,
    subscribe,
    find,
    isFull,
    add: (job) => {
      if (!find(job) && !isFull()) {
        set([...get(), job]);
      }
    },
    remove: (job) => {
      const next = get().filter((entry) => !isSameJob(entry, job));
      if (next.length > 0) {
        set(next);
      } else {
        clear();
      }
    },
    refresh: (job) => {
      const saved = find(job);
      if (!saved) {
        return;
      }
      const next: SavedJob = {
        ...job,
        annualPay: job.annualPay ?? saved.annualPay,
        employerSignals: job.employerSignals ?? saved.employerSignals,
      };
      if (JSON.stringify(next) !== JSON.stringify(saved)) {
        set(get().map((entry) => (entry === saved ? next : entry)));
      }
    },
  };
  shortlists.set(doc, shortlist);
  return shortlist;
}
