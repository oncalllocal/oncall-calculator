// Unit tests for src/core.js.  Run: node --test tests/core.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { areaRanks, napFromResults, napSummary, phonesIn, namesBusiness, DIRECTORIES, localSuggestions, stateFromAddress, relevanceShares, isRealCategory, bestCustomerSpot, whenToIso, REPLY_MIN, toNum, haversineMi, fmtMiles, normName, matchScore, isAdLike, normPlace, parseLocal, findTarget,
  daysAgo, countRecent, replyRate, findGaps, parseMapsUrl, looksLikeUrl, normalizeUrl, gridPoints, scanSummary,
  rankColor, suggestKeywords, cidFromDataId, gbpUrl, cleanSuggestions, NICHE_KEYWORDS, stem, keywordCore, cityFromAddress, reviewMentions, extractPage, siteRelevance, sameSite, hostOf, keywordPlan, gapReport, reviewLink, profileScore, quickWins, reviewRequestText, topicsCompare, postIdeas, valueEstimate, REVIEW_GOAL, reviewGoalLine } from "../src/core.js";

const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
const NOW = Date.parse("2026-12-02T18:00:00Z");
const ago = d => new Date(NOW - d * 86400000).toISOString();

test("toNum", () => {
  assert.equal(toNum("4.7"), 4.7); assert.equal(toNum("1,234"), 1234); assert.equal(toNum("(1.2K)"), 1200);
  assert.equal(toNum(62), 62); assert.equal(toNum(""), null); assert.equal(toNum("n/a"), null); assert.equal(toNum(NaN), null);
});

test("distance: haversine and display", () => {
  const allen = { lat: 33.1031, lng: -96.6706 }, plano = { lat: 33.0198, lng: -96.6989 };
  close(haversineMi(allen, plano), 5.95, 0.1);
  assert.equal(haversineMi(allen, { lat: null, lng: 1 }), null);
  assert.equal(fmtMiles(0.04), "<0.1"); assert.equal(fmtMiles(2.345), "2.3"); assert.equal(fmtMiles(12.6), "13"); assert.equal(fmtMiles(null), "");
});

// Shapes follow SerpApi's documented local_results / place_results.
const LOCAL = { local_results: [
  { position: 1, title: "Michael's Master Plumbing", place_id: "P1", data_id: "0x1:0xa", data_cid: "10", gps_coordinates: { latitude: 33.11, longitude: -96.67 }, rating: 4.9, reviews: 567, type: "Plumber", types: ["Plumber"], address: "1 A St", phone: "(972) 555-0001", website: "https://mmp.example" },
  { position: 2, title: "James Plumbing", place_id: "P2", data_id: "0x1:0xb", gps_coordinates: { latitude: 33.09, longitude: -96.66 }, rating: 5, reviews: 133, type: "Plumber", unclaimed_listing: true },
  { position: 3, title: "plumberallen.co" },
  { position: 4, title: "Thorough Plumbing", place_id: "P4", data_id: "0x1:0xd", gps_coordinates: { latitude: 33.1006, longitude: -96.6994 }, rating: 4.8, reviews: 212, type: "Plumber", phone: "972-555-0004", hours: "Open" },
] };

test("parseLocal: fields, ads excluded from rank, unclaimed, coords", () => {
  const p = parseLocal(LOCAL);
  assert.equal(p.length, 4);
  assert.deepEqual(p.map(x => x.rank), [1, 2, null, 3]);
  assert.equal(p[0].data_id, "0x1:0xa"); assert.equal(p[0].cid, "10"); close(p[0].lat, 33.11); assert.equal(p[0].category, "Plumber");
  assert.equal(p[1].unclaimed, true); assert.equal(p[0].unclaimed, false); assert.equal(p[3].hoursListed, true);
  assert.equal(p[2].sponsored, true);
  const place = parseLocal({ place_results: { title: "Solo", data_id: "0x2:0x1", type: ["Hair salon", "Barber"], rating: 4.2, reviews: 9, gps_coordinates: { latitude: 1, longitude: 2 } } });
  assert.equal(place.length, 1); assert.equal(place[0].category, "Hair salon"); assert.deepEqual(place[0].categories, ["Hair salon", "Barber"]);
  assert.deepEqual(parseLocal(null), []); assert.deepEqual(parseLocal({ local_results: "x" }), []);
});

test("matching: Google IDs exact, alias, phone, names", () => {
  const p = parseLocal(LOCAL);
  assert.equal(findTarget({ title: "Totally different", data_id: "0x1:0xd" }, p).rank, 3);
  assert.equal(findTarget({ title: "x", place_id: "P2" }, p).rank, 2);
  assert.equal(findTarget({ title: "Thorough Plumbing LLC" }, p).rank, 3);
  assert.equal(findTarget({ title: "Nobody" }, p).rank, null);
  assert.equal(matchScore({ title: "x", alias: "James Plumbing" }, p[1]), 100);
  assert.equal(matchScore({ title: "Allen Family Dental", phone: "9725551234" }, { title: "Allen Family Dental", phone: "9725550000" }), 0);
  assert.ok(matchScore({ title: "Smith & Sons Auto" }, { title: "Smith and Sons Auto Repair" }) >= 60);
  assert.equal(normName("The Barber's Den, LLC"), "barbers den");
});

test("ads", () => {
  assert.equal(isAdLike({ title: "www.fastplumb.com/allen", rating: 4.2 }), true);
  assert.equal(isAdLike({ title: "St. Louis Bread Co.", rating: 4.5 }), false);
  assert.equal(isAdLike({ title: "New Shop", address: "1 Main St", rating: null, reviews: null }), false);
  assert.equal(normPlace({ title: "Ghost" }).sponsored, true);
});

test("recent counts: reviews and posts in the last 90 days", () => {
  const reviews = [{ iso_date: ago(2) }, { iso_date: ago(30) }, { iso_date: ago(89.9) }, { iso_date: ago(91) }, { iso_date: ago(400) }];
  const c = countRecent(reviews, "iso_date", 90, NOW);
  assert.equal(c.count, 3); assert.equal(c.complete, true); close(c.newestDays, 2, 1e-6);
  const open = countRecent([{ iso_date: ago(1) }, { iso_date: ago(5) }], "iso_date", 90, NOW);
  assert.equal(open.count, 2); assert.equal(open.complete, false); // all recent: another page could add more
  assert.equal(countRecent([], "posted_at", 90, NOW).count, 0);
  assert.equal(countRecent([{ posted_at: "garbage" }], "posted_at", 90, NOW).count, 0);
  assert.equal(daysAgo("", NOW), null);
});

