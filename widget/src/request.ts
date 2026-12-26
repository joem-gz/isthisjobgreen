import { APP_LOG_PREFIX } from "../../src/ui/brand";
import { normalizePayload, WidgetPayload, WidgetPlace } from "./payload";

export type WidgetScoreRequest = {
  title?: string;
  employer?: string;
  locationName?: string;
  lat?: number;
  lon?: number;
  remoteFlag?: boolean;
  jobUrl?: string;
};

export type HomeLookup =
  | { ok: true; home: WidgetPlace }
  | { ok: false; reason: string };

const DEFAULT_API_BASE = "/api/widget/score";
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_HOME_LENGTH = 60;
/** A full postcode anywhere in the text, in case someone types their whole address. */
const FULL_POSTCODE_REGEX = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*\d[A-Z]{2}\b/i;
/** Just the first half, or a second half that isn't finished yet. */
const PART_POSTCODE_REGEX = /^([A-Z]{1,2}\d[A-Z\d]?)(?:\s+\d[A-Z]?)?$/i;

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

export async function fetchScore(
  request: WidgetScoreRequest,
  apiBaseUrl: string | undefined,
  doc: Document,
): Promise<WidgetPayload> {
  const configuredUrl = apiBaseUrl ?? DEFAULT_API_BASE;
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

/**
 * Turns "M14 5TQ" or "Bristol" into a location through the score endpoint, so
 * partners need no second route. A full postcode can identify a household, so
 * only its first half is ever sent, and the job is never mentioned.
 */
export async function lookUpHome(
  input: string,
  apiBaseUrl: string | undefined,
  doc: Document,
): Promise<HomeLookup> {
  const text = input.replace(/\s+/g, " ").trim().slice(0, MAX_HOME_LENGTH);
  if (!text) {
    return { ok: false, reason: "Enter a postcode or a town." };
  }
  const postcode = text.match(FULL_POSTCODE_REGEX) ?? text.match(PART_POSTCODE_REGEX);
  const outcode = postcode?.[1].toUpperCase();
  if (outcode?.startsWith("BT")) {
    return { ok: false, reason: "Sorry, we don't cover Northern Ireland yet." };
  }

  const payload = await fetchScore({ locationName: outcode ?? text }, apiBaseUrl, doc);
  if (payload.place) {
    return { ok: true, home: payload.place };
  }
  if (payload.status === "error") {
    return { ok: false, reason: "We couldn't look that up just now. Please try again." };
  }
  return {
    ok: false,
    reason: `We couldn't find “${text}”. Try the first half of a postcode, like M14, or a nearby town.`,
  };
}
