// OnCall Local Visibility Calculator: Cloudflare Worker (SerpApi edition).
// Serves the app page and a small JSON API. The SerpApi key stays here, never in the browser.
//
// Secrets / variables (Cloudflare dashboard > Worker > Settings > Variables and Secrets):
//   SERPAPI_KEY   (secret, required)
//   ACCESS_PIN    (secret, strongly recommended: anyone with the link could otherwise spend your searches)
//   OUTSCRAPER_KEY (secret, optional: claimed status, posts, photo count and owner replies; SerpApi is the backup)
//   SERPER_KEY    (secret, optional: map rank searches, map coverage, web rank and keyword ideas go through
//                  Serper, which is much cheaper; SerpApi is used automatically if it's missing or fails)
// Optional KV binding:  PROSPECTS  (saved prospects on every device + 7-day cache of competitor details)
// Optional:             DETAILS_CACHE_DAYS (default 7)
// Test-only overrides:  OUTSCRAPER_BASE, SERPER_BASE, SERPAPI_BASE, CENSUS_BASE, NOMINATIM_BASE, ALLOW_LINK_HOST, ALLOW_PRIVATE_FETCH

import qrcode from "qrcode-generator";
import { parseLocal, findTarget, matchScore, normalizeUrl, parseMapsUrl, LINK_HOSTS, haversineMi,
  countRecent, replyRate, WINDOW_DAYS, PHOTO_CAP, cleanSuggestions, localSuggestions, US_STATES, DIRECTORIES, napFromResults, whenToIso, keywordCore, extractPage, siteRelevance, sameSite, hostOf, hasAllStems, bestCustomerSpot } from "./core.js";
import PAGE_HTML from "./page.html";
const BUILD = typeof __BUILD__ === "string" ? __BUILD__ : "dev";
// The page knows which build it is, so an open tab can tell when a newer version is live.
const PAGE_SERVED = PAGE_HTML.split("__PAGE_BUILD__").join(BUILD.split(" ")[0]);
import CORE_SRC from "./core.js.txt";

const SERP_BASE = "https://serpapi.com";
const SERPER_BASE = "https://google.serper.dev";
const OUTSCRAPER_BASE = "https://api.app.outscraper.com";
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        return new Response(PAGE_SERVED, { headers: {
          "content-type": "text/html; charset=utf-8", "cache-control": "no-cache",
          "x-frame-options": "DENY", "referrer-policy": "no-referrer",
          "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'",
        } });
      }
      if (request.method === "GET" && url.pathname === "/core.js") {
        return new Response(CORE_SRC, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" } });
      }
      if (url.pathname === "/api/health") {
        return json({ ok: true, build: typeof __BUILD__ === "string" ? __BUILD__ : "dev", hasKey: Boolean(env.SERPAPI_KEY || env.SERPER_KEY), hasSerpApi: Boolean(env.SERPAPI_KEY), hasSerper: Boolean(env.SERPER_KEY), hasOutscraper: Boolean(env.OUTSCRAPER_KEY), pinRequired: Boolean(env.ACCESS_PIN), hasKV: Boolean(env.PROSPECTS),
          windowDays: WINDOW_DAYS, photoCap: PHOTO_CAP });
      }
      if (request.method === "GET" && /^\/r\/[a-z0-9]{10}$/.test(url.pathname)) return servedReport(url.pathname.slice(3), env);
      if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
      if (env.ACCESS_PIN && !safeEqual(request.headers.get("x-access-pin") || "", env.ACCESS_PIN)) {
        return json({ error: "Wrong or missing PIN.", code: "pin" }, 401);
      }
      const body = request.method === "POST" ? await readJson(request) : {};
      const ctx = { env, searches: 0, serper: 0, outscraper: 0, serperNote: null };
      let out;
      switch (url.pathname) {
        case "/api/fromurl": out = await apiFromUrl(body, ctx); break;
        case "/api/find": out = await apiFind(body, ctx); break;
        case "/api/keyword": out = await apiKeyword(body, ctx); break;
        case "/api/details": out = await apiDetails(body, ctx); break;
        case "/api/rank": out = await apiRank(body, ctx); break;
        case "/api/geocode": out = await apiGeocode(body, env); break;
        case "/api/spot": out = await apiSpot(body, env); break;
        case "/api/account": out = await apiAccount(ctx); break;
        case "/api/suggest": out = await apiSuggest(body, ctx); break;
        case "/api/web": out = await apiWeb(body, ctx); break;
        case "/api/selftest": out = await apiSelftest(body, ctx); break;
        case "/api/prospects": out = await apiProspects(request, body, env, url); break;
        case "/api/pulls": out = await apiPulls(request, body, env, url); break;
        case "/api/qr": out = apiQr(body, url.host); break;
        case "/api/report": out = await apiReport(body, env); break;
        case "/api/nap": out = await apiNap(body, ctx); break;
        default: return json({ error: "Unknown endpoint." }, 404);
      }
      if (out && typeof out === "object" && !Array.isArray(out)) {
        out.searches = (out.searches || 0) + ctx.searches; out.serper = (out.serper || 0) + ctx.serper; out.outscraper = (out.outscraper || 0) + ctx.outscraper;
        if (ctx.serperNote) out.serperNote = ctx.serperNote;
      }
      return json(out);
    } catch (e) {
      return json({ error: e.publicMessage || "Something went wrong on the server.", code: e.code || "server", detail: String(e.message || e).slice(0, 300) }, e.status || 500);
    }
  },
};

/* ======================= handlers ======================= */

// Prospect from their Google Maps / Business Profile link.
async function apiFromUrl(body, ctx) {
  const start = normalizeUrl(clean(body.url, 2000), ctx.env.ALLOW_LINK_HOST);
  if (!start) throw userErr("That doesn't look like a Google Maps link. In Google Maps, open the business, tap Share, then Copy link.", 400, "badurl");
  const { info, hops } = await resolveMapsLink(start, ctx.env);
  const pin = info.lat !== null ? { lat: info.lat, lng: info.lng, precise: info.precise } : null;

  // Best case: the link carries Google's CID, which identifies the listing exactly.
  if (info.cid) {
    const p = await placeByCid(ctx, info.cid);
    if (p) return { business: withPin(p, pin), parsed: { ...info, pin }, hops, candidates: [] };
  }
  if (!info.name) throw userErr("Couldn't read the business from that link. Try the Share link from the Google Maps app, or type the name and city.", 422, "noname");
  const places = (await mapsSearch(ctx, info.name, pin ? `@${pin.lat},${pin.lng},15z` : null)).filter(p => !p.sponsored);
  const scored = places.map(p => ({ p, s: matchScore({ title: info.name }, p) })).sort((a, b) => b.s - a.s || a.p.rank - b.p.rank);
  const best = scored[0] && scored[0].s >= 60 ? scored[0].p : null;
  return { business: best ? withPin(best, pin) : null, parsed: { ...info, pin }, hops, candidates: best ? [] : places.slice(0, 8) };
}

// Prospect by name + city (fallback when there's no link).
async function apiFind(body, ctx) {
  const query = clean(body.query, 200);
  if (!query) throw userErr("Type a business name and city.", 400, "input");
  const places = await mapsSearch(ctx, query, null);
  return { query, candidates: places.filter(p => !p.sponsored).slice(0, 10) };
}
// One listing by its CID: Serper first, SerpApi if Serper fails.
async function placeByCid(ctx, cid) {
  return viaSerper(ctx, async () => {
    const j = await serper(ctx, "maps", { cid: String(cid), gl: "us", hl: "en" });
    const list = (Array.isArray(j.places) ? j.places : j.place ? [j.place] : []).map((x, i) => fromSerper(x, i + 1));
    const hit = list.find(x => String(x.data_cid || "") === String(cid)) || (list.length === 1 ? list[0] : null);
    if (!hit) throw userErr("Serper didn't return that listing.", 404, "serper");
    return parseLocal({ local_results: [hit] })[0] || null;
  }, async () => parseLocal(await serp(ctx, { engine: "google_maps", data_cid: cid, hl: "en" }))[0] || null);
}
// A Maps search by name (optionally near a spot): Serper first, SerpApi if Serper fails.
async function mapsSearch(ctx, q, ll) {
  return viaSerper(ctx, async () => {
    const j = await serper(ctx, "maps", { q, ...(ll ? { ll } : {}), gl: "us", hl: "en" });
    return parseLocal({ local_results: (Array.isArray(j.places) ? j.places : []).map((x, i) => fromSerper(x, i + 1)) });
  }, async () => parseLocal(await serp(ctx, { engine: "google_maps", type: "search", q, ...(ll ? { ll } : {}), hl: "en" })));
}

