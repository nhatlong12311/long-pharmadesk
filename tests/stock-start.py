"""Run python tests/stock-start.py <built Pages root>. Simulate a slow UI and an offline API."""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check(browser, root):
    day = "2026-12-11"
    url = "https://test.invalid/kiem-ke-tt/index.html?day=" + day
    calls, held, errors = [], [], []
    slow = True

    def serve(route):
        parsed = urlsplit(route.request.url)
        if parsed.hostname == "test.invalid":
            if slow and parsed.path.endswith("/stock.js"):
                held.append(route)
                return
            return route.fulfill(path=root / parsed.path.lstrip("/"))
        data = route.request.post_data_json
        assert data["action"] == "stockDay"
        payload = data["payload"]
        assert payload == dict(day=day, includeNotes=True)
        calls.append(data["session_token"])
        if calls[-1] == "offline" and calls.count("offline") == 1:
            return route.fulfill(status=503, json={"error": "Thử lại"})
        route.fulfill(json=dict(rows=[], closed=False, notes={}, version="v1"))

    def open_page(token):
        page = browser.new_page(service_workers="block")
        page.route("**/*", serve)
        page.on("pageerror", lambda error: errors.append(str(error)))
        if token:
            page.add_init_script(f"sessionStorage.setItem('kiem-ke-tt.ward-session.v1','{token}')")
        page.goto(url, wait_until="commit")
        return page

    # The request can finish before the UI module downloads. Reuse it exactly once.
    page = open_page("normal")
    page.wait_for_function("typeof ttDaily !== 'undefined'")
    with page.expect_event("domcontentloaded"):
        page.wait_for_function("performance.getEntriesByType('resource').some(r => r.name.includes('tt_stock_sync'))")
        assert calls == ["normal"] and held
        slow = False
        for route in held:
            route.fulfill(path=root / "kiem-ke-tt/stock.js")
    expect(page.locator("#msg")).to_contain_text("Chưa có thuốc")
    assert calls == ["normal"]
    page.close()

    page = open_page("offline")
    expect(page.locator("#msg")).to_contain_text("Chưa có thuốc")
    assert calls == ["normal", "offline", "offline"]
    page.close()

    page = open_page(None)
    page.wait_for_url("**/enter.html?day=" + day)
    assert len(calls) == 3
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        check(browser, Path(sys.argv[1]))
        browser.close()
