import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import yauzl from "yauzl";

const INPUT_PATH = resolve("server", "data", "ons", "04atmosphericemissionsghgintensity.xlsx");
const OUTPUT_PATH = resolve("server", "data", "ons", "ons_intensity_map.json");

const SHEET_NAME = "GHG intensity";

// Table 1b layout in this ONS file:
const TABLE_TITLE_CELL = "Y7";
const HEADER_ROW_CODE = 9;  // row with SIC(07) group labels (e.g. 10.1, 10.2-3, 33 (not ...))
const HEADER_ROW_NAME = 10; // row with industry names
const FIRST_DATA_ROW = 11;  // row where years start (1990...)
const TABLE_START_COL = "Y"; // column where "SIC(07) group" label + years live

function parseIntensity(value) {
  const parsed = Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function quantile(sortedValues, q) {
  if (sortedValues.length === 0) return 0;
  const position = (sortedValues.length - 1) * q;
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.min(sortedValues.length - 1, lowerIndex + 1);
  const weight = position - lowerIndex;
  const lower = sortedValues[lowerIndex];
  const upper = sortedValues[upperIndex];
  return lower + (upper - lower) * weight;
}

// 0-based column index from letters ("A" => 0, "Y" => 24, "AA" => 26).
function colIndex(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function colLetters(col0Based) {
  let n = col0Based + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function cellAddr(row1Based, col0Based) {
  return `${colLetters(col0Based)}${row1Based}`;
}

// --- Minimal read-only XLSX access -------------------------------------------
// The workbook is a checked-in ONS file; we only need cell values from one
// sheet, so read the OOXML parts directly rather than depending on a full
// spreadsheet library. Supports shared strings, inline strings, formula string
// results, numbers and booleans (the cell types SpreadsheetML defines).

function readZipEntries(path, wanted) {
  return new Promise((resolveRead, rejectRead) => {
    yauzl.open(path, { lazyEntries: true }, (openError, zip) => {
      if (openError || !zip) {
        rejectRead(openError ?? new Error(`Unable to open ${path}`));
        return;
      }
      const found = new Map();
      zip.on("error", rejectRead);
      zip.on("end", () => resolveRead(found));
      zip.on("entry", (entry) => {
        if (!wanted(entry.fileName)) {
          zip.readEntry();
          return;
        }
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            rejectRead(streamError ?? new Error(`Unable to read ${entry.fileName}`));
            return;
          }
          const chunks = [];
          stream.on("data", (chunk) => chunks.push(chunk));
          stream.on("error", rejectRead);
          stream.on("end", () => {
            found.set(entry.fileName, Buffer.concat(chunks).toString("utf8"));
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

function decodeXml(text) {
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (_, ent) => {
      if (ent[0] === "#") {
        const code = ent[1] === "x" || ent[1] === "X" ? Number.parseInt(ent.slice(2), 16) : Number(ent.slice(1));
        return String.fromCodePoint(code);
      }
      return { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[ent.toLowerCase()];
    })
    .replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decodeXml(m[1]) : undefined;
}

// Text of a string item (<si> or <is>): concatenated <t> runs, excluding phonetic (<rPh>) runs.
function stringItemText(xml) {
  const withoutPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let out = "";
  for (const m of withoutPhonetic.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += decodeXml(m[1]);
  return out;
}

function resolvePartPath(target) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = `xl/${target}`.split("/");
  const stack = [];
  for (const part of parts) {
    if (part === "..") stack.pop();
    else if (part !== ".") stack.push(part);
  }
  return stack.join("/");
}

function parseSheetCells(sheetXml, sharedStrings) {
  const cells = {};
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  for (const m of sheetXml.matchAll(cellRe)) {
    const tag = m[1];
    const body = m[2];
    if (body === undefined) continue; // styled but empty cell
    const ref = attr(tag, "r");
    if (!ref) continue;
    const type = attr(tag, "t") ?? "n";

    if (type === "inlineStr") {
      const is = body.match(/<is>([\s\S]*?)<\/is>/);
      if (is) cells[ref] = { v: stringItemText(is[1]) };
      continue;
    }

    const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
    if (!vMatch) continue;
    const raw = decodeXml(vMatch[1]);

    if (type === "s") cells[ref] = { v: sharedStrings[Number(raw)] ?? "" };
    else if (type === "str" || type === "e") cells[ref] = { v: raw };
    else if (type === "b") cells[ref] = { v: raw === "1" };
    else cells[ref] = { v: Number(raw) };
  }
  return cells;
}

async function readSheet(path, sheetName) {
  const parts = await readZipEntries(
    path,
    (name) =>
      name === "xl/workbook.xml" ||
      name === "xl/_rels/workbook.xml.rels" ||
      name === "xl/sharedStrings.xml" ||
      name.startsWith("xl/worksheets/sheet"),
  );
  const workbookXml = parts.get("xl/workbook.xml");
  const relsXml = parts.get("xl/_rels/workbook.xml.rels");
  if (!workbookXml || !relsXml) throw new Error(`${path} is not a valid XLSX workbook`);

  const sheetTag = [...workbookXml.matchAll(/<sheet\b[^>]*>/g)]
    .map((m) => m[0])
    .find((tag) => attr(tag, "name") === sheetName);
  if (!sheetTag) return undefined;
  const relId = attr(sheetTag, "r:id");
  const relTag = [...relsXml.matchAll(/<Relationship\b[^>]*>/g)]
    .map((m) => m[0])
    .find((tag) => attr(tag, "Id") === relId);
  const target = relTag && attr(relTag, "Target");
  const sheetXml = target && parts.get(resolvePartPath(target));
  if (!sheetXml) throw new Error(`Unable to locate worksheet part for sheet "${sheetName}"`);

  const sstXml = parts.get("xl/sharedStrings.xml") ?? "";
  const sharedStrings = [...sstXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => stringItemText(m[1]));

  return parseSheetCells(sheetXml, sharedStrings);
}
// -----------------------------------------------------------------------------

function getCell(ws, a1) {
  return ws[a1];
}

function getCellValue(ws, a1) {
  const cell = getCell(ws, a1);
  return cell ? cell.v : undefined;
}

// Numeric labels such as 10.1 / 11.07 are stored as numbers with the General
// format, so String(value) gives the same text Excel displays.
function getCellText(ws, a1) {
  const cell = getCell(ws, a1);
  if (!cell) return "";
  return String(cell.v ?? "").trim();
}

function findLatestYearRow(ws, yearCol0) {
  let lastYear = null;
  let lastRow = null;

  // Years are contiguous from 1990 onward; scan a safe window.
  for (let r = FIRST_DATA_ROW; r < FIRST_DATA_ROW + 300; r++) {
    const v = getCellValue(ws, cellAddr(r, yearCol0));
    if (typeof v === "number" && v >= 1990 && v <= 2100) {
      lastYear = v;
      lastRow = r;
      continue;
    }
    if (lastRow && (v === null || v === undefined || v === "")) break;
  }

  if (!lastRow) {
    throw new Error("Could not locate year rows in Table 1b (expected years in column Y).");
  }
  return { year: lastYear, row: lastRow };
}

/**
 * Expand combined SIC labels into lookup keys:
 * - Group keys: 3-digit string derived from "DD.x..." => DD + first digit after dot (e.g. 10.1 => 101, 11.07 => 110)
 * - Division keys: 2-digit string for plain integers (e.g. 1 => 01, 33 => 33)
 *
 * Handles patterns:
 *  - 10.2-3
 *  - 11.01-6 &12
 *  - 20.11+20.13+20.15
 *  - 23.1-4 & 23.7-9
 *  - 30.2+4+9
 *  - 33 (not 33.15-16)  -> treated as division "33"
 */
function expandSicLabel(raw) {
  const original = String(raw ?? "").trim();
  if (!original) return [];

  let s = original.replace(/\s+/g, "");
  if (/^Total/i.test(s)) return [];

  // strip parenthetical notes: "33(not33.15-16)" => "33"
  s = s.replace(/\(.*\)/g, "");

  const tokens = [];
  const segments = s.split("&");

  for (const seg of segments) {
    if (!seg) continue;

    const plusParts = seg.split("+");
    let currentDiv = null;

    for (let part of plusParts) {
      if (!part) continue;

      // shorthand like "30.2+4+9"
      if (currentDiv && /^\d+$/.test(part) && !part.includes(".")) {
        part = `${currentDiv}.${part}`;
      }

      const mDiv = part.match(/^(\d+)\./);
      if (mDiv) currentDiv = mDiv[1];

      // ranges like "23.1-4" or "11.01-6"
      const mRange = part.match(/^(\d+)\.(\d+)-(\d+)$/);
      if (mRange) {
        const div = mRange[1];
        const start = mRange[2];
        let end = mRange[3];

        const width = start.length;
        end = end.padStart(width, "0");

        const startN = Number.parseInt(start, 10);
        const endN = Number.parseInt(end, 10);

        for (let n = startN; n <= endN; n++) {
          tokens.push(`${div}.${String(n).padStart(width, "0")}`);
        }
      } else {
        tokens.push(part);
      }
    }
  }

  const keys = [];
  const pushUnique = (k) => {
    if (k && !keys.includes(k)) keys.push(k);
  };

  for (const t of tokens) {
    if (!t) continue;

    if (t.includes(".")) {
      const [divRaw, restRaw] = t.split(".", 2);
      const div = divRaw.padStart(2, "0");
      const restDigits = restRaw.replace(/\D/g, "");
      const first = restDigits[0];
      if (first) pushUnique(`${div}${first}`); // 3-digit group key
      continue;
    }

    const digits = t.replace(/\D/g, "");
    if (!digits) continue;
    if (digits.length === 1) pushUnique(digits.padStart(2, "0"));
    else pushUnique(digits.slice(0, 2)); // 2-digit division key
  }

  return keys;
}

async function build() {
  const ws = await readSheet(INPUT_PATH, SHEET_NAME);
  if (!ws) throw new Error(`Missing sheet "${SHEET_NAME}" in ${INPUT_PATH}`);

  const title = getCellText(ws, TABLE_TITLE_CELL);
  if (!title.includes("Table 1b")) {
    console.warn(`Warning: expected Table 1b title at ${TABLE_TITLE_CELL}, got: ${title}`);
  }

  const startCol0 = colIndex(TABLE_START_COL);   // Y
  const firstDataCol0 = startCol0 + 1;           // Z
  const { year, row: yearRow } = findLatestYearRow(ws, startCol0);

  const exact = {};        // 3-digit group keys (e.g. "101")
  const groups = {};       // 2-digit division keys (e.g. "01")
  const descriptions = {}; // best-effort descriptions for keys
  const intensities = [];
  const collisions = {};   // key -> [{prev,next,from}...]

  for (let c0 = firstDataCol0; ; c0++) {
    const codeText = getCellText(ws, cellAddr(HEADER_ROW_CODE, c0));
    if (!codeText) break;
    if (/^Total/i.test(codeText)) break;

    const desc = getCellText(ws, cellAddr(HEADER_ROW_NAME, c0));
    const intensity = parseIntensity(getCellValue(ws, cellAddr(yearRow, c0)));
    if (intensity === null) continue;

    intensities.push(intensity);

    const keys = expandSicLabel(codeText);
    for (const k of keys) {
      const target = k.length === 2 ? groups : exact;

      if (target[k] === undefined) {
        target[k] = intensity;
      } else if (target[k] !== intensity) {
        (collisions[k] ??= []).push({ prev: target[k], next: intensity, from: codeText });
        target[k] = Math.max(target[k], intensity); // deterministic + conservative
      }

      if (desc && !descriptions[k]) descriptions[k] = desc;
    }
  }

  const sorted = intensities.slice().sort((a, b) => a - b);
  const bandThresholds = {
    low: Number(quantile(sorted, 0.33).toFixed(3)),
    high: Number(quantile(sorted, 0.66).toFixed(3)),
  };

  const payload = {
    meta: {
      source: "ONS Environmental Accounts – Atmospheric emissions: GHG emissions intensity (Table 1b)",
      source_file: "04atmosphericemissionsghgintensity.xlsx",
      sheet: SHEET_NAME,
      table_anchor: TABLE_TITLE_CELL,
      year,
      generated_at: new Date().toISOString(),
      band_thresholds: bandThresholds,
      collision_policy: "max",
      collision_count: Object.keys(collisions).length,
    },
    exact,
    groups,
    descriptions,
    ...(Object.keys(collisions).length ? { collisions } : {}),
  };

  await mkdir(dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`Wrote ${OUTPUT_PATH}`);
}

build().catch((error) => {
  console.error(error);
  process.exit(1);
});
