// Fake SerpApi + Census geocoder + Google short links for local end-to-end tests.
// Response shapes follow SerpApi's documented google_maps, google_maps_reviews, google_maps_posts and google_maps_photos APIs.
import http from "node:http";
const CENTER = { lat: 33.1031, lng: -96.6706 };
const ME = { title: "Allen Hair Studio", data_id: "0xa:0x100", place_id: "ChIJAllenHairStudio_0001", data_cid: "256", address: "100 Main St, Allen, TX 75013", phone: "(972) 555-1234", rating: 4.5, reviews: 88, type: "Hair salon", types: ["Hair salon"], gps_coordinates: { latitude: CENTER.lat, longitude: CENTER.lng }, hours: "Open ⋅ Closes 7 PM" };
const stats = { total: 0 };
const now = Date.now(), ago = d => new Date(now - d * 86400000).toISOString();
const send = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
const comps = ["Glow Salon", "Shear Magic", "Studio 121", "Main Street Cuts", "The Hair Bar", "Bella Salon", "Twist & Shout", "Salon Lofts", "Ulta Beauty", "Great Clips",
  "Supercuts", "Sport Clips", "Fantastic Sams", "Hair Lab", "Mane Event", "Color Studio", "Allen Blowout", "Luxe Hair", "Rooted Salon", "Kutz",
  ...Array.from({ length: 20 }, (_, i) => `Neighborhood Salon ${i + 21}`)]
  .map((t, i) => ({ title: t, data_id: `0xa:0x${(i + 1).toString(16)}`, place_id: "PC" + i, rating: +(4.9 - i * 0.05).toFixed(1), reviews: 410 - i * 15, type: "Hair salon",
    website: ["http://127.0.0.1:8788/site/glow/", "http://127.0.0.1:8788/site/shear/", "http://127.0.0.1:8788/site/broken/"][i] || undefined,
    address: `${200 + i} Park Ave, Allen, TX`, phone: `(972) 555-${2000 + i}`, gps_coordinates: { latitude: CENTER.lat + 0.005 * (i + 1), longitude: CENTER.lng - 0.004 * (i % 3) } }));

// The ranked list for a search from a spot (same rules for SerpApi and Serper).
function mapsList(q, llStr) {
  const ll = (llStr || "").match(/@(-?[\d.]+),(-?[\d.]+),(\d+)z/);
  if (!ll) return null;
  const lat = +ll[1], lng = +ll[2];
  const d = Math.hypot(lat - CENTER.lat, (lng - CENTER.lng) * 0.84) * 69;
  const myRank = q.includes("gone") || lng > CENTER.lng + 0.012 ? null : q.includes("deep") ? 26 : Math.min(20, (q.includes("near me") ? 5 : 1) + Math.round(d * 4));
  const list = comps.map(c => ({ ...c }));
  if (myRank) list.splice(myRank - 1, 0, q.includes("aliascase") ? { ...ME, title: "AHS Hair Lounge", data_id: "0xa:0x999", place_id: "PALIAS", data_cid: "999", phone: "(972) 555-7777" } : { ...ME });
  return list;
}
const cidOf = p => p.data_cid || (p.data_id ? BigInt("0x" + p.data_id.split(":0x")[1]).toString() : undefined);
function readBody(req) { return new Promise(r => { let b = ""; req.on("data", c => (b += c)); req.on("end", () => { try { r(JSON.parse(b || "{}")); } catch { r({}); } }); }); }

