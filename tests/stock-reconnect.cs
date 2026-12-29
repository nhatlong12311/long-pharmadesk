// Compile with the distributed TramInNgam.cs and /main:StockReconnect.
// WinForms display required. All RPCs and printers are local fakes. Advance
// the next due time directly so retries do not depend on sleeping for seconds.
using System;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using SoMuonThuocNative;
using D = System.Collections.Generic.Dictionary<string,object>;

namespace SoMuonThuocNative {
    internal sealed class ReconnectFixture {
        internal bool available;
        internal string issue = "", mode = "idle";
        internal int polls, claims, prints, acks, checks, unexpected;
        readonly string id = Guid.NewGuid().ToString();
        string token, claim;

        internal D Rpc(string action, string key, object payload) {
            if (action == "inventoryConnect") {
                token = key;
                return new D {{"paired", true}};
            }
            if (key != token) unexpected++;
            var job = new D {{"id", id}, {"day", "2026-12-29"}};
            if (action == "inventoryPoll") {
                polls++;
                if (mode == "offline") throw new ApiFailure(503);
                if (mode == "rate") throw new ApiFailure(429);
                if (mode == "temporary" || mode == "station") return new D {{"error", mode}};
                return new D {{"job", mode == "job" ? job : null}};
            }
            var args = Util.Obj(Util.Json.DeserializeObject(Util.Json.Serialize(payload)));
            if (claim == null) claim = Util.Text(args,"claimToken");
            if (Util.Text(args,"jobId") != id || !Util.IsGuid(claim) ||
                Util.Text(args,"claimToken") != claim) unexpected++;
            if (action == "inventoryClaim") {
                if (++claims == 1) throw new ApiFailure(503);
                return new D {{"job", job}};
            }
            if (action == "inventoryAck") {
                if (++acks == 1) throw new IOException("lost ACK");
                return new D {{"id", id}, {"state", "sent"}};
            }
            unexpected++;
            throw new Exception(action);
        }
        internal InventoryQueue Open(string folder) {
            return new InventoryQueue(folder,Rpc,(job,printer) => {
                if (printer != "mock" || Util.Text(job,"id") != id) unexpected++;
                prints++;
            });
        }
    }

