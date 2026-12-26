import { createAttributionLink } from "../../src/ui/attribution";
import {
  Commute,
  estimateCommute,
  Grade,
  gradeFor,
  gradeUpperLimitKg,
  GRADES,
  ModeEstimate,
  TravelMode,
} from "./commute";
import {
  buildDirectionsUrl,
  compareWithAverage,
  describeCost,
  describeGrade,
  describeReplacedMode,
  describeTime,
  EmployerSummary,
  describeMode,
  formatBadgeKg,
  formatCost,
  formatCostPerYear,
  formatDays,
  formatKg,
  formatMinutes,
  formatPlace,
  METHOD_NOTICE,
  METHOD_SECTIONS,
  METHOD_SOURCES,
  MODE_LABELS,
  roundKg,
  suggestImprovement,
  suggestQuestions,
  summariseEmployer,
  summarisePayGap,
} from "./copy";
import { openDialog } from "./dialog";
import { countTo, el, externalLink, icon, IconName, pop } from "./dom";
import type { WorkplaceDays } from "./job_text";
import { resolveAnnualKg, WidgetEmployerSignals, WidgetPayload, WidgetStatus } from "./payload";
import { getPreferences, Preferences } from "./preferences";
import { lookUpHome } from "./request";

export type WidgetTheme = "light" | "dark" | "auto";

/** What the page itself says about the job, on top of the API response. */
export type JobContext = {
  title?: string;
  employer?: string;
  workplaceDays?: WorkplaceDays;
  annualPay?: number;
  viaAgency?: boolean;
};

export type WidgetView = {
  host: HTMLElement;
  doc: Document;
  /** `pill` for listing cards, `panel` for job pages, `badge` for a bare server-rendered score. */
  kind: "pill" | "panel" | "badge";
  payload: WidgetPayload | null;
  context: JobContext;
  apiBaseUrl?: string;
  theme: WidgetTheme;
  retry?: () => void;
};

type DisplayStatus = WidgetStatus | "invalid";
/** Per-job choice that outranks the ad's "2 days a week" once the visitor picks their own. */
type JobOverrides = { ignoreAdDays: boolean };

export const RENDERED_ATTR = "data-carbonrank-rendered";
const MIN_CARDS_FOR_BEST = 3;
const REVEAL_STAGGER_MS = 35;
const MAX_REVEAL_DELAY_MS = 420;

const viewsByDoc = new WeakMap<Document, Map<HTMLElement, WidgetView>>();
const refreshers = new WeakMap<WidgetView, (reveal: boolean) => void>();
const overrides = new WeakMap<WidgetView, JobOverrides>();
let nextId = 0;

function getOverrides(view: WidgetView): JobOverrides {
  const existing = overrides.get(view) ?? { ignoreAdDays: false };
  overrides.set(view, existing);
  return existing;
}

/* ---------- Shared state helpers ---------- */

function resolveStatus(payload: WidgetPayload | null): DisplayStatus {
  if (!payload) {
    return "invalid";
  }
  const hasScore =
    resolveAnnualKg(payload) !== undefined || Boolean(payload.badgeText || payload.place);
  if (payload.status === "ok" || !payload.status) {
    return hasScore ? "ok" : "invalid";
  }
  return payload.status;
}

function formatBadgeText(payload: WidgetPayload | null): string {
  if (payload?.badgeText) {
    return payload.badgeText;
  }
  switch (resolveStatus(payload)) {
    case "wfh":
      return "0 kgCO2e/yr";
    case "no_data":
      return "No data";
    case "loading":
      return "Calculating…";
    case "ok": {
      const annualKg = payload && resolveAnnualKg(payload);
      return annualKg === undefined || annualKg === null ? "Unavailable" : formatBadgeKg(annualKg);
    }
    default:
      return "Unavailable";
  }
}

function formatReason(payload: WidgetPayload | null): string | null {
  if (payload?.reason) {
    return payload.reason;
  }
  switch (resolveStatus(payload)) {
    case "wfh":
      return "Remote role; commute assumed 0.";
    case "no_data":
      return "Location missing or too broad.";
    case "error":
      return "We couldn't calculate an estimate.";
    case "invalid":
      return "We couldn't read this estimate.";
    default:
      return null;
  }
}

