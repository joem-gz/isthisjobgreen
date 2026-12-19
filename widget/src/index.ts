import "./styles.css";
import {
  extractJobPostingJsonLd,
  formatJobLocation,
  JobPostingExtract,
} from "../../src/extractors/jobposting_jsonld";
import { classifyLocation } from "../../src/geo/location_classifier";
import { resolvePlaceFromLocationTokens } from "../../src/geo/place_resolver";
import { createAttributionLink } from "../../src/ui/attribution";
import { APP_LOG_PREFIX, APP_NAME } from "../../src/ui/brand";
import { TOOLTIP_COPY } from "../../src/ui/copy/tooltips";

export type WidgetBreakdown = {
  distanceKm?: number;
  officeDaysPerWeek?: number;
  annualKm?: number;
  emissionFactorKgPerKm?: number;
  annualKgCO2e?: number;
};

export type WidgetStatus = "ok" | "wfh" | "no_data" | "error" | "loading";

export type WidgetPayload = {
  status?: WidgetStatus;
  badgeText?: string;
  score?: number;
  breakdown?: WidgetBreakdown;
  reason?: string;
};

export type WidgetInitOptions = {
  root?: ParentNode;
  doc?: Document;
  apiBaseUrl?: string;
  cardSelector?: string;
  fields?: WidgetCardFields;
  observeMutations?: boolean;
};

export type WidgetCardFields = {
  employer?: string;
  location?: string;
  link?: string;
  title?: string;
};

const DATA_ATTR = "data-carbonrank";
const RENDERED_ATTR = "data-carbonrank-rendered";
const PAYLOAD_ATTR = "data-carbonrank-payload";
const MODAL_ID = "carbonrank-widget-modal";
const MODAL_TITLE_ID = "carbonrank-widget-modal-title";
const DEFAULT_API_BASE = "/api/widget/score";
const DEFAULT_CARD_SELECTOR = "[data-carbonrank-card]";
const CARD_PROCESSED_ATTR = "data-carbonrank-card-processed";
const CARD_HOST_ATTR = "data-carbonrank-card-host";
const DETAIL_HOST_ATTR = "data-carbonrank-detail";
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_BADGE_TEXT_LENGTH = 40;
const MAX_REASON_LENGTH = 160;
const WIDGET_STATUSES: readonly WidgetStatus[] = ["ok", "wfh", "no_data", "error", "loading"];
const BREAKDOWN_KEYS: readonly (keyof WidgetBreakdown)[] = [
  "distanceKm",
  "officeDaysPerWeek",
  "annualKm",
  "emissionFactorKgPerKm",
  "annualKgCO2e",
];
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type ModalState = {
  modal: HTMLDivElement;
  dialog: HTMLDivElement;
  closeButton: HTMLButtonElement;
  lastActive?: HTMLElement | null;
};

type WidgetScoreRequest = {
  title?: string;
  employer?: string;
  locationName?: string;
  lat?: number;
  lon?: number;
  remoteFlag?: boolean;
  jobUrl?: string;
};

type ResolvedLocation =
  | {
      kind: "wfh";
      reason: string;
    }
  | {
      kind: "no_data";
      reason: string;
    }
  | {
      kind: "resolved";
      lat: number;
      lon: number;
      locationName: string;
    };

type WidgetRuntime = {
  cardObserver?: MutationObserver;
};

const modalStates = new WeakMap<Document, ModalState>();
const widgetRuntimes = new WeakMap<Document, WidgetRuntime>();

export function resolveScoreEndpoint(configuredUrl: string, pageHref: string): string | null {
  try {
    const pageUrl = new URL(pageHref);
    if (pageUrl.protocol !== "http:" && pageUrl.protocol !== "https:") {
      return configuredUrl;
    }
    const resolvedUrl = new URL(configuredUrl, pageUrl);
    return resolvedUrl.origin === pageUrl.origin ? resolvedUrl.toString() : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function cleanString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const collapsed = value.replace(/\s+/g, " ").trim();
  if (!collapsed) {
    return undefined;
  }
  return collapsed.length > maxLength ? `${collapsed.slice(0, maxLength - 1).trimEnd()}…` : collapsed;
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
  return payload;
}

function parsePayload(raw: string | null): WidgetPayload | null {
  if (!raw) {
    return null;
  }
  try {
    return normalizePayload(JSON.parse(raw));
  } catch {
    return null;
  }
}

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

function createDefinition(
  doc: Document,
  term: string,
  description: string,
): [HTMLElement, HTMLElement] {
  const termEl = doc.createElement("dt");
  termEl.className = "carbonrank-widget__modal-term";
  termEl.textContent = term;
  const descriptionEl = doc.createElement("dd");
  descriptionEl.className = "carbonrank-widget__modal-definition";
  descriptionEl.textContent = description;
  return [termEl, descriptionEl];
}

function hasServerPayload(root: ParentNode): boolean {
  if (!(root instanceof Document) && !(root instanceof Element)) {
    return false;
  }
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(`[${DATA_ATTR}]`));
  return nodes.some((node) => Boolean(normalizeText(node.getAttribute(DATA_ATTR))));
}

