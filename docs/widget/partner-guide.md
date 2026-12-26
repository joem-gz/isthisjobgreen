# IsThisJobGreen? Widget Partner Guide

## Overview
The IsThisJobGreen? widget shows job seekers what a job's commute would mean for them: time, cost and carbon, plus the employer's climate target and gender pay gap.

A visitor enters a postcode or town once. Every job on your site then shows their own commute, worked out in their browser.

- **Listing cards** get one line: a grade from A to G, time, cost and carbon. The lightest commute on the page is tagged once there are three or more to compare. Trips of more than two hours say so and get no grade.
- **Job pages** get a panel with the full picture: ways to travel, days in the workplace, the employer's climate target and gender pay gap, and questions to ask at interview.
- **Shortlist.** A bookmark on each job saves up to three. A "Compare" button then follows the visitor round your site and opens them side by side: time, cost, carbon, and what's left of their pay after tax and travel.

To try it with real place data: `npm run build:widget && npm run demo:widget`, then open `http://127.0.0.1:8788/`.

Partners can integrate in two ways:

1) **Server-side render (SSR)** — compute scores server-side and inject into the page.
2) **Client-side scan** — embed the widget script and let it fetch scores from a same-origin endpoint operated by the partner.

## Server-side render (preferred)

1) Call the IsThisJobGreen? API from your backend.
2) Inject the response into the page:

```
<span data-carbonrank='{"status":"ok","score":123,"breakdown":{"annualKgCO2e":123}}'></span>
```

3) Load the widget assets:

```
<link rel="stylesheet" href="https://cdn.example.com/widget-1.0.0.css" />
<script src="https://cdn.example.com/widget-1.0.0.js"></script>
<script>window.CarbonRankWidget?.init?.();</script>
```

This shows the score you injected and nothing else. To let visitors see their own
commute, pass the whole API response through (it needs `place`) and give the widget
a same-origin endpoint, as in the next section:

```
<div data-carbonrank='{"status":"ok","score":123,"place":{…}}' data-carbonrank-title="Energy Analyst"></div>
<script>window.CarbonRankWidget?.init?.({ apiBaseUrl: "/api/widget/score" });</script>
```

Add `data-carbonrank-view="panel"` on job pages to show the full panel instead of
the one-line version. For the shortlist, also set `data-carbonrank-employer` and
`data-carbonrank-link` (the job's full URL).

## Client-side scan (pilots)

1) Load the widget assets:

```
<link rel="stylesheet" href="https://cdn.example.com/widget-1.0.0.css" />
<script src="https://cdn.example.com/widget-1.0.0.js"></script>
```

2) Configure the widget:

```
window.CarbonRankWidget?.init?.({
  apiBaseUrl: "/api/widget/score",
  cardSelector: ".job-card",
  fields: {
    employer: ".job-card__employer",
    location: ".job-card__location",
    link: ".job-card__link"
  }
});
```

Options worth knowing:

| Option | What it does |
|---|---|
| `theme` | `"light"` (default), `"dark"`, or `"auto"` to follow the visitor's system setting |
| `shortlist` | `false` turns off the bookmarks and the "Compare" button, e.g. if you have your own shortlist |
| `observeMutations` | `false` stops the widget watching for new cards, e.g. infinite scroll |
| `fields.title` | Selector for the job title if it isn't the link text |

By default the widget goes at the top of each card and under the `<h1>` on job
pages. To choose the spot, put an empty element there:

```
<div data-carbonrank-card-host></div>   <!-- inside each job card -->
<div data-carbonrank-detail></div>      <!-- on the job page -->
```

To match your brand, set the colour tokens listed at the top of `widget.css`, such as
`--carbonrank-accent`, on `.carbonrank-widget` and `.carbonrank-widget__modal` in a
stylesheet loaded after it. Check the contrast of anything you change.

The "Compare" button sits at the bottom of the screen, and only once something is
shortlisted. If you have a sticky bar there, such as "Apply now", lift the button above it:

```css
.carbonrank-widget--tray {
  --carbonrank-tray-offset: 80px;
}
```

On listing cards, pay is read from the card's text ("£36,000 to £42,000", "£14.50 an
hour"). On job pages it comes from `baseSalary` in your `JobPosting` data. Without either,
the comparison leaves the money row blank for that job.

The browser endpoint must be same-origin. It forwards the validated request from
the partner server to the central IsThisJobGreen? API and adds the partner key
there. Never put the partner key in browser JavaScript, HTML, or a public bundle.

Example partner-server request:

```js
const response = await fetch("https://api.example.com/api/widget/score", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": process.env.IS_THIS_JOB_GREEN_API_KEY,
  },
  body: JSON.stringify(validatedWidgetRequest),
});
```

Your endpoint must also:

- accept a request with only `locationName` in it. That is a visitor looking up
  their home area.
- return the API response unchanged, including `place` and `employerSignals`. If
  `place` is stripped out, the widget falls back to showing the plain score.
- leave `locationName` out of your logs for those requests.

The central API rejects requests carrying an `Origin` header. This makes the
partner key a server-side credential rather than a browser-visible identifier.

## JSON-LD detail pages
If the job detail page contains `JobPosting` JSON-LD, the widget inserts its panel beneath the page `<h1>` automatically and requests scores from the API.

It also reads, when present:
- `description`, for days in the workplace ("2 days a week in the office") and recruitment agency wording
- `baseSalary` in GBP, to show the travel cost as a share of take-home pay

Both stay in the browser.

