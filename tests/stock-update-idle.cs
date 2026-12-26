// Compile with the distributed TramInNgam.cs and /main:StockUpdateIdle.
// Requires a WinForms display. No worker ticks, real printer or network calls.
using System;
using System.IO;
using System.Windows.Forms;
using SoMuonThuocNative;

namespace SoMuonThuocNative {
    internal sealed partial class TrayStation {
        void ExpectSwitch(bool expected, string scenario) {
            if (CanSwitch() != expected) throw new Exception("CanSwitch: " + scenario);
        }

        internal void TestIdle(bool paired, bool review) {
            timer.Stop();
            try {
                if (inventory.Paired != paired || inventory.PendingReview != review)
                    throw new Exception("Unexpected TT fixture");
                ExpectSwitch(!review, "paused");
                Resume();
                if (!settings.Enabled) throw new Exception("Resume failed");
                ExpectSwitch(!review, "ready");
                if (review) return;

                busy = true;
                ExpectSwitch(false, "print in progress");
                busy = false;
                pending = new Pending { Phase = "spooled" };
                ExpectSwitch(false, "loan pending in memory");
                Util.Save(pendingFile, pending);
                pending = null;
                ExpectSwitch(false, "loan pending on disk");
                File.Delete(pendingFile);
                ExpectSwitch(true, "loan resolved");

                locked = true;
                ExpectSwitch(false, "locked");
                locked = false;
                authBlocked = true;
                ExpectSwitch(false, "authentication blocked");
                authBlocked = false;
                transferFile = "mock.json";
                ExpectSwitch(false, "transfer");
                transferFile = null;
                settings.Tested = false;
                ExpectSwitch(false, "test print required");
                settings.Tested = true;
                using (var form = new Form()) {
                    setup = form;
                    ExpectSwitch(false, "setup");
                    setup = null;
                    form.Show();
                    ExpectSwitch(false, "open dialog");
                    form.Close();
                }
                icon.ContextMenuStrip.Show(10, 10);
                ExpectSwitch(false, "tray menu");
                icon.ContextMenuStrip.Close();
                ExpectSwitch(true, "idle after closing menu");
                Pause();
                ExpectSwitch(true, "manual pause");
                if (Util.Load<Settings>(configFile).Enabled) throw new Exception("Pause lost");
                closing = true;
                ExpectSwitch(false, "closing");
            } finally {
                busy = false;
                Quit();
            }
        }
    }
}

public static class StockUpdateIdle {
    [STAThread]
    public static void Main() {
        string root = Path.Combine(Path.GetTempPath(), "tt-idle-" + Guid.NewGuid());
        Directory.CreateDirectory(root);
        try {
            var tt = new InventoryState { ProtectedToken = Util.Protect(Util.Token()) };
            var file = Path.Combine(root, "inventory.json");
            foreach (var phase in new[] { "idle", "claiming", "printing", "spooled", "failed", "blocked" }) {
                Util.Save(Path.Combine(root, "settings.json"), new Settings { Tested = true, Printer = "mock" });
                if (phase == "blocked") File.WriteAllText(file, "{");
                else {
                    tt.Pending = phase == "idle" ? null : new Pending {
                        JobId = Guid.NewGuid().ToString(), ClaimToken = Guid.NewGuid().ToString(), Phase = phase
                    };
                    Util.Save(file, tt);
                }
                using (var tray = new TrayStation(Application.ExecutablePath, false, root,
                    printer => printer == "mock", (data, printer) => { throw new Exception("Unexpected print"); })) {
                    tray.TestIdle(phase != "blocked", phase != "idle");
                }
                Console.WriteLine("CanSwitch OK, TT " + phase);
            }
        } finally {
            Directory.Delete(root, true);
        }
    }
}
