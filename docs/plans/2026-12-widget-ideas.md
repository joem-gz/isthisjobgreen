# Widget ideas for job seekers

What a job seeker wants to know from an ad: can I get there, what will it cost me, is the
employer any good, and what should I ask? Ideas are grouped that way.

**Licences below are from general knowledge unless marked "checked". Confirm before shipping.**

## Do these next

1. **Gender pay gap data.** One free government file gives pay gap, employer size and industry
   codes for every employer with 250 or more staff. It adds a fairness signal job seekers care
   about, and the industry codes unlock the ONS sector figures we already hold.
2. **Real door-to-door times.** Our times are typical speeds over a straight line plus 30%. This
   is the weakest part of the estimate and the thing people will check first.
3. **Shortlist and compare.** Save two or three jobs and see them side by side: time, cost,
   carbon, pay after travel.

## Built in this change

| Idea | Data | Licence |
|---|---|---|
| Your own commute, from one postcode or town | ONS Postcode Directory, OS Open Names | OGL (checked) |
| Walk, cycle, train, bus, electric car and car compared | Government emission factors, HMRC, ORR, National Travel Survey | OGL |
| Nearest station, so trains only show when they're realistic | uk-railway-stations | ODbL (checked) |
| Cost as a share of take-home pay | Salary in the ad, tax rates | n/a |
| Office days read from the ad | Ad text | n/a |
| Employer climate target | SBTi list, already on the server | Existing snapshot |
| Interview questions that fit the ad | All of the above | n/a |

## Getting there

| Idea | Why it helps | Data | Effort | Status |
|---|---|---|---|---|
| Real public transport times and changes | Settles "could I actually do this?" | TravelTime or Google (paid), or OpenTripPlanner on open timetables | Large | Next |
| Local bus fares | £2 is only right in England outside London | Bus Open Data Service, OGL | Medium | Later |
| Season ticket prices | A better cost for regular rail commuters | Rail Delivery Group fares feed | Medium | Later |
| Swap station data to NaPTAN | Same facts, simpler licence than ODbL | NaPTAN, OGL | Small | Next |
| Northern Ireland | Not covered at all today | ONSPD has a separate licence for BT postcodes | Small | Later |
| "Use my location" | Saves typing on phones | Browser geolocation, rounded before use | Small | Later |
| Is moving worth it? | Useful when every route takes over two hours | ONS private rents by area, OGL | Medium | Later |
| Greener electric car figure by region | Scotland's grid is much cleaner than average | NESO Carbon Intensity API, CC BY | Small | Parked |

## Is the employer any good?

| Idea | Why it helps | Data | Effort | Status |
|---|---|---|---|---|
| Gender pay gap and employer size | Direct, comparable fairness signal | Gender pay gap service, OGL | Medium | Next |
| How polluting is the industry? | Context when there's no climate target | ONS intensity, already on the server | Small once industry codes are in | Next |
| Real Living Wage badge | Matters most on lower-paid ads | Living Wage Foundation list, needs permission | Medium | Ask them |
| Disability Confident | Tells disabled applicants who guarantees interviews | Government employer list, OGL | Small | Later |
| B Corp badge | A well-known mark | B Lab directory, check terms | Small | Later |
| Modern slavery statement | Shows who has published one | Government registry, OGL | Medium | Parked |
| Is the role itself green? | The site's name begs the question | Green job classifications from ONS or Nesta | Large | Research |

## Choosing between jobs

| Idea | Why it helps | Effort | Status |
|---|---|---|---|
| Shortlist and compare | People weigh up two or three jobs, not one | Medium | Next |
| Sort by commute | The question behind most searches. Needs a small hook so the job site can reorder its own list | Small | Next |
| Pay after travel on cards | "£34,500, about £27,400 after tax and travel" beats a bare salary | Small | Next |
| Job site passes the home area for signed-in users | No typing at all | Small | Later |
| Email or share a comparison | Helps talk it over at home | Medium | Parked |
| Home energy on remote days | Makes remote jobs an honest comparison rather than a flat zero | Medium | Later |

## Left out on purpose

- **One overall "green score" for a job.** Mixing commute, employer and pay hides the trade-offs
  people want to see.
- **Marking small employers down for having no climate target.** Most have never applied.
- **Tracking what visitors look at.** The estimate works without it.

## Loose ends

- The extension still uses straight-line distance. The widget adds 30%, so the two give
  different numbers for the same trip. Pick one.
- The electric car factor is provisional.
- Costs and tax bands change every year. Someone needs to own that update each April.