function daysFor(view: WidgetView, preferences: Preferences): { days: number; fromAd: boolean } {
  const adDays = view.context.workplaceDays?.days;
  return adDays && !getOverrides(view).ignoreAdDays
    ? { days: adDays, fromAd: true }
    : { days: preferences.days, fromAd: false };
}

function commuteFor(view: WidgetView): Commute | undefined {
  const preferences = getPreferences(view.doc).get();
  const place = view.payload?.place;
  if (!preferences.home || !place || resolveStatus(view.payload) !== "ok") {
    return undefined;
  }
  return estimateCommute(
    preferences.home,
    place,
    preferences.mode,
    daysFor(view, preferences).days,
  );
}

/* ---------- Shared pieces ---------- */

function createRoot(view: WidgetView, variant: string, status: DisplayStatus): HTMLDivElement {
  const root = view.doc.createElement("div");
  root.className = `carbonrank-widget carbonrank-widget--${variant}`;
  root.setAttribute("data-theme", view.theme);
  setStatus(root, status);
  return root;
}

function setStatus(root: HTMLElement, status: DisplayStatus): void {
  root.setAttribute("data-status", status);
  if (status === "loading") {
    root.setAttribute("aria-busy", "true");
  } else {
    root.removeAttribute("aria-busy");
  }
}

function createGrade(doc: Document, grade: Grade): HTMLSpanElement {
  return el(
    doc,
    "span",
    "grade",
    { "data-grade": grade, role: "img", "aria-label": `Commute grade ${grade}, from A to G` },
    grade,
  );
}

function setGrade(element: HTMLElement, grade: Grade): void {
  if (element.getAttribute("data-grade") === grade) {
    return;
  }
  element.setAttribute("data-grade", grade);
  element.setAttribute("aria-label", `Commute grade ${grade}, from A to G`);
  element.textContent = grade;
  pop(element);
}

function createMethodPage(doc: Document): HTMLElement {
  const list = el(doc, "dl", "method");
  for (const [term, description] of METHOD_SECTIONS) {
    list.append(
      el(doc, "dt", "method-term", {}, term),
      el(doc, "dd", "method-text", {}, description),
    );
  }
  const sources = el(doc, "ul", "sources");
  for (const [label, url] of METHOD_SOURCES) {
    sources.append(el(doc, "li", undefined, {}, externalLink(doc, "text-link", url, label)));
  }
  return el(
    doc,
    "div",
    "method-page",
    {},
    el(doc, "p", "lead", {}, "These are honest estimates to help you compare jobs, not a quote or a route planner."),
    list,
    el(doc, "h3", "section-title", {}, "Where the numbers come from"),
    sources,
    el(doc, "p", "notice", {}, METHOD_NOTICE),
  );
}

function createFooter(view: WidgetView): HTMLElement {
  const { doc } = view;
  const how = el(doc, "button", "how", { type: "button" }, "How we calculate");
  how.addEventListener("click", () => {
    openDialog(
      doc,
      { title: "How we calculate", content: createMethodPage(doc) },
      how,
      view.theme,
    );
  });
  return el(
    doc,
    "div",
    "footer",
    {},
    how,
    createAttributionLink(doc, { className: "carbonrank-widget__attribution-link" }),
  );
}

function createRetry(view: WidgetView): HTMLButtonElement | null {
  const { retry } = view;
  if (!retry) {
    return null;
  }
  const button = el(view.doc, "button", "retry", { type: "button" }, "Try again");
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    retry();
  });
  return button;
}

/* ---------- Bare badge: a server-rendered score with no location ---------- */

function renderBadge(view: WidgetView): HTMLElement {
  const { doc, payload } = view;
  const status = resolveStatus(payload);
  const root = createRoot(view, "badge", status);
  const annualKg = payload ? resolveAnnualKg(payload) : undefined;
  const reason = formatReason(payload);
  const grade =
    status === "wfh" ? "A" : status === "ok" && annualKg !== undefined ? gradeFor(annualKg) : null;
  root.append(
    el(
      doc,
      "div",
      "badge-row",
      {},
      grade && createGrade(doc, grade),
      el(
        doc,
        "div",
        "badge-text",
        {},
        el(doc, "span", "sr-only", {}, "Estimated commute emissions:"),
        el(doc, "div", "badge", {}, formatBadgeText(payload)),
        reason && el(doc, "p", "reason", {}, reason),
      ),
    ),
    ...[status === "error" ? createRetry(view) : null, createFooter(view)].filter(
      (node) => node !== null,
    ),
  );
  return root;
}

