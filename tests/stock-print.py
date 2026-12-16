"""Run python tests/stock-print.py <built Pages root>. All RPCs and printing are mocked."""
import os
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright


def check(browser, base):
    date, previous = "2026-12-10", "2026-12-09"
    url = base + "index.html?day="
    code = "abc123ef" * 4
    paired, state, closed = False, None, False
    race, offline, hold = False, False, False
    calls, delayed, errors = [], [], []

    def serve(route):
        nonlocal closed, paired, state
        request = route.request
        path = urlsplit(request.url)
        if path.hostname == "127.0.0.1":
            return route.continue_()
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
                if hold and day == date:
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

    def download_station(p):
        name = "Tram_in_ngam_Windows_V1_6.zip"
        link = p.get_by_role("link", name="Tải trạm in Windows V1.6")
        expect(link).to_be_visible()
        with p.expect_download() as event:
            link.click()
        downloaded = event.value
        assert downloaded.suggested_filename == name
        assert downloaded.url == base + "print-station/" + name
        with ZipFile(downloaded.path()) as archive:
            assert archive.testzip() is None
            assert set(archive.namelist()) == {"TramInNgam.cs", "HUONG_DAN.txt", "Mo_tram_in_ngam.cmd"}
            assert b"TramInNgam_V1_6.exe" in archive.read("Mo_tram_in_ngam.cmd")

    gate = context.new_page()
    gate.goto(base + "enter.html")
    gate.evaluate("sessionStorage.clear()")
    download_station(gate)
    assert calls == [] and gate.evaluate("document.documentElement.scrollWidth <= innerWidth")
    gate.close()
    page = open_page()
    status = page.locator("#printStatus")
    manual = page.locator("#printDay")
    expect(page.locator("#closeDay")).to_be_enabled()
    assert calls == ["stockDay"]
    page.click("#printerSettings")
    expect(page.locator("#printerState")).to_contain_text("Chưa kết nối")
    download_station(page)
    page.click(".tt-install summary")
    expect(page.locator(".tt-install ol")).to_contain_text("Mo_tram_in_ngam.cmd")
    assert page.eval_on_selector("#warehousePrinter", "e => e.scrollWidth <= e.clientWidth")
    page.click(".tt-install summary")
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
    with page.expect_response("**/rpc/tt_warehouse_print"):
        page.click("#closePrinter")

    # A late response for a different date cannot replace the manual fallback.
    hold = True
    with page.expect_request("**/rpc/tt_warehouse_print"):
        page.reload()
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
    # Chromium's download manager needs a real HTTP origin for download links.
    handler = partial(SimpleHTTPRequestHandler, directory=str(Path(sys.argv[1]).resolve()))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as http, sync_playwright() as pw:
        Thread(target=http.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        try:
            check(browser, f"http://127.0.0.1:{http.server_port}/kiem-ke-tt/")
        finally:
            browser.close()
            http.shutdown()
