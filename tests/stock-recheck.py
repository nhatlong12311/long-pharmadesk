"""Test daily discrepancy changes on mock open and closed ledgers."""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check(browser, root, closed):
    today, previous = "2027-01-01", "2026-12-31"
    page = browser.new_page(viewport=dict(width=1280 if closed else 390, height=844),
                            service_workers="block", reduced_motion="reduce")
    page.clock.set_fixed_time(today + "T01:00:00Z")
    errors, reads = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def serve(route):
        url = urlsplit(route.request.url)
        if url.hostname == "test.invalid":
            return route.fulfill(path=root / url.path.lstrip("/"))
        request = route.request.post_data_json
        if request["action"] == "printStatus":
            return route.fulfill(json=dict(paired=False, online=False, state=None))
        assert request["action"] == "stockDay"
        date = request["payload"]["day"]
        assert date in (today, previous)
        reads.append(date)
        prior = date == previous
        if closed and prior and reads.count(previous) == 1:
            return route.fulfill(status=503, json={"error": "Thử lại"})

        def drug(key, before, after, **fields):
            row = dict(id=key, name="Thuốc " + key, unit="Viên", day=date, warehouse=8,
                       shelf=4 + (before if prior else after), ending=12, incoming=0,
                       total_only=False, seq=1)
            row.update(fields)
            return row

        rows = [
            drug("resolved", 2, 0, name="Tên cũ" if prior else "Tên mới"),
            drug("new-deficit", 0, -1),
            drug("sign-change", -2, 2),
            drug("smaller-surplus", 3, 1),
            drug("unit-change", 0, 1, unit="Viên" if prior else "Hộp"),
            drug("same-deficit", -2, -2),
            drug("same-match", 0, 0),
            drug("not-counted", 3, 0, shelf=7 if prior else None),
            drug("prior-unread", 0, 3, shelf=None if prior else 7),
            drug("no-ending", 2, 0, ending=None if prior else 12),
            drug("wrong-day", 1, 0, day="2026-12-30" if prior else today),
            drug("prior-stale", 2, 0, report_stale=prior),
            drug("now-stale", 2, 0, report_stale=not prior),
        ]
        if prior:
            rows.reverse()  # Compare by stable ID, not by row number or display name.
        else:
            rows.append(drug("no-history", 0, -1))
        route.fulfill(json=dict(rows=rows, version=date, closed=prior or closed))

    page.route("**/*", serve)
    page.add_init_script("sessionStorage.setItem('kiem-ke-tt.ward-session.v1','test')")
    page.goto("https://test.invalid/kiem-ke-tt/index.html?day=" + today)
    card = page.locator(".summary .todo[data-show=recheck]")
    expect(card.locator(".title")).to_have_text("Cần kiểm lại")
    if closed:
        expect(card.locator("#continue")).to_have_text("Thử lại")
        expect(card.locator("#todo")).to_have_text("—")
        card.click()
    expect(card.locator("#todo")).to_have_text("4")
    assert reads == [today, previous] + ([previous] if closed else [])
    card.click()
    recheck = page.locator("#stockFilters [data-filter=recheck]")
    expect(recheck).to_have_attribute("aria-pressed", "true")
    visible = page.locator("#items .row[data-id]:visible")
    expect(visible).to_have_count(4)
    assert set(visible.evaluate_all("rows => rows.map(r => r.dataset.id)")) == {
        "resolved", "new-deficit", "sign-change", "smaller-surplus"
    }
    page.locator("#includePending").check()
    expect(visible).to_have_count(5)
    expect(card.locator("#todo")).to_have_text("4")
    page.locator("#stockFilters [data-filter=pending]").click()
    expect(visible).to_have_count(1)
    expect(visible).to_have_attribute("data-id", "not-counted")
    recheck.click()
    expect(visible).to_have_count(4)
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for closed in (False, True):
            check(browser, Path(sys.argv[1]), closed)
        browser.close()
