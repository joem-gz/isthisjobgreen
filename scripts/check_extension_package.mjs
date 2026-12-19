import { access, readdir, readFile, stat } from "node:fs/promises";
import { dirname, posix, relative, resolve, sep } from "node:path";

// Usage: node scripts/check_extension_package.mjs [packageDir]
// Verifies the unpacked extension in `dist/` (or packageDir) is release-ready:
// every file the manifest and its pages reference exists, nothing else is
// packaged (no sourcemaps, stale bundles or widget output), and the total
// size stays within budget.

const distDir = resolve(process.argv[2] ?? "dist");
const TOTAL_BUDGET_BYTES = 8_500_000;

// Top-level entries in the package dir that belong to other builds and are not
// part of the extension package (`npm run build:widget` writes dist/widget/).
const EXCLUDED_ENTRIES = new Set(["widget"]);

// Extension pages opened via chrome.runtime.getURL (not referenced by the
// manifest), plus the standalone copy of the help page served at /help.
const PAGE_ALLOWLIST = ["pages/search/search.html", "pages/help/help.html", "help/index.html"];

function toPackagePath(file) {
  return relative(distDir, file).split(sep).join(posix.sep);
}

function isExternalRef(ref) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref);
}

async function listFiles(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const fullPath = resolve(dir, entry.name);
    if (dir === distDir && EXCLUDED_ENTRIES.has(entry.name)) {
      continue;
    }
    if (entry.isDirectory()) {
      files.push(...(await listFiles(fullPath)));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

function manifestRefs(manifest) {
  const refs = [
    manifest.background?.service_worker,
    manifest.action?.default_popup,
    manifest.options_page,
    manifest.options_ui?.page,
    manifest.side_panel?.default_path,
  ];
  for (const contentScript of manifest.content_scripts ?? []) {
    refs.push(...(contentScript.js ?? []), ...(contentScript.css ?? []));
  }
  for (const icons of [manifest.icons, manifest.action?.default_icon]) {
    if (typeof icons === "string") {
      refs.push(icons);
    } else if (icons) {
      refs.push(...Object.values(icons));
    }
  }
  for (const resource of manifest.web_accessible_resources ?? []) {
    refs.push(...(resource.resources ?? []));
  }
  return refs;
}

function htmlRefs(html) {
  const refs = [];
  for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
    const ref = match[1].split(/[?#]/)[0];
    if (ref && !isExternalRef(match[1])) {
      refs.push(ref);
    }
  }
  return refs;
}

async function check() {
  const errors = [];
  const manifest = JSON.parse(await readFile(resolve(distDir, "manifest.json"), "utf8"));

  if (!manifest.background?.service_worker || !manifest.action?.default_popup) {
    errors.push("Extension manifest is missing a required packaged path");
  }

  const expected = new Set(["manifest.json"]);
  const pending = [...manifestRefs(manifest), ...PAGE_ALLOWLIST].filter(
    (ref) => typeof ref === "string" && ref,
  );

  while (pending.length > 0) {
    const ref = posix.normalize(pending.shift().replace(/^\/+/, ""));
    if (expected.has(ref)) {
      continue;
    }
    expected.add(ref);
    const fullPath = resolve(distDir, ref);
    try {
      await access(fullPath);
    } catch {
      errors.push(`Missing referenced file: ${ref}`);
      continue;
    }
    if (ref.endsWith(".html")) {
      const pageDir = dirname(fullPath);
      for (const htmlRef of htmlRefs(await readFile(fullPath, "utf8"))) {
        pending.push(toPackagePath(resolve(pageDir, htmlRef)));
      }
    }
  }

  const files = await listFiles(distDir);
  let totalBytes = 0;
  for (const file of files) {
    const packagePath = toPackagePath(file);
    totalBytes += (await stat(file)).size;
    if (packagePath.endsWith(".map")) {
      errors.push(
        `Sourcemap in package: ${packagePath} (rebuild with \`npm run build\` without SOURCEMAP=1)`,
      );
    } else if (!expected.has(packagePath)) {
      errors.push(`Unexpected file in package: ${packagePath}`);
    }
  }

  if (totalBytes > TOTAL_BUDGET_BYTES) {
    errors.push(`Package is ${totalBytes} bytes, exceeding its ${TOTAL_BUDGET_BYTES}-byte budget`);
  }

  if (errors.length > 0) {
    throw new Error(`Extension package check failed:\n- ${errors.join("\n- ")}`);
  }

  console.log(
    `Verified extension package: ${files.length} files, ${totalBytes} bytes ` +
      `(budget ${TOTAL_BUDGET_BYTES}).`,
  );
}

check().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
