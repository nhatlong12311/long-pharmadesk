
// Appended to the .NET Framework station. A claim must be classified before
// recording "printing", so a lost lookup can retry the same saved claim.
namespace SoMuonThuocNative {
    using System.Runtime.InteropServices;
    using Row = System.Collections.Generic.Dictionary<string,object>;

    internal static class InventoryRouting {
        const string Oncology = "KIỂM KÊ THUỐC UNG THƯ";
        const string Daily = "KIỂM KÊ HÀNG NGÀY";

        static string Label(Row data) {
            foreach (string field in new[] { "ledger", "source", "book", "kind", "title" }) {
                string value = Util.Text(data,field).Trim().ToUpperInvariant();
                if (value == "ONCO" || value == "ONCOLOGY" || value == "UNG-THU" || value == Oncology)
                    return Oncology;
                if (value == "TT" || value == "DAILY" || value == Daily) return Daily;
            }
            return "";
        }

        internal static string Title(Row job) {
            string label = Util.Text(job,"stationTitle");
            if (label == "unknown") throw new InvalidDataException("Không xác định được sổ kiểm kê.");
            return label == Oncology || (label == "" && Label(job) == Oncology) ? Oncology : Daily;
        }

        static List<string> Names(Row data,bool skipTestBanner) {
            object raw;
            var names = new List<string>();
            if (!data.TryGetValue("rows",out raw) || !(raw is IList) || ((IList)raw).Count > 10000)
                throw new InvalidDataException("Danh sách kiểm kê không hợp lệ.");
            foreach (object item in (IList)raw) {
                string name = Util.Text(Util.Obj(item),"name").Trim().Normalize();
                if (skipTestBanner && names.Count == 0 && name == "IN THỬ — CHƯA CHỐT NGÀY") continue;
                if (name == "") throw new InvalidDataException("Thiếu tên thuốc.");
                names.Add(name);
            }
            names.Sort(StringComparer.Ordinal);
            return names;
        }

        static bool Same(List<string> a,List<string> b) {
            if (a.Count == 0 || a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) if (a[i] != b[i]) return false;
            return true;
        }

        // A broken snapshot is permanent for this job. Let the existing failure
        // ACK release it for review instead of retrying that claim forever.
        internal static void Resolve(Row job,Row reply,string token,Func<bool,string,string,Row> read) {
            job["stationTitle"] = "unknown";
            try { Identify(job,reply,token,read); }
            catch (InvalidDataException) { }
            catch (ArgumentException) { } // malformed Unicode
            catch (ApiFailure error) {
                if (error.CanRetry) throw;
            }
        }

        static List<string> LedgerNames(Row data) {
            if (data.ContainsKey("error") || !data.ContainsKey("rows")) throw new ApiFailure(0,"MissingLedger");
            return Names(data,false);
        }

        static void Identify(Row job,Row reply,string token,Func<bool,string,string,Row> read) {
            string label = Label(job);
            if (label == "") label = Label(reply);
            if (label != "") { job["stationTitle"] = label; return; }

            // Legacy claims contain only id, day and rows. Match the exact job
            // version defined in warehouse_print, never the 'printing' state alone.
            string day = Util.Text(job,"day"), id = Util.Text(job,"id");
            var names = Names(job,true);
            if (names.Count == ((IList)job["rows"]).Count) {
                string stamp = Util.Sha(id + ":printing:" + day + ":" + Util.Sha(token));
                ApiFailure unavailable = null;
                foreach (bool oncology in new[] { true,false }) {
                    Row status;
                    try { status = read(oncology,"printStatus",day); }
                    catch (ApiFailure error) {
                        if (error.Status == 429) throw;
                        if (error.CanRetry) unavailable = error;
                        continue; // An exact match in the other ledger is sufficient.
                    }
                    if (Util.Text(status,"state") == "printing" && Util.Text(status,"version") == stamp) {
                        job["stationTitle"] = oncology ? Oncology : Daily;
                        return;
                    }
                }
                if (unavailable != null) throw unavailable;
            }
            // Trial jobs have no official version. Compare the complete multiset
            // of names with both ledgers, independent of the print sort order.
            bool onco = Same(names,LedgerNames(read(true,"stockDay",day)));
            bool daily = Same(names,LedgerNames(read(false,"stockDay",day)));
            // Ambiguous jobs must reach inventoryFail, never print under a guessed title.
            job["stationTitle"] = onco == daily ? "unknown" : onco ? Oncology : Daily;
        }
    }

    internal static partial class InventoryReceipt {
        [DllImport("winspool.drv", EntryPoint="OpenPrinterW",CharSet=CharSet.Unicode,ExactSpelling=true)]
        static extern bool OpenPrinter(string name,out IntPtr printer,IntPtr defaults);
        [DllImport("winspool.drv", EntryPoint="GetPrinterW",ExactSpelling=true)]
        static extern bool GetPrinter(IntPtr printer,uint level,out uint status,uint size,out uint needed);
        [DllImport("winspool.drv", ExactSpelling=true)]
        static extern bool ClosePrinter(IntPtr printer);

        internal static string StatusIssue(uint status) {
            // PRINTER_INFO_6.dwStatus. Busy, warming up, power save, and low
            // toner do not prevent queueing a job.
            if ((status & 0x0001) != 0) return "hàng đợi Windows tạm dừng";
            if ((status & (0x0080 | 0x1000)) != 0) return "máy in ngoại tuyến";
            if ((status & 0x0008) != 0) return "kẹt giấy";
            if ((status & 0x0010) != 0) return "hết giấy";
            if ((status & (0x0002 | 0x0004 | 0x0040 | 0x0800 | 0x40000 | 0x100000 | 0x200000 | 0x400000)) != 0)
                return "kiểm tra máy in kho";
            return "";
        }

        internal static string PrinterIssue(string name) {
            if (Environment.OSVersion.Platform != PlatformID.Win32NT) return "";
            IntPtr printer;
            if (!OpenPrinter(name,out printer,IntPtr.Zero)) return "chưa mở được hàng đợi Windows";
            try {
                uint status,needed;
                // Some drivers do not implement level 6. Retain PrinterSettings.IsValid then.
                return GetPrinter(printer,6,out status,4,out needed) ? StatusIssue(status) : "";
            } finally { ClosePrinter(printer); }
        }
    }
}