    internal sealed partial class TrayStation {
        static void VerifyReconnect(bool pass, string name) {
            if (!pass) throw new Exception(name);
        }
        void InjectInventory(InventoryQueue queue) {
            typeof(TrayStation).GetField("inventory",BindingFlags.Instance | BindingFlags.NonPublic)
                .SetValue(this,queue);
        }
        void StepReconnect(int delay = -1) {
            if (delay >= 0) nextInventory = DateTime.MinValue;
            var start = DateTime.UtcNow;
            Tick();
            for (int n = 0; busy && n < 1000; n++) {
                Application.DoEvents();
                Thread.Sleep(5);
            }
            VerifyReconnect(!busy && !locked, "tick completed without a fatal error");
            if (delay >= 0) VerifyReconnect(nextInventory >= start.AddSeconds(delay) &&
                nextInventory <= DateTime.UtcNow.AddSeconds(delay), "TT retry interval " + delay);
        }
        internal void TestReconnect(ReconnectFixture f) {
            timer.Stop();
            autoUpdate.Checked = false;
            InjectInventory(f.Open(root));
            inventory.Connect("mock");
            nextInventory = DateTime.MaxValue;
            next = DateTime.MinValue;
            StepReconnect();
            VerifyReconnect(offline && next > DateTime.UtcNow && settings.Enabled &&
                Util.Load<Settings>(configFile).Enabled, "missing printer must not pause both queues");
            next = DateTime.MaxValue;
            StepReconnect(3);
            f.available = true;
            f.issue = "kẹt giấy";
            StepReconnect(6);
            VerifyReconnect(inventoryStatus.Text.Contains(f.issue) && f.polls == 0, "no claims while offline");
            f.issue = "";
            f.mode = "offline";
            StepReconnect(12);
            StepReconnect();
            VerifyReconnect(f.polls == 1, "no retry before due");
            f.mode = "temporary";
            StepReconnect(20);
            StepReconnect(20);
            f.mode = "rate";
            StepReconnect(60);
            VerifyReconnect(inventory.Paired && inventoryOffline && f.polls == 4, "retryable failures");
            f.mode = "idle";
            StepReconnect(8);
            VerifyReconnect(!inventoryOffline && f.polls == 5, "recovered without re-pairing");
            Console.WriteLine("PASS printer, transient RPC, bounded retry and recovery");

            f.mode = "job";
            StepReconnect(3);
            VerifyReconnect(inventory.PendingReview && f.claims == 1 && f.prints == 0, "lost claim");
            StepReconnect(6);
            VerifyReconnect(f.claims == 2 && f.prints == 1 && f.acks == 1 &&
                Util.Load<InventoryState>(Path.Combine(root,"inventory.json")).Pending.Phase == "spooled",
                "lost ACK after spooling");
            InjectInventory(f.Open(root));
            Pause();
            nextInventory = DateTime.MinValue;
            StepReconnect();
            VerifyReconnect(!Util.Load<Settings>(configFile).Enabled && f.acks == 1 &&
                inventory.PendingReview, "manual pause keeps pending confirmation");
            nextInventory = DateTime.MaxValue;
            Resume();
            next = DateTime.MaxValue;
            int checks = f.checks;
            f.available = false;
            StepReconnect();
            VerifyReconnect(f.checks == checks && f.acks == 2 && f.prints == 1 && f.polls == 6 &&
                !inventory.PendingReview && !inventoryOffline, "ACK only despite unavailable printer");
            Console.WriteLine("PASS lost claim, lost ACK, restart, pause, resume and no duplicate");

            f.mode = "idle";
            f.available = true;
            pending = new Pending {JobId=Guid.NewGuid().ToString(),ClaimToken=Guid.NewGuid().ToString(),Phase="spooled"};
            Util.Save(pendingFile,pending);
            offline = false;
            nextInventory = DateTime.MinValue;
            StepReconnect();
            VerifyReconnect(f.polls == 6, "loan priority");
            offline = true;
            VerifyReconnect(!InventoryDue(next), "due loan ACK wins");
            StepReconnect(8);
            VerifyReconnect(f.polls == 7 && pending.Phase == "spooled" &&
                Util.Load<Pending>(pendingFile).ClaimToken == pending.ClaimToken, "idle during loan ACK backoff");
            nextInventory = DateTime.MinValue;
            pending.Phase = "printing";
            StepReconnect();
            pending.Phase = "spooled";
            authBlocked = true;
            StepReconnect();
            authBlocked = false;
            VerifyReconnect(f.polls == 7, "no polling while printing or blocked");
            f.mode = "station";
            StepReconnect();
            VerifyReconnect(inventory.Blocked && !inventory.Paired && f.polls == 8, "revoked pairing");
            Resume();
            next = DateTime.MaxValue;
            StepReconnect();
            VerifyReconnect(f.polls == 8 && f.prints == 1 && f.unexpected == 0, "no bypass or replay");
            Console.WriteLine("PASS loan priority, isolated retries and revoked pairing");
        }
        internal void StopReconnectTest() { Quit(); }
    }
}

public static class StockReconnect {
    [STAThread]
    public static void Main() {
        string folder = Path.Combine(Path.GetTempPath(),"tt-reconnect-" + Guid.NewGuid());
        Directory.CreateDirectory(folder);
        try {
            var f = new ReconnectFixture();
            Util.Save(Path.Combine(folder,"settings.json"),new Settings {Tested=true,Enabled=true,Printer="mock"});
            using (var tray = new TrayStation(Application.ExecutablePath,false,folder,
                p => { f.checks++; return p == "mock" && f.available; },
                (job,p) => { f.unexpected++; }, p => f.issue)) {
                try { tray.TestReconnect(f); }
                finally { tray.StopReconnectTest(); }
            }
        } finally { Directory.Delete(folder,true); }
    }
}