/* ---------- Pill: one line per listing card ---------- */

function openJobDialog(view: WidgetView, trigger: HTMLElement): void {
  const panel = createPanel(view, true);
  openDialog(
    view.doc,
    {
      title: view.context.title || "About this job",
      content: panel.root,
      initialFocus: panel.root.querySelector<HTMLElement>("input[type='text']"),
      onClose: panel.destroy,
    },
    trigger,
    view.theme,
  );
}

function createPill(view: WidgetView): { root: HTMLElement; refresh: (reveal: boolean) => void } {
  const { doc } = view;
  const root = createRoot(view, "pill", resolveStatus(view.payload));
  const button = el(doc, "button", "pill", { type: "button", "aria-haspopup": "dialog" });
  const tags = el(doc, "div", "tags");
  button.addEventListener("click", (event) => {
    // The card behind is often a link or has its own click handler.
    event.preventDefault();
    event.stopPropagation();
    openJobDialog(view, button);
  });

  const text = (main: string | Node, detail?: string | Node | null) =>
    el(
      doc,
      "span",
      "pill-text",
      {},
      el(doc, "span", "pill-main", {}, main),
      detail ? el(doc, "span", "pill-detail", {}, detail) : null,
    );
  const badge = () =>
    el(
      doc,
      "span",
      undefined,
      {},
      el(doc, "span", "sr-only", {}, "Estimated commute emissions:"),
      el(doc, "span", "badge", {}, formatBadgeText(view.payload)),
    );

  const refresh = (reveal: boolean) => {
    const { payload } = view;
    const status = resolveStatus(payload);
    const commute = commuteFor(view);
    const reason = formatReason(payload);
    setStatus(root, status);
    const contents: Array<Node | null> = [];

    if (commute?.isTooFar) {
      // Nobody makes this trip three days a week, so a grade would only be noise.
      contents.push(
        icon(doc, "pin"),
        text("Over 2 hours each way", "More of a move than a commute"),
      );
    } else if (commute) {
      const { chosen } = commute;
      contents.push(
        createGrade(doc, gradeFor(chosen.annualKg)),
        text(
          `${formatMinutes(chosen.minutes)} · ${formatCostPerYear(chosen.annualCost)}`,
          // Narrow cards drop the days rather than wrapping onto a third line.
          el(
            doc,
            "span",
            "pill-trip",
            {},
            el(
              doc,
              "span",
              undefined,
              {},
              el(doc, "span", "badge", {}, formatBadgeKg(roundKg(chosen.annualKg))),
              ` ${describeMode(chosen.mode)}`,
            ),
            el(doc, "span", undefined, {}, `, ${formatDays(commute.days)}`),
          ),
        ),
      );
    } else if (status === "ok" && payload?.place) {
      contents.push(icon(doc, "pin"), text("See your commute"));
    } else if (status === "ok" || status === "wfh") {
      const annualKg = status === "wfh" ? 0 : payload && resolveAnnualKg(payload);
      contents.push(
        typeof annualKg === "number" ? createGrade(doc, gradeFor(annualKg)) : null,
        text(
          status === "wfh" ? "No commute" : badge(),
          status === "wfh"
            ? el(doc, "span", undefined, {}, badge(), " · ", el(doc, "span", "reason", {}, reason))
            : reason && el(doc, "span", "reason", {}, reason),
        ),
      );
    } else {
      contents.push(text(badge(), reason && el(doc, "span", "reason", {}, reason)));
    }

    const hasDetails = status === "ok" || status === "wfh";
    if (hasDetails) {
      const chevron = icon(doc, "chevron");
      chevron.classList.add("carbonrank-widget__pill-chevron");
      contents.push(chevron);
    }
    button.disabled = !hasDetails;
    button.replaceChildren(...contents.filter((node) => node !== null));

    const target = payload?.employerSignals;
    const retry = status === "error" ? createRetry(view) : null;
    tags.replaceChildren(
      ...[
        target?.target === "set"
          ? el(
              doc,
              "span",
              "tag",
              { title: summariseEmployer(target).detail },
              icon(doc, "target"),
              "Climate target",
            )
          : null,
        retry,
      ].filter((node) => node !== null),
    );
    if (reveal && commute) {
      revealPill(view, root);
    }
  };

  root.append(button, tags);
  refresh(false);
  return { root, refresh };
}

