"""Run python tests/stock-print.py <built Pages root>. All RPCs and printing are mocked."""
import os
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from pathlib import Path
from urllib.parse import urlsplit
from uuid import UUID, uuid4
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright


def check(browser, base):
    date, previous = "2026-12-10", "2026-12-09"
    url = base + "index.html?day="
    code = "abc123ef" * 4
    paired, state, closed = False, None, False
    race, offline, hold = False, False, False
    calls, delayed, errors = [], [], []
    trials, held_trials = [], []
    trial_state, trial_id = None, None
    lose_trial, hold_trial = False, False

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
            if action.startswith("printTest"):
                rid = payload["requestId"]
                assert UUID(rid).version == 4 and day == date
                trials.append((action, payload))
                if action == "printTest":
                    assert payload == dict(day=date, version="v1", printOrder=["z", "a"], requestId=rid)
                    if not paired:
                        return route.fulfill(json=dict(error="Hãy kết nối trạm ở Máy in kho."))
                    if lose_trial:
                        return route.abort()
                else:
                    assert action in ("printTestCancel", "printTestStatus")
                    assert payload == dict(day=date, requestId=rid)
                reply = dict(state=trial_state, requestId=trial_id or rid, paired=paired, online=False)
                if hold_trial:
                    held_trials.append((route, reply))
                    return
                return route.fulfill(json=reply)
            if action == "printStatus":
                assert payload == {"day": day, "includeVersion": True}
                if offline:
                    return route.abort()
                if hold and day == date:
                    delayed.append(route)
                    return
                return route.fulfill(json=dict(paired=paired, online=False, version="job-" + str(state),
                                               state=state if day == date else None))
            if action == "printReprint":
                assert state == "sent" and paired
                assert payload == dict(day=date, version="job-sent", printOrder=["z", "a"])
                state = "queued"
                return route.fulfill(json={"state": state})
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
        if day == previous:
            rows.extend([
                dict(rows[0], id="b", name="B", shelf=2.625, ending=100.5),
                dict(rows[0], id="c", name="C", shelf=None, ending=10),
                dict(rows[0], id="d", name="D", shelf=1, ending=None),
                dict(rows[0], id="e", name="E", warehouse=0, shelf=0, ending=0),
            ])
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
        name = "Tram_in_ngam_Windows_V1_10.zip"
        link = p.get_by_role("link", name="Tải trạm in Windows V1.10")
        expect(link).to_be_visible()
        with p.expect_download() as event:
            link.click()
        downloaded = event.value
        assert downloaded.suggested_filename == name
        assert downloaded.url == base + "print-station/" + name
        with ZipFile(downloaded.path()) as archive:
            assert archive.testzip() is None
            assert set(archive.namelist()) == {"TramInNgam.cs", "HUONG_DAN.txt", "Mo_tram_in_ngam.cmd"}
            assert b"TramInNgam_V1_10.exe" in archive.read("Mo_tram_in_ngam.cmd")
            assert b"StationUpdates" in archive.read("TramInNgam.cs")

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
    # Include the previous day shown alongside the stock list.
    expect(page.locator('#items [data-id="a"] .prior-mobile')).to_have_text("Khớp")
    assert calls == ["stockDay", "stockDay"], calls
    test_button, test_status = page.locator("#printTest"), page.locator("#testStatus")
    expect(test_button).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    click_confirm(page, "#printTest", False)
    assert trials == []
    click_confirm(page, "#printTest", True)
    expect(test_status).to_contain_text("Máy in kho")
    expect(test_button).to_be_enabled()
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

    # Lost reply and double click. Poll without sending another copy. If absent,
    # the operator can explicitly retry the original ID and accept a shared job.
    lose_trial = True
    page.once("dialog", lambda dialog: dialog.accept())
    test_button.evaluate("b => {b.click(); b.click();}")
    expect(test_status).to_contain_text("Chưa xác nhận")
    expect(test_button).to_be_disabled()
    expect(test_status).to_contain_text("Chưa tìm thấy", timeout=7000)
    assert len(trials) == 3 and trials[-1][0] == "printTestStatus"
    assert trials[-1][1]["requestId"] == trials[-2][1]["requestId"]
    lose_trial, trial_id, trial_state = False, str(uuid4()), "queued"
    click_confirm(page, "#printTest", True)
    expect(test_status).to_contain_text("2 phút")
    assert trials[-1] == trials[-3]
    expect(test_button).to_be_disabled()
    expect(page.locator("#closeDay")).to_be_enabled()
    page.locator(".open-count").first.click()
    expect(page.locator("#fields input").first).to_be_editable()
    page.click("#cancel")
    click_confirm(page, "#cancelTest", False)
    assert "printTestCancel" not in calls
    trial_state = "cancelled"
    click_confirm(page, "#cancelTest", True)
    expect(test_status).to_contain_text("Đã hủy")
    assert trials[-1] == ("printTestCancel", dict(day=date, requestId=trial_id))

    # A fresh test can already be in the spooler when a lost reply is recovered.
    trial_id, trial_state, lose_trial = None, "printing", True
    click_confirm(page, "#printTest", True)
    expect(test_status).to_contain_text("Chưa xác nhận")
    fresh_id = trials[-1][1]["requestId"]
    assert fresh_id != trials[1][1]["requestId"]
    page.reload()
    expect(test_status).to_contain_text("đang xử lý")
    expect(page.locator("#cancelTest")).to_be_hidden()
    assert trials[-1] == ("printTestStatus", dict(day=date, requestId=fresh_id))
    trial_state, lose_trial = "sent", False
    page.evaluate("dispatchEvent(new Event('online'))")
    expect(test_status).to_contain_text("hàng đợi Windows")
    expect(test_button).to_be_enabled()
    trial_state = "queued"
    click_confirm(page, "#printTest", True)
    expect(test_status).to_contain_text("2 phút")
    trial_state = "expired"
    page.evaluate("dispatchEvent(new Event('online'))")
    expect(test_status).to_contain_text("đã hết hạn")

    # A late test reply cannot overwrite the closed-day panel for another date.
    trial_state, hold_trial = "queued", True
    with page.expect_request("**/rpc/tt_warehouse_print"):
        click_confirm(page, "#printTest", True)
    page.fill("#day", previous)
    expect(status).to_contain_text("không có lệnh")
    expect(page.locator("#reportRows tr td:nth-child(4)")).to_have_text(["-2", "0", "+2.125", "—", "—", "0"])
    assert len(held_trials) == 1
    route, reply = held_trials.pop()
    route.fulfill(json=reply)
    expect(test_button).to_be_hidden()
    expect(test_status).to_be_hidden()
    hold_trial = False
    page.fill("#day", date)
    expect(test_status).to_contain_text("2 phút")
    assert "stockClose" not in calls and "printCancel" not in calls
    assert page.evaluate("window.prints") == 0

    # Real closure still works with a queued trial. Its job is independent.
    page.click("#closeDay")
    page.click("#stockEditor .primary")
    expect(status).to_contain_text("ngoại tuyến")
    expect(test_button).to_be_hidden()
    expect(test_status).to_be_hidden()
    assert page.evaluate("window.prints") == 0
    expect(page.locator("#printReport th")).to_have_text(["Tên thuốc", "Tồn TT", "Tồn máy", "Chênh lệch", "Ghi chú"])
    expect(page.locator("#reportRows tr").first.locator("td")).to_have_text(["Z", "3", "5", "-2", "Ghi chú thử"])
    expect(page.locator("#reportRows tr").last.locator("td")).to_have_text(["A", "102.5", "102.5", "0", ""])
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    click_confirm(page, "#printDay", False)
    assert "printCancel" not in calls
    race = True
    click_confirm(page, "#printDay", True)
    expect(status).to_contain_text("đang xử lý")
    expect(manual).to_be_disabled()
    assert page.evaluate("window.prints") == 0
    state = "sent"
    expect(status).to_contain_text("hàng đợi Windows", timeout=8000)
    click_confirm(page, "#printDay", False)
    assert page.evaluate("window.prints") == 0
    click_confirm(page, "#printDay", True)
    assert page.evaluate("window.prints") == 1

    resend = page.locator("#reprint")
    expect(resend).to_be_visible()
    click_confirm(page, "#reprint", False)
    assert "printReprint" not in calls
    click_confirm(page, "#reprint", True)
    expect(status).to_contain_text("ngoại tuyến")
    expect(resend).to_be_hidden()
    assert calls.count("printReprint") == 1 and page.evaluate("window.prints") == 1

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
