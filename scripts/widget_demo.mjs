import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, normalize, resolve } from "node:path";
import esbuild from "esbuild";

// A pretend partner site for trying the widget with real place, station and
// postcode data: `npm run build:widget && npm run demo:widget`.
const HOST = "127.0.0.1";
const PORT = Number(process.env.WIDGET_DEMO_PORT ?? 8788);
const DEMO_KEY = "demo-only";
const MAX_BODY_BYTES = 8_192;
const SERVED_FOLDERS = ["examples", join("dist", "widget")];
const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".map": "application/json",
};

// The example employers are made up, so the real lists know nothing about them.
const DEMO_EMPLOYERS = {
  "Brightwater Energy": {
    target: "set",
    matchedName: "Brightwater Energy",
    matchConfidence: "exact",
    alignment: "1.5°C",
    nearTermYear: 2030,
    netZeroYear: 2040,
    payGap: {
      reportedBy: "Brightwater Energy Limited",
      matchConfidence: "exact",
      medianPercent: 11.2,
      typicalPercent: 8,
      reportYear: "2025-26",
      employees: "1,000 to 4,999",
    },
  },
  "Tallis & Co": {
    target: "committed",
    matchedName: "Tallis & Co",
    matchConfidence: "exact",
  },
};

async function loadWidgetService() {
  const outfile = resolve("server", "dist", "widget_demo_service.cjs");
  await esbuild.build({
    stdin: {
      contents:
        'export * from "./server/widget_service"; export { loadTravelData } from "./server/travel_data";',
      resolveDir: resolve("."),
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node18",
    outfile,
  });
  const require = createRequire(import.meta.url);
  const { createWidgetService, loadTravelData, validateWidgetScoreRequest } = require(outfile);
  const service = createWidgetService(
    { partners: [{ key: DEMO_KEY, name: "Demo", origins: ["*"] }] },
    {
      travelData: loadTravelData(),
      lookupEmployer: (name) => ({ name, target: "not_listed", ...DEMO_EMPLOYERS[name] }),
    },
  );
  return (body) => {
    const validation = validateWidgetScoreRequest(body);
    return validation.ok
      ? service.handleScoreRequest(validation.value, {
          apiKey: DEMO_KEY,
          origin: null,
          ip: "127.0.0.1",
        })
      : { status: 400, body: { error: validation.error } };
  };
}

async function readBody(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > MAX_BODY_BYTES) {
      throw new Error("Request body too large");
    }
  }
  return JSON.parse(body);
}

const score = await loadWidgetService();

const server = createServer(async (request, response) => {
  const send = (status, type, body) => {
    response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
    response.end(body);
  };
  const url = new URL(request.url ?? "/", `http://${HOST}`);

  if (url.pathname === "/api/widget/score" && request.method === "POST") {
    try {
      const result = score(await readBody(request));
      send(result.status, "application/json", JSON.stringify(result.body));
    } catch {
      send(400, "application/json", JSON.stringify({ error: "Invalid request" }));
    }
    return;
  }

  if (url.pathname === "/") {
    response.writeHead(302, { Location: "/examples/job-board/index.html" });
    response.end();
    return;
  }

  const path = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, "");
  if (!SERVED_FOLDERS.some((folder) => path.startsWith(folder + "/"))) {
    send(404, "text/plain", "Not found");
    return;
  }
  try {
    send(
      200,
      CONTENT_TYPES[extname(path)] ?? "application/octet-stream",
      await readFile(resolve(path)),
    );
  } catch {
    send(404, "text/plain", "Not found");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Widget demo: http://${HOST}:${PORT}/`);
});
