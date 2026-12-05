# OnCall Local: Google Visibility Snapshot (SerpApi)

A phone-friendly page you open at the counter. Paste the business's Google Maps link and enter up to 3 keywords. For each keyword it shows where the business ranks and who's in the top 3 of the map pack. Each business gets rating, reviews, new reviews in the last 90 days, photos, posts in the last 90 days, and miles from where you searched. It also lists the biggest gaps and a profile checklist. The layout matches the back of the flyer, line for line.

It runs on a **Cloudflare Worker**. The Worker calls **SerpApi** for you, so your SerpApi key never reaches the browser.

---

## Update your existing Worker (5 minutes)

1. Cloudflare > **Workers & Pages** > `oncall-calculator` > **Edit code**. Select everything in `worker.js` (Ctrl+A), paste the new `worker.js` from this zip, then click **Deploy**.
2. **Settings** > **Variables and Secrets**:
   - **Add** a **Secret** named `SERPAPI_KEY`. Value: your key from serpapi.com > **Api Key**.
   - Keep `ACCESS_PIN`.
   - You can delete `SCRAPINGBEE_API_KEY`. It's no longer used.
3. **Strongly recommended:** add the KV storage. It saves prospects across devices, and it also reuses competitor details for 7 days, which cuts searches a lot.
   - **Storage & Databases** > **KV** > **Create** > `oncall-prospects`.
   - Worker > **Settings** > **Bindings** > **Add** > **KV namespace**. Variable name: `PROSPECTS`. Then **Deploy**.
4. Open the page > **Settings** > enter your PIN > **SerpApi account and connection test**:
   - **Searches left**: free. It confirms the key works.
   - **Run test** (about 5 searches): it should say **PASS**. If it says **CHECK**, copy the output and send it to me.

