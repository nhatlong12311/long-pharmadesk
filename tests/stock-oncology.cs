// Compile with the packaged TramInNgam.cs and /main:StockOncology.
// No live printer, station token, or ledger calls.
using System;
using System.IO;
using System.Drawing;
using System.Collections.Generic;
using SoMuonThuocNative;
using Row = System.Collections.Generic.Dictionary<string,object>;

internal static class StockOncology {
    const string Day = "2026-12-29";
    const string Daily = "KIỂM KÊ HÀNG NGÀY", Onco = "KIỂM KÊ THUỐC UNG THƯ";
    static readonly string Id = Guid.NewGuid().ToString(), Token = Util.Token();
    static void Require(bool ok,string test) {
        if (!ok) throw new Exception(test);
    }
    static Row Job(params string[] names) {
        var rows = new List<Row>();
        foreach (string name in names) rows.Add(new Row {
            {"name",name},{"actual",7},{"ending",5},{"note",""}
        });
        return new Row {{"day",Day},{"id",Id},{"rows",rows}};
    }
    static void ExpectTitle(Row job,string title) {
        var r = new InventoryReceipt.Report(job);
        Require(r.Title == title && r.DocumentName == title + " " + Day,"wrong report or Windows queue title");
    }
    static void Main(string[] args) {
        foreach (bool oncology in new[] { true,false }) {
            string title = oncology ? Onco : Daily;
            var job = Job("Thuốc A","Thuốc B");
            var reply = new Row {{"ledger", oncology ? "onco" : "tt"}};
            InventoryRouting.Resolve(job,reply,Token,(o,a,d) => { throw new Exception("unexpected lookup"); });
            ExpectTitle(job,title);

            // Both ledgers printing on the same day. Only one matches this job.
            job = Job("Thuốc A","Thuốc B");
            InventoryRouting.Resolve(job,new Row(),Token,(o,a,d) => {
                Require(d == Day && a == "printStatus","status lookup");
                string version = Util.Sha((o == oncology ? Id : Guid.NewGuid().ToString()) + ":printing:" + d + ":" + Util.Sha(Token));
                return new Row {{"state","printing"},{"version",version}};
            });
            ExpectTitle(job,title);

            // Test sheet, repeated names and reversed order.
            job = Job("IN THỬ — CHƯA CHỐT NGÀY","A","B","A");
            InventoryRouting.Resolve(job,new Row(),Token,(o,a,d) => {
                Require(d == Day && a == "stockDay","trial lookup");
                return o == oncology ? Job("B","A","A") : Job("B","B","A");
            });
            ExpectTitle(job,title);
            job = Job("Mẫu A","Mẫu B");
            InventoryRouting.Resolve(job,new Row(),Token,(o,a,d) =>
                a == "printStatus" ? new Row {{"state","printing"}} :
                o == oncology ? Job("Mẫu B","Mẫu A") : Job("Mẫu A"));
            ExpectTitle(job,title);
        }
        var dailyJob = Job("Mẫu A");
        InventoryRouting.Resolve(dailyJob,new Row(),Token,(o,a,d) => {
            if (o) throw new ApiFailure(503);
            return new Row {{"state","printing"},{"version",Util.Sha(Id + ":printing:" + Day + ":" + Util.Sha(Token))}};
        });
        ExpectTitle(dailyJob,Daily);
        var malformed = Job("");
        InventoryRouting.Resolve(malformed,new Row(),Token,(o,a,d) => { throw new Exception("bad snapshot lookup"); });
        try { new InventoryReceipt.Report(malformed); throw new Exception("invalid name"); }
        catch (InvalidDataException) {}
        var uncertain = Job("A");
        InventoryRouting.Resolve(uncertain,new Row(),Token,(o,a,d) => Job("A"));
        try { new InventoryReceipt.Report(uncertain); throw new Exception("ambiguous label"); }
        catch (InvalidDataException) {}
        try {
            InventoryRouting.Resolve(Job("A"),new Row(),Token,(o,a,d) => { throw new ApiFailure(503); });
            throw new Exception("network errors must retry before printing");
        } catch (ApiFailure) {}

        foreach (uint flag in new uint[]{1,2,4,8,16,64,128,2048,4096,0x40000,0x100000,0x200000,0x400000})
            Require(InventoryReceipt.StatusIssue(0x400 | flag) != "","spooler fault");
        Require(InventoryReceipt.StatusIssue(0x1030600) == "","busy or power save");
        Console.WriteLine("PASS ledger tags, exact print versions, fallback, ambiguity, retry, printer states");

        var names = new string[61];
        for(int i=0; i<names.Length; ++i) names[i]="Thuốc thử " + (i+1);
        var reportJob = Job(names);
        reportJob["ledger"]="onco";
        var report = new InventoryReceipt.Report(reportJob);
        int count = 0;
        bool more;
        do {
            using (var page = new Bitmap(730,1000)) {
                page.SetResolution(100,100);
                using (var g = Graphics.FromImage(page)) {
                    g.Clear(Color.White);
                    more = report.DrawPage(g,730,1000);
                }
                Require(report.Title == Onco,"oncology heading");
                if (args.Length > 0)
                    page.Save(Path.Combine(args[0],"oncology-"+count+".png"),System.Drawing.Imaging.ImageFormat.Png);
                count++;
            }
        } while (more);
        Require(count >= 2 && count == report.PageCount,"oncology page count");
        Console.WriteLine("PASS oncology A4, " + count + " pages");
    }
}
