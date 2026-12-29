"""Check the daily picker, summary and completion state with intercepted requests."""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check(browser, root):
    page = browser.new_page(viewport=dict(width=360, height=740), is_mobile=True,
                            has_touch=True, timezone_id="America/Los_Angeles")
    # It is already January 1 in Vietnam.
    page.clock.set_fixed_time("2027-01-01T01:00:00Z")
    errors, reads, delayed = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def serve(route):
        req = route.request
        url = urlsplit(req.url)
        if url.hostname == "test.invalid":
            return route.fulfill(path=root / url.path.lstrip("/"))
        data = req.post_data_json
        assert data["action"] == "stockDay"
        day = data["payload"]["day"]
        reads.append(day)
        if day == "2026-12-29" and data["payload"].get("includeNotes"):
            delayed.append(route)
            return
        rows = [dict(id="1", name="Thuốc A", unit="Viên", day=day, warehouse=1,
                     shelf=0, ending=1, incoming=0, seq=1, total_only=False),
                dict(id="2", name="Thuốc B", unit="Lọ", day=day, warehouse=2,
                     shelf=None if day == "2027-01-01" else 1,
                     ending=5, incoming=0, seq=1, total_only=False)]
        route.fulfill(json=dict(rows=rows, version=day, closed=False))

    page.route("**/*", serve)
    page.add_init_script("sessionStorage.setItem('kiem-ke-tt.ward-session.v1','test')")
    page.goto("https://test.invalid/kiem-ke-tt/index.html")
    def check_cards():
        for selector, color in ((".hero", "rgb(188, 228, 156)"), (".todo", "rgb(193, 223, 255)"),
                                (".diff", "rgb(255, 206, 175)")):
            card = page.locator(".summary " + selector)
            expect(card).to_have_css("background-color", color)
            expect(card.locator("img")).to_be_visible()
            assert card.evaluate("el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight")
        expect(page.locator(".hero #quickDays")).to_be_visible()
        for status, prop in (("matched", "backgroundImage"), ("pending", "boxShadow")):
            name = page.locator(f'[data-outcome="{status}"] .drug-name').first
            expect(name).to_be_attached()
            assert name.evaluate("(el,prop) => getComputedStyle(el,'::before')[prop]", prop) != "none"

    days = page.locator("#quickDays button")
    current = page.locator("#quickDays [aria-pressed=true]")
    progress = page.get_by_role("progressbar")
    expect(days).to_have_count(7)
    expect(current).to_have_attribute("value", "2027-01-01")
    expect(page.locator("#nextDate")).to_be_disabled()
    expect(progress).to_have_attribute("aria-valuenow", "50")
    page.wait_for_function("document.querySelector('.prior-mobile').textContent.length > 0")
    check_cards()
    assert reads == ["2027-01-01", "2026-12-31"]
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # A slower response for an older selection must not overwrite the current date.
    with page.expect_request(lambda req: req.method == "POST" and "2026-12-29" in req.post_data):
        days.nth(3).tap()
    expect(page.locator("#count")).to_have_text("—")
    expect(page.locator("#closeDay")).to_be_disabled()
    days.nth(5).tap()
    expect(progress).to_have_attribute("aria-valuenow", "100")
    delayed[0].fulfill(json=dict(rows=[], version="late", closed=True))
    expect(page.locator("#day")).to_have_value("2026-12-31")
    expect(current).to_have_attribute("value", "2026-12-31")
    assert "day=2026-12-31" in page.url
    expect(page.locator("#diff")).to_have_text("1")
    page.locator("#stockFilters [data-filter=pending]").tap()
    expect(page.locator("#noMatches .finish-mark")).to_be_visible()
    page.fill("#search", "không tồn tại")
    expect(page.locator("#noMatches .finish-mark")).to_be_hidden()
    page.locator("#clearFilters").tap()
    expect(page.locator(".row[data-outcome=shortage]")).to_have_count(1)

    page.emulate_media(reduced_motion="reduce")
    page.set_viewport_size(dict(width=1280, height=800))
    page.locator("#nextDate").click()
    expect(current).to_have_attribute("value", "2027-01-01")
    expect(page.locator(".day-head #day")).to_have_value("2027-01-01")
    expect(page.locator("#percent")).to_have_text("50%")
    check_cards()
    assert page.locator("#quickDays").evaluate(
        "el => getComputedStyle(el,'::before').transitionDuration") == "0s"
    page.fill("#day", "2024-03-01")
    page.locator("#prevDate").click()
    expect(current).to_have_attribute("value", "2024-02-29")
    expect(page.locator("#day")).to_have_value("2024-02-29")
    expect(page.locator("#percent")).to_have_text("100%")
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        check(browser, Path(sys.argv[1]))
        browser.close()