## Using it at the counter
1. **Find the business:** in Google Maps, open the business, tap **Share**, then **Copy link**, and paste it in. The tool reads the exact listing and its map location. No link? Type the name and city.
2. **Keywords:** the top 3 money searches for their niche fill in automatically from their Google category (about 150 niches built in; unknown niches use the business's own categories). Tap **More ideas from Google** (1 search, remembered for 30 days) to see what people actually type, then tap an idea to put it in the keyword box you last tapped. Tap a picked keyword to take it out; **Use these 3** puts the suggestions back.
3. **Search from:** **Where I'm standing** (phone GPS), **The business**, **Other address**, or **Miles away**, which simulates a customer searching from home. Pick a distance (0.5 to 15 mi) and a direction from the business, e.g. "3 mi north of the business". "Miles away" in the table is measured from this spot, and the printout shows it.
4. **Run comparison.** Rank and the top 3 appear in a few seconds. New reviews, photos and posts fill in as they load.
5. Tap **Print full flyer** for a 2-page, letter-size flyer. Page 1 is the flyer front, exactly as designed. Page 2 is the back with everything filled in: the table, biggest gaps, services and the audit QR code. Print double-sided and flip on the long edge. On a phone, choose **Save as PDF** to text or email it to the owner.
6. Or copy the tables onto a paper flyer by hand. Then **Save prospect** or **Copy summary** (paste it into GHL).

If the business shows "30+" but you can see them in the top-30 list under a different name, tap **This is them** on their row.

## What each column means
| Column | Source | Notes |
|---|---|---|
| Rank | Google Maps results for the keyword, searched from the chosen spot | The top 30 are checked (2 searches per keyword). Ads are not counted. "30+" means not in the first 30. The full top 30 is listed under each keyword. |
| Rating, Reviews | The Google listing | |
| New reviews (90 days) | Reviews sorted newest first, counted back 90 days | Reads up to 3 pages. A "+" means there are more than it read. |
| Photos | Photos on the listing, counted up to 30 | SerpApi has no total photo count, so anything above 30 shows as "30+". |
| Posts (90 days) | The business's Google posts, counted back 90 days | The checklist also shows the date of the last post. |
| Miles away | Straight-line distance from the search spot to the listing's map pin | |

**To reach the top 3** (top of each keyword card): the gaps that keep them out of the top 3 for that search, biggest first. It only states facts from the tables: category Google matched, service page on the website, reviews that mention the job, review count and pace, Google web rank, and distance. In the top 3 it says "Holding the top 3".

**Why they rank for "..."** (same 4 businesses, the subject of the search with city and filler words removed, e.g. "hot tub removal mckinney tx" is about "hot tub"):
| Column | Source |
|---|---|
| Category shown | The category Google matched to this search. It can differ by search for the same business. |
| Reviews a month | New reviews in the last 90 days, divided by 3. |
| Reviews mention it | Of their reviews from the last 90 days, how many mention the subject ("3 of 18"). Every review in the window is read (newest first, through Serper), so every business is counted the same way. A "+" means there were more than the 150 we read. |
| Service page | A page on their website about the subject, found in the site's links or its ranking page. "Mentioned only" means the words are on the homepage but there's no page. |
| Google web rank | Their website's place in Google's regular top 10 for the keyword, searched from the same spot. "10+" means not in the top 10. |

**Profile health** (tap to open): claimed, last post, last review, owner replies, hours, website.

**Map coverage** (button on each keyword card, or the section at the bottom): a grid of searches around the business. The card then shows "top 3 in X of Y spots". Choose the grid size at the bottom (9, 25 or 49 searches).

The checklist also lists every category Google has shown for them, and the top 3's categories they don't show.

Every business name opens its Google profile.

## Biggest gaps (section 3)
One ranked list built from every keyword and every number above: what's keeping them out of the top 3, biggest first, with the fix and what it takes.
- **Per keyword:** rank, and what's holding it back ("no service page, review count, distance"). Keywords already in the top 3 are marked.
- **Each gap:** the problem with its numbers, the fix, and a target, e.g. "About 91 more reviews puts them level with the weakest top-3 business. At 1.3 a month that's about 6 years; at 6.7 a month, about 14 months."
- **Order:** unclaimed profile and missing website first, then category, review pace, service pages, review count, reviews that name the job, website rank, posts, replies, rating, photos, hours. Distance is listed last as a note, since it can't be changed.
- Unknown values never create a gap. Keywords already in the top 3 don't add keyword-specific gaps.
- The printed back shows the top 5 as one line each. Copy summary includes the full list.

## Free action plan (section 4, printed as page 3)
A leave-behind that's theirs to keep, built from the same data (no extra searches except a free QR code):
On screen, section 4 shows this exact page, scaled to fit (tap it to read it full size), with the review link, review text and the 4 posts to copy underneath.

- **Google profile score** out of 100, next to the top 3's average. Seven measured parts: reviews (25), new reviews in 90 days (20), posts in 90 days (15), photos (10), replies to reviews (10), rating (10), profile basics: claimed, website, hours (10). Each part is measured against the median of the top 3; parts with no data are left out and the rest scaled to 100.
- **Their Google review link and QR code** (the direct "write a review" box when Google gives a place ID, otherwise their profile). Also printed on the back next to the gaps.
- **Do these 3 this week:** the top do-it-yourself fixes from the gap report (category, review link, ask customers to name the job, replies, posts, photos, hours), with how-to steps.
- **Review request text** that asks customers to mention the service.
- **What reviews talk about:** their Google review topics next to the top 3's.
- **4 ready-to-post Google updates** for their services and city. [Brackets] are for the owner to fill in; nothing is claimed on their behalf.
- **Where you show up:** the map coverage grid, if one was run.

**What the top 3 is worth** (top of section 4 and on page 3, in bold): the top 3 get about 44% of the clicks and everyone ranked 4th or lower shares about 8% (seoClarity and BrightLocal); top-3 businesses get about 93% more calls, website clicks and direction requests than businesses ranked 4 to 10 (SOCi), and each top-3 spot gets about 12 to 15 of every 100 clicks (First Page Sage, 2026). Sources are printed with it. No calculator and no dollar figure.

**Review goal** (bold, in section 4 and on page 3): at least 15 new Google reviews every month (the minimum), with their current pace. Being under 15 a month also counts as a review-pace gap in section 3.

**Call to action:** a large orange band at the bottom of page 3 and of section 4: "Want us to handle all of this for you?" with the phone number. It's never dropped.

If page 3 runs long, the app drops the least important parts first (the sample posts, then the map, then review topics) so it stays on one sheet. The sample posts are always in the app.

Untick "Print this as page 3" to print only the 2-page flyer.

## History
Every comparison run is saved automatically as a "pull" (with the PROSPECTS storage: on all devices; without it: the newest 25 on this phone). Tap **History** at the top:
- Pulls are grouped by business, newest first, with each keyword's rank and the change since the last pull of that keyword (green up, red down, = no change).
- With 2 or more pulls, a table shows each keyword's rank over the last 6 pulls.
- **Open** shows that pull exactly as it was. Run the comparison again from there to make a new pull and compare.
- Map coverage and "This is them" fixes are added to the pull they belong to. **Delete** takes two taps.

## Serper (optional, much cheaper)
Add a secret named `SERPER_KEY` (Worker > Settings > Variables and Secrets). With it, these go through Serper instead of SerpApi:
- the top 30 for each keyword, map coverage spots, Google web rank, and keyword ideas.

Finding the business (by link or by name) and reviews from the last 90 days also come from Serper. SerpApi is only needed for posts and photos (Serper has no posts or profile-photo lookup), and as the backup if Serper fails. If SerpApi is out of searches, everything else keeps working and posts and photos show "n/a". Serper doesn't report whether a profile is claimed, so that shows "n/a" for businesses found through Serper. If Serper's reviews don't include owner replies, the reply rate shows "n/a" instead of 0%. When Serper gives a business without the listing ID SerpApi needs, it's looked up once (1 SerpApi search) and remembered for 180 days.

**Outscraper** (secret `OUTSCRAPER_KEY`, optional) fills what Serper can't: whether the profile is claimed, posts in the last 90 days and the last post date, photo count, and the owner reply rate (from the 10 newest reviews). Order: Outscraper, then SerpApi, then "n/a". It costs about 2 Outscraper requests per business (one place lookup, one 10-review lookup); results are cached 7 days. Free tier: 500 places and 500 reviews a month. Settings > Run test shows an Outscraper line.

**Not answering reviews:** if the owner replies to fewer than half of recent reviews, "Start replying to reviews" is always a Biggest Gap and always one of the 3 to-dos on the action plan, whatever the top 3 do.

If Serper fails or runs out of credits, SerpApi takes over automatically and a notice shows at the top. The header counts both: "12 SerpApi · 30 Serper". **Settings > Run test** checks Serper too and shows what its reviews lookup returns.

Web rank via Serper uses the business's city ("McKinney, Texas, United States") rather than the exact search spot.

## Searches used (from your SerpApi plan)
- Finding the business from a link: 1.
- Each keyword: 2 (Google returns 20 results per page, so the top 30 takes 2 pages).
- Each business's details (reviews, posts, photos): about 3 to 7.
- Website check: 1 per keyword (Google web results). Opening the websites is free. Both are remembered for 7 days.
- Map coverage: 1 per spot (9, 25 or 49).
- More keyword ideas from Google: 1 (free for the same niche for 30 days with KV storage).
- **A fresh prospect with 3 keywords:** usually 30 to 55 searches, before any map coverage.
- **With the KV storage added:** competitors you've already looked up in the last 7 days cost nothing, so prospects in the same area and trade get much cheaper.
- The header shows how many searches you've used this session. **Settings** > **Searches left** shows what's left on your plan.

## For developers
```
npm install
node build.mjs                      # builds dist/worker.js (single paste-ready file)
node --test tests/core.test.mjs     # unit tests: parsing, matching, 90-day counts, gaps, links, distance
node tests/mock-server.mjs &        # fake SerpApi (documented response shapes) + geocoder + short links
npx wrangler dev -c wrangler.test.toml --port 8787
python3 tests/e2e.py                # full browser test on a phone-size screen
```
Files: `src/core.js` (shared logic), `src/worker.js` (API), `src/page.src.html` (the app), `build.mjs`.
The printed front comes from `src/flyer.html`, a copy of the flyer project's `flyer.html`. `extract_front.mjs` refreshes it automatically when the flyer project sits next to this folder. After you change the flyer, run `node build.mjs` and paste the new `dist/worker.js`.

## Deploying
**Normal way:** push to `main`. Cloudflare Workers Builds is connected to this repo and runs:
- Build command: leave empty (or `npm run build`); `wrangler.toml` runs the build itself
- Deploy command: `npx wrangler deploy`

`wrangler.toml` holds the Worker name, the `PROSPECTS` storage and the compatibility date. Secrets (`SERPAPI_KEY`, `SERPER_KEY`, `ACCESS_PIN`) are set in Cloudflare and survive every deploy. Never put keys in this repo.

**Rollback:** Cloudflare dashboard > Workers > oncall-calculator > Deployments, or revert the commit and push.

**Fallback (no Git connection):** `./deploy.sh` uploads `dist/worker.js` through the Cloudflare API with an API token in `~/.cf/` (see the script header).

## Testing locally
```
npm install
npm test                         # unit tests
node tests/mock-server.mjs &     # fake SerpApi/Serper/websites on :8788
npm run dev &                    # wrangler dev on :8787, fresh local storage, test keys from wrangler.test.toml
python3 tests/e2e.py             # phone-size browser test (needs: pip install playwright; playwright install chromium)
```


**Miles away: busiest area.** When "Miles away" is picked, the app recommends where a real customer most likely lives: of the spots 1 to 5 miles out in each of the 8 directions, the one with the most homes within a mile, from 2020 Census block groups (Census TIGERweb, free, no key). It fills in the distance and direction and shows the homes and people counted, plus the next two areas. The rep can still pick any other spot. Results are cached 180 days per location. Areas built after 2020 aren't counted.

**Printing:** the Print button and the browser's own print or share menu both build the same 3 pages fresh (front, filled-in back, action plan).

**Action plan, "Every day, no matter your score":** always printed on page 3, with the review goal and the call to action. Answer every lead within 5 minutes (calling back at 5 minutes instead of 30 gives 100x the odds of reaching the lead, per the Lead Response Management Study, Oldroyd and InsideSales.com, 2007), plus 4 daily checkboxes: answer every call, answer messages, reply to new reviews, ask for a review. The often-quoted "78% buy from the first to respond" is left out because no study backs it. If page 3 runs long, the parts that drop first are the sample posts, then the map, then the review topics, then the review text box (it's also under Copy and share).

**Map pack explained:** the results, the printed table (page 2) and the action plan (page 3) each say in plain words what the "top 3" is: the 3 businesses Google shows on a map above the websites for their keyword (mapPackIntro in core.js).

**Short lists:** if the map view at the search spot holds fewer than 30 businesses (small towns, narrow services like "drain clearing"), its order is kept as is (what a customer there sees first, so the top 3 don't change) and more businesses are added after it from wider views (zoom 13, 12, 11; 3 Serper credits each) until there are 30. The keyword card says how many were close to the spot.

**Page 4 (back of the action plan): Your Full Gap Report.** Where people click on a local search (map pack 44%, websites 29%, ads 19%, 4th or lower 8%), each keyword's rank and what holds it back, every gap with the numbers and what it takes, and the full profile checklist. If it runs long: the click chart drops first, then the last gaps (at least 3 stay), then long category lists get shortened.

**Final check before printing:** the Print button builds the pages, then checks them: right page count, nothing cut off, no gap that contradicts the facts (website, claimed, hours, replies, category), same ranks on every page, to-dos match the gaps, no broken values ("undefined"), no long dashes or dollar figures, phone and name on every page, QR loaded, score backed by enough data. Problems stop the print (with a Print anyway button); heads-ups (old data, a keyword that failed, gaps left off page 4) are listed but print.

**Visibility score:** map pack rank on the keywords checked (40 of 140 points, the biggest part: top 3 full, 4 to 10 part, 11 to 20 a little) plus reviews, new reviews, posts, photos, replies, rating and basics vs the top 3. Unknown parts show n/a; if under 70% of the points are measured, no number is shown.

**Old tabs:** the page carries its build; if a newer one is live, a banner offers Reload now, and the final check stops printing from the old tab.

**Keyword ideas from Google:** asked from the business's own town (Serper autocomplete with location "City, State, United States"), then anything naming another state ("plumber chester va" for a Texas business), a business name ("llc") or a distance ("within 5 mi") is dropped. Ideas saved earlier are filtered the same way.

**Online report:** printing (or "Save and get the link" under Copy and share) saves the whole report as data: every keyword card, the tables, why they rank, profile health, the gaps, the checklist, the directory check and the action plan. The link /r/<10 random letters> opens the same app page in read-only mode, no PIN: no inputs, no searches, no printing or settings, nothing saved on the viewer's device. Kept 365 days. Page 4 prints the link and a QR code. A new comparison gets a new link; reprinting or "Update it" refreshes it.

**Directory check (NAP):** after each comparison, 7 Serper searches (site:yelp.com, facebook.com, bbb.org, yellowpages.com, angi.com, nextdoor.com, mapquest.com plus the business name and city; cached 7 days) show whether the business is listed and whether the phone and ZIP shown there match Google. Only what the result text shows is judged; a listing that shows no phone is just "Listed". A mismatch is a gap ("Fix the listing on Yelp"), 2 or fewer listings is a smaller gap, and the checklist gets a "Directory listings" line.

**Average rank in the area:** map coverage now keeps every business at every spot. When a scan finishes, the keyword card shows the average rank within the scanned area for the business and the 5 best others (not in the first 20 at a spot counts as 21), and how many spots each is in the top 3; the map pack from the main search is tagged "top 3 here". Default grid: 5 x 5, 1.5 mi apart, about 3 mi around the business (25 searches, 3 Serper credits each).

**Heat maps:** after a map coverage scan, the keyword card shows a heat map (rank at each spot, business outlined in the middle) for the business and the 3 best others, with each one's average. Page 4 swaps the click chart for "Your average rank around the business": the business and 3 best others with average rank and top-3 count, plus heat maps for the business and the best competitor. If page 4 runs long, the click chart, extra gaps, long category lists, the intro line and "Affects" lines go before the heat maps, then the table.

**Map view (zoom):** searches use zoom 15 by default (about 1.5 mi across), the view a customer gets searching on a phone. Google Maps ranks what is inside the visible map, so a wider view ranks a business against more of the town and a tighter one favors whoever is nearby. Saved settings that had the old default (14) move to 15 once. Map coverage scans use the same zoom.

**90-day KPIs:** owner reply rate is counted over reviews from the last 90 days only (Serper when it shows replies, otherwise Outscraper reviews with a 90-day cutoff, up to 60 per business); the star rating of the last 90 days is shown in "Why they rank" and the checklist; review mentions also count how many name the service and the business's town ("3 with Allen"). Each feeds "Why they're ahead of you" when the business is clearly behind. Details cache key moved to d4: so older lookups refetch.

**Score, category and distance:** category match gives full credit only for the same primary category as the top 3, half for a secondary one. "Distance to searchers" (15 points) compares how far the business is from the search spot with the top 3's median distance (as close = full, twice as far = half).