// One keyword from one spot: the prospect's rank and the top 3 in the map pack, with distance from the spot.
async function apiKeyword(body, ctx) {
  const term = clean(body.term, 120);
  const at = point(body);
  const target = targetFrom(body.target);
  if (!term) throw userErr("Enter a keyword.", 400, "input");
  if (!target) throw userErr("Pick the business first.", 400, "input");
  const zoom = Math.max(11, Math.min(17, Math.round(num(body.zoom) ?? 14)));
  const depth = Math.max(20, Math.min(40, Math.round(num(body.depth) ?? 30)));
  const places = await mapsResults(ctx, { q: term, ll: `@${at.lat},${at.lng},${zoom}z` }, depth);
  const withDist = p => p && ({ ...p, miles: haversineMi(at, { lat: p.lat, lng: p.lng }) });
  const organic = places.filter(p => !p.sponsored);
  const hit = findTarget(target, places);
  await Promise.all([...organic.slice(0, 3), hit.result].filter(Boolean).map(p => ensureDataId(ctx, p)));
  return {
    term, at, zoom,
    rank: hit.rank, matched: dropUnknown(withDist(hit.result)),
    top3: organic.slice(0, 3).map(withDist),
    checked: organic.length, depth, widenedZoom: places.widened || null,
    list: body.full ? places.slice(0, depth + 5).map(withDist) : undefined, // + room for ads, which don't count
  };
}

// Fields a source didn't report shouldn't overwrite what's known about the prospect.
function dropUnknown(p) { if (!p) return p; const o = {}; for (const [k, v] of Object.entries(p)) if (v !== null && v !== undefined && v !== "") o[k] = v; return o; }
// Google Maps results for a search, up to `depth` organic listings. SerpApi returns 20 per page
// (start = 0, 20, ...), so 30 takes 2 searches. Pages are fetched together and numbered in order.
async function mapsResults(ctx, { q, ll }, depth) {
  return viaSerper(ctx, () => mapsSerper(ctx, { q, ll }, depth), () => mapsSerpApi(ctx, { q, ll }, depth));
}
const keepDepth = (places, depth) => { let n = 0; return places.filter(p => p.sponsored || ++n <= depth); }; // keep ads (flagged), stop after `depth` organic
async function mapsSerpApi(ctx, { q, ll }, depth) {
  const pages = Math.ceil(depth / 20);
  const jsons = await Promise.all(Array.from({ length: pages }, (_, i) =>
    serp(ctx, { engine: "google_maps", type: "search", q, ll, hl: "en", start: i ? i * 20 : undefined }, i > 0)));
  const all = [];
  for (const j of jsons) for (const it of (Array.isArray(j.local_results) ? j.local_results : [])) all.push({ ...it, position: all.length + 1 });
  return keepDepth(parseLocal({ local_results: all }), depth);
}
// Serper pages hold up to 20 places; ask for the next page only when it's needed.
// In small towns a tight map view can hold only a handful of businesses, while Google on a phone widens the map
// to show a full list. So when the first view comes back short, widen it (13z, 12z, 11z) and use the widest one.
const MIN_FULL = 10;
async function mapsSerper(ctx, { q, ll }, depth) {
  const m = /^@(-?[\d.]+),(-?[\d.]+),(\d+(?:\.\d+)?)z$/.exec(String(ll || ""));
  const zooms = m ? [+m[3], 13, 12, 11].filter((z, i, a) => i === 0 || (z < a[0] && a.indexOf(z) === i)) : [null];
  let best = null;
  for (const z of zooms) {
    const view = z === null ? ll : `@${m[1]},${m[2]},${z}z`;
    const got = await mapsSerperView(ctx, { q, ll: view }, depth);
    const organic = got.filter(p => !p.sponsored).length;
    if (!best || organic > best.organic) best = { got, organic, zoom: z };
    if (organic >= Math.min(depth, MIN_FULL)) break;
  }
  const out = best.got;
  if (best.zoom !== null && m && best.zoom !== +m[3]) out.widened = best.zoom; // the map view had to be widened to find enough businesses
  return out;
}
async function mapsSerperView(ctx, { q, ll }, depth) {
  const all = [];
  for (let page = 1; page <= 4; page++) {
    const j = await serper(ctx, "maps", { q, ll, gl: "us", hl: "en", page });
    const list = Array.isArray(j.places) ? j.places : [];
    for (const it of list) all.push(fromSerper(it, all.length + 1));
    if (!list.length || list.length < 10 || parseLocal({ local_results: all }).filter(p => !p.sponsored).length >= depth) break;
  }
  return keepDepth(parseLocal({ local_results: all }), depth);
}
// Serper place -> the SerpApi shape the rest of the code reads.
function fromSerper(it, position) {
  const o = it && typeof it === "object" ? it : {};
  return { _serper: true, position, title: o.title, address: o.address, rating: o.rating, reviews: o.ratingCount ?? o.reviews,
    type: o.type || o.category, types: Array.isArray(o.types) ? o.types : undefined, website: o.website, phone: o.phoneNumber || o.phone,
    data_id: /^0x[0-9a-f]+:0x[0-9a-f]+$/i.test(String(o.fid || "")) ? o.fid : undefined, place_id: o.placeId, data_cid: o.cid != null ? String(o.cid) : undefined,
    gps_coordinates: { latitude: o.latitude, longitude: o.longitude }, hours: o.openingHours, sponsored: Boolean(o.sponsored) };
}
// Serper gives a CID but not always the listing ID SerpApi needs for reviews, posts and photos.
async function ensureDataId(ctx, p) {
  if (!p || p.data_id || !/^\d{1,20}$/.test(p.cid || "")) return p;
  const kv = ctx.env.PROSPECTS, key = "cid:" + p.cid;
  let id = kv ? await kv.get(key).catch(() => null) : null;
  if (!id) {
    const isId = x => /^0x[0-9a-f]+:0x[0-9a-f]+$/i.test(String(x || ""));
    const found = await placeByCid(ctx, p.cid).catch(() => null);
    id = found && isId(found.data_id) ? found.data_id : null;
    if (found && !p.place_id && found.place_id) p.place_id = found.place_id;
    if (!id && ctx.env.SERPER_KEY) { // Serper answered without the ID: ask SerpApi once (if it has searches left)
      const j = await serp(ctx, { engine: "google_maps", data_cid: p.cid, hl: "en" }, true).catch(() => ({}));
      id = j.place_results && isId(j.place_results.data_id) ? j.place_results.data_id : null;
    }
    if (id && kv) await kv.put(key, id, { expirationTtl: 180 * 86400 }).catch(() => {});
  }
  if (id) p.data_id = id;
  return p;
}

