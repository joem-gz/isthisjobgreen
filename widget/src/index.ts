import "./styles.css";
import { detectAgencyDisclosure } from "../../src/employer/agency";
import {
  extractJobPostingJsonLd,
  formatJobLocation,
  JobPostingExtract,
} from "../../src/extractors/jobposting_jsonld";
import { classifyLocation } from "../../src/geo/location_classifier";
import { mountTray } from "./compare_view";
import {
  cleanHybridLocation,
  findAnnualPay,
  findWorkplaceDays,
  htmlToText,
  readAnnualPay,
} from "./job_text";
import { parsePayload, WidgetPayload } from "./payload";
import { fetchScore, WidgetScoreRequest } from "./request";
import { cleanJobUrl } from "./shortlist";
import { JobContext, mountView, RENDERED_ATTR, WidgetTheme, WidgetView } from "./views";

export { normalizePayload } from "./payload";
export type { WidgetBreakdown, WidgetPayload, WidgetStatus } from "./payload";
export { resolveScoreEndpoint } from "./request";

export type WidgetInitOptions = {
  root?: ParentNode;
  doc?: Document;
  apiBaseUrl?: string;
  cardSelector?: string;
  fields?: WidgetCardFields;
  observeMutations?: boolean;
  /** `auto` follows the visitor's system setting. Default `light`. */
  theme?: WidgetTheme;
  /** `false` hides the bookmarks and the comparison. Default `true`. */
  shortlist?: boolean;
};

export type WidgetCardFields = {
  employer?: string;
  location?: string;
  link?: string;
  title?: string;
};

const DATA_ATTR = "data-carbonrank";
const VIEW_ATTR = "data-carbonrank-view";
const PAYLOAD_ATTR = "data-carbonrank-payload";
const DEFAULT_CARD_SELECTOR = "[data-carbonrank-card]";
const CARD_PROCESSED_ATTR = "data-carbonrank-card-processed";
const CARD_HOST_ATTR = "data-carbonrank-card-host";
const DETAIL_HOST_ATTR = "data-carbonrank-detail";
const MAX_CARD_TEXT_LENGTH = 5_000;

// The widget never resolves place names itself: the location index is large and
// lives on the server, which resolves `locationName` when no coordinates are sent.
// Only cheap local checks (remote / missing / too broad) short-circuit here.
type LocationCheck =
  | {
      kind: "wfh";
      reason: string;
    }
  | {
      kind: "no_data";
      reason: string;
    }
  | {
      kind: "request";
      location: Pick<WidgetScoreRequest, "locationName" | "lat" | "lon">;
    };

type WidgetRuntime = {
  cardObserver?: MutationObserver;
};

const widgetRuntimes = new WeakMap<Document, WidgetRuntime>();

function getRuntime(doc: Document): WidgetRuntime {
  const existing = widgetRuntimes.get(doc);
  if (existing) {
    return existing;
  }
  const runtime: WidgetRuntime = {};
  widgetRuntimes.set(doc, runtime);
  return runtime;
}

function normalizeText(value: string | null | undefined): string {
  return value ? value.trim() : "";
}

function parseNumber(value: string | null | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function hasServerPayload(root: ParentNode): boolean {
  if (!(root instanceof Document) && !(root instanceof Element)) {
    return false;
  }
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(`[${DATA_ATTR}]`));
  return nodes.some((node) => Boolean(normalizeText(node.getAttribute(DATA_ATTR))));
}

function checkLocation(rawLocation: string, lat?: number, lon?: number): LocationCheck {
  const locationName = cleanHybridLocation(rawLocation);
  if (typeof lat === "number" && typeof lon === "number") {
    // Coordinates supplied by the page itself (JSON-LD geo or data attributes).
    return { kind: "request", location: { locationName, lat, lon } };
  }

  const classification = classifyLocation(locationName);
  if (classification.kind === "wfh") {
    return { kind: "wfh", reason: "Remote role" };
  }

  if (classification.kind === "no_data") {
    return { kind: "no_data", reason: classification.reason };
  }

  return { kind: "request", location: { locationName: classification.raw } };
}

