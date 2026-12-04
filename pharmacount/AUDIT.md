# Rà soát PharmaCount — 05/12/2026

Phạm vi: mã PharmaCount trên `feat/pharmacount-orbit-dashboard`, [PR #39](https://github.com/nhatlong12311/long-pharmadesk/pull/39); giao diện kiểm thuốc trên điện thoại, lưu cục bộ, bản nháp, đồng bộ/quyền nhiều thiết bị, SQL và artifact triển khai.

## Vấn đề được xử lý trong bản sửa

| Nhóm | Vấn đề cụ thể | Thay đổi |
|---|---|---|
| Quy cách và đồng thời | Thiết bị còn bản nhập theo hệ số cũ có thể gửi số dưới quy cách mới | Lưu snapshot quy cách của draft; RPC kiểm `p_expected_pack`, trả xung đột khi khác |
| Báo cáo Excel | Quy cách đổi giữa các lượt đọc có thể làm báo cáo dùng tổng/quy cách khác phiên bản | Chụp danh mục; kiểm pack_revision và closed_at trước/sau tải; cộng actual đã được máy chủ xác nhận |
| Chuyển đợt | Kết quả tạo/mở đợt hoặc xác thực đến muộn có thể đổi màn hình đang làm | Chụp ngữ cảnh, bỏ kết quả cũ, kiểm lại quy cách trước khi mở đợt; mã đợt tạo đến muộn chỉ dùng để mở lại |
| Mạng chậm | Một số request có thể giữ nút/khóa nhập vô hạn | Giới hạn chờ, nhả điều khiển, báo kết quả chưa xác nhận; không tự gửi lại mutation |
| Gửi lại sau thay đổi | Retry có thể so với values đã được quy đổi lại sau chỉnh pack | So operation với original recorded values và entry pack; giữ một lượt khi retry |
| Chốt đợt | Gửi lại thao tác chốt đã hoàn tất có thể bị policy từ chối | Cho owner đọc/khóa đợt đã chốt để nhận lại xác nhận; trigger vẫn khóa sửa |
| Quyền thành viên | Phản hồi đợt A đến sau khi đã mở B; nút cũ có thể dùng email A với session B | Chụp run/client/account/session, serial cho list, kiểm trước/sau await; xóa theo session đã chụp |
| Cục bộ | Ghi lỗi hoặc tab cũ có thể khiến UI và bản lưu khác nhau | Staged commit với Web Locks, kiểm stale và chỉ áp dụng sau khi ghi thành công |
| Phục hồi | Thay đợt/chuyển cloud cần giữ lại đợt local đang có | Một bản local recovery và JSON backup/restore có kiểm tra history/NXT |
| Bản đang nhập | Reload/đổi màn có thể mất phần chưa xác nhận | Draft SessionStorage theo tab/phạm vi, đề nghị khôi phục và kiểm xung đột; chưa được tính vào kết quả |
| Điện thoại | Finder và editor xếp nối dài, bàn phím chữ cho số lượng, khó quay lại/nhập tiếp | Hai chế độ list/editor, numeric input + nút dấu, hành động lưu lớn, trạng thái đích lưu rõ |

Đã tích hợp và kiểm thử toàn bộ mã sửa trong lượt rà soát này. Dữ liệu thử trong repository và ảnh kiểm tra là dữ liệu tổng hợp; không đưa danh mục thật của người dùng lên GitHub.

## Bằng chứng hiện có

| Kiểm tra | Kết quả đã ghi nhận | Giới hạn |
|---|---|---|
| [SQL integration](tests/supabase.integration.test.cjs) | **8/8 đạt**, chạy migration/RPC thật trên PostgreSQL/WASM bằng PGlite 0.6.1 | Auth claims/default grants mô phỏng, một connection; không chứng minh scheduling/deadlock hai kết nối, OTP, network hoặc cấu hình service thật |
| [Access lifecycle](tests/access-lifecycle.test.cjs) | **18/18 đạt** với phản hồi trì hoãn/đảo thứ tự | Node VM dùng controller thật, DOM và API boundary giả lập |
| [Publish allowlist](tests/test_publish.py) | **2/2 đạt**, gồm storage.js và loại SQL/tests/dependency khỏi artifact | Không xác nhận bản đã được triển khai lên host |
| Toàn bộ Node regression sau tích hợp | **218/218 đạt**, không fail/cancel/skip | Gồm SQL, storage/import, draft/mobile, quyền, chuyển đợt, timeout, Excel và dashboard; DOM/API boundary giả lập trong các test controller |
| Browser mobile/tablet/desktop | **Đạt các ca đã thử** ở khung 360px, 390px, 768px và desktop; không tràn ngang | Trình duyệt desktop với khung responsive; chưa phải kiểm bàn phím hệ điều hành trên điện thoại thật |
| Hai tab cục bộ trong trình duyệt | **Đạt**: tab B lưu 342, tab A cũ bị chặn ghi đè, giữ bản nhập 27; reload B vẫn 342 | Cùng origin/browser, không phải hai máy cloud |
| Parse JavaScript, ID/ARIA và diff | **Đạt**: không lỗi cú pháp, không ID trùng/tham chiếu tĩnh thiếu, diff sạch | Kiểm tĩnh không thay thế thử thao tác |
| GitHub Actions | Đối chiếu mục **Checks** của [PR #39](https://github.com/nhatlong12311/long-pharmadesk/pull/39) theo đúng head SHA | Kết quả kiểm cục bộ ở trên không tự xác nhận workflow/deployment trên GitHub |
| Hai tài khoản/hai thiết bị Supabase thật | **Chưa thực hiện trong lượt này** | Cần quyền truy cập môi trường thử nghiệm và tài khoản thực |
| Migration mới trên service thật | **Chưa áp dụng** | Kết nối quản trị Supabase chưa được kết nối |

SQL integration bao phủ đóng góp nhiều người, phiên bản cá nhân cũ, quy cách cũ, retry sau đổi quy cách/chốt, quyền thành viên/khách, lịch sử phân trang với bigint cursor, số 0/số âm và rollback khi vượt giới hạn số.

## Phụ thuộc triển khai

**`supabase-count-consistency.sql` phải được áp dụng sau `supabase-count-receipt.sql` trước khi frontend mới lưu cloud.** Sau đó tải lại các tab cũ. Không có thao tác migration live hoặc triển khai production trong bản ghi rà soát này.

Cục bộ chỉ có hiệu lực trong trình duyệt hiện tại. Các máy độc lập phải dùng cùng một đợt đám mây để cộng tác. Bản nháp SessionStorage không phải số đếm đã lưu và không phải offline queue.

Browser đã thử danh sách → nhập → quay lại danh sách → lưu → thuốc tiếp; 2 hộp × 10 − 3 viên = 17; khôi phục đúng thuốc, ghi chú và số 341 sau reload; xung đột hai tab; khung thấp 390 × 520 giữ được ô nhập và nút lưu. Không phát hiện lỗi console của ứng dụng trong các thao tác này.

Khi tạo đợt cloud bị timeout, ứng dụng không tự gửi lần tạo mới và giữ marker trong tab để nhận mã đến muộn. Marker này chưa tồn tại qua reload; cần giữ tab mở/kiểm tra đợt đã tạo trước khi tạo lại. Các lượt **lưu số đếm** dùng operation ID có thể khôi phục cùng bản nháp.

Kết quả hiện có xác nhận các trường hợp được liệt kê; chưa đủ để tuyên bố vận hành hoàn chỉnh trên Supabase thật.

Hướng dẫn thao tác và thứ tự migration đầy đủ: [OPERATIONS.md](OPERATIONS.md).