// Posts, recent reviews and photos for one listing. Cached for 7 days so repeat competitors are free.
async function apiDetails(body, ctx) {
  const dataId = clean(body.data_id, 120);
  if (!/^0x[0-9a-f]+:0x[0-9a-f]+$/i.test(dataId)) throw userErr("Missing listing ID.", 400, "input");
  const kv = ctx.env.PROSPECTS, key = "d3:" + dataId; // d3: review text for every review in the last 90 days
  if (kv && !body.fresh) {
    const hit = await kv.get(key, "json").catch(() => null);
    if (hit && !(ctx.env.OUTSCRAPER_KEY && !hit.osStatus)) return { ...hit, cached: true }; // refetch old entries once Outscraper is set up
  }
  // Outscraper (if set up) gives claimed status, posts, photo count and owner replies in one go.
  const osP = ctx.env.OUTSCRAPER_KEY ? outscraperProfile(ctx, dataId).catch(e => ({ error: e.publicMessage || "Outscraper unavailable." })) : Promise.resolve(null);
  const [reviews, os] = await Promise.all([
    viaSerper(ctx, () => recentReviewsSerper(ctx, { fid: dataId, cid: cidFrom(dataId), placeId: clean(body.place_id, 200) }), () => recentReviews(ctx, dataId))
      .catch(e => ({ error: e.publicMessage || "Reviews unavailable.", code: e.code })),
    osP,
  ]);
  const [posts, photos] = await Promise.all([
    os && os.posts ? os.posts : recentPosts(ctx, dataId).catch(e => ({ error: e.publicMessage || "Posts unavailable." })),
    os && os.photos ? os.photos : photoCount(ctx, dataId).catch(e => ({ error: e.publicMessage || "Photos unavailable." })),
  ]);
  if (os && !os.error && !reviews.error && (reviews.replyPct === null || reviews.replyPct === undefined) && os.replyPct !== null) {
    reviews.replyPct = os.replyPct; reviews.replyRead = os.replyRead; reviews.replySource = "outscraper";
  }
  // A hard account problem should stop the run, not show up as a blank cell.
  for (const r of [reviews, posts, photos]) if (r.code && ["serpauth", "noquota", "nokey"].includes(r.code)) throw userErr(r.error, 402, r.code);
  const claimed = os && !os.error && typeof os.claimed === "boolean" ? os.claimed : null;
  const out = { data_id: dataId, reviews, posts, photos, claimed, osStatus: os ? (os.error ? { error: os.error } : { ok: true }) : null, fetchedAt: new Date().toISOString(), windowDays: WINDOW_DAYS };
  const ok = !reviews.error && !posts.error && !photos.error;
  if (kv && !reviews.error) { // keep good review data even when posts/photos failed, just for a shorter time
    const days = ok ? Math.max(1, Math.min(30, num(ctx.env.DETAILS_CACHE_DAYS) ?? 7)) : 1;
    await kv.put(key, JSON.stringify(out), { expirationTtl: Math.round(days * 86400) }).catch(() => {});
  }
  return { ...out, cached: false };
}

