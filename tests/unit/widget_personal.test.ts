import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { init, renderAll } from "../../widget/src/index";
import { getPreferences, STORAGE_KEY } from "../../widget/src/preferences";

type FetchMock = ReturnType<typeof stubScores>;

const PLACES = {
  M20: { name: "M20", area: "Didsbury", lat: 53.42, lon: -2.23, station: { name: "Didsbury", km: 1 } },
  Manchester: { name: "Manchester", lat: 53.48, lon: -2.24, station: { name: "Piccadilly", km: 1 } },
  Leeds: { name: "Leeds", lat: 53.8, lon: -1.55, station: { name: "Leeds", km: 0.5 } },
  Warrington: { name: "Warrington", lat: 53.39, lon: -2.59, station: { name: "Central", km: 0.5 } },
};
const M20 = PLACES.M20;

/** Answers like the real API: a place when it knows the name, otherwise no data. */
function stubScores(extra: Record<string, unknown> = {}) {
  const mock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
    async (_input, requestInit) => {
      const { locationName, employer } = JSON.parse(String(requestInit?.body));
      const place = Object.entries(PLACES).find(([name]) => name === locationName)?.[1];
      const body = place
        ? { status: "ok", score: 1_234, place, ...(employer ? extra : {}) }
        : { status: "no_data", reason: "Location not found" };
      return { ok: true, json: async () => body } as Response;
    },
  );
  vi.stubGlobal("fetch", mock);
  return mock;
}

const bodies = (mock: FetchMock) =>
  mock.mock.calls.map(([, requestInit]) => JSON.parse(String(requestInit?.body)));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const text = (selector: string, root: ParentNode = document) =>
  root.querySelector(`.carbonrank-widget__${selector}`)?.textContent;
const pills = () => Array.from(document.querySelectorAll<HTMLElement>(".carbonrank-widget__pill"));
const dialog = () => document.getElementById("carbonrank-widget-modal") as HTMLElement;

function showCards(...cards: Array<[location: string, summary?: string]>): void {
  document.body.innerHTML = cards
    .map(
      ([location, summary], index) =>
        `<article data-carbonrank-card data-carbonrank-title="Job ${index + 1}"
          data-carbonrank-employer="Acme" data-carbonrank-location="${location}"><p>${summary ?? ""}</p></article>`,
    )
    .join("");
  init({ apiBaseUrl: "/api/widget/score", observeMutations: false });
}

function showJobPage(overrides: Record<string, unknown> = {}): void {
  const jobPosting = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "Analyst",
    hiringOrganization: { name: "Acme" },
    jobLocation: { address: { addressLocality: "Manchester" } },
    ...overrides,
  };
  document.body.innerHTML = `<h1>Analyst</h1><script type="application/ld+json">${JSON.stringify(jobPosting)}</script>`;
  init({ apiBaseUrl: "/api/widget/score", observeMutations: false });
}

async function enterHome(value: string, root: ParentNode): Promise<void> {
  const input = root.querySelector<HTMLInputElement>("input[type='text']");
  if (!input) {
    throw new Error("Home form is not showing");
  }
  input.value = value;
  input.form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await settle();
}

beforeEach(() => {
  // Skip the count-up animation: jsdom has no paint to wait for.
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});

afterEach(() => {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  document.body.innerHTML = "";
  getPreferences(document).clear();
  vi.unstubAllGlobals();
});

