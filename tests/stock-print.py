"""Run python tests/stock-print.py <built Pages root>. All RPCs and printing are mocked."""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check(browser, root):
    date, previous = "2026-12-10", "2026-12-09"
    url = "https://test.invalid/kiem-ke-tt/index.html?day="
    code = "abc123ef" * 4
    paired, state, closed = False, None, False
    race, offline, hold = False, False, False
    calls, delayed, errors = [], [], []

    def serve(route):
        nonlocal closed, paired, state
        request = route.request
        path = urlsplit(request.url)
        if path.hostname == "test.invalid":
            return route.fulfill(path=root / path.path.lstrip("/"))
        data = request.post_data_json
        assert data["session_token"] == "test"
        action, payload = data["action"], data["payload"]
        calls.append(action)
        day = payload.get("day")
        if action.startswith("print"):
            assert path.path.endswith("/rpc/tt_warehouse_print")
            if action == "printStatus":
                assert payload == {"day": day}
                if offline:
                    return route.abort()
                if hold:
                    delayed.append(route)
                    return
                return route.fulfill(json=dict(paired=paired, online=False, state=state if day == date else None))
            if action == "printCancel":
                assert day == date
                if race:
                    state = "printing"
                if state != "queued":
                    return route.fulfill(json=dict(error="Trạm đã nhận phiếu."))
                state = "cancelled"
                return route.fulfill(json=dict(state=state))
            assert payload == {}
            if action == "printPair":
                return route.fulfill(json=dict(code=code))
            assert action == "printUnpair"
            paired = False
            return route.fulfill(json=dict(paired=False))
        assert path.path.endswith("/rpc/tt_stock_sync")
        if action == "stockClose":
            assert payload == dict(day=date, version="v1", includeNotes=True, printOrder=["z", "a"])
            closed = True
            state = "queued" if paired else None
        else:
            assert action == "stockDay"
        rows = [
            dict(id="a", name="A", code="Q0", unit="Lọ", day=day, seq=1,
                 warehouse=100, shelf=2.5, ending=102.5, incoming=0),
            dict(id="z", name="Z", code="Q139.822", unit="Ống", day=day, seq=1,
                 warehouse=None, shelf=3, ending=5, incoming=2, total_only=True),
        ]
        result = dict(rows=rows, notes={"z": "Ghi chú thử"}, closed=closed or day == previous)
        if not result["closed"]:
            result.update(version="v1", catalogVersion="catalog")
        route.fulfill(json=result)

    context = browser.new_context(viewport={"width": 320, "height": 568}, service_workers="block")
    context.route("**/*", serve)
    context.add_init_script("""
        sessionStorage.setItem('kiem-ke-tt.ward-session.v1', 'test');
        window.prints = 0;
        window.print = () => ++window.prints;
        Object.defineProperty(navigator, 'clipboard', {value:{writeText: async s => window.copied = s}});
    """)

    def open_page():
        p = context.new_page()
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.goto(url + date)
        return p

    def click_confirm(p, selector, accept):
        p.once("dialog", lambda dialog: dialog.accept() if accept else dialog.dismiss())
        p.click(selector)

    page = open_page()
    status = page.locator("#printStatus")
    manual = page.locator("#printDay")
    expect(page.locator("#closeDay")).to_be_enabled()
    assert calls == ["stockDay"]
    page.click("#printerSettings")
    expect(page.locator("#printerState")).to_contain_text("Chưa kết nối")
    assert "printPair" not in calls
    page.click("#pairPrinter")
    expect(page.locator("#printerCode")).to_have_text(code)
    assert page.eval_on_selector("#warehousePrinter", "e => e.scrollWidth <= e.clientWidth")
    page.click("#copyPrinterCode")
    assert page.evaluate("window.copied") == code
    page.click("#closePrinter")
    expect(page.locator("#printerCode")).to_be_empty()
    assert page.evaluate("localStorage.length===0 && sessionStorage.length===1")
    paired = True
    page.click("#printerSettings")
    expect(page.locator("#printerState")).to_contain_text("ngoại tuyến")
    click_confirm(page, "#pairPrinter", False)
    click_confirm(page, "#unpairPrinter", False)
    assert calls.count("printPair") == 1 and "printUnpair" not in calls
    page.click("#closePrinter")

    page.click("#closeDay")
    page.click("#stockEditor .primary")
    expect(status).to_contain_text("ngoại tuyến")
    assert page.evaluate("window.prints") == 0
    expect(page.locator("#reportRows tr").first.locator("td")).to_have_text(["Z", "3", "5", "Ghi chú thử"])
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    click_confirm(page, "#printDay", False)
    assert "printCancel" not in calls
    race = True
    click_confirm(page, "#printDay", True)
    expect(status).to_contain_text("đang xử lý")
    expect(manual).to_be_disabled()
    assert page.evaluate("window.prints") == 0
    state = "sent"
    expect(status).to_contain_text("đã gửi", timeout=8000)
    click_confirm(page, "#printDay", False)
    assert page.evaluate("window.prints") == 0
    click_confirm(page, "#printDay", True)
    assert page.evaluate("window.prints") == 1

    # Two tabs see the same queued job. The first successful cancel wins.
    state, race = "queued", False
    page.reload()
    expect(status).to_contain_text("ngoại tuyến")
    other = open_page()
    expect(other.locator("#printStatus")).to_contain_text("ngoại tuyến")
    click_confirm(page, "#printDay", True)
    expect(status).to_contain_text("Đã hủy")
    assert page.evaluate("window.prints") == 1
    click_confirm(other, "#printDay", True)
    expect(other.locator("#printStatus")).to_contain_text("Đã hủy")
    assert other.evaluate("window.prints") == 0
    other.close()

    offline = True
    page.reload()
    expect(page.locator("#printCheck")).to_be_visible()
    expect(manual).to_be_disabled()
    offline, state = False, "attention"
    page.click("#printCheck")
    expect(status).to_contain_text("Chưa xác nhận")
    click_confirm(page, "#printDay", False)
    assert page.evaluate("window.prints") == 0
    page.click("#printerSettings")
    click_confirm(page, "#unpairPrinter", True)
    expect(page.locator("#printerState")).to_contain_text("Chưa kết nối")
    page.click("#closePrinter")

    # A late response for a different date cannot replace the manual fallback.
    hold = True
    with page.expect_request("**/rpc/tt_warehouse_print"):
        page.reload()
    hold = False
    page.fill("#day", previous)
    expect(status).to_contain_text("Chưa kết nối")
    assert len(delayed) == 1
    delayed[0].fulfill(json=dict(paired=True, online=True, state="printing"))
    manual.click(timeout=3000)
    assert page.evaluate("window.prints") == 1
    assert calls.count("stockClose") == 1
    assert not errors, errors
    context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        check(browser, Path(sys.argv[1]))
        browser.close()