test("reply rate", () => {
  const r = replyRate([{ response: { snippet: "Thanks!" } }, {}, { response: { date: "a week ago" } }, { response: null }]);
  assert.deepEqual(r, { replied: 2, read: 4, pct: 50 });
  assert.equal(replyRate([]), null);
});

test("gaps: facts only, biggest first, nothing when they keep pace", () => {
  const you = { rating: 4.4, reviews: 40, newReviews: 1, posts: 0, photos: 12, photosCapped: false, unclaimed: false };
  const comps = [{ rating: 4.9, reviews: 500, newReviews: 20, posts: 3, photos: 30, photosCapped: true }, { rating: 4.8, reviews: 300, newReviews: 10, posts: 1, photos: 30, photosCapped: true }];
  const g = findGaps(you, comps);
  assert.ok(g.length >= 3 && g.length <= 4);
  assert.match(g[0], /^(Reviews|New reviews)/);
  assert.ok(g.some(x => /Posts: none from you in 90 days/.test(x)));
  assert.ok(g.every(x => !/—/.test(x)));
  assert.deepEqual(findGaps({ rating: 4.9, reviews: 900, newReviews: 30, posts: 5, photos: 30 }, comps), []);
  assert.equal(findGaps({ ...you, unclaimed: true }, comps)[0], "Your Google profile isn't claimed yet.");
  assert.deepEqual(findGaps(null, comps), []);
});

test("maps links", () => {
  const p = parseMapsUrl("https://www.google.com/maps/place/Thorough+Plumbing/@33.1006573,-96.7020185,17z/data=!3m1!4b1!4m6!3m5!1s0x864c17967cdbab03:0xae853b1c537d1440!8m2!3d33.1006528!4d-96.6994436?entry=ttu");
  assert.equal(p.name, "Thorough Plumbing"); close(p.lat, 33.1006528); assert.equal(p.precise, true);
  assert.equal(p.cid, BigInt("0xae853b1c537d1440").toString());
  assert.equal(parseMapsUrl("https://maps.google.com/?cid=12575580209452520512").cid, "12575580209452520512");
  assert.equal(parseMapsUrl("https://www.google.com/search?q=Allen+Family+Dental").name, "Allen Family Dental");
  assert.equal(parseMapsUrl("https://consent.google.com/ml?continue=https://www.google.com/maps/place/Glow+Salon/@33.1,-96.6,15z").name, "Glow Salon");
  for (const ok of ["https://maps.app.goo.gl/AbC123", "maps.app.goo.gl/AbC123", "https://share.google/xyz", "https://g.page/r/abc"]) assert.ok(looksLikeUrl(ok) && normalizeUrl(ok), ok);
  for (const bad of ["Allen Family Dental", "https://evil.com/maps", "https://google.com.evil.io/x"]) assert.ok(!normalizeUrl(bad), bad);
  assert.equal(normalizeUrl("http://maps.app.goo.gl/x"), null);
});

test("grid, scan summary, colors, keyword suggestions", () => {
  const pts = gridPoints(33.1031, -96.6706, 5, 0.5);
  assert.equal(pts.length, 25); close(pts[12].lat, 33.1031);
  assert.ok(Math.abs(haversineMi(pts[12], pts[13]) - 0.5) < 0.01);
  const s = scanSummary([1, 2, 3, 4, null, null, 11, undefined, 3]);
  assert.equal(s.checked, 8); assert.equal(s.top3, 4); close(s.pct, 50);
  assert.equal(rankColor(3), "good"); assert.equal(rankColor(11), "low"); assert.equal(rankColor(null), "none");
  assert.deepEqual(suggestKeywords("Plumber"), ["plumber", "emergency plumber", "water heater repair"]);
  assert.deepEqual(suggestKeywords(""), ["", "", ""]);
});

import { offsetPoint, DIRECTIONS } from "../src/core.js";
test("customer-at-home spot: distance and direction", () => {
  const b = { lat: 33.1031, lng: -96.6706 };
  for (const [name, deg] of Object.entries(DIRECTIONS)) for (const mi of [0.5, 3, 10]) {
    const p = offsetPoint(b.lat, b.lng, mi, deg);
    assert.ok(Math.abs(haversineMi(b, p) - mi) < 0.01, `${name} ${mi}`);
  }
  const n = offsetPoint(b.lat, b.lng, 3, 0), e = offsetPoint(b.lat, b.lng, 3, 90), s = offsetPoint(b.lat, b.lng, 3, 180), w = offsetPoint(b.lat, b.lng, 3, 270);
  assert.ok(n.lat > b.lat && Math.abs(n.lng - b.lng) < 1e-6); assert.ok(e.lng > b.lng); assert.ok(s.lat < b.lat); assert.ok(w.lng < b.lng);
});

test("GBP links", () => {
  assert.equal(cidFromDataId("0x864c19e7d5d1b2a7:0x9b1d4f0a3c2e1f00"), BigInt("0x9b1d4f0a3c2e1f00").toString());
  assert.equal(cidFromDataId("0x1:0x0"), ""); assert.equal(cidFromDataId("ChIJabc"), ""); assert.equal(cidFromDataId(null), "");
  assert.equal(gbpUrl({ cid: "12345", data_id: "0x1:0xa", title: "A" }), "https://maps.google.com/?cid=12345");
  assert.equal(gbpUrl({ data_id: "0x1:0xff", title: "A" }), "https://maps.google.com/?cid=255");
  assert.equal(gbpUrl({ cid: "javascript:x", data_id: "0x1:0xa" }), "https://maps.google.com/?cid=10");
  assert.equal(gbpUrl({ place_id: "P 1", title: "Joe's & Co" }), "https://www.google.com/maps/search/?api=1&query=Joe's%20%26%20Co&query_place_id=P%201");
  assert.equal(gbpUrl({ title: "Kids Place", address: "1 Main St, Waco, TX" }), "https://www.google.com/maps/search/?api=1&query=Kids%20Place%2C%201%20Main%20St%2C%20Waco%2C%20TX");
  assert.equal(gbpUrl({ link: "javascript:alert(1)" }), ""); assert.equal(gbpUrl(null), "");
  const [first] = parseLocal(LOCAL); assert.equal(gbpUrl(first), "https://maps.google.com/?cid=10");
});