describe("setting a home area", () => {
  it.each([
    ["m20 4ab", "M20"],
    ["M204AB", "M20"],
    ["M20", "M20"],
    ["M20 4", "M20"],
    ["12 Acacia Avenue, M20 4AB", "M20"],
    ["Leeds", "Leeds"],
  ])("sends only what it needs for %j", async (typed, sent) => {
    const fetchMock = stubScores();
    showJobPage();
    await settle();
    await enterHome(typed, document);

    // Nothing about the job goes with it.
    expect(bodies(fetchMock)[1]).toEqual({ locationName: sent });
    expect(text("heading")).toBe("Your commute to Manchester");
  });

  it("explains itself and keeps the form when a place is unknown", async () => {
    stubScores();
    showJobPage();
    await settle();
    await enterHome("Atlantis", document);

    const input = document.querySelector<HTMLInputElement>("input[type='text']");
    const error = document.querySelector<HTMLElement>("[role='alert']");
    expect(error?.hidden).toBe(false);
    expect(error?.textContent).toContain("We couldn't find “Atlantis”");
    expect(input?.getAttribute("aria-invalid")).toBe("true");
    expect(input?.getAttribute("aria-describedby")).toContain(error?.id);
    expect(document.activeElement).toBe(input);
  });

  it("handles empty input and Northern Ireland without a request", async () => {
    const fetchMock = stubScores();
    showJobPage();
    await settle();
    await enterHome("  ", document);
    expect(text("form-error")).toBe("Enter a postcode or a town.");
    await enterHome("BT7 1NN", document);
    expect(text("form-error")).toBe("Sorry, we don't cover Northern Ireland yet.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("tells a lookup failure apart from an unknown place", async () => {
    stubScores();
    showJobPage();
    await settle();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false }) as Response));
    await enterHome("M20", document);
    expect(text("form-error")).toBe("We couldn't look that up just now. Please try again.");
  });

  it("can be changed, cancelled and forgotten", async () => {
    stubScores();
    getPreferences(document).update({ home: M20 });
    showJobPage();
    await settle();
    const button = (label: string) =>
      Array.from(document.querySelectorAll("button")).find((node) => node.textContent === label);

    button("Change")?.click();
    expect(document.querySelector<HTMLInputElement>("input[type='text']")?.value).toBe("M20");
    button("Cancel")?.click();
    expect(text("from")).toBe("From M20, Didsbury");
    button("Change")?.click();
    button("Forget my details")?.click();
    expect(text("heading")).toBe("What would your commute to Manchester be like?");
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("remembers the choice on the next page and ignores damaged data", async () => {
    getPreferences(document).update({ home: M20, mode: "cycle", days: 2 });
    vi.resetModules();
    const reloaded = await import("../../widget/src/preferences");
    expect(reloaded.getPreferences(document).get()).toEqual({ home: M20, mode: "cycle", days: 2 });

    localStorage.setItem(STORAGE_KEY, '{"home":{"name":"X","lat":"51"},"mode":"rocket","days":9}');
    vi.resetModules();
    const damaged = await import("../../widget/src/preferences");
    expect(damaged.getPreferences(document).get()).toEqual({ mode: "car", days: 3 });
  });
});

