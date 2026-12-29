
// Stable release channel for the shared loan + daily ledger station.
// Only the supervisor selects an executable. No URL, path or command comes from a feed.
namespace SoMuonThuocNative {
    internal sealed class StationUpdates {
        internal const int Restart = 42;
        internal const string BootVariable = "TT_STATION_LAUNCHER";
        internal const string Feed = "https://nhatlong12311.github.io/long-pharmadesk/kiem-ke-tt/print-station/";
        internal const string Current = "1.10.0";
        const string Modulus = "jZofZD3H915R4TOzHd5+2Zlcjbvqy+2zik9XQaEhFqKAVRvZS2QTpWsXkKIQ0eNgazm3vky4bKgs7ymrpop7NRnwROdjZruMcK1kUrq7ecyRLRuni4v6BLP5TEyCyn0/bHO43Py7xC38DqfKzBRBtoYJDnWbgBwzr1yR5z61QOOB67ON9d4M/PR2mfJ9rs9BbCopEoPhQJenlLB5lG3YrnIoxILjtZmDCeTJdD6mnP6TZzTaMvLsU0JHWDqFFBYp9oFB2gtMwpbnTbWcH4m3uMNiPktJCNbsIzUzHWUuKbbZA06vy3tmyKKiq16OSb3CWEZ77d4lsKa9dEH7rt5OUsbZDO24gt0Y4FJqUg6DCfk5cqRAYbapwKgSg9oxdjEyoEzgar78GS98jig0+jwivRbNUIO1vs8lvXgqahx5j0IrRLh0WNvNLnF3ViiEUjTITQ8ssr7mKtAnOPJirqAB+VX03regQpqcOpvFbyuXvGE9zVHQX6Z1GC3VVT4/0gKz";
        const int MaxPackage = 4*1024*1024;
        readonly string directory, launcher;
        internal string Launcher { get { return launcher; } }

        public sealed class Release {
            public string version { get; set; }
            public string sha256 { get; set; }
            public string signature { get; set; }
        }
        public sealed class Selection {
            public string Active { get; set; }
            public string Previous { get; set; }
            public string Highest { get; set; }
        }

        internal StationUpdates(string root, string boot) {
            directory = Path.Combine(root, "tt-updates");
            launcher = boot;
        }
        string DisabledPath { get { return Path.Combine(directory,"disabled"); } }
        string SelectionPath { get { return Path.Combine(directory,"selected.json"); } }
        string RequestedPath { get { return Path.Combine(directory,"next.txt"); } }
        internal bool Enabled {
            get { return !File.Exists(DisabledPath); }
            set {
                Directory.CreateDirectory(directory);
                if (value) File.Delete(DisabledPath);
                else File.WriteAllText(DisabledPath, "off");
            }
        }

        static Version Parse(string value) {
            Version v;
            if (value==null || value.Length>26 || !Version.TryParse(value,out v) ||
                v.Build<0 || v.Revision!=-1 || v.ToString(3)!=value ||
                v.Major>65534 || v.Minor>65534 || v.Build>65534)
                throw new InvalidDataException("Phiên bản không hợp lệ.");
            return v;
        }
        static string FileName(string version) {
            return "TramInNgam-" + Parse(version).ToString(3) + ".exe";
        }
        string ProgramPath(string version) { return Path.Combine(directory,FileName(version)); }
        static string Hash(byte[] data) {
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(data)).Replace("-","").ToLowerInvariant();
        }
        internal static Release Verify(byte[] bytes) {
            if (bytes==null || bytes.Length>8192) throw new InvalidDataException();
            var release = new JavaScriptSerializer().Deserialize<Release>(Encoding.UTF8.GetString(bytes));
            if (release==null || !Util.IsToken(release.sha256) || release.sha256.Length!=64 ||
                String.IsNullOrEmpty(release.signature)) throw new InvalidDataException();
            Parse(release.version);
            byte[] signed = Encoding.ASCII.GetBytes("TT-PRINT/STABLE/1\n"+release.version+"\n"+release.sha256+"\n");
            using (var rsa = new RSACryptoServiceProvider(new CspParameters(24))) {
                rsa.PersistKeyInCsp = false;
                rsa.ImportParameters(new RSAParameters { Modulus=Convert.FromBase64String(Modulus), Exponent=new byte[]{1,0,1} });
                if (!rsa.VerifyData(signed,"SHA256",Convert.FromBase64String(release.signature)))
                    throw new InvalidDataException("Chữ ký bản cập nhật không hợp lệ.");
            }
            return release;
        }