test("keyword suggestions by niche", () => {
  const k = c => suggestKeywords(c).join(" | ");
  assert.equal(k(["Plumber"]), "plumber | emergency plumber | water heater repair");
  assert.equal(k("Plumber"), "plumber | emergency plumber | water heater repair");
  assert.equal(k(["Day care center", "Preschool"]), "daycare | child care center | preschool");
  assert.equal(k(["Dog day care center"]), "dog boarding | dog daycare | pet boarding");
  assert.equal(k(["Adult day care center"]), "assisted living | senior care | home care");
  assert.equal(k(["Paint and body shop"]), "auto body shop | collision repair | dent repair");
  assert.equal(k(["Pediatric dentist"]), "pediatric dentist | kids dentist | children's dentist");
  assert.equal(k(["Student housing center"]).startsWith("student housing center"), true); // no false "dentist" match
  assert.equal(k(["Taxi service"]).includes("tax preparation"), false);
  assert.equal(k(["Retirement community"]).includes("tire"), false);
  assert.equal(k(["Greek restaurant"]), "greek restaurant | greek food | best greek restaurant");
  assert.equal(k(["American restaurant"]), "restaurant | restaurants | dinner");
  assert.equal(k(["Gymnastics center"]), "gymnastics | gymnastics classes | kids gymnastics");
  assert.equal(k(["Gizmo shop", "Widget store"]), "gizmo shop | widget store | gizmo shop near me");
  assert.equal(k(["Widget store", "Plumber"]), "plumber | emergency plumber | water heater repair"); // secondary category used when primary is unknown
  assert.deepEqual(suggestKeywords([]), ["", "", ""]); assert.deepEqual(suggestKeywords(null), ["", "", ""]);
  for (const [, v] of NICHE_KEYWORDS) { const out = typeof v === "function" ? v("thai restaurant") : v;
    assert.equal(out.length, 3); assert.equal(new Set(out).size, 3); out.forEach(t => assert.ok(t && t === t.toLowerCase() && !/[\u2013\u2014]/.test(t), t)); }
});

test("Google ideas are cleaned", () => {
  const raw = ["Daycare", "daycare near me", "daycare jobs", "how much is daycare", "daycare cost per month", "infant daycare", "DAYCARE NEAR ME",
    "24 hour daycare", "daycare salary", { value: "drop in daycare" }, "a".repeat(60), "daycare names ideas", "christian daycare", null];
  assert.deepEqual(cleanSuggestions(raw, ["daycare"]), ["infant daycare", "24 hour daycare", "drop in daycare", "christian daycare"]);
  assert.deepEqual(cleanSuggestions(raw).slice(0, 2), ["daycare", "infant daycare"]);
  assert.deepEqual(cleanSuggestions(null), []);
});

test("keyword core: what the search is about", () => {
  const c = (t, city) => keywordCore(t, { city }).subject;
  assert.equal(keywordCore("hot tub removal mckinney tx", { city: "McKinney" }).label, "hot tub removal");
  assert.equal(keywordCore("junk removal near me").label, "junk removal");
  assert.equal(c("hot tub removal mckinney tx", "McKinney"), "hot tub");
  assert.equal(c("junk removal near me"), "junk");
  assert.equal(c("refrigerator pickup near me"), "refrigerator");
  assert.equal(c("water heater repair"), "water heater");
  assert.equal(c("best emergency plumber in allen texas", "Allen"), "plumber");
  assert.equal(c("removal near me"), "removal"); // nothing but job words: keep them
  assert.equal(c("near me"), "");
  assert.deepEqual(keywordCore("Hot Tubs").stems, ["hot", "tub"]);
  for (const [a, b] of [["removed", "removal"], ["tubs", "tub"], ["fridge", "refrigerators"], ["plumbing", "plumber"], ["boxes", "box"], ["couch", "sofas"]]) assert.equal(stem(a), stem(b), a + " vs " + b);
  assert.notEqual(stem("glass"), stem("grass"));
  assert.equal(cityFromAddress("100 Main St, McKinney, TX 75069"), "McKinney");
  assert.equal(cityFromAddress("Ste 2, 5 Elm St, Allen, TX"), "Allen");
  assert.equal(cityFromAddress(""), "");
});

test("review mentions: Google topics first, then review text", () => {
  const core = keywordCore("hot tub removal mckinney tx", { city: "McKinney" });
  const rev = { topics: [{ keyword: "hot tub", mentions: 9 }, { keyword: "tub", mentions: 11 }, { keyword: "price", mentions: 30 }], texts: ["they hauled our old hot tub", "great crew"] };
  assert.deepEqual(reviewMentions(rev, core), { topic: { keyword: "tub", mentions: 11 }, hits: 1, read: 2, count: 11, fromTopics: true });
  const noTopic = reviewMentions({ topics: [{ keyword: "price", mentions: 3 }], texts: ["Removed our hot tubs fast", "hot day", "tub"] }, core);
  assert.equal(noTopic.fromTopics, false); assert.equal(noTopic.count, 1); assert.equal(noTopic.read, 3);
  assert.equal(reviewMentions({ error: "x" }, core), null); assert.equal(reviewMentions(rev, keywordCore("near me")), null);
  assert.equal(reviewMentions({ topics: [{ keyword: "junk", mentions: 7 }] }, keywordCore("junk removal near me")).count, 7);
  assert.equal(reviewMentions({ count: 3 }, core), null); // old saved data with no topics or text: unknown, not 0
  assert.equal(reviewMentions({ topics: [], texts: ["", "  "] }, core), null); // star-only reviews
});

