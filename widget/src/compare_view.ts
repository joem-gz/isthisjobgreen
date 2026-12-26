import { gradeFor, TRAVEL_MODES } from "./commute";
import { ComparedJob, ComparedValue, compareJobs, findBest } from "./comparison";
import {
  BEST_LABELS,
  countJobs,
  describeMode,
  describeShortlist,
  describeTargetBriefly,
  formatCost,
  formatDays,
  formatKg,
  formatMinutes,
  formatNumber,
  formatPence,
  formatPlace,
  MODE_LABELS,
  womensPence,
} from "./copy";
import { openDialog } from "./dialog";
import { el, icon, pop } from "./dom";
import { createFooter, createGrade, createId, createSetupForm, WidgetPage } from "./pieces";
import { getPreferences } from "./preferences";
import { fetchScore } from "./request";
import { getShortlist, MAX_SHORTLIST, SavedJob } from "./shortlist";

/* ---------- The bookmark on a job ---------- */

function addToShortlist(page: WidgetPage, job: SavedJob): void {
  const shortlist = getShortlist(page.doc);
  shortlist.add(job);
  // Cards for remote jobs skip the request, so look the employer up now that it matters.
  if (!job.place && job.employer && !job.viaAgency && !job.employerSignals) {
    const request = { title: job.title, employer: job.employer, remoteFlag: true, jobUrl: job.url };
    void fetchScore(request, page.apiBaseUrl, page.doc).then(({ employerSignals }) => {
      if (employerSignals) {
        shortlist.refresh({ ...job, employerSignals });
      }
    });
  }
}

/** `icon` sits beside the pill on a card; `full` spells it out inside a panel. */
export function createShortlistToggle(
  page: WidgetPage,
  variant: "icon" | "full",
  getJob: () => SavedJob | undefined,
): { node: HTMLElement; refresh: () => void } {
  const { doc } = page;
  const shortlist = getShortlist(doc);
  const mark = icon(doc, "bookmark");
  const label = el(doc, "span");
  const button = el(
    doc,
    "button",
    `save save--${variant}`,
    { type: "button" },
    mark,
    variant === "full" && label,
  );
  const compare = el(doc, "button", "text-link", { type: "button", hidden: true });
  compare.addEventListener("click", () => openCompare(page, compare));

  button.addEventListener("click", (event) => {
    // The card behind is often a link or has its own click handler.
    event.preventDefault();
    event.stopPropagation();
    const job = getJob();
    if (!job) {
      return;
    }
    if (shortlist.find(job)) {
      shortlist.remove(job);
    } else if (shortlist.isFull()) {
      openCompare(page, button, job);
    } else {
      addToShortlist(page, job);
      pop(mark);
    }
  });

  return {
    node: variant === "full" ? el(doc, "div", "save-row", {}, button, compare) : button,
    refresh: () => {
      const job = getJob();
      const isSaved = Boolean(job && shortlist.find(job));
      const count = shortlist.get().length;
      button.hidden = !job;
      button.toggleAttribute("data-saved", isSaved);
      button.title = isSaved ? "Remove from your shortlist" : "Add to your shortlist";
      if (variant === "full") {
        label.textContent = isSaved ? "Shortlisted" : "Shortlist";
      } else {
        button.setAttribute("aria-label", `Shortlist ${job?.title ?? "this job"}`);
        button.setAttribute("aria-pressed", String(isSaved));
      }
      compare.hidden = !isSaved || count < 2;
      compare.textContent = `Compare ${countJobs(count)}`;
    },
  };
}

/* ---------- The button that follows you around once something is shortlisted ---------- */

type Tray = { root: HTMLElement; page: WidgetPage };
const trays = new WeakMap<Document, Tray>();