async function recentReviews(ctx, dataId) {
  let token = null, read = [], complete = false, pages = 0, count = 0, total = null, topics = null;
  while (pages < 3) {
    const q = { engine: "google_maps_reviews", data_id: dataId, sort_by: "newestFirst", hl: "en", num: 20 };
    if (token) q.next_page_token = token;
    let j;
    try { j = await serp(ctx, q, true); }
    catch (e) { // some accounts/pages reject num; retry once with the default page size
      if (e.code !== "serp" || !/num/i.test(e.message)) throw e;
      delete q.num; j = await serp(ctx, q, true);
    }
    pages++;
    if (j.place_info && total === null) total = toInt(j.place_info.reviews);
    if (!topics && Array.isArray(j.topics)) topics = j.topics.filter(t => t && t.keyword).slice(0, 40).map(t => ({ keyword: clean(String(t.keyword), 60), mentions: toInt(t.mentions) ?? 0 }));
    const list = Array.isArray(j.reviews) ? j.reviews : [];
    read = read.concat(list);
    const c = countRecent(read, "iso_date");
    count = c.count; complete = c.complete;
    token = j.serpapi_pagination && j.serpapi_pagination.next_page_token;
    if (complete || !token || !list.length) { complete = complete || !token; break; }
  }
  return reviewSummary(read, { complete, total, topics, source: "serpapi" });
}
// Same summary from either source: count, reply rate, and the text of every review in the window,
// so each keyword can count the reviews from the last 90 days that mention its subject.
function reviewSummary(read, { complete, total = null, topics = null, source }) {
  const inWindow = read.filter(r => { const d = daysAgoIso(r && r.iso_date); return d !== null && d <= WINDOW_DAYS; });
  const rr = replyRate(read.slice(0, 20)), c = countRecent(read, "iso_date");
  const texts = inWindow.slice(0, 300).map(r => String(r?.extracted_snippet?.original || r?.snippet || "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 600));
  return { count: c.count, capped: !complete, read: read.length, total, replyPct: rr ? rr.pct : null, replyRead: rr ? rr.read : 0, topics: topics || [],
    texts, windowDays: WINDOW_DAYS, textsComplete: Boolean(complete), source,
    lastReviewDays: c.newestDays === null ? null : Math.round(c.newestDays) };
}
function daysAgoIso(iso) { const t = Date.parse(iso || ""); return isNaN(t) ? null : (Date.now() - t) / 86400000; }
function cidFrom(dataId) { const m = /:0x([0-9a-f]{1,16})$/i.exec(dataId || ""); try { return m ? BigInt("0x" + m[1]).toString() : undefined; } catch { return undefined; } }
// Serper: newest reviews first, page by page, until we pass 90 days (cap 15 pages).
async function recentReviewsSerper(ctx, { fid, cid, placeId }) {
  const id = {}; if (fid) id.fid = fid; else if (placeId) id.placeId = placeId; else if (cid) id.cid = cid;
  if (!Object.keys(id).length) throw userErr("Missing listing ID.", 400, "input");
  let token = null, read = [], complete = false, topics = null, total = null, sawResponseField = false;
  for (let page = 0; page < 15; page++) {
    const j = await serper(ctx, "reviews", { ...id, sortBy: "newest", gl: "us", hl: "en", ...(token ? { nextPageToken: token } : {}) });
    const list = Array.isArray(j.reviews) ? j.reviews : [];
    if (list.length && !list.some(r => r && !isNaN(Date.parse(r.isoDate || "")))) throw userErr("Serper reviews came back without dates.", 502, "serper");
    if (list.some(r => r && "response" in r)) sawResponseField = true;
    read = read.concat(list.map(r => ({ iso_date: r.isoDate, snippet: r.snippet || "", rating: r.rating, response: r.response && (r.response.snippet || r.response.text) ? { snippet: r.response.snippet || r.response.text } : undefined })));
    if (!topics && Array.isArray(j.topics)) topics = j.topics.filter(t => t && (t.keyword || t.name)).slice(0, 40).map(t => ({ keyword: clean(String(t.keyword || t.name), 60), mentions: toInt(t.mentions ?? t.count) ?? 0 }));
    if (total === null) total = toInt(j.place && (j.place.ratingCount ?? j.place.reviews)) ?? null;
    complete = countRecent(read, "iso_date").complete;
    token = j.nextPageToken || null;
    if (complete || !token || !list.length) { complete = complete || !token || !list.length; break; }
  }
  const sum = reviewSummary(read, { complete, total, topics, source: "serper" });
  // Serper doesn't always include owner replies. If no review carried the field, the reply rate is unknown, not 0%.
  if (!sawResponseField) { sum.replyPct = null; sum.replyRead = 0; }
  return sum;
}

// Outscraper: one place lookup (claimed, photos, posts) and the 10 newest reviews (owner replies).
async function outscraper(ctx, path, params, timeout = 45000) {
  if (!ctx.env.OUTSCRAPER_KEY) throw userErr("No Outscraper key set.", 500, "nooutscraper");
  const u = new URL((ctx.env.OUTSCRAPER_BASE || OUTSCRAPER_BASE) + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, String(v));
  let r;
  try { r = await fetchT(u.href, { headers: { "X-API-KEY": ctx.env.OUTSCRAPER_KEY } }, timeout); ctx.outscraper++; }
  catch { throw userErr("Outscraper didn't answer in time.", 504, "ostimeout"); }
  const j = await r.json().catch(() => null);
  if (r.status === 401 || r.status === 403) throw userErr("Outscraper rejected the key. Check OUTSCRAPER_KEY in the Worker settings.", 502, "osauth");
  if (r.status === 402) throw userErr("Outscraper needs credits or a payment method.", 402, "osquota");
  if (!r.ok || !j || j.error) throw userErr("Outscraper: " + String((j && (j.errorMessage || j.error)) || r.status).slice(0, 140), 502, "outscraper");
  if (String(j.status || "").toLowerCase() === "pending") throw userErr("Outscraper is still working on it. Try again in a minute.", 504, "ospending");
  return j;
}
const firstPlace = j => { let d = j && j.data; while (Array.isArray(d)) d = d[0]; return d && typeof d === "object" ? d : null; };
async function outscraperProfile(ctx, dataId) {
  const [place, rvPlace] = await Promise.all([
    outscraper(ctx, "/maps/search-v3", { query: dataId, limit: 1, async: false, language: "en" }).then(firstPlace),
    outscraper(ctx, "/maps/reviews-v3", { query: dataId, reviewsLimit: 10, limit: 1, sort: "newest", async: false, language: "en" }).then(firstPlace).catch(() => null),
  ]);
  const p = place || rvPlace;
  if (!p) throw userErr("Outscraper found no listing.", 404, "outscraper");
  const out = { claimed: typeof p.verified === "boolean" ? p.verified : null, posts: null, photos: null, replyPct: null, replyRead: 0 };
  const pc = toInt(p.photos_count ?? p.photo_count);
  if (pc !== null) out.photos = { count: pc, capped: false, source: "outscraper" };
  if (Array.isArray(p.posts)) {
    const items = p.posts.map(x => ({ posted_at: whenToIso(x && (x.post_datetime_utc || x.datetime_utc || x.post_date || x.date || x.timestamp || x.time || x.created)) }));
    const c = countRecent(items, "posted_at");
    out.posts = { count: c.count, capped: false, lastPostDays: c.newestDays === null ? null : Math.round(c.newestDays), seen: items.length, source: "outscraper" };
  }
  const rv = rvPlace && Array.isArray(rvPlace.reviews_data) ? rvPlace.reviews_data : null;
  if (rv && rv.length) {
    const answered = rv.filter(r => r && r.owner_answer && String(r.owner_answer).trim()).length;
    out.replyPct = Math.round(answered / rv.length * 100); out.replyRead = rv.length;
  }
  return out;
}
async function recentPosts(ctx, dataId) {
  let token = null, all = [], pages = 0, complete = false;
  while (pages < 3) {
    const q = { engine: "google_maps_posts", data_id: dataId };
    if (token) q.next_page_token = token;
    const j = await serp(ctx, q, true);
    pages++;
    const list = Array.isArray(j.posts) ? j.posts : [];
    all = all.concat(list);
    const c = countRecent(all, "posted_at");
    token = j.serpapi_pagination && j.serpapi_pagination.next_page_token;
    if (c.complete || !token || !list.length) { complete = c.complete || !token; break; }
  }
  const c = countRecent(all, "posted_at");
  return { count: c.count, capped: !complete, lastPostDays: c.newestDays === null ? null : Math.round(c.newestDays), seen: all.length };
}

async function photoCount(ctx, dataId) {
  let token = null, n = 0, pages = 0;
  const maxPages = Math.ceil(PHOTO_CAP / 10);
  while (pages < maxPages) {
    const q = { engine: "google_maps_photos", data_id: dataId, hl: "en" };
    if (token) q.next_page_token = token;
    const j = await serp(ctx, q, true);
    pages++;
    const list = Array.isArray(j.photos) ? j.photos : [];
    n += list.length;
    token = j.serpapi_pagination && j.serpapi_pagination.next_page_token;
    if (!token || !list.length) return { count: n, capped: false };
  }
  return { count: Math.min(n, PHOTO_CAP), capped: Boolean(token) };
}

// Rank only (used by the map scan).
async function apiRank(body, ctx) {
  const term = clean(body.term, 120), at = point(body), target = targetFrom(body.target);
  if (!term || !target) throw userErr("Missing keyword or business.", 400, "input");
  const places = await mapsResults(ctx, { q: term, ll: `@${at.lat},${at.lng},14z` }, 20);
  const hit = findTarget(target, places);
  return { rank: hit.rank, checked: places.filter(p => !p.sponsored).length };
}

// Address -> coordinates. US Census first (free, no key), OpenStreetMap as fallback.
async function apiGeocode(body, env) {
  const address = clean(body.address, 300);
  if (!address) throw userErr("Enter an address.", 400, "input");
  try {
    const r = await fetchT((env.CENSUS_BASE || "https://geocoding.geo.census.gov") + "/geocoder/locations/onelineaddress?" +
      new URLSearchParams({ address, benchmark: "Public_AR_Current", format: "json" }), {}, 12000);
    if (r.ok) { const m = (await r.json())?.result?.addressMatches?.[0]; if (m?.coordinates) return { lat: m.coordinates.y, lng: m.coordinates.x, label: m.matchedAddress, source: "US Census" }; }
  } catch (_) {}
  try {
    const r = await fetchT((env.NOMINATIM_BASE || "https://nominatim.openstreetmap.org") + "/search?" +
      new URLSearchParams({ q: address, format: "jsonv2", limit: "1", countrycodes: "us" }),
      { headers: { "user-agent": "OnCallLocal-VisibilityCalculator/2.0 (info@oncalllocal.com)" } }, 12000);
    if (r.ok) { const j = await r.json(); if (Array.isArray(j) && j[0]) return { lat: +j[0].lat, lng: +j[0].lon, label: j[0].display_name, source: "OpenStreetMap" }; }
  } catch (_) {}
  throw userErr("Couldn't find that address. Add the city and ZIP, or use your current location.", 404, "geocode");
}

// Most populated spot 1 to 5 miles from the business, from 2020 Census block groups (free, no key).
const TIGER_BASE = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer/8/query";
async function censusBlocks(lat, lng, reachMi, env) {
  const dLat = reachMi / 69, dLng = reachMi / (69 * Math.cos(lat * Math.PI / 180)), out = [];
  for (let offset = 0, page = 0; page < 10; page++) {
    const q = new URLSearchParams({ where: "1=1", geometry: [lng - dLng, lat - dLat, lng + dLng, lat + dLat].map(v => v.toFixed(5)).join(","),
      geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects", outFields: "HU100,POP100,INTPTLAT,INTPTLON",
      returnGeometry: "false", resultOffset: String(offset), resultRecordCount: "1000", f: "json" });
    let j;
    try { const r = await fetchT((env.TIGER_BASE || TIGER_BASE) + "?" + q, {}, 20000); j = r.ok ? await r.json() : null; } catch { j = null; }
    if (!j || j.error || !Array.isArray(j.features)) throw userErr("Couldn't load Census data right now. Pick the direction yourself.", 502, "census");
    for (const f of j.features) { const a = f.attributes || {}; out.push({ lat: parseFloat(a.INTPTLAT), lng: parseFloat(a.INTPTLON), homes: toInt(a.HU100) || 0, people: toInt(a.POP100) || 0 }); }
    if (!j.exceededTransferLimit || !j.features.length) break;
    offset += j.features.length;
  }
  return out;
}
async function apiSpot(body, env) {
  const lat = num(body.lat), lng = num(body.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw userErr("Missing the business location.", 400, "input");
  const maxMi = 5, radiusMi = 1, kv = env.PROSPECTS, key = `spot1:${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (kv) { const hit = await kv.get(key, "json").catch(() => null); if (hit) return { ...hit, cached: true }; }
  const blocks = await censusBlocks(lat, lng, maxMi + radiusMi + 0.3, env);
  const best = bestCustomerSpot(blocks, lat, lng, { maxMi, radiusMi });
  const out = { best, blocks: blocks.length, source: "2020 Census", maxMi };
  if (kv) await kv.put(key, JSON.stringify(out), { expirationTtl: 180 * 86400 }).catch(() => {});
  return { ...out, cached: false };
}

// Online report: a read-only copy of the printed pages, saved when the flyer is printed, at /r/<10-letter id>.
// The id is random (50 bits), so the page can only be found from the printed link or QR code.
const REPORT_STYLE = (/<style>([\s\S]*?)<\/style>/.exec(PAGE_HTML) || [, ""])[1];
const REPORT_DAYS = 365;
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export function sanitizeReportHtml(html) {
  return String(html || "")
    .replace(/<\s*(script|iframe|object|textarea|select|noscript|template|title)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*\/?\s*(script|iframe|object|embed|link|meta|base|form|input|button|textarea|select|noscript|template|title)\b[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src|xlink:href)\s*=\s*("|')\s*(javascript|vbscript|data:text\/html)[^"']*\2/gi, "$1=$2#$2")
    .replace(/<\s*flyer-front[\s\S]*?<\/\s*flyer-front\s*>/gi, "");
}
async function apiReport(body, env) {
  const id = String(body.id || ""), kv = env.PROSPECTS;
  if (!/^[a-z0-9]{10}$/.test(id)) throw userErr("Bad report ID.", 400, "input");
  if (!kv) throw userErr("Online reports need the PROSPECTS storage.", 500, "nokv");
  const html = String(body.html || "");
  if (!html || html.length > 600000) throw userErr("The report is empty or too big to save.", 400, "input");
  const doc = { html: sanitizeReportHtml(html), title: clean(body.title, 120), savedAt: new Date().toISOString() };
  await kv.put("r:" + id, JSON.stringify(doc), { expirationTtl: REPORT_DAYS * 86400 });
  return { ok: true, id, days: REPORT_DAYS };
}
async function servedReport(id, env) {
  const doc = env.PROSPECTS ? await env.PROSPECTS.get("r:" + id, "json").catch(() => null) : null;
  const nonce = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, "0")).join("");
  const head = (title) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
<style>${REPORT_STYLE}
body{background:#e9eef5;margin:0}.rbar{background:#122349;color:#fff;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;gap:10px;font:600 14px/1.3 Inter,sans-serif;position:sticky;top:0;z-index:2}.rbar span{min-width:0}
.rbar a{background:#e8721c;color:#fff;text-decoration:none;border-radius:10px;padding:9px 14px;font-weight:800;white-space:nowrap}.rwrap{padding:14px 0 30px}
#rpages{width:8.5in;margin:0 auto;transform-origin:top left}#rpages .pp{display:block!important;width:8.5in;height:11in;padding:0.3in 0.32in;box-sizing:border-box;background:#fff;margin:0 0 14px;box-shadow:0 2px 10px rgba(18,35,73,.15);overflow:hidden}
#rpages .pfront{display:none!important}@media print{.rbar{display:none}body{background:#fff}#rpages{transform:none!important;width:auto}#rpages .pp{margin:0;box-shadow:none;break-after:page}}</style></head>`;
  const csp = `default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", "content-security-policy": csp, "referrer-policy": "no-referrer", "x-robots-tag": "noindex" };
  if (!doc) return new Response(`${head("Report not found")}<body><div class="rbar"><span>OnCall Local</span><a href="tel:+19726083131">Call 972-608-3131</a></div><p style="font:16px Inter,sans-serif;padding:24px;max-width:520px">This report link has expired or is wrong. Call or text 972-608-3131 and we'll send a fresh one.</p></body></html>`, { status: 404, headers });
  const body = `<body><div class="rbar"><span>Your Google report from OnCall Local</span><a href="tel:+19726083131">Call us</a></div>
<div class="rwrap"><div id="rpages">${sanitizeReportHtml(doc.html)}</div></div>
<script nonce="${nonce}">(function(){var p=document.getElementById("rpages");function fit(){var w=Math.min(1,(document.documentElement.clientWidth-16)/816);p.style.transform="scale("+w+")";p.style.marginLeft=w<1?"8px":"auto";p.parentNode.style.height=w<1?(p.scrollHeight*w+40)+"px":"auto";}addEventListener("resize",fit);fit();})();</script></body></html>`;
  return new Response(head(doc.title || "Your Google report") + body, { headers });
}

// Directory check: one Google search per major directory (Serper, 1 credit each), cached 7 days.
async function apiNap(body, ctx) {
  const name = clean(body.name, 120), phone = clean(body.phone, 30), address = clean(body.address, 200), city = clean(body.city, 60);
  const state = clean(body.state, 2).toLowerCase(), stName = US_STATES[state] || "";
  if (!name) throw userErr("Pick the business first.", 400, "input");
  if (!ctx.env.SERPER_KEY) throw userErr("The directory check needs SERPER_KEY.", 500, "nokey");
  const kv = ctx.env.PROSPECTS, key = "nap1:" + [name, phone, city, state].join("|").toLowerCase();
  if (kv && !body.fresh) { const hit = await kv.get(key, "json").catch(() => null); if (hit) return { ...hit, cached: true }; }
  const location = city && stName ? `${city}, ${stName.replace(/\b\w/g, c => c.toUpperCase())}, United States` : undefined;
  const biz = { name, phone, address };
  const dirs = await Promise.all(DIRECTORIES.map(async d => {
    try {
      const j = await serper(ctx, "search", { q: `site:${d.host} "${name.replace(/"/g, "")}"${city ? " " + city : ""}`, gl: "us", hl: "en", num: 10, ...(location ? { location } : {}) });
      return napFromResults(d, j.organic || [], biz);
    } catch (e) { return { key: d.key, name: d.name, listed: null, error: e.publicMessage || "Search failed." }; }
  }));
  const out = { dirs, checkedAt: new Date().toISOString() };
  if (kv && dirs.every(d => d.listed !== null)) await kv.put(key, JSON.stringify(out), { expirationTtl: 7 * 86400 }).catch(() => {});
  return out;
}

// SerpApi account status (free; doesn't use a search).
async function apiAccount(ctx) {
  if (!ctx.env.SERPAPI_KEY) throw userErr("The SerpApi key isn't set up on the server yet.", 500, "nokey");
  const r = await fetchT((ctx.env.SERPAPI_BASE || SERP_BASE) + "/account.json?" + new URLSearchParams({ api_key: ctx.env.SERPAPI_KEY }), {}, 15000);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw userErr(j.error || "Couldn't read your SerpApi account.", r.status === 401 ? 401 : 502, "serpauth");
  return { plan: j.plan_name || j.plan_id || null, searchesLeft: toInt(j.total_searches_left ?? j.plan_searches_left), thisMonth: toInt(j.this_month_usage), perMonth: toInt(j.searches_per_month) };
}

// More keyword ideas: what Google itself suggests people search for this niche (1 search; cached 30 days).
async function apiSuggest(body, ctx) {
  const seeds = (Array.isArray(body.seeds) ? body.seeds : [body.seed]).map(x => clean(x, 60).toLowerCase()).filter(Boolean).slice(0, 2);
  if (!seeds.length) throw userErr("Pick the business first, so I know the niche.", 400, "input");
  // Ask Google as if from the business's town, then drop anything that names another state.
  const city = clean(body.city, 60), state = clean(body.state, 2).toLowerCase(), stName = US_STATES[state] || "";
  const location = city && stName ? `${city}, ${stName.replace(/\b\w/g, c => c.toUpperCase())}, United States` : "";
  const kv = ctx.env.PROSPECTS, key = "s2:" + seeds.join("|") + "|" + (location || "us").toLowerCase();
  const finish = list => localSuggestions(cleanSuggestions(list, body.exclude), { state });
  if (kv && !body.fresh) { const hit = await kv.get(key, "json").catch(() => null); if (hit) return { ideas: finish(hit), cached: true }; }
  const raw = [];
  for (const q of seeds) {
    const j = await viaSerper(ctx, () => serper(ctx, "autocomplete", { q: q + " ", gl: "us", hl: "en", ...(location ? { location } : {}) }),
      () => serp(ctx, { engine: "google_autocomplete", q: q + " ", gl: "us", hl: "en" }, true));
    for (const x of Array.isArray(j.suggestions) ? j.suggestions : []) if (x && x.value) raw.push(String(x.value));
  }
  const all = cleanSuggestions(raw);
  if (kv && all.length) await kv.put(key, JSON.stringify(all), { expirationTtl: 30 * 86400 }).catch(() => {});
  return { ideas: finish(all), location: location || null };
}

// Website check for one keyword: Google web rank (1 search, cached 7 days) and whether each
// business's site has a page about the search's subject (free page fetch, cached 7 days).
async function apiWeb(body, ctx) {
  const term = clean(body.term, 120), at = point(body), city = clean(body.city, 80);
  if (!term) throw userErr("Enter a keyword.", 400, "input");
  const core = keywordCore(term, { city });
  const sites = (Array.isArray(body.sites) ? body.sites : []).slice(0, 8)
    .map(x => ({ key: clean(x && x.key, 140), url: clean(x && x.url, 500) })).filter(x => x.key);
  const kv = ctx.env.PROSPECTS;
  const okey = "w:" + term.toLowerCase() + "|" + at.lat.toFixed(2) + "," + at.lng.toFixed(2);
  let organic = kv && !body.fresh ? await kv.get(okey, "json").catch(() => null) : null;
  if (!organic) {
    const loc = clean(body.location, 120);
    // Serper takes a place name, not an exact spot; SerpApi gets the exact spot when there's no city to go on.
    const j = loc ? await viaSerper(ctx, async () => { const x = await serper(ctx, "search", { q: term, location: loc, gl: "us", hl: "en", num: 10 }); return { organic_results: x.organic || [] }; },
        () => serp(ctx, { engine: "google", q: term, uule: uule(at.lat, at.lng), hl: "en", gl: "us", num: 10 }, true))
      : await serp(ctx, { engine: "google", q: term, uule: uule(at.lat, at.lng), hl: "en", gl: "us", num: 10 }, true);
    organic = (Array.isArray(j.organic_results) ? j.organic_results : []).slice(0, 10)
      .map((r, i) => ({ position: toInt(r.position) ?? i + 1, link: String(r.link || ""), title: clean(String(r.title || ""), 160) }))
      .filter(r => /^https?:\/\//.test(r.link));
    if (kv) await kv.put(okey, JSON.stringify(organic), { expirationTtl: 7 * 86400 }).catch(() => {});
  }
  const out = {};
  await Promise.all(sites.map(async ({ key, url }) => {
    if (!/^https?:\/\//i.test(url)) { out[key] = { nosite: true }; return; }
    const hit = organic.find(r => sameBizSite(r.link, url));
    const res = { webRank: hit ? hit.position : null, rankUrl: hit ? hit.link : null };
    try {
      const page = await sitePage(url, ctx);
      Object.assign(res, siteRelevance(page, core, city) || {});
    } catch (e) { res.siteError = e.publicMessage || "Couldn't open the website."; }
    // A ranking page that's about the subject counts as a service page too.
    if (!res.page && hit) { let path = ""; try { path = decodeURIComponent(new URL(hit.link).pathname); } catch {}
      if (path.length > 1 && hasAllStems(path.replace(/[-_/.]+/g, " ") + " " + hit.title, core.stems)) res.page = hit.link; }
    out[key] = res;
  }));
  return { core: core.label, organicChecked: organic.length, top10: organic.map(r => ({ position: r.position, host: hostOf(r.link), title: r.title })), sites: out };
}
// Same website, and inside the business's own folder when its link has one (shared hosts like sites.google.com/view/x).
function sameBizSite(link, site) {
  if (!sameSite(link, site)) return false;
  let a, b; try { a = new URL(link).pathname.toLowerCase(); b = new URL(site).pathname.toLowerCase().replace(/[^/]*\.[a-z0-9]+$/, ""); } catch { return false; }
  if (!b.endsWith("/")) b += "/";
  return b === "/" || (a.endsWith("/") ? a : a + "/").startsWith(b);
}
// Google's location parameter for "searching from this spot".
function uule(lat, lng) {
  const s = `role: CURRENT_LOCATION\nproducer: DEVICE_LOCATION\nradius: 65000\nlatlng <\n  latitude_e7: ${Math.round(lat * 1e7)}\n  longitude_e7: ${Math.round(lng * 1e7)}\n>`;
  return "a " + btoa(s);
}
async function sitePage(url, ctx) {
  let u; try { u = new URL(url); } catch { throw userErr("Bad website address.", 400, "site"); }
  if (!/^https?:$/.test(u.protocol)) throw userErr("Bad website address.", 400, "site");
  const h = u.hostname.toLowerCase();
  const privateHost = h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/.test(h);
  if (privateHost && !ctx.env.ALLOW_PRIVATE_FETCH) throw userErr("Skipped a private address.", 400, "site");
  const kv = ctx.env.PROSPECTS, key = "h2:" + u.origin + u.pathname; // h2: includes the page URL
  if (kv) { const hit = await kv.get(key, "json").catch(() => null); if (hit) return hit; }
  let r;
  try {
    r = await fetchT(u.href, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", accept: "text/html,application/xhtml+xml" } }, 10000);
  } catch { throw userErr("The website didn't load.", 502, "site"); }
  if (!r.ok) throw userErr(`The website answered ${r.status}.`, 502, "site");
  if (!/html/i.test(r.headers.get("content-type") || "text/html")) throw userErr("The website isn't a web page.", 502, "site");
  const html = await readCapped(r, 2_000_000);
  const page = extractPage(html, r.url || u.href);
  if (kv) await kv.put(key, JSON.stringify(page), { expirationTtl: 7 * 86400 }).catch(() => {});
  return page;
}
async function readCapped(r, max) {
  if (!r.body) return "";
  const reader = r.body.getReader(), dec = new TextDecoder(); let out = "", n = 0;
  while (true) { const { done, value } = await reader.read(); if (done) break; n += value.length; out += dec.decode(value, { stream: true }); if (n >= max) { await reader.cancel().catch(() => {}); break; } }
  return out;
}

// One real run, so you can confirm the data on day one.
async function apiSelftest(body, ctx) {
  const term = clean(body.term, 100) || "plumber";
  const at = { lat: num(body.lat) ?? 33.1032, lng: num(body.lng) ?? -96.6706 };
  // Same path a real run takes: Serper first, SerpApi as backup.
  const places = await mapsResults(ctx, { q: term, ll: `@${at.lat},${at.lng},14z` }, 20);
  const mapsBy = ctx.serperNote ? "serpapi" : ctx.env.SERPER_KEY ? "serper" : "serpapi";
  const first = places.find(p => !p.sponsored && p.data_id);
  const det = first ? await apiDetails({ data_id: first.data_id, fresh: true }, ctx) : null;
  const withSite = places.find(p => !p.sponsored && p.website);
  const web = await apiWeb({ term, lat: at.lat, lng: at.lng, location: clean(body.location, 120) || "Allen, Texas, United States", fresh: true, sites: withSite ? [{ key: "x", url: withSite.website }] : [] }, ctx)
    .then(w => ({ organicResults: w.organicChecked, site: withSite ? withSite.website : null, siteCheck: w.sites.x || null }))
    .catch(e => ({ error: e.publicMessage || e.message }));
  // Serper: confirm map results come through, and show what its reviews endpoint returns.
  let serperCheck = null;
  if (ctx.env.SERPER_KEY) {
    try {
      const j = await serper(ctx, "maps", { q: term, ll: `@${at.lat},${at.lng},14z`, gl: "us", hl: "en", page: 1 });
      const list = Array.isArray(j.places) ? j.places : [];
      const has = k => list.filter(x => x && x[k] !== undefined && x[k] !== null && x[k] !== "").length;
      serperCheck = { places: list.length, withRating: has("rating"), withReviews: has("ratingCount"), withCoords: has("latitude"), withCid: has("cid"), withFid: has("fid"), withWebsite: has("website"), withHours: has("openingHours") };
      const p0 = list.find(x => x && (x.fid || x.cid));
      if (p0) {
        try {
          const rv = await serper(ctx, "reviews", { ...(p0.fid ? { fid: p0.fid } : {}), ...(p0.cid ? { cid: String(p0.cid) } : {}), sortBy: "newest", gl: "us", hl: "en" });
          const r0 = Array.isArray(rv.reviews) ? rv.reviews[0] : null;
          serperCheck.reviewsProbe = { topKeys: Object.keys(rv || {}).slice(0, 20), reviews: Array.isArray(rv.reviews) ? rv.reviews.length : 0,
            reviewKeys: r0 ? Object.keys(r0).slice(0, 25) : [], hasTopics: Array.isArray(rv.topics) ? rv.topics.length : 0, sampleDate: r0 ? (r0.isoDate || r0.date || null) : null };
        } catch (e) { serperCheck.reviewsProbe = { error: e.publicMessage || e.message }; }
      }
    } catch (e) { serperCheck = { error: e.publicMessage || e.message }; }
  }
  if (det && det.reviews && Array.isArray(det.reviews.texts)) det.reviews = { ...det.reviews, texts: det.reviews.texts.length + " review texts" };
  // A plain verdict per service, so a SerpApi problem doesn't hide that Serper works (and the other way round).
  const okReviews = det && det.reviews && !det.reviews.error;
  const status = {
    serper: !ctx.env.SERPER_KEY ? { ok: false, note: "No SERPER_KEY set." }
      : { ok: places.length > 0 && mapsBy === "serper" && Boolean(okReviews && det.reviews.source === "serper") && Boolean(serperCheck && !serperCheck.error && serperCheck.places > 0) && Boolean(web && !web.error && web.organicResults > 0) && !ctx.serperNote,
          note: ctx.serperNote || (serperCheck && serperCheck.error) || null },
    outscraper: !ctx.env.OUTSCRAPER_KEY ? { ok: false, setup: false, note: "No OUTSCRAPER_KEY set." }
      : det && det.osStatus && det.osStatus.ok ? { ok: true, setup: true, note: null, claimed: det.claimed, posts: det.posts && det.posts.source === "outscraper", photos: det.photos && det.photos.source === "outscraper", replies: det.reviews && det.reviews.replySource === "outscraper" }
      : { ok: false, setup: true, note: (det && det.osStatus && det.osStatus.error) || "No listing to check." },
    serpapi: det && det.posts && !det.posts.error && det.photos && !det.photos.error && det.posts.source !== "outscraper" ? { ok: true, note: null }
      : det && det.posts && det.posts.source === "outscraper" && det.photos && det.photos.source === "outscraper" ? { ok: true, note: "Not needed: Outscraper covered posts and photos." }
      : { ok: false, note: (det && ((det.posts && det.posts.error) || (det.photos && det.photos.error))) || "No listing to check." },
  };
  return { status,
    term, listings: places.length,
    withRating: places.filter(p => p.rating !== null).length, withReviews: places.filter(p => p.reviews !== null).length,
    withCoords: places.filter(p => p.lat !== null).length, withDataId: places.filter(p => p.data_id).length,
    first: first ? { title: first.title, rating: first.rating, reviews: first.reviews, miles: haversineMi(at, first) } : null,
    details: det, web, serperCheck,
  };
}

// Saved prospects (optional KV). Each prospect is one key: p:<id>.
// QR code (SVG) for a business's Google review link. Only Google review/profile links are encoded.
function apiQr(body, host = "") {
  const text = String(body.text || "");
  const own = host && /^https?:\/\/([^/]+)\/r\/[a-z0-9]{10}$/.exec(text); // this app's own online report link
  if (!(own && own[1] === host) && !/^https:\/\/(search\.google\.com\/local\/writereview\?placeid=[A-Za-z0-9_-]{16,}|maps\.google\.com\/\?cid=\d{1,20})$/.test(text))
    throw userErr("Only a Google review link or a report link can be turned into a QR code.", 400, "input");
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(), quiet = 4, size = n + quiet * 2;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  return { svg, modules: n };
}

// Every comparison run is kept as a "pull" so you can look back and see ranks change over time.
// Key h:<id>; the list view reads only the metadata (business, spot, keywords and ranks).
async function apiPulls(request, body, env, url) {
  if (!env.PROSPECTS) return { kv: false, items: [] };
  const kv = env.PROSPECTS;
  if (request.method === "GET") {
    const id = url.searchParams.get("id");
    if (id) {
      const v = await kv.get("h:" + safeId(id), "json");
      if (!v) throw userErr("That pull was not found.", 404, "missing");
      return { kv: true, item: v };
    }
    const items = []; let cursor;
    for (let i = 0; i < 10; i++) {
      const page = await kv.list({ prefix: "h:", limit: 1000, cursor });
      for (const k of page.keys) items.push({ id: k.name.slice(2), ...(k.metadata || {}) });
      if (page.list_complete || !page.cursor) break; cursor = page.cursor;
    }
    return { kv: true, items: items.sort((a, b) => String(b.ranAt || "").localeCompare(String(a.ranAt || ""))) };
  }
  if (request.method === "POST") {
    const p = body && body.pull;
    if (!p || typeof p !== "object" || !p.business || !Array.isArray(p.results)) throw userErr("Nothing to save.", 400, "input");
    const id = safeId(p.pullId || crypto.randomUUID());
    const text = JSON.stringify({ ...p, pullId: id });
    if (text.length > 4_000_000) throw userErr("This pull is too large to save.", 413, "input");
    const ranAt = /^\d{4}-\d\d-\d\dT/.test(String(p.ranAt || "")) ? String(p.ranAt).slice(0, 30) : new Date().toISOString();
    const meta = { biz: safeId(p.business.data_id || p.business.title || "x").slice(0, 60), name: clean(p.business.title, 70), ranAt, savedAt: new Date().toISOString(),
      from: clean(p.at && p.at.label, 70),
      kws: p.results.slice(0, 3).map(r => ({ t: clean(r && r.term, 70), r: r && Number.isInteger(r.rank) ? r.rank : null, d: r && r.top3 ? (r.depth || 30) : null })) };
    while (JSON.stringify(meta).length > 1000) { meta.from = meta.from.slice(0, Math.max(0, meta.from.length - 20)); meta.kws.forEach(k => (k.t = k.t.slice(0, 40))); if (!meta.from) break; }
    await kv.put("h:" + id, text, { metadata: meta });
    return { kv: true, id, ranAt };
  }
  if (request.method === "DELETE") {
    const id = safeId(url.searchParams.get("id"));
    await kv.delete("h:" + id);
    return { kv: true, deleted: id };
  }
  throw userErr("Method not allowed.", 405, "method");
}

async function apiProspects(request, body, env, url) {
  if (!env.PROSPECTS) return { kv: false, items: [] };
  if (request.method === "GET") {
    const id = url.searchParams.get("id");
    if (id) {
      const v = await env.PROSPECTS.get("p:" + safeId(id), "json");
      if (!v) throw userErr("That prospect was not found.", 404, "missing");
      return { kv: true, item: v };
    }
    const list = await env.PROSPECTS.list({ prefix: "p:", limit: 1000 });
    return { kv: true, items: list.keys.map(k => ({ id: k.name.slice(2), ...(k.metadata || {}) }))
      .sort((a, b) => String(b.savedAt || "").localeCompare(String(a.savedAt || ""))) };
  }
  if (request.method === "POST") {
    const p = body && body.prospect;
    if (!p || typeof p !== "object") throw userErr("Nothing to save.", 400, "input");
    const id = safeId(p.id || crypto.randomUUID());
    const text = JSON.stringify({ ...p, id });
    if (text.length > 300000) throw userErr("Prospect is too large to save.", 413, "input");
    const savedAt = new Date().toISOString();
    await env.PROSPECTS.put("p:" + id, text, { metadata: { name: clean(p.business?.title, 80), term: clean((p.keywords || []).filter(Boolean).join(", "), 80), savedAt } });
    return { kv: true, id, savedAt };
  }
  if (request.method === "DELETE") {
    const id = safeId(url.searchParams.get("id"));
    await env.PROSPECTS.delete("p:" + id);
    return { kv: true, deleted: id };
  }
  throw userErr("Method not allowed.", 405, "method");
}

/* ======================= SerpApi ======================= */

async function serp(ctx, params, emptyOk = false) {
  const env = ctx.env;
  if (!env.SERPAPI_KEY) throw userErr("The SerpApi key isn't set up on the server yet.", 500, "nokey");
  const q = new URLSearchParams({ ...stringify(params), api_key: env.SERPAPI_KEY });
  const base = (env.SERPAPI_BASE || SERP_BASE) + "/search.json?";
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    let r;
    try { r = await fetchT(base + q, {}, 60000); ctx.searches++; }
    catch { lastErr = userErr("SerpApi didn't answer in time. Try again.", 504, "timeout"); continue; }
    const j = await r.json().catch(() => null);
    const err = j && j.error ? String(j.error) : "";
    if (r.ok && j && !err) return j;
    if (/hasn.t returned any results|no results/i.test(err)) return {}; // a valid search with nothing in it
    if (r.status === 401 || /invalid api key|api key/i.test(err)) throw userErr("SerpApi rejected the API key. Check SERPAPI_KEY in the Worker settings.", 502, "serpauth");
    if (/run out of searches|plan.*(limit|searches)|searches.*exhaust/i.test(err)) throw userErr("Your SerpApi account is out of searches for this month.", 402, "noquota");
    if (r.status === 429) { lastErr = userErr("SerpApi is busy. Wait a moment and try again.", 429, "busy"); await sleep(1500 * (attempt + 1)); continue; }
    if (r.status >= 500 || !j) { lastErr = userErr("SerpApi had a problem. Try again.", 502, "serp5xx"); await sleep(800 * (attempt + 1)); continue; }
    if (emptyOk && r.ok) return {};
    throw userErr("SerpApi couldn't run that search" + (err ? ": " + err.slice(0, 120) : "."), 502, "serp");
  }
  throw lastErr;
}

// Serper: POST with the key in a header. Errors are mapped like SerpApi's.
async function serper(ctx, path, body) {
  const env = ctx.env;
  if (!env.SERPER_KEY) throw userErr("No Serper key set.", 500, "noserper");
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    let r;
    try { r = await fetchT((env.SERPER_BASE || SERPER_BASE) + "/" + path, { method: "POST", headers: { "X-API-KEY": env.SERPER_KEY, "content-type": "application/json" }, body: JSON.stringify(body) }, 30000); ctx.serper++; }
    catch { lastErr = userErr("Serper didn't answer in time.", 504, "serpertimeout"); continue; }
    const j = await r.json().catch(() => null);
    const msg = j && typeof j === "object" ? String(j.message || j.error || "") : "";
    if (r.ok && j && !j.error && !(j.statusCode >= 400)) return j;
    if (r.status === 401 || r.status === 403 || /unauthori[sz]ed|invalid api key|api key/i.test(msg)) throw userErr("Serper rejected the key. Check SERPER_KEY in the Worker settings.", 502, "serperauth");
    if (/credit|quota|balance/i.test(msg)) throw userErr("Serper is out of credits.", 402, "serpernoquota");
    if (r.status === 429 || r.status >= 500 || !j) { lastErr = userErr("Serper had a problem.", 502, "serper5xx"); await sleep(700); continue; }
    throw userErr("Serper couldn't run that search" + (msg ? ": " + msg.slice(0, 120) : "."), 502, "serper");
  }
  throw lastErr;
}
// Try Serper first (cheaper); fall back to SerpApi if there's no key or it fails. Within one request,
// a failed Serper isn't retried for every page or spot.
async function viaSerper(ctx, cheap, fallback) {
  if (ctx.env.SERPER_KEY && !ctx.serperDown) {
    try { return await cheap(); }
    catch (e) { ctx.serperDown = true; ctx.serperNote = (e.publicMessage || "Serper failed.") + " Used SerpApi instead."; }
  }
  return fallback();
}

/* ======================= link resolving ======================= */

async function resolveMapsLink(start, env) {
  const allow = h => LINK_HOSTS.test(h) || (env.ALLOW_LINK_HOST && h === env.ALLOW_LINK_HOST);
  let url = start, hops = 0, info = parseMapsUrl(url);
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
  while (!(info.name || info.cid) && hops < 6) {
    let r;
    try { r = await fetchT(url, { redirect: "manual", headers: { "user-agent": ua, "accept-language": "en-US,en;q=0.9" } }, 10000); }
    catch { throw userErr("Couldn't open that link. Check it and try again.", 502, "linkfetch"); }
    const loc = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && loc) {
      const next = new URL(loc, url);
      if (!allow(next.hostname)) throw userErr("That link goes somewhere other than Google. Use the Google Maps Share link.", 400, "badurl");
      url = next.toString(); hops++;
      info = mergeInfo(info, parseMapsUrl(url));
      continue;
    }
    if (r.ok) {
      const html = (await r.text()).slice(0, 400000);
      const m = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i) || html.match(/<meta[^>]+content="([^"]+)"[^>]+property="og:title"/i)
        || html.match(/<title>([^<]+?)\s*-\s*Google Maps<\/title>/i);
      if (m) { const name = decodeHtml(m[1]).split(" · ")[0].trim(); if (name && !/^google maps$/i.test(name)) info = mergeInfo(info, { name }); }
    } else r.body?.cancel?.();
    break;
  }
  return { info, hops, finalUrl: url };
}
function mergeInfo(a, b) {
  const o = { ...a };
  for (const k of ["name", "cid", "kind"]) if (!o[k] && b[k]) o[k] = b[k];
  if (b.lat !== null && b.lat !== undefined && (o.lat === null || (b.precise && !o.precise))) { o.lat = b.lat; o.lng = b.lng; o.precise = Boolean(b.precise); }
  return o;
}

/* ======================= helpers ======================= */
function withPin(p, pin) { return { ...p, pin: p.lat !== null ? { lat: p.lat, lng: p.lng, precise: true } : pin }; }
function targetFrom(t) {
  if (!t || typeof t !== "object" || !clean(t.title, 200)) return null;
  return { title: clean(t.title, 200), phone: clean(t.phone, 40), address: clean(t.address, 300),
    data_id: clean(t.data_id, 120), place_id: clean(t.place_id, 200), cid: clean(t.cid, 40), alias: clean(t.alias, 200) };
}
function point(body) {
  const lat = num(body.lat), lng = num(body.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw userErr("Missing or invalid location.", 400, "input");
  return { lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
}
function stringify(o) { const r = {}; for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") r[k] = String(v); return r; }
function json(obj, status = 200) { return new Response(JSON.stringify(obj), { status, headers: JSON_HEADERS }); }
function userErr(msg, status, code, detail) { const e = new Error(detail || msg); e.publicMessage = msg; e.status = status; e.code = code; return e; }
function clean(v, max) { return typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : ""; }
function num(v) { const n = typeof v === "number" ? v : parseFloat(v); return Number.isFinite(n) ? n : null; }
function toInt(v) { const n = typeof v === "number" ? v : parseInt(String(v ?? "").replace(/[^\d]/g, ""), 10); return Number.isFinite(n) ? n : null; }
function safeId(v) { const s = String(v || "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64); if (!s) throw userErr("Bad id.", 400, "input"); return s; }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
async function readJson(req) { try { return await req.json(); } catch { throw userErr("Bad request body.", 400, "input"); } }
async function fetchT(u, init, ms) { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms); try { return await fetch(u, { ...init, signal: ac.signal }); } finally { clearTimeout(t); } }
function safeEqual(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}
function decodeHtml(s) { return s.replace(/&amp;/g, "&").replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">"); }