test("website: links, service page, mentions", () => {
  const html = `<html><head><title>Junk Guys | McKinney</title><style>a{}</style><script>"<a href='/x/hot-tub/'>x</a>"</script></head><body>
    <a href="/services/hot-tub-removal/">Hot Tub Removal</a><a href="services/appliance-pickup">Appliances</a><a href="https://other.com/hot-tub">elsewhere</a>
    <a href="mailto:a@b.c">mail</a><!-- <a href="/hidden-refrigerator/">x</a> --><p>We haul fridges &amp; more in McKinney.</p></body></html>`;
  const pg = extractPage(html, "https://www.junkguys.com/");
  assert.equal(pg.title, "Junk Guys | McKinney");
  assert.deepEqual(pg.links.map(l => l.href), ["https://www.junkguys.com/services/hot-tub-removal/", "https://www.junkguys.com/services/appliance-pickup"]);
  assert.deepEqual(siteRelevance(pg, keywordCore("hot tub removal mckinney tx", { city: "McKinney" }), "McKinney"), { page: "https://www.junkguys.com/services/hot-tub-removal/", mentioned: true, city: true });
  assert.deepEqual(siteRelevance(pg, keywordCore("refrigerator pickup near me"), "Plano"), { page: null, mentioned: true, city: false });
  assert.deepEqual(siteRelevance(pg, keywordCore("piano movers"), ""), { page: null, mentioned: false, city: null });
  const home = extractPage(`<html><head><title>Junk Guys | Junk Removal in McKinney</title></head><body><a href="/about/">About</a></body></html>`, "https://junkguys.com/");
  assert.equal(siteRelevance(home, keywordCore("junk removal near me"), "").page, "https://junkguys.com/"); // homepage about the main service counts
  assert.equal(siteRelevance(home, keywordCore("hot tub removal"), "").page, null);
  assert.ok(sameSite("https://www.a.com/x", "http://a.com")); assert.ok(!sameSite("https://a.com", "https://b.com")); assert.ok(!sameSite("", "a.com"));
  assert.equal(hostOf("www.Example.com/x"), "example.com");
});

test("plan: what it takes to reach the top 3", () => {
  const comp = (o = {}) => ({ reviews: 400, newReviews: 30, mentions: 10, page: true, webRank: 4, webChecked: true, miles: 2, category: "Junk removal service", ...o });
  const you = { rank: null, reviews: 52, newReviews: 4, lastReviewDays: 30, mentions: 0, page: false, mentioned: true, webRank: null, webChecked: true, miles: 7, category: "Debris removal service" };
  const plan = keywordPlan(you, [comp(), comp({ miles: 0.8 }), comp({ miles: 5.2 })], { label: "hot tub" });
  assert.deepEqual(plan.map(x => x.key), ["category", "mentions", "reviews", "pace", "distance"]);
  assert.match(plan[0].text, /"Junk removal service".*"Debris removal service"/);
  assert.ok(!plan.some(x => x.key === "page" || x.key === "web"), "the website is never a reason on the cards");
  assert.match(plan[3].where, /about 1\.3 new reviews a month\. The top 3 get about 10\. Your last one was 30 days ago/);
  assert.match(plan[4].text, /7\.0 mi .* 0\.8 to 5\.2/);
  assert.equal(keywordPlan({ ...you, rank: 2 }, [comp()])[0].key, "hold");
  assert.match(keywordPlan({ ...you, rank: 2 }, [comp()], { coverage: 64 })[0].text, /64% of the area/);
  const even = keywordPlan({ ...comp(), rank: 9 }, [comp(), comp(), comp()]);
  assert.deepEqual(even.map(x => x.key), ["none"]);
  assert.deepEqual(keywordPlan(you, []), []);
  assert.ok(!keywordPlan({ ...you, page: "nosite" }, [comp()]).some(x => x.key === "page"));
  assert.ok(!keywordPlan({ ...you, webChecked: false }, [comp(), comp()]).some(x => x.key === "web")); // unknown is not a gap
  assert.ok(!keywordPlan({ ...you, webChecked: true, webRank: null }, [comp({ webRank: 2 }), comp({ webRank: 3 })], { term: "daycare allen tx" }).some(x => x.key === "web"), "web rank is never a reason");
  for (const it of keywordPlan(you, [comp(), comp({ miles: 0.8 }), comp({ miles: 5.2 })], { label: "hot tub" })) assert.ok(it.where && it.todo && !/[\u2013\u2014]/.test(it.where + it.todo), JSON.stringify(it));
});

test("gap report: Junk Guys case, ranked fixes with targets", () => {
  const C = (o) => ({ reviews: 469, newReviews: 20, mentions: 9, page: true, webRank: 3, webChecked: true, miles: 2, category: "Junk removal service", ...o });
  const you = (o) => ({ rank: null, reviews: 52, newReviews: 4, lastReviewDays: 30, mentions: 0, page: false, mentioned: false, webRank: null, webChecked: true, miles: 7, category: "Junk removal service", ...o });
  const kws = [
    { term: "junk removal near me", label: "junk removal", subject: "junk", you: you({ rank: 31, mentions: 3 }), comps: [C({ reviews: 143, miles: 2.2, mentions: 4, page: true }), C({ reviews: 1082, miles: 5.2, newReviews: 37 }), C({ reviews: 469, miles: 0.8 })] },
    { term: "hot tub removal mckinney tx", label: "hot tub removal", subject: "hot tub", you: you({ rank: 2, category: "Debris removal service" }), comps: [C({ reviews: 1144 }), C({ reviews: 363 })] },
    { term: "refrigerator pickup near me", label: "refrigerator pickup", subject: "refrigerator", you: you({ rank: 18, category: "Debris removal service" }), comps: [C({ reviews: 469, mentions: 12 }), C({ reviews: 1082, mentions: 6 }), C({ reviews: 143, mentions: 5 })] },
  ];
  const profile = { you: { reviews: 52, newReviews: 4, lastReviewDays: 30, posts: 18, lastPostDays: 2, photos: 30, photosCapped: true, rating: 4.7, replyPct: 90, unclaimed: false, hoursListed: true, website: true },
    comps: [{ reviews: 143, newReviews: 15, posts: 13, photos: 30, photosCapped: true, rating: 5, replyPct: 100, hoursListed: true, website: true },
            { reviews: 1082, newReviews: 37, posts: 12, photos: 30, photosCapped: true, rating: 4.9, replyPct: 100, website: true },
            { reviews: 469, newReviews: 20, posts: 21, photos: 30, photosCapped: true, rating: 5, replyPct: 100, website: true }] };
  const rep = gapReport(kws, profile, { city: "McKinney" });
  const keys = rep.fixes.map(f => f.key);
  assert.deepEqual(keys, ["category", "pace", "page", "reviews", "mentions", "rating", "distance"]);
  const f = k => rep.fixes.find(x => x.key === k);
  assert.match(f("category").problem, /"refrigerator pickup near me"/); assert.ok(!f("category").keywords.includes("hot tub removal mckinney tx")); // already top 3 there
  assert.match(f("reviews").title, /about 143 reviews/); assert.match(f("reviews").fix, /About 91 more/); assert.match(f("reviews").fix, /At 1\.3 a month .* about 6 years; at 6\.7 a month .* about 14 months/);
  assert.match(f("pace").problem, /about 1\.3 a month\. The top 3 get about 6\.7 a month\. The last one was 30 days ago/);
  assert.equal(f("pace").title, "Get at least 15 new reviews every month"); assert.match(f("pace").fix, /Minimum 15 new reviews every month\.$/);
  assert.match(f("page").title, /"junk removal" and "refrigerator pickup"/); assert.match(f("page").fix, /"Junk removal in McKinney"/);
  assert.match(f("mentions").problem, /"refrigerator" \(0 vs 5 to 12\)/);
  assert.equal(f("distance").info, true); assert.equal(rep.fixes[rep.fixes.length - 1].key, "distance");
  assert.ok(!keys.includes("posts") && !keys.includes("photos") && !keys.includes("replies")); // they keep pace there
  assert.deepEqual(rep.status.map(x => [x.rank, x.inTop3]), [[31, false], [2, true], [18, false]]);
  assert.ok(rep.status[1].holding.length === 0 && rep.status[2].holding.includes("category"));
  rep.fixes.forEach(x => { assert.ok(x.short.length <= 110, x.short); assert.ok(!/[–—]/.test(x.title + x.problem + x.fix + x.short)); });
});

