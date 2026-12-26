
namespace SoMuonThuocNative {
    internal sealed partial class TrayStation {
        StationUpdates updates;
        ToolStripMenuItem updateState,checkUpdate,autoUpdate;
        bool checking;
        string staged;
        DateTime nextCheck=DateTime.UtcNow.AddMinutes(1);
        internal static bool RestartRequested;
        void InitUpdates(ContextMenuStrip menu) {
            var boot=Environment.GetEnvironmentVariable(StationUpdates.BootVariable);
            updates=new StationUpdates(root,String.IsNullOrEmpty(boot)?executable:boot);
            updateState=new ToolStripMenuItem("Trạm in V"+StationUpdates.Current){Enabled=false};
            autoUpdate=new ToolStripMenuItem("Tự cập nhật khi trạm rảnh"){Checked=updates.Enabled};
            checkUpdate=new ToolStripMenuItem("Kiểm tra cập nhật");
            checkUpdate.Enabled=autoUpdate.Checked;
            autoUpdate.Click+=(s,e)=>{
                try {
                    updates.Enabled=!autoUpdate.Checked;
                    autoUpdate.Checked=updates.Enabled;
                    checkUpdate.Enabled=autoUpdate.Checked && !checking;
                    if(!autoUpdate.Checked)staged=null;
                    nextCheck=DateTime.UtcNow;
                    updateState.Text="Trạm V"+StationUpdates.Current+(autoUpdate.Checked?" · Tự cập nhật":" · Đã tắt tự cập nhật");
                } catch(Exception ex){UpdateError(ex);}
            };
            checkUpdate.Click+=(s,e)=>CheckUpdates();
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(updateState);
            menu.Items.Add(autoUpdate);
            menu.Items.Add(checkUpdate);
            menu.Items.Add(new ToolStripSeparator());
        }
        void UpdateError(Exception ex) {
            nextCheck=DateTime.UtcNow.AddMinutes(30);
            updateState.Text="V"+StationUpdates.Current+" · Chưa cập nhật được";
            Log("Chưa cập nhật được ("+ex.GetType().Name+"). Giữ nguyên trạm in.");
        }
        async void CheckUpdates() {
            if(checking || closing || staged!=null || !autoUpdate.Checked)return;
            checking=true;
            checkUpdate.Enabled=false;
            updateState.Text="Đang kiểm tra bản cập nhật…";
            try {
                var candidate=await Task.Run(()=>updates.Stage(StationUpdates.Fetch));
                if(closing || !autoUpdate.Checked)return;
                nextCheck=DateTime.UtcNow.AddHours(6);
                staged=candidate;
                updateState.Text=candidate==null ? "V"+StationUpdates.Current+" · Không có bản mới"
                    : "V"+candidate+" · Chờ hai sổ in xong";
                if(candidate!=null)Log("Đã kiểm tra gói V"+candidate+". Chờ trạm rảnh.");
            } catch(Exception ex) {
                if(!closing && autoUpdate.Checked)UpdateError(ex);
            } finally {
                checking=false;
                if(!closing)checkUpdate.Enabled=autoUpdate.Checked && staged==null;
            }
        }
        internal bool CanSwitch() {
            return !busy && !closing && !locked && !authBlocked && setup==null &&
                transferFile==null && settings!=null && settings.Tested &&
                pending==null && !File.Exists(pendingFile) && !inventory.PendingReview &&
                !icon.ContextMenuStrip.Visible &&
                Application.OpenForms.Count==0;
        }
        // Only called synchronously on the worker UI thread between two print cycles.
        bool UpdateTick() {
            if(!autoUpdate.Checked || closing)return false;
            if(staged==null){
                if(DateTime.UtcNow>=nextCheck)CheckUpdates();
                return false;
            }
            if(!CanSwitch())return false;
            try {
                updates.RequestSwitch(staged);
                Log("Khởi động bản V"+staged+" khi hai sổ đã rảnh.");
            } catch(Exception ex){
                staged=null;
                checkUpdate.Enabled=true;
                UpdateError(ex);
                return false;
            }
            RestartRequested=true;
            Quit();
            return true;
        }
    }
}
