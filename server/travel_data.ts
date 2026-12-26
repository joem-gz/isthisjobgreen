import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { haversineDistanceKm } from "../src/scoring/haversine";
import { extractPostcode } from "../src/scoring/postcode";

export type OutcodeIndex = Record<string, [lat: number, lon: number]>;
export type StationIndex = Record<string, [name: string, lat: number, lon: number]>;

export type TravelData = {
  outcodes: OutcodeIndex;
  stations: StationIndex;
};

export type NearestStation = { name: string; km: number };

const EMPTY_TRAVEL_DATA: TravelData = { outcodes: {}, stations: {} };
// Beyond this a station is no use for a regular commute.
const MAX_STATION_KM = 15;
const OUTCODE_REGEX = /^[A-Z]{1,2}\d[A-Z\d]?$/;

let cachedTravelData: TravelData | undefined;

function loadSnapshot<T>(fileName: string, field: string): T {
  const candidates = [
    resolve(process.cwd(), "server", "data", "travel", fileName),
    resolve(process.cwd(), "data", "travel", fileName),
  ];
  let lastError: unknown;
  for (const path of candidates) {
    try {
      return (JSON.parse(readFileSync(path, "utf-8")) as Record<string, T>)[field];
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** Missing snapshots only switch off postcodes and stations; scoring still works. */
export function loadTravelData(): TravelData {
  if (cachedTravelData) {
    return cachedTravelData;
  }
  try {
    cachedTravelData = {
      outcodes: loadSnapshot<OutcodeIndex>("outcodes.json", "outcodes"),
      stations: loadSnapshot<StationIndex>("stations.json", "stations"),
    };
  } catch (error) {
    console.warn("[TravelData] Unable to load snapshots", error);
    cachedTravelData = EMPTY_TRAVEL_DATA;
  }
  return cachedTravelData;
}

/** Finds a postcode district in "M14", "M14 5TQ" or "Manchester, M14". */
export function resolveOutcode(
  locationName: string,
  outcodes: OutcodeIndex,
): { outcode: string; lat: number; lon: number } | null {
  const fullPostcode = extractPostcode(locationName);
  const candidates = fullPostcode
    ? [fullPostcode.split(" ")[0]]
    : locationName.split(",").map((token) => token.trim().toUpperCase());
  for (const outcode of candidates) {
    if (OUTCODE_REGEX.test(outcode) && Object.hasOwn(outcodes, outcode)) {
      const [lat, lon] = outcodes[outcode];
      return { outcode, lat, lon };
    }
  }
  return null;
}

/** Lets "Canary Wharf" resolve: a station and a well-known workplace, but not an OS place. */
export function resolveStationByName(
  tokens: string[],
  stations: StationIndex,
): { name: string; lat: number; lon: number } | null {
  const wanted = tokens[0]?.trim().toLowerCase();
  if (!wanted) {
    return null;
  }
  const match = Object.values(stations).find(([name]) => name.toLowerCase() === wanted);
  return match ? { name: match[0], lat: match[1], lon: match[2] } : null;
}

export function findNearestStation(
  lat: number,
  lon: number,
  stations: StationIndex,
): NearestStation | null {
  let best: NearestStation | null = null;
  for (const [name, stationLat, stationLon] of Object.values(stations)) {
    const km = haversineDistanceKm({ lat, lng: lon }, { lat: stationLat, lng: stationLon });
    if (km <= MAX_STATION_KM && (!best || km < best.km)) {
      best = { name, km };
    }
  }
  return best && { name: best.name, km: Number(best.km.toFixed(1)) };
}
