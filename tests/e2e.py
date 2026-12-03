# End-to-end test against wrangler dev + mock SerpApi. Phone-size screen, real browser.
import sys, json, urllib.request
from playwright.sync_api import sync_playwright, expect
BASE = "http://127.0.0.1:8787/"
errors = []
def ok(c, m):
    print(("PASS " if c else "FAIL ") + m)
    if not c: errors.append(m)
def stats(): return json.load(urllib.request.urlopen("http://127.0.0.1:8788/stats"))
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
    ok("Allen Hair Studio" in bz and "4.5" in bz and "88" in bz and "Claimed" in bz and "Exact map location" in bz, "link fills business, rating, reviews, claimed, pin")
    kv = lambda: [pg.input_value(f"#k{i}") for i in range(3)]
    ok(kv() == ["hair salon", "hair stylist", "balayage"], f"top 3 keywords filled for the niche: {kv()}")
    ok("Top 3 for Hair salon" in pg.inner_text("#kwSuggest") and pg.locator("#kwSuggest .chip[aria-pressed=true]").count() == 3, "suggestion box shows the niche and the 3 picks")
    s0 = stats()["total"]
    pg.click("#kwMore"); pg.wait_for_selector("#kwSuggest .chip >> nth=3")
    ideas = pg.eval_on_selector_all("#kwSuggest .chip", "els => els.map(e => e.dataset.kw)")
    pg.locator("#s2").screenshot(path="/tmp/s2.png")
    ok(stats()["total"] - s0 <= 1 and "hair salon for men" in ideas and "hair salon near me" not in ideas and not any(("jobs" in i or "salary" in i or "cost" in i) for i in ideas) and len(ideas) == len(set(ideas)), f"Google ideas: at most 1 search (cached 30 days), junk filtered {ideas}")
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
    ok(d("serper_maps") == 6 and 1 <= d("google_maps") <= 3 and d("google_maps") == d("cidLookups"), f"map searches go through Serper; SerpApi only fills in the missing listing ID: serper_maps={d('serper_maps')} serpapi google_maps={d('google_maps')}")
    ok(pg.locator(".kwcard").nth(0).locator(".tbl:not(.ptbl):not(.rtbl) tbody tr", has_text="Shear Magic").first.locator("td[data-l='Photos']").inner_text().strip() == "30+", "business with only a CID still gets its details (photos 30+)")
    ok("Serper" in pg.inner_text("#credits"), "header counts Serper separately: " + pg.inner_text("#credits"))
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
    gaps = pg.inner_text("#gaps"); chk = pg.inner_text("#checklist")
    ok("Reviews: you have 88" in gaps or "New reviews" in gaps, "gaps computed: " + gaps.replace("\n", " | "))
    ok("Posts: none from you in 90 days" in gaps, "posts gap shown")
    ok("Hair salon" in chk and "7 months ago" in chk and "33% of last 3" in chk and "Hours listed" in chk, "checklist filled")
    # why they rank + plan
    pg.wait_for_function("!document.querySelector('#results .plan .spin')", timeout=60000)
    c1, c2 = pg.locator(".kwcard").nth(0), pg.locator(".kwcard").nth(1)
    ok("Holding the top 3" in c1.locator(".plan").inner_text(), "keyword 1 (rank #1): holding the top 3")
    keys = c2.locator(".plan li").evaluate_all("els => els.map(e => e.dataset.k)")
    ok("To reach the top 3" in c2.locator(".plan").inner_text() and "mentions" in keys and "page" in keys, f"keyword 2 plan names the gaps: {keys}")
    ok('you 0, the top 3 40' in c2.locator('.plan li[data-k=mentions]').inner_text(), "review mentions gap uses Google topics: " + c2.locator('.plan li[data-k=mentions]').inner_text())
    rt = c2.locator(".rtbl tbody tr")
    labels = rt.first.evaluate("tr => [...tr.cells].map(c => c.dataset.l)")
    ok(labels == ["Rank", "Business", "Category shown", "Reviews a month", "Reviews mention it", "Service page", "Google web rank"], f"why-they-rank columns {labels}")
    rows = [rt.nth(k).inner_text().replace("\n", " | ").replace("\t", " | ") for k in range(4)]
    ok("No site" in rows[0] and "0 of 3" in rows[0], f"prospect: no site, 0 of 3 recent reviews mention it: {rows[0]}")
    ok("Glow Salon" in rows[1] and "Yes" in rows[1] and "#2" in rows[1] and "40" in rows[1], f"Glow: service page, web #2, 40 mentions: {rows[1]}")
    ok("Shear Magic" in rows[2] and "Yes" in rows[2] and "#5" in rows[2], f"Shear: ranking page counts as service page, web #5: {rows[2]}")
    ok("Couldn't check" in rows[3] and "10+" in rows[3], f"broken site handled: {rows[3]}")
    ok(c2.locator(".rtbl a.svc[href*='hair-salon-services']").count() == 1, "service page links to the real page (script and other-site links ignored)")
    ok("Top 3 categories they don't show" in pg.inner_text("#checklist"), "checklist compares categories")
    ok(stats().get("site", 0) >= 3, "websites fetched")
    # map coverage from the keyword card
    pg.locator("#s4 summary").click(); pg.select_option("#gridN", "3"); s0 = stats()["total"]
    c2.locator(".cov").click()
    pg.wait_for_function("document.querySelectorAll('.kwcard')[1].querySelector('.covrow').innerText.includes('top 3 in')", timeout=60000)
    cov = pg.locator(".kwcard").nth(1).locator(".covrow").inner_text()
    ok(stats()["total"] - s0 == 9 and "of 9 spots" in cov, f"map coverage for keyword 2: 9 searches, shown on its card: {cov!r}")
    ok('"hair salon near me"' in pg.inner_text("#scanStats"), "grid labelled with its keyword")
    ok(pg.locator(".kwcard").nth(0).locator(".covrow").inner_text().count("top 3 in") == 0, "coverage only on the keyword that was scanned")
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
      for (const k in d.details) if (d.details[k].reviews) { delete d.details[k].reviews.texts; delete d.details[k].reviews.topics; }
      localStorage.setItem('ocl2.draft', JSON.stringify(d)); }""")
    pg.reload(); pg.wait_for_selector("#bizBox:not(.hidden)")
    ok("of" not in pg.locator(".kwcard").nth(1).locator(".rtbl tbody tr").nth(1).locator("td[data-l='Reviews mention it']").inner_text(), "old saved data shows n/a, not a false 0")
    s0 = stats()["total"]; pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    pg.wait_for_function("!document.querySelector('#results .plan .spin')", timeout=60000)
    m = pg.locator(".kwcard").nth(1).locator(".rtbl tbody tr").nth(1).locator("td[data-l='Reviews mention it']").inner_text()
    ok(m.strip() == "40", f"old details refetched with review topics (server cache, {stats()['total'] - s0} searches): {m!r}")
    # search as a customer 3 miles north
    pg.click("#fromSeg button[data-v=away]"); pg.select_option("#awayMi", "3"); pg.select_option("#awayDir", "north")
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
    pg.emulate_media(media="print")
    pg.wait_for_timeout(500); pg.pdf(path="/tmp/flyer_back_filled.pdf", format="Letter", print_background=True, prefer_css_page_size=True)
    pg.emulate_media(media="screen")
    import pymupdf
    d = pymupdf.open("/tmp/flyer_back_filled.pdf")
    ok(len(d) == 2, f"printout is exactly 2 pages (got {len(d)})")
    ftxt = d[0].get_text(); txt = d[1].get_text()
    ok(all(x in ftxt for x in ["Your Next Customer Is Searching", "Real Results for Real Local Businesses", "Skinner", "+35%", "$699", "$499", "Get Your FREE Google", "972-608-3131"]), "page 1 is the full flyer front")
    ok(abs(d[0].rect.width/72-8.5) < 0.01 and abs(d[0].rect.height/72-11) < 0.01 and abs(d[1].rect.width/72-8.5) < 0.01, "both pages are US Letter")
    import cv2, numpy as np
    for i in range(2):
        pix = d[i].get_pixmap(dpi=300, alpha=False); img = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, 3)
        okq, dec, _, _ = cv2.QRCodeDetector().detectAndDecodeMulti(img)
        ok(okq and "https://audit.clientportal.on-calllocal.com" in (dec or []), f"page {i+1} QR scans to the audit page")
    d[0].get_pixmap(dpi=90).save("/tmp/print_front.png")
    ok(all(x in txt for x in ["Your Google Visibility Snapshot", "Allen Hair Studio", "Keyword 1", "hair salon", "Glow Salon", "30+", "Biggest Gaps", "972-608-3131"]), "printout has the filled table, gaps and contact")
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
    pg.click("#btnTest"); expect(pg.locator("#testOut")).to_contain_text("PASS", timeout=30000); ok(True, "self-test PASS")
    pg.keyboard.press("Escape")
    # layout
    pg.set_viewport_size({"width": 360, "height": 800})
    ow = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth"); ok(ow <= 0, f"no sideways scroll at 360px ({ow})")
    pg.set_viewport_size({"width": 1280, "height": 900}); pg.fill("#k0", "hair salon"); pg.click("#btnRun"); pg.wait_for_function("!document.getElementById('btnRun').disabled", timeout=90000)
    pg.locator("#results").screenshot(path="/tmp/e2e2_desktop.png")
    b.close()
expected = ("status of 401", "status of 402", "status of 429")
errors[:] = [e for e in errors if not any(x in e for x in expected)]
ok(not [e for e in errors if e.startswith(("console", "pageerror"))], "no JS errors " + json.dumps([e for e in errors if e.startswith(("console","pageerror"))])[:300])
real = [e for e in errors if not e.startswith("console: Failed to load resource")]
print("\nE2E:", "ALL PASSED" if not real else f"{len(real)} FAILURE(S)"); sys.exit(1 if real else 0)
