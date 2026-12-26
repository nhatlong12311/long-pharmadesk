"""Run with the same built Pages directory as stock-mobile.py. All RPCs are intercepted."""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check(browser, root):
    date = "2026-12-11"
    prior = "2026-12-10"
    closed = False
    rows = []
    calls = []
    dates_read = []
    errors = []
    for i in range(24):
        rows.append(dict(id=str(i), name=f"Thuốc {i}", code=f"TEST.{i}", unit="Ống",
                         day=date, warehouse=435, shelf=10, ending=445, adjustment=-65,
                         incoming=0, seq=2, total_only=False))
    rows[1].update(shelf=None, ending=26)
    rows[2].update(day=prior, shelf=99, ending=33)
    rows[3].update(shelf=None, ending=0)
    rows[4].update(shelf=None, ending=None)
    rows[5].update(shelf=0, warehouse=0, ending=81, total_only=True, adjustment=0)

    def serve(route):
        nonlocal closed
        req = route.request
        url = urlsplit(req.url)
        if url.hostname == "test.invalid":
            return route.fulfill(path=root / url.path.lstrip("/"))
        data = req.post_data_json
        action = data["action"]
        calls.append(action)
        if action == "printStatus":
            return route.fulfill(json=dict(paired=False, online=False, state=None))
        if action == "stockClose":
            assert data["payload"]["version"] == "v1"
            assert len(data["payload"]["printOrder"]) == len(rows)
            closed = True
        else:
            assert action == "stockDay"
            dates_read.append(data["payload"]["day"])
        if data["payload"]["day"] == prior:
            return route.fulfill(json=dict(rows=[
                dict(rows[0], day=prior),
                dict(rows[1], day=prior, shelf=10, ending=445),
                dict(rows[2], day=prior, shelf=10, ending=418),
                dict(rows[3], day=prior, shelf=10, ending=450),
                dict(rows[4], day=prior, shelf=10, ending=None),
            ], closed=True))
        return route.fulfill(json=dict(rows=rows, version="v2" if closed else "v1", closed=closed))

    page = browser.new_page(viewport=dict(width=390, height=844), is_mobile=True,
                            has_touch=True, service_workers="block")
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", serve)
    page.add_init_script("sessionStorage.setItem('kiem-ke-tt.ward-session.v1','test')")
    page.goto("https://test.invalid/kiem-ke-tt/index.html?day=" + date)
    expect(page.locator(".summary > *")).to_have_count(3)
    expect(page.locator("#count")).to_have_text("20")
    expect(page.locator("#todo")).to_have_text("0")  # Only row 0 has two comparable, matching counts.
    expect(page.locator("#diff")).to_have_text("1")
    carried = page.locator('#items .row[data-id="2"]')
    expect(carried.locator(".house b")).to_have_text("435")
    expect(carried.locator(".shelf b")).to_have_text("—")
    expect(carried).to_have_attribute("data-outcome", "pending")
    expect(page.locator("#items>div")).to_have_count(len(rows))
    # Reuse the existing controls on resize, including the selected day.
    expect(page.locator(".hero #day")).to_have_value(date)
    page.set_viewport_size(dict(width=1280, height=850))
    expect(page.locator(".day-head #day")).to_have_value(date)
    expect(page.locator(".day-head #dayState")).to_have_text("Đang kiểm")
    expect(page.locator(".day-head #closeDay")).to_be_visible()
    expect(page.locator(".stock-finder #listTitle")).to_be_visible()
    expect(page.locator(".summary > *")).to_have_count(3)
    page.set_viewport_size(dict(width=390, height=844))
    expect(page.locator(".hero #day")).to_have_value(date)
    expect(page.locator(".tt-catalog #closeDay")).to_be_visible()
    expect(page.locator("#items .pending")).to_have_count(4)
    expect(page.locator("#items .pending .ico").first).to_be_visible()
    expect(page.locator("#items .mobile-unit")).to_have_count(0)
    expect(page.locator("#items .caption").nth(2)).to_have_text("Thực tế")
    page.evaluate("document.fonts.ready")
    card = page.locator("#items>div").first
    page.locator("#manage").select_option("order")
    grips = page.locator("#orderList .grip")
    grips.first.drag_to(grips.nth(2), target_position={"x": 10, "y": 34}, steps=12)
    expect(page.locator("#orderList li").first).to_have_attribute("data-id", "1")
    page.locator("#orderSave").click()
    expect(card).to_have_attribute("data-id", "1")
    page.locator("#manage").select_option("order")
    page.locator("#orderReset").click()
    page.locator("#orderCancel").click()
    expect(card).to_have_attribute("data-id", "1")
    page.locator("#manage").select_option("order")
    page.locator("#orderReset").click()
    page.locator("#orderSave").click()
    expect(card).to_have_attribute("data-id", "0")
    assert card.bounding_box()["height"] < 82
    card.evaluate("row=>row.scrollIntoView({block:'center'})")
    box = card.bounding_box()
    modal = page.locator("#stockEditor")
    # Both a short tap and a real vertical scroll on the right must be safe.
    for frac in (.62, .79):
        page.touchscreen.tap(box["x"] + box["width"] * frac, box["y"] + box["height"] * .7)
        expect(modal).to_be_hidden()
    session = page.context.new_cdp_session(page)
    before = page.evaluate("scrollY")
    # The first tap during kinetic scrolling may stop it instead of activating a button.
    page.evaluate("""() => {
        window.swipeFinished = false;
        document.addEventListener('scrollend', () => { window.swipeFinished = true }, {once:true});
    }""")
    for i in range(11):
        session.send("Input.dispatchTouchEvent", {
            "type": "touchMove" if i else "touchStart",
            "touchPoints": [{"x": 303, "y": box["y"] + 21 - 18 * i}],
        })
        page.wait_for_timeout(22)
    session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    page.wait_for_function("y=>scrollY>y+80 && window.swipeFinished", arg=before, timeout=5000)
    expect(modal).to_be_hidden()
    assert calls == ["stockDay", "stockDay"]
    expect(card.locator(".prior-mobile")).to_have_text("Khớp")
    assert dates_read == [date, prior]

    card.locator(".open-count").tap()
    expect(page.locator("#title")).to_have_text("Kiểm kê thuốc")
    expect(page.locator(".count-identity")).to_contain_text("Thuốc 0")
    expect(page.locator(".count-prior .matched")).to_have_text("Khớp")
    assert dates_read == [date, prior]  # The editor reuses the previous day.
    expect(page.locator("#stockEditor .tt-footer button:visible")).to_have_count(2)
    expect(page.locator(".count-helper")).to_contain_text("Tồn gốc 500")
    preview = page.locator(".count-preview strong")
    expect(preview).to_have_text(["435", "445"])
    # A phone keyboard may shrink and shift the visible viewport.
    page.evaluate("""() => {
      const v=visualViewport;
      for(const [key,value] of Object.entries({width:295,offsetLeft:82,height:375}))
        Object.defineProperty(v,key,{value,configurable:true});
      v.dispatchEvent(new Event('resize'));
    }""")
    page.wait_for_timeout(200)
    for sel in ["#stockEditor", ".count-identity", "#fields input", "#openCalculator", "#stockEditor .primary"]:
        rect = page.locator(sel).first.bounding_box()
        assert rect["x"] >= 81 and rect["x"] + rect["width"] <= 378, (sel, rect)
    page.evaluate("""() => {
      for(const key of ['width','offsetLeft','height']) delete visualViewport[key];
      visualViewport.dispatchEvent(new Event('resize'));
    }""")
    page.locator("#fields input").last.fill("-50")
    expect(preview).to_have_text(["450", "460"])
    page.tap("#openCalculator")
    page.keyboard.type("8*3")
    page.tap("#applyCalculator")
    expect(preview).to_have_text(["450", "474"])
    page.tap("#cancel")
    assert "stockSave" not in calls

    # A zero is already counted. Yesterday's count, a zero machine balance
    # and a missing machine balance are all distinct from today's counts.
    page.fill("#search", "TEST.5")
    page.tap("#closeDay")
    expect(page.locator(".close-warning li span")).to_have_text(["Thuốc 1", "Thuốc 2"])
    expect(page.locator(".close-warning li b")).to_have_text(["26 Ống", "33 Ống"])
    expect(page.locator("#stockEditor .primary")).to_have_text("Vẫn chốt và in")
    page.tap("#fields button")
    expect(page.locator("#items>div:visible")).to_have_count(4)
    assert "stockClose" not in calls
    page.tap("#closeDay")
    page.tap("#stockEditor .primary")
    expect(page.locator("#excelDay")).to_be_visible()
    expect(page.locator("#reportRows tr")).to_have_count(len(rows))
    for i in (1, 2, 3, 4, 5):
        expect(page.locator("#reportRows tr").nth(i).locator("td").nth(1)).to_have_text("0" if i == 5 else "—")
    page.set_viewport_size(dict(width=1280, height=850))
    expect(page.locator(".day-head #dayState")).to_have_text("Đã chốt")
    expect(page.locator(".day-head #excelDay")).to_be_visible()
    page.set_viewport_size(dict(width=390, height=844))
    expect(page.locator(".tt-catalog #excelDay")).to_be_visible()
    page.emulate_media(media="print")
    expect(page.locator(".mint-frame")).to_be_hidden()
    expect(page.locator("#printReport")).to_be_visible()
    expect(page.locator("#reportRows td").nth(1)).to_have_css("font-weight", "700")
    assert calls.count("stockClose") == 1
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        check(browser, Path(sys.argv[1]))
        browser.close()
