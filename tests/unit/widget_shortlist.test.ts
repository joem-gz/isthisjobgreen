import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { estimateTakeHomePay } from "../../widget/src/commute";
import { ComparedJob, ComparedValue, compareJobs, findBest } from "../../widget/src/comparison";
import { describeShortlist } from "../../widget/src/copy";
import { init } from "../../widget/src/index";
import { findAnnualPay } from "../../widget/src/job_text";
import { getPreferences, Preferences, STORAGE_KEY } from "../../widget/src/preferences";
import {
  cleanJobUrl,
  getShortlist,
  isSameJob,
  SavedJob,
  SHORTLIST_KEY,
  toSavedJob,
} from "../../widget/src/shortlist";

const PLACES = {
  M20: { name: "M20", lat: 53.42, lon: -2.23 },
  Manchester: { name: "Manchester", lat: 53.48, lon: -2.24 },
  Leeds: { name: "Leeds", lat: 53.8, lon: -1.55 },
  Warrington: { name: "Warrington", lat: 53.39, lon: -2.59 },
  Bolton: { name: "Bolton", lat: 53.58, lon: -2.43 },
  London: { name: "London", lat: 51.51, lon: -0.13 },
};
const byCar: Preferences = { home: PLACES.M20, mode: "car", days: 3 };

const near: SavedJob = { title: "Near", place: PLACES.Manchester, annualPay: 30_000 };
const far: SavedJob = { title: "Far", place: PLACES.Leeds, annualPay: 45_000 };
const remote: SavedJob = { title: "Remote", annualPay: 28_000 };
const tooFar: SavedJob = { title: "Moon", place: PLACES.London, annualPay: 60_000 };

function summarise(jobs: SavedJob[], preferences = byCar): string {
  const entries = compareJobs(jobs, preferences);
  const best: Partial<Record<ComparedValue, ComparedJob>> = {};
  for (const key of ["hours", "cost", "kg", "moneyLeft"] as const) {
    best[key] = findBest(entries, key);
  }
  return describeShortlist(entries, best);
}

describe("reading pay from a listing", () => {
  it.each([
    ["£36,000 to £42,000", 39_000],
    ["£41,000 2 days a week in the office", 41_000],
    ["£42,000 - 2 days a week", 42_000],
    ["£45-50k", 47_500],
    ["£28k–£32k", 30_000],
    ["£30,000, bonus", 30_000],
    ["£25,000 plus £5,000 bonus", 25_000],
    ["£500 joining bonus. £30,000 pa", 30_000],
    ["£14.50 an hour", 28_275],
    ["£250pd", 65_000],
    ["£2,500 per month", 30_000],
  ])("reads %j", (text, annualPay) => {
    expect(findAnnualPay(text)).toBeCloseTo(annualPay, 0);
  });

  it.each(["£50k OTE", "£1.2m funding", "£5bn budget", "£100 voucher", "£300", "Competitive"])(
    "leaves %j alone",
    (text) => {
      expect(findAnnualPay(text)).toBeUndefined();
    },
  );
});

describe("comparing jobs", () => {
  it("takes travel off take-home pay, and counts remote jobs as no travel", () => {
    const [nearResult, remoteResult] = compareJobs([near, remote], byCar);
    expect(nearResult.cost).toBeGreaterThan(0);
    expect(nearResult.moneyLeft).toBeCloseTo(
      estimateTakeHomePay(30_000) - (nearResult.cost ?? 0),
      -2,
    );
    expect(remoteResult).toMatchObject({ isRemote: true, hours: 0, cost: 0, kg: 0 });
  });

  it("uses the days in each ad before the visitor's own", () => {
    const [own, ad] = compareJobs([near, { ...near, workplaceDays: { days: 1 } }], byCar);
    expect(own.commute?.days).toBe(3);
    expect(ad.commute?.days).toBe(1);
  });

  it("gives no figures for a trip nobody would make, or without a home", () => {
    const [moon] = compareJobs([tooFar], byCar);
    expect(moon.isTooFar).toBe(true);
    expect([moon.hours, moon.cost, moon.kg, moon.moneyLeft]).toEqual(Array(4).fill(undefined));
    expect(compareJobs([near], { mode: "car", days: 3 })[0].cost).toBeUndefined();
  });

  it("names a winner only when there is a clear one", () => {
    const entries = compareJobs([near, far, remote], byCar);
    expect(findBest(entries, "hours")?.job).toBe(remote);
    expect(findBest(entries, "moneyLeft")?.job).toBe(far);
    expect(findBest(compareJobs([near, { ...near }], byCar), "hours")).toBeUndefined();
    expect(findBest(compareJobs([near, tooFar], byCar), "hours")).toBeUndefined();
  });

  it("puts a price on the extra travel, using the numbers on screen", () => {
    const [nearResult, farResult] = compareJobs([near, far], byCar);
    const money = (farResult.moneyLeft ?? 0) - (nearResult.moneyLeft ?? 0);
    const hours = (farResult.hours ?? 0) - (nearResult.hours ?? 0);
    expect(summarise([near, far])).toBe(
      `Far leaves you £${money.toLocaleString("en-GB")} a year better off than Near, but takes ${hours} more hours of travel. That's about £${Math.round(money / hours)} for each extra hour.`,
    );
  });

  it("sums up the simpler cases", () => {
    expect(summarise([])).toContain("Nothing here yet");
    expect(summarise([near])).toContain("Shortlist one or two more jobs");
    expect(summarise([near, { ...far, annualPay: 30_000 }])).toBe(
      "Near has the least travel, the cheapest trip, the lightest footprint and the most money left over.",
    );
    expect(summarise([near, { ...near, title: "Twin" }])).toContain("nothing between them on travel");
    expect(summarise([near, tooFar])).toBe(
      "Moon is more than two hours away each way, so it's more of a move than a commute.",
    );
  });

  it("tells jobs with the same title apart", () => {
    const twins = [
      { ...near, title: "Analyst", employer: "Acme" },
      { ...far, title: "Analyst", employer: "Birch" },
    ];
    expect(summarise(twins)).toContain("Analyst at Birch leaves you");
  });
});