/** Cards light up one after another once the visitor says where they live. */
function revealPill(view: WidgetView, root: HTMLElement): void {
  const pills = Array.from(view.doc.querySelectorAll(".carbonrank-widget--pill"));
  const delay = Math.min(pills.indexOf(root) * REVEAL_STAGGER_MS, MAX_REVEAL_DELAY_MS);
  root.style.setProperty("--carbonrank-delay", `${delay}ms`);
  root.classList.add("is-revealing");
  root.addEventListener("animationend", () => root.classList.remove("is-revealing"), {
    once: true,
  });
}

/** Marks the lightest commute on the page, once there are enough to compare. */
function markBestCommute(doc: Document): void {
  const scored = Array.from(viewsByDoc.get(doc)?.values() ?? [])
    .filter((view) => view.kind === "pill" && view.host.isConnected)
    .flatMap((view) => {
      const commute = commuteFor(view);
      return commute ? [{ view, kg: commute.isTooFar ? Infinity : commute.chosen.annualKg }] : [];
    });
  const lightest = Math.min(...scored.map((entry) => entry.kg));
  const hasContest =
    scored.length >= MIN_CARDS_FOR_BEST && scored.some((entry) => entry.kg > lightest);
  const best = hasContest ? scored.find((entry) => entry.kg === lightest)?.view : undefined;
  for (const { view } of scored) {
    const tags = view.host.querySelector(".carbonrank-widget__tags");
    const existing = tags?.querySelector(".carbonrank-widget__tag--best");
    if (view === best && tags && !existing) {
      tags.prepend(el(doc, "span", "tag tag--best", {}, icon(doc, "leaf"), "Greenest commute here"));
    } else if (view !== best) {
      existing?.remove();
    }
  }
}

/* ---------- Panel: the full picture for one job ---------- */

type PanelPart = { node: HTMLElement; update?: () => void };

function createSetupForm(
  view: WidgetView,
  options: { onDone: () => void; onCancel?: () => void },
): HTMLFormElement {
  const { doc } = view;
  const store = getPreferences(doc);
  const id = `carbonrank-home-${(nextId += 1)}`;
  const current = store.get().home;
  const input = el(doc, "input", "input", {
    type: "text",
    id,
    name: "carbonrank-home",
    placeholder: "e.g. M14 or Bristol",
    autocomplete: "postal-code",
    autocapitalize: "words",
    spellcheck: "false",
    maxlength: "60",
    enterkeyhint: "go",
    "aria-describedby": `${id}-hint`,
  });
  input.value = current?.name ?? "";
  const submit = el(doc, "button", "button", { type: "submit" }, "Show my commute");
  const error = el(doc, "p", "form-error", { role: "alert", id: `${id}-error`, hidden: true });
  const form = el(
    doc,
    "form",
    "setup",
    { novalidate: true },
    el(doc, "label", "label", { for: id }, "Where would you travel from?"),
    el(doc, "div", "input-row", {}, input, submit),
    error,
    el(
      doc,
      "p",
      "hint",
      { id: `${id}-hint` },
      "A postcode or a town. We only use the first half of a postcode, and your answer is saved on this device for every job here.",
    ),
  );

  if (current) {
    const cancel = el(doc, "button", "text-link", { type: "button" }, "Cancel");
    cancel.addEventListener("click", () => options.onCancel?.());
    const forget = el(doc, "button", "text-link", { type: "button" }, "Forget my details");
    forget.addEventListener("click", () => store.clear());
    form.append(el(doc, "div", "form-actions", {}, cancel, forget));
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (form.getAttribute("aria-busy") === "true") {
      return;
    }
    form.setAttribute("aria-busy", "true");
    submit.textContent = "Looking…";
    void lookUpHome(input.value, view.apiBaseUrl, doc).then((result) => {
      form.removeAttribute("aria-busy");
      submit.textContent = "Show my commute";
      error.hidden = result.ok;
      if (result.ok) {
        input.removeAttribute("aria-invalid");
        store.update({ home: result.home });
        options.onDone();
        return;
      }
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", `${id}-error ${id}-hint`);
      error.textContent = result.reason;
      input.focus();
    });
  });
  return form;
}