Remote roles are treated as 0 kgCO2e/yr when:
- `jobLocationType` is `TELECOMMUTE`, or
- `applicantLocationRequirements` is present.

Two things to know:
- If the ad names an office and a number of days in it, the job counts as a commute even when it is tagged `TELECOMMUTE`.
- Remote roles show 0 kg straight away and make one request, with `remoteFlag: true`, for the employer details.

## API request payload

```
{
  "title": "Job title",
  "employer": "Company",
  "locationName": "London",
  "lat": 51.5,
  "lon": -0.12,
  "remoteFlag": false,
  "jobUrl": "https://partner.example/jobs/123"
}
```

Every field is optional. `locationName` can also be a postcode or the first half of one.
`lat`/`lon` must be sent together. When they are omitted the
API resolves `locationName` (e.g. `"Manchester"`) to coordinates
server-side with the same UK place index used by the extension.

The client-side widget does not geocode in the browser. It sends `locationName`
and only includes `lat`/`lon` when the page itself provides them, via
`JobPosting` JSON-LD `geo` (`latitude`/`longitude`) or the job card attributes
`data-carbonrank-lat`/`data-carbonrank-lon` (or `data-carbonrank-latitude`/
`data-carbonrank-longitude`). Locations that are remote, missing, or too broad
(e.g. "UK") are handled locally without a request. Partner endpoints must
forward requests without coordinates unchanged.

## API response

```
{
  "status": "ok",
  "badgeText": "123 kgCO2e/yr",
  "score": 123,
  "breakdown": { "distanceKm": 12.3, "annualKgCO2e": 123 },
  "place": {
    "name": "Manchester",
    "area": "North West",
    "lat": 53.4789,
    "lon": -2.2453,
    "station": { "name": "Manchester Oxford Road", "km": 0.6 }
  },
  "employerSignals": {
    "name": "Acme",
    "target": "set",
    "matchedName": "Acme plc",
    "matchConfidence": "likely",
    "alignment": "1.5°C",
    "nearTermYear": 2030,
    "netZeroYear": 2045,
    "payGap": {
      "reportedBy": "Acme Limited",
      "matchConfidence": "exact",
      "medianPercent": 4.8,
      "typicalPercent": 8,
      "reportYear": "2025-26",
      "employees": "1,000 to 4,999"
    }
  }
}
```

- `score` and `breakdown` use the API's own default home, set with `WIDGET_HOME_LAT`/`WIDGET_HOME_LON`. The widget only shows them when there is no `place`.
- `employerSignals.target` is `set`, `committed`, `removed` or `not_listed`, from the Science Based Targets initiative's list. Most small employers aren't on it.
- `employerSignals.payGap` comes from the government's gender pay gap service. It is missing for most employers with fewer than 250 staff, and whenever the match isn't clear. A positive `medianPercent` means women earn less.

## Visitor privacy

- The visitor's home area, usual way to travel and days in the workplace are saved in `localStorage` under `isthisjobgreen:commute`, on your site only. "Change", then "Forget my details", deletes them.
- Shortlisted jobs are saved the same way, under `isthisjobgreen:shortlist`. They are never sent anywhere. "Clear shortlist" deletes them.
- Only the first half of a postcode is ever sent, even if someone types a full address with a postcode in it. It is never sent with a job.
- "Check live times on Google Maps" is a plain link. Nothing goes to Google until the visitor clicks it.
- Mention both `localStorage` entries in your privacy or cookie notice.

## CSP and request security

- Add the widget CDN to `script-src` and `style-src`.
- A relative same-origin endpoint works with the site's existing `connect-src 'self'` policy.
- Validate and bound the request again in the partner endpoint before forwarding it.
- Do not forward the browser's `Origin` header to the central API.
- Keep the partner key in a server-side secret manager and rotate it if it was ever browser-visible.

## SRI (optional)
Provide Subresource Integrity hashes in partner docs once assets are published:

```
<script src=".../widget-1.0.0.js" integrity="sha384-..." crossorigin="anonymous"></script>
```

## Demo deployment plan (static hosting)

1) Build the widget assets: `npm run build:widget` (writes to `dist/widget/`; override with `WIDGET_OUTDIR`). The build fails if `widget.js` exceeds its size budget or bundles the location index.
2) Upload `dist/widget/widget-1.0.0.js` and `dist/widget/widget-1.0.0.css` to a static host (S3, Cloudflare R2, Netlify).
3) Enable long-lived cache headers (1 year) and versioned URLs.
4) Share the CDN URL with partners and update the API allowlist.

## Troubleshooting

- **"We couldn't look that up just now"**: the endpoint failed or rejected a request with only `locationName`.
- **Cards show a plain score instead of "See your commute"**: the endpoint isn't returning `place`, or server-rendered pages aren't passing `apiBaseUrl`.
- **Northern Ireland**: home postcodes starting BT aren't covered yet.
- **No badge appears**: ensure the widget script is loaded and `window.CarbonRankWidget.init()` runs.
- **"Unavailable" badge with a console warning about `apiBaseUrl`**: configure a relative same-origin `apiBaseUrl` and proxy the request from the partner server.
- **"Estimate took too long"**: the score endpoint did not answer within 10 seconds.
- **Widget looks restyled by the page**: the widget resets element-level page styles, but page rules that target its elements with class or ID selectors (or `!important`) can still apply. Scope those rules away from `.carbonrank-widget` and `.carbonrank-widget__modal`.
- **No data**: check that location data is present and specific enough for the API to resolve (or provide lat/lon on the page).