function resolveLocation(
  locationName: string,
  lat?: number,
  lon?: number,
  allowWfh = true,
): ResolvedLocation {
  if (typeof lat === "number" && typeof lon === "number") {
    return {
      kind: "resolved",
      lat,
      lon,
      locationName,
    };
  }

  const classification = classifyLocation(locationName);
  if (classification.kind === "wfh" && allowWfh) {
    return { kind: "wfh", reason: "Remote role" };
  }

  if (classification.kind === "no_data") {
    return { kind: "no_data", reason: classification.reason };
  }

  if (classification.kind === "wfh") {
    return { kind: "no_data", reason: "Remote role" };
  }

  const resolved = resolvePlaceFromLocationTokens(classification.tokens);
  if (resolved.kind === "unresolved") {
    return { kind: "no_data", reason: "Cannot resolve place" };
  }

  return {
    kind: "resolved",
    lat: resolved.lat,
    lon: resolved.lon,
    locationName: resolved.chosenName,
  };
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

function resolveAnnualKg(payload: WidgetPayload): number | undefined {
  const annualKg = payload.score ?? payload.breakdown?.annualKgCO2e;
  return isFiniteNumber(annualKg) && annualKg >= 0 ? annualKg : undefined;
}

function formatKg(value: number): string {
  return Math.round(value).toLocaleString("en-GB");
}

/** Visual state used for styling; separate from the payload status. */
function resolveDisplayStatus(payload: WidgetPayload | null): string {
  if (!payload) {
    return "invalid";
  }
  if (payload.status === "ok" && resolveAnnualKg(payload) === undefined && !payload.badgeText) {
    return "invalid";
  }
  return payload.status ?? (resolveAnnualKg(payload) === undefined ? "invalid" : "ok");
}

function formatBadgeText(payload: WidgetPayload | null): string {
  if (!payload) {
    return "Unavailable";
  }
  if (payload.badgeText) {
    return payload.badgeText;
  }
  if (payload.status === "wfh") {
    return "0 kgCO2e/yr";
  }
  if (payload.status === "no_data") {
    return "No data";
  }
  if (payload.status === "loading") {
    return "Calculating…";
  }
  if (payload.status === "error") {
    return "Unavailable";
  }
  const annualKg = resolveAnnualKg(payload);
  if (annualKg !== undefined) {
    return `${formatKg(annualKg)} kgCO2e/yr`;
  }
  return "Unavailable";
}

function formatReason(payload: WidgetPayload | null): string | null {
  if (!payload) {
    return "We couldn't read this estimate.";
  }
  if (payload.reason) {
    return payload.reason;
  }
  switch (payload.status) {
    case "wfh":
      return "Remote role; commute assumed 0.";
    case "no_data":
      return "Location missing or too broad.";
    case "error":
      return "We couldn't calculate an estimate.";
    case "loading":
      return null;
    default:
      return resolveAnnualKg(payload) === undefined && !payload.badgeText
        ? "We couldn't read this estimate."
        : null;
  }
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

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => !element.hidden && element.getAttribute("aria-hidden") !== "true",
  );
}

