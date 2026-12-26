import { execFileSync } from "node:child_process";

let built = false;

// Use the real widget build (including its bundle guard) so e2e tests exercise
// the same assets partners receive, written to dist/widget/.
export async function ensureWidgetBuild(): Promise<void> {
  if (built) {
    return;
  }
  built = true;
  const env = { ...process.env };
  delete env.WIDGET_OUTDIR;
  execFileSync(process.execPath, ["scripts/build_widget.mjs"], {
    stdio: "inherit",
    env,
  });
}