function createScale(doc: Document): { node: HTMLElement; update: (grade: Grade) => void } {
  const steps = GRADES.map((grade, index) => {
    const limit =
      grade === "G"
        ? `over ${gradeUpperLimitKg(GRADES[index - 1]).toLocaleString("en-GB")} kg`
        : `up to ${gradeUpperLimitKg(grade).toLocaleString("en-GB")} kg`;
    return el(doc, "span", "scale-step", { "data-grade": grade, title: `${grade}: ${limit}` }, grade);
  });
  return {
    // The headline grade already says this; the strip is for eyes only.
    node: el(doc, "div", "scale", { "aria-hidden": "true" }, ...steps),
    update: (grade) => {
      for (const step of steps) {
        step.toggleAttribute("data-current", step.getAttribute("data-grade") === grade);
      }
    },
  };
}

function createStat(
  doc: Document,
  iconName: "clock" | "pound",
  label: string,
): { node: HTMLElement; value: HTMLElement; note: HTMLElement } {
  const value = el(doc, "span", "stat-value");
  const note = el(doc, "span", "stat-note");
  return {
    node: el(
      doc,
      "div",
      "stat",
      {},
      el(doc, "span", "stat-label", {}, icon(doc, iconName), label),
      value,
      note,
    ),
    value,
    note,
  };
}

function createModeRow(
  doc: Document,
  groupName: string,
  mode: TravelMode,
  onSelect: (mode: TravelMode) => void,
) {
  const input = el(doc, "input", "radio", { type: "radio", name: groupName, value: mode });
  const detail = el(doc, "span", "mode-detail");
  const bar = el(doc, "span", "bar");
  const value = el(doc, "span", "mode-value");
  const row = el(
    doc,
    "label",
    "mode",
    { "data-mode": mode },
    input,
    el(doc, "span", "mode-icon", {}, icon(doc, mode)),
    el(doc, "span", "mode-text", {}, el(doc, "span", "mode-name", {}, MODE_LABELS[mode]), detail),
    el(doc, "span", "mode-carbon", {}, el(doc, "span", "track", {}, bar), value),
  );
  input.addEventListener("change", () => {
    if (input.checked) {
      onSelect(mode);
    }
  });
  return {
    row,
    update: (option: ModeEstimate | undefined, heaviestKg: number, isChosen: boolean) => {
      row.hidden = !option;
      input.checked = isChosen;
      input.disabled = !option;
      if (option) {
        detail.textContent = `${formatMinutes(option.minutes)} · ${formatCostPerYear(option.annualCost)}`;
        value.textContent = formatKg(option.annualKg);
        bar.style.width = `${heaviestKg > 0 ? (option.annualKg / heaviestKg) * 100 : 0}%`;
      }
    },
  };
}

function createDayPicker(
  doc: Document,
  groupName: string,
  onSelect: (days: number) => void,
): { node: HTMLElement; update: (days: number) => void } {
  const inputs = [1, 2, 3, 4, 5].map((days) => {
    const input = el(doc, "input", "radio", {
      type: "radio",
      name: groupName,
      value: String(days),
      "aria-label": days === 1 ? "1 day" : `${days} days`,
    });
    input.addEventListener("change", () => {
      if (input.checked) {
        onSelect(days);
      }
    });
    return input;
  });
  return {
    node: el(
      doc,
      "div",
      "days",
      {},
      ...inputs.map((input) =>
        el(doc, "label", "day", {}, input, el(doc, "span", "day-text", {}, input.value)),
      ),
    ),
    update: (days) => {
      for (const input of inputs) {
        input.checked = input.value === String(days);
      }
    },
  };
}

function createDisclosure(doc: Document, label: string, ...content: Node[]): HTMLElement {
  return el(
    doc,
    "details",
    "details",
    {},
    el(doc, "summary", "summary", {}, el(doc, "span", undefined, {}, label), icon(doc, "chevron")),
    ...content,
  );
}