export function mountTray(page: WidgetPage): void {
  const { doc } = page;
  const existing = trays.get(doc);
  if (existing) {
    existing.page = page;
    existing.root.setAttribute("data-theme", page.theme);
    return;
  }

  const shortlist = getShortlist(doc);
  const text = el(doc, "span");
  const count = el(doc, "span", "tray-count", { "aria-hidden": "true" });
  const button = el(
    doc,
    "button",
    "tray-button",
    { type: "button", "aria-haspopup": "dialog" },
    icon(doc, "bookmark"),
    text,
    count,
  );
  const status = el(doc, "span", "sr-only", { role: "status" });
  const root = doc.createElement("div");
  root.className = "carbonrank-widget carbonrank-widget--tray";
  root.setAttribute("data-theme", page.theme);
  root.append(button, status);
  const tray: Tray = { root, page };
  trays.set(doc, tray);
  button.addEventListener("click", () => openCompare(tray.page, button));

  let shown = 0;
  const refresh = () => {
    const total = shortlist.get().length;
    root.hidden = total === 0;
    if (total > 0 && !root.isConnected) {
      (doc.body ?? doc.documentElement).append(root);
    }
    text.textContent = total > 1 ? "Compare jobs" : "Your shortlist";
    count.textContent = String(total);
    button.setAttribute(
      "aria-label",
      total > 1 ? `Compare ${countJobs(total)}` : `Your shortlist, ${countJobs(total)}`,
    );
    if (total !== shown) {
      status.textContent = shown || total ? `${countJobs(total)} on your shortlist.` : "";
      if (total > shown) {
        pop(count);
      }
      shown = total;
    }
  };
  shortlist.subscribe(refresh);
  refresh();
}

/* ---------- Side by side ---------- */

type Cell = {
  value: string | Node;
  note?: string;
};

type Row = {
  label: string;
  /** Marks the winner, if there is one. */
  key?: ComparedValue;
  cell: (entry: ComparedJob) => Cell;
};

const NOTHING: Cell = { value: "–" };

function listRows(doc: Document, entries: ComparedJob[]): Row[] {
  const hasTrips = entries.some((entry) => entry.isRemote || entry.commute);
  const rows: Row[] = [];
  if (hasTrips) {
    rows.push(
      {
        label: "Time each way",
        cell: ({ commute, isRemote, isTooFar }) => {
          if (isRemote) {
            return { value: "None", note: "Remote role" };
          }
          if (!commute) {
            return NOTHING;
          }
          return isTooFar
            ? { value: "Over 2 h", note: "More of a move" }
            : {
                value: formatMinutes(commute.chosen.minutes),
                note: `${describeMode(commute.chosen.mode)}, ${formatDays(commute.days)}`,
              };
        },
      },
      {
        label: "Travel time over a year",
        key: "hours",
        cell: ({ hours }) =>
          hours === undefined
            ? NOTHING
            : { value: `${formatNumber(hours)} ${hours === 1 ? "hour" : "hours"}` },
      },
      {
        label: "Travel cost over a year",
        key: "cost",
        cell: ({ cost }) => (cost === undefined ? NOTHING : { value: formatCost(cost) }),
      },
      {
        label: "Carbon over a year",
        key: "kg",
        cell: ({ kg, commute }) =>
          kg === undefined
            ? NOTHING
            : {
                value: el(
                  doc,
                  "span",
                  "compare-carbon",
                  {},
                  createGrade(doc, gradeFor(commute?.chosen.annualKg ?? 0)),
                  formatKg(kg),
                ),
              },
      },
    );
  }
  if (entries.some((entry) => entry.moneyLeft !== undefined)) {
    rows.push({
      label: "Left after tax and travel",
      key: "moneyLeft",
      cell: ({ moneyLeft, job }) => {
        if (!job.annualPay) {
          return { value: "–", note: "No pay in the ad" };
        }
        return moneyLeft === undefined
          ? NOTHING
          : { value: formatCost(moneyLeft), note: `From ${formatCost(job.annualPay)} pay` };
      },
    });
  }
  if (entries.some(({ job }) => job.employerSignals || job.viaAgency)) {
    rows.push({ label: "Climate target", cell: ({ job }) => describeTargetBriefly(job) });
  }
  if (entries.some(({ job }) => job.employerSignals?.payGap)) {
    rows.push({
      label: "Women earn, for every £1 men earn",
      cell: ({ job }) => {
        const payGap = job.employerSignals?.payGap;
        return payGap
          ? { value: formatPence(womensPence(payGap.medianPercent)) }
          : { value: "–", note: "No report found" };
      },
    });
  }
  return rows;
}

