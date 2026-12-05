import re
# End-to-end test against wrangler dev + mock SerpApi. Phone-size screen, real browser.
import sys, json, urllib.request, urllib.error
from playwright.sync_api import sync_playwright, expect
BASE = "http://127.0.0.1:8787/"
errors = []
def ok(c, m):
    print(("PASS " if c else "FAIL ") + m)
    if not c: errors.append(m)
def stats(): return json.load(urllib.request.urlopen("http://127.0.0.1:8788/stats"))
REVIEW = "https://search.google.com/local/writereview?placeid=ChIJAllenHairStudio_0001"
LINK = "https://www.google.com/maps/place/Allen+Hair+Studio/@33.1029,-96.6710,17z/data=!4m6!3m5!1s0x0:0x100!8m2!3d33.1031!4d-96.6706"
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
        geolocation={"latitude": 33.1031, "longitude": -96.6706}, permissions=["geolocation", "clipboard-read", "clipboard-write"], bypass_csp=True)
    pg = ctx.new_page()
    pg.on("console", lambda m: m.type == "error" and errors.append("console: " + m.text))
    pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    pg.goto(BASE); pg.wait_for_load_state("networkidle")
    expect(pg.locator("#banner")).to_contain_text("PIN"); ok(True, "asks for PIN")
    pg.click("#btnSettings"); pg.fill("#pin", "2468"); pg.click("#btnSetSave")
    # 1. link -> business (CID in link -> exact listing)
    pg.fill("#q", LINK); pg.click("#btnFind"); pg.wait_for_selector("#bizBox:not(.hidden)")
    bz = pg.inner_text("#bizBox")
    ok("Allen Hair Studio" in bz and "4.5" in bz and "88" in bz and "Exact map location" in bz, "link fills business, rating, reviews, pin (via Serper)")
    kv = lambda: [pg.input_value(f"#k{i}") for i in range(3)]
    ok(kv() == ["hair salon", "hair stylist", "balayage"], f"top 3 keywords filled for the niche: {kv()}")
    ok("Top 3 for Hair salon" in pg.inner_text("#kwSuggest") and pg.locator("#kwSuggest .chip[aria-pressed=true]").count() == 3, "suggestion box shows the niche and the 3 picks")
    s0 = stats()["total"]
    pg.click("#kwMore"); pg.wait_for_selector("#kwSuggest .chip >> nth=3")
    ideas = pg.eval_on_selector_all("#kwSuggest .chip", "els => els.map(e => e.dataset.kw)")
    pg.locator("#s2").screenshot(path="/tmp/s2.png")
    ok(stats()["total"] - s0 <= 1 and "hair salon for men" in ideas and "hair salon near me" not in ideas and not any(("jobs" in i or "salary" in i or "cost" in i) for i in ideas) and len(ideas) == len(set(ideas)), f"Google ideas: at most 1 search (cached 30 days), junk filtered {ideas}")
    ok(not any(x in ideas for x in ["hair salon chester va", "hair salon richmond virginia", "hair salon near me llc"]) and stats().get("acLocation") == "Allen, Texas, United States", f"Google ideas asked from the business's town, other states dropped: {stats().get('acLocation')} {ideas}")
    pg.click("#k1"); pg.click('#kwSuggest .chip[data-kw="hair salon for men"]')
    ok(kv() == ["hair salon", "hair salon for men", "balayage"], f"tapped idea goes into the focused box: {kv()}")
    pg.click('#kwSuggest .chip[data-kw="balayage"]'); ok(kv()[2] == "", "tapping a picked keyword takes it out")
    pg.click('#kwSuggest .chip[data-kw="hair salon open now"]'); ok(kv()[2] == "hair salon open now", "next idea fills the empty box")
    pg.click("#kwUseTop"); ok(kv() == ["hair salon", "hair stylist", "balayage"], "Use these 3 restores the top 3")
    pg.click("#kwMore") if pg.locator("#kwMore").count() else None
    ok(pg.locator("#kwMore").count() == 0, "ideas stay loaded (no second charge)")
    pg.fill("#k1", "hair salon near me")
    pg.fill("#k2", "gone salon")  # keyword where they don't show up
    pg.screenshot(path="/tmp/e2e2_1.png")
    # 2. run comparison from GPS
    before = stats()["total"]
    st0 = stats()
    pg.click("#btnRun")
    pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    used1 = stats()["total"] - before
    st1 = stats(); d = lambda k: st1.get(k, 0) - st0.get(k, 0)
    ok(d("serper_maps") - d("serperCid") == 6 and 1 <= d("google_maps") <= 3 and d("google_maps") == d("cidLookups"), f"map searches go through Serper; SerpApi only fills in the missing listing ID: serper_maps={d('serper_maps')} serpapi google_maps={d('google_maps')}")
    ok(pg.locator(".kwcard").nth(0).locator(".tbl:not(.ptbl):not(.rtbl) tbody tr", has_text="Shear Magic").first.locator("td[data-l='Photos']").inner_text().strip() == "30+", "business with only a CID still gets its details (photos 30+)")
    call = lambda path, body: pg.evaluate("""async ([p, b]) => { const r = await fetch(p, { method: "POST", headers: { "content-type": "application/json", "x-access-pin": "2468" }, body: JSON.stringify(b) }); return { status: r.status, j: await r.json() }; }""", [path, body])
    ok(pg.evaluate("JSON.parse(localStorage.getItem('ocl2.settings') || '{}').zoom") in (15, None) and pg.input_value("#zoom") == "15", "default map view is the phone view (zoom 15)")
    sp5 = call("/api/keyword", {"term": "sparse plumber", "lat": 33.1031, "lng": -96.6706, "target": {"title": "Allen Hair Studio", "data_id": "0xa:0x100"}, "depth": 30})
    zs = stats().get("sparseZooms", [])
    ok(sp5["status"] == 200 and sp5["j"]["checked"] == 30 and sp5["j"]["closeCount"] == 5 and sp5["j"]["widenedZoom"] == 12 and zs[:4] == [15, 13, 12, 12] or zs[:3] == [15, 13, 12], f"short map view: the close list is kept and more come from wider views up to 30: checked={sp5['j'].get('checked')} close={sp5['j'].get('closeCount')} zooms={zs}")
    ok("are the Google map pack, the top 3" in pg.inner_text("#results .mpintro") and "44%" in pg.inner_text("#results .mpintro"), "results explain the top 3 (map pack)")
    ok("Serper" in pg.inner_text("#credits") and "object" not in pg.inner_text("#credits") and "Outscraper" in pg.inner_text("#credits"), "header counts Serper separately: " + pg.inner_text("#credits"))
    res = pg.inner_text("#results")
    ok(res.count("Keyword") == 3, "three keyword tables")
    t1 = pg.locator(".kwcard").nth(0).inner_text()
    ok("#1" in t1 and "Glow Salon" in t1 and "Shear Magic" in t1, "keyword 1: rank #1, top 3 listed")
    ok("salonbooking.co" not in res, "domain ad never shown in top 3")
    ok("30+" in t1 and "22" in t1, "competitor photos 30+ and 22 new reviews (2 pages)")
    ok(pg.locator(".kwcard").nth(0).locator(".tbl:not(.ptbl):not(.rtbl) tr.you").count() == 2, "prospect in the top 3 is highlighted like circling it")
    t2 = pg.locator(".kwcard").nth(1).inner_text(); ok("#5" in t2, "keyword 2 (near me): rank #5")
    t3 = pg.locator(".kwcard").nth(2).inner_text(); ok("30+" in t3, "keyword 3: not found shows 30+")
    ok(pg.locator(".kwcard").nth(2).locator("ul.list li").count() >= 30, "top 30 listed for keyword 3")
    ok("See the top" in pg.locator(".kwcard").nth(0).inner_text(), "top-30 list available when ranked")
    ok(pg.locator(".kwcard").nth(0).locator("ul.list li.me").count() == 1, "own row highlighted in the top 30")
    pg.locator(".kwcard").nth(0).locator("details.prof:has(.ptbl) > summary").click()
    pt = pg.locator(".kwcard").nth(0).locator(".ptbl")
    ok(pt.is_visible() and pt.locator("tbody tr").count() == 4, "profile details table shown for the prospect and top 3")
    labels = pt.locator("tbody tr").first.evaluate("tr => [...tr.cells].map(c => c.dataset.l)")
    ok(labels == ["Rank", "Business", "Claimed", "Last post", "Last review", "Owner replies", "Hours", "Website"], f"profile details: every data point present {labels}")
    links = pg.eval_on_selector_all("a.gbp", "els => els.map(a => [a.href, a.target, a.rel, a.textContent])")
    ok(len(links) >= 30 and all(h.startswith("https://maps.google.com/?cid=") or h.startswith("https://www.google.com/maps/") for h, *_ in links), f"business names link to Google profiles ({len(links)})")
    ok(all(t == "_blank" and "noopener" in r and txt.strip() for _, t, r, txt in links), "profile links open in a new tab, safely")
    ok(pg.locator("#bizBox a.gbp").count() == 1 and pg.locator(".kwcard").nth(0).locator("tbody a.gbp").count() >= 4, "links on the business card and comparison rows")
    ok(pg.locator(".ps a, .pp a").count() == 0, "printed back stays plain text")
    ok("7" in pg.locator(".kwcard").nth(0).locator("tr.you").first.inner_text(), "prospect photos = 7")
    ok(pg.locator(".wait").count() == 0, "no cells left loading")
    prow = pg.locator(".kwcard").nth(0).locator(".ptbl tbody tr")
    ok("7 months ago" in prow.nth(0).inner_text() and prow.nth(0).locator(".bad").count() >= 1, f"prospect's stale last post flagged: {prow.nth(0).inner_text()!r}")
    ok("5 days ago" in prow.nth(2).inner_text() and "%" in prow.nth(2).inner_text(), f"competitor last post and reply rate filled: {prow.nth(2).inner_text()!r}")
    miles = pg.locator(".kwcard").nth(0).locator("tbody tr").nth(2).inner_text()
    ok(any(x in miles for x in ["0.3", "0.4", "0.7", "0.6", "1.0"]), "competitor distance filled: " + miles.replace("\n", " "))
    # 3. gaps + checklist
    pg.wait_for_function("!document.querySelector('#gaps .spin')", timeout=60000)
    gaps = pg.inner_text("#gaps"); chk = pg.inner_text("#checklist"); st = pg.inner_text("#kwStatus")
    pg.locator("#s3").screenshot(path="/tmp/s3.png")
    pg.wait_for_selector("#pv .pplan svg", timeout=20000)
    pl = pg.inner_text("#plan")
    ok(pg.locator("#pv .pplan").count() == 1 and "Your Free Action Plan" in pl and "out of 100" in pl and "the top 3 average" in pl.lower(), "action plan: the page 3 layout itself is shown")
    ok(pg.locator("#pv .pb .v").count() == 11 and "Keyword in reviews" in pg.inner_text("#pv .pb") and "Map pack rank" not in pg.inner_text("#pv .pb") and re.search(r"In the map pack for \d of 3 keywords", pg.inner_text("#pv .pplan")), "action plan: score has 10 cause parts, no rank part; rank shown beside it")
    ok(pg.locator("#plan a[href='" + REVIEW + "']").count() == 1, "action plan: direct review link to copy")
    ok(pg.locator("#pv ol.qw li").count() == 3 and "Text the review link after every job" in pl and "Start replying to reviews" in pl, "action plan: 3 quick wins; owner answers 33% of reviews, so replying is a to-do")
    ok('include the words "hair salon" and "Allen" in your review' in pg.input_value("#smsText"), "action plan: review request text names the job and the city")
    ok(pg.locator("#pv .cta3").is_visible() and "Review minimum: at least 15" in pl and "Aim for 30" not in pl, "app: review goal and call to action shown on the page")
    ok(pg.locator("#plan .post").count() == 4 and "(972) 555-1234" in pl and "What your reviews talk about" not in pl, "action plan: 4 posts to copy; no one-sided topics box")
    pg.locator("#plan [data-copy-el=smsText]").click(); ok('include the words "hair salon" and "Allen"' in pg.evaluate("navigator.clipboard.readText()"), "action plan: copy text works")
    wo = pg.inner_text("#pv .worthp")
    ok("93% more calls" in wo and "12 to 15" in wo and "SOCi" in wo and "about 44% of the clicks" in wo, "worth: bold map-pack statement with sources")
    box = pg.evaluate("(() => { const w = document.getElementById('pvwrap').getBoundingClientRect(), p = document.querySelector('#pv .pplan').getBoundingClientRect(); return [Math.round(w.width), Math.round(p.width), Math.round(w.height), Math.round(p.height)]; })()")
    ok(abs(box[0] - box[1]) <= 2 and abs(box[2] - (2 * box[3] + round(0.3 * 96 * box[1] / 816))) <= 4, f"preview scaled to fit the card, both pages: {box}")
    ok(pg.locator("#pv .pgap ol.fixes li").count() >= 3 and "Your Full Gap Report" in pg.inner_text("#pv .pgap"), "preview shows page 4, the full gap report")
    pg.click("#pvwrap"); zw = pg.evaluate("document.querySelector('#pv .pplan').getBoundingClientRect().width")
    ok(zw > 800 and pg.locator("#pvwrap.zoom").count() == 1, f"tap the preview: full size ({zw:.0f}px), scrolls inside its box")
    pg.click("#pvwrap"); ok(pg.locator("#pvwrap.zoom").count() == 0, "tap again: fits back")
    ok(pg.locator("#vJob, #vClose, #vCalls").count() == 0 and "$" not in wo, "worth: no calculator, no dollar figure")

    pg.locator("#s5").screenshot(path="/tmp/s5.png")
    order = pg.locator("#gaps li").evaluate_all("els => els.map(e => e.dataset.k)")
    ok(order[:4] == ["website", "pace", "reviews", "mentions"] and "posts" in order and "photos" in order, f"gaps ranked biggest first: {order}")
    ok("Get to about 380 reviews" in gaps and "About 292 more reviews" in gaps and "about 3 years" in gaps, "review target and timeline")
    ok('mention "hair salon" (0 vs 10)' in gaps and "In the last 90 days" in gaps and "0 posts in 90 days" in gaps and "Fix:" not in gaps, "problems carry their numbers (Fix label is CSS)")
    ok("#1, in the top 3" in st and "hair salon near me: #5. Held back by: no website, review count, review pace, reviews don't name the job or city" in st.replace("\n", " ") and "gone salon: not in the top 30" in st, "per-keyword status: " + st.replace("\n", " | "))
    ok("Hair salon" in chk and "7 months ago" in chk and "33% of 3 reviews" in chk and "Star rating, last 90 days" in chk and "4.0 from 3 reviews" in chk and "Hours listed" in chk, "checklist filled, with 90-day replies and rating: " + chk.replace("\n", " | ")[:300])
    # why they rank + plan
    pg.wait_for_function("!document.querySelector('#results .plan .spin')", timeout=60000)
    c1, c2 = pg.locator(".kwcard").nth(0), pg.locator(".kwcard").nth(1)
    ok("What this is worth to you" in c1.locator(".plan").inner_text() and "You're #1, so you're one of the businesses getting those clicks" in c1.locator(".plan .pwhere").inner_text() and "We can do it for you" in c1.locator(".plan .diy").inner_text(), "keyword 1 (rank #1): holding the top 3")
    keys = c2.locator(".plan li").evaluate_all("els => els.map(e => e.dataset.k)")
    ok("What this is costing you" in c2.locator(".plan").inner_text() and "44% of the clicks" in c2.locator(".plan .pwhere").inner_text() and "You're #5, so you share about 8% of the clicks" in c2.locator(".plan .pwhere").inner_text() and "one or two spots away" in c2.locator(".plan .pwhere").inner_text() and c2.locator(".plan .ppain, .plan .phope").count() == 0 and "Glow Salon" in c2.locator(".plan .pwhere").inner_text() and "We can do it for you" in c2.locator(".plan .diy").inner_text() and "Why they're ahead of you" in c2.locator(".plan").inner_text() and "mentions" in keys and "page" not in keys and "website" not in c2.locator(".plan").inner_text().lower(), f"keyword 2 plan names the gaps: {keys}")
    ok('in the last 90 days: you have 0, the top 3 about 10' in c2.locator('.plan li[data-k=mentions]').inner_text(), "review mentions gap uses 90-day reviews: " + c2.locator('.plan li[data-k=mentions]').inner_text())
    rt = c2.locator(".rtbl tbody tr")
    labels = rt.first.evaluate("tr => [...tr.cells].map(c => c.dataset.l)")
    ok(labels == ["Rank", "Business", "Category shown", "Reviews a month", "Rating, 90 days", "Reviews mention it", "Service page", "Google web rank"], f"why-they-rank columns {labels}")
    rows = [rt.nth(k).inner_text().replace("\n", " | ").replace("\t", " | ") for k in range(4)]
    ok("No site" in rows[0] and "0 of 3" in rows[0] and "| 4.0 |" in rows[0] and "0 with \u201cAllen\u201d" in rows[0], f"prospect: no site, 0 of its 3 reviews from the last 90 days mention it, 4.0 stars lately: {rows[0]}")
    ok("Glow Salon" in rows[1] and "Yes" in rows[1] and "#2" in rows[1] and "10 of 22" in rows[1], f"Glow: service page, web #2, 10 of 22 reviews in 90 days mention it (Serper): {rows[1]}")
    ok("Shear Magic" in rows[2] and "Yes" in rows[2] and "#5" in rows[2], f"Shear: ranking page counts as service page, web #5: {rows[2]}")
    ok("Couldn't check" in rows[3] and "10+" in rows[3] and "10 of 22" in rows[3], f"broken site handled; Serper reviews failed so SerpApi filled in, same count: {rows[3]}")
    ok(c2.locator(".rtbl a.svc[href*='hair-salon-services']").count() == 1, "service page links to the real page (script and other-site links ignored)")
    ok("Top 3 categories they don't show" in pg.inner_text("#checklist"), "checklist compares categories")
    ok(stats().get("site", 0) >= 3, "websites fetched")
    # map coverage from the keyword card
    pg.locator("#s4 summary").click(); pg.select_option("#gridN", "3"); s0 = stats()["total"]
    c2.locator(".cov").click()
    pg.wait_for_function("document.querySelectorAll('.kwcard')[1].querySelector('.covrow').innerText.includes('in the top 3 at')", timeout=60000)
    cov = pg.locator(".kwcard").nth(1).locator(".covrow").inner_text()
    ok(stats()["total"] - s0 == 9 and "of 9 spots checked" in cov and "Within about 1.5 mi of the business" in cov and "grid" not in cov, f"map coverage for keyword 2: 9 searches, shown on its card: {cov!r}")
    ok('"hair salon near me"' in pg.inner_text("#scanStats"), "grid labelled with its keyword")
    ar = pg.locator(".kwcard").nth(1).locator(".area")
    ok(ar.count() == 1 and "Average rank within about 1.5 mi (9 spots)" in ar.inner_text() and ar.locator("tr.you").count() == 1 and ar.locator("tbody tr").count() >= 3 and ar.inner_text().count("top 3 here") == 3,
       "average rank in the scanned area for them and the competitors: " + ar.inner_text().replace("\n", " | ")[:300])
    pv4 = pg.locator("#pv .pgap"); pg.set_viewport_size({"width": 1400, "height": 1000}); pg.evaluate("document.getElementById('pvwrap').click()"); pg.wait_for_timeout(400); pv4.screenshot(path="/tmp/pv4.png"); pg.evaluate("document.getElementById('pvwrap').click()"); pg.set_viewport_size({"width": 390, "height": 844})
    ok(pv4.locator(".area4").count() == 1 and "Your average rank around the business" in pv4.inner_text() and pv4.locator(".area4 .hm4 figure").count() == 2 and pv4.locator(".clk").count() == 0,
       "page 4 swaps the click chart for the average rank around the business, with 2 heat maps: " + str([pv4.locator(".area4").count(), pv4.locator(".area4 .hm4 figure").count(), pv4.locator(".clk").count(), pv4.locator("ol.fixes li").count()]))
    ok(ar.locator(".hmf").count() == 4 and ar.locator(".hmf").first.locator(".hm span").count() == 9 and "You" in ar.locator(".hmf").first.inner_text(), "heat maps for them and the top 3 others")
    ok(pg.locator(".kwcard").nth(0).locator(".covrow").inner_text().count("in the top 3 at") == 0, "coverage only on the keyword that was scanned")
    pg.screenshot(path="/tmp/e2e2_2.png", full_page=True)
    # rank between 21 and 30 only shows because we fetch the second page
    pg.fill("#k0", "deep salon"); pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    ok("#26" in pg.locator(".kwcard").nth(0).locator("tr.you").first.inner_text(), "rank #26 found on page 2")
    pg.fill("#k0", "hair salon"); pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    # cache: run again -> only keyword searches, competitor details reused
    gm0 = stats().get("google_maps", 0)
    before = stats()["total"]; pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    used2 = stats()["total"] - before
    ok(stats().get("google_maps", 0) == gm0, "second run: listing IDs come from cache, 0 SerpApi map searches")
    # history: both runs saved, trend + change shown, old pull opens read-back
    pg.wait_for_timeout(800)
    pg.click("#btnHist"); pg.wait_for_selector("#histList .hgrp")
    h = pg.inner_text("#histList"); n_pulls = pg.locator("#histList .hpulls li").count()
    first2 = [pg.locator("#histList .hpulls li").nth(k).inner_text().replace("\n", " ") for k in range(2)]
    ok(pg.locator("#histList .hgrp").count() == 1 and n_pulls >= 2 and f"{n_pulls} pulls" in h and all("hair salon near me: #5" in x for x in first2), f"history: every run saved ({n_pulls}), newest show their ranks")
    pg.locator("#dlgHist").screenshot(path="/tmp/hist.png")
    ok(pg.locator("#histList .htrend tbody tr").count() >= 3 and pg.locator("#histList .htrend thead th").count() >= 3, "history: rank-over-time table")
    ok(pg.locator("#histList .hpulls li").first.locator(".note", has_text="=").count() >= 1, "history: change vs previous pull shown")
    pg.fill("#histFilter", "zzz"); ok("Nothing matches" in pg.inner_text("#histList"), "history search filters"); pg.fill("#histFilter", "near me")
    pg.locator("#histList [data-open]").last.click(); pg.wait_for_selector(".viewing")
    ok("Saved pull from" in pg.inner_text("#results") and pg.locator(".kwcard").count() == 3, "older pull opens with its results")
    pg.click("#btnHist"); pg.wait_for_selector("#histList .hgrp")
    pg.locator("#histList [data-del]").first.click(); pg.locator("#histList [data-del]").first.click()
    try: pg.wait_for_function(f"document.querySelectorAll('#histList .hpulls li').length === {n_pulls - 1}", timeout=8000)
    except Exception: pass
    ok(pg.locator("#histList .hpulls li").count() == n_pulls - 1, "pull deleted (two taps)")
    pg.click("#btnHistClose")
    pg.reload(); pg.wait_for_load_state("networkidle"); pg.click("#btnHist"); pg.wait_for_selector("#histList .hgrp")
    ok(pg.locator("#histList .hpulls li").count() == n_pulls - 1, "history kept on the server after reload"); pg.click("#btnHistClose")
    ok(used2 <= 6, f"second run reuses details: {used2} searches (first run {used1})")
    # details saved by the previous version (no review topics/text) are refetched, not shown as 0
    pg.evaluate("""() => { const d = JSON.parse(localStorage.getItem('ocl2.draft'));
      for (const k in d.details) if (d.details[k].reviews) { delete d.details[k].reviews.texts; delete d.details[k].reviews.topics; delete d.details[k].reviews.windowDays; }
      localStorage.setItem('ocl2.draft', JSON.stringify(d)); }""")
    pg.reload(); pg.wait_for_selector("#bizBox:not(.hidden)")
    ok("of" not in pg.locator(".kwcard").nth(1).locator(".rtbl tbody tr").nth(1).locator("td[data-l='Reviews mention it']").inner_text(), "old saved data shows n/a, not a false 0")
    s0 = stats()["total"]; pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    pg.wait_for_function("!document.querySelector('#results .plan .spin')", timeout=60000)
    m = pg.locator(".kwcard").nth(1).locator(".rtbl tbody tr").nth(1).locator("td[data-l='Reviews mention it']").inner_text()
    ok(m.strip().startswith("10 of 22"), f"old details refetched with 90-day review text (server cache, {stats()['total'] - s0} searches): {m!r}")
    # search as a customer 3 miles north
    pg.click("#fromSeg button[data-v=away]")
    pg.wait_for_function("document.getElementById('awayPickMsg').textContent.includes('Busiest area')", timeout=20000)
    ok(pg.input_value("#awayMi") == "2" and pg.input_value("#awayDir") == "southeast" and "2 mi southeast" in pg.inner_text("#awayPickMsg") and "5,500 homes" in pg.inner_text("#awayPickMsg"),
       "Miles away recommends the busiest area within 5 mi: " + pg.inner_text("#awayPickMsg"))
    call = lambda path, body: pg.evaluate("""async ([p, b]) => { const r = await fetch(p, { method: "POST", headers: { "content-type": "application/json", "x-access-pin": "2468" }, body: JSON.stringify(b) }); return { status: r.status, j: await r.json() }; }""", [path, body])
    sp = call("/api/spot", {"lat": 33.1031, "lng": -96.6706})["j"]
    ok(sp["best"]["dir"] == "southeast" and sp["best"]["mi"] == 2 and sp["blocks"] == 5 and sp["cached"] is True, f"spot endpoint pages Census data and caches: {json.dumps({k: sp[k] for k in ['blocks','cached']})}")
    import urllib.request, urllib.error
    try: urllib.request.urlopen(urllib.request.Request(BASE + "api/spot", data=b'{"lat":"x"}', headers={"content-type": "application/json", "x-access-pin": "2468"})); bad = 200
    except urllib.error.HTTPError as he: bad = he.code
    ok(bad == 400, "spot endpoint rejects a bad location")
    pg.select_option("#awayMi", "3"); pg.select_option("#awayDir", "north")
    ok("You picked a different spot" in pg.inner_text("#awayPickMsg"), "manual choice still allowed and noted")
    ok(pg.locator("#awayRow").is_visible(), "miles-away options shown")
    pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    k1 = pg.locator(".kwcard").nth(0).inner_text()
    ok("3 mi north of the business" in k1, "label shows 3 mi north")
    ok("3.0" in pg.locator(".kwcard").nth(0).locator("tr.you").first.inner_text(), "business is 3.0 mi from the search spot")
    import re; rk = re.search(r"#(\d+)", pg.locator(".kwcard").nth(0).locator("tr.you").first.inner_text()); ok(rk and int(rk.group(1)) > 1, "rank drops when searching from 3 mi away: #" + (rk.group(1) if rk else "?"))
    pg.click("#fromSeg button[data-v=gps]"); pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    # print the filled-in flyer back
    pg.evaluate("window.__printed = 0; window.print = () => { window.__printed++; }; 0")
    pg.click("#btnPrint")
    pg.wait_for_timeout(300); ok(pg.evaluate("window.__printed") == 1, "Print button builds the sheet and opens print: " + pg.inner_text("#sheetMsg") + " printed=" + str(pg.evaluate("window.__printed")))
    ok(pg.locator("#banner").is_hidden() and pg.evaluate("document.documentElement.outerHTML").count("__PAGE_BUILD__") == 0, "page carries its build and isn't flagged as outdated")
    # online report: link + QR on page 4, saved, opens without the PIN, no scripts from the stored pages
    p4 = pg.locator("#printSheet .pgap")
    rid = pg.evaluate("JSON.parse(localStorage.getItem('ocl2.draft')).reportId")
    ok(rid and len(rid) == 10 and p4.locator(".onl svg").count() == 1 and ("/r/" + rid) in p4.inner_text(), f"page 4 has the online report link and QR: {rid}")
    vw = json.loads(urllib.request.urlopen(BASE + "api/view?id=" + rid).read())
    ok(vw["state"]["business"]["title"] and len(vw["state"]["results"]) == 3 and vw["state"]["details"], "online report data opens without a PIN")
    try: urllib.request.urlopen(BASE + "api/view?id=zzzzzzzzzz"); miss = 200
    except urllib.error.HTTPError as he: miss = he.code
    ok(miss == 404, "unknown report link is a 404")
    vctx = pg.context.browser.new_context(viewport={"width": 390, "height": 844}); rp2 = vctx.new_page(); verr = []
    rp2.on("pageerror", lambda x: verr.append(str(x))); rp2.on("request", lambda rq: verr.append("api " + rq.url) if "/api/" in rq.url and "/api/view" not in rq.url and "/api/health" not in rq.url else None)
    rp2.goto(BASE + "r/" + rid); rp2.wait_for_selector(".kwcard", timeout=15000); rp2.wait_for_timeout(800)
    vt = rp2.inner_text("body")
    ok(rp2.locator(".kwcard").count() == 3 and rp2.locator("#gaps li").count() >= 3 and rp2.locator("#checklist li").count() >= 9 and rp2.locator("#pv .pplan").count() == 1 and "Google report for" in vt,
       "online report is the full app report: keyword cards, gaps, checklist, action plan")
    ok(rp2.locator("#s1").is_hidden() and rp2.locator("#s2").is_hidden() and rp2.locator("#btnPrint").is_hidden() and rp2.locator("#btnSettings").is_hidden() and rp2.locator(".them:visible").count() == 0, "online report is read-only: no search, keyword, print or settings controls")
    ok(not verr, "online report makes no searches and has no errors: " + str(verr[:3]))
    ok(rp2.evaluate("document.documentElement.scrollWidth") <= 392, "online report fits a phone screen")
    ok(rp2.evaluate("localStorage.getItem('ocl2.draft')") is None, "opening the report saves nothing on the viewer's device")
    rp2.screenshot(path="/tmp/view_phone.png", full_page=True); vctx.close()
    nb = pg.inner_text("#napBox")
    ok("Phone shows (972) 555-9999" in nb and "Listed, phone matches" in nb and "Not found" in nb and nb.count("Not found") == 4, "directory check: Yelp phone wrong, BBB matches, Facebook listed, 4 not found: " + nb.replace("\n", " | ")[:300])
    ok("Fix the listing on Yelp" in pg.inner_text("#gaps") and "(972) 555-9999" in pg.inner_text("#gaps") and "Directory listings" in pg.inner_text("#checklist"), "directory problems show up as a gap and in the checklist")
    fc = pg.inner_text("#finalCheck")
    # a tab left open across an update: banner with Reload, and printing is stopped
    pg.route("**/api/health", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "build": "abc1234 2099-01-01", "hasKey": True, "pinRequired": True, "hasKV": True})))
    pg.evaluate("window.__printed = 0; 0"); pg.click("#btnPrint"); pg.wait_for_timeout(500)
    ok(pg.locator("#btnReload").is_visible() and "older version" in pg.inner_text("#finalCheck") and pg.evaluate("window.__printed") == 0, "outdated tab: reload banner shows and printing is stopped")
    pg.unroute("**/api/health"); pg.click("#btnReload"); pg.wait_for_selector("#btnPrint"); pg.wait_for_timeout(1500)
    pg.evaluate("window.__printed = 0; window.print = () => { window.__printed++; }; 0")
    ok(pg.locator("#banner").is_hidden(), "after reload the banner is gone")
    ok("Final check passed" in fc and "Printing 4 pages" in fc and pg.locator("#btnPrintAnyway").is_hidden(), "final check passes before printing and names the 4 pages: " + fc[:160])
    pg.emulate_media(media="print")
    pg.wait_for_timeout(500)
    fits = pg.evaluate("[...document.querySelectorAll('#printSheet .pp')].map(p => { const c = p.querySelector('.ps') || p.firstElementChild; const pad = parseFloat(getComputedStyle(p).paddingTop) + parseFloat(getComputedStyle(p).paddingBottom); return c ? Math.round(p.clientHeight - pad - c.scrollHeight) : 0; })")
    ok(all(x >= 0 for x in fits), f"every printed page's content fits on its page (spare px: {fits})")
    pp3 = pg.locator("#printSheet .pplan")
    ok(pp3.locator(".dailyp").count() == 1 and "100x" in pp3.inner_text() and "within 5 minutes" in pp3.inner_text() and pp3.locator(".dailyp .dl li").count() == 4 and pp3.locator(".cta3").count() == 1 and pp3.locator(".goalp").count() == 1,
       "page 3 always has the daily speed-to-lead habits, review goal and call to action")
    ok(not re.search(r"[\u2013\u2014]", pp3.inner_text()), "no dashes on page 3")
    ok("are the Google map pack, the top 3" in pp3.inner_text() and '"hair salon"' in pp3.locator(".worthp").inner_text(), "page 3 explains the map pack with their keyword")
    ok(pg.locator("#printSheet .pback .mpx svg").count() == 1 and "What\u2019s the Google map pack" in pg.locator("#printSheet .pback").inner_text() and '"hair salon"' in pg.locator("#printSheet .pback .mpx").inner_text(), "page 2 explains the map pack at the top, with a picture")
    pg.pdf(path="/tmp/print.pdf", prefer_css_page_size=True, print_background=True)
    pg.pdf(path="/tmp/flyer_back_filled.pdf", format="Letter", print_background=True, prefer_css_page_size=True)
    pg.emulate_media(media="screen")
    # printing from the browser menu (no Print button) still gets the same 3 pages
    pg.wait_for_timeout(1600); pg.evaluate("document.getElementById('printSheet').innerHTML = ''; window.dispatchEvent(new Event('beforeprint')); 0")
    ok(pg.locator("#printSheet .pp").count() == 4 and pg.locator("#printSheet .pplan .cta3").count() == 1 and pg.locator("#printSheet .pplan .goalp").count() == 1 and pg.locator("#printSheet .pplan ol.qw li").count() == 3,
       "browser-menu print builds the same pages, action plan included")
    # the final check stops a bad printout: a broken value in the business name
    draft = pg.evaluate("localStorage.getItem('ocl2.draft')")
    bad = json.loads(draft); bad["business"]["title"] = bad["business"]["title"] + " undefined"
    pg.evaluate("d => localStorage.setItem('ocl2.draft', d)", json.dumps(bad)); pg.reload(); pg.wait_for_selector("#btnPrint")
    pg.evaluate("window.__printed = 0; window.print = () => { window.__printed++; }; 0"); pg.wait_for_timeout(1200); pg.click("#btnPrint"); pg.wait_for_timeout(400)
    ok(pg.evaluate("window.__printed") == 0 and "Final check found" in pg.inner_text("#finalCheck") and "broken value" in pg.inner_text("#finalCheck") and pg.locator("#btnPrintAnyway").is_visible(),
       "final check blocks a printout with a broken value: " + pg.inner_text("#sheetMsg")[:200])
    pg.click("#btnPrintAnyway"); pg.wait_for_timeout(300); ok(pg.evaluate("window.__printed") == 1, "Print anyway still prints on purpose")
    pg.evaluate("d => localStorage.setItem('ocl2.draft', d)", draft); pg.reload(); pg.wait_for_selector("#btnPrint"); pg.wait_for_timeout(1200)
    import pymupdf
    d = pymupdf.open("/tmp/flyer_back_filled.pdf")
    ok(len(d) == 4, f"printout is exactly 4 pages (got {len(d)})")
    t4 = " ".join(d[3].get_text().split())
    ok(all(x in t4 for x in ["Your Full Gap Report", "Where You Stand on Each Keyword", "hair salon near me", "Held back by", "What it takes:", "Your Profile Checklist", "Primary category", "Hours listed", "972-608-3131"]), "page 4: keyword status, gaps with what it takes, checklist, contact")
    ok("Link a website" in t4 and "Get at least 15 new reviews every month" in t4, "page 4 lists the biggest gaps first")
    ftxt = d[0].get_text(); txt = d[1].get_text()
    ok(all(x in ftxt for x in ["Your Next Customer Is Searching", "Real Results for Real Local Businesses", "Skinner", "+35%", "$699", "$499", "Get Your FREE Google", "972-608-3131"]), "page 1 is the full flyer front")
    ok(all(abs(d[i].rect.width/72-8.5) < 0.01 and abs(d[i].rect.height/72-11) < 0.01 for i in range(3)), "all pages are US Letter")
    import cv2, numpy as np
    for i in range(2):
        pix = d[i].get_pixmap(dpi=300, alpha=False); img = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, 3)
        okq, dec, _, _ = cv2.QRCodeDetector().detectAndDecodeMulti(img)
        ok(okq and "https://audit.clientportal.on-calllocal.com" in (dec or []), f"page {i+1} QR scans to the audit page")
        if i == 1: ok(REVIEW in (dec or []), f"back page review QR scans to the review box: {dec}")
    pix = d[2].get_pixmap(dpi=300, alpha=False); img = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, 3)
    okq, dec, _, _ = cv2.QRCodeDetector().detectAndDecodeMulti(img)
    ok(okq and REVIEW in (dec or []), f"page 3 review QR scans: {dec}")
    t3 = " ".join(d[2].get_text().split())
    ok(all(x in t3 for x in ["Your Free Action Plan", "Allen Hair Studio", "out of 100", "Do These 3 This Week", "Text this after every job", "972-608-3131"]), "page 3 has score, quick wins, review text, contact")
    ok("Want us to handle all of this for you?" in t3 and "Review minimum: at least 15 new Google reviews every month." in t3 and "30" not in t3.split("Review minimum")[1][:60], "page 3: review goal line and the big call to action")
    t3rest = re.sub(r"Your Google score.*?Your Google review link", "", t3, flags=re.S); ok("n/a" not in t3rest and "[first name]" in t3, "page 3 text is clean (n/a only for unknown score parts)")
    ok("What the top 3 is worth" in t3 and "44% of the clicks" in t3 and "93% more calls" in t3 and "Sources: seoClarity" in t3 and "SOCi" in t3 and "$" not in t3, "page 3 shows the map-pack statement, no dollars")
    d[2].get_pixmap(dpi=90).save("/tmp/print_plan.png")





    pg.evaluate("""() => { const d = JSON.parse(localStorage.getItem('ocl2.draft')); d.business.title = 'A Very Long Business Name Hair Salon and Day Spa of Allen Texas'; localStorage.setItem('ocl2.draft', JSON.stringify(d)); }""")
    pg.reload(); pg.wait_for_selector("#s5:not(.hidden)"); pg.wait_for_function("!document.querySelector('#plan .spin')", timeout=30000)
    pg.evaluate("window.print = () => {}; 0"); pg.click("#btnPrint"); pg.emulate_media(media="print"); pg.wait_for_timeout(300)
    fits3 = pg.evaluate("[...document.querySelectorAll('#printSheet .pp')].map(p => { const c = p.querySelector('.ps') || p.firstElementChild; const pad = parseFloat(getComputedStyle(p).paddingTop) + parseFloat(getComputedStyle(p).paddingBottom); return c ? Math.round(p.clientHeight - pad - c.scrollHeight) : 0; })")
    pg.emulate_media(media="screen")
    ok(all(x >= 0 for x in fits3), f"long business name: every page still fits ({fits3})")
    d[0].get_pixmap(dpi=90).save("/tmp/print_front.png")
    ok(all(x in txt for x in ["Your Google Visibility Snapshot", "Allen Hair Studio", "Keyword 1", "hair salon", "Glow Salon", "30+", "Biggest Gaps", "972-608-3131"]), "printout has the filled table, gaps and contact")
    pg_gaps = pg.locator("#printSheet ol.g li").all_inner_texts()
    ok(len(pg_gaps) == 5 and pg_gaps[0].startswith("No website on the profile") and all(len(x) <= 110 for x in pg_gaps), f"printed gaps: top 5 short lines {pg_gaps}")
    ok("n/a" not in txt and "Searching" not in txt and "Not found?" not in txt, "printout has no screen-only text")
    d[1].get_pixmap(dpi=90).save("/tmp/flyer_back_filled.png")
    # copy
    pg.click("#btnCopy"); clip = pg.evaluate("navigator.clipboard.readText()")
    ok("KEYWORD 1: hair salon" in clip and "Glow Salon" in clip and "BIGGEST GAPS" in clip, "summary copied")
    # save / new / reopen
    pg.click("#btnSave"); expect(pg.locator("#sheetMsg")).to_contain_text("all your devices"); ok(True, "saved to cloud")
    pg.click("#btnNew"); pg.click("#btnNew"); ok(pg.locator("#bizBox").is_hidden() and pg.inner_text("#results") == "", "new prospect clears")
    pg.click("#btnSaved"); pg.wait_for_selector("[data-open]"); pg.locator("[data-open]").first.click()
    ok("Glow Salon" in pg.inner_text("#results"), "saved prospect reopens with tables")
    pg.reload(); pg.wait_for_load_state("networkidle"); ok("Glow Salon" in pg.inner_text("#results"), "draft survives reload")
    # alias: listing under a different name
    pg.fill("#k0", "aliascase salon"); pg.fill("#k1", ""); pg.fill("#k2", "")
    pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    card = pg.locator(".kwcard").nth(0); ok("30+" in card.inner_text() or "Not in top" in card.inner_text(), "renamed listing not auto-matched")
    card.locator("li", has_text="AHS Hair Lounge").locator(".them").click()  # list opens by itself when not found
    ok("#1" in pg.locator(".kwcard").nth(0).inner_text(), "This is them sets rank")
    # errors
    # Serper fails -> SerpApi takes over, with one notice
    s0 = stats(); pg.fill("#k0", "serperdown salon"); pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    s1 = stats()
    ok("#1" in pg.locator(".kwcard").nth(0).locator("tr.you").first.inner_text() and s1.get("google_maps", 0) - s0.get("google_maps", 0) >= 2, "Serper down: results still come from SerpApi")
    ok("Used SerpApi instead" in pg.inner_text("#banner"), "fallback notice shown: " + pg.inner_text("#banner"))
    pg.fill("#k0", "serperdown nocredits salon"); pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=60000)
    ok("out of searches" in pg.inner_text("#results") + pg.inner_text("#runMsg"), "out-of-searches message")
    # settings: account + selftest
    pg.click("#btnSettings"); pg.locator("details.adv summary").click(); pg.click("#btnAcct")
    expect(pg.locator("#testOut")).to_contain_text("Searches left: 4880"); ok(True, "account check")
    pg.click("#btnTest"); expect(pg.locator("#testOut")).to_contain_text("PASS", timeout=30000)
    to = pg.inner_text("#testOut"); ok("Serper: PASS" in to and "SerpApi: PASS" in to, "self-test: Serper and SerpApi both pass")
    pg.keyboard.press("Escape")
    # layout
    pg.set_viewport_size({"width": 360, "height": 800})
    ow = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth"); ok(ow <= 0, f"no sideways scroll at 360px ({ow})")
    pg.set_viewport_size({"width": 1280, "height": 900}); pg.fill("#k0", "hair salon"); pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    pg.locator("#results").screenshot(path="/tmp/e2e2_desktop.png")
    # SerpApi out of searches: lookups, rankings and reviews keep working through Serper; posts/photos show n/a
    import urllib.request
    urllib.request.urlopen("http://127.0.0.1:8788/serpapi-off?on=1").read()
    call = lambda path, body: pg.evaluate("""async ([p, b]) => { const r = await fetch(p, { method: "POST", headers: { "content-type": "application/json", "x-access-pin": "2468" }, body: JSON.stringify(b) }); return { status: r.status, j: await r.json() }; }""", [path, body])
    fr = call("/api/fromurl", {"url": LINK})
    ok(fr["status"] == 200 and fr["j"]["business"]["title"] == "Allen Hair Studio", f"SerpApi out: link lookup still works via Serper ({fr['status']})")
    fd = call("/api/find", {"query": "Allen Hair Studio Allen TX"})
    ok(fd["status"] == 200 and fd["j"]["candidates"], "SerpApi out: name lookup still works via Serper")
    kw = call("/api/keyword", {"term": "barber shop", "lat": 33.1031, "lng": -96.6706, "target": fr["j"]["business"]})
    ok(kw["status"] == 200 and len(kw["j"]["top3"]) == 3, "SerpApi out: keyword rankings still work via Serper")
    dt = call("/api/details", {"data_id": "0xa:0xc", "fresh": True})
    ok(dt["status"] == 200 and dt["j"]["reviews"].get("source") == "serper" and dt["j"]["reviews"]["count"] == 22 and dt["j"]["posts"].get("error") and dt["j"]["photos"].get("error"),
       f"SerpApi out: reviews from Serper, posts/photos marked unavailable: {json.dumps(dt['j'])[:200]}")
    ob = call("/api/details", {"data_id": "0xa:0xb", "fresh": True})["j"]
    ok(ob.get("osStatus") == {"ok": True} and isinstance(ob.get("outscraper"), int) and ob["claimed"] is False and ob["photos"] == {"count": 120, "capped": False, "source": "outscraper"} and ob["posts"]["count"] == 2 and ob["posts"]["lastPostDays"] == 3 and ob["posts"]["source"] == "outscraper",
       f"SerpApi out: Outscraper fills claimed, photos and posts: {json.dumps({k: ob[k] for k in ['claimed','photos','posts']})}")
    ok(ob["reviews"]["replyPct"] == 40 and ob["reviews"].get("replySource") == "outscraper" and ob["reviews"]["source"] == "serper", f"owner replies from Outscraper when Serper has none: {ob['reviews'].get('replyPct')}")
    stt = call("/api/selftest", {"term": "plumber"})["j"]["status"]
    ok(stt["serper"]["ok"] and not stt["serpapi"]["ok"] and "out of searches" in (stt["serpapi"]["note"] or ""), f"self-test with SerpApi out: Serper passes, SerpApi flagged: {stt}")
    urllib.request.urlopen("http://127.0.0.1:8788/serpapi-off?on=0").read()
    b.close()
expected = ("status of 401", "status of 402", "status of 429")
errors[:] = [e for e in errors if not any(x in e for x in expected)]
ok(not [e for e in errors if e.startswith(("console", "pageerror"))], "no JS errors " + json.dumps([e for e in errors if e.startswith(("console","pageerror"))])[:300])
real = [e for e in errors if not e.startswith("console: Failed to load resource")]
print("\nE2E:", "ALL PASSED" if not real else f"{len(real)} FAILURE(S)"); sys.exit(1 if real else 0)