describe("listing cards", () => {
  it("invites the visitor in, then lights up every card from one answer", async () => {
    const fetchMock = stubScores();
    showCards(["Manchester", "2 days a week in the office"], ["Leeds"], ["Warrington"]);
    await settle();
    expect(pills().map((pill) => pill.textContent)).toEqual(Array(3).fill("See your commute"));

    pills()[1].focus();
    pills()[1].click();
    expect(dialog().hidden).toBe(false);
    expect(text("modal-title")).toBe("Job 2");
    expect(document.activeElement).toBe(dialog().querySelector("input"));
    await enterHome("M20 4AB", dialog());

    expect(text("heading", dialog())).toBe("Your commute to Leeds");
    expect(pills()[0].textContent).toMatch(/^C\d+ min · £\d+ a year\d+ kgCO2e\/yr by car, 2 days a week$/);
    expect(pills()[1].textContent).toContain("3 days a week");
    // Three jobs and one home lookup: the sums happen here, not on the server.
    expect(fetchMock).toHaveBeenCalledTimes(4);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.activeElement).toBe(pills()[1]);
  });

  it("tags the greenest commute and moves the tag when the answer changes", async () => {
    stubScores();
    getPreferences(document).update({ home: M20 });
    showCards(["Leeds"], ["Manchester"], ["Warrington"]);
    await settle();
    const tagged = () =>
      Array.from(document.querySelectorAll("article"))
        .filter((card) => card.querySelector(".carbonrank-widget__tag--best"))
        .map((card) => card.getAttribute("data-carbonrank-location"));
    expect(tagged()).toEqual(["Manchester"]);
    getPreferences(document).update({ home: { ...PLACES.Leeds, name: "LS6" } });
    expect(tagged()).toEqual(["Leeds"]);
    getPreferences(document).clear();
    expect(tagged()).toEqual([]);
  });

  it("calls a trip of over two hours a move, and never the greenest commute", async () => {
    stubScores();
    getPreferences(document).update({ home: { name: "TR1", lat: 50.26, lon: -5.05 } });
    showCards(["Leeds"], ["Manchester"], ["Warrington"]);
    await settle();
    expect(pills()[0].textContent).toBe("Over 2 hours each wayMore of a move than a commute");
    expect(document.querySelector(".carbonrank-widget__tag--best")).toBeNull();
  });

  it("reads office days next to other text without a space between them", async () => {
    stubScores();
    getPreferences(document).update({ home: M20 });
    showCards(["Manchester", "<span>£42,000</span><span>2 days a week in the office</span>"]);
    await settle();
    expect(pills()[0].textContent).toContain("2 days a week");
  });

  it("does not crown a winner with only two cards", async () => {
    stubScores();
    getPreferences(document).update({ home: M20 });
    showCards(["Leeds"], ["Manchester"]);
    await settle();
    expect(document.querySelector(".carbonrank-widget__tag--best")).toBeNull();
  });

  it("treats a hybrid ad as a commute, not a remote job", async () => {
    const fetchMock = stubScores();
    showCards(["Hybrid remote in Leeds"]);
    await settle();
    expect(bodies(fetchMock)[0]).toMatchObject({ locationName: "Leeds", remoteFlag: false });
    expect(pills()[0].textContent).toBe("See your commute");
  });

  it("flags employers with an approved climate target only", async () => {
    stubScores({ employerSignals: { name: "Acme", target: "set", nearTermYear: 2030 } });
    showCards(["Leeds"]);
    await settle();
    expect(text("tag")).toBe("Climate target");

    stubScores({ employerSignals: { name: "Acme", target: "not_listed" } });
    showCards(["Leeds"]);
    await settle();
    expect(document.querySelector(".carbonrank-widget__tag")).toBeNull();
  });

  it("keeps clicks away from the card behind it", async () => {
    stubScores();
    showCards(["Leeds"]);
    await settle();
    const onCardClick = vi.fn();
    document.querySelector("article")?.addEventListener("click", onCardClick);
    pills()[0].click();
    expect(onCardClick).not.toHaveBeenCalled();
  });

  it("offers another try after an error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false }) as Response));
    showCards(["Leeds"]);
    await settle();
    expect(text("badge")).toBe("Unavailable");
    stubScores();
    document.querySelector<HTMLButtonElement>(".carbonrank-widget__retry")?.click();
    await settle();
    expect(pills()[0].textContent).toBe("See your commute");
    expect(document.querySelector(".carbonrank-widget__retry")).toBeNull();
  });
});