let serpapiOff = false; // simulates a SerpApi account that's out of searches
http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/stats") return send(res, 200, stats);
  if (u.pathname === "/serpapi-off") { serpapiOff = u.searchParams.get("on") !== "0"; return send(res, 200, { serpapiOff }); }
  if (u.pathname.startsWith("/site/")) { // tiny fake business websites
    stats.site = (stats.site || 0) + 1;
    const html = b => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(b); };
    if (u.pathname === "/site/glow/") return html(`<html><head><title>Glow Salon | Allen TX</title><script>var x="<a href='/site/glow/fake-hot-tub/'>no</a>"</script></head><body><nav><a href="/site/glow/">Home</a> <a href="/site/glow/hair-salon-services/">Hair Salon Services</a> <a href="https://facebook.com/glow">FB</a></nav><h1>Allen's favorite hair salon</h1><p>Color &amp; balayage.</p></body></html>`);
    if (u.pathname === "/site/shear/") return html(`<html><head><title>Shear Magic</title></head><body><h1>Shear Magic</h1><p>A family hair salon in Allen.</p><a href="/site/shear/contact/">Contact</a></body></html>`);
    res.writeHead(500); return res.end("down");
  }
  if (u.pathname.startsWith("/tiger")) { // fake Census block groups: a dense pocket ~2 mi southeast of the business, a few homes elsewhere
    stats.tiger = (stats.tiger || 0) + 1;
    const bg = (dLat, dLng, hu, pop) => ({ attributes: { HU100: hu, POP100: pop, INTPTLAT: "+" + (CENTER.lat + dLat).toFixed(7), INTPTLON: (CENTER.lng + dLng).toFixed(7) } });
    const all = [bg(-0.0205, 0.0245, 3000, 8100), bg(-0.0215, 0.026, 2500, 7000), bg(0.03, 0, 400, 1000), bg(0, -0.05, 300, 800), bg(0.3, 0.3, 9999, 9999)];
    const off = +u.searchParams.get("resultOffset") || 0, n = 2; // tiny pages to exercise paging
    return send(res, 200, { features: all.slice(off, off + n), ...(off + n < all.length ? { exceededTransferLimit: true } : {}) });
  }
  if (u.pathname.startsWith("/geocoder/")) return send(res, 200, { result: { addressMatches: [{ matchedAddress: "100 MAIN ST, ALLEN, TX, 75013", coordinates: { x: CENTER.lng, y: CENTER.lat } }] } });
  if (u.pathname === "/short/hair") { res.writeHead(302, { location: "/short/hop2" }); return res.end(); }
  if (u.pathname === "/short/hop2") { res.writeHead(302, { location: "https://www.google.com/maps/place/Allen+Hair+Studio/@33.1029,-96.6710,17z/data=!4m6!3m5!1s0x0:0x100!8m2!3d33.1031!4d-96.6706" }); return res.end(); }
  if (u.pathname === "/short/evil") { res.writeHead(302, { location: "https://evil.example.com/steal" }); return res.end(); }
  if (u.pathname.startsWith("/outscraper/")) { // fake Outscraper: only "0xa:0xb" (The Hair Bar) has data
    if (req.headers["x-api-key"] !== "test-outscraper") return send(res, 401, { error: true, errorMessage: "Unauthorized" });
    stats.outscraper = (stats.outscraper || 0) + 1;
    const q = u.searchParams.get("query") || "", path = u.pathname.slice(11);
    if (u.searchParams.get("async") !== "false") return send(res, 400, { error: true, errorMessage: "mock: expected async=false" });
    if (q !== "0xa:0xb") return send(res, 200, { id: "x", status: "Success", data: [[]] });
    const place = { name: "The Hair Bar", google_id: q, place_id: "ChIJHairBar_000000001", verified: false, photos_count: 120,
      posts: [{ post_datetime_utc: ago(3).replace("T", " ").slice(0, 19) + " UTC" }, { post_datetime_utc: ago(40).replace("T", " ").slice(0, 19) }, { post_datetime_utc: ago(200) }] };
    if (path === "/maps/search-v3") return send(res, 200, { id: "s", status: "Success", data: [[place]] });
    if (path === "/maps/reviews-v3") {
      if (u.searchParams.get("sort") !== "newest") return send(res, 400, { error: true, errorMessage: "mock: expected newest" });
      if (!/^\d{9,11}$/.test(u.searchParams.get("cutoff") || "")) return send(res, 400, { error: true, errorMessage: "mock: expected a 90-day cutoff" });
      return send(res, 200, { id: "r", status: "Success", data: [{ ...place, reviews_data: [...Array.from({ length: 10 }, (_, i) => ({ review_text: "ok", review_rating: i < 8 ? 5 : 4, review_datetime_utc: ago(i * 3), owner_answer: i < 4 ? "Thanks!" : null })), { review_text: "old", review_rating: 1, review_datetime_utc: ago(200), owner_answer: null }] }] });
    }
    return send(res, 404, { error: true, errorMessage: "mock: unknown outscraper path" });
  }
  if (u.pathname.startsWith("/serper/")) { // fake Serper (POST JSON, key in X-API-KEY)
    const body = await readBody(req), path = u.pathname.slice(8);
    if (req.headers["x-api-key"] !== "test-serper") return send(res, 403, { message: "Unauthorized.", statusCode: 403 });
    stats.total++; stats.serper = (stats.serper || 0) + 1; stats["serper_" + path] = (stats["serper_" + path] || 0) + 1;
    const q = String(body.q || "");
    if (q.includes("serperdown")) return send(res, 500, { message: "Internal error", statusCode: 500 });
    if (q.includes("serpercredits")) return send(res, 400, { message: "Not enough credits", statusCode: 400 });
    if (path === "maps") {
      const toPlace = (p, i) => ({ position: i + 1, title: p.title, address: p.address, latitude: p.gps_coordinates.latitude, longitude: p.gps_coordinates.longitude,
        rating: p.rating, ratingCount: p.reviews, type: Array.isArray(p.type) ? p.type[0] : p.type, types: p.types, website: p.website, phoneNumber: p.phone,
        openingHours: p.hours ? { Monday: "9 AM-7 PM" } : undefined, cid: cidOf(p), fid: p.title === "Shear Magic" ? undefined : p.data_id, placeId: p.place_id });
      if (body.cid && !q) { const hit = [ME, ...comps].find(x => cidOf(x) === String(body.cid)); stats.serperCid = (stats.serperCid || 0) + 1; return send(res, 200, { places: hit ? [toPlace(hit, 0)] : [] }); }
      if (!body.ll) return send(res, 200, { places: [ME, comps[0]].map(toPlace) }); // name search
      let list = mapsList(q, body.ll) || [];
      const zoom = +((String(body.ll).match(/,(\d+(?:\.\d+)?)z$/) || [])[1] || 14);
      if (q.includes("sparse")) { stats.sparseZooms = [...(stats.sparseZooms || []), zoom]; if (zoom > 12) list = list.slice(0, 5); } // small town: a tight view holds only 5
      const page = Math.max(1, +body.page || 1), items = list.slice((page - 1) * 20, page * 20);
      return send(res, 200, { searchParameters: { q, type: "maps", page }, ll: body.ll, places: items.map((p, i) => ({
        position: i + 1, title: p.title, address: p.address, latitude: p.gps_coordinates.latitude, longitude: p.gps_coordinates.longitude,
        rating: p.rating, ratingCount: p.reviews, type: p.type, types: p.types, website: p.website, phoneNumber: p.phone,
        openingHours: p.hours ? { Monday: "9 AM-7 PM" } : undefined, cid: cidOf(p), fid: p.title === "Shear Magic" ? undefined : p.data_id, placeId: p.place_id })) });
    }
    if (path === "search" && /^site:/.test(q)) { // directory check: Yelp has an old phone, BBB matches, Facebook shows no phone, the rest have nothing
      stats.nap = (stats.nap || 0) + 1;
      const host = q.slice(5).split(" ")[0], name = (q.match(/"([^"]+)"/) || [])[1] || "";
      const r = { "yelp.com": [{ link: "https://www.yelp.com/search?find_desc=" + encodeURIComponent(name), title: "Top 10 Best " + name }, { link: "https://www.yelp.com/biz/allen-hair-studio-allen", title: name + " - Allen, TX - Yelp", snippet: "100 Main St, Allen, TX 75013 (972) 555-9999 Hair Salons" }],
        "bbb.org": [{ link: "https://www.bbb.org/us/tx/allen/profile/hair-salon/allen-hair-studio-1234", title: name + " | BBB Business Profile", snippet: "100 Main St Allen, TX 75013. (972) 555-1234" }],
        "facebook.com": [{ link: "https://www.facebook.com/allenhairstudio", title: name + " | Allen TX", snippet: "Hair salon in Allen. 1,200 likes." }] }[host] || [];
      return send(res, 200, { organic: r });
    }
    if (path === "search") {
      if (!body.location) return send(res, 400, { message: "mock: expected location", statusCode: 400 });
      return send(res, 200, { searchParameters: { q }, organic: [
        { position: 1, link: "https://www.yelp.com/search?find_desc=hair+salon", title: "Top 10 Best Hair Salons in Allen, TX" },
        { position: 2, link: "http://127.0.0.1:8788/site/glow/", title: "Glow Salon | Allen TX" },
        { position: 3, link: "https://www.facebook.com/glow", title: "Glow Salon - Facebook" },
        { position: 5, link: "http://127.0.0.1:8788/site/shear/hair-salon/", title: "Hair Salon in Allen | Shear Magic" }] });
    }
    if (path === "autocomplete") {
      const base = q.trim();
      stats.acLocation = body.location || null;
      const vals = [base, base + " near me", base + " jobs", "how much does a " + base + " cost", base + " for men", base + " open now", "best " + base + " near me", base + " salary", base + " that do balayage", base + " chester va", base + " richmond virginia", base + " near me llc"];
      return send(res, 200, { suggestions: vals.map(value => ({ value })) });
    }
    if (path === "reviews") {
      // Newest first, 10 a page, cursor paging. Same reviews as the SerpApi mock so counts match.
      const id = body.fid || "";
      if (!body.fid && !body.cid && !body.placeId) return send(res, 400, { message: "mock: need fid/cid/placeId", statusCode: 400 });
      if (id === "0xa:0x3") return send(res, 500, { message: "mock: reviews down for this place", statusCode: 500 }); // Studio 121: falls back to SerpApi
      if (body.sortBy !== "newest") return send(res, 400, { message: "mock: expected sortBy newest", statusCode: 400 });
      const all = id === ME.data_id || id === "0xa:0x999"
        ? [{ rating: 5, isoDate: ago(20), snippet: "Great", response: { snippet: "Thank you!" } }, { rating: 3, isoDate: ago(40), snippet: "Okay" }, { rating: 4, isoDate: ago(70), snippet: "Good" }, { rating: 5, isoDate: ago(120), snippet: "Old" }]
        : [...Array.from({ length: 20 }, (_, i) => ({ rating: 5, isoDate: ago(1 + i * 2), snippet: i % 2 ? "Best hair salon in town!" : "Loved my color.", response: i % 2 ? { snippet: "Thanks" } : undefined })),
           { rating: 5, isoDate: ago(60) }, { rating: 4, isoDate: ago(85) }, { rating: 5, isoDate: ago(95) }, { rating: 5, isoDate: ago(130) }];
      const start = +(body.nextPageToken || 0), page = all.slice(start, start + 10);
      stats.serperReviewPages = (stats.serperReviewPages || 0) + 1;
      const strip = id === "0xa:0xb" ? (({ response, ...r }) => r) : (r => r); // like real Serper: no owner replies for this place
      return send(res, 200, { reviews: page.map(r => ({ ...strip(r), date: "recently", user: { name: "A" } })), ...(start + 10 < all.length ? { nextPageToken: String(start + 10) } : {}) });
    }
    return send(res, 404, { message: "mock: unknown serper path", statusCode: 404 });
  }
  const key = u.searchParams.get("api_key");
  if (u.pathname === "/account.json") return key === "test-key" ? send(res, 200, { plan_name: "Developer", searches_per_month: 5000, this_month_usage: 120, total_searches_left: 4880 }) : send(res, 401, { error: "Invalid API key. Your API key should be here: https://serpapi.com/manage-api-key" });
  if (u.pathname !== "/search.json") return send(res, 404, { error: "mock: not found" });
  if (key !== "test-key") return send(res, 401, { error: "Invalid API key. Your API key should be here: https://serpapi.com/manage-api-key" });
  const engine = u.searchParams.get("engine"); stats.total++; stats.serpapi = (stats.serpapi || 0) + 1;
  if (serpapiOff) return send(res, 429, { error: "Your account has run out of searches." }); stats[engine] = (stats[engine] || 0) + 1;
  const q = u.searchParams.get("q") || "", id = u.searchParams.get("data_id"), tok = u.searchParams.get("next_page_token");
  setTimeout(() => {
    if (engine === "google_maps") {
      if (q.includes("nocredits")) return send(res, 429, { error: "Your account has run out of searches." });
      const dcid = u.searchParams.get("data_cid");
      if (dcid) { const c = comps.find(x => cidOf(x) === dcid); stats.cidLookups = (stats.cidLookups || 0) + (c ? 1 : 0);
        return send(res, 200, { place_results: c ? { ...c, type: [c.type] } : { ...ME, type: ["Hair salon"] } }); }
      if (!u.searchParams.get("ll")) return send(res, 200, { local_results: [{ position: 1, ...ME }, { position: 2, ...comps[0] }] });
      if (q.includes("emptyterm")) return send(res, 200, { error: "Google hasn't returned any results for this query." });
      const start = +(u.searchParams.get("start") || 0);
      const list = mapsList(q, u.searchParams.get("ll"));
      // SerpApi-style paging: 20 per page, positions restart on each page (the Worker renumbers them).
      const pageItems = start ? list.slice(19 + start - 20, 19 + start) : [{ title: "salonbooking.co" }, ...list.slice(0, 19)];
      return send(res, 200, { local_results: pageItems.map((p, i) => ({ ...p, position: i + 1 })) });
    }
    if (engine === "google_maps_reviews") {
      const mine = id === ME.data_id || id === "0xa:0x999";
      if (mine) return send(res, 200, { place_info: { title: ME.title, reviews: 88 }, reviews: [
        { rating: 5, iso_date: ago(20), snippet: "Great", response: { snippet: "Thank you!" } }, { rating: 4, iso_date: ago(70), snippet: "Good" },
        { rating: 5, iso_date: ago(120), snippet: "Old" }], topics: [{ keyword: "haircut", mentions: 5, id: "t1" }] });
      if (!tok) return send(res, 200, { place_info: { title: "comp", reviews: 400 }, reviews: Array.from({ length: 20 }, (_, i) => ({ rating: 5, iso_date: ago(1 + i * 2), snippet: i % 2 ? "Best hair salon in town!" : "Loved my color.", response: i % 2 ? { snippet: "Thanks" } : undefined })),
        topics: [{ keyword: "hair", mentions: 40, id: "a" }, { keyword: "balayage", mentions: 12, id: "b" }], serpapi_pagination: { next_page_token: "R2" } });
      return send(res, 200, { reviews: [{ iso_date: ago(60) }, { iso_date: ago(85) }, { iso_date: ago(95) }], serpapi_pagination: { next_page_token: "R3" } });
    }
    if (engine === "google_maps_posts") {
      if (id === ME.data_id || id === "0xa:0x999") return send(res, 200, { posts: [{ title: "Old promo", posted_at: ago(200) }] });
      return send(res, 200, { posts: [{ posted_at: ago(5) }, { posted_at: ago(40) }, { posted_at: ago(80) }, { posted_at: ago(150) }] });
    }
    if (engine === "google_maps_photos") {
      if (id === ME.data_id || id === "0xa:0x999") return send(res, 200, { photos: Array.from({ length: 7 }, () => ({ image: "x" })) });
      return send(res, 200, { photos: Array.from({ length: 10 }, () => ({ image: "x" })), serpapi_pagination: { next_page_token: "P" + (+(tok || "P0").slice(1) + 1) } });
    }
    if (engine === "google") {
      if (!u.searchParams.get("uule")) return send(res, 400, { error: "mock: expected uule" });
      return send(res, 200, { organic_results: [
        { position: 1, link: "https://www.yelp.com/search?find_desc=hair+salon", title: "Top 10 Best Hair Salons in Allen, TX" },
        { position: 2, link: "http://127.0.0.1:8788/site/glow/", title: "Glow Salon | Allen TX" },
        { position: 3, link: "https://www.facebook.com/glow", title: "Glow Salon - Facebook" },
        { position: 5, link: "http://127.0.0.1:8788/site/shear/hair-salon/", title: "Hair Salon in Allen | Shear Magic" }] });
    }
    if (engine === "google_autocomplete") {
      const base = q.trim();
      const vals = [base, base + " near me", base + " jobs", "how much does a " + base + " cost", base + " for men", base + " open now", "best " + base + " near me", base + " salary", base + " that do balayage", base.toUpperCase() + " NEAR ME"];
      return send(res, 200, { suggestions: vals.map((value, i) => ({ value, relevance: 1000 - i, type: "QUERY" })) });
    }
    send(res, 400, { error: "mock: unknown engine " + engine });
  }, 30);
}).listen(8788, "127.0.0.1", () => console.log("mock on 8788"));