function createCommutePart(
  view: WidgetView,
  inDialog: boolean,
  onEdit: () => void,
): PanelPart {
  const { doc } = view;
  const store = getPreferences(doc);
  const id = (nextId += 1);
  const place = view.payload?.place;

  const heading = el(
    doc,
    "h3",
    "heading",
    { tabindex: "-1" },
    `Your commute to ${place ? place.name : "this job"}`,
  );
  const from = el(doc, "span", "from");
  const change = el(doc, "button", "text-link", { type: "button" }, "Change");
  change.addEventListener("click", onEdit);

  const grade = createGrade(doc, "A");
  grade.classList.add("carbonrank-widget__grade--large");
  const badge = el(doc, "span", "badge");
  const gradeLabel = el(doc, "span", "hero-label");
  const comparison = el(doc, "p", "hero-note");
  const scale = createScale(doc);
  const time = createStat(doc, "clock", "Time each way");
  const cost = createStat(doc, "pound", "Cost a year");

  const replaced = el(doc, "p", "hint", { hidden: true });
  const rows = new Map(
    (["walk", "cycle", "rail", "bus", "ev", "car"] as const).map((mode) => [
      mode,
      createModeRow(doc, `carbonrank-mode-${id}`, mode, (next) => store.update({ mode: next })),
    ]),
  );
  const days = createDayPicker(doc, `carbonrank-days-${id}`, (next) => {
    getOverrides(view).ignoreAdDays = true;
    store.update({ days: next });
  });
  const daysHint = el(doc, "p", "hint");
  const tip = el(doc, "p", "tip-text");
  const directions = externalLink(
    doc,
    "text-link",
    "https://www.google.com/maps",
    "Check live times on Google Maps",
    icon(doc, "arrow"),
  );
  const announcement = el(doc, "p", "sr-only", { role: "status" });

  let shownKg = 0;
  const update = () => {
    const commute = commuteFor(view);
    const { home } = store.get();
    if (!commute || !home || !place) {
      return;
    }
    const { chosen, options } = commute;
    const kg = roundKg(chosen.annualKg);
    const currentGrade = gradeFor(chosen.annualKg);
    const picked = daysFor(view, store.get());
    from.textContent = `From ${formatPlace(home)}`;
    setGrade(grade, currentGrade);
    scale.update(currentGrade);
    countTo(badge, shownKg, kg, formatBadgeKg);
    shownKg = kg;
    gradeLabel.textContent = describeGrade(currentGrade);
    comparison.textContent = compareWithAverage(commute);
    time.value.textContent = formatMinutes(chosen.minutes);
    time.note.textContent = describeTime(commute);
    cost.value.textContent = formatCost(chosen.annualCost);
    cost.note.textContent = describeCost(commute, view.context.annualPay);

    const heaviestKg = Math.max(...options.map((option) => option.annualKg));
    for (const [mode, row] of rows) {
      row.update(
        options.find((option) => option.mode === mode),
        heaviestKg,
        mode === chosen.mode,
      );
    }
    const replacedText = describeReplacedMode(commute);
    replaced.hidden = !replacedText;
    replaced.textContent = replacedText ?? "";

    days.update(picked.days);
    daysHint.hidden = !view.context.workplaceDays;
    daysHint.textContent = picked.fromAd
      ? `The ad says ${picked.days} ${picked.days === 1 ? "day" : "days"}, so we've used that.`
      : view.context.workplaceDays?.days
        ? `The ad says ${view.context.workplaceDays.days}. This is your own choice.`
        : "The ad says hybrid but not how often. Try a few.";
    tip.textContent = suggestImprovement(commute);
    directions.href = buildDirectionsUrl(home, place, chosen.mode);
    announcement.textContent = `Grade ${currentGrade}. ${formatMinutes(chosen.minutes)} each way, ${formatCostPerYear(chosen.annualCost)}, ${formatKg(chosen.annualKg)} of carbon a year.`;
  };

  const choices = [
    el(
      doc,
      "fieldset",
      "group",
      {},
      el(doc, "legend", "section-title", {}, "How would you get there?"),
      replaced,
      el(doc, "div", "modes", {}, ...Array.from(rows.values(), (entry) => entry.row)),
    ),
    el(
      doc,
      "fieldset",
      "group",
      {},
      el(doc, "legend", "section-title", {}, "Days in the workplace each week"),
      days.node,
      daysHint,
    ),
  ];
  const tipBox = el(doc, "div", "tip", {}, icon(doc, "idea"), tip);
  const links = el(doc, "p", "links", {}, directions);
  const node = el(
    doc,
    "div",
    "commute",
    {},
    el(doc, "div", "title-row", {}, heading, el(doc, "p", "from-row", {}, from, " · ", change)),
    el(
      doc,
      "div",
      "hero",
      {},
      grade,
      el(
        doc,
        "div",
        "hero-text",
        {},
        gradeLabel,
        el(doc, "span", "sr-only", {}, "Estimated commute emissions:"),
        badge,
        comparison,
      ),
    ),
    scale.node,
    el(doc, "div", "stats", {}, time.node, cost.node),
    // Inside a job page the ad comes first, so the choices stay folded away.
    ...(inDialog
      ? [...choices, tipBox, links]
      : [tipBox, createDisclosure(doc, "Compare ways to travel", ...choices, links)]),
    announcement,
  );
  return { node, update };
}

