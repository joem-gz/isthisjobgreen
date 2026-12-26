import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { init, resolveScoreEndpoint } from "../../widget/src/index";

function loadFixture(path: string): Document {
  const url = new URL(path, import.meta.url);
  const html = readFileSync(url, "utf-8");
  return new DOMParser().parseFromString(html, "text/html");
}

function jobPostingDoc(address: Record<string, string>): Document {
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "Sustainability Analyst",
    hiringOrganization: { name: "Greenline" },
    jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", ...address } },
  });
  return new DOMParser().parseFromString(
    `<html><head><script type="application/ld+json">${jsonLd}</script></head>` +
      "<body><h1>Sustainability Analyst</h1></body></html>",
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("widget JobPosting JSON-LD", () => {
  it("only resolves same-origin browser score endpoints", () => {
    expect(
      resolveScoreEndpoint("/api/widget/score", "https://partner.test/jobs/123"),
    ).toBe("https://partner.test/api/widget/score");
    expect(
      resolveScoreEndpoint(
        "https://central-api.test/api/widget/score",
        "https://partner.test/jobs/123",
      ),
    ).toBeNull();
  });

  it("scores remote JSON-LD roles straight away, then adds the employer check", async () => {
    const doc = loadFixture("../fixtures/widget_jobposting_remote.html");
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () =>
        ({
          ok: true,
          json: async () => ({
            status: "wfh",
            employerSignals: { name: "Remote Co", target: "committed" },
          }),
        }) as Response,
    );
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, apiBaseUrl: "/api/widget/score" });
    const readBadge = () =>
      doc.querySelector("[data-carbonrank-detail] .carbonrank-widget__badge")?.textContent;
    expect(readBadge()).toBe("0 kgCO2e/yr");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(readBadge()).toBe("0 kgCO2e/yr");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestBody(fetchMock).remoteFlag).toBe(true);
    expect(doc.querySelector(".carbonrank-widget__employer-headline")?.textContent).toBe(
      "Has promised a climate target",
    );
  });

  it("keeps the remote score when the employer check fails", async () => {
    const doc = loadFixture("../fixtures/widget_jobposting_remote.html");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false }) as Response));

    init({ doc, apiBaseUrl: "/api/widget/score" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const widget = doc.querySelector("[data-carbonrank-detail] .carbonrank-widget");
    expect(widget?.getAttribute("data-status")).toBe("wfh");
    expect(widget?.querySelector(".carbonrank-widget__badge")?.textContent).toBe("0 kgCO2e/yr");
  });

  it("requests scores with geo coordinates when available", async () => {
    const doc = loadFixture("../fixtures/widget_jobposting_onsite.html");
    const fetchMock = okFetchMock(210);
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, apiBaseUrl: "/api/widget/score" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const badge = doc.querySelector(
      "[data-carbonrank-detail] .carbonrank-widget__badge",
    );
    expect(badge?.textContent).toBe("210 kgCO2e/yr");

    const requestInit = fetchMock.mock.calls[0]?.[1];
    if (!requestInit || typeof requestInit.body !== "string") {
      throw new Error("Missing request body");
    }
    const body = JSON.parse(requestInit.body);
    expect(body.locationName).toBe("Bristol, UK");
    expect(body.lat).toBeCloseTo(51.4545, 4);
    expect(body.lon).toBeCloseTo(-2.5879, 4);
    expect(requestInit.credentials).toBe("same-origin");
    expect(requestInit.headers).toEqual({ "Content-Type": "application/json" });
  });

  it("sends the location name without derived coordinates when the page has no geo", async () => {
    const doc = jobPostingDoc({ addressLocality: "Manchester", addressCountry: "UK" });
    const fetchMock = okFetchMock(150);
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, apiBaseUrl: "/api/widget/score" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = requestBody(fetchMock);
    expect(body.locationName).toBe("Manchester, UK");
    expect(body).not.toHaveProperty("lat");
    expect(body).not.toHaveProperty("lon");
    expect(body.remoteFlag).toBe(false);
    expect(body.title).toBe("Sustainability Analyst");
    expect(body.employer).toBe("Greenline");

    const badge = doc.querySelector(
      "[data-carbonrank-detail] .carbonrank-widget__badge",
    );
    expect(badge?.textContent).toBe("150 kgCO2e/yr");
  });

  it("renders no-data locally for too-broad JobPosting locations", async () => {
    const doc = jobPostingDoc({ addressCountry: "United Kingdom" });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, apiBaseUrl: "/api/widget/score" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const host = doc.querySelector("[data-carbonrank-detail]");
    expect(host?.querySelector(".carbonrank-widget__badge")?.textContent).toBe("No data");
    expect(host?.querySelector(".carbonrank-widget__reason")?.textContent).toBe(
      "Location too broad",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renders no-data when JobPosting lacks location", async () => {
    const doc = loadFixture("../fixtures/widget_jobposting_missing.html");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    init({ doc, apiBaseUrl: "/api/widget/score" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const badge = doc.querySelector(
      "[data-carbonrank-detail] .carbonrank-widget__badge",
    );
    expect(badge?.textContent).toBe("No data");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