        // A separate, anonymous request. Never send any station credentials to Pages.
        internal static byte[] Fetch(string name,int limit) {
            var request=(HttpWebRequest)WebRequest.Create(Feed+name);
            request.AllowAutoRedirect=false;
            request.Timeout=15000;
            request.ReadWriteTimeout=10000;
            request.CachePolicy=new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
            using (var deadline=new System.Threading.Timer(_=>request.Abort(),null,45000,Timeout.Infinite))
            using (var response=(HttpWebResponse)request.GetResponse()) {
                if (response.StatusCode!=HttpStatusCode.OK || response.ContentLength>limit)
                    throw new InvalidDataException();
                using (var stream=response.GetResponseStream())
                using (var buffer=new MemoryStream()) {
                    byte[] chunk=new byte[16384];
                    int n;
                    while ((n=stream.Read(chunk,0,chunk.Length))>0) {
                        if (buffer.Length+n>limit) throw new InvalidDataException();
                        buffer.Write(chunk,0,n);
                    }
                    return buffer.ToArray();
                }
            }
        }
        static void Put(string path,byte[] bytes) {
            string temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
            try {
                using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                    f.Write(bytes,0,bytes.Length);
                    f.Flush(true);
                }
                if(File.Exists(path))File.Replace(temp,path,null);
                else File.Move(temp,path);
            } finally { if(File.Exists(temp))File.Delete(temp); }
        }
        internal Selection ReadSelection() {
            var state=File.Exists(SelectionPath)?new JavaScriptSerializer().Deserialize<Selection>(File.ReadAllText(SelectionPath)):new Selection();
            if (state.Active!=null)Parse(state.Active);
            if (state.Previous!=null)Parse(state.Previous);
            if (state.Highest!=null)Parse(state.Highest);
            return state;
        }
        static bool Newer(string candidate,Selection state) {
            var v=Parse(candidate);
            return v>Parse(Current) && (state.Highest==null || v>Parse(state.Highest))
                && (state.Active==null || v>Parse(state.Active));
        }
        internal string Stage(Func<string,int,byte[]> fetch) {
            if (!Enabled)return null;
            byte[] manifest=fetch("stable.json",8192);
            var release=Verify(manifest);
            var state=ReadSelection();
            if (!Newer(release.version,state))return null;
            byte[] data=fetch(FileName(release.version),MaxPackage);
            if (data.Length==0 || data.Length>MaxPackage || Hash(data)!=release.sha256)
                throw new InvalidDataException("Gói không khớp bản phát hành.");
            Directory.CreateDirectory(directory);
            string path=ProgramPath(release.version);
            Put(path,data);
            Put(path+".json",manifest);
            VerifyLocal(release.version);
            return release.version;
        }
        string VerifyLocal(string version) {
            string path=ProgramPath(version);
            if(new FileInfo(path).Length>MaxPackage || new FileInfo(path+".json").Length>8192)
                throw new InvalidDataException();
            var release=Verify(File.ReadAllBytes(path+".json"));
            if (release.version!=version || Hash(File.ReadAllBytes(path))!=release.sha256 ||
                System.Reflection.AssemblyName.GetAssemblyName(path).Version.ToString(3)!=version)
                throw new InvalidDataException("Không xác nhận được tệp trạm in.");
            return path;
        }
        internal void RequestSwitch(string version) {
            if (!Enabled || !Newer(version,ReadSelection()))throw new InvalidOperationException();
            VerifyLocal(version);
            Put(RequestedPath,Encoding.ASCII.GetBytes(version));
        }
        // This runs only after the old worker exited with the explicit restart code.
        internal void Activate(Selection state) {
            if(!Enabled)return;
            string version=File.ReadAllText(RequestedPath);
            if(!Newer(version,state))throw new InvalidDataException();
            VerifyLocal(version);
            var next=new Selection{Highest=version,Previous=state.Active,Active=version};
            Util.Save(SelectionPath,next);
            state.Highest=next.Highest; state.Previous=next.Previous; state.Active=version;
        }
        internal string Selected(Selection state) {
            return state.Active==null || Parse(state.Active)<=Parse(Current)
                ? launcher : VerifyLocal(state.Active);
        }
        internal void Rollback(Selection state) {
            // Never keep retrying the same bad release. The next fix needs a higher version.
            state.Active=state.Previous;
            state.Previous=null;
            Util.Save(SelectionPath,state);
        }
    }
}