function isRemoteCandidate(jobPosting: JobPostingExtract): boolean {
  const normalized = jobPosting.jobLocationType.map((value) => value.toUpperCase());
  return normalized.includes("TELECOMMUTE") ||
    jobPosting.applicantLocationRequirements.length > 0;
}

function extractGeo(jobPosting: JobPostingExtract): { lat?: number; lon?: number } {
  for (const location of jobPosting.jobLocations) {
    if (typeof location.latitude === "number" && typeof location.longitude === "number") {
      return { lat: location.latitude, lon: location.longitude };
    }
  }
  return {};
}

function createDebounced(callback: () => void, delayMs: number): () => void {
  let timer: number | undefined;
  return () => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    timer = window.setTimeout(callback, delayMs);
  };
}

function resolveDocument(options?: WidgetInitOptions): Document {
  if (options?.doc) {
    return options.doc;
  }
  if (options?.root && !(options.root instanceof Document)) {
    return options.root.ownerDocument ?? document;
  }
  return options?.root instanceof Document ? options.root : document;
}

function renderPayload(
  host: HTMLElement,
  kind: WidgetView["kind"],
  payload: WidgetPayload | null,
  context: JobContext,
  options: WidgetInitOptions,
  doc: Document,
  retry?: () => void,
): void {
  const payloadKey = JSON.stringify([payload, context]);
  if (
    host.getAttribute(RENDERED_ATTR) === "true" &&
    host.getAttribute(PAYLOAD_ATTR) === payloadKey
  ) {
    return;
  }
  mountView({
    host,
    doc,
    kind,
    payload,
    context,
    apiBaseUrl: options.apiBaseUrl,
    theme: options.theme ?? "light",
    canShortlist: options.shortlist !== false,
    retry,
  });
  host.setAttribute(PAYLOAD_ATTR, payloadKey);
}

async function requestScore(
  host: HTMLElement,
  kind: WidgetView["kind"],
  request: WidgetScoreRequest,
  context: JobContext,
  options: WidgetInitOptions,
  doc: Document,
): Promise<void> {
  const requestKey = JSON.stringify(request);
  if (host.dataset.carbonrankRequestKey === requestKey) {
    // Same request already finished or in flight for this host.
    return;
  }

  host.dataset.carbonrankRequestKey = requestKey;
  host.dataset.carbonrankRequestState = "loading";
  // A remote role is already answered; only the employer check is still to come.
  const known: WidgetPayload | null = request.remoteFlag
    ? { status: "wfh", reason: "Remote role" }
    : null;
  renderPayload(host, kind, known ?? { status: "loading" }, context, options, doc);

  const payload = await fetchScore(request, options.apiBaseUrl, doc);
  if (host.dataset.carbonrankRequestKey !== requestKey) {
    // A newer request for this host started while this one was in flight.
    return;
  }
  const retry = () => {
    delete host.dataset.carbonrankRequestKey;
    void requestScore(host, kind, request, context, options, doc);
  };
  const result = known ? { ...known, employerSignals: payload.employerSignals } : payload;
  renderPayload(host, kind, result, context, options, doc, retry);
  host.dataset.carbonrankRequestState = "done";
}

function ensureDetailHost(doc: Document): HTMLElement {
  const existing = doc.querySelector(`[${DETAIL_HOST_ATTR}]`);
  if (existing instanceof HTMLElement) {
    return existing;
  }

  const host = doc.createElement("div");
  host.setAttribute(DETAIL_HOST_ATTR, "true");

  const heading = doc.querySelector("h1");
  if (heading?.parentElement) {
    heading.insertAdjacentElement("afterend", host);
  } else {
    const target = doc.body ?? doc.documentElement;
    target.prepend(host);
  }

  return host;
}

function readJobPostingContext(jobPosting: JobPostingExtract, doc: Document): JobContext {
  const description = htmlToText(jobPosting.description ?? "");
  const context: JobContext = {
    title: jobPosting.title,
    employer: jobPosting.hiringOrganizationName,
    url: cleanJobUrl(doc.location?.href),
  };
  const workplaceDays = findWorkplaceDays(`${jobPosting.title}. ${description}`);
  if (workplaceDays) {
    context.workplaceDays = workplaceDays;
  }
  const annualPay = readAnnualPay(jobPosting.baseSalary);
  if (annualPay) {
    context.annualPay = annualPay;
  }
  if (detectAgencyDisclosure(description).isAgency) {
    context.viaAgency = true;
  }
  return context;
}

