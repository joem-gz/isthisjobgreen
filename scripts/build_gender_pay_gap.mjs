import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parse } from "csv-parse/sync";

// Builds the gender pay gap snapshot used by the widget API.
//
//   node scripts/build_gender_pay_gap.mjs --input <2025.csv> --year 2025
//
// --input: https://gender-pay-gap.service.gov.uk/viewing/download-data/2025
//          (Government Equalities Office, Open Government Licence v3.0)
// --year:  the year the reports cover from, so 2025 means 2025-26
//
// Only the figures we show are kept. The source file also names people.
const OUTPUT_PATH = resolve("server", "data", "gender_pay_gap", "employers.json");
const MIN_EMPLOYERS = 9_000;
/** Bigger gaps than this are nearly always a mistake in the return. */
const MAX_PLAUSIBLE_GAP = 60;
const SIZES = [
  "Less than 250",
  "250 to 499",
  "500 to 999",
  "1,000 to 4,999",
  "5,000 to 19,999",
  "20,000 or more",
];
const KEEP_UPPERCASE = new Set(["UK", "GB", "EU", "USA", "NHS", "LLP", "AXA", "BAE", "EDF", "EY", "IBM", "ITV", "E.ON", "AO", "AA", "ISS", "IKEA", "ASDA", "ASOS", "II", "III", "IT"]);
const REPLACEMENTS = { PLC: "plc", LTD: "Ltd", "LTD.": "Ltd", ST: "St", "ST.": "St.", DR: "Dr", MR: "Mr" };
const KEEP_LOWERCASE = new Set(["and", "of", "the", "for", "in", "on", "at", "to", "by"]);

function readArg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

/** "TESCO STORES LIMITED" is how it was filed, not how anyone writes it. */
function tidyName(value) {
  const name = value.replace(/\s+/g, " ").trim();
  if (name !== name.toUpperCase()) {
    return name;
  }
  return name
    .split(" ")
    .map((word, index) => {
      const lower = word.toLowerCase();
      const bare = word.replace(/[^A-Z0-9.&]/g, "");
      if (Object.hasOwn(REPLACEMENTS, bare)) {
        return REPLACEMENTS[bare];
      }
      if (index > 0 && KEEP_LOWERCASE.has(lower)) {
        return lower;
      }
      if (KEEP_UPPERCASE.has(bare) || !/[AEIOUY]/.test(bare) || /[\d.&]/.test(bare)) {
        return word;
      }
      return lower.replace(/(^|[-(/'])([a-z])/g, (match, before, letter, offset) =>
        before === "'" && offset > 1 ? match : before + letter.toUpperCase(),
      );
    })
    .join(" ");
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const input = readArg("input");
const year = Number(readArg("year"));
if (!input || !Number.isInteger(year)) {
  console.error("Usage: node scripts/build_gender_pay_gap.mjs --input <year.csv> --year <year>");
  process.exit(1);
}

const records = parse(await readFile(resolve(input)), { columns: true, bom: true });
const employers = records
  .map((record) => [
    tidyName(record.CurrentName || record.EmployerName),
    record.DiffMedianHourlyPercent === "" ? NaN : Number(record.DiffMedianHourlyPercent),
    SIZES.indexOf(record.EmployerSize),
  ])
  .filter(([name, gap]) => name && Number.isFinite(gap) && Math.abs(gap) <= MAX_PLAUSIBLE_GAP)
  .sort(([a], [b]) => a.localeCompare(b, "en"));
if (employers.length < MIN_EMPLOYERS) {
  throw new Error(`Expected at least ${MIN_EMPLOYERS} employers, got ${employers.length}`);
}

const meta = {
  source: "Gender pay gap service, UK government",
  source_url: `https://gender-pay-gap.service.gov.uk/viewing/download-data/${year}`,
  license: "Open Government Licence v3.0",
  attribution: "Contains public sector information licensed under the Open Government Licence v3.0.",
  report_year: `${year}-${String(year + 1).slice(2)}`,
  typical_gap: Number(median(employers.map(([, gap]) => gap)).toFixed(1)),
  sizes: SIZES,
  note: "[employer, median hourly pay gap in percent, index into sizes]. A positive gap means women earn less. Gaps over 60% either way are left out as likely mistakes.",
};
await mkdir(dirname(OUTPUT_PATH), { recursive: true });
await writeFile(
  OUTPUT_PATH,
  `{\n  "meta": ${JSON.stringify(meta, null, 2).replace(/\n/g, "\n  ")},\n  "employers": [\n${employers.map((row) => `    ${JSON.stringify(row)}`).join(",\n")}\n  ]\n}\n`,
);
console.log(`employers: ${employers.length} of ${records.length}, typical gap ${meta.typical_gap}%`);