describe("the stored shortlist", () => {
  it("drops anything it can't trust", () => {
    expect(cleanJobUrl("javascript:alert(1)")).toBeUndefined();
    expect(cleanJobUrl("/jobs/1")).toBeUndefined();
    expect(cleanJobUrl("https://jobs.test/1")).toBe("https://jobs.test/1");
    expect(toSavedJob({ title: " " })).toBeUndefined();
    expect(toSavedJob("nope")).toBeUndefined();
    expect(
      JSON.parse(
        JSON.stringify(
          toSavedJob({
            title: "Analyst",
            url: "data:text/html,hi",
            place: { name: "Nowhere", lat: 900, lon: 0 },
            workplaceDays: { days: 40 },
            annualPay: "lots",
            employerSignals: { target: "set" },
            extra: true,
          }),
        ),
      ),
    ).toEqual({ title: "Analyst", workplaceDays: {} });
  });

  it("knows a card and its job page are the same job", () => {
    const card = { title: "Analyst", employer: "Acme", place: PLACES.Leeds, url: "https://j.test/1" };
    expect(isSameJob(card, { ...card, url: "https://j.test/1?utm_source=list" })).toBe(true);
    expect(isSameJob(card, { ...card, place: PLACES.Bolton })).toBe(true);
    expect(isSameJob(card, { ...card, place: PLACES.Bolton, url: "https://j.test/2" })).toBe(false);
    expect(isSameJob({ ...card, title: "Chef" }, card)).toBe(false);
  });
});