test("gap report: unknowns never become gaps; basics come first", () => {
  const k = [{ term: "plumber", label: "plumber", you: { rank: 9, reviews: 10, newReviews: null, mentions: null, page: null, webChecked: false, miles: null, category: "" }, comps: [{ reviews: 300, newReviews: null }, { reviews: 250 }] }];
  const rep = gapReport(k, { you: { reviews: 10, unclaimed: true, website: false, hoursListed: null, posts: null, photos: null, rating: null, replyPct: null }, comps: [{ website: true, hoursListed: true }, {}] });
  assert.deepEqual(rep.fixes.map(f => f.key), ["claim", "website", "reviews"]);
  assert.match(rep.fixes[2].fix, /About 240 more/); assert.ok(!/a month/.test(rep.fixes[2].fix)); // no pace known: no made-up timeline
  const top = gapReport([{ term: "x", you: { rank: 1, reviews: 5 }, comps: [{ reviews: 500 }] }], { you: { reviews: 5, newReviews: 9 }, comps: [{ reviews: 500, newReviews: 9 }] });
  assert.deepEqual(top.fixes, []); assert.equal(top.status[0].inTop3, true);
  assert.deepEqual(gapReport([], {}), { status: [], fixes: [] });
});

test("action plan: review link", () => {
  assert.deepEqual(reviewLink({ place_id: "ChIJAllenHairStudio_0001" }), { url: "https://search.google.com/local/writereview?placeid=ChIJAllenHairStudio_0001", direct: true });
  assert.deepEqual(reviewLink({ place_id: "bad id", data_id: "0x1:0xff" }), { url: "https://maps.google.com/?cid=255", direct: false });
  assert.equal(reviewLink({ place_id: "short" }), null); assert.equal(reviewLink(null), null);
});

test("action plan: score measures the causes vs the top 3, not the rank", () => {
  const comps = [{ reviews: 400, newReviews: 20, posts: 12, photos: 30, photosCapped: true, replyPct: 100, rating: 4.9, unclaimed: false, website: true, hoursListed: true },
                 { reviews: 200, newReviews: 10, posts: 6, photos: 30, photosCapped: true, replyPct: 90, rating: 4.8, website: true }];
  const s1 = profileScore({ reviews: 150, newReviews: 3, posts: 0, photos: 7, photosCapped: false, replyPct: 33, rating: 4.5, unclaimed: false, website: false, hoursListed: true }, comps);
  const pts = Object.fromEntries(s1.parts.map(x => [x.key, x.points]));
  assert.deepEqual(pts, { reviews: 10, pace: 3, posts: 0, photos: 2, replies: 2, rating: 4, basics: 7 });
  assert.equal(s1.measured, 7); assert.ok(!s1.parts.some(x => x.key === "rank"), "rank is not part of the score");
  const full = profileScore(comps[0], comps); assert.ok(full.score >= 95, String(full.score));
  // too few parts known: no number
  const part = profileScore({ reviews: 300, rating: 5, unclaimed: false, website: true, hoursListed: true }, comps);
  assert.equal(part.score, null); assert.equal(part.enough, false); assert.equal(part.parts.find(x => x.key === "posts").points, null);
  // a strong profile that doesn't match the searches (no keyword in reviews, wrong category, no page) scores well below one that does
  const strong = { reviews: 400, newReviews: 20, posts: 12, photos: 30, photosCapped: true, replyPct: 100, rating: 4.9, unclaimed: false, website: true, hoursListed: true };
  const off = profileScore({ ...strong, rel: { mentions: 0, category: 0, site: 0 } }, comps), on = profileScore({ ...strong, rel: { mentions: 1, category: 1, site: 1 } }, comps);
  assert.ok(off.score <= 65 && on.score >= 95, `${off.score} vs ${on.score}`);
  assert.deepEqual(off.parts.slice(2, 5).map(x => x.key), ["mentions", "category", "site"]);
});

test("relevanceShares: keyword mentions, category match and website page vs the top 3", () => {
  const C = o => ({ mentions: 6, category: "Plumber", page: true, ...o });
  const r = relevanceShares([
    { term: "plumber", you: { mentions: 3, category: "Plumber", page: false }, comps: [C(), C({ mentions: 4 }), C({ mentions: 8 })] },
    { term: "water heater repair", you: { mentions: 0, category: "Contractor", categories: ["Contractor"], page: true }, comps: [C({ category: "Water heater installation service" }), C({ category: "Water heater installation service" }), C({ page: false })] },
  ]);
  assert.equal(r.you.mentions, (0.5 + 0) / 2); assert.equal(r.you.category, (1 + 0) / 2); assert.equal(r.you.site, (0 + 1) / 2);
  assert.ok(r.top3.mentions > 0.8 && r.top3.category > 0.8 && r.top3.site > 0.8, JSON.stringify(r.top3));
  assert.deepEqual(relevanceShares([]).you, { mentions: null, category: null, site: null, near: null });
  // primary category counts full, a secondary one half; distance vs the top 3's median
  const C2 = o => ({ mentions: 6, category: "Day care center", page: true, miles: 1, ...o });
  const r2 = relevanceShares([{ term: "daycare", you: { mentions: 6, category: "Preschool", categories: ["Preschool", "Day care center"], page: true, miles: 2 }, comps: [C2(), C2(), C2({ miles: 1.5 })] }]);
  assert.equal(r2.you.category, 0.5); assert.equal(r2.you.near, 0.5); assert.equal(r2.top3.category, 1);
});


