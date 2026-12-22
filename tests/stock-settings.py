"""Run python tests/stock-settings.py <built Pages root>. All stock requests are mocked."""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check(browser, root):
    date = "2026-12-11"
    rows = [dict(id=str(i), name=f"Thuốc Đỏ {i:02}", code=f"ZZ.1{i:02}", unit="Ống",
                 day=date, warehouse=10, shelf=None, ending=12, seq=1, total_only=False)
            for i in range(40)]
    rows[-1]["code"] = "ZZ.1"  # Exact match comes after more than 12 prefix matches.
    writes, errors = [], []

    def serve(route):
        url = urlsplit(route.request.url)
        if url.hostname == "test.invalid":
            return route.fulfill(path=root / url.path.lstrip("/"))
        data = route.request.post_data_json
        payload = data["payload"]
        if data["action"] == "stockSettings":
            writes.append(payload)
            for change in payload["labels"]:
                rows[int(change["id"])].update(change)
        else:
            assert data["action"] == "stockDay"
            if payload["day"] != date:
                return route.fulfill(json=dict(rows=[], closed=True, version="prior"))
        version = f"v{len(writes)}"
        route.fulfill(json=dict(rows=rows, closed=False, version=version, catalogVersion=version))

    page = browser.new_page(viewport=dict(width=390, height=844), has_touch=True,
                            is_mobile=True, service_workers="block")
    page.route("**/*", serve)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("sessionStorage.setItem('kiem-ke-tt.ward-session.v1','test')")
    page.goto("https://test.invalid/kiem-ke-tt/index.html?day=" + date)
    page.select_option("#manage", "catalog")
    search = page.locator('#fields input[type="search"]')
    visible = page.locator(".catalog-editor fieldset:not([hidden])")
    save = page.locator("#stockEditor .primary")
    search.fill("THUOC do 07")
    expect(visible).to_have_count(1)
    visible.get_by_label("Tên hiển thị").fill("Hộp xanh")
    search.fill("hop xanh")
    expect(visible).to_have_count(1)
    expect(visible.get_by_label("Tên hiển thị")).to_have_value("Hộp xanh")
    search.fill("")
    expect(visible).to_have_count(40)
    assert not writes
    save.click()
    expect(page.locator("#stockEditor")).to_be_hidden()
    assert writes == [dict(day=date, includeNotes=True, catalogVersion="v0",
                           labels=[dict(id="7", name="Hộp xanh", drug_name="Thuốc Đỏ 07", code="ZZ.107")])]

    page.click("#settings")
    picker = page.locator("#fields select")
    picker.select_option("39")
    alias = page.locator("#fields").get_by_label("Tên hiển thị", exact=True)
    alias.fill("Hộp vàng")
    page.locator(".stt-chips button").click()
    query = page.locator(".stt-search input")
    buttons = page.locator(".stt-results button")
    query.fill("zz.1")
    expect(buttons).to_have_count(12)
    expect(buttons.first).to_have_text("ZZ.1")
    expect(page.locator(".stt-results small")).to_contain_text("40 mã")
    picker.select_option("7")
    expect(alias).to_have_value("Hộp xanh")
    picker.select_option("39")
    expect(alias).to_have_value("Hộp vàng")
    expect(query).to_have_value("zz.1")
    query.fill("")
    expect(buttons).to_have_count(0)
    query.fill("zz.1")
    query.press("Enter")
    expect(query).to_have_value("")
    expect(page.locator(".stt-chips button")).to_contain_text("ZZ.1 |")
    assert len(writes) == 1
    save.click()
    expect(page.locator("#stockEditor")).to_be_hidden()
    assert writes[1:] == [dict(day=date, includeNotes=True, catalogVersion="v1",
                               labels=[dict(id="39", name="Hộp vàng", code="ZZ.1")])]
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        check(browser, Path(sys.argv[1]))
        browser.close()