function createFact(
  doc: Document,
  iconName: IconName,
  tone: EmployerSummary["tone"],
  headline: string,
  details: string[],
): HTMLElement {
  return el(
    doc,
    "div",
    "employer",
    { "data-tone": tone },
    el(doc, "span", "employer-icon", {}, icon(doc, iconName)),
    el(
      doc,
      "div",
      "employer-text",
      {},
      el(doc, "p", "employer-headline", {}, headline),
      ...details.map((detail) => el(doc, "p", "employer-detail", {}, detail)),
    ),
  );
}

function createEmployerPart(view: WidgetView, signals: WidgetEmployerSignals): PanelPart {
  const { doc } = view;
  const { payGap } = signals;
  const climate = summariseEmployer(signals);
  const climateDetails = [climate.detail];
  if (signals.matchConfidence === "likely" && signals.matchedName) {
    climateDetails.push(
      `Closest match on the list: ${signals.matchedName}. Check it's the same company.`,
    );
  }
  const facts = [
    createFact(
      doc,
      climate.tone === "good" ? "check" : "target",
      climate.tone,
      climate.headline,
      climateDetails,
    ),
  ];
  if (payGap) {
    const { headline, details } = summarisePayGap(payGap);
    facts.push(createFact(doc, "people", "neutral", headline, details));
  }
  return {
    node: el(
      doc,
      "section",
      "section",
      {},
      el(doc, "h3", "section-title", {}, `What's ${signals.name} like?`),
      ...facts,
    ),
  };
}

function createAgencyPart(doc: Document): PanelPart {
  return {
    node: el(
      doc,
      "section",
      "section",
      {},
      el(doc, "h3", "section-title", {}, "Who's the employer?"),
      el(
        doc,
        "p",
        "employer-detail",
        {},
        "This ad comes from a recruitment agency, so we can't check the real employer's climate record. Ask them who it is.",
      ),
    ),
  };
}

function createQuestionsPart(view: WidgetView, isRemote: boolean): PanelPart {
  const { doc } = view;
  const list = el(doc, "ul", "questions");
  let questions: string[] = [];
  const clipboard = doc.defaultView?.navigator?.clipboard;
  const copy = clipboard && el(doc, "button", "text-link", { type: "button" }, "Copy questions");
  copy?.addEventListener("click", () => {
    clipboard?.writeText(questions.map((question) => `• ${question}`).join("\n")).then(
      () => {
        copy.textContent = "Copied";
        setTimeout(() => {
          copy.textContent = "Copy questions";
        }, 2_000);
      },
      () => {
        copy.textContent = "Couldn't copy";
      },
    );
  });
  return {
    node: createDisclosure(
      doc,
      "Questions worth asking at interview",
      list,
      ...(copy ? [copy] : []),
    ),
    update: () => {
      questions = suggestQuestions({
        commute: commuteFor(view),
        isRemote,
        workplaceDays: view.context.workplaceDays,
        employer: view.payload?.employerSignals,
        viaAgency: Boolean(view.context.viaAgency),
      });
      list.replaceChildren(...questions.map((question) => el(doc, "li", "question", {}, question)));
    },
  };
}

function createMessagePart(view: WidgetView, status: DisplayStatus): PanelPart {
  const { doc, payload } = view;
  const headings: Record<DisplayStatus, string> = {
    ok: "Your commute",
    wfh: "No commute with this one",
    no_data: "We can't place this job",
    error: "We couldn't load this estimate",
    invalid: "We couldn't load this estimate",
    loading: "Working out where this job is",
  };
  const reason = formatReason(payload);
  return {
    node: el(
      doc,
      "div",
      "message",
      {},
      status === "wfh" ? createGrade(doc, "A") : null,
      el(
        doc,
        "div",
        "message-text",
        {},
        el(doc, "h3", "heading", {}, headings[status]),
        el(
          doc,
          "p",
          "message-detail",
          {},
          el(doc, "span", "badge", {}, formatBadgeText(payload)),
          reason && " · ",
          reason && el(doc, "span", "reason", {}, reason),
        ),
        status === "error" ? createRetry(view) : null,
      ),
    ),
  };
}