test("action plan: quick wins, texts, topics, posts", () => {
  const rep = { fixes: [{ key: "page" }, { key: "category", data: { category: "Junk removal service" } }, { key: "pace", data: { perMonth: "6.7" } }, { key: "reviews" }, { key: "mentions", data: { label: "hot tub removal" } }, { key: "distance", info: true }] };
  const w = quickWins(rep, { reviewUrl: "https://x" });
  assert.deepEqual(w.map(x => x.key), ["category", "pace", "mentions"]);
  assert.match(w[0].title, /"Junk removal service"/); assert.match(w[1].how, /review QR code .* At least 15 new reviews every month\./); assert.ok(!/goal|30/.test(w[1].how)); assert.match(w[2].how, /include the words 'hot tub removal' in your review/);
  assert.deepEqual(quickWins({ fixes: [{ key: "pace", data: { perMonth: "3" } }] }).map(x => x.key), ["pace", "keep-posts", "keep-replies"]);
  assert.equal(quickWins({ fixes: [] }).length, 3);
  assert.equal(reviewRequestText({ name: "Junk Guys", label: "hot tub removal" }), 'Hi [first name], thanks for choosing Junk Guys! Would you leave us a quick Google review? If you can, include the words "hot tub removal" in your review. It helps other people find us. Here\'s the link: [review link]');
  assert.ok(!/the chiropractor we did/.test(reviewRequestText({ name: "Allen Chiro", label: "chiropractor" })));
  const t = topicsCompare({ topics: [{ keyword: "Price", mentions: 5 }, { keyword: "crew", mentions: 3 }] }, [{ topics: [{ keyword: "hot tub", mentions: 9 }, { keyword: "price", mentions: 4 }] }, { topics: [{ keyword: "Hot tub", mentions: 3 }] }, null]);
  assert.deepEqual(t.top3[0], { keyword: "hot tub", mentions: 12 }); assert.deepEqual(t.missing.map(x => x.keyword), ["hot tub"]); assert.equal(t.you[0].keyword, "price");
  assert.equal(topicsCompare(null, []).known, false);
  const p = postIdeas({ name: "Junk Guys", city: "McKinney", phone: "972-555-1234", services: ["hot tub removal", "Hot tub removal", "refrigerator pickup"] });
  assert.equal(p.length, 4); assert.equal(p[0].title, "Hot tub removal in McKinney"); assert.match(p[0].text, /^Looking for hot tub removal in McKinney\?/); assert.match(p[1].text, /A recent job in \[neighborhood\], McKinney/); assert.match(p[0].text, /Call 972-555-1234/);
  assert.match(postIdeas({ city: "Allen", services: ["chiropractor"] })[0].text, /^Looking for a chiropractor in Allen\?/);
  assert.match(postIdeas({ city: "Allen", services: ["emergency plumber"] })[0].text, /^Looking for an emergency plumber in Allen\?/);
  p.forEach(x => assert.ok(!/[–—]/.test(x.text + x.title)));
});

test("review mentions: last 90 days only, counted over every review in the window", () => {
  const core = keywordCore("bathroom remodeler near me");
  const rev = { windowDays: 90, textsComplete: true, topics: [{ keyword: "bathroom", mentions: 50 }], texts: ["they remodeled our bathroom", "great bathroom remodel", "", "kitchen looks great"] };
  assert.deepEqual(reviewMentions(rev, core), { topic: null, hits: 2, read: 4, count: 2, cityHits: null, city: "", fromTopics: false, windowDays: 90, complete: true }); // "remodeled our bathroom" counts; topics (all-time) ignored; star-only reviews count in the total
  assert.equal(reviewMentions({ windowDays: 90, texts: [] }, core).read, 0); // no reviews in 90 days: 0 of 0, not unknown
  assert.equal(reviewMentions({ windowDays: 90, textsComplete: false, texts: ["x"] }, core).complete, false);
  assert.equal(reviewMentions({ windowDays: 90 }, core), null);
  const withCity = reviewMentions({ windowDays: 90, texts: ["best bathroom remodel in allen", "bathroom remodel was great", "allen kitchen", "bathroom remodel, mckinney"] }, core, { city: "Allen" });
  assert.equal(withCity.hits, 3); assert.equal(withCity.cityHits, 1); assert.equal(withCity.city, "Allen");
});