function handleJobPosting(
  jobPosting: JobPostingExtract,
  options: WidgetInitOptions,
  doc: Document,
): void {
  const host = ensureDetailHost(doc);
  const context = readJobPostingContext(jobPosting, doc);
  const locationName = formatJobLocation(jobPosting);
  // Some sites mark hybrid jobs as remote; an office and set days say otherwise.
  const isHybrid = Boolean(locationName && context.workplaceDays?.days);
  const remoteFlag = isRemoteCandidate(jobPosting) && !isHybrid;
  const employer = jobPosting.hiringOrganizationName;
  const request: WidgetScoreRequest = {
    title: jobPosting.title,
    employer,
    remoteFlag,
    jobUrl: normalizeText(doc.location?.href ?? ""),
  };

  if (remoteFlag) {
    if (employer && !context.viaAgency) {
      void requestScore(host, "panel", request, context, options, doc);
    } else {
      renderPayload(host, "panel", { status: "wfh", reason: "Remote role" }, context, options, doc);
    }
    return;
  }

  const { lat, lon } = extractGeo(jobPosting);
  const check = checkLocation(locationName, lat, lon);
  if (check.kind !== "request") {
    renderPayload(host, "panel", { status: check.kind, reason: check.reason }, context, options, doc);
    return;
  }

  void requestScore(host, "panel", { ...request, ...check.location }, context, options, doc);
}

function resolveCardText(card: HTMLElement, selector?: string): string {
  if (!selector) {
    return "";
  }
  const element = card.querySelector(selector);
  if (!(element instanceof HTMLElement)) {
    return "";
  }
  return normalizeText(element.textContent);
}

function resolveCardAttribute(card: HTMLElement, attribute: string): string {
  return normalizeText(card.getAttribute(attribute));
}

function resolveCardLink(
  card: HTMLElement,
  selector?: string,
): { href: string; text: string } {
  if (selector) {
    const link = card.querySelector(selector);
    if (link instanceof HTMLAnchorElement) {
      return {
        href: link.href,
        text: normalizeText(link.textContent),
      };
    }
    if (link instanceof HTMLElement) {
      return {
        href: normalizeText(link.getAttribute("href")),
        text: normalizeText(link.textContent),
      };
    }
  }

  return {
    href: resolveCardAttribute(card, "data-carbonrank-link"),
    text: resolveCardAttribute(card, "data-carbonrank-title"),
  };
}

/** Joins text with spaces, so "£42,000" and "2 days" in neighbouring tags stay apart. */
function readCardText(card: HTMLElement, doc: Document): string {
  const walker = doc.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  let length = 0;
  while (length < MAX_CARD_TEXT_LENGTH && walker.nextNode()) {
    const text = normalizeText(walker.currentNode.textContent).replace(/\s+/g, " ");
    if (text) {
      parts.push(text);
      length += text.length;
    }
  }
  return parts.join(" ");
}

function ensureCardHost(card: HTMLElement, doc: Document): HTMLElement {
  const existing = card.querySelector(`[${CARD_HOST_ATTR}]`);
  if (existing instanceof HTMLElement) {
    return existing;
  }
  const host = doc.createElement("div");
  host.setAttribute(CARD_HOST_ATTR, "true");
  card.prepend(host);
  return host;
}

