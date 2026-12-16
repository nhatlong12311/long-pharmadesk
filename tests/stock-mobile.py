"""Run python tests/stock-mobile.py <built Pages root> with Playwright and Chromium.

The root must contain kiem-ke-tt/ and the shared pharmacount/{theme.css,calculator.js}.
All requests are intercepted, including saves.
"""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check(browser, root, width, height):
    date = "2026-12-10"
    rows = [
        dict(id="a", name="A", code="Q1", unit="Lọ", day=date, seq=1,
             warehouse=430, shelf=44, ending=474, incoming=0),
        dict(id="b", name="B", code="Q2", unit="Ống", day=date, seq=1,
             warehouse=None, shelf=3, ending=5, incoming=2, total_only=True),
    ]
    saved = []
    previous_reads = []
    receipts = []

    def serve(route):
        request = route.request
        url = urlsplit(request.url)
        if url.hostname == "test.invalid":
            return route.fulfill(path=root / url.path.lstrip("/"))
        data = request.post_data_json
        payload = data["payload"]
        if data["action"] == "stockDay":
            if payload["day"] != date:
                previous_reads.append(payload["day"])
        elif data["action"] == "stockManual":
            receipts.append(payload)
            if len(receipts) == 1:
                rows[0]["incoming"] = payload["numbers"]["amount"]
                return route.abort()  # saved, but the client lost the response
        else:
            assert data["action"] == "stockSave"
            saved.append(payload)
            row = next(r for r in rows if r["id"] == payload["drug"])
            numbers = payload["numbers"]
            row.update(shelf=numbers.get("total", numbers.get("shelf")),
                       seq=row["seq"] + 1, adjustment=payload.get("adjustment", 0))
        route.fulfill(json=dict(rows=rows, version=f"{date}-{len(saved)}-{len(receipts)}",
                                catalogVersion="catalog", closed=False))

    page = browser.new_page(viewport=dict(width=width, height=height),
                            is_mobile=True, has_touch=True, service_workers="block")
    page.route("**/*", serve)
    page.add_init_script("sessionStorage.setItem('kiem-ke-tt.ward-session.v1','test')")
    page.goto("https://test.invalid/kiem-ke-tt/index.html?day=" + date)
    first, second = page.locator("#items > div").first, page.locator("#items > div").last
    expect(first.locator(".drug-stt")).to_be_hidden()
    expect(first.locator(".stock-receipts")).to_be_hidden()
    expect(first.locator(".matched")).to_have_text("Khớp 474 Lọ", use_inner_text=True)
    expect(second.locator(".stock-receipts")).to_be_visible()
    expect(second.locator(".shortage")).to_have_text("Thiếu 2 Ống")
    first.locator(".drug-more").tap()
    expect(page.locator("#openCalculator")).to_be_hidden()
    page.tap("#cancel")

    first.locator(".open-count").tap()
    close = page.locator("#cancel").bounding_box()
    save = page.locator("#stockEditor .primary").bounding_box()
    assert save["width"] > 1.5 * close["width"] and save["height"] >= close["height"] >= 44
    unchanged = second.element_handle()
    notice = page.locator("#countSaved")
    count = page.locator("#fields input").first
    adjustment = page.locator("#fields input").last
    adjustment.tap()
    adjustment.press("8")  # the adjustment starts with a minus sign
    page.tap("#openCalculator")
    calc = page.locator("#countCalculator")
    assert calc.evaluate("e => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight")
    apply = page.locator("#applyCalculator")
    for expression in ("5+", "1/0", "1/3", "3-5", "1000000000"):
        page.keyboard.type(expression)
        expect(apply).to_be_disabled()
        page.tap('[data-calc="AC"]')
    for key in "8*6+4-6/2":
        page.tap(f'[data-calc="{key}"]')
    apply.tap()
    expect(count).to_have_value("49")
    expect(adjustment).to_have_value("-8")
    assert not saved
    page.tap("#stockEditor .primary")
    expect(page.locator("#stockEditor")).to_be_hidden()
    expect(notice).to_contain_text("Đã lưu 49 Lọ ngoài kệ")
    assert unchanged.evaluate("el => el.isConnected")
    assert len(saved) == 1 and saved[0]["drug"] == "a" and saved[0]["adjustment"] == -8
    assert saved[0]["numbers"] == dict(shelf=49, warehouse=None)
    assert saved[0]["catalogVersion"] == "catalog" and saved[0]["includeNotes"]

    second.locator(".open-count").tap()
    expect(notice).to_be_empty()
    page.tap("#openCalculator")
    page.keyboard.type("3x2-1/2")
    apply.tap()
    expect(count).to_have_value("5.5")
    expect(page.locator(".count-comparison")).to_contain_text("Thừa 0,5 Ống")
    page.tap("#openCalculator")
    page.keyboard.type("0")
    expect(apply).to_be_enabled()
    page.tap("#closeCalculator")
    expect(count).to_have_value("5.5")
    assert len(saved) == 1
    page.tap("#stockEditor .primary")
    expect(page.locator("#stockEditor")).to_be_hidden()
    expect(notice).to_contain_text("Đã lưu 5,5 Ống tồn thực tế")
    assert len(saved) == 2 and saved[1]["drug"] == "b" and saved[1]["numbers"] == dict(total=5.5)
    assert previous_reads == ["2026-12-09"]

    page.tap("#receive")
    amount = page.locator("#fields input")
    amount.fill("6")
    page.tap("#stockEditor .primary")
    expect(page.locator("#err")).to_contain_text("Chưa xác nhận")
    expect(amount).to_have_value("6")
    expect(notice).to_be_empty()
    amount.fill("8")
    page.tap("#stockEditor .primary")
    expect(page.locator("#err")).to_contain_text("Lần ghi trước")
    assert len(receipts) == 1
    amount.fill("6")
    page.tap("#stockEditor .primary")
    expect(page.locator("#stockEditor")).to_be_hidden()
    expect(notice).to_contain_text("6 Lọ")
    assert len(receipts) == 2 and receipts[0] == receipts[1]
    if width == 390:
        expect(notice).to_be_empty(timeout=4000)
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for size in [(320, 568), (390, 844), (844, 390)]:
            check(browser, Path(sys.argv[1]), *size)
        browser.close()
