import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { gunzipSync } from "node:zlib";

// Builds the two server-side travel snapshots used by the widget API.
//
//   node scripts/build_travel_data.mjs --postcodes <uk-address.json.gz> --stations <stations.json>
//
// --postcodes: data/uk-address.json.gz from the npm package `uk-address-lookup`
//              (ONS Postcode Directory, Open Government Licence v3.0)
// --stations:  stations.json from the npm package `uk-railway-stations` (ODbL 1.0)
const OUTCODES_PATH = resolve("server", "data", "travel", "outcodes.json");
const STATIONS_PATH = resolve("server", "data", "travel", "stations.json");
const MIN_OUTCODES = 2_500;
const MIN_STATIONS = 2_300;

function readArg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

function round(value) {
  return Number(value.toFixed(4));
}

function isInGreatBritain(lat, lon) {
  return lat > 49 && lat < 61.5 && lon > -9 && lon < 2.5;
}

function formatRows(rows) {
  return `{\n${rows.map(([key, value]) => `    ${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(",\n")}\n  }`;
}

async function writeSnapshot(path, meta, field, body) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(
    path,
    `{\n  "meta": ${JSON.stringify(meta, null, 2).replace(/\n/g, "\n  ")},\n  "${field}": ${body}\n}\n`,
  );
}

function average(points) {
  const total = points.reduce(([lat, lon], point) => [lat + point[0], lon + point[1]], [0, 0]);
  return [round(total[0] / points.length), round(total[1] / points.length)];
}

async function buildOutcodes(input) {
  const source = JSON.parse(gunzipSync(await readFile(input)).toString("utf-8"));
  const byOutcode = new Map();
  for (const [postcode, lat, lon] of source.postcodes) {
    // Northern Ireland postcodes need a separate licence for commercial use.
    if (postcode.startsWith("BT") || !isInGreatBritain(lat, lon)) {
      continue;
    }
    const outcode = postcode.split(" ")[0];
    const points = byOutcode.get(outcode) ?? [];
    points.push([lat, lon]);
    byOutcode.set(outcode, points);
  }

  // Job ads say "EC1" or "W1", but only EC1A, W1T and so on are real districts.
  const parents = new Map();
  for (const [outcode, points] of byOutcode) {
    const parent = outcode.replace(/[A-Z]$/, "");
    if (parent !== outcode && !byOutcode.has(parent)) {
      parents.set(parent, [...(parents.get(parent) ?? []), ...points]);
    }
  }

  const rows = [...byOutcode, ...parents]
    .map(([outcode, points]) => [outcode, average(points)])
    .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
  if (rows.length < MIN_OUTCODES) {
    throw new Error(`Expected at least ${MIN_OUTCODES} postcode districts, got ${rows.length}`);
  }
  await writeSnapshot(
    OUTCODES_PATH,
    {
      source: "ONS Postcode Directory, February 2026, via npm uk-address-lookup 0.1.0",
      license: "Open Government Licence v3.0",
      attribution:
        "Contains OS data © Crown copyright and database right 2026. Contains Royal Mail data © Royal Mail copyright and database right 2026. Source: Office for National Statistics.",
      note: "Average position of the live postcodes in each district: [lat, lon].",
    },
    "outcodes",
    formatRows(rows),
  );
  console.log(`outcodes: ${rows.length}`);
}

async function buildStations(input) {
  const source = JSON.parse(await readFile(input, "utf-8"));
  const rows = source
    .filter(
      (station) =>
        typeof station.stationName === "string" && isInGreatBritain(station.lat, station.long),
    )
    .map((station) => [station.crsCode, [station.stationName, round(station.lat), round(station.long)]])
    .sort(([a], [b]) => a.localeCompare(b));
  if (rows.length < MIN_STATIONS) {
    throw new Error(`Expected at least ${MIN_STATIONS} stations, got ${rows.length}`);
  }
  await writeSnapshot(
    STATIONS_PATH,
    {
      source: "uk-railway-stations 1.13.0 (David Wheatley), derived from Trainline EU stations",
      source_url: "https://github.com/davwheat/uk-railway-stations",
      license: "Open Database License (ODbL) 1.0",
      note: "National Rail stations in Great Britain by CRS code: [name, lat, lon]. This file is a derived database and stays under the ODbL.",
    },
    "stations",
    formatRows(rows),
  );
  console.log(`stations: ${rows.length}`);
}

const postcodes = readArg("postcodes");
const stations = readArg("stations");
if (!postcodes && !stations) {
  console.error(
    "Usage: node scripts/build_travel_data.mjs --postcodes <uk-address.json.gz> --stations <stations.json>",
  );
  process.exit(1);
}
if (postcodes) {
  await buildOutcodes(resolve(postcodes));
}
if (stations) {
  await buildStations(resolve(stations));
}
