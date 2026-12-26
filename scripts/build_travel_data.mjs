import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { parse } from "csv-parse/sync";
import proj4 from "proj4";

// Builds the two server-side travel snapshots used by the widget API.
//
//   node scripts/build_travel_data.mjs --postcodes <uk-address.json.gz> --stations <naptan-rail.csv>
//
// --postcodes: data/uk-address.json.gz from the npm package `uk-address-lookup`
//              (ONS Postcode Directory, Open Government Licence v3.0)
// --stations:  https://naptan.api.dft.gov.uk/v1/access-nodes?dataFormat=csv&atcoAreaCodes=910
//              (NaPTAN, Department for Transport, Open Government Licence v3.0)
const OUTCODES_PATH = resolve("server", "data", "travel", "outcodes.json");
const STATIONS_PATH = resolve("server", "data", "travel", "stations.json");
const MIN_OUTCODES = 2_500;
const MIN_STATIONS = 2_300;
const SAME_STATION_KM = 1;

proj4.defs(
  "EPSG:27700",
  "+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.06,0.15,0.247,0.842,-20.489 +units=m +no_defs",
);

// Marked active in NaPTAN, but no use for getting to work: heritage lines, closed
// stations, and bus and ferry stops listed under rail.
const NOT_FOR_COMMUTING = new Set([
  "Alston",
  "Bishop's Lydeard",
  "British Steel Redcar",
  "Corfe Castle",
  "Frosterley",
  "IBM (Greenock)",
  "Kirkhaugh",
  "Lintley",
  "Newcastle Airport Metro Station",
  "Norton Bridge",
  "Porthmadog Harbour Ffestiniog Railway Station",
  "Sampford Courtenay",
  "Slaggyford",
  "Southease - Piddinghoe Road",
  "Southsea Hoverport",
  "Stanhope",
  "Tan-y-Bwlch Ffestiniog Railway Station",
  "Wolsingham",
]);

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

function readStation(record) {
  let lat = Number(record.Latitude);
  let lon = Number(record.Longitude);
  if (!lat || !lon) {
    // Newer Elizabeth line stations only have grid references.
    [lon, lat] = proj4("EPSG:27700", "EPSG:4326", [
      Number(record.Easting),
      Number(record.Northing),
    ]);
  }
  const name = record.CommonName.replace(/\s*\(?Rail Station\)?$/i, "")
    .replace(/\s+(?:High Level|Low Level|Loop Line|LL)$/, "")
    .trim();
  return { code: record.ATCOCode.replace(/^9100/, ""), name, lat, lon };
}

async function buildStations(input) {
  const records = parse(await readFile(input), { columns: true, bom: true });
  const byName = new Map();
  for (const record of records) {
    if (record.StopType !== "RLY" || record.Status !== "active") {
      continue;
    }
    const station = readStation(record);
    if (NOT_FOR_COMMUTING.has(station.name) || !isInGreatBritain(station.lat, station.lon)) {
      continue;
    }
    // Big stations have an entry for each group of platforms. One is enough.
    const known = byName.get(station.name) ?? [];
    const isRepeat = known.some(
      (other) =>
        Math.hypot(other.lat - station.lat, (other.lon - station.lon) * 0.6) * 111 <
        SAME_STATION_KM,
    );
    if (!isRepeat) {
      byName.set(station.name, [...known, station]);
    }
  }

  const rows = [...byName.values()]
    .flat()
    .map(({ code, name, lat, lon }) => [code, [name, round(lat), round(lon)]])
    .sort(([a], [b]) => a.localeCompare(b));
  if (rows.length < MIN_STATIONS) {
    throw new Error(`Expected at least ${MIN_STATIONS} stations, got ${rows.length}`);
  }
  await writeSnapshot(
    STATIONS_PATH,
    {
      source: "NaPTAN rail stations, Department for Transport, December 2026",
      source_url: "https://www.gov.uk/government/publications/national-public-transport-access-node-schema",
      license: "Open Government Licence v3.0",
      attribution: "Contains public sector information licensed under the Open Government Licence v3.0.",
      note: "Working rail stations in Great Britain by TIPLOC code: [name, lat, lon]. Heritage lines and closed stations are left out.",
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
    "Usage: node scripts/build_travel_data.mjs --postcodes <uk-address.json.gz> --stations <naptan-rail.csv>",
  );
  process.exit(1);
}
if (postcodes) {
  await buildOutcodes(resolve(postcodes));
}
if (stations) {
  await buildStations(resolve(stations));
}