function createJobHeading(
  doc: Document,
  { job }: ComparedJob,
  onRemove: () => void,
): HTMLTableCellElement {
  const remove = el(
    doc,
    "button",
    "text-link",
    { type: "button", "aria-label": `Remove ${job.title}` },
    "Remove",
  );
  remove.addEventListener("click", onRemove);
  return el(
    doc,
    "th",
    "compare-job",
    { scope: "col" },
    job.url
      ? el(doc, "a", "compare-title", { href: job.url }, job.title)
      : el(doc, "span", "compare-title", {}, job.title),
    el(
      doc,
      "span",
      "compare-employer",
      {},
      [job.employer, job.place ? job.place.name : "Remote"].filter(Boolean).join(" · "),
    ),
    remove,
  );
}

function createTable(
  doc: Document,
  entries: ComparedJob[],
  best: Partial<Record<ComparedValue, ComparedJob>>,
  onRemove: (job: SavedJob) => void,
): HTMLTableElement {
  return el(
    doc,
    "table",
    "compare-table",
    {},
    el(
      doc,
      "thead",
      undefined,
      {},
      el(
        doc,
        "tr",
        undefined,
        {},
        ...entries.map((entry) => createJobHeading(doc, entry, () => onRemove(entry.job))),
      ),
    ),
    // Labels sit above their values, not beside them: three columns then fit on a phone.
    ...listRows(doc, entries).map(({ label, key, cell }) =>
      el(
        doc,
        "tbody",
        undefined,
        {},
        el(
          doc,
          "tr",
          undefined,
          {},
          el(
            doc,
            "th",
            "compare-label",
            { scope: "rowgroup", colspan: String(entries.length) },
            label,
          ),
        ),
        el(
          doc,
          "tr",
          undefined,
          {},
          ...entries.map((entry) => {
            const { value, note } = cell(entry);
            const isBest = Boolean(key && best[key] === entry);
            return el(
              doc,
              "td",
              "compare-cell",
              { "data-best": isBest },
              el(doc, "span", "compare-value", {}, value),
              note && el(doc, "span", "compare-note", {}, note),
              isBest &&
                key &&
                el(doc, "span", "compare-best", {}, icon(doc, "check"), BEST_LABELS[key]),
            );
          }),
        ),
      ),
    ),
  );
}

/** One tap to see every job by train, by bike and so on. */
function createModeStrip(doc: Document): { node: HTMLElement; refresh: () => void } {
  const preferences = getPreferences(doc);
  const name = `carbonrank-compare-mode-${createId()}`;
  const inputs = TRAVEL_MODES.map((mode) => {
    const input = el(doc, "input", "radio", { type: "radio", name, value: mode });
    input.addEventListener("change", () => {
      if (input.checked) {
        preferences.update({ mode });
      }
    });
    return { mode, input };
  });
  return {
    node: el(
      doc,
      "fieldset",
      "strip",
      {},
      el(doc, "legend", "sr-only", {}, "How would you get there?"),
      ...inputs.map(({ mode, input }) =>
        el(
          doc,
          "label",
          "strip-mode",
          {},
          input,
          icon(doc, mode),
          el(doc, "span", "strip-name", {}, mode === "ev" ? "Electric" : MODE_LABELS[mode]),
          mode === "ev" && el(doc, "span", "sr-only", {}, " car"),
        ),
      ),
    ),
    refresh: () => {
      for (const { mode, input } of inputs) {
        input.checked = mode === preferences.get().mode;
      }
    },
  };
}