function ensureModal(doc: Document): ModalState {
  const existing = modalStates.get(doc);
  if (existing?.modal.isConnected) {
    return existing;
  }

  const modal = doc.createElement("div");
  modal.id = MODAL_ID;
  modal.className = "carbonrank-widget__modal";
  modal.hidden = true;
  modal.setAttribute("aria-hidden", "true");

  const backdrop = doc.createElement("div");
  backdrop.className = "carbonrank-widget__modal-backdrop";
  backdrop.setAttribute("data-carbonrank-modal-close", "true");

  const dialog = doc.createElement("div");
  dialog.className = "carbonrank-widget__modal-dialog";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", MODAL_TITLE_ID);
  dialog.tabIndex = -1;

  const header = doc.createElement("div");
  header.className = "carbonrank-widget__modal-header";

  const title = doc.createElement("h2");
  title.id = MODAL_TITLE_ID;
  title.className = "carbonrank-widget__modal-title";
  title.textContent = "How we calculate";

  const closeButton = doc.createElement("button");
  closeButton.type = "button";
  closeButton.className = "carbonrank-widget__modal-close";
  closeButton.setAttribute("aria-label", "Close");
  closeButton.textContent = "×";

  header.append(title, closeButton);

  const body = doc.createElement("div");
  body.className = "carbonrank-widget__modal-body";
  const intro = doc.createElement("p");
  intro.textContent = `${APP_NAME} estimates commute emissions using the job location, typical distance, and a transport factor.`;
  const partner = doc.createElement("p");
  partner.textContent = "Partners may provide additional data for more precise estimates.";
  const signals = doc.createElement("h3");
  signals.className = "carbonrank-widget__modal-section";
  signals.textContent = "Employer signals can include:";
  const signalsList = doc.createElement("dl");
  signalsList.className = "carbonrank-widget__modal-list";
  signalsList.append(
    ...createDefinition(doc, TOOLTIP_COPY.sic.label, TOOLTIP_COPY.sic.description),
    ...createDefinition(doc, TOOLTIP_COPY.sbti.label, TOOLTIP_COPY.sbti.description),
    ...createDefinition(
      doc,
      TOOLTIP_COPY.sectorBaseline.label,
      TOOLTIP_COPY.sectorBaseline.description,
    ),
  );
  body.append(intro, partner, signals, signalsList);

  dialog.append(header, body);
  modal.append(backdrop, dialog);

  const target = doc.body ?? doc.documentElement;
  target.appendChild(modal);

  const state: ModalState = { modal, dialog, closeButton };
  const isFirstModal = !existing;
  modalStates.set(doc, state);

  const closeModal = () => {
    if (modal.hidden) {
      return;
    }
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    const lastActive = state.lastActive;
    state.lastActive = null;
    if (lastActive?.isConnected) {
      lastActive.focus();
    }
  };

  closeButton.addEventListener("click", closeModal);
  backdrop.addEventListener("click", closeModal);
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") {
      return;
    }
    const focusable = getFocusable(dialog);
    if (focusable.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = doc.activeElement;
    if (event.shiftKey && (active === first || active === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  });
  if (isFirstModal) {
    // One document-level listener; it always acts on the current modal.
    doc.addEventListener("keydown", (event) => {
      const current = modalStates.get(doc);
      if (event.key === "Escape" && current && !current.modal.hidden) {
        current.closeButton.click();
      }
    });
    // Pull focus back if it lands behind the open dialog (e.g. via a click).
    doc.addEventListener("focusin", (event) => {
      const current = modalStates.get(doc);
      if (
        current &&
        !current.modal.hidden &&
        event.target instanceof Node &&
        !current.modal.contains(event.target)
      ) {
        current.closeButton.focus();
      }
    });
  }

  return state;
}

function openModal(doc: Document, trigger?: HTMLElement | null): void {
  const state = ensureModal(doc);
  state.lastActive = trigger ?? (doc.activeElement as HTMLElement | null);
  state.modal.hidden = false;
  state.modal.setAttribute("aria-hidden", "false");
  state.dialog.scrollTop = 0;
  state.closeButton.focus();
}

function renderWidget(host: HTMLElement, payload: WidgetPayload | null, doc: Document): void {
  const payloadKey = JSON.stringify(payload ?? {});
  if (
    host.getAttribute(RENDERED_ATTR) === "true" &&
    host.getAttribute(PAYLOAD_ATTR) === payloadKey
  ) {
    return;
  }

  const displayStatus = resolveDisplayStatus(payload);
  const container = doc.createElement("div");
  container.className = "carbonrank-widget";
  container.setAttribute("data-status", displayStatus);
  if (displayStatus === "loading") {
    container.setAttribute("aria-busy", "true");
  }

  const label = doc.createElement("span");
  label.className = "carbonrank-widget__sr-only";
  label.textContent = "Estimated commute emissions:";

  const badge = doc.createElement("div");
  badge.className = "carbonrank-widget__badge";
  badge.setAttribute("role", "status");
  badge.textContent = formatBadgeText(payload);

  const reason = formatReason(payload);

  const actions = doc.createElement("div");
  actions.className = "carbonrank-widget__actions";
  const howButton = doc.createElement("button");
  howButton.type = "button";
  howButton.className = "carbonrank-widget__how";
  howButton.textContent = "How we calculate";
  howButton.addEventListener("click", () => openModal(doc, howButton));
  actions.appendChild(howButton);

  const attribution = doc.createElement("div");
  attribution.className = "carbonrank-widget__attribution";
  const attributionLink = createAttributionLink(doc, {
    className: "carbonrank-widget__attribution-link",
  });
  attribution.appendChild(attributionLink);

  const footer = doc.createElement("div");
  footer.className = "carbonrank-widget__footer";
  footer.append(actions, attribution);

  container.append(label, badge);
  if (reason) {
    const reasonEl = doc.createElement("p");
    reasonEl.className = "carbonrank-widget__reason";
    reasonEl.textContent = reason;
    container.append(reasonEl);
  }
  container.append(footer);
  host.textContent = "";
  host.appendChild(container);
  host.setAttribute(RENDERED_ATTR, "true");
  host.setAttribute(PAYLOAD_ATTR, payloadKey);
}