function createPanel(
  view: WidgetView,
  inDialog: boolean,
): { root: HTMLElement; destroy: () => void; refresh: () => void } {
  const { doc } = view;
  const store = getPreferences(doc);
  const root = createRoot(view, inDialog ? "sheet" : "panel", resolveStatus(view.payload));
  let isEditing = false;
  let builtFor = "";
  let updates: Array<() => void> = [];

  const focusIn = (selector: string) => root.querySelector<HTMLElement>(selector)?.focus();

  const build = (status: DisplayStatus) => {
    const parts: PanelPart[] = [];
    const { payload, context } = view;
    if (status === "ok" && payload?.place) {
      if (store.get().home && !isEditing) {
        parts.push(
          createCommutePart(view, inDialog, () => {
            isEditing = true;
            refresh();
            focusIn("input[type='text']");
          }),
        );
      } else {
        parts.push({
          node: el(
            doc,
            "div",
            "commute",
            {},
            el(
              doc,
              "div",
              "title-row",
              {},
              el(doc, "h3", "heading", {}, `What would your commute to ${payload.place.name} be like?`),
              el(doc, "p", "from-row", {}, "See the time, cost and carbon from your own front door."),
            ),
            createSetupForm(view, {
              onDone: () => {
                isEditing = false;
                refresh();
                focusIn("h3");
              },
              onCancel: () => {
                isEditing = false;
                refresh();
                focusIn(".carbonrank-widget__from-row button");
              },
            }),
          ),
        });
      }
    } else {
      parts.push(createMessagePart(view, status));
    }

    if (status !== "loading") {
      if (context.viaAgency) {
        parts.push(createAgencyPart(doc));
      } else if (payload?.employerSignals) {
        parts.push(createEmployerPart(view, payload.employerSignals));
      }
      if (status === "ok" || status === "wfh") {
        parts.push(createQuestionsPart(view, status === "wfh"));
      }
      parts.push({ node: createFooter(view) });
    }
    updates = parts.map((part) => part.update).filter((update) => update !== undefined);
    root.replaceChildren(...parts.map((part) => part.node));
  };

  const refresh = () => {
    const status = resolveStatus(view.payload);
    if (!store.get().home) {
      isEditing = false;
    }
    const key = JSON.stringify([
      view.payload,
      view.context,
      isEditing,
      Boolean(store.get().home),
    ]);
    if (key !== builtFor) {
      builtFor = key;
      setStatus(root, status);
      build(status);
    }
    for (const update of updates) {
      update();
    }
  };

  const unsubscribe = inDialog ? store.subscribe(refresh) : () => undefined;
  refresh();
  return { root, destroy: unsubscribe, refresh };
}

/* ---------- Registry ---------- */

function getViews(doc: Document): Map<HTMLElement, WidgetView> {
  const existing = viewsByDoc.get(doc);
  if (existing) {
    return existing;
  }
  const views = new Map<HTMLElement, WidgetView>();
  viewsByDoc.set(doc, views);
  getPreferences(doc).subscribe((next, previous) => {
    const reveal = Boolean(next.home) && next.home !== previous.home;
    for (const [host, view] of views) {
      if (host.isConnected) {
        refreshers.get(view)?.(reveal);
      } else {
        views.delete(host);
      }
    }
    markBestCommute(doc);
  });
  return views;
}

/** Draws a view into its host, replacing whatever was there. */
export function mountView(view: WidgetView): void {
  const views = getViews(view.doc);
  let root: HTMLElement;
  if (view.kind === "pill") {
    const pill = createPill(view);
    root = pill.root;
    refreshers.set(view, pill.refresh);
  } else if (view.kind === "panel" && !isBareScore(view.payload)) {
    const panel = createPanel(view, false);
    root = panel.root;
    refreshers.set(view, panel.refresh);
  } else {
    root = renderBadge(view);
  }
  views.set(view.host, view);
  view.host.replaceChildren(root);
  view.host.setAttribute(RENDERED_ATTR, "true");
  if (view.kind === "pill") {
    markBestCommute(view.doc);
  }
}

/** Older APIs and server-rendered scores send a number without saying where the job is. */
function isBareScore(payload: WidgetPayload | null): boolean {
  return resolveStatus(payload) === "ok" && !payload?.place;
}
