"""Run python tests/stock-trends.py <built Pages root>. All ledger calls are mocked."""
import os
import re
import sys
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def week(end):
    return [(end - timedelta(days=i)).isoformat() for i in range(6, -1, -1)]


def check(browser, root):
    days = week(date(2026, 12, 3))  # Include the month boundary.
    older = week(date(2026, 11, 19))
    latest = week(date(2026, 11, 26))
    calls, held, errors = [], [], []

    def snapshot(day):
        def drug(key, delta, **fields):
            row = dict(id=key, code="TEST." + key, name="Thuốc " + key, unit="Ống", day=day,
                       warehouse=8, shelf=4 + delta, ending=12, seq=1, incoming=0, total_only=False)
            row.update(fields)
            return row

        if day not in days:
            return dict(rows=[drug("plus", 2 if day in latest else -1)], closed=False, version=day)
        prior = day == days[-2]
        rows = [
            drug("plus", 4 if prior else 0, name="Thuốc Đỏ" if day == days[-1] else "Tên cũ"),
            drug("minus", -3 if day == days[2] else -2),
            drug("step", 1 if day >= days[-2] else 0),
            drug("flat", 0),
        ]
        # None of these apparent 0 → +4 → 0 patterns constitutes a spike.
        for key, invalid in (
            ("stale", dict(report_stale=True)),
            ("unit", dict(unit="Hộp")),
            ("carried", dict(day=days[-3])),
            ("missing", dict(ending=None)),
            ("uncounted", dict(shelf=None)),
        ):
            rows.append(drug(key, 4, **invalid) if prior else drug(key, 0))
        if not prior:
            rows.append(drug("absent", 0))
        if day < days[-1]:
            return dict(rows=rows[::-1], closed=True)
        return dict(rows=rows, closed=False, version=day)

    def serve(route):
        url = urlsplit(route.request.url)
        if url.hostname == "test.invalid":
            return route.fulfill(path=root / url.path.lstrip("/"))
        data = route.request.post_data_json
        assert data["action"] == "stockDay"
        day = data["payload"]["day"]
        calls.append(day)
        if day == days[2] and calls.count(day) == 1:
            return route.fulfill(status=503, json={"error": "Thử lại"})
        if day == older[0]:
            held.append(route)
            return
        route.fulfill(json=snapshot(day))

    page = browser.new_page(viewport=dict(width=390, height=844), is_mobile=True,
                            has_touch=True, service_workers="block")
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", serve)
    page.add_init_script("sessionStorage.setItem('kiem-ke-tt.ward-session.v1','test')")
    page.goto("https://test.invalid/kiem-ke-tt/index.html?day=" + days[-1])

    def point(key, day):
        return page.locator(f'#trendCards .trend-card[data-id="{key}"] button.trend-point[data-date="{day}"]')

    expect(page.locator('#items [data-id="plus"] .prior-mobile')).to_have_text("Thừa 4")
    expect(page.locator("#trends")).to_be_hidden()
    assert calls == [days[-1], days[-2]]
    page.tap('[data-filter="recheck"]')
    expect(page.locator("#items .row:visible")).to_have_count(1)
    expect(page.locator('#items [data-id="plus"]')).to_be_visible()
    expect(page.locator("#recheckInfo")).to_contain_text("1 thuốc thay đổi")
    page.tap('[data-filter="all"]')
    page.tap("#trendView")
    expect(page.locator("#trends")).to_be_visible()
    expect(page.locator("#trendRetry")).to_be_visible()
    expect(point("plus", days[-2])).to_have_attribute("data-delta", "4")
    expect(point("minus", days[2])).to_have_attribute("data-delta", "")
    expect(page.locator('#trendCards [data-id="minus"] .is-spike')).to_have_count(0)
    page.tap("#trendRetry")
    expect(point("minus", days[2])).to_have_attribute("data-delta", "-3")
    expect(page.locator("#trendRetry")).to_be_hidden()
    assert Counter(calls) == Counter(days + [days[2]]), calls

    visible = page.locator("#trendCards .trend-card:visible")
    expect(visible).to_have_count(10)
    expect(visible.locator("button.trend-point")).to_have_count(70)
    expect(point("minus", days[1])).to_have_attribute("data-delta", "-2")
    expect(point("plus", days[-1])).to_have_attribute("data-delta", "0")
    for key in ("stale", "unit", "carried", "missing", "uncounted", "absent"):
        expect(point(key, days[-2])).to_have_attribute("data-delta", "")
    spikes = visible.locator("button.trend-point.is-spike")
    expect(spikes).to_have_count(2)
    for key, day in (("minus", days[2]), ("plus", days[-2])):
        expect(point(key, day)).to_have_class(re.compile(r"\bis-spike\b"))

    point("minus", days[2]).tap()
    expect(page.locator('#trendCards [data-id="minus"] .trend-detail')).to_have_text(
        "29/11 · Thực tế 9 · Máy 12 · Thiếu 3 Ống")
    expect(point("minus", days[2])).to_have_attribute("aria-pressed", "true")
    point("stale", days[-2]).tap()
    expect(page.locator('#trendCards [data-id="stale"] .trend-detail')).to_contain_text("Chưa đủ số liệu")

    page.tap('[data-trend-filter="change"]')
    expect(visible).to_have_count(3)
    page.tap('[data-trend-filter="spike"]')
    expect(visible).to_have_count(2)
    page.fill("#search", "thuoc do")
    expect(visible).to_have_count(1)
    expect(visible).to_have_attribute("data-id", "plus")
    page.fill("#search", "")
    page.tap('[data-trend-filter="all"]')
    expect(visible).to_have_count(10)
    page.tap("#trendView")
    expect(page.locator("#trends")).to_be_hidden()
    expect(page.locator("#items")).to_be_visible()

    # A response for the old week must not replace the newly selected week.
    page.set_viewport_size(dict(width=1280, height=850))
    page.locator("#day").fill(older[-1])
    expect(page.locator("#items .row")).to_have_count(1)
    with page.expect_request(lambda req: req.method == "POST" and
                             req.post_data_json["payload"]["day"] == older[0]):
        page.click("#trendView")
    page.locator("#day").fill(latest[-1])
    expect(point("plus", latest[0])).to_have_attribute("data-delta", "2")
    with page.expect_response(lambda resp: resp.request == held[0].request) as late:
        held[0].fulfill(json=snapshot(older[0]))
    assert late.value.json()['version'] == older[0]
    expect(visible.locator("button.trend-point")).to_have_count(7)
    for day in latest:
        expect(point("plus", day)).to_have_attribute("data-delta", "2")
    # Returning to an evicted week must re-read even a closed day.
    before = calls.count(days[0])
    page.locator("#day").fill(days[-1])
    expect(point("plus", days[0])).to_have_attribute("data-delta", "0")
    assert calls.count(days[0]) == before + 1
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        check(browser, Path(sys.argv[1]))
        browser.close()
