import ukPlacesIndex from "../data/uk_places_index.json";

export type PlaceCandidate = {
  name: string;
  lat: number;
  lon: number;
  local_type: string;
  county_unitary?: string;
  region?: string;
  country?: string;
};

export type PlacesIndex = {
  meta: {
    source: string;
    buildDate: string;
    license: string;
    attribution: string;
  };
  places: Record<string, PlaceCandidate[]>;
};

export type ResolveResult =
  | {
      kind: "resolved";
      lat: number;
      lon: number;
      chosenName: string;
      /** The name as asked for: the index files Bridgend under "Pen-y-bont ar Ogwr". */
      displayName?: string;
      area?: string;
      why: string;
    }
  | {
      kind: "unresolved";
      why: string;
    };

// Everyday names that the index only lists under the full name.
const PLACE_ALIASES: Record<string, string[]> = {
  hull: ["kingston upon hull"],
  newcastle: ["newcastle upon tyne", "newcastle-under-lyme"],
  stoke: ["stoke-on-trent"],
};

const LOCAL_TYPE_RANK: Record<string, number> = {
  City: 0,
  Town: 1,
  "Other Settlement": 3,
  "Suburban Area": 4,
  Village: 5,
  Hamlet: 6,
};
// OS Open Names has no towns inside London: Croydon or Stratford are "Other Settlement"
// there, but still far likelier in a job ad than a same-named village elsewhere.
const LONDON_RANK = 2;
const UNKNOWN_TYPE_RANK = 7;

function normalizeKey(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.,;:]+$/g, "")
    .toLowerCase();
}

function fieldMatchesToken(field: string, token: string): boolean {
  if (!field || !token) {
    return false;
  }
  const normalizedField = normalizeKey(field);
  const normalizedToken = normalizeKey(token);
  return (
    normalizedField === normalizedToken ||
    normalizedField.includes(normalizedToken) ||
    normalizedToken.includes(normalizedField)
  );
}

function rankCandidate(candidate: PlaceCandidate): number {
  const rank = LOCAL_TYPE_RANK[candidate.local_type] ?? UNKNOWN_TYPE_RANK;
  return candidate.region === "London" ? Math.min(rank, LONDON_RANK) : rank;
}

/** Biggest kind of settlement wins; ties keep index order. */
function pickLargest(candidates: PlaceCandidate[]): PlaceCandidate {
  return candidates.reduce((best, candidate) =>
    rankCandidate(candidate) < rankCandidate(best) ? candidate : best,
  );
}

function formatArea(candidate: PlaceCandidate): string | undefined {
  // Welsh counties are listed as "Casnewydd - Newport"; keep the English half.
  const county = candidate.county_unitary?.split(" - ").pop()?.trim();
  return county || candidate.region || undefined;
}

function formatDisplayName(candidate: PlaceCandidate, key: string, tokens: string[]): string {
  const token = tokens.find((entry) => normalizeKey(entry) === key);
  if (!token || PLACE_ALIASES[key] || normalizeKey(candidate.name) === key) {
    return candidate.name;
  }
  return token.trim().replace(/(^|[\s-])\p{Ll}/gu, (letter) => letter.toUpperCase());
}

function selectCandidate(
  candidates: PlaceCandidate[],
  tokens: string[],
): { candidate: PlaceCandidate; why: string } | null {
  if (!candidates.length) {
    return null;
  }

  const secondaryTokens = tokens.slice(1).map(normalizeKey).filter(Boolean);
  if (secondaryTokens.length > 0) {
    for (const token of secondaryTokens) {
      const matched = candidates.filter(
        (candidate) =>
          fieldMatchesToken(candidate.county_unitary ?? "", token) ||
          fieldMatchesToken(candidate.region ?? "", token),
      );
      if (matched.length > 0) {
        return {
          candidate: pickLargest(matched),
          why: `Matched region or county with ${token}`,
        };
      }
    }
  }

  return { candidate: pickLargest(candidates), why: "Used the largest settlement by default" };
}

export function resolvePlaceFromLocationTokens(
  tokens: string[],
  index: PlacesIndex = ukPlacesIndex as PlacesIndex,
): ResolveResult {
  if (!tokens.length) {
    return { kind: "unresolved", why: "No location tokens provided" };
  }

  const primaryKey = normalizeKey(tokens[0]);
  const fallbackKey = normalizeKey(tokens[tokens.length - 1]);
  const keysToTry = [primaryKey];

  if (fallbackKey && fallbackKey !== primaryKey) {
    keysToTry.push(fallbackKey);
  }

  const allowLondonFallback =
    primaryKey.endsWith(" london") || fallbackKey === "london";
  if (allowLondonFallback && !keysToTry.includes("london")) {
    keysToTry.push("london");
  }

  for (const key of keysToTry) {
    const candidates = [
      ...(PLACE_ALIASES[key] ?? []).flatMap((alias) => index.places[alias] ?? []),
      ...(index.places[key] ?? []),
    ];
    if (candidates.length === 0) {
      continue;
    }

    const selected = selectCandidate(candidates, tokens);
    if (!selected) {
      continue;
    }

    return {
      kind: "resolved",
      lat: selected.candidate.lat,
      lon: selected.candidate.lon,
      chosenName: selected.candidate.name,
      displayName: formatDisplayName(selected.candidate, key, tokens),
      area: formatArea(selected.candidate),
      why: `Resolved ${key}. ${selected.why}`,
    };
  }

  return { kind: "unresolved", why: "No matching place candidates" };
}
