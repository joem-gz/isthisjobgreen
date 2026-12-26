import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const script = resolve("scripts/check_extension_package.mjs");
const tempDirs: string[] = [];

function writeFiles(dir: string, files: Record<string, string>) {
  for (const [path, contents] of Object.entries(files)) {
    const fullPath = join(dir, path);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, contents);
  }
}

function makePackage(extraFiles: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "ext-package-"));
  tempDirs.push(dir);
  writeFiles(dir, {
    "manifest.json": JSON.stringify({
      background: { service_worker: "service_worker.js" },
      action: { default_popup: "popup/popup.html" },
      content_scripts: [{ js: ["content_script.js"] }],
    }),
    "service_worker.js": "",
    "content_script.js": "",
    "popup/popup.html":
      '<link href="popup.css"><a href="#">x</a><a href="https://example.com">y</a>' +
      '<script src="popup.js"></script>',
    "popup/popup.css": "",
    "popup/popup.js": "",
    "pages/search/search.html": '<script src="search.js"></script>',
    "pages/search/search.js": "",
    "pages/help/help.html": '<link href="help.css">',
    "pages/help/help.css": "",
    "help/index.html": '<link href="help.css">',
    "help/help.css": "",
    ...extraFiles,
  });
  return dir;
}

function runCheck(dir: string) {
  const result = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("check_extension_package", () => {
  it("accepts a package containing only referenced files", () => {
    const result = runCheck(makePackage());
    expect(result.output).toContain("Verified extension package: 12 files");
    expect(result.status).toBe(0);
  });

  it("ignores the widget build output directory", () => {
    const result = runCheck(makePackage({ "widget/widget.js": "", "widget/widget.js.map": "" }));
    expect(result.status).toBe(0);
  });

  it("rejects sourcemaps, unreferenced files and missing references", () => {
    const dir = makePackage({
      "service_worker.js.map": "{}",
      "widget-1.0.0.js": "",
      "popup/popup.html": '<script src="popup.js"></script><script src="missing.js"></script>',
    });
    const result = runCheck(dir);
    expect(result.status).toBe(1);
    expect(result.output).toContain("Sourcemap in package: service_worker.js.map");
    expect(result.output).toContain("Unexpected file in package: widget-1.0.0.js");
    expect(result.output).toContain("Unexpected file in package: popup/popup.css");
    expect(result.output).toContain("Missing referenced file: popup/missing.js");
  });

  it("rejects packages over the total size budget", () => {
    const result = runCheck(makePackage({ "service_worker.js": "x".repeat(8_500_001) }));
    expect(result.status).toBe(1);
    expect(result.output).toContain("exceeding its 8500000-byte budget");
  });
});
