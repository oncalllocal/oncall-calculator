// OnCall Local Visibility Calculator: shared logic (Worker + browser).
// Pure functions only, so tests/core.test.mjs can cover all of it.

export const WINDOW_DAYS = 90;   // "last 90 days" for reviews and posts
export const PHOTO_CAP = 30;     // photos are counted page by page up to this, then shown as "30+"

/* ---------------- small helpers ---------------- */

/** Parse "4.7", "1,234", "(1.2K)", 62 -> number, or null when missing/unreadable. */
export function toNum(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim().replace(/[(),\s]/g, "");
  const m = s.match(/^(-?\d+(?:\.\d+)?)([kKmM])?$/);
  if (!m) return null;
  let n = parseFloat(m[1]);
  if (m[2]) n *= /k/i.test(m[2]) ? 1e3 : 1e6;
  return n;
}
export function digits(s) { return String(s || "").replace(/\D/g, ""); }

/** Straight-line distance in miles. */
export function haversineMi(a, b) {
  if (!a || !b || [a.lat, a.lng, b.lat, b.lng].some(v => typeof v !== "number" || !Number.isFinite(v))) return null;
  const R = 3958.8, r = x => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function fmtMiles(mi) {
  if (mi === null || mi === undefined) return "";
  return mi < 0.1 ? "<0.1" : mi < 10 ? mi.toFixed(1) : String(Math.round(mi));
}

/* ---------------- names and matching ---------------- */
const STOP = /\b(llc|l\.l\.c|inc|co|corp|company|ltd|pllc|pc|the|of)\b/g;
export function normName(s) {
  return String(s || "").toLowerCase()
    .replace(/&/g, " and ").replace(/['’`]/g, "").replace(/[^a-z0-9 ]+/g, " ")
    .replace(STOP, " ").replace(/\s+/g, " ").trim();
}
function streetNo(addr) { const m = String(addr || "").match(/^\s*(\d{1,6})\b/); return m ? m[1] : ""; }

/** How likely result r is the target business. 0 = no, 100 = certain. */
export function matchScore(target, r) {
  if (!target || !r) return 0;
  // Google's own IDs are exact.
  for (const k of ["data_id", "place_id", "cid"]) if (target[k] && r[k] && String(target[k]) === String(r[k])) return 100;
  // A listing picked by hand ("This is them").
  if (target.alias && normName(target.alias) === normName(r.title)) return 100;
  const tp = digits(target.phone).slice(-10), rp = digits(r.phone).slice(-10);
  if (tp.length === 10 && rp.length === 10) return tp === rp ? 100 : 0;
  const a = normName(target.title), b = normName(r.title);
  if (!a || !b) return 0;
  let s = 0;
  if (a === b) s = 90;
  else if (Math.min(a.length, b.length) >= 5 && (a.includes(b) || b.includes(a))) s = 75;
  else {
    const ta = new Set(a.split(" ")), tb = b.split(" ");
    const shared = tb.filter(w => ta.has(w) && w.length > 2).length;
    if (shared / Math.max(ta.size, tb.length) >= 0.6) s = 60;
  }
  const sa = streetNo(target.address), sb = streetNo(r.address);
  if (s && sa && sb) s += sa === sb ? 10 : -30;
  return Math.max(0, Math.min(100, s));
}

/* ---------------- ads ---------------- */
/** Ads don't count toward rank: flagged, ad-redirect link, a web address as the name, or no listing details at all. */
export function isAdLike(p) {
  if (p.sponsored || p.is_ad || p.ad) return true;
  if (/google\.[a-z.]+\/aclk|\/aclk\?|googleadservices\.com/i.test(p.link || "")) return true;
  const t = String(p.title || "").trim();
  if (/^(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/\S*)?$/i.test(t) && !/\s/.test(t)) return true;
  if (p.rating === null && p.reviews === null && !p.address && !p.category && !p.phone) return true;
  return false;
}

/* ---------------- SerpApi: Google Maps search results ---------------- */
/** Normalize one SerpApi local/place result. */
/** Decimal CID from a Maps data_id ("0x<feature>:0x<cid>"). */
export function cidFromDataId(dataId) {
  const m = /^0x[0-9a-f]+:0x([0-9a-f]{1,16})$/i.exec(String(dataId || "").trim());
  if (!m) return "";
  try { const v = BigInt("0x" + m[1]); return v > 0n ? v.toString() : ""; } catch { return ""; }
}

/** Link that opens the business's Google Business Profile in Google Maps. */
export function gbpUrl(p) {
  if (!p || typeof p !== "object") return "";
  const cid = /^\d{1,20}$/.test(String(p.cid || "")) ? String(p.cid) : cidFromDataId(p.data_id);
  if (cid) return "https://maps.google.com/?cid=" + cid;
  const name = String(p.title || "").trim(), where = String(p.address || "").trim();
  if (p.place_id && name) return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(name) + "&query_place_id=" + encodeURIComponent(p.place_id);
  if (/^https:\/\/(www\.)?google\.com\/maps\//.test(String(p.link || ""))) return String(p.link);
  if (name) return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(where ? name + ", " + where : name);
  return "";
}

// Google place types that aren't business categories ("Area", "Establishment"): never compare or show them as categories.
const GENERIC_TYPES = new Set(["area", "establishment", "point of interest", "service establishment", "place", "premise", "political", "locality", "geocode", "store"]);
export const isRealCategory = c => { const k = String(c || "").trim().toLowerCase(); return Boolean(k) && !GENERIC_TYPES.has(k); };
export function normPlace(it, i = 0) {
  if (!it || typeof it !== "object") return null;
  const g = it.gps_coordinates || {};
  const types0 = Array.isArray(it.type) ? it.type : (Array.isArray(it.types) ? it.types : (it.type ? [it.type] : []));
  const types = types0.filter(isRealCategory);
  const p = {
    position: toNum(it.position) ?? i + 1,
    title: String(it.title ?? "").trim(),
    data_id: it.data_id ? String(it.data_id) : "",
    place_id: it.place_id ? String(it.place_id) : "",
    cid: it.data_cid ? String(it.data_cid) : "",
    rating: (() => { const r = toNum(it.rating); return r !== null && r >= 0 && r <= 5 ? r : null; })(),
    reviews: (() => { const r = toNum(it.reviews); return r !== null && r >= 0 ? Math.round(r) : null; })(),
    category: String(types[0] || "").trim(),
    categories: types.map(String).slice(0, 6),
    address: String(it.address ?? "").trim(),
    phone: String(it.phone ?? "").trim(),
    website: /^https?:\/\//.test(String(it.website || "")) ? String(it.website) : "",
    lat: toNum(g.latitude), lng: toNum(g.longitude),
    // Serper doesn't report claimed status, and only sometimes hours: unknown (null), not "no".
    hoursListed: it.hours || it.operating_hours || it.open_state ? true : (it._serper ? null : false),
    unclaimed: it._serper ? null : it.unclaimed_listing === true,
    link: String(it.link ?? ""),
    sponsored: Boolean(it.sponsored),
  };
  p.sponsored = isAdLike(p);
  return p.title ? p : null;
}

/** All places from a google_maps response (search list, or a single place_results). */
export function parseLocal(json) {
  if (!json || typeof json !== "object") return [];
  const list = Array.isArray(json.local_results) ? json.local_results
    : json.place_results ? [json.place_results] : [];
  const out = [], seen = new Set();
  list.forEach((it, i) => {
    const p = normPlace(it, i);
    if (!p) return;
    const key = p.data_id || p.place_id || normName(p.title) + "|" + digits(p.phone).slice(-10);
    if (seen.has(key)) return;
    seen.add(key); out.push(p);
  });
  out.sort((a, b) => a.position - b.position);
  let n = 0;
  for (const p of out) p.rank = p.sponsored ? null : ++n;
  return out;
}

/** Find the target in a parsed list. */
export function findTarget(target, places, threshold = 60) {
  let best = null;
  places.forEach((p, i) => {
    if (p.sponsored) return;
    const s = matchScore(target, p);
    if (s >= threshold && (!best || s > best.score)) best = { score: s, index: i, result: p, rank: p.rank };
  });
  return best || { rank: null, index: -1, result: null, score: 0 };
}

/* ---------------- dates: reviews and posts in the last N days ---------------- */
export function daysAgo(iso, now = Date.now()) {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? (now - t) / 86400000 : null;
}
/**
 * Count items newer than `days`. Lists from SerpApi are newest-first, so once an item is older,
 * the rest are too: `complete` tells the caller whether another page could still add to the count.
 */
export function countRecent(items, field, days = WINDOW_DAYS, now = Date.now()) {
  let n = 0, oldest = null, sawOld = false, newest = null;
  for (const it of items || []) {
    const d = daysAgo(it && it[field], now);
    if (d === null) continue;
    if (newest === null || d < newest) newest = d;
    if (d <= days) n++; else sawOld = true;
    oldest = oldest === null ? d : Math.max(oldest, d);
  }
  return { count: n, complete: sawOld, newestDays: newest };
}
/** Owner replies among the reviews we read (an indication of engagement, not an all-time rate). */
export function replyRate(reviews) {
  const r = (reviews || []).filter(x => x && typeof x === "object");
  if (!r.length) return null;
  const replied = r.filter(x => x.response && (x.response.snippet || x.response.extracted_snippet || x.response.date)).length;
  return { replied, read: r.length, pct: Math.round((replied / r.length) * 100) };
}

/* ---------------- gaps: plain-language comparison for section 2 ---------------- */
/**
 * rows: [{ keyword, you: {rank, ...details}, top: [details x3] }]
 * Facts only, computed from the table. Returns up to 4 short lines, biggest gap first.
 */
export function findGaps(you, competitors) {
  const comp = (competitors || []).filter(Boolean);
  if (!you || !comp.length) return [];
  const avg = k => { const v = comp.map(c => c[k]).filter(x => typeof x === "number"); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const out = [];
  const add = (score, text) => out.push({ score, text });
  const rv = avg("reviews");
  if (rv !== null && typeof you.reviews === "number" && rv > you.reviews * 1.25)
    add(rv / Math.max(1, you.reviews), `Reviews: you have ${you.reviews.toLocaleString("en-US")}, the top 3 average ${Math.round(rv).toLocaleString("en-US")}.`);
  const nr = avg("newReviews");
  if (nr !== null && typeof you.newReviews === "number" && nr > you.newReviews + 1)
    add((nr + 1) / (you.newReviews + 1), `New reviews (90 days): you got ${you.newReviews}, the top 3 average ${Math.round(nr)}.`);
  const po = avg("posts");
  if (po !== null && typeof you.posts === "number" && po > you.posts)
    add((po + 1) / (you.posts + 1) * 0.9, you.posts === 0 ? `Posts: none from you in 90 days, the top 3 average ${Math.round(po * 10) / 10}.` : `Posts (90 days): you ${you.posts}, the top 3 average ${Math.round(po * 10) / 10}.`);
  const ph = avg("photos");
  if (ph !== null && typeof you.photos === "number" && ph > you.photos * 1.25)
    add((ph + 1) / (you.photos + 1) * 0.8, `Photos: you have ${you.photos}${you.photosCapped ? "+" : ""}, the top 3 average ${Math.round(ph)}${comp.some(c => c.photosCapped) ? "+" : ""}.`);
  const ra = avg("rating");
  if (ra !== null && typeof you.rating === "number" && ra - you.rating >= 0.2)
    add(1 + (ra - you.rating), `Rating: you're at ${you.rating.toFixed(1)}, the top 3 average ${ra.toFixed(1)}.`);
  if (you.unclaimed) add(99, "Your Google profile isn't claimed yet.");
  return out.sort((a, b) => b.score - a.score).slice(0, 4).map(x => x.text);
}

/* ---------------- Google Maps / Business Profile links ---------------- */
export const LINK_HOSTS = /^(?:[a-z0-9-]+\.)*(?:google\.[a-z.]{2,6}|goo\.gl|g\.page|g\.co|share\.google)$/i;
export function looksLikeUrl(s) {
  const t = String(s || "").trim();
  return /^(https?:\/\/)?((?:[a-z0-9-]+\.)*(?:google\.[a-z.]{2,6}|goo\.gl|g\.page|g\.co|share\.google))(\/|$|\?)/i.test(t);
}
export function normalizeUrl(s, extraHost) {
  let t = String(s || "").trim();
  if (!/^https?:\/\//i.test(t)) t = "https://" + t;
  try {
    const u = new URL(t);
    if (extraHost && u.hostname === extraHost) return u.toString(); // test-only override
    return LINK_HOSTS.test(u.hostname) && u.protocol === "https:" ? u.toString() : null;
  } catch { return null; }
}
/** Read name, pin and CID from a Google Maps / Search URL. */
export function parseMapsUrl(href, depth = 0) {
  const out = { name: null, lat: null, lng: null, precise: false, cid: null, kind: null };
  let u; try { u = new URL(href); } catch { return out; }
  const cont = u.searchParams.get("continue");
  if (cont && depth < 3) { const inner = parseMapsUrl(cont, depth + 1); if (inner.name || inner.lat !== null || inner.cid) return inner; }
  const path = decodeURIComponent(u.pathname.replace(/\+/g, " "));
  const raw = u.href;
  const place = path.match(/\/maps\/place\/([^/]+)/);
  const search = path.match(/\/maps\/search\/([^/@]+)/);
  if (place) { out.name = place[1]; out.kind = "place"; }
  else if (search) { out.name = search[1]; out.kind = "search"; }
  else {
    const q = u.searchParams.get("q") || u.searchParams.get("query");
    const qc = (q || "").trim().match(/^(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
    if (qc) { out.lat = parseFloat(qc[1]); out.lng = parseFloat(qc[2]); }
    else if (q) { out.name = q; out.kind = "query"; }
  }
  if (out.name) out.name = out.name.replace(/\s+/g, " ").trim() || null;
  const pin = raw.match(/!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  const view = raw.match(/@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/);
  const ll = (u.searchParams.get("ll") || "").match(/^(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)$/);
  const pick = pin || view || ll;
  if (pick && out.lat === null) {
    const lat = parseFloat(pick[1]), lng = parseFloat(pick[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) { out.lat = lat; out.lng = lng; out.precise = Boolean(pin); }
  }
  const cidHex = raw.match(/0x[0-9a-f]+:0x([0-9a-f]+)/i);
  const cidDec = u.searchParams.get("cid");
  if (cidDec && /^\d+$/.test(cidDec)) out.cid = cidDec;
  else if (cidHex) { try { out.cid = BigInt("0x" + cidHex[1]).toString(); } catch {} }
  if (!out.kind && out.cid) out.kind = "cid";
  return out;
}

/* ---------------- map scan ---------------- */
export function gridPoints(lat, lng, n, spacingMi) {
  const c = (n - 1) / 2, pts = [];
  const cos = Math.cos(lat * Math.PI / 180) || 1e-6;
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) {
    pts.push({ row: r, col: k,
      lat: +(lat + ((c - r) * spacingMi) / 69.0).toFixed(6),
      lng: +(lng + ((k - c) * spacingMi) / (69.0 * cos)).toFixed(6) });
  }
  return pts;
}
export function scanSummary(ranks) {
  const done = ranks.filter(r => r !== undefined);
  const found = done.filter(r => r !== null);
  const top3 = found.filter(r => r <= 3).length;
  return { checked: done.length, top3, pct: done.length ? (top3 / done.length) * 100 : null,
    avgFound: found.length ? found.reduce((s, r) => s + r, 0) / found.length : null, notFound: done.length - found.length };
}
/**
 * Average map rank for every business across a scan (like a "share of the map"): each spot counts,
 * and a spot where a business isn't in the first 20 counts as 21. Also how often each is in the top 3.
 * lists: per spot, [{k, title, rank, you}] or null for a spot that failed (left out).
 */
export const NOT_IN_LIST = 21;
export function areaRanks(lists, { youKey = null } = {}) {
  const spots = (lists || []).filter(Array.isArray);
  if (!spots.length) return null;
  const by = new Map();
  spots.forEach((list, si) => list.forEach(p => {
    const k = p.you ? "__you" : p.k;
    if (!by.has(k)) by.set(k, { k, title: p.title, data_id: p.data_id, cid: p.cid, you: Boolean(p.you), ranks: new Array(spots.length).fill(NOT_IN_LIST) });
    const b = by.get(k); b.ranks[si] = Math.min(b.ranks[si], p.rank);
  }));
  if (!by.has("__you") && youKey) by.set("__you", { k: "__you", title: youKey, you: true, ranks: new Array(spots.length).fill(NOT_IN_LIST) });
  const rows = [...by.values()].map(b => ({ k: b.k, title: b.title, data_id: b.data_id, cid: b.cid, you: b.you,
    avg: b.ranks.reduce((x, y) => x + y, 0) / spots.length, top3: b.ranks.filter(r => r <= 3).length, found: b.ranks.filter(r => r < NOT_IN_LIST).length }));
  rows.sort((a, b) => a.avg - b.avg || b.top3 - a.top3);
  return { spots: spots.length, rows };
}
export function rankColor(r) { return r === null ? "none" : r <= 3 ? "good" : r <= 10 ? "mid" : "low"; }

/* ---------------- keyword suggestions ----------------
   Three high-intent map searches per niche: the head term, then the two money searches
   a ready-to-buy customer types. Matched against the Google categories (primary first),
   most specific pattern first. No city: the search already runs from a map spot. */
export const NICHE_KEYWORDS = [
  // home services
  [/emergency plumb|^plumb|plumbing/, ["plumber", "emergency plumber", "water heater repair"]],
  [/drain|sewer/, ["drain cleaning", "sewer line repair", "plumber"]],
  [/water heater/, ["water heater repair", "water heater installation", "tankless water heater"]],
  [/hvac|air condition|heating|furnace|heat pump/, ["ac repair", "hvac company", "furnace repair"]],
  [/electric(ian|al contractor|al install)|^electrical/, ["electrician", "emergency electrician", "electrical panel upgrade"]],
  [/roof/, ["roofing contractor", "roof repair", "roof replacement"]],
  [/kitchen remodel/, ["kitchen remodeling", "kitchen remodeler", "bathroom remodeling"]],
  [/bathroom remodel/, ["bathroom remodeling", "bathroom remodeler", "walk in shower installation"]],
  [/remodel|general contractor|home builder|construction company/, ["general contractor", "home remodeling", "kitchen remodeling"]],
  [/tree/, ["tree service", "tree removal", "tree trimming"]],
  [/lawn|mowing/, ["lawn care service", "lawn mowing service", "landscaping company"]],
  [/landscap|irrigation|sprinkler/, ["landscaping company", "landscaper", "sprinkler repair"]],
  [/pest|exterminat|termite/, ["pest control", "exterminator", "termite treatment"]],
  [/pressure wash|power wash/, ["pressure washing", "power washing", "house washing"]],
  [/carpet clean|upholstery/, ["carpet cleaning", "carpet cleaners", "upholstery cleaning"]],
  [/window clean/, ["window cleaning", "window washing", "gutter cleaning"]],
  [/house clean|maid|janitor|cleaning service|commercial clean/, ["house cleaning service", "maid service", "deep cleaning service"]],
  [/junk|rubbish|debris|waste management|dumpster/, ["junk removal", "junk hauling", "dumpster rental"]],
  [/mov(er|ing)|relocation/, ["movers", "moving company", "local movers"]],
  [/garage door/, ["garage door repair", "garage door company", "garage door installation"]],
  [/locksmith/, ["locksmith", "emergency locksmith", "car lockout"]],
  [/\bpainter|painting|painting contractor/, ["painters", "house painters", "interior painting"]],
  [/fenc/, ["fence company", "fence installation", "fence repair"]],
  [/foundation/, ["foundation repair", "foundation repair company", "slab foundation repair"]],
  [/concrete|paving|asphalt|masonry|hardscap|paver/, ["concrete contractor", "concrete driveway", "patio pavers"]],
  [/pool (clean|service|repair)|pool maint/, ["pool service", "pool cleaning service", "pool repair"]],
  [/(swimming )?pool (contractor|builder)|pool install/, ["pool builder", "inground pool installation", "pool remodeling"]],
  [/solar/, ["solar installer", "solar panel installation", "solar company"]],
  [/handyman|home repair/, ["handyman", "handyman services", "home repair"]],
  [/appliance/, ["appliance repair", "refrigerator repair", "washer repair"]],
  [/water damage|restoration|mold|fire damage/, ["water damage restoration", "water damage repair", "mold remediation"]],
  [/floor|tile|carpet (store|install)/, ["flooring store", "flooring installation", "hardwood flooring"]],
  [/tint/, ["window tinting", "car window tinting", "home window tinting"]],
  [/window|door (supplier|install)/, ["window replacement", "window installation", "window repair"]],
  [/gutter/, ["gutter installation", "gutter cleaning", "gutter repair"]],
  [/septic/, ["septic service", "septic tank pumping", "septic repair"]],
  [/insulation/, ["insulation contractor", "attic insulation", "spray foam insulation"]],
  [/cabinet|countertop/, ["kitchen cabinets", "countertops", "granite countertops"]],
  [/deck|patio cover|pergola/, ["deck builder", "patio cover", "pergola installation"]],
  [/home inspect/, ["home inspector", "home inspection", "pre listing inspection"]],
  // auto
  [/auto body|collision|body shop|paint and body/, ["auto body shop", "collision repair", "dent repair"]],
  [/windshield|auto glass/, ["windshield replacement", "auto glass repair", "windshield repair"]],
  [/\btires?\b|tire shop/, ["tire shop", "tires", "flat tire repair"]],
  [/oil change|lube/, ["oil change", "quick oil change", "auto service"]],
  [/detail/, ["car detailing", "mobile detailing", "ceramic coating"]],
  [/car wash/, ["car wash", "car detailing", "hand car wash"]],
  [/\btow(ing)?\b/, ["towing service", "tow truck", "roadside assistance"]],
  [/transmission/, ["transmission repair", "transmission shop", "auto repair shop"]],
  [/auto (repair|service)|mechanic|car repair|brake|auto electric|smog|inspection station/, ["auto repair shop", "mechanic", "brake repair"]],
  // health
  [/pediatric dent/, ["pediatric dentist", "kids dentist", "children's dentist"]],
  [/orthodont/, ["orthodontist", "braces", "invisalign"]],
  [/oral surgeon|periodont|endodont|implant/, ["dental implants", "oral surgeon", "tooth extraction"]],
  [/\bdent(ist|al)/, ["dentist", "emergency dentist", "teeth cleaning"]],
  [/chiropract/, ["chiropractor", "back pain treatment", "neck pain treatment"]],
  [/physical therap|physiotherap|rehab/, ["physical therapy", "physical therapist", "sports physical therapy"]],
  [/optometr|optician|eye care|ophthalm/, ["eye doctor", "optometrist", "eye exam"]],
  [/urgent care|walk-in clinic|medical clinic/, ["urgent care", "walk in clinic", "urgent care clinic"]],
  [/emergency vet|animal hospital|veterinar|\bvet\b/, ["vet", "veterinarian", "emergency vet"]],
  [/med(ical)? spa|aesthetic|laser hair|botox/, ["med spa", "botox", "laser hair removal"]],
  [/dermatolog|skin care clinic/, ["dermatologist", "skin doctor", "acne treatment"]],
  [/massage/, ["massage", "massage therapist", "deep tissue massage"]],
  [/acupunct/, ["acupuncture", "acupuncturist", "cupping therapy"]],
  [/podiatr|foot (care|doctor|clinic)/, ["podiatrist", "foot doctor", "ingrown toenail treatment"]],
  [/hearing|audiolog/, ["hearing aids", "hearing test", "audiologist"]],
  [/weight loss|nutrition/, ["weight loss clinic", "medical weight loss", "semaglutide"]],
  [/counsel|therapist|psycholog|mental health/, ["therapist", "counseling", "marriage counseling"]],
  [/pharmac|drug ?store/, ["pharmacy", "compounding pharmacy", "24 hour pharmacy"]],
  // beauty
  [/barber/, ["barber shop", "barber", "men's haircut"]],
  [/nail/, ["nail salon", "manicure pedicure", "gel nails"]],
  [/lash|eyelash/, ["eyelash extensions", "lash lift", "lash studio"]],
  [/brow|threading|wax/, ["waxing salon", "brazilian wax", "eyebrow threading"]],
  [/tattoo|piercing/, ["tattoo shop", "tattoo artist", "piercing shop"]],
  [/tanning|spray tan/, ["tanning salon", "spray tan", "tanning bed"]],
  [/day spa|^spa$|facial/, ["day spa", "facial", "massage"]],
  [/hair|beauty salon|salon/, ["hair salon", "hair stylist", "balayage"]],
  // fitness
  [/pilates/, ["pilates studio", "pilates classes", "reformer pilates"]],
  [/yoga/, ["yoga studio", "yoga classes", "hot yoga"]],
  [/martial|karate|jiu|taekwondo|boxing|kickbox/, ["martial arts", "kids martial arts", "jiu jitsu"]],
  [/personal trainer/, ["personal trainer", "personal training", "fitness coach"]],
  [/dance/, ["dance studio", "dance classes", "kids dance classes"]],
  [/gymnastic|cheer/, ["gymnastics", "gymnastics classes", "kids gymnastics"]],
  [/\bgym\b|fitness|crossfit/, ["gym", "fitness center", "24 hour gym"]],
  // pets
  [/groom/, ["dog grooming", "pet groomer", "mobile dog grooming"]],
  [/dog train|obedience/, ["dog training", "dog trainer", "puppy training"]],
  [/kennel|boarding|dog day ?care|pet sitt/, ["dog boarding", "dog daycare", "pet boarding"]],
  [/pet (store|supply)/, ["pet store", "dog food", "pet supplies"]],
  // kids and education
  [/adult day|senior|retirement|assisted living|home health|nursing home|memory care|elder/, ["assisted living", "senior care", "home care"]],
  [/day ?care|child ?care|preschool|nursery school|montessori|kindergarten|early learning/, ["daycare", "child care center", "preschool"]],
  [/swim/, ["swim lessons", "swimming lessons for kids", "swim school"]],
  [/tutor|learning|test prep/, ["tutoring", "math tutor", "tutoring center"]],
  [/music (school|teacher|instructor)|piano/, ["music lessons", "piano lessons", "guitar lessons"]],
  [/driving school/, ["driving school", "driving lessons", "drivers ed"]],
  // food and drink
  [/pizza/, ["pizza", "pizza delivery", "pizza restaurant"]],
  [/coffee|cafe|espresso/, ["coffee shop", "coffee", "cafe"]],
  [/donut|kolache/, ["donuts", "donut shop", "kolaches"]],
  [/bakery|\bcakes?\b|cupcake/, ["bakery", "custom cakes", "cake shop"]],
  [/ice cream|frozen yogurt|gelato/, ["ice cream", "ice cream shop", "frozen yogurt"]],
  [/bbq|barbecue|smokehouse/, ["bbq", "barbecue restaurant", "brisket"]],
  [/mexican|taco|tex-mex/, ["mexican restaurant", "mexican food", "tacos"]],
  [/sushi|japanese|ramen/, ["sushi", "japanese restaurant", "ramen"]],
  [/chinese/, ["chinese food", "chinese restaurant", "chinese takeout"]],
  [/italian/, ["italian restaurant", "italian food", "pasta"]],
  [/thai/, ["thai food", "thai restaurant", "pad thai"]],
  [/indian/, ["indian food", "indian restaurant", "biryani"]],
  [/vietnam|pho/, ["pho", "vietnamese restaurant", "banh mi"]],
  [/hamburger|burger/, ["burgers", "burger restaurant", "best burgers"]],
  [/breakfast|brunch|pancake|waffle/, ["breakfast", "brunch", "breakfast restaurant"]],
  [/steak/, ["steakhouse", "steak restaurant", "steak dinner"]],
  [/seafood|crawfish/, ["seafood restaurant", "seafood", "crawfish"]],
  [/chicken|wings/, ["wings", "fried chicken", "chicken tenders"]],
  [/sandwich|\bdeli\b/, ["sandwich shop", "deli", "sub shop"]],
  [/juice|smoothie/, ["smoothies", "juice bar", "acai bowl"]],
  [/cater/, ["catering", "caterer", "event catering"]],
  [/sports bar|^bar$|\bpub\b|brewery|taproom|wine bar|cocktail bar/, ["bar", "sports bar", "happy hour"]],
  [/restaurant/, c => { const k = c.replace(/\s*restaurant$/, "").trim(); return !k || k === "family" || k === "fast food" || k === "american" ? ["restaurant", "restaurants", "dinner"] : [c, `${k} food`, `best ${c}`]; }],
  // professional
  [/personal injury/, ["personal injury lawyer", "car accident lawyer", "injury attorney"]],
  [/family law|divorce/, ["divorce lawyer", "family law attorney", "child custody lawyer"]],
  [/criminal|dui|dwi/, ["criminal defense lawyer", "dwi lawyer", "criminal lawyer"]],
  [/estate planning|probate|wills/, ["estate planning attorney", "will and trust lawyer", "probate lawyer"]],
  [/immigration attorney|immigration law/, ["immigration lawyer", "immigration attorney", "green card lawyer"]],
  [/bankruptcy/, ["bankruptcy lawyer", "bankruptcy attorney", "chapter 7 lawyer"]],
  [/attorney|lawyer|law firm|legal services/, ["lawyer", "attorney", "law firm"]],
  [/\btax\b|tax prep|accountant|accounting|\bcpa\b|bookkeep/, ["tax preparation", "accountant", "cpa"]],
  [/insurance/, ["insurance agency", "car insurance", "home insurance"]],
  [/real estate|realtor/, ["real estate agent", "realtor", "real estate agency"]],
  [/property manag/, ["property management", "property management company", "rental management"]],
  [/mortgage|loan/, ["mortgage lender", "mortgage broker", "home loan"]],
  [/financial (planner|advis)|wealth/, ["financial advisor", "financial planner", "retirement planning"]],
  [/marketing|advertising|web design/, ["marketing agency", "web design", "seo company"]],
  // retail and other local
  [/florist|flower/, ["florist", "flower delivery", "flower shop"]],
  [/jewel/, ["jewelry store", "engagement rings", "jewelry repair"]],
  [/cell ?phone|mobile phone repair|electronics repair/, ["phone repair", "iphone screen repair", "cell phone repair"]],
  [/computer|it services|laptop/, ["computer repair", "laptop repair", "it support"]],
  [/dry clean|laundr/, ["dry cleaners", "laundry service", "alterations"]],
  [/tailor|alteration/, ["alterations", "tailor", "suit tailoring"]],
  [/storage/, ["storage units", "self storage", "climate controlled storage"]],
  [/photograph/, ["photographer", "family photographer", "wedding photographer"]],
  [/wedding venue|event venue|banquet|party venue/, ["event venue", "wedding venue", "party venue"]],
  [/funeral|cremat|mortuar/, ["funeral home", "cremation services", "funeral services"]],
  [/sign shop|sign company|signs?$/, ["sign company", "custom signs", "banner printing"]],
  [/print/, ["print shop", "printing services", "business cards"]],
  [/mattress/, ["mattress store", "mattress", "bed store"]],
  [/furniture/, ["furniture store", "sofa", "mattress store"]],
  [/liquor|wine (store|shop)|beer store/, ["liquor store", "wine shop", "beer store"]],
  [/vape|smoke shop|tobacco|cbd/, ["smoke shop", "vape shop", "cbd store"]],
  [/boutique|clothing|apparel/, ["boutique", "women's clothing store", "clothing store"]],
  [/bridal/, ["bridal shop", "wedding dresses", "bridal boutique"]],
  [/gift shop/, ["gift shop", "gifts", "unique gifts"]],
  [/hardware/, ["hardware store", "tools", "home improvement store"]],
  [/bike|bicycle/, ["bike shop", "bike repair", "electric bikes"]],
  [/gun|firearm/, ["gun store", "gun range", "ccw class"]],
  [/hotel|motel|inn$/, ["hotel", "hotels", "extended stay hotel"]],
  [/church|ministr/, ["church", "churches", "non denominational church"]],
];

const norm = s => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9' -]+/g, " ").replace(/\s+/g, " ").trim();

/** Three high-intent keywords for a business, from its Google categories (primary first). */
export function suggestKeywords(categories) {
  const cats = (Array.isArray(categories) ? categories : [categories]).map(norm).filter(Boolean);
  if (!cats.length) return ["", "", ""];
  for (const c of cats) for (const [re, kws] of NICHE_KEYWORDS) if (re.test(c)) return typeof kws === "function" ? kws(c) : kws.slice();
  // Unknown niche: the business's own categories, then the usual buyer phrasings.
  const out = [];
  for (const k of [...cats, `${cats[0]} near me`, `best ${cats[0]}`]) if (!out.includes(k) && out.length < 3) out.push(k);
  return out;
}

const AC_JUNK = /\b(jobs?|hiring|salary|salaries|careers?|employment|certifications?|licen[cs]e|courses?|degree|classes online|meaning|definition|synonyms?|how|what|why|when|who|diy|games?|app|reddit|youtube|wiki(pedia)?|tiktok|for sale|stock|logo|clip ?art|png|meme|quotes?|names?|ideas|vs|cost|costs|price|prices|pay|wage|scholarships?|insurance coverage|uniforms?|supplies list)\b/;

/** Clean Google autocomplete suggestions into usable map keywords. */
export function cleanSuggestions(list, exclude = []) {
  const seen = new Set((exclude || []).map(norm).filter(Boolean)), out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const v = norm(typeof raw === "string" ? raw : raw?.value);
    if (!v || v.length < 3 || v.length > 45 || v.split(" ").length > 6) continue;
    if (AC_JUNK.test(v) || /\b(near me|open now)\b.*\b(near me|open now)\b/.test(v)) continue;
    const key = v.replace(/\bnear me\b/g, "").trim();
    if (!key || seen.has(v) || seen.has(key)) continue;
    seen.add(v); seen.add(key); out.push(v);
  }
  return out;
}

/* ---------------- "customer at home" spot ---------------- */
export const DIRECTIONS = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };
/** Point `miles` away from (lat,lng) on compass bearing `deg` (great-circle). */
export function offsetPoint(lat, lng, miles, deg) {
  const R = 3958.8, d = miles / R, b = deg * Math.PI / 180, p1 = lat * Math.PI / 180, l1 = lng * Math.PI / 180;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: +(p2 * 180 / Math.PI).toFixed(6), lng: +((((l2 * 180 / Math.PI) + 540) % 360) - 180).toFixed(6) };
}

/**
 * Where a real customer most likely lives: of the spots 1 to `maxMi` miles out in each of the 8 directions,
 * the one with the most homes (Census housing units) within `radiusMi`. Ties go to the closer spot.
 * blocks: [{lat, lng, homes, people}] (Census block group interior points). Returns null when no homes are near.
 */
export function bestCustomerSpot(blocks, lat, lng, { maxMi = 5, radiusMi = 1, steps = [1, 2, 3, 4, 5] } = {}) {
  const pts = (blocks || []).filter(b => b && Number.isFinite(b.lat) && Number.isFinite(b.lng) && b.homes > 0);
  const spots = [];
  for (const [dir, deg] of Object.entries(DIRECTIONS)) for (const mi of steps.filter(m => m <= maxMi)) {
    const c = offsetPoint(lat, lng, mi, deg); let homes = 0, people = 0;
    for (const b of pts) if (haversineMi(c, b) <= radiusMi) { homes += b.homes; people += b.people || 0; }
    spots.push({ dir, mi, homes, people, lat: c.lat, lng: c.lng });
  }
  spots.sort((a, b) => b.homes - a.homes || a.mi - b.mi);
  const best = spots[0];
  if (!best || !best.homes) return null;
  // Best spot per direction, so the rep can see the runner-up areas too.
  const byDir = Object.keys(DIRECTIONS).map(d => spots.find(x => x.dir === d)).sort((a, b) => b.homes - a.homes || a.mi - b.mi);
  return { ...best, radiusMi, byDir };
}

/* ---------------- keyword relevance: what each search is really about ---------------- */
const KW_STOP = new Set(["near", "me", "best", "top", "in", "the", "a", "an", "for", "and", "of", "to", "my", "on", "at", "by", "with",
  "open", "now", "cheap", "affordable", "local", "nearby", "around", "area", "service", "services", "company", "companies", "co", "llc", "inc",
  "pro", "pros", "professional", "professionals", "rated", "reviews", "review", "good", "great", "quality", "reliable", "trusted"]);
// Verbs and job words: "hot tub REMOVAL" is about the hot tub.
const KW_ACTION = new Set(["removal", "remove", "removals", "pickup", "pick", "up", "haul", "hauling", "hauler", "haulers", "away", "repair", "repairs",
  "fix", "installation", "install", "installer", "installers", "replacement", "replace", "cleaning", "clean", "cleaner", "cleaners", "contractor",
  "contractors", "shop", "store", "disposal", "dispose", "dump", "estimate", "estimates", "quote", "quotes", "emergency", "same", "day", "24", "hour",
  "hours", "7", "help", "specialist", "specialists", "expert", "experts", "near", "free", "cost", "price"]);
const KW_STATES = new Set(("al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy dc " +
  "alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland " +
  "massachusetts michigan minnesota mississippi missouri montana nebraska nevada ohio oklahoma oregon pennsylvania tennessee texas utah vermont virginia washington wisconsin wyoming").split(" "));
const KW_SYN = { fridge: "refrigerator", fridges: "refrigerator", tv: "television", tvs: "television", couch: "sofa", couches: "sofa", ac: "air", hvac: "air", spa: "tub", jacuzzi: "tub", hottub: "tub" };
// Rough stem so "removed", "removing", "removal" and "tubs" match their base word.
export function stem(w) {
  let t = String(w || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (KW_SYN[t]) t = KW_SYN[t];
  if (/(x|ch|sh|ss)es$/.test(t)) t = t.slice(0, -2);
  else if (t.length > 3 && /[^s]s$/.test(t)) t = t.slice(0, -1);
  if (t.length > 5) t = t.replace(/(ation|ing|er|al|ed|e)$/, "");
  return KW_SYN[t] || t;
}
const words = s => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
/** City from a US address: "100 Main St, McKinney, TX 75069" -> "McKinney". */
export const US_STATES = { al: "alabama", ak: "alaska", az: "arizona", ar: "arkansas", ca: "california", co: "colorado", ct: "connecticut", de: "delaware", fl: "florida", ga: "georgia", hi: "hawaii", id: "idaho", il: "illinois", in: "indiana", ia: "iowa", ks: "kansas", ky: "kentucky", la: "louisiana", me: "maine", md: "maryland", ma: "massachusetts", mi: "michigan", mn: "minnesota", ms: "mississippi", mo: "missouri", mt: "montana", ne: "nebraska", nv: "nevada", nh: "new hampshire", nj: "new jersey", nm: "new mexico", ny: "new york", nc: "north carolina", nd: "north dakota", oh: "ohio", ok: "oklahoma", or: "oregon", pa: "pennsylvania", ri: "rhode island", sc: "south carolina", sd: "south dakota", tn: "tennessee", tx: "texas", ut: "utah", vt: "vermont", va: "virginia", wa: "washington", wv: "west virginia", wi: "wisconsin", wy: "wyoming", dc: "district of columbia" };
/** "450 Century Blvd, Allen, TX 75013" -> "tx" (lowercase 2-letter code), or "". */
export function stateFromAddress(addr) {
  const m = /,\s*([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*(?:,|$)/.exec(String(addr || ""));
  return m && US_STATES[m[1].toLowerCase()] ? m[1].toLowerCase() : "";
}
/**
 * Keep only suggestions a customer near this business would type: drop ones that name another state
 * ("plumber chester va" for a business in Texas) and ones with a business-name or distance tail ("llc", "within 5 mi").
 */
export function localSuggestions(list, { state = "" } = {}) {
  const st = String(state || "").toLowerCase(), stName = US_STATES[st] || "";
  const names = Object.values(US_STATES);
  return (list || []).filter(v => {
    const t = String(v || "").toLowerCase().trim(), w = t.split(/\s+/);
    if (/\b(llc|inc|co|company|corp|on the way|within \d+\s*(mi|mile|miles)|\d+\s*(mi|mile|miles))\b/.test(t)) return false;
    const last = w[w.length - 1], prev = w[w.length - 2];
    if (w.length >= 2 && US_STATES[last] && prev !== "near" && last !== st) return false; // "... va"
    for (const n of names) if (n !== stName && new RegExp("\\b" + n + "\\b").test(t)) return false; // "... virginia"
    return true;
  });
}
export function cityFromAddress(addr) {
  const parts = String(addr || "").split(",").map(x => x.trim()).filter(Boolean);
  const i = parts.findIndex(p => /^[A-Z]{2}(\s+\d{5}(-\d{4})?)?$/.test(p));
  return i > 0 ? parts[i - 1] : (parts.length >= 3 ? parts[parts.length - 2] : "");
}
/**
 * The words a search is really about, as stems. City, state and filler words are dropped,
 * then job words ("removal", "repair"): "hot tub removal mckinney tx" -> ["hot", "tub"].
 * If nothing is left ("junk removal near me"), the job words stay: ["junk", "remov"].
 */
export function keywordCore(term, { city = "" } = {}) {
  const cityW = new Set(words(city));
  const base = words(term).filter(w => !KW_STOP.has(w) && !KW_STATES.has(w) && !cityW.has(w));
  const core = base.filter(w => !KW_ACTION.has(w));
  const pick = core.length ? core : base;
  // label: the search without city or filler ("hot tub removal"); subject: what it's about ("hot tub").
  return { words: pick, stems: [...new Set(pick.map(stem).filter(Boolean))], label: base.join(" "), subject: pick.join(" ") };
}
/** True when every core stem appears in the text (or a stem list). */
export function hasAllStems(textOrStems, stems) {
  if (!stems || !stems.length) return false;
  const have = textOrStems instanceof Set ? textOrStems : new Set((Array.isArray(textOrStems) ? textOrStems : words(textOrStems)).map(stem));
  return stems.every(s => have.has(s));
}
/**
 * How often reviews talk about this search's subject.
 * Uses Google's review topics (counted across all reviews) when one matches,
 * otherwise counts the recent reviews that were read.
 */
export function reviewMentions(rev, core, { city = "" } = {}) {
  if (!rev || rev.error || !core || !core.stems.length) return null;
  // Current data: the text of every review from the last 90 days. Count those, nothing older.
  if (rev.windowDays) {
    if (!Array.isArray(rev.texts)) return null; // text missing: unknown, not 0
    const texts = rev.texts.map(t => (typeof t === "string" ? t : ""));
    const named = texts.filter(x => x && hasAllStems(x, core.stems));
    // Reviews that name the service and the town (for example "plumber" and "Allen"): the strongest local signal.
    const cw = String(city || "").toLowerCase().replace(/[^a-z ]/g, " ").trim();
    const cityHits = cw ? named.filter(x => new RegExp("\\b" + cw.replace(/\s+/g, "\\s+") + "\\b").test(x)).length : null;
    return { topic: null, hits: named.length, read: texts.length, count: named.length, cityHits, city: cw ? city : "", fromTopics: false, windowDays: rev.windowDays, complete: rev.textsComplete !== false };
  }
  const want = new Set(core.stems);
  let topic = null;
  for (const t of Array.isArray(rev.topics) ? rev.topics : []) {
    const ts = words(t.keyword).map(stem).filter(s => !KW_STOP.has(s));
    if (!ts.length) continue;
    const inCore = ts.every(s => want.has(s)), coversCore = core.stems.every(s => ts.includes(s));
    if ((inCore || coversCore) && (!topic || (t.mentions || 0) > topic.mentions)) topic = { keyword: String(t.keyword), mentions: Math.max(0, Math.round(t.mentions || 0)) };
  }
  const texts = Array.isArray(rev.texts) ? rev.texts.filter(t => typeof t === "string" && t.trim()) : [];
  if (!topic && !texts.length) return null; // nothing to count: unknown, not zero
  const hits = texts.filter(x => hasAllStems(x, core.stems)).length;
  return { topic, hits, read: texts.length, count: topic ? topic.mentions : hits, fromTopics: Boolean(topic) };
}

/* ---------------- website relevance ---------------- */
export function hostOf(url) { try { return new URL(/^https?:/i.test(url) ? url : "https://" + url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } }
export function sameSite(a, b) {
  const x = hostOf(a), y = hostOf(b);
  return Boolean(x && y && (x === y || x.endsWith("." + y) || y.endsWith("." + x)));
}
/** Pull links, title and visible words out of a page (no DOM in Workers). */
export function extractPage(html, baseUrl) {
  const src = String(html || "").slice(0, 2_000_000);
  const title = (src.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
  const body = src.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  const links = [], seen = new Set();
  for (const m of body.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u; try { u = new URL(m[1].replace(/&amp;/g, "&"), baseUrl); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || !sameSite(u.href, baseUrl)) continue;
    const href = u.origin + u.pathname.replace(/\/+$/, "/");
    const text = decode(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 80);
    const k = href + "|" + text.toLowerCase();
    if (seen.has(k)) continue; seen.add(k); links.push({ href, text });
    if (links.length >= 600) break;
  }
  const text = decode(body.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
  const stems = [...new Set(words(title + " " + text).map(stem).filter(s => s.length > 1))].slice(0, 6000);
  return { url: baseUrl, title: decode(title).replace(/\s+/g, " ").trim().slice(0, 200), links, stems };
}
function decode(s) {
  return String(s).replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => { const c = +n; return c > 31 && c < 0x10ffff ? String.fromCodePoint(c) : " "; });
}
/** Does the site have a page for this search's subject, or at least mention it? */
export function siteRelevance(page, core, city) {
  if (!page || !core || !core.stems.length) return null;
  const link = page.links.find(l => {
    let path = ""; try { path = decodeURIComponent(new URL(l.href).pathname); } catch {}
    return path.length > 1 && hasAllStems(path.replace(/[-_/.]+/g, " ") + " " + l.text, core.stems);
  });
  const have = new Set(page.stems || []);
  const cityStems = words(city).map(stem);
  // A homepage whose title is about the subject is that service's page (e.g. a junk removal company's homepage).
  const home = !link && page.title && hasAllStems(page.title, core.stems) ? (page.url || null) : null;
  return { page: link ? link.href : home, mentioned: hasAllStems(have, core.stems), city: cityStems.length ? cityStems.every(s => have.has(s)) : null };
}

/* ---------------- what it takes to reach the top 3 for one keyword ---------------- */
const median = a => { const v = a.filter(x => typeof x === "number" && isFinite(x)).sort((x, y) => x - y); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const fmt = n => Math.round(n).toLocaleString("en-US");
/**
 * Facts only, from the table. Each business: { rank, reviews, newReviews, lastReviewDays, mentions,
 * page (true/false/null), webRank (number|null), webChecked, miles, category }.
 * Returns [{ key, text }], most important first.
 */
/**
 * For one keyword: what's holding them back here and what to do about it. Each item has
 * where (the fact, against the top 3) and todo (the action). text = both, for summaries.
 */
export function keywordPlan(you, top3, { label = "", coverage = null, term = "" } = {}) {
  const comp = (top3 || []).filter(Boolean);
  if (!you || !comp.length) return [];
  const out = [], add = (key, where, todo) => out.push({ key, where, todo, text: `${where} ${todo}` });
  const q = label ? `"${label}"` : "this service", search = term ? `"${term}"` : "this search";
  const area = coverage !== null ? ` Top 3 in ${Math.round(coverage)}% of the area checked.` : "";
  if (you.rank && you.rank <= 3) {
    add("hold", `You're #${you.rank} here, in the top 3.${area}`, "Keep getting new reviews every week and keep posting to hold the spot.");
    return out;
  }
  // Category Google matched to this search
  const cats = comp.map(c => c.category).filter(Boolean);
  const common = cats.length ? Object.entries(cats.reduce((m, c) => (m[c] = (m[c] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1])[0] : null;
  const mineKw = [you.category, ...(you.categories || [])].filter(isRealCategory).map(x => x.toLowerCase());
  if (common && common[1] >= 2 && isRealCategory(common[0]) && mineKw.length && !mineKw.includes(common[0].toLowerCase()))
    add("category", `Google shows the top 3 as "${common[0]}" for this search and you as "${you.category}".`, `Make "${common[0]}" your primary Google category if it's your main service, or add it as a second category.`);
  // Service page
  const withPage = comp.filter(c => c.page === true).length;
  if (you.page === false && withPage >= 1)
    add("page", `Your website has no page about ${q}${you.mentioned ? " (it's only mentioned in passing)" : ""}. ${withPage} of the top 3 ${withPage === 1 ? "has" : "have"} one.`,
      `Add a page about ${q}: what you offer, photos of real work, the area you serve, and a way to call or book.`);
  else if (you.page === "nosite" && comp.some(c => c.page === true))
    add("page", `There's no website on your Google profile. ${withPage} of the top 3 ${withPage === 1 ? "has a website with a page" : "have websites with pages"} about ${q}.`, `Link a website to your Google profile, with a page about ${q}.`);
  // Review mentions of the subject
  const mm = median(comp.map(c => c.mentions));
  if (mm !== null && mm >= 2 && typeof you.mentions === "number" && you.mentions < mm * 0.5)
    add("mentions", `Reviews that mention ${q} in the last 90 days: you have ${fmt(you.mentions)}, the top 3 about ${fmt(mm)}.`, "When you ask for a review, ask the customer to mention the service and your city.");
  // Reviews naming the service and the town, last 90 days
  const mc = median(comp.map(c => c.cityMentions));
  if (mc !== null && mc >= 2 && typeof you.cityMentions === "number" && you.cityMentions < mc * 0.5 && you.city)
    add("citymentions", `Reviews that mention ${q} and "${you.city}" in the last 90 days: you have ${fmt(you.cityMentions)}, the top 3 about ${fmt(mc)}.`, `Ask customers to mention the service and "${you.city}" in their review.`);
  // Star rating of the last 90 days
  const r9 = median(comp.map(c => c.rating90));
  if (r9 !== null && typeof you.rating90 === "number" && you.rating90 <= r9 - 0.3)
    add("rating90", `Your reviews from the last 90 days average ${you.rating90.toFixed(1)} stars. The top 3's average ${r9.toFixed(1)}.`, "Reply to every low review, fix what it's about, and ask happy customers to review the same day.");
  // Review count and pace
  const rm = median(comp.map(c => c.reviews));
  if (rm !== null && typeof you.reviews === "number" && rm > you.reviews * 1.5)
    add("reviews", `You have ${fmt(you.reviews)} reviews. The top 3 have about ${fmt(rm)}.`, "Ask every happy customer for a Google review. The review link and QR code in this report make it one tap.");
  const pm = median(comp.map(c => c.newReviews));
  if (pm !== null && typeof you.newReviews === "number" && pm >= 3 && you.newReviews < pm * 0.6) {
    const mo = x => (x / 3 >= 10 ? fmt(x / 3) : (Math.round(x / 3 * 10) / 10).toString());
    add("pace", `You get about ${mo(you.newReviews)} new reviews a month. The top 3 get about ${mo(pm)}.${typeof you.lastReviewDays === "number" && you.lastReviewDays > 21 ? ` Your last one was ${you.lastReviewDays} days ago.` : ""}`,
      "Send your review link the same day as every job. Aim for at least 15 new reviews a month, 30 is better.");
  }
  // Organic web rank
  if (you.webChecked && !you.webRank && you.page !== "nosite" && comp.filter(c => c.webRank).length >= 2) // no site: the step above covers it
    add("web", `When people search ${search} on Google, your website isn't on page 1 below the map. ${comp.filter(c => c.webRank).length} of the top 3 have theirs there.`,
      "Strengthen the website for this search: a page built around it, your city in the page title, and links to it from local sites and directories.");
  // Distance
  const ms = comp.map(c => c.miles).filter(x => typeof x === "number");
  if (typeof you.miles === "number" && ms.length && you.miles > Math.max(...ms) + 0.5)
    add("distance", `You're ${you.miles.toFixed(1)} mi from this search spot. The top 3 are ${Math.min(...ms).toFixed(1)} to ${Math.max(...ms).toFixed(1)} mi away.${area}`,
      "Distance can't be changed, so the other steps here have to make up for it.");
  if (!out.length) add("none", "Your numbers here are close to the top 3's.", "When the numbers are this close, the difference is usually behind the scenes: how strong your website is, how many other sites link to you, and how well your profile is set up. That's exactly the work we do.");
  return out;
}

/* ---------------- biggest gaps: what's wrong and what it takes, across all keywords ---------------- */
const nums = a => a.filter(x => typeof x === "number" && isFinite(x));
const med = a => median(nums(a));
const n0 = n => Math.round(n).toLocaleString("en-US");
const perMonth = x => { const m = x / 3; return m >= 10 ? n0(m) : String(Math.round(m * 10) / 10); };
const listJoin = a => a.length <= 1 ? (a[0] || "") : a.length === 2 ? `${a[0]} and ${a[1]}` : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
const q = s => `"${s}"`;
const range = a => { const v = nums(a); if (!v.length) return ""; const lo = Math.min(...v), hi = Math.max(...v); return lo === hi ? n0(lo) : `${n0(lo)} to ${n0(hi)}`; };
function timeTo(need, perMo) {
  if (!(need > 0)) return "";
  if (!(perMo > 0)) return "never at their current pace";
  const mo = need / perMo;
  return mo < 1.5 ? "about a month" : mo < 24 ? `about ${Math.round(mo)} months` : `about ${Math.round(mo / 12)} years`;
}

/**
 * Turns every comparison number into a ranked list of problems, each with the fix and what it takes.
 * keywords: [{ term, label, rank, you: F, comps: [F] }]
 *   F (per business, per keyword): reviews, newReviews, lastReviewDays, mentions, page (true/false/"nosite"/null),
 *     mentioned, webRank, webChecked, miles, category
 * profile: { you: P, comps: [P] } with P: reviews, newReviews, lastReviewDays, posts, lastPostDays, photos, photosCapped,
 *   rating, replyPct, unclaimed, hoursListed, website. comps are the distinct top-3 businesses across all keywords.
 * Unknown values (null/undefined) never create a gap.
 * Returns { status: [{ term, rank, inTop3, holding: [keys] }], fixes: [{ key, title, problem, fix, short, keywords, score, info? }] }
 */
export function gapReport(keywords, profile, { city = "" } = {}) {
  const kws = (keywords || []).filter(k => k && k.you && Array.isArray(k.comps) && k.comps.length);
  const you = (profile && profile.you) || {}, comps = ((profile && profile.comps) || []).filter(Boolean);
  const out = [], holding = new Map(kws.map(k => [k.term, []]));
  const behind = kws.filter(k => !(k.you.rank && k.you.rank <= 3));
  const add = (f, terms = []) => { out.push({ keywords: terms, ...f }); terms.forEach(t => holding.get(t)?.push(f.key)); };
  const where = city ? ` in ${city}` : "";

  // 1. Basics that block everything else
  if (you.unclaimed === true) add({ key: "claim", score: 100, title: "Claim the Google profile",
    problem: "The profile isn't claimed, so nobody can post, reply to reviews or fix the details.",
    fix: "Claim and verify it in Google Business Profile first. Every other fix depends on it.",
    short: "Profile isn't claimed. Claim and verify it first." }, behind.map(k => k.term));
  if (you.website === false && comps.some(c => c.website)) add({ key: "website", score: 90, title: "Link a website",
    problem: "No website is linked on the profile. Google uses the website to learn which services the business offers.",
    fix: "Link a website with a page for each main service and the area served.",
    short: "No website on the profile. Link one with a page per service." }, behind.map(k => k.term));

  // 2. Category Google matched to each search
  const catGroups = new Map();
  for (const k of behind) {
    const cats = k.comps.map(c => c.category).filter(Boolean);
    const top = Object.entries(cats.reduce((m, c) => (m[c] = (m[c] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1])[0];
    const lc = x => String(x || "").trim().toLowerCase();
    const mine = [k.you.category, ...(k.you.categories || [])].filter(isRealCategory).map(lc);
    if (top && top[1] >= 2 && isRealCategory(top[0]) && mine.length && lc(k.you.category) !== lc(top[0])) {
      const has = mine.includes(lc(top[0])); // on the profile already, just not as the primary
      const g = catGroups.get(top[0]) || { theirs: k.you.category, has, terms: [] }; g.terms.push(k.term); catGroups.set(top[0], g);
    }
  }
  for (const [cat, g] of catGroups) add(g.has
    ? { key: "category", data: { category: cat }, score: 70 + 5 * g.terms.length, title: `Make "${cat}" the primary category`,
      problem: `For ${listJoin(g.terms.map(q))}, the top 3 all have "${cat}" as their primary category. This business has it, but its primary is "${g.theirs}".`,
      fix: `If "${cat}" is the main service, make it the primary category and keep "${g.theirs}" as a secondary one.`,
      short: `Category: top 3's primary is "${cat}"; theirs is "${g.theirs}". Consider switching.` }
    : { key: "category", data: { category: cat }, score: 85 + 5 * g.terms.length, title: `Use the category "${cat}"`,
      problem: `For ${listJoin(g.terms.map(q))}, Google shows the top 3 as "${cat}" and this business as "${g.theirs}".`,
      fix: `Make "${cat}" the primary category if it describes the main service, or add it as a secondary category.`,
      short: `Category: top 3 are "${cat}", they're "${g.theirs}". Add or switch.` }, g.terms);

  // 3. Service pages on the website
  const pageTerms = behind.filter(k => k.you.page === false && k.comps.some(c => c.page === true));
  if (pageTerms.length) {
    const subjects = [...new Set(pageTerms.map(k => k.label || k.term))];
    const have = pageTerms.map(k => k.comps.filter(c => c.page === true).length);
    add({ key: "page", score: 70 + 6 * pageTerms.length, title: `Add a page for ${listJoin(subjects.map(q))}`,
      problem: `The website has no page about ${listJoin(subjects.map(q))}${pageTerms.some(k => k.you.mentioned) ? " (it's only mentioned in passing)" : ""}. ${Math.max(...have)} of the top 3 have one.`,
      fix: `Build one page per service${where ? `, e.g. "${cap(subjects[0])}${where}"` : ""}: what's included, area served, real job photos, a few FAQs and a call button. Link it from the profile's services.`,
      short: `No page for ${listJoin(subjects.map(q))} on the site. Build one per service.` }, pageTerms.map(k => k.term));
  }

  // 4. Reviews: how many, how often, and whether they mention the job
  const yr = typeof you.reviews === "number" ? you.reviews : null;
  if (yr !== null && behind.length) {
    const weakest = behind.map(k => Math.min(...nums(k.comps.map(c => c.reviews)))).filter(isFinite);
    const target = weakest.length ? Math.max(...weakest) : null; // enough to match the weakest top-3 business on every keyword behind
    if (target !== null && target > yr * 1.25) {
      const need = target - yr, paceNow = typeof you.newReviews === "number" ? you.newReviews / 3 : null;
      const paceTop = med(comps.map(c => c.newReviews)), paceTopMo = paceTop !== null ? paceTop / 3 : null;
      const when = [paceNow !== null ? `At ${perMonth(you.newReviews)} a month (their pace now) that's ${timeTo(need, paceNow)}` : "",
        paceTopMo ? `at ${perMonth(paceTop)} a month (the top 3's pace), ${timeTo(need, paceTopMo)}` : ""].filter(Boolean).join("; ");
      add({ key: "reviews", score: 60 + Math.min(30, 10 * Math.log2(target / Math.max(1, yr))), title: `Get to about ${n0(target)} reviews`,
        problem: `${n0(yr)} reviews. The top 3 have ${range(behind.flatMap(k => k.comps.map(c => c.reviews)))}.`,
        fix: `About ${n0(need)} more reviews puts them level with the weakest top-3 business on ${behind.length === kws.length ? "every keyword" : "each keyword they're behind on"}.${when ? " " + when + "." : ""}`,
        short: `Reviews: ${n0(yr)} vs ${range(behind.flatMap(k => k.comps.map(c => c.reviews)))} in the top 3. Need about ${n0(need)} more.` }, behind.map(k => k.term));
    }
  }
  // Review pace: behind the top 3, or under OnCall Local's minimum of 15 new reviews a month.
  const pm = med(comps.map(c => c.newReviews));
  const behindTop = pm !== null && pm >= 3 && typeof you.newReviews === "number" && you.newReviews < pm * 0.6;
  const underMin = typeof you.newReviews === "number" && you.newReviews / 3 < REVIEW_GOAL.min;
  if (behind.length && (behindTop || underMin)) { // in the top 3 everywhere: the review goal line covers it
    const stale = typeof you.lastReviewDays === "number" && you.lastReviewDays > 21 ? ` The last one was ${you.lastReviewDays} days ago.` : "";
    const top = pm !== null ? ` The top 3 get about ${perMonth(pm)} a month.` : "";
    add({ key: "pace", data: { perMonth: perMonth(pm || 0) }, score: 75 + Math.min(15, 5 * Math.log2(((pm ?? REVIEW_GOAL.min * 3) + 1) / (you.newReviews + 1))),
      title: `Get at least ${REVIEW_GOAL.min} new reviews a month (goal ${REVIEW_GOAL.goal})`,
      problem: `${n0(you.newReviews)} new reviews in 90 days, about ${perMonth(you.newReviews)} a month.${top}${stale}`,
      fix: `Text a review link after every job, the same day. Minimum ${REVIEW_GOAL.min} new reviews every month, goal ${REVIEW_GOAL.goal}.`,
      short: `New reviews: ${perMonth(you.newReviews)}/mo${pm !== null ? ` vs ${perMonth(pm)}/mo for the top 3` : ""}. Need ${REVIEW_GOAL.min}+/mo, goal ${REVIEW_GOAL.goal}.` }, behind.map(k => k.term));
  }
  const menTerms = behind.map(k => ({ k, mine: k.you.mentions, theirs: nums(k.comps.map(c => c.mentions)) }))
    .filter(x => typeof x.mine === "number" && x.theirs.length && median(x.theirs) >= 2 && x.mine < median(x.theirs) * 0.5);
  if (menTerms.length) {
    const parts = menTerms.map(x => `${q(x.k.subject || x.k.label || x.k.term)} (${n0(x.mine)} vs ${range(x.theirs)})`);
    const svc = menTerms[0].k.label || menTerms[0].k.term, both = city ? `the service and the city ("${svc}" and "${city}")` : `the service by name ("${svc}")`;
    add({ key: "mentions", data: { label: svc, city: city || "" }, score: 60 + 5 * menTerms.length, title: city ? "Get reviews that name the job and location" : "Get reviews that name the job",
      problem: `In the last 90 days, few of their reviews mention ${listJoin(parts)} compared with the top 3. Google reads review text to match a business to a search.`,
      fix: `When asking for a review, ask the customer to mention ${both}. Aim for about ${n0(Math.min(...menTerms[0].theirs))} reviews that mention it.`,
      short: `Reviews rarely mention ${listJoin(menTerms.map(x => q(x.k.subject || x.k.label || x.k.term)))}. Ask customers to name the job${city ? " and the city" : ""}.` }, menTerms.map(x => x.k.term));
  }

  // 5. Website showing in Google's regular results
  const webTerms = behind.filter(k => k.you.webChecked && !k.you.webRank && k.you.page !== "nosite" && k.comps.filter(c => c.webRank).length >= 2);
  if (webTerms.length) add({ key: "web", score: 30 + 4 * webTerms.length, title: "Get the website into Google's top 10",
    problem: `The website isn't in Google's top 10 for ${listJoin(webTerms.map(k => q(k.term)))}. Most of the top 3 are.`,
    fix: `Put the service and city in each page's title and heading, and get listed on local sites that link back (chamber, suppliers, sponsors).`,
    short: `Website not in Google's top 10 for ${webTerms.length} keyword${webTerms.length > 1 ? "s" : ""}. Fix titles and local links.` }, webTerms.map(k => k.term));

  // 6. Profile activity
  const po = med(comps.map(c => c.posts));
  if (po !== null && typeof you.posts === "number" && (you.posts < po * 0.5 || (po >= 2 && you.posts === 0))) {
    const last = typeof you.lastPostDays === "number" ? ` Last post ${you.lastPostDays} days ago.` : you.posts === 0 ? " None in 90 days." : "";
    add({ key: "posts", score: 35, title: "Post every week",
      problem: `${n0(you.posts)} posts in 90 days. The top 3 average ${n0(po)}.${last}`,
      fix: `Post once a week: a real job photo, the service and the city${where && behind[0] ? ` (e.g. "${cap(behind[0].label || behind[0].term)}${where} this week")` : ""}.`,
      short: `Posts: ${n0(you.posts)} in 90 days vs about ${n0(po)} for the top 3. Post weekly.` }, behind.map(k => k.term));
  }
  const ph = med(comps.map(c => c.photos)), compCapped = comps.some(c => c.photosCapped);
  if (ph !== null && typeof you.photos === "number" && !you.photosCapped && you.photos < ph * 0.6)
    add({ key: "photos", score: 25, title: "Add real job photos",
      problem: `${n0(you.photos)} photos. The top 3 have about ${n0(ph)}${compCapped ? "+" : ""}.`,
      fix: "Add a few real photos every week: the work, the team, the place, before and after. No stock photos.",
      short: `Photos: ${n0(you.photos)} vs ${n0(ph)}${compCapped ? "+" : ""} for the top 3. Add job photos weekly.` }, behind.map(k => k.term));
  // Directory listings: a wrong phone or ZIP on a big directory confuses customers and Google.
  const nap = you.nap;
  if (nap && nap.wrong && nap.wrong.length) {
    const what = nap.wrong.map(d => d.phone === "differs" ? `${d.name} shows ${fmtPhone(d.shownPhone)}` : `${d.name} shows ZIP ${d.shownZip}`);
    add({ key: "nap", score: 58, data: { dirs: nap.wrong.map(d => d.name) }, title: `Fix the listing on ${listJoin(nap.wrong.map(d => d.name))}`,
      problem: `${listJoin(what)}, which doesn't match the Google profile${you.phone ? ` (${fmtPhone(phoneDigits(you.phone).slice(-10))})` : ""}. Mixed details make Google less sure about the business.`,
      fix: "Log in to each directory and make the name, address and phone match the Google profile exactly.",
      short: `${listJoin(nap.wrong.map(d => d.name))}: phone or address doesn't match Google. Fix it.` }, behind.map(k => k.term));
  }
  if (nap && nap.checked && nap.listed <= 2) add({ key: "citations", score: 22, data: { missing: nap.missing }, title: "Get listed on the big directories",
    problem: `Found on ${nap.listed} of ${nap.checked} major directories we checked. Not found: ${listJoin(nap.missing)}.`,
    fix: "Create free listings with the exact same name, address and phone as the Google profile, starting with Yelp, BBB and Facebook.",
    short: `Listed on ${nap.listed} of ${nap.checked} big directories. Add the rest with matching details.` }, behind.map(k => k.term));

  // Owner replies: always a to-do when they answer fewer than half of recent reviews, whatever the top 3 do.
  const rp = med(comps.map(c => c.replyPct));
  if (typeof you.replyPct === "number" && (you.replyPct < REPLY_MIN || (rp !== null && you.replyPct < 80 && rp >= you.replyPct + 20))) {
    const of = you.replyRead ? ` (${Math.round(you.replyPct * you.replyRead / 100)} of ${you.replyRead})` : "";
    const vs = rp !== null ? ` The top 3 reply to about ${Math.round(rp)}%.` : "";
    const silent = you.replyPct < REPLY_MIN;
    add({ key: "replies", score: silent ? 60 : 30, title: silent ? "Start replying to reviews" : "Reply to every review", data: { notResponding: silent },
      problem: `They reply to ${you.replyPct}% of their reviews from the last 90 days${of}.${vs}${silent ? " Customers and Google both see an owner who doesn't answer." : ""}`,
      fix: "Reply to every review within a day or two, and mention the service and city in the reply.",
      short: `Replies to reviews: ${you.replyPct}%${rp !== null ? ` vs ${Math.round(rp)}% for the top 3` : ""}. Reply to every one.` }, behind.map(k => k.term));
  }
  const ra = med(comps.map(c => c.rating));
  if (ra !== null && typeof you.rating === "number" && ra - you.rating >= 0.2)
    add({ key: "rating", score: 30, title: "Raise the rating",
      problem: `${you.rating.toFixed(1)} stars. The top 3 average ${ra.toFixed(1)}.`,
      fix: "More reviews from happy customers lift the average fastest. Answer the negative ones calmly and offer to make it right.",
      short: `Rating: ${you.rating.toFixed(1)} vs ${ra.toFixed(1)} for the top 3.` }, behind.map(k => k.term));
  if (you.hoursListed === false && comps.some(c => c.hoursListed)) add({ key: "hours", score: 20, title: "Add opening hours",
    problem: "No opening hours on the profile.", fix: "Add regular hours and holiday hours so the profile shows as open.",
    short: "No hours on the profile. Add them." }, behind.map(k => k.term));

  // 7. Distance: can't be fixed, but explains a gap
  const far = behind.filter(k => typeof k.you.miles === "number" && nums(k.comps.map(c => c.miles)).length && k.you.miles > Math.max(...nums(k.comps.map(c => c.miles))) + 0.5);
  if (far.length) {
    const ms = far.flatMap(k => nums(k.comps.map(c => c.miles)));
    add({ key: "distance", score: 5, info: true, title: "Distance from the searcher",
      problem: `From this search spot they're ${far[0].you.miles.toFixed(1)} mi away. The top 3 are ${Math.min(...ms).toFixed(1)} to ${Math.max(...ms).toFixed(1)} mi.`,
      fix: "Distance can't be changed. The fixes above are how a farther business still makes the top 3. Map coverage shows where they already rank.",
      short: `They're farther away (${far[0].you.miles.toFixed(1)} mi) than the top 3 from this spot.` }, far.map(k => k.term));
  }

  const fixes = out.sort((a, b) => (a.info ? 1 : 0) - (b.info ? 1 : 0) || b.score - a.score);
  const status = kws.map(k => ({ term: k.term, rank: k.you.rank || null, inTop3: Boolean(k.you.rank && k.you.rank <= 3), holding: holding.get(k.term) || [] }));
  return { status, fixes };
}
const cap = s => String(s || "").replace(/^./, c => c.toUpperCase());


/* ---------------- free action plan ---------------- */
/** Google's "write a review" link for a business (direct box with a place ID; the profile otherwise). */
export function reviewLink(b) {
  if (!b) return null;
  const pid = String(b.place_id || "");
  if (/^[A-Za-z0-9_-]{16,}$/.test(pid)) return { url: "https://search.google.com/local/writereview?placeid=" + pid, direct: true };
  const cid = /^\d{1,20}$/.test(String(b.cid || "")) ? String(b.cid) : cidFromDataId(b.data_id);
  return cid ? { url: "https://maps.google.com/?cid=" + cid, direct: false } : null;
}

/**
 * Profile strength out of 100, measured against the top 3 (benchmark = their median).
 * Parts with no data are left out and the rest scaled to 100, so a missing number never costs points.
 */
/**
 * Keyword relevance for the score, from the per-keyword facts: do reviews name the service, does the category match
 * the top 3's, is there a website page for it. Returns { you: {mentions, category, site}, top3: {...} } as 0..1 shares
 * (null when unknown), averaged over the keywords checked. Rank itself is left out: it's the result, not a cause.
 */
export function relevanceShares(keywords) {
  const kws = (keywords || []).filter(k => k && k.you && Array.isArray(k.comps) && k.comps.length);
  const avg = a => { const v = a.filter(x => typeof x === "number"); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
  const lc = x => String(x || "").trim().toLowerCase();
  const per = kws.map(k => {
    const ms = med(k.comps.map(c => c.mentions));
    const ment = c => (typeof c.mentions !== "number" ? null : ms === null || ms <= 0 ? 1 : Math.min(1, c.mentions / ms));
    const counts = new Map(); k.comps.forEach(c => { if (c.category) counts.set(lc(c.category), (counts.get(lc(c.category)) || 0) + 1); });
    const top = [...counts].sort((a, b) => b[1] - a[1])[0];
    const common = top && top[1] >= 2 ? top[0] : null;
    const catOf = c => (!common ? null : [c.category, ...(c.categories || [])].filter(Boolean).map(lc).includes(common) ? 1 : 0);
    const anyPage = k.comps.some(c => c.page === true);
    const siteOf = c => (typeof c.page !== "boolean" ? null : c.page || !anyPage ? 1 : 0);
    return { you: { mentions: ment(k.you), category: k.you.category ? catOf(k.you) : null, site: siteOf(k.you) },
      top3: { mentions: avg(k.comps.map(ment)), category: avg(k.comps.map(catOf)), site: avg(k.comps.map(siteOf)) } };
  });
  const pick = (who, key) => avg(per.map(x => x[who][key]));
  return { you: { mentions: pick("you", "mentions"), category: pick("you", "category"), site: pick("you", "site") },
    top3: { mentions: pick("top3", "mentions"), category: pick("top3", "category"), site: pick("top3", "site") } };
}
/**
 * Google score out of 100: the things that get a business into the map pack, each measured against the top 3.
 * Unknown parts aren't scored as zero, but a score needs at least 70% of the points measured; below that it's
 * shown as not enough data instead of a number that only reflects a few parts.
 */
export function profileScore(p, comps) {
  if (!p) return null;
  const cs = (comps || []).filter(Boolean), ref = k => med(cs.map(c => c[k]));
  const ratio = (v, r) => (typeof v !== "number" ? null : r === null || r <= 0 ? 1 : Math.max(0, Math.min(1, v / r)));
  const rRating = ref("rating");
  const known = ["unclaimed", "website", "hoursListed"].filter(k => typeof p[k] === "boolean");
  const parts = [
    { key: "reviews", label: "Reviews", max: 20, v: p.reviews, ref: ref("reviews"), f: ratio(p.reviews, ref("reviews")) },
    { key: "pace", label: "New reviews, 90 days", max: 15, v: p.newReviews, ref: ref("newReviews"), f: ratio(p.newReviews, ref("newReviews")) },
    ...(p.rel ? [
      { key: "mentions", label: "Keyword in reviews", max: 15, v: p.rel.mentions, ref: null, f: p.rel.mentions },
      { key: "category", label: "Category match", max: 15, v: p.rel.category, ref: null, f: p.rel.category },
      { key: "site", label: "Web page for the service", max: 10, v: p.rel.site, ref: null, f: p.rel.site },
    ] : []),
    { key: "posts", label: "Posts, 90 days", max: 10, v: p.posts, ref: ref("posts"), f: ratio(p.posts, ref("posts")) },
    { key: "photos", label: "Photos", max: 10, v: p.photos, ref: ref("photos"), f: p.photosCapped ? 1 : ratio(p.photos, ref("photos")) },
    { key: "replies", label: "Replies to reviews", max: 5, v: p.replyPct, ref: ref("replyPct"), f: typeof p.replyPct === "number" ? Math.max(0, Math.min(1, p.replyPct / 100)) : null },
    { key: "rating", label: "Rating", max: 5, v: p.rating, ref: rRating,
      f: typeof p.rating !== "number" ? null : Math.max(0, Math.min(1, (p.rating - 3.5) / Math.max(0.1, (rRating !== null ? Math.max(rRating, p.rating) : 5) - 3.5))) },
    { key: "basics", label: "Profile basics", max: 10, v: null, ref: null,
      f: known.length ? known.filter(k => (k === "unclaimed" ? !p[k] : p[k])).length / known.length : null },
  ];
  const used = parts.filter(x => x.f !== null);
  if (!used.length) return null;
  const all = parts.reduce((a, x) => a + x.max, 0), total = used.reduce((a, x) => a + x.max, 0);
  parts.forEach(x => { x.points = x.f === null ? null : Math.round(x.f * x.max); });
  const enough = total >= 0.7 * all;
  return { score: enough ? Math.round(used.reduce((a, x) => a + x.f * x.max, 0) / total * 100) : null, enough,
    parts: parts.map(({ f, ...x }) => x), measured: used.length, of: parts.length };
}

/** The 3 do-it-yourself fixes worth doing this week, picked from the gap report. */
export function quickWins(report, { reviewUrl = null } = {}) {
  const how = {
    claim: () => ({ title: "Claim the Google profile", how: "Go to business.google.com, search the business name and follow the steps to verify it." }),
    category: f => ({ title: `Make "${f.data.category}" a category`, how: `On Google, search the business name, tap Edit profile, then Business category. Make "${f.data.category}" the primary category if it fits, or add it.` }),
    pace: () => ({ title: "Text the review link after every job", how: `${reviewUrl ? "Use the review QR code and link in this plan. " : ""}Send it the same day. At least ${REVIEW_GOAL.min} new reviews every month, goal ${REVIEW_GOAL.goal}.` }),
    mentions: f => ({ title: f.data.city ? `Ask customers to mention "${f.data.label}" and "${f.data.city}"` : `Ask customers to mention "${f.data.label}"`,
      how: `Add one line to the review request: "If you can, include the words ${f.data.city ? `'${f.data.label}' and '${f.data.city}'` : `'${f.data.label}'`} in your review." Google reads review text for the job and the place.` }),
    replies: f => ({ title: f.data && f.data.notResponding ? "Start replying to reviews" : "Reply to every review", how: "Start with the newest. Thank them by name and mention the service and city. Then reply to each new one within a day or two." }),
    nap: f => ({ title: `Fix the listing on ${listJoin(f.data.dirs)}`, how: "Log in and make the name, address and phone match the Google profile exactly. Wrong details send calls to the wrong place." }),
    citations: () => ({ title: "Get listed on Yelp, BBB and Facebook", how: "Free listings with the exact same name, address and phone as the Google profile." }),
    hours: () => ({ title: "Add opening hours", how: "Edit profile, then Hours. Add holiday hours too, so the profile never shows the wrong hours." }),
    posts: () => ({ title: "Post one update this week", how: "A real job photo, what was done and the city. It takes about 5 minutes in the Google Maps app." }),
    photos: () => ({ title: "Add 10 real photos", how: "The work, the team and the place, uploaded from your phone in the Google Maps app. No stock photos." }),
  };
  const out = [];
  const fixes = ((report && report.fixes) || []).filter(f => how[f.key] && !f.info);
  // Not answering reviews is always on the to-do list, even when other fixes rank higher.
  const must = fixes.find(f => f.key === "replies" && f.data && f.data.notResponding);
  const picked = fixes.filter(f => f !== must).slice(0, must ? 2 : 3);
  if (must) picked.splice(Math.min(fixes.indexOf(must), picked.length), 0, must);
  for (const f of picked) out.push({ key: f.key, ...how[f.key](f) });
  const keep = [
    { key: "keep-reviews", title: "Keep asking every customer for a review", how: `${reviewUrl ? "Use the review QR code and link in this plan. " : ""}At least ${REVIEW_GOAL.min} new reviews every month, goal ${REVIEW_GOAL.goal}. A steady flow is what holds a top-3 spot.` },
    { key: "keep-posts", title: "Post one update every week", how: "A real job photo, what was done and the city." },
    { key: "keep-replies", title: "Reply to every new review", how: "Thank them by name and mention the service and city." },
  ];
  const covers = { "keep-reviews": "pace", "keep-posts": "posts", "keep-replies": "replies" };
  for (const k of keep) if (out.length < 3 && !out.some(x => x.key === covers[k.key])) out.push(k);
  return out;
}

/** A review request text that asks for the job by name. */
export function reviewRequestText({ name = "", label = "", city = "" } = {}) {
  const words = label && city ? `"${label}" and "${city}"` : label ? `"${label}"` : "";
  return `Hi [first name], thanks for choosing ${name || "us"}! Would you leave us a quick Google review?${words ? ` If you can, include the words ${words} in your review. It helps other people find us.` : ""} Here's the link: [review link]`;
}

/** What reviews talk about: their Google review topics next to the top 3's (summed). */
export function topicsCompare(you, comps) {
  const clean = t => String(t || "").trim().toLowerCase();
  const mine = new Map(); for (const t of (you && you.topics) || []) if (clean(t.keyword)) mine.set(clean(t.keyword), (mine.get(clean(t.keyword)) || 0) + (t.mentions || 0));
  const theirs = new Map(); for (const c of comps || []) for (const t of (c && c.topics) || []) if (clean(t.keyword)) theirs.set(clean(t.keyword), (theirs.get(clean(t.keyword)) || 0) + (t.mentions || 0));
  const top = m => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([keyword, mentions]) => ({ keyword, mentions }));
  const missing = [...theirs.entries()].sort((a, b) => b[1] - a[1]).filter(([k]) => !mine.has(k)).slice(0, 4).map(([keyword, mentions]) => ({ keyword, mentions }));
  // Only compare when both sides have Google's topics; one side missing them says nothing.
  return { you: top(mine), top3: top(theirs), missing, known: Boolean(mine.size && theirs.size) };
}

/** Four ready-to-post Google updates. Brackets are for the owner to fill in; nothing is claimed for them. */
export function postIdeas({ name = "", city = "", phone = "", services = [] } = {}) {
  const sv = [...new Set(services.map(x => String(x || "").trim().toLowerCase()).filter(Boolean))];
  const a = sv[0] || "", b = sv[1] || a;
  const inCity = city ? ` in ${city}` : "", call = phone ? ` Call ${phone}` : " Call us";
  return [
    { title: a ? `${cap(a)}${inCity}` : `Serving ${city || "the area"}`, text: `${a ? `Looking for ${withArticle(a)}${inCity}?` : `Serving${inCity || " the area"}.`} [One line on what you do and why people pick you.]${call} or tap Call to book.`, photo: "A recent job or your team at work" },
    { title: "Recent work", text: `A recent job in [neighborhood]${city ? ", " + city : ""}: [what you did, in one line]. Need the same?${call}.`, photo: "Before and after" },
    { title: "Thank you", text: `Thank you${city ? ", " + city : ""}! Every review helps neighbors find a business they can trust. If ${name || "we"} helped you, we'd love a quick Google review.`, photo: "Your team" },
    { title: "Question we get a lot", text: `"[A question customers often ask${b ? ` about ${b}` : ""}]" [Your answer in two lines.] Have another question?${call}.`, photo: "Your place or your work" },
  ];
}

// "a chiropractor", "a hair salon", but "hot tub removal" and "pizza" stay as they are.
const KIND = /(er|or|ist|ian|ant|man|salon|shop|studio|store|company|center|centre|clinic|agency|restaurant|bar|cafe|spa|gym|firm|office|service|contractor|attorney|vet|daycare|school|hotel|church|bakery|florist|realtor|dentist|groomer)$/;
const NOT_KIND = /(repair|removal|cleaning|installation|replacement|care|pickup|hauling|washing|service[s]? near me|painting|roofing|plumbing|landscaping|remodeling|lessons|classes|treatment|therapy|delivery|food|catering|detailing|towing)$/;
export function withArticle(label) {
  const t = String(label || "").trim();
  if (!t || NOT_KIND.test(t) || !KIND.test(t)) return t;
  return (/^[aeiou]/i.test(t) ? "an " : "a ") + t;
}

/* ---------------- what the top 3 is worth ----------------
   Studies, kept to the numbers that are widely published and easy to check:
   - SOCi (12.9 billion data points): businesses in the top 3 get 93% more calls, website clicks and
     direction requests than businesses ranked 4 to 10.
   - First Page Sage (2026): each top-3 spot gets about 12 to 15 clicks per 100 searches that show a map.
   The owner supplies the money side: average job value and how many of 10 calls become jobs. */
export const MAP_PACK = { lift: 0.93, liftSource: "SOCi", perSpotLow: 12, perSpotHigh: 15, perSpotSource: "First Page Sage, 2026",
  top3Share: 44, belowShare: 8, splitSource: "seoClarity and BrightLocal" };
/** Plain explanation of the "top 3" for owners who don't know the term. */
export function mapPackIntro(term) {
  const q = String(term || "").trim();
  return `Search ${q ? `"${q}"` : "for a service"} on Google: the 3 businesses on the map above the websites are the Google map pack, the top 3.`;
}
export function valueEstimate({ jobValue, closeOf10, calls, bestRank } = {}) {
  const num = v => (v === "" || v === null || v === undefined || !isFinite(Number(v)) ? null : Number(v));
  const job = num(jobValue), close = num(closeOf10), c = num(calls);
  const money = n => "$" + Math.round(n).toLocaleString("en-US");
  const inTop3 = Number.isInteger(bestRank) && bestRank <= 3;
  const out = { inTop3,
    split: `The top 3 get about ${MAP_PACK.top3Share}% of the clicks. Every business ranked 4th or lower shares about ${MAP_PACK.belowShare}%.`,
    share: `For every 100 people who search, each top-3 business gets about ${MAP_PACK.perSpotLow} to ${MAP_PACK.perSpotHigh} of the clicks.`,
    lift: "Top-3 businesses get about 93% more calls, website clicks and direction requests than businesses ranked 4 to 10." };
  if (job > 0 && close > 0 && close <= 10 && c !== null && c >= 0) {
    const extra = Math.round(c * MAP_PACK.lift), jobs = extra * close / 10, mo = jobs * job;
    const jobsTxt = jobs >= 10 ? String(Math.round(jobs)) : String(Math.round(jobs * 10) / 10);
    out.money = { now: c, extra, jobs: Number(jobsTxt), month: Math.round(mo), year: Math.round(mo * 12),
      text: `If their Google calls rise the same way, ${c} a month becomes about ${c + extra}: about ${extra} more calls, ${jobsTxt} more jobs at ${close} in 10, worth about ${money(mo)} a month (${money(mo * 12)} a year) at ${money(job)} a job.` };
  }
  return out;
}

/* OnCall Local's review standard for every client. */
/** Below this share of recent reviews answered, the owner counts as not responding. */
export const REPLY_MIN = 50;
export const REVIEW_GOAL = { min: 15, goal: 30 };
export function reviewGoalLine(newReviews90) {
  const now = typeof newReviews90 === "number" ? ` Right now: about ${perMonth(newReviews90)} a month.` : "";
  return { head: `Review goal: at least ${REVIEW_GOAL.min} new Google reviews every month. Aim for ${REVIEW_GOAL.goal}.`, now: now.trim() };
}

// Dates come as ISO strings, unix seconds/ms, "Jan 13, 2026" or "2 weeks ago".
export function whenToIso(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" || /^\d{9,13}$/.test(String(v))) { const n = Number(v); return new Date(n < 1e12 ? n * 1000 : n).toISOString(); }
  const s = String(v).trim(), rel = /^(a|an|one|\d+)\s+(minute|hour|day|week|month|year)s?\s+ago$/i.exec(s);
  if (rel) { const n = /^\d+$/.test(rel[1]) ? +rel[1] : 1, d = { minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 30.44, year: 365.25 }[rel[2].toLowerCase()]; return new Date(Date.now() - n * d * 86400000).toISOString(); }
  const t = Date.parse(s.replace(/ UTC$/, "Z").replace(" ", "T")); if (!isNaN(t)) return new Date(t).toISOString();
  const t2 = Date.parse(s); return isNaN(t2) ? null : new Date(t2).toISOString();
}


/* ---------------- directory check (name, address, phone) ---------------- */
export const DIRECTORIES = [
  { key: "yelp", name: "Yelp", host: "yelp.com" }, { key: "facebook", name: "Facebook", host: "facebook.com" },
  { key: "bbb", name: "BBB", host: "bbb.org" }, { key: "yp", name: "Yellow Pages", host: "yellowpages.com" },
  { key: "angi", name: "Angi", host: "angi.com" }, { key: "nextdoor", name: "Nextdoor", host: "nextdoor.com" },
  { key: "mapquest", name: "MapQuest", host: "mapquest.com" },
];
const phoneDigits = v => String(v || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
/** US phone numbers in a piece of text, as 10 digits. */
export function phonesIn(text) {
  const out = new Set(), re = /(?:\+?1[\s.-]?)?\(?(\d{3})\)?[\s.-]?(\d{3})[\s.-](\d{4})\b/g; let m;
  while ((m = re.exec(String(text || "")))) out.add(m[1] + m[2] + m[3]);
  return [...out];
}
const nameWords = n => String(n || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]/g, " ").split(/\s+/)
  .filter(w => w && !["llc", "inc", "co", "the", "and", "of", "company", "corp", "ltd", "services", "service"].includes(w));
/** Does a directory result's title name this business? Most of the name's words must be there. */
export function namesBusiness(title, name) {
  const want = nameWords(name), have = new Set(nameWords(title));
  if (!want.length) return false;
  return want.filter(w => have.has(w)).length / want.length >= 0.6;
}
/**
 * One directory, from its search results: listed or not, and whether the phone and ZIP it shows match Google's.
 * Only what the result text shows is judged: a phone or ZIP that isn't shown is "unknown", never a match or a miss.
 */
export function napFromResults(dir, results, biz) {
  const hit = (results || []).find(r => r && r.link && hostOf(r.link).endsWith(dir.host) && namesBusiness(r.title, biz.name)
    && !/\/(search|find|c\/|categories)\b/i.test(new URL(r.link).pathname));
  if (!hit) return { key: dir.key, name: dir.name, listed: false };
  const text = `${hit.title || ""} ${hit.snippet || ""} ${(hit.attributes && Object.values(hit.attributes).join(" ")) || ""}`;
  const want = phoneDigits(biz.phone).slice(-10), phones = phonesIn(text);
  const phone = !phones.length || !want ? "unknown" : phones.includes(want) ? "match" : "differs";
  const zipWant = (/\b(\d{5})(?:-\d{4})?\s*(?:,\s*(?:USA|United States))?\s*$/.exec(String(biz.address || "")) || [])[1];
  const zips = [...String(text).matchAll(/\b[A-Z]{2}\s+(\d{5})\b/g)].map(m => m[1]);
  const zip = !zips.length || !zipWant ? "unknown" : zips.includes(zipWant) ? "match" : "differs";
  return { key: dir.key, name: dir.name, listed: true, url: hit.link, phone, shownPhone: phone === "differs" ? phones[0] : null, zip, shownZip: zip === "differs" ? zips[0] : null };
}
export const fmtPhone = d => (/^\d{10}$/.test(d) ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d);
/** Summary of the directory check for the gaps and the checklist. */
export function napSummary(nap) {
  if (!nap || !Array.isArray(nap.dirs)) return null;
  const done = nap.dirs.filter(d => d.listed !== null && d.listed !== undefined), listed = done.filter(d => d.listed), wrong = listed.filter(d => d.phone === "differs" || d.zip === "differs");
  if (!done.length) return null;
  return { checked: done.length, listed: listed.length, wrong, missing: done.filter(d => !d.listed).map(d => d.name), failed: nap.dirs.length - done.length };
}