function createComparePage(
  page: WidgetPage,
  incoming: SavedJob | undefined,
): { root: HTMLElement; destroy: () => void } {
  const { doc } = page;
  const preferences = getPreferences(doc);
  const shortlist = getShortlist(doc);
  let waiting = incoming;
  let isEditing = false;
  let travelShown: "none" | "form" | "strip" | undefined;

  const notice = el(doc, "p", "notice-box", { role: "status" });
  const verdict = el(doc, "p", "tip-text", { role: "status" });
  const travel = el(doc, "div", "compare-travel");
  const from = el(doc, "span");
  const change = el(doc, "button", "text-link", { type: "button" }, "Change");
  const strip = createModeStrip(doc);
  const table = el(doc, "div", "compare", { tabindex: "-1", role: "group", "aria-label": "Your shortlist" });
  const clear = el(doc, "button", "text-link", { type: "button" }, "Clear shortlist");
  const root = doc.createElement("div");
  root.className = "carbonrank-widget carbonrank-widget--compare";
  root.setAttribute("data-theme", page.theme);
  root.append(
    notice,
    el(doc, "div", "tip", {}, icon(doc, "idea"), verdict),
    travel,
    table,
    clear,
    createFooter(page),
  );

  const remove = (job: SavedJob) => {
    shortlist.remove(job);
    if (waiting && !shortlist.isFull()) {
      const next = waiting;
      waiting = undefined;
      addToShortlist(page, next);
    }
    keepFocus();
  };
  /** The button that was pressed has gone; keep the keyboard close by. */
  const keepFocus = () => {
    const target = table.hidden ? root.closest<HTMLElement>("[role='dialog']") : table;
    target?.focus();
  };

  const showTravel = (next: typeof travelShown) => {
    if (next === travelShown) {
      return;
    }
    travelShown = next;
    travel.hidden = next === "none";
    if (next === "form") {
      const stopEditing = () => {
        isEditing = false;
        refresh();
        change.focus();
      };
      travel.replaceChildren(createSetupForm(page, { onDone: stopEditing, onCancel: stopEditing }));
    } else {
      travel.replaceChildren(
        el(doc, "p", "from-row", {}, from, " · ", change),
        strip.node,
      );
    }
  };

  const refresh = () => {
    const { home } = preferences.get();
    const jobs = shortlist.get();
    const entries = compareJobs(jobs, preferences.get());
    const best = Object.fromEntries(
      (Object.keys(BEST_LABELS) as ComparedValue[]).map((key) => [key, findBest(entries, key)]),
    ) as Partial<Record<ComparedValue, ComparedJob>>;
    const hasTrips = jobs.some((job) => job.place);

    notice.hidden = !waiting;
    notice.textContent = waiting
      ? `You can compare ${MAX_SHORTLIST} jobs at a time. Remove one and we'll add ${waiting.title}.`
      : "";
    verdict.textContent =
      hasTrips && !home && jobs.length > 1
        ? "Tell us where you'd travel from to compare time, cost and carbon."
        : describeShortlist(entries, best);
    showTravel(!hasTrips ? "none" : !home || isEditing ? "form" : "strip");
    from.textContent = home ? `From ${formatPlace(home)}` : "";
    strip.refresh();
    table.hidden = jobs.length === 0;
    clear.hidden = jobs.length === 0;
    table.replaceChildren(createTable(doc, entries, best, remove));
  };

  change.addEventListener("click", () => {
    isEditing = true;
    refresh();
    travel.querySelector("input")?.focus();
  });
  clear.addEventListener("click", () => {
    waiting = undefined;
    shortlist.clear();
    keepFocus();
  });

  const unsubscribe = [preferences.subscribe(refresh), shortlist.subscribe(refresh)];
  refresh();
  return { root, destroy: () => unsubscribe.forEach((stop) => stop()) };
}

export function openCompare(page: WidgetPage, trigger: HTMLElement, incoming?: SavedJob): void {
  const { root, destroy } = createComparePage(page, incoming);
  openDialog(
    page.doc,
    { title: "Your shortlist", content: root, onClose: destroy },
    trigger,
    page.theme,
  );
}
