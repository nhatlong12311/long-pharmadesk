"""Publish only the local stocktake controls and synthetic data from PharmaCount."""
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent
APP = HERE.parents[1] / "pharmacount"


def replace(source, start, end, content=""):
    """Replace a block up to the next marker. Fail the build on upstream drift."""
    left, marker, rest = source.partition(start)
    if not marker or start in rest or end not in rest:
        raise ValueError(f"Review PharmaCount demo boundaries {start!r}, {end!r}")
    return left + content + end + rest.split(end, 1)[1]


def demo_markup(page):
    page = page.split('<script src=', 1)[0]
    page = page.replace('<link rel="stylesheet" href="round-ui.css?v=5">', '')
    page = page.replace("<title>PharmaCount", """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>Demo · PharmaCount""")
    page = page.replace("</head><body>", """<link rel="stylesheet" href="demo.css"></head><body>
<div class="demo-bar">
  <a href="/portfolio#pharmacy-schedule">← Portfolio</a>
  <p><strong>Demo</strong> Dữ liệu giả lập · Chỉ lưu trong thẻ này</p>
  <button id="demoReset" type="button">Đặt lại</button>
</div>""")
    # Omit all authentication, catalogue import, file upload and sharing controls.
    page = replace(page, '<div class="account-actions">', '</header>')
    page = replace(page, '<section id="guestPanel"', '<section id="dashboard"')
    page = replace(page, '<div class="dashboard-management">', '<div class="overview-metrics"')
    page = replace(page, '<details id="catalogDetails"', '</section>\n<section id="count"')
    page = replace(page, '<div class="card" id="previousPanel">', '<div class="card" id="nxtPanel">')
    page = replace(page, '<p class="muted">Chọn báo cáo cùng kho', '<p id="nxtSource"',
                   '<p class="muted">Chọn thuốc để kiểm lại. Kết quả được đối chiếu với tồn cuối trong bảng nhập, xuất, tồn mẫu.</p>\n')
    page = replace(page, '<div class="card guest-share"', '</main>', (HERE / "report.html").read_text(encoding="utf-8"))
    page = replace(page, '<dialog id="runManager"', '<dialog id="nxtPicker"')
    page = replace(page, '<button id="openCatalog"', '</nav>')
    page = replace(page, '<button id="sidebarInventory"', '<p id="workspaceInventoryFile"',
                   '<button id="demoPreview" class="workspace-import" type="button">Xem phiếu in thử</button>\n')
    page = replace(page, '<button id="sidebarDrugCatalog"', '<p id="workspaceDrugCatalogFile"',
                   '<button id="demoCatalog" class="workspace-import" type="button">Xem danh sách thuốc</button>\n')
    page = page.replace('Xuất Excel lịch sử', 'Xuất CSV lịch sử').replace('Xuất / Đồng bộ', 'Xuất và in thử')
    page = re.sub(r'<span id="finalizeControls".*?</span>', '', page)
    page = page.replace('id="refreshCount" class="secondary"', 'id="refreshCount" hidden disabled')
    page = page.replace('Cục bộ · Chỉ lưu trên máy này', 'Demo · Chỉ lưu trong thẻ này')
    page = page.replace('>Xuất</span>', '>Xuất / In</span>')
    return page + '<script src="demo.js"></script>\n</body></html>\n'