describe("job page panel", () => {
  const pick = (value: string) => {
    const input = document.querySelector<HTMLInputElement>(`input[type='radio'][value='${value}']`);
    input?.click();
  };

  it("updates instantly as the visitor tries other ways to travel", async () => {
    const fetchMock = stubScores();
    getPreferences(document).update({ home: M20 });
    showJobPage();
    await settle();
    const byCar = text("hero-text");
    pick("cycle");
    expect(text("hero-text")).not.toBe(byCar);
    expect(text("grade")).toBe("A");
    expect(text("badge")).toBe("0 kgCO2e/yr");
    expect(getPreferences(document).get().mode).toBe("cycle");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("starts from the ad's office days until the visitor picks their own", async () => {
    stubScores();
    getPreferences(document).update({ home: M20 });
    showJobPage({ description: "<p>You'll spend 2 days a week in our office.</p>" });
    await settle();
    const checkedDays = () =>
      document.querySelector<HTMLInputElement>(".carbonrank-widget__day input:checked")?.value;
    expect(checkedDays()).toBe("2");
    expect(document.body.textContent).toContain("The ad says 2 days, so we've used that.");
    pick("4");
    expect(checkedDays()).toBe("4");
    expect(document.body.textContent).toContain("The ad says 2. This is your own choice.");
  });

  it("keeps the ad in view by folding the options away", async () => {
    stubScores();
    getPreferences(document).update({ home: M20 });
    showJobPage();
    await settle();
    const modes = document.querySelector(".carbonrank-widget__modes");
    expect(modes?.closest("details")?.open).toBe(false);
    expect(modes?.closest("details")?.querySelector("summary")?.textContent).toBe(
      "Compare ways to travel",
    );
  });

  it("shows the cost against the advertised pay", async () => {
    stubScores();
    getPreferences(document).update({ home: M20 });
    showJobPage({
      baseSalary: { currency: "GBP", value: { minValue: 28_000, maxValue: 32_000, unitText: "YEAR" } },
    });
    await settle();
    expect(document.body.textContent).toMatch(/About \d+% of take-home pay/);
  });

  it("shows the pay gap when there is a report, and ignores one it can't read", async () => {
    const payGap = { reportedBy: "Acme Limited", matchConfidence: "exact", medianPercent: 12 };
    stubScores({ employerSignals: { name: "Acme", target: "set", payGap } });
    showJobPage();
    await settle();
    expect(document.body.textContent).toContain("Women earn 88p for every £1 men earn");

    stubScores({
      employerSignals: { name: "Acme", target: "set", payGap: { ...payGap, medianPercent: "12" } },
    });
    showJobPage();
    await settle();
    expect(document.body.textContent).toContain("Approved climate target");
    expect(document.body.textContent).not.toContain("for every £1");
  });

  it("does not judge a recruitment agency as if it were the employer", async () => {
    stubScores({ employerSignals: { name: "Acme", target: "set" } });
    showJobPage({ description: "Acme Talent is an employment agency. Our client is a retailer." });
    await settle();
    expect(document.body.textContent).toContain("This ad comes from a recruitment agency");
    expect(document.body.textContent).not.toContain("Approved climate target");
  });

  it("stacks the method page on the job dialog and comes back", async () => {
    stubScores();
    showCards(["Leeds"]);
    await settle();
    pills()[0].click();
    const how = dialog().querySelector<HTMLButtonElement>(".carbonrank-widget__how");
    how?.click();
    expect(text("modal-title")).toBe("How we calculate");
    dialog().querySelector<HTMLButtonElement>(".carbonrank-widget__modal-back")?.click();
    expect(text("modal-title")).toBe("Job 1");
    expect(document.activeElement).toBe(how);
  });
});

describe("server-rendered payloads", () => {
  it("personalises a payload that says where the job is", () => {
    getPreferences(document).update({ home: M20 });
    const payload = JSON.stringify({ status: "ok", score: 1_234, place: PLACES.Leeds });
    document.body.innerHTML = `<div data-carbonrank='${payload}'></div>
      <div data-carbonrank='${payload}' data-carbonrank-view="panel"></div>`;
    renderAll({ theme: "dark", apiBaseUrl: "/api/widget/score" });
    const widgets = Array.from(document.querySelectorAll(".carbonrank-widget"));
    expect(widgets.map((node) => node.className)).toEqual([
      "carbonrank-widget carbonrank-widget--pill",
      "carbonrank-widget carbonrank-widget--panel",
    ]);
    expect(widgets.every((node) => node.getAttribute("data-theme") === "dark")).toBe(true);
    expect(widgets[0].textContent).toContain("by car");
  });

  it("keeps showing the score when there is no endpoint to look up a home with", () => {
    const payload = JSON.stringify({ status: "ok", score: 1_234, place: PLACES.Leeds });
    document.body.innerHTML = `<div data-carbonrank='${payload}'></div>`;
    renderAll();
    expect(text("badge")).toBe("1,234 kgCO2e/yr");
    expect(document.querySelector("button.carbonrank-widget__pill")).toBeNull();
  });

  it("drops places and employers it can't trust", () => {
    document.body.innerHTML = `<div data-carbonrank='{"status":"ok","score":10,"place":{"name":"X","lat":95,"lon":0},"employerSignals":{"name":"Acme","target":"best ever"}}'></div>`;
    renderAll({ apiBaseUrl: "/api/widget/score" });
    expect(text("badge")).toBe("10 kgCO2e/yr");
    expect(document.querySelector(".carbonrank-widget--badge")).not.toBeNull();
  });
});