function handleCard(
  card: HTMLElement,
  options: WidgetInitOptions,
  doc: Document,
): void {
  if (card.getAttribute(CARD_PROCESSED_ATTR) === "true") {
    return;
  }

  // Read the ad before adding our own text to the card.
  const cardText = readCardText(card, doc);
  const workplaceDays = findWorkplaceDays(cardText);
  const annualPay = findAnnualPay(cardText);
  const host = ensureCardHost(card, doc);
  card.setAttribute(CARD_PROCESSED_ATTR, "true");

  const fields = options.fields ?? {};
  const employer =
    resolveCardText(card, fields.employer) ||
    resolveCardAttribute(card, "data-carbonrank-employer");
  const locationName =
    resolveCardText(card, fields.location) ||
    resolveCardAttribute(card, "data-carbonrank-location");
  const linkInfo = resolveCardLink(card, fields.link);
  const title =
    resolveCardText(card, fields.title) ||
    linkInfo.text ||
    resolveCardAttribute(card, "data-carbonrank-title");

  const lat =
    parseNumber(card.getAttribute("data-carbonrank-lat")) ??
    parseNumber(card.getAttribute("data-carbonrank-latitude"));
  const lon =
    parseNumber(card.getAttribute("data-carbonrank-lon")) ??
    parseNumber(card.getAttribute("data-carbonrank-longitude"));

  // A bare "#" goes nowhere useful.
  const url = linkInfo.href.endsWith("#") ? undefined : cleanJobUrl(linkInfo.href);
  const context: JobContext = { title, employer, url };
  if (workplaceDays) {
    context.workplaceDays = workplaceDays;
  }
  if (annualPay) {
    context.annualPay = annualPay;
  }

  const check = checkLocation(locationName, lat, lon);
  if (check.kind !== "request") {
    renderPayload(host, "pill", { status: check.kind, reason: check.reason }, context, options, doc);
    return;
  }

  const request: WidgetScoreRequest = {
    title,
    employer,
    ...check.location,
    remoteFlag: false,
    jobUrl: linkInfo.href,
  };

  void requestScore(host, "pill", request, context, options, doc);
}

function scanCards(options: WidgetInitOptions, doc: Document): void {
  const selector = options.cardSelector ?? DEFAULT_CARD_SELECTOR;
  if (!selector) {
    return;
  }

  const root = options.root ?? doc;
  const cards = Array.from(root.querySelectorAll<HTMLElement>(selector));
  if (cards.length === 0) {
    return;
  }

  for (const card of cards) {
    handleCard(card, options, doc);
  }
}

function initJobPosting(options: WidgetInitOptions, doc: Document): void {
  if (hasServerPayload(options.root ?? doc)) {
    return;
  }
  const jobPostings = extractJobPostingJsonLd(doc);
  if (jobPostings.length === 0) {
    return;
  }
  handleJobPosting(jobPostings[0], options, doc);
}

function initCardObserver(options: WidgetInitOptions, doc: Document): void {
  if (options.observeMutations === false) {
    return;
  }

  const runtime = getRuntime(doc);
  if (runtime.cardObserver) {
    return;
  }

  const scheduleScan = createDebounced(() => scanCards(options, doc), 150);
  const target = doc.body ?? doc.documentElement;
  const observer = new MutationObserver(scheduleScan);
  observer.observe(target, { childList: true, subtree: true });
  runtime.cardObserver = observer;
}

function resolveServerView(
  node: HTMLElement,
  payload: WidgetPayload | null,
  options: WidgetInitOptions,
): WidgetView["kind"] {
  // Looking up a home needs an endpoint. Without one, the score is all we can show.
  if (!payload?.place || !options.apiBaseUrl) {
    return "badge";
  }
  return node.getAttribute(VIEW_ATTR) === "panel" ? "panel" : "pill";
}

export function renderAll(options: WidgetInitOptions = {}): void {
  const root = options.root ?? options.doc ?? document;
  const doc = resolveDocument(options);
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(`[${DATA_ATTR}]`));
  for (const node of nodes) {
    const payload = parsePayload(node.getAttribute(DATA_ATTR));
    const kind = resolveServerView(node, payload, options);
    const context: JobContext = {
      title: resolveCardAttribute(node, "data-carbonrank-title") || undefined,
      employer: resolveCardAttribute(node, "data-carbonrank-employer") || payload?.employerSignals?.name,
      url: cleanJobUrl(
        node.getAttribute("data-carbonrank-link") ??
          (kind === "panel" ? doc.location?.href : undefined),
      ),
    };
    renderPayload(node, kind, payload, context, options, doc);
  }
  if (options.shortlist !== false) {
    mountTray({ doc, apiBaseUrl: options.apiBaseUrl, theme: options.theme ?? "light" });
  }
}

export function init(options: WidgetInitOptions = {}): void {
  const doc = resolveDocument(options);
  const run = () => {
    renderAll(options);
    initJobPosting(options, doc);
    scanCards(options, doc);
    initCardObserver(options, doc);
  };

  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", run, { once: true });
  } else {
    run();
  }
}
