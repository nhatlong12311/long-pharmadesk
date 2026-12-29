// Compile with the packaged TramInNgam.cs and /main:StockStationDelta.
// Draw on an in-memory bitmap. No printer or station connection is used.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using SoMuonThuocNative;

public static class StockStationDelta {
    static readonly List<object> rows = new List<object>();
    static void Row(object actual,object ending,string expected) {
        var row = new Dictionary<string,object> {
            {"name","Thuốc " + (rows.Count+1)}, {"actual",actual}, {"ending",ending},
            {"note",rows.Count == 0 ? "Ghi chú thử" : ""}
        };
        string[] cells = InventoryReceipt.ReportRow(row);
        if (cells.Length != 5 || cells[3] != expected || cells[4] != (string)row["note"])
            throw new Exception("Wrong difference or note");
        rows.Add(row);
    }
    public static void Main(string[] args) {
        Row(3,5,"-2");
        Row(7.125m,5,"+2.125");
        Row(0,0,"0");
        Row(null,15,"—");
        Row(12,null,"—");
        Row(null,null,"—");
        Row(0,0.001m,"-0.001");
        Row(9999999.999m,0,"+9999999.999");
        Row(0,9999999.999m,"-9999999.999");
        try {
            Row(-1,0,"-1");
            throw new Exception("Invalid stock accepted");
        } catch (InvalidDataException) {}
        for(int i=0; i<40; ++i) Row(15,15,"0");
        foreach(int width in new[] { 730,650 }) {
            var report = new InventoryReceipt.Report(new Dictionary<string,object> {
                {"day","2026-12-26"}, {"rows",rows}
            });
            int count = 0;
            bool more;
            do {
                using(var page = new Bitmap(width,1000)) {
                    page.SetResolution(100,100);
                    using(var g = Graphics.FromImage(page)) {
                        g.Clear(Color.White);
                        more = report.DrawPage(g,width,1000);
                    }
                    if(args.Length > 0 && count == 0)
                        page.Save(Path.Combine(args[0],"sheet-"+width+".png"),System.Drawing.Imaging.ImageFormat.Png);
                }
                count++;
            } while(more);
            if(count != report.PageCount || count < 2) throw new Exception("Page count mismatch");
        }
        Console.WriteLine("TT report checks passed.");
    }
}
