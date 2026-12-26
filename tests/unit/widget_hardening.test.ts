import { afterEach, describe, expect, it, vi } from "vitest";
import { init, normalizePayload, renderAll } from "../../widget/src/index";

function createDoc(html: string): Document {
  return new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, "text/html");
}

function jobPostingDoc(title: string): Document {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title,
    hiringOrganization: { "@type": "Organization", name: "Acme" },
    jobLocation: {
      "@type": "Place",
      address: { "@type": "PostalAddress", addressLocality: "Bristol" },
      geo: { "@type": "GeoCoordinates", latitude: 51.45, longitude: -2.58 },
    },
  };
  return createDoc(
    `<h1>${title}</h1><script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`,
  );
}

function okResponse(body: unknown): Response {
  return { ok: true, json: async () => body } as Response;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("widget payload normalization", () => {
  it("keeps known fields with the right types only", () => {
    expect(
      normalizePayload({
        status: "ok",
        score: 42,
        reason: { nested: true },
        badgeText: 7,
        breakdown: { annualKm: 100, distanceKm: "far", extra: 1 },
        extra: "ignored",
      }),
    ).toEqual({ status: "ok", score: 42, breakdown: { annualKm: 100 } });
  });

  it("rejects non-object payloads and unknown statuses", () => {
    expect(normalizePayload(null)).toBeNull();
    expect(normalizePayload([1, 2])).toBeNull();
    expect(normalizePayload("ok")).toBeNull();
    expect(normalizePayload({ status: "pwned" })).toEqual({});
  });

  it("collapses whitespace and caps long strings", () => {
    const payload = normalizePayload({
      status: "no_data",
      reason: `  Too\n\n  broad ${"x".repeat(400)}`,
    });
    expect(payload?.reason?.startsWith("Too broad x")).toBe(true);
    expect(payload?.reason?.length).toBeLessThanOrEqual(160);
    expect(payload?.reason?.endsWith("…")).toBe(true);
  });
});

describe("widget rendering states", () => {
  it("shows an unavailable state for malformed payloads instead of raw values", () => {
    const doc = createDoc(
      `<span data-carbonrank='{"status":"ok","score":"oops","reason":{"x":1}}'></span>
       <span data-carbonrank='not json'></span>`,
    );

    renderAll({ doc });

    const widgets = doc.querySelectorAll(".carbonrank-widget");
    expect(widgets).toHaveLength(2);
    for (const widget of widgets) {
      expect(widget.getAttribute("data-status")).toBe("invalid");
      expect(widget.querySelector(".carbonrank-widget__badge")?.textContent).toBe("Unavailable");
      expect(widget.textContent).not.toContain("[object Object]");
    }
  });

  it("formats large scores with thousands separators", () => {
    const doc = createDoc(`<span data-carbonrank='{"status":"ok","score":12345.6}'></span>`);
    renderAll({ doc });
    expect(doc.querySelector(".carbonrank-widget__badge")?.textContent).toBe(
      "12,346 kgCO2e/yr",
    );
  });

  it("omits the reason line when there is nothing to say", () => {
    const doc = createDoc(`<span data-carbonrank='{"status":"ok","score":5}'></span>`);
    renderAll({ doc });
    expect(doc.querySelector(".carbonrank-widget__reason")).toBeNull();
  });

  it("labels the badge for screen readers and marks loading as busy", () => {
    const doc = createDoc(`<span data-carbonrank='{"status":"loading"}'></span>`);
    renderAll({ doc });
    const widget = doc.querySelector(".carbonrank-widget");
    expect(widget?.getAttribute("aria-busy")).toBe("true");
    expect(widget?.querySelector(".carbonrank-widget__sr-only")?.textContent).toBe(
      "Estimated commute emissions:",
    );
  });
});

describe("widget dialog", () => {
  it("keeps Tab inside the dialog and restores focus on Escape", () => {
    // Focus only moves in a live document, so use the jsdom window document.
    const doc = document;
    doc.body.innerHTML = `<span data-carbonrank='{"status":"ok","score":5}'></span>`;
    renderAll({ doc });

    const howButton = doc.querySelector<HTMLButtonElement>(".carbonrank-widget__how");
    howButton?.focus();
    howButton?.click();

    const modal = doc.getElementById("carbonrank-widget-modal");
    const dialog = modal?.querySelector<HTMLElement>("[role='dialog']");
    const close = modal?.querySelector<HTMLButtonElement>(".carbonrank-widget__modal-close");
    expect(doc.activeElement).toBe(close);

    const links = modal?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [];
    const lastLink = links[links.length - 1];
    lastLink.focus();
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    dialog?.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(close);

    const shiftTab = new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    dialog?.dispatchEvent(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(lastLink);

    doc.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(modal?.hidden).toBe(true);
    expect(doc.activeElement).toBe(howButton);
    doc.body.innerHTML = "";
  });

  it("explains the method inline rather than in nested tooltips", () => {
    const doc = createDoc(`<span data-carbonrank='{"status":"ok","score":5}'></span>`);
    renderAll({ doc });
    doc.querySelector<HTMLButtonElement>(".carbonrank-widget__how")?.click();

    const modal = doc.getElementById("carbonrank-widget-modal");
    const terms = Array.from(modal?.querySelectorAll("dt") ?? [], (term) => term.textContent);
    expect(terms).toEqual(
      expect.arrayContaining(["Distance", "Carbon", "Employer climate target", "Your privacy"]),
    );
    expect(modal?.querySelector(".carbonrank-tooltip")).toBeNull();
  });
});

describe("widget requests", () => {
  it("shows a timeout message when the score endpoint hangs", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, requestInit?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          requestInit?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const doc = jobPostingDoc("Analyst");

    init({ doc, observeMutations: false });
    expect(doc.querySelector(".carbonrank-widget__badge")?.textContent).toBe("Calculating…");

    await vi.advanceTimersByTimeAsync(10_000);

    const widget = doc.querySelector(".carbonrank-widget");
    expect(widget?.getAttribute("data-status")).toBe("error");
    expect(widget?.querySelector(".carbonrank-widget__reason")?.textContent).toBe(
      "Estimate took too long. Try again later.",
    );
  });

  it("ignores a slow response that a newer request has replaced", async () => {
    let resolveFirst: ((response: Response) => void) | undefined;
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(async () => okResponse({ status: "ok", score: 222 }));
    vi.stubGlobal("fetch", fetchMock);

    const doc = jobPostingDoc("First role");
    init({ doc, observeMutations: false });

    // Same page, new posting data (e.g. a client-side route change).
    const script = doc.querySelector("script[type='application/ld+json']");
    if (script?.textContent) {
      script.textContent = script.textContent.replace("First role", "Second role");
    }
    init({ doc, observeMutations: false });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(doc.querySelector(".carbonrank-widget__badge")?.textContent).toBe("222 kgCO2e/yr");

    resolveFirst?.(okResponse({ status: "ok", score: 111 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(doc.querySelector(".carbonrank-widget__badge")?.textContent).toBe("222 kgCO2e/yr");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not render untrusted response fields as-is", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => okResponse({ status: "ok", score: 50, reason: ["<b>x</b>"] })),
    );
    const doc = jobPostingDoc("Analyst");

    init({ doc, observeMutations: false });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const widget = doc.querySelector(".carbonrank-widget");
    expect(widget?.querySelector(".carbonrank-widget__badge")?.textContent).toBe("50 kgCO2e/yr");
    expect(widget?.querySelector(".carbonrank-widget__reason")).toBeNull();
  });
});
