"""Run python tests/stock-search.py <built Pages root> with Playwright. All requests are mocked."""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check(browser, root):
    date = "2026-12-11"
    rows = [dict(id=str(i), name=f"Thuốc Đỏ {i:03}", code=f"Q139.{i:04}", unit="Ống",
                 day=date, warehouse=10, shelf=2 if i % 2 else None, ending=12,
                 incoming=0, seq=1, total_only=False) for i in range(200)]
    errors = []
    notes = {'184': 'Ngăn cuối'}

    def serve(route):
        url = urlsplit(route.request.url)
        if url.hostname == "test.invalid":
            return route.fulfill(path=root / url.path.lstrip("/"))
        data = route.request.post_data_json
        payload = data["payload"]
        requested = payload["day"]
        if data["action"] in ("noteRead", "noteSave"):
            assert requested == date and payload["drug"] == "184"
            if data["action"] == "noteSave":
                assert payload["previous"] == notes["184"]
                notes["184"] = payload["note"]
            return route.fulfill(json={"note": notes["184"]})
        assert data["action"] == "stockDay"
        if requested == date:
            return route.fulfill(json=dict(rows=rows, notes=notes, closed=False, version="v1"))
        assert requested == "2026-12-10"
        prior = dict(rows[184], day=requested, shelf=3)
        route.fulfill(json=dict(rows=[prior], closed=True, version="prior"))

    page = browser.new_page(viewport=dict(width=390, height=844), has_touch=True,
                            is_mobile=True, service_workers="block")
    page.route("**/*", serve)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("sessionStorage.setItem('kiem-ke-tt.ward-session.v1','test')")
    page.goto("https://test.invalid/kiem-ke-tt/index.html?day=" + date)
    search = page.locator("#search")
    visible = page.locator("#items .row:not([hidden])")
    expect(visible).to_have_count(200)
    deep = page.locator('#items [data-id="184"]')
    deep.evaluate("row => row.scrollIntoView({block:'center'})")
    expect(search).to_be_in_viewport()
    expect(deep.locator(".prior-mobile")).to_have_text("Thừa 1")
    deep.locator(".open-count").tap()
    expect(page.locator(".count-identity strong")).to_have_text(rows[184]["name"])
    page.tap("#cancel")

    # Only the final input in a burst should determine what remains visible.
    search.evaluate("""input => {
        for (const value of ['q139.', 'q139.0184', '', 'THUOC  do 19']) {
            input.value = value
            input.dispatchEvent(new Event('input', {bubbles:true}))
        }
    }""")
    expect(visible).to_have_count(10)
    expect(visible.first).to_be_in_viewport()
    page.tap('[data-filter="pending"]')
    expect(visible).to_have_count(5)
    expect(page.locator("#listCount")).to_have_text("5 / 200")
    search.fill("q139.0198")
    expect(visible).to_have_count(1)
    expect(visible).to_have_attribute("data-id", "198")
    search.fill("q139.0199")
    expect(page.locator("#noMatches")).to_be_visible()
    expect(page.locator("#listCount")).to_have_text("0 / 200")
    page.tap("#clearFilters")
    expect(search).to_have_value("")
    expect(page.locator('[data-filter="all"]')).to_have_attribute("aria-pressed", "true")
    expect(visible).to_have_count(200)
    expect(page.locator("#noMatches")).to_be_hidden()
    expect(page.locator("#listCount")).to_have_text("200")
    # Sorting replaces rows. New search results must use the updated row references.
    page.set_viewport_size(dict(width=1366, height=820))
    page.click("#sortName")
    expect(visible.first).to_have_attribute("data-id", "199")
    search.fill("ngan cuoi")
    expect(visible).to_have_count(1)
    expect(visible).to_have_attribute("data-id", "184")
    expect(visible.locator(".note-content")).to_have_text("Ngăn cuối")
    expect(visible.locator(".prior-result")).to_contain_text("Thừa 1")
    # Changing the note invalidates the search match, even after reordering rows.
    visible.locator(".note-button").click()
    note = page.locator("#fields textarea")
    expect(note).to_have_value("Ngăn cuối")
    note.fill("Kệ bên trái")
    page.click("#stockEditor .primary")
    expect(visible).to_have_count(0)
    search.fill("ke ben trai")
    expect(visible).to_have_count(1)
    expect(visible).to_have_attribute("data-id", "184")
    expect(visible.locator(".prior-result")).to_contain_text("Thừa 1")
    visible.locator(".open-count").click()
    expect(page.locator(".count-note")).to_contain_text("Kệ bên trái")
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        check(browser, Path(sys.argv[1]))
        browser.close()