test("90-day facts: recent rating and service+city mentions vs the top 3", () => {
  const comp = (o = {}) => ({ reviews: 100, newReviews: 9, mentions: 6, cityMentions: 4, rating90: 4.9, ...o });
  const you = { rank: 8, reviews: 100, newReviews: 9, mentions: 6, cityMentions: 0, city: "Allen", rating90: 4.2 };
  const plan = keywordPlan(you, [comp(), comp(), comp()], { label: "plumber" });
  const by = Object.fromEntries(plan.map(x => [x.key, x]));
  assert.match(by.citymentions.where, /mention "plumber" and "Allen" in the last 90 days: you have 0, the top 3 about 4/);
  assert.match(by.rating90.where, /average 4\.2 stars\. The top 3's average 4\.9/);
  const ok = keywordPlan({ ...you, cityMentions: 3, rating90: 4.8 }, [comp(), comp(), comp()], { label: "plumber" });
  assert.ok(!ok.some(x => x.key === "citymentions" || x.key === "rating90"));
  assert.ok(!keywordPlan({ ...you, rating90: null, cityMentions: null }, [comp()], {}).some(x => x.key === "rating90" || x.key === "citymentions"), "unknown is never a gap");
});

test("value: owner's numbers times the published top-3 lift", () => {
  const v = valueEstimate({ jobValue: 450, closeOf10: 6, calls: 40, bestRank: 13 });
  assert.deepEqual(v.money, { now: 40, extra: 37, jobs: 22, month: 9990, year: 119880, text: v.money.text });
  assert.equal(v.money.text, "If their Google calls rise the same way, 40 a month becomes about 77: about 37 more calls, 22 more jobs at 6 in 10, worth about $9,990 a month ($119,880 a year) at $450 a job.");
  assert.match(v.lift, /93% more calls/); assert.match(v.share, /12 to 15/);
  assert.equal(v.split, "The top 3 get about 44% of the clicks. Every business ranked 4th or lower shares about 8%."); assert.equal(v.inTop3, false);
  assert.equal(valueEstimate({ jobValue: 300, closeOf10: 5, calls: 7 }).money.jobs, 3.5); // 7 x 0.93 = 7 more calls, half become jobs
  assert.equal(valueEstimate({ jobValue: 300, closeOf10: 5 }).money, undefined); // no calls given: no dollar figure invented
  assert.equal(valueEstimate({ jobValue: "", closeOf10: 5, calls: 10 }).money, undefined);
  assert.equal(valueEstimate({ jobValue: 300, closeOf10: 11, calls: 10 }).money, undefined);
  assert.equal(valueEstimate({ bestRank: 2 }).inTop3, true);
});

test("review standard: minimum 15 a month", () => {
  assert.deepEqual(REVIEW_GOAL, { min: 15 });
  assert.equal(reviewGoalLine(9).head, "Review minimum: at least 15 new Google reviews every month."); assert.equal(reviewGoalLine(9).now, "Right now: about 3 a month.");
  assert.equal(reviewGoalLine(null).now, "");
  // under 15 a month is a gap even when the top 3 are slow too
  const k = [{ term: "x", you: { rank: 8, reviews: 100 }, comps: [{ reviews: 110 }] }];
  const slow = gapReport(k, { you: { reviews: 100, newReviews: 9 }, comps: [{ reviews: 110, newReviews: 6 }] });
  assert.ok(slow.fixes.some(f => f.key === "pace"));
  const fine = gapReport(k, { you: { reviews: 100, newReviews: 48 }, comps: [{ reviews: 110, newReviews: 30 }] });
  assert.ok(!fine.fixes.some(f => f.key === "pace")); // 16 a month, ahead of the top 3
});

test("whenToIso reads Outscraper date styles", () => {
  const now = Date.now();
  assert.equal(whenToIso("2026-11-20 10:00:00 UTC"), "2026-11-20T10:00:00.000Z");
  assert.equal(whenToIso(1764000000), whenToIso(1764000000000));
  assert.ok(Math.abs(Date.parse(whenToIso("2 weeks ago")) - (now - 14 * 86400000)) < 60000);
  assert.equal(whenToIso("nonsense"), null);
  assert.equal(whenToIso(""), null);
});

test("not replying to reviews is always a gap and always on the to-do list", () => {
  const C = (o) => ({ reviews: 300, newReviews: 20, mentions: 9, page: true, webRank: 3, webChecked: true, miles: 2, category: "Hair salon", ...o });
  const kws = [{ term: "hair salon", label: "hair salon", subject: "hair", you: { rank: 12, reviews: 20, newReviews: 2, lastReviewDays: 40, mentions: 0, page: false, webRank: null, webChecked: true, miles: 3, category: "Hair salon" }, comps: [C(), C(), C()] }];
  const comp = { reviews: 300, newReviews: 20, posts: 3, photos: 30, photosCapped: true, rating: 4.8, replyPct: 10, hoursListed: true, website: true };
  const you = { reviews: 20, newReviews: 2, lastReviewDays: 40, posts: 0, photos: 3, rating: 4.2, replyPct: 20, replyRead: 10, unclaimed: false, hoursListed: false, website: true };
  const run = y => gapReport(kws, { you: { ...you, ...y }, comps: [comp, { ...comp, replyPct: 0 }, { ...comp, replyPct: 20 }] }, { city: "Allen" });
  const r = run({}), f = r.fixes.find(x => x.key === "replies");
  assert.ok(f, "replies gap present even though the top 3 reply less: " + r.fixes.map(x => x.key));
  assert.match(f.problem, /20% of their reviews from the last 90 days \(2 of 10\)/); assert.ok(f.data.notResponding);
  assert.ok(!/[–—]/.test(f.title + f.problem + f.fix + f.short) && f.short.length <= 110, f.short);
  const wins = quickWins(r);
  assert.equal(wins.length, 3); assert.ok(wins.some(w => w.key === "replies"), "to-do list keeps replies: " + wins.map(w => w.key));
  assert.ok(!run({ replyPct: REPLY_MIN }).fixes.some(x => x.key === "replies"), "replying at the minimum, with top 3 lower, is no gap");
  assert.ok(!run({ replyPct: null }).fixes.some(x => x.key === "replies"), "unknown reply rate is never a gap");
});

test("bestCustomerSpot: picks the spot with the most homes within a mile, 1 to 5 mi out", () => {
  const lat = 33.1031, lng = -96.6706, at = (mi, deg, homes) => ({ ...offsetPoint(lat, lng, mi, deg), homes, people: homes * 2.5 });
  const r = bestCustomerSpot([at(3, 315, 4000), at(3.2, 320, 1000), at(2, 90, 3000), at(9, 0, 99999)], lat, lng);
  assert.equal(r.dir, "northwest"); assert.equal(r.mi, 3); assert.equal(r.homes, 5000); assert.equal(r.people, 12500);
  assert.equal(r.byDir.length, 8); assert.equal(r.byDir[1].dir, "east");
  assert.equal(bestCustomerSpot([at(9, 0, 500)], lat, lng), null, "nothing within reach");
  assert.equal(bestCustomerSpot([], lat, lng), null);
  const tie = bestCustomerSpot([at(1.5, 180, 100)], lat, lng); // both the 1 and 2 mile spots reach it; the closer one wins
  assert.equal(tie.dir, "south"); assert.equal(tie.mi, 1);
});

test("category gap: generic types like Area are ignored; a category they already have isn't 'missing'", () => {
  assert.equal(isRealCategory("Area"), false); assert.equal(isRealCategory("Plumber"), true);
  assert.deepEqual(normPlace({ title: "X", type: "Area", types: ["Area", "Plumber"] }).categories, ["Plumber"]);
  const C = o => ({ reviews: 100, category: "Plumber", ...o });
  const kw = (you) => [{ term: "plumber", label: "plumber", subject: "plumber", you: { rank: 26, reviews: 100, ...you }, comps: [C(), C(), C()] }];
  const prof = { you: { reviews: 100, website: true, unclaimed: false }, comps: [{ reviews: 100, website: true }] };
  const keys = you => gapReport(kw(you), prof).fixes.filter(f => f.key === "category");
  assert.equal(keys({ category: "Plumber", categories: ["Plumber", "Contractor"] }).length, 0, "primary already matches");
  assert.equal(keys({ category: "Area", categories: [] }).length, 0, "generic type is not a category to compare");
  const sec = keys({ category: "Contractor", categories: ["Contractor", "Plumber"] });
  assert.equal(sec.length, 1); assert.match(sec[0].title, /Make "Plumber" the primary category/);
  const miss = keys({ category: "Contractor", categories: ["Contractor"] });
  assert.equal(miss.length, 1); assert.match(miss[0].title, /Use the category "Plumber"/);
});

test("keyword ideas stay local: other states and business-name tails are dropped", () => {
  assert.equal(stateFromAddress("450 Century Blvd #250, Allen, TX 75013"), "tx");
  assert.equal(stateFromAddress("Allen, TX 75013, United States"), "tx");
  assert.equal(stateFromAddress("somewhere"), "");
  const raw = ["plumber chester va", "plumber richmond va", "plumber on the way", "plumber midlothian virginia", "plumber near me llc", "plumber near me within 5 mi",
    "plumber allen tx", "plumber near me", "emergency plumber", "plumber near me open now", "plumber mckinney texas"];
  assert.deepEqual(localSuggestions(raw, { state: "tx" }), ["plumber allen tx", "plumber near me", "emergency plumber", "plumber near me open now", "plumber mckinney texas"]);
  assert.deepEqual(localSuggestions(["plumber chester va", "plumber near me"], { state: "va" }), ["plumber chester va", "plumber near me"]);
});

test("reviews that name the job and the city", () => {
  assert.equal(reviewRequestText({ name: "Landry Plumbing", label: "plumber", city: "Allen" }), 'Hi [first name], thanks for choosing Landry Plumbing! Would you leave us a quick Google review? If you can, include the words "plumber" and "Allen" in your review. It helps other people find us. Here\'s the link: [review link]');
  const C = o => ({ reviews: 100, newReviews: 10, mentions: 9, ...o });
  const kws = [{ term: "plumber", label: "plumber", subject: "plumber", you: { rank: 12, reviews: 100, newReviews: 10, mentions: 1 }, comps: [C(), C(), C()] }];
  const r = gapReport(kws, { you: { reviews: 100, newReviews: 10, website: true, unclaimed: false }, comps: [C()] }, { city: "Allen" });
  const f = r.fixes.find(x => x.key === "mentions");
  assert.equal(f.title, "Get reviews that name the job and location");
  assert.match(f.fix, /mention the service and the city \("plumber" and "Allen"\)/);
  const w = quickWins(r).find(x => x.key === "mentions");
  assert.equal(w.title, 'Ask customers to mention "plumber" and "Allen"'); assert.match(w.how, /include the words 'plumber' and 'Allen'/);
});

test("directory check reads only what each result shows", () => {
  assert.deepEqual(phonesIn("Call (972) 555-1234 or 972.555.9999, +1 214-555-0000"), ["9725551234", "9725559999", "2145550000"]);
  assert.ok(namesBusiness("Landry Plumbing - Allen, TX - Yelp", "Landry Plumbing LLC")); assert.ok(!namesBusiness("Top 10 Best Plumbers in Allen", "Landry Plumbing LLC"));
  const yelp = DIRECTORIES[0], biz = { name: "Landry Plumbing LLC", phone: "(972) 555-1234", address: "1 Elm St, Allen, TX 75013" };
  assert.deepEqual(napFromResults(yelp, [{ link: "https://www.yelp.com/search?find_desc=landry", title: "Landry Plumbing near Allen" }], biz), { key: "yelp", name: "Yelp", listed: false }, "a search page isn't a listing");
  const bad = napFromResults(yelp, [{ link: "https://www.yelp.com/biz/landry-plumbing-allen", title: "Landry Plumbing - Allen, TX", snippet: "Allen, TX 75002 (972) 555-0000" }], biz);
  assert.equal(bad.phone, "differs"); assert.equal(bad.shownPhone, "9725550000"); assert.equal(bad.zip, "differs");
  const quiet = napFromResults(yelp, [{ link: "https://www.yelp.com/biz/landry-plumbing-allen", title: "Landry Plumbing" }], biz);
  assert.equal(quiet.phone, "unknown"); assert.equal(quiet.zip, "unknown");
  const sm = napSummary({ dirs: [bad, quiet, { key: "bbb", name: "BBB", listed: false }, { key: "x", name: "X", listed: null }] });
  assert.equal(sm.checked, 3); assert.equal(sm.listed, 2); assert.equal(sm.wrong.length, 1); assert.deepEqual(sm.missing, ["BBB"]);
  const r = gapReport([{ term: "plumber", label: "plumber", you: { rank: 12 }, comps: [{ reviews: 1 }] }], { you: { nap: sm, phone: biz.phone, website: true }, comps: [{}] });
  const f = r.fixes.find(x => x.key === "nap"); assert.ok(f && /Yelp shows \(972\) 555-0000/.test(f.problem), f && f.problem);
});

test("areaRanks: average rank across a scan, missing counts as 21", () => {
  const A = { k: "a", title: "A" }, B = { k: "b", title: "B" }, Y = { k: "y", title: "You Co", you: true };
  const r = areaRanks([[{ ...A, rank: 1 }, { ...B, rank: 2 }, { ...Y, rank: 5 }], [{ ...B, rank: 1 }, { ...A, rank: 3 }], null]);
  assert.equal(r.spots, 2, "a failed spot is left out");
  const by = Object.fromEntries(r.rows.map(x => [x.title, x]));
  assert.equal(by.A.avg, 2); assert.equal(by.B.avg, 1.5); assert.equal(by["You Co"].avg, 13); assert.equal(by["You Co"].top3, 0); assert.equal(by.A.top3, 2);
  assert.deepEqual(r.rows.map(x => x.title), ["B", "A", "You Co"]);
  const none = areaRanks([[{ ...A, rank: 1 }]], { youKey: "Me" }); assert.equal(none.rows.find(x => x.you).avg, 21);
});