async function fetchScore(
  request: WidgetScoreRequest,
  options: WidgetInitOptions,
  doc: Document,
): Promise<WidgetPayload> {
  const configuredUrl = options.apiBaseUrl ?? DEFAULT_API_BASE;
  const apiUrl = resolveScoreEndpoint(configuredUrl, doc.location?.href ?? doc.URL);
  if (!apiUrl) {
    console.warn(
      `${APP_LOG_PREFIX} apiBaseUrl must be same-origin; got "${configuredUrl}". See the widget partner guide.`,
    );
    return { status: "error" };
  }

  const controller = typeof AbortController === "function" ? new AbortController() : undefined;
  const timer = controller
    ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    : undefined;

  try {
    const response = await fetch(apiUrl, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      signal: controller?.signal,
    });

    if (!response.ok) {
      return { status: "error", reason: "Estimate service unavailable. Try again later." };
    }

    const payload = normalizePayload(await response.json());
    if (!payload?.status || payload.status === "loading") {
      return { status: "error" };
    }

    return payload;
  } catch {
    if (controller?.signal.aborted) {
      return { status: "error", reason: "Estimate took too long. Try again later." };
    }
    return { status: "error", reason: "Estimate service unavailable. Try again later." };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function buildRequestKey(request: WidgetScoreRequest): string {
  return JSON.stringify(request);
}

async function requestScore(
  host: HTMLElement,
  request: WidgetScoreRequest,
  options: WidgetInitOptions,
  doc: Document,
): Promise<void> {
  const requestKey = buildRequestKey(request);
  if (host.dataset.carbonrankRequestKey === requestKey) {
    // Same request already finished or in flight for this host.
    return;
  }

  host.dataset.carbonrankRequestKey = requestKey;
  host.dataset.carbonrankRequestState = "loading";
  renderWidget(host, { status: "loading" }, doc);

  const payload = await fetchScore(request, options, doc);
  if (host.dataset.carbonrankRequestKey !== requestKey) {
    // A newer request for this host started while this one was in flight.
    return;
  }
  renderWidget(host, payload, doc);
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

function renderResolvedPayload(
  host: HTMLElement,
  resolved: ResolvedLocation,
  doc: Document,
): void {
  if (resolved.kind === "wfh") {
    renderWidget(host, { status: "wfh", reason: resolved.reason }, doc);
    return;
  }

  if (resolved.kind === "no_data") {
    renderWidget(host, { status: "no_data", reason: resolved.reason }, doc);
  }
}

function buildJobPostingRequest(
  jobPosting: JobPostingExtract,
  locationName: string,
  lat: number,
  lon: number,
  remoteFlag: boolean,
  jobUrl: string,
): WidgetScoreRequest {
  return {
    title: jobPosting.title,
    employer: jobPosting.hiringOrganizationName,
    locationName,
    lat,
    lon,
    remoteFlag,
    jobUrl,
  };
}

function handleJobPosting(
  jobPosting: JobPostingExtract,
  options: WidgetInitOptions,
  doc: Document,
): void {
  const host = ensureDetailHost(doc);
  const remoteFlag = isRemoteCandidate(jobPosting);
  if (remoteFlag) {
    renderWidget(host, { status: "wfh", reason: "Remote role" }, doc);
    return;
  }

  const locationName = formatJobLocation(jobPosting);
  const { lat, lon } = extractGeo(jobPosting);
  const resolved = resolveLocation(locationName, lat, lon);

  if (resolved.kind !== "resolved") {
    renderResolvedPayload(host, resolved, doc);
    return;
  }

  const jobUrl = normalizeText(doc.location?.href ?? "");
  const request = buildJobPostingRequest(
    jobPosting,
    resolved.locationName,
    resolved.lat,
    resolved.lon,
    remoteFlag,
    jobUrl,
  );
  void requestScore(host, request, options, doc);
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

  const resolved = resolveLocation(locationName, lat, lon);
  if (resolved.kind !== "resolved") {
    renderResolvedPayload(host, resolved, doc);
    return;
  }

  const request: WidgetScoreRequest = {
    title,
    employer,
    locationName: resolved.locationName,
    lat: resolved.lat,
    lon: resolved.lon,
    remoteFlag: false,
    jobUrl: linkInfo.href,
  };

  void requestScore(host, request, options, doc);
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

export function renderAll(options: WidgetInitOptions = {}): void {
  const root = options.root ?? options.doc ?? document;
  const doc = resolveDocument(options);
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(`[${DATA_ATTR}]`));
  for (const node of nodes) {
    const payload = parsePayload(node.getAttribute(DATA_ATTR));
    renderWidget(node, payload, doc);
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
