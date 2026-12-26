# Widget ideas for job seekers

What a job seeker wants to know from an ad: can I get there, what will it cost me, is the
employer any good, and what should I ask? Ideas are grouped that way.

**Licences below are from general knowledge unless marked "checked". Confirm before shipping.**

## Do these next

1. **Real door-to-door times.** Our times are typical speeds over a straight line plus 30%. This
   is the weakest part of the estimate and the thing people will check first.
2. **Sort by commute.** The question behind most searches. It needs a small hook so the job site
   can reorder its own list.
3. **How polluting is the industry?** The pay gap file also lists industry codes, which link to
   the ONS sector figures we already hold. It gives some context when an employer has no target.

## Built in this change

| Idea | Data | Licence |
|---|---|---|
| Your own commute, from one postcode or town | ONS Postcode Directory, OS Open Names | OGL (checked) |
| Walk, cycle, train, bus, electric car and car compared | Government emission factors 2026, HMRC, ORR, National Travel Survey | OGL |
| Nearest station, so trains only show when they're realistic | NaPTAN | OGL |
| Cost as a share of take-home pay | Salary in the ad, tax rates | n/a |
| Office days read from the ad | Ad text | n/a |
| Employer climate target | SBTi list, already on the server | Existing snapshot |
| Gender pay gap and employer size | Gender pay gap service, 11,163 employers | OGL (checked) |
| Shortlist up to three jobs and compare them, including pay after tax and travel | Pay in the ad, plus all of the above | n/a |
| Interview questions that fit the ad | All of the above | n/a |

## Getting there

| Idea | Why it helps | Data | Effort | Status |
|---|---|---|---|---|
| Real public transport times and changes | Settles "could I actually do this?" | TravelTime or Google (paid), or OpenTripPlanner on open timetables | Large | Next |
| Local bus fares | £2 is only right in England outside London | Bus Open Data Service, OGL | Medium | Later |
| Season ticket prices | A better cost for regular rail commuters | Rail Delivery Group fares feed | Medium | Later |
| Northern Ireland | Not covered at all today | ONSPD has a separate licence for BT postcodes | Small | Later |
| "Use my location" | Saves typing on phones | Browser geolocation, rounded before use | Small | Later |
| Is moving worth it? | Useful when every route takes over two hours | ONS private rents by area, OGL | Medium | Later |
| Greener electric car figure by region | Scotland's grid is much cleaner than average | NESO Carbon Intensity API, CC BY | Small | Parked |

## Is the employer any good?

| Idea | Why it helps | Data | Effort | Status |
|---|---|---|---|---|
| How polluting is the industry? | Context when there's no climate target | ONS intensity, already on the server, plus industry codes from the pay gap file | Small | Next |
| Real Living Wage badge | Matters most on lower-paid ads | Living Wage Foundation list, needs permission | Medium | Ask them |
| Disability Confident | Tells disabled applicants who guarantees interviews | Government employer list, OGL | Small | Later |
| B Corp badge | A well-known mark | B Lab directory, check terms | Small | Later |
| Modern slavery statement | Shows who has published one | Government registry, OGL | Medium | Parked |
| Is the role itself green? | The site's name begs the question | Green job classifications from ONS or Nesta | Large | Research |

## Choosing between jobs

| Idea | Why it helps | Effort | Status |
|---|---|---|---|
| Sort by commute | The question behind most searches. Needs a small hook so the job site can reorder its own list | Small | Next |
| Pay after travel on cards | "£34,500, about £27,400 after tax and travel" beats a bare salary. The sums are done for the shortlist, so it only needs a place on the card | Small | Next |
| Job site passes the home area for signed-in users | No typing at all | Small | Later |
| Email or share a shortlist | Helps talk it over at home | Medium | Later |
| Home energy on remote days | Makes remote jobs an honest comparison rather than a flat zero | Medium | Later |

## Left out on purpose

- **One overall "green score" for a job.** Mixing commute, employer and pay hides the trade-offs
  people want to see.
- **Marking small employers down for having no climate target.** Most have never applied.
- **Tracking what visitors look at.** The estimate works without it.

## Loose ends

- The extension still uses straight-line distance. The widget adds 30%, so the two give
  different numbers for the same trip. Pick one.
- In a spot check of 80 employer names, 33 had no clear pay gap match. Some, such as PwC and
  Sainsbury's, are big names that file under another name. A short hand-made list of aliases
  would fix those.
- Costs, tax bands, emission factors and pay gap reports change every year. Someone needs to own
  that update.
