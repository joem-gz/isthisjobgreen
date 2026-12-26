import { copyFile, mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import esbuild from "esbuild";

// Built separately from the extension so `dist/` stays a clean extension package.
const outdir = process.env.WIDGET_OUTDIR ?? "dist/widget";
const resolvedOutdir = resolve(outdir);
const LOCATION_INDEX = "src/data/uk_places_index.json";
// The widget is embedded on partner pages; place resolution happens server-side.
const WIDGET_JS_BUDGET_BYTES = 100_000;
const packageJson = JSON.parse(
  await readFile(resolve("package.json"), "utf-8"),
);
const version = typeof packageJson.version === "string" ? packageJson.version : "0.0.0";
const versionSuffix = version.replace(/[^0-9A-Za-z.-]/g, "-");

function verifyWidgetBundle(result) {
  const bundledIndex = Object.keys(result.metafile.inputs).some((input) =>
    input.endsWith(LOCATION_INDEX),
  );
  if (bundledIndex) {
    throw new Error(
      `widget.js unexpectedly contains ${LOCATION_INDEX}; resolve locations on the server instead`,
    );
  }
  const entry = Object.entries(result.metafile.outputs).find(([path]) =>
    path.endsWith("widget.js"),
  );
  if (!entry) {
    throw new Error("Widget build did not produce widget.js");
  }
  const bytes = entry[1].bytes;
  if (bytes > WIDGET_JS_BUDGET_BYTES) {
    throw new Error(
      `widget.js is ${bytes} bytes, exceeding its ${WIDGET_JS_BUDGET_BYTES}-byte budget`,
    );
  }
  console.log(`widget: ${bytes} bytes; location index: no`);
}

async function build() {
  await mkdir(resolvedOutdir, { recursive: true });

  const result = await esbuild.build({
    entryPoints: ["widget/src/index.ts"],
    outdir: resolvedOutdir,
    entryNames: "widget",
    bundle: true,
    format: "iife",
    globalName: "CarbonRankWidget",
    platform: "browser",
    minify: true,
    sourcemap: true,
    metafile: true,
    loader: {
      ".css": "css",
    },
  });

  verifyWidgetBundle(result);

  await copyFile(
    resolve(resolvedOutdir, "widget.js"),
    resolve(resolvedOutdir, `widget-${versionSuffix}.js`),
  );
  await copyFile(
    resolve(resolvedOutdir, "widget.css"),
    resolve(resolvedOutdir, `widget-${versionSuffix}.css`),
  );
}

build().catch((error) => {
  console.error(error);
  process.exit(1);
});