def demo_logic(page):
    # Keep the original rendering, filters, count editor, calculator, pack changes,
    # local history and stock comparison. Never ship a cloud or auth client.
    app = page.split("<script>\n", 1)[1].split("$('nxtImport').onclick=", 1)[0]
    app = replace(app, ",KEY='pharmacount-v1'", "const uuidPattern=", ";\n")
    app = replace(app, "const guestToken=", "let cloudCountEpoch=", (HERE / "sample.js").read_text(encoding="utf-8"))
    app = replace(app, "const DRAFT_KEY=", "let countConnection=")
    app = replace(app, "async function persistState", "async function commitLocalState")
    app = replace(app, "const save=async", "const safe=")
    app = replace(app, "const displayDate=", "// A cleared count")
    app = replace(app, "function openDashboardSetup", "$('brandHome').onclick")
    app = replace(app, " if(document.activeElement!==$('sessionName'))", " $('mode').textContent")
    app = replace(app, " $('sharedCatalogInfo').textContent", " $('workspaceGroups').textContent")
    app = replace(app, "async function refreshDashboardActivity", "$('activityArea').onchange")
    app = replace(app, "window.addEventListener('offline',()=>renderDashboardActivity", "function normalize(s)")
    app = replace(app, "function parseRows(rows)", "$('setPackFactor').onclick")
    # The stripped setup panel also removes its stock switch.
    app = app.replace("const stockControls=['countStock','setupStock'];", "const stockControls=['countStock'];")
    app = replace(app, "  if (cloud) {\n    const requestClient=", "  const updates=[];")
    app = replace(app, "async function readAllCountHistory", "let historyRequest=", "const historyExporting=false;\n")
    app = replace(app, "  if(run.source==='cloud'){\n   const {data,error}=await cloudRequest", "   const all=run.items.flatMap", "  {\n")
    app = replace(app, "function countFromSnapshot", "$('confirm').onclick")
    app = replace(app, "  const receipt=await cloudWrite", "   const previous=run.counts[x.id];", "  const version=null;\n  {\n")
    app = replace(app, "function nxtKey(run)", "function compareNxt", "function nxtKey(run){return run.localId}\nfunction readNxt(run){return run.nxtReport}\n")
    app = app.replace("$('nxtFile').focus", "$('nxtSearch').focus").replace("$('nxtFile').value='';$('nxtStatus').textContent='';", "")
    app = app.replace("showFinalizeControls();", "")
    app = app.replace("Xuất báo cáo và đồng bộ", "Xuất báo cáo kiểm kê")
    app = replace(app, "function renderCountConnection()", "function canLeaveCountDraft()",
                  "function renderCountConnection(){updateConfirmButton()}\n")
    app = app.replace("state.source==='cloud'?refreshDashboardActivity(true):", "")
    app = app.replace("if(fetchUpdates&&cloud)void refreshDashboardActivity();", "")
    app = app.replace("if(run.source==='cloud'&&handleCloudAccessError(e))return;", "")
    app = app.replace("else if(state.source==='cloud')void refreshCloudCounts(true);", "")
    app = app.replace("if(run.source==='cloud'&&!await refreshCloudCounts(true))return;", "")
    app = replace(app, "  if(snapshotPending&&isCurrent())void refreshCloudCounts(true);", " // A delayed reply", " }\n")
    app = app.replace(" if(id==='history')void loadCountHistory();", " if(id==='export')reportPreview();\n if(id==='history')void loadCountHistory();")
    app = app.replace("guestDisplayName||user?.email||'Người dùng cục bộ'", "'Bạn'")
    app = app.replace("trên thiết bị", "trong thẻ này")
    app = app.replace("Dữ liệu được lưu trên trình duyệt này", "Dữ liệu chỉ lưu trong thẻ này")
    return app + (HERE / "report.js").read_text(encoding="utf-8") + "\nrenderStats();renderCount();\n})();\n"


def build(target):
    target.mkdir(parents=True, exist_ok=True)
    page = (APP / "index.html").read_text(encoding="utf-8")
    modules = ["nxt.js", "dashboard.js", "storage.js", "calculator.js"]
    scripts = [(APP / module).read_text(encoding="utf-8") for module in modules]
    scripts.append(demo_logic(page))
    assets = {
        "index.html": demo_markup(page),
        "demo.js": "\n;\n".join(scripts),
        "theme.css": (APP / "theme.css").read_text(encoding="utf-8"),
        "demo.css": (HERE / "demo.css").read_text(encoding="utf-8"),
    }
    for name, text in assets.items():
        if re.search(r'https?://(?!www\.w3\.org/2000/svg)|sb_publishable_|supabase|\.rpc\(|\bfetch\(|type="(?:file|email)"', text, re.I):
            raise ValueError(f"Unexpected network or import capability in {name}")
        (target / name).write_text(text, encoding="utf-8")


if __name__ == "__main__":
    build(Path(sys.argv[1]))
