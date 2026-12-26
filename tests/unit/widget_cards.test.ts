import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { init } from "../../widget/src/index";

function loadFixture(path: string): Document {
  const html = readFileSync(resolve("tests", "fixtures", path), "utf-8");
  return new DOMParser().parseFromString(html, "text/html");
}

function cardsDoc(cardsHtml: string): Document {
  return new DOMParser().parseFromString(
    `<html><body>${cardsHtml}</body></html>`,
    "text/html",
  );
}

function okFetchMock(score: number) {
  return vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
    async () => ({ ok: true, json: async () => ({ status: "ok", score }) }) as Response,
  );
}

function requestBody(fetchMock: ReturnType<typeof okFetchMock>, call = 0) {
  const requestInit = fetchMock.mock.calls[call]?.[1];
  if (!requestInit || typeof requestInit.body !== "string") {
    throw new Error("Missing request body");
  }
  return JSON.parse(requestInit.body) as Record<string, unknown>;
}

const cardOptions = {
  apiBaseUrl: "/api/widget/score",
  cardSelector: ".job-card",
  fields: {
    employer: ".job-card__employer",
    location: ".job-card__location",
    link: ".job-card__link",
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("widget job cards", () => {
  it("renders card widgets using configured selectors", async () => {
    const doc = loadFixture("widget_cards_initial.html");
    const mutationHtml = readFileSync(
      resolve("tests", "fixtures", "widget_cards_mutation.html"),
      "utf-8",
    );
    doc.body?.insertAdjacentHTML("beforeend", mutationHtml);

    const fetchMock = vi.fn(async () =>
      ({
        ok: true,
        json: async () => ({ status: "ok", score: 88 }),
      }) as Response,
    );
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, ...cardOptions });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const badges = doc.querySelectorAll(".job-card .carbonrank-widget__badge");
    expect(badges).toHaveLength(2);
    expect(badges[0]?.textContent).toBe("88 kgCO2e/yr");
  });

  it("adds widgets for new cards without duplicating", async () => {
    const doc = loadFixture("widget_cards_initial.html");
    const fetchMock = vi.fn(async () =>
      ({
        ok: true,
        json: async () => ({ status: "ok", score: 76 }),
      }) as Response,
    );
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, ...cardOptions });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const mutationHtml = readFileSync(
      resolve("tests", "fixtures", "widget_cards_mutation.html"),
      "utf-8",
    );
    doc.body?.insertAdjacentHTML("beforeend", mutationHtml);
    await new Promise((resolve) => setTimeout(resolve, 200));

    const badges = doc.querySelectorAll(".job-card .carbonrank-widget__badge");
    expect(badges).toHaveLength(2);

    const hosts = doc.querySelectorAll(".job-card [data-carbonrank-card-host]");
    expect(hosts).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("sends card location names without derived coordinates", async () => {
    const doc = loadFixture("widget_cards_initial.html");
    const fetchMock = okFetchMock(88);
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, ...cardOptions, observeMutations: false });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestBody(fetchMock)).toEqual({
      title: "Energy Analyst",
      employer: "Acme Renewables",
      locationName: "London",
      remoteFlag: false,
      jobUrl: "https://example.com/jobs/1",
    });
  });

  it("passes through partner-provided card coordinates", async () => {
    const doc = cardsDoc(
      '<div class="job-card" data-carbonrank-lat="53.4808" data-carbonrank-lon="-2.2426">' +
        '<a class="job-card__link" href="https://example.com/jobs/3">Planner</a>' +
        '<span class="job-card__location">Manchester</span></div>' +
        '<div class="job-card" data-carbonrank-latitude="51.4545" data-carbonrank-longitude="-2.5879">' +
        '<a class="job-card__link" href="https://example.com/jobs/4">Ecologist</a>' +
        '<span class="job-card__location">Bristol</span></div>',
    );
    const fetchMock = okFetchMock(64);
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, ...cardOptions, observeMutations: false });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestBody(fetchMock, 0)).toMatchObject({
      locationName: "Manchester",
      lat: 53.4808,
      lon: -2.2426,
    });
    expect(requestBody(fetchMock, 1)).toMatchObject({
      locationName: "Bristol",
      lat: 51.4545,
      lon: -2.5879,
    });
  });

  it("does not send a lone coordinate without its pair", async () => {
    const doc = cardsDoc(
      '<div class="job-card" data-carbonrank-lat="53.4808">' +
        '<span class="job-card__location">Manchester</span></div>',
    );
    const fetchMock = okFetchMock(64);
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, ...cardOptions, observeMutations: false });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const body = requestBody(fetchMock);
    expect(body.locationName).toBe("Manchester");
    expect(body).not.toHaveProperty("lat");
    expect(body).not.toHaveProperty("lon");
  });

  it("short-circuits remote and no-data card locations without requests", async () => {
    const doc = cardsDoc(
      '<div class="job-card"><span class="job-card__location">Remote</span></div>' +
        '<div class="job-card"><span class="job-card__location">Nationwide</span></div>' +
        '<div class="job-card"><span class="job-card__location"></span></div>',
    );
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, ...cardOptions, observeMutations: false });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const hosts = Array.from(doc.querySelectorAll(".job-card [data-carbonrank-card-host]"));
    const rendered = hosts.map((host) => ({
      badge: host.querySelector(".carbonrank-widget__badge")?.textContent,
      reason: host.querySelector(".carbonrank-widget__reason")?.textContent,
    }));
    expect(rendered).toEqual([
      { badge: "0 kgCO2e/yr", reason: "Remote role" },
      { badge: "No data", reason: "Location too broad" },
      { badge: "No data", reason: "Missing location" },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lets the server report places it cannot resolve", async () => {
    const doc = cardsDoc(
      '<div class="job-card"><span class="job-card__location">Atlantis</span></div>',
    );
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () =>
        ({
          ok: true,
          json: async () => ({
            status: "no_data",
            badgeText: "No data",
            reason: "Cannot resolve place",
          }),
        }) as Response,
    );
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, ...cardOptions, observeMutations: false });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const host = doc.querySelector(".job-card [data-carbonrank-card-host]");
    expect(host?.querySelector(".carbonrank-widget__badge")?.textContent).toBe("No data");
    expect(host?.querySelector(".carbonrank-widget__reason")?.textContent).toBe(
      "Cannot resolve place",
    );
  });
});