describe("shortlisting on the page", () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const saves = () =>
    Array.from(document.querySelectorAll<HTMLButtonElement>(".carbonrank-widget__save--icon"));
  const tray = () => document.querySelector<HTMLElement>(".carbonrank-widget--tray");
  const openTray = () => tray()?.querySelector("button")?.click();
  const comparison = () => document.querySelector<HTMLElement>(".carbonrank-widget--compare");
  const button = (name: string, root: ParentNode | null = comparison()) =>
    Array.from(root?.querySelectorAll("button") ?? []).find(
      (entry) => (entry.getAttribute("aria-label") ?? entry.textContent) === name,
    );
  const titles = () => getShortlist(document).get().map((job) => job.title);

  function showCards(options: Record<string, unknown> = {}): void {
    const cards = [
      ["Analyst", "Manchester", "£30,000. 2 days a week in the office."],
      ["Planner", "Leeds", "£45,000"],
      ["Writer", "Remote", "£28,000"],
      ["Buyer", "Bolton", ""],
    ];
    document.body.innerHTML = cards
      .map(
        ([title, place, summary]) =>
          `<article data-carbonrank-card data-carbonrank-title="${title}" data-carbonrank-employer="Acme"
            data-carbonrank-link="https://jobs.test/${title}" data-carbonrank-location="${place}"><p>${summary}</p></article>`,
      )
      .join("");
    init({ apiBaseUrl: "/api/widget/score", observeMutations: false, ...options });
  }

  beforeEach(async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, request?: RequestInit) => {
        const { locationName, remoteFlag } = JSON.parse(String(request?.body));
        const place = PLACES[locationName as keyof typeof PLACES];
        const employerSignals = { name: "Acme", target: "set", alignment: "1.5°C" };
        const status = remoteFlag ? "wfh" : place ? "ok" : "no_data";
        return { ok: true, json: async () => ({ status, place, employerSignals }) } as Response;
      }),
    );
    getPreferences(document).update({ home: PLACES.M20 });
    showCards();
    await settle();
  });

  afterEach(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    getShortlist(document).clear();
    getPreferences(document).clear();
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("adds and removes a job, and only shows the button when there's something to see", () => {
    expect(tray()?.isConnected ?? false).toBe(false);
    saves()[0].click();
    expect(saves()[0].getAttribute("aria-pressed")).toBe("true");
    expect(saves()[0].getAttribute("aria-label")).toBe("Shortlist Analyst");
    expect(tray()?.hidden).toBe(false);
    expect(getShortlist(document).get()[0]).toMatchObject({
      title: "Analyst",
      url: "https://jobs.test/Analyst",
      annualPay: 30_000,
      workplaceDays: { days: 2 },
    });
    saves()[0].click();
    expect(tray()?.hidden).toBe(true);
    expect(localStorage.getItem(SHORTLIST_KEY)).toBeNull();
  });

  it("compares jobs side by side and follows a change of transport", () => {
    saves()[0].click();
    saves()[1].click();
    openTray();
    expect(comparison()?.textContent).toContain("Planner leaves you");
    const headings = Array.from(comparison()?.querySelectorAll("th[scope='col'] a") ?? []);
    expect(headings.map((link) => link.getAttribute("href"))).toEqual([
      "https://jobs.test/Analyst",
      "https://jobs.test/Planner",
    ]);
    expect(comparison()?.textContent).toContain("by car, 2 days a week");
    comparison()?.querySelector<HTMLInputElement>("input[value='ev']")?.click();
    expect(comparison()?.textContent).toContain("by electric car, 2 days a week");
    expect(getPreferences(document).get().mode).toBe("ev");
  });

  it("looks up the employer of a remote job once it is shortlisted", async () => {
    const before = vi.mocked(fetch).mock.calls.length;
    saves()[2].click();
    await settle();
    const calls = vi.mocked(fetch).mock.calls.slice(before);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0][1]?.body))).toMatchObject({ employer: "Acme", remoteFlag: true });
    expect(getShortlist(document).get()[0].employerSignals?.target).toBe("set");
  });

  it("offers a swap when the shortlist is full", () => {
    saves().slice(0, 3).forEach((save) => save.click());
    saves()[3].click();
    expect(titles()).toEqual(["Analyst", "Planner", "Writer"]);
    expect(comparison()?.textContent).toContain("Remove one and we'll add Buyer.");
    button("Remove Planner")?.click();
    expect(titles()).toEqual(["Analyst", "Writer", "Buyer"]);
    expect(comparison()?.textContent).not.toContain("Remove one and we'll add");
    expect(comparison()?.contains(document.activeElement)).toBe(true);
  });

  it("clears the lot and keeps focus in the dialog", () => {
    saves()[0].click();
    openTray();
    button("Clear shortlist")?.click();
    expect(titles()).toEqual([]);
    expect(comparison()?.textContent).toContain("Nothing here yet");
    expect(document.activeElement?.getAttribute("role")).toBe("dialog");
  });

  it("takes better details from the job page, and the visitor's own days", async () => {
    saves()[1].click();
    expect(getShortlist(document).get()[0].workplaceDays).toBeUndefined();
    const jobPosting = {
      "@type": "JobPosting",
      title: "Planner",
      hiringOrganization: { name: "Acme" },
      description: "4 days a week in the office",
      jobLocation: { address: { addressLocality: "Leeds" } },
    };
    document.body.innerHTML = `<h1>Planner</h1><script type="application/ld+json">${JSON.stringify(jobPosting)}</script>`;
    init({ apiBaseUrl: "/api/widget/score", observeMutations: false });
    await settle();
    const [saved] = getShortlist(document).get();
    // The page has no pay, so the card's figure stays.
    expect(saved).toMatchObject({ workplaceDays: { days: 4 }, annualPay: 45_000 });
    expect(document.querySelector(".carbonrank-widget__save--full")?.textContent).toBe("Shortlisted");

    document.querySelector<HTMLInputElement>("input[type='radio'][value='1']")?.click();
    expect(getShortlist(document).get()[0].workplaceDays).toBeUndefined();
    expect(getPreferences(document).get().days).toBe(1);
  });

  it("can be switched off", async () => {
    showCards({ shortlist: false });
    await settle();
    expect(saves().every((save) => save.hidden)).toBe(true);
  });

  it("catches up after the Back button and in other tabs", () => {
    const stored = JSON.stringify([{ title: "Analyst", employer: "Acme", place: PLACES.Manchester }]);
    localStorage.setItem(SHORTLIST_KEY, stored);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ home: PLACES.Leeds, mode: "rail", days: 2 }));
    expect(titles()).toEqual([]);

    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    expect(titles()).toEqual(["Analyst"]);
    expect(getPreferences(document).get()).toMatchObject({ mode: "rail", days: 2 });
    expect(saves()[0].getAttribute("aria-pressed")).toBe("true");

    localStorage.setItem(SHORTLIST_KEY, "not json");
    window.dispatchEvent(new StorageEvent("storage", { key: SHORTLIST_KEY }));
    expect(titles()).toEqual([]);
  });
});
