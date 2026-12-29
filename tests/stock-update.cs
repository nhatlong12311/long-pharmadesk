// Compile with the packaged source and /main:StockUpdate. Also test a temporary
// copy with StationUpdates.Current set below the release. Never launch a printer.
using System;
using System.IO;
using System.Text;
using System.Net;
using SoMuonThuocNative;

internal static class StockUpdate {
    static void Require(bool value, string name) {
        if (!value) throw new Exception(name);
    }
    static void Reject(Action action, string name) {
        try { action(); }
        catch (InvalidDataException) { return; }
        throw new Exception("Accepted " + name);
    }
    static void Main(string[] args) {
        var root = Path.Combine(Path.GetTempPath(), "tt-update-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try { Run(root, args[0]); }
        finally { Directory.Delete(root, true); }
    }
    static void Run(string root, string feed) {
        const string launcher = "manual-install.exe";
        var updates = new StationUpdates(root, launcher);
        var manifest = File.ReadAllBytes(Path.Combine(feed,"stable.json"));
        var release = StationUpdates.Verify(manifest);
        string version = release.version;
        string binary = "TramInNgam-" + version + ".exe";
        int requests = 0;
        Func<string,int,byte[]> fetch = (name,limit) => {
            ++requests;
            Require(name == "stable.json" || name == binary, "Unexpected fetch path");
            byte[] data = File.ReadAllBytes(Path.Combine(feed, name));
            Require(data.Length <= limit, "Response size");
            return data;
        };
        string original = Encoding.UTF8.GetString(manifest);
        Reject(() => StationUpdates.Verify(Encoding.UTF8.GetBytes(original.Replace(version, "99.1.0"))), "changed version");
        Reject(() => StationUpdates.Verify(Encoding.UTF8.GetBytes(original.Replace(version, "../file"))), "bad version");
        Reject(() => StationUpdates.Verify(new byte[8193]), "oversize manifest");
        byte[] sig = Convert.FromBase64String(release.signature);
        sig[0] ^= 1;
        Reject(() => StationUpdates.Verify(Encoding.UTF8.GetBytes(original.Replace(release.signature, Convert.ToBase64String(sig)))), "bad signature");

        updates.Enabled = false;
        Require(updates.Stage(fetch) == null && requests == 0, "Disabled station contacted feed");
        updates.Enabled = true;
        try {
            updates.Stage((name,limit) => { throw new WebException("offline"); });
            throw new Exception("Missing download error");
        } catch (WebException) {}
        Require(updates.Selected(updates.ReadSelection()) == launcher, "Offline fallback");
        if (new Version(StationUpdates.Current) >= new Version(version)) {
            Require(updates.Stage(fetch) == null && requests == 1, "Unneeded download");
            Console.WriteLine("PASS signature, invalid release, disabled, offline and up-to-date");
            return;
        }

        Reject(() => updates.Stage((name,limit) => {
            var bytes = fetch(name,limit);
            if (name == binary) bytes[0] ^= 1;
            return bytes;
        }), "damaged package");
        Require(updates.Stage(fetch) == version, "Stage failed");
        var state = updates.ReadSelection();
        Require(updates.Selected(state) == launcher, "Premature switch");
        updates.RequestSwitch(version);
        var path = Path.Combine(root,"tt-updates",binary);
        File.WriteAllText(path,"incomplete");
        Reject(() => updates.Activate(state), "post-download change");
        Require(updates.Selected(updates.ReadSelection()) == launcher, "Changed despite verification failure");
        Require(updates.Stage(fetch) == version, "Retry failed");
        updates.RequestSwitch(version);
        updates.Activate(state);
        var restarted = new StationUpdates(root, launcher);
        var active = restarted.ReadSelection();
        Require(restarted.Selected(active) == path, "Verified build not selected after restart");
        int before = requests;
        Require(restarted.Stage(fetch) == null && requests == before+1, "Repeated download");
        File.AppendAllText(path,"unexpected change");
        Reject(() => restarted.Selected(active), "damaged file on restart");
        restarted.Rollback(active);
        Require(restarted.Selected(restarted.ReadSelection()) == launcher, "Rollback failed");
        Require(restarted.Stage(fetch) == null, "Retry after rollback");
        Console.WriteLine("PASS staged V" + version + ", retry, activation, revalidation, rollback and suppression");
    }
}
