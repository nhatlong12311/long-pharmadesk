# CODEX HANDOFF — PharmaCount, 05/12/2026

Tài liệu này thay thế các ghi chú bàn giao cũ. Trạng thái bằng chứng nằm trong [AUDIT.md](AUDIT.md); hướng dẫn cho người dùng/quản trị nằm trong [OPERATIONS.md](OPERATIONS.md).

## Phạm vi hiện tại

- Repository: `nhatlong12311/long-pharmadesk`.
- Nhánh: `feat/pharmacount-orbit-dashboard`.
- PR: [#39](https://github.com/nhatlong12311/long-pharmadesk/pull/39), đang draft.
- Yêu cầu đang thực hiện: rà soát toàn bộ PharmaCount, tối ưu nhập trên điện thoại, kiểm tra lưu/khôi phục và cộng tác nhiều thiết bị.
- Giữ phạm vi PharmaCount, workflow kiểm thử và allowlist asset trong `web/build.py`; không viết lại các module PharmaDesk khác.
- Fixture committed phải là dữ liệu tổng hợp. Không đưa workbook/danh mục thật của người dùng vào repo.

## Sơ đồ mã nguồn

| File | Trách nhiệm |
|---|---|
| `index.html` | UI và controller; import/export; draft; local/cloud lifecycle; auth và điều phối RPC |
| `theme.css` | Dashboard và chế độ Danh sách/Nhập thuốc trên mobile |
| `dashboard.js` | Tổng hợp tiến độ, nhóm theo sheet, nguồn file, timeline và ưu tiên NXT |
| `storage.js` | Kiểm tra JSON/NXT; local staged commit, Web Locks và bản phục hồi đợt trước |
| `nxt.js` | Nhận diện/đối chiếu báo cáo nhập–xuất–tồn |
| `pack-worker.js` | Đọc danh mục thuốc/quy cách trong Worker |
| `supabase-*.sql` | Schema, RLS, RPC và các migration |
| `tests/supabase.integration.test.cjs` | Chạy migration/RPC thật trên PostgreSQL/WASM qua PGlite |

Build chỉ phát hành `index.html`, `dashboard.js`, `storage.js`, `nxt.js`, `pack-worker.js`, `theme.css`. Không phát hành SQL, tests, docs, package files hay node_modules.

## Các điều kiện dữ liệu phải giữ

### Danh mục và UI

- `excel` là **Tệp danh mục** của **Danh mục kiểm kê**; `packExcel` là **Danh mục thuốc (.xlsx)**.
- Giữ từng dòng/lô nhập; group dùng `sourceSheet`, vị trí dùng `shelf`, thứ tự dùng `sourceSheetIndex`. Không lấy Chẵn/Lẻ làm tồn máy.
- Tiến độ đếm theo dòng có kết quả; 0 là đã kiểm; tồn chưa biết là null. Không cộng đơn vị khác nhau thành tổng dashboard.
- Timeline hiển thị lượt đã lưu, không phải người đang gõ; giới hạn hiển thị không được dùng làm giới hạn Excel lịch sử.
- Danh sách thuốc mở bảng đếm bằng phương thức `showModal()` của `#editor`. Lưu thành công, bấm **Đóng** hoặc nhấn Escape đều đưa người dùng về danh sách đang lọc và khôi phục vị trí cuộn. Khi lưu lỗi hoặc có thay đổi mới trong lúc chờ, bảng vẫn mở.
- Số lượng có thể âm. Giữ text-backed numeric input; mọi lưu phải kiểm số nguyên an toàn.

### Lưu cục bộ và bản nháp

- `inventoryStorage.create()` nhận LocalStorage, Web Locks, storage key và chuỗi lúc đọc ban đầu.
- Commit chụp candidate trước khi chờ lock, so phiên bản với bản thực đang lưu, ghi thành công rồi mới áp dụng vào state. Không bắt lỗi lưu rồi tiếp tục báo thành công.
- Hai tab cùng origin không được ghi đè âm thầm. Trường hợp stale phải yêu cầu người dùng xử lý/tải lại; không tự gộp hai bản danh mục.
- Khi thay đợt cục bộ có dữ liệu hoặc mở cloud, giữ một bản local recovery. Phục hồi phải validate và đi qua cùng đường commit.
- JSON restore phải kiểm số lượng khớp độ dài quy cách, ID không trùng, tổng an toàn, history/NXT đúng cấu trúc.
- Bản nhập chưa xác nhận ở SessionStorage riêng từng tab; khóa phạm vi theo source, đợt, người và thuốc. Giữ expected count version, pack snapshot và operation ID khi cần retry.
- Bản nháp không phải kết quả đã lưu, không tạo history và không tự đẩy lên cloud. Khi khôi phục phải kiểm lại phiên bản/quy cách hiện hành.

### Cloud và nhiều thiết bị

- Nguồn snapshot hiện tại là `pc_inventory_count_snapshot`, gồm tổng các đóng góp và phần gần nhất của người đang kiểm; đọc phân trang 500 dòng.
- Realtime là tín hiệu để refresh; polling là fallback. Không dùng global event ID làm cursor snapshot vì thứ tự commit có thể khác thứ tự ID.
- Một người sửa phần của mình bằng phiên bản đã mở; các người khác nhau cộng đóng góp gần nhất. Khách cùng tên chuẩn hóa trong đợt dùng cùng counter key.
- Gửi mới phải có `p_expected_pack` đúng snapshot người kiểm đã thấy. Không tự remap bản đang gõ khi server đổi quy cách rồi lưu như thể người dùng đã kiểm theo quy cách mới.
- Mở đợt và xuất Excel phải xác nhận pack_revision nhất quán giữa các request; báo cáo chưa chốt không được tính tổng theo quy cách cũ.
- Các request có deadline; timeout nhả điều khiển và không được diễn giải là server chắc chắn chưa ghi. Tạo đợt chỉ giữ pending marker trong tab, chưa phục hồi marker sau reload.
- Retry giữ operation ID và payload gốc. Timeout là kết quả chưa chắc chắn, không phải bằng chứng server chưa commit.
- Lịch sử lưu original quantities/actual/entry pack; pack recalculation của trạng thái hiện tại không được sửa các giá trị gốc dùng cho audit.
- Khi đổi đợt/client/user hoặc đăng xuất, bỏ phản hồi cũ. Truy vấn và thao tác thu hồi quyền phải dùng session ID đã chụp, không đọc global state sau await.
- Chốt đợt chỉ cho owner kể cả khi chưa đủ mọi dòng; khóa parent session phối hợp với save/pack edits. Retry chốt đã hoàn tất phải trả kết quả cũ; không mở lại đợt.
- Snapshot đã lưu trên cloud là nguồn kết quả chung. Không báo đã lưu bằng cách chuyển một cloud write lỗi thành local write.

## Migration bắt buộc cho bản này

Áp dụng `supabase-count-consistency.sql` **sau** `supabase-count-receipt.sql`. Danh sách đầy đủ nằm ở OPERATIONS.md.

Migration mới thêm overload bảy tham số cho `pc_submit_count`; API cũ sáu tham số chỉ chấp nhận retry của operation đã commit. Fresh save thiếu snapshot quy cách phải yêu cầu tải lại ứng dụng. Gửi quy cách cũ trả `pack_conflict`; gửi phiên bản cá nhân cũ trả `conflict`.

Idempotency so với original recorded values/entry pack, không dùng values đã biến đổi do chỉnh quy cách. Migration cũng điều chỉnh policy đọc/khóa để chủ đợt có thể retry xác nhận chốt; trigger vẫn cấm sửa đợt đã chốt.

**Chưa áp dụng migration này lên Supabase thật trong phiên hiện tại.** Plugin/kết nối quản trị Supabase mới được đề xuất, chưa được kết nối. Không suy ra schema production từ các tuyên bố “đã áp dụng” trong tài liệu cũ.

## Kiểm thử và bằng chứng

Từ root repository:

    npm ci --prefix pharmacount
    node --test pharmacount/tests/*.test.cjs
    python3 -m unittest discover -s pharmacount/tests -p 'test_*.py' -v

PGlite được pin chính xác `@electric-sql/pglite 0.6.1`; package.json private, lockfile committed, node_modules ignored. CI chạy npm ci trước Node suite. Auth claims và default grants được mô phỏng; đây không phải kết nối vào Supabase thật.

**218/218 Node cases và 2/2 publish cases đạt.** Browser đã kiểm 360/390px, tablet 768px, desktop, khung thấp 390 × 520, nhập âm/lưu/next, draft qua reload và xung đột hai tab. Không coi khung responsive là thử bàn phím điện thoại thật. Trạng thái CI theo head SHA nằm ở Checks của PR; bằng chứng và giới hạn chi tiết trong AUDIT.md.

## Các gate trước phát hành cloud

1. Khi tiếp tục sửa code, chạy lại phần kiểm thử cần thiết và bảo đảm toàn bộ suite đạt trước khi phát hành.
2. Kiểm tra cùng phiên bản code và migration trên môi trường cloud thử nghiệm; chạy hai tài khoản/hai thiết bị với dữ liệu tổng hợp, gồm workbook hơn 1.000 dòng.
3. Xác minh OTP, guest access, Realtime/polling, thu hồi quyền, lỗi phản hồi và export qua service thật.
4. Kiểm GitHub Actions trên đúng commit cuối; ghi rõ PR/deploy/migration state.

Không tuyên bố đã hoàn thiện vận hành thực tế chỉ từ test Node/PGlite. Hiện chưa có bằng chứng hai tài khoản thật hay migration mới trên service thật.
