# PharmaCount — vận hành và kết nối nhiều máy

Cập nhật ngày 05/12/2026 cho nhánh `feat/pharmacount-orbit-dashboard`, [PR #39](https://github.com/nhatlong12311/long-pharmadesk/pull/39). Kết quả kiểm tra và phần chưa xác nhận nằm trong [AUDIT.md](AUDIT.md).

## Bản web và dữ liệu

Đường dẫn triển khai mục tiêu trên GitHub Pages là `https://nhatlong12311.github.io/long-pharmadesk/pharmacount/`; trên Vercel là `/pharmacount/` dưới domain của PharmaDesk. Việc có mã trong PR không có nghĩa bản đó đã được merge hoặc triển khai.

Website chỉ chứa giao diện và publishable key. Dữ liệu đợt chung do Supabase Auth/RLS kiểm quyền. Không đưa secret/service-role key vào frontend.

`web/build.py` phát hành `index.html`, `calculator.js`, `catalog.js`, `catalog-data.js`, `groups.js`, `dashboard.js`, `storage.js`, `nxt.js`, `pack-worker.js`, `theme.css`. SQL, fixture và dependency kiểm thử không được xuất bản cùng website.

## Cập nhật Supabase và frontend theo đúng thứ tự

Migration mới **`supabase-count-consistency.sql`** thêm kiểm tra quy cách của bản nhập, giữ idempotency khi gửi lại thao tác cũ và sửa việc gửi lại yêu cầu chốt đã hoàn tất. Migration này cần có trước khi frontend mới lưu đợt chung.

Với database mới, áp dụng các tệp sau theo thứ tự:

1. `supabase.sql`
2. `supabase-count-rpc.sql`
3. `supabase-latest-counts.sql`
4. `supabase-team-permissions.sql`
5. `supabase-finalization.sql`
6. `supabase-finalization-item-guard.sql`
7. `supabase-rpc-permissions.sql`
8. `supabase-guest-links.sql`
9. `supabase-per-person-counts.sql`
10. `supabase-signed-counts.sql`
11. `supabase-live-pack.sql`
12. `supabase-blister.sql`
13. `supabase-infer-blisters.sql`
14. `supabase-session-pack.sql`
15. `supabase-count-history.sql`
16. `supabase-count-receipt.sql`
17. `supabase-count-consistency.sql`
18. `supabase-list-runs.sql`
19. `supabase-count-stock.sql`
20. `supabase-group-plans.sql`
21. `supabase-previous-report.sql`
22. `supabase-team-snapshot.sql`

Tệp 22 thêm phiên bản năm tham số của `pc_inventory_count_snapshot` để trả tên hiển thị và số mới nhất của từng người cho thành viên và khách còn quyền. Không đổi quyền đọc bảng lịch sử. Chỉ áp dụng khi chủ dự án phê duyệt. Nếu máy chủ thiếu hàm này, máy khách dùng lại bản bốn tham số và báo thiếu chi tiết. Sau khi áp dụng, tải lại trang để nhận chi tiết.

Tệp 21 bổ sung `previous_report` và `previous_revision` trên `inventory_sessions`. Các đợt hiện có khởi đầu với hai trường trống. Chỉ chủ đợt còn mở được thay đổi báo cáo. Thành viên và khách có quyền xem đợt nhận dữ liệu qua cùng chính sách RLS. Mỗi lần nhập, thay hoặc gỡ báo cáo đều đổi phiên bản để điện thoại chỉ tải lại khi cần. Giới hạn dữ liệu đã trích là 5 MiB theo văn bản JSONB. Hàm `pc_create_session_with_previous` tạo đợt kèm báo cáo trong cùng giao dịch.

Nếu máy chủ đã cài bản phân nhóm cũ, chạy lại tệp 20 để nhận cả cấu hình 5 nhóm cũ và 11 nhóm mới. Ứng dụng đọc được cấu hình tài khoản cũ. Khi người dùng sửa nhóm, ứng dụng lưu cấu hình theo các nhóm nhỏ và giữ các mã đã gán riêng.

Phân nhóm cá nhân dùng `pc_read_group_plan` và `pc_save_group_plan`. Mỗi tài khoản email đã xác thực có một dòng riêng và chỉ lưu tên nhóm, các nhóm đã xóa, mã dược cùng nhóm được chọn. Quyền đọc phụ thuộc vào chủ tài khoản. Ghi theo phiên bản giúp phát hiện hai thiết bị sửa cùng lúc. Khách không có quyền đọc hoặc ghi. Danh mục của đợt chung đã tạo được giữ nguyên.

Khi máy chủ chưa có hàm đọc (PGRST202), ứng dụng đồng bộ cấu hình nhỏ qua trường `pharmacount_groups_v1` của hồ sơ đăng nhập. Ứng dụng giới hạn dữ liệu đã mã hóa theo định dạng lưu trữ ở 2.600 byte vì thông tin này có thể đi cùng mã truy cập. Chỉ dùng cho phân nhóm, không điền thông tin người bệnh vào tên nhóm. Chế độ này kiểm tra thay đổi trước và sau khi ghi, nhưng hai lần ghi đồng thời vẫn có thể trùng nhau. Khi vượt giới hạn, ứng dụng giữ bản chờ trên máy và báo lỗi. Áp dụng migration 20 để dùng bảng riêng. Lần đồng bộ kế tiếp tự chuyển cấu hình hiện có sang bảng nếu tài khoản chưa có dòng dữ liệu.

Hàm `pc_list_inventory_runs` trả số dòng đã kiểm và tổng số dòng cho từng đợt người đăng nhập được xem. Nếu máy chủ chưa có hàm, ứng dụng đọc tên và thời điểm tạo đợt từ `inventory_sessions` theo quyền truy cập hiện có. Khi đó danh sách vẫn mở được đợt và sẽ không hiện tiến độ.

Với database đã có, đối chiếu các bản đã áp dụng và chỉ chạy phần còn thiếu. Giữ schema `pharmacount_private` ngoài danh sách Data API công bố. Không chạy lại toàn bộ migration như một thao tác reset database.

Sau khi migration hoàn tất, triển khai frontend tương ứng rồi tải lại các tab đang kiểm. API lưu mới gửi cả snapshot quy cách. Tab cũ thiếu snapshot bị yêu cầu tải lại khi tạo lượt mới; gửi lại operation ID đã được chấp nhận vẫn có thể nhận xác nhận cũ. Không bỏ kiểm tra này bằng cách dùng lại API cũ.

Trên máy chủ, kiểm tra cột `inventory_sessions.count_stock` và quyền cập nhật của chủ đợt. Giá trị `NULL` giữ chế độ ẩn, mảng rỗng bật đối chiếu bằng tồn máy của danh mục. Mảng có dữ liệu lưu mã dòng và số tồn cuối đã ghép từ báo cáo tồn kho.

## Cấu hình đăng nhập

Trong dự án Supabase đang được cấu hình trên trang, kiểm tra:

- Site URL/Redirect URLs khớp chính xác địa chỉ web HTTPS đang dùng.
- Email OTP/magic link gửi và mở được trên tài khoản thử nghiệm.
- Bật Anonymous Sign-Ins nếu sử dụng link khách nhập tên.
- Quyền tạo tài khoản Auth và quyền tham gia một đợt kiểm kê là hai bước riêng: thành viên vẫn cần được mời vào đúng đợt.
- Realtime cho `inventory_counts` có thể dùng để báo thay đổi. Nếu websocket không hoạt động, ứng dụng vẫn định kỳ đọc snapshot qua RPC khi có mạng.

## Quy trình cho chủ đợt

Để cập nhật báo cáo của **đợt đang kiểm**, mở **Đối chiếu**, chọn `TON KHO MAU.xlsx` của cùng kho rồi bấm **Nhập tồn kho**. Ứng dụng đối chiếu theo tên thuốc và các mã dược tương ứng, giữ nguyên danh mục và số đếm đã lưu.

Để tạo **đợt mới** với danh sách gộp theo tên, hàm lượng và đơn vị tính, sao lưu JSON trước nếu cần giữ đợt cục bộ cũ. **Nhập danh mục** thay danh sách và xóa số đếm cũ trên thiết bị.

1. Vào **Danh mục kiểm kê → Tệp danh mục**, chọn `TON KHO MAU.xlsx` rồi bấm **Nhập danh mục**. Kiểm tra số dòng sau khi gộp, mã dược đại diện và tồn cuối trong phần xem trước. Ứng dụng tự dùng tệp này để đối chiếu. Nếu dùng danh mục thông thường, kiểm tra từng dòng, kệ, lô và hạn dùng.
2. Nếu cần bổ sung thông tin hoặc quy cách, chọn **Danh mục thuốc (.xlsx)** rồi bấm **Ghép thông tin thuốc và quy cách**. Rà soát các mã không khớp và hệ số có nhiều lựa chọn.
3. Đặt tên đợt, ví dụ **Kiểm kê tháng 12/2026**.
4. Bấm **Đăng nhập** ở đầu trang, xác thực qua liên kết trong email. Để tạo đợt mới, đóng danh sách chọn đợt rồi vào **Xuất / Đồng bộ** và chọn **Tạo đợt trên đám mây từ danh mục hiện tại**.
5. Mời email từng thành viên rồi sao chép link thành viên; hoặc tạo link khách trong mục **Tạo link kiểm kê**.
6. Kiểm tra hai máy cùng hiển thị **Đám mây** và cùng mã đợt. Không nhập lại Excel độc lập trên từng máy để làm chung.
7. Theo dõi tiến độ, đối chiếu tồn kho và rà soát các dòng cần kiểm lại.
8. Khi tất cả dòng có số đếm, chủ đợt chốt/khóa rồi xuất báo cáo cuối.

Nút **Xem thành viên đã được mời** đọc quyền của đợt đang mở. Chỉ chủ đợt được thu hồi. Khi đổi đợt hoặc đăng xuất giữa lúc yêu cầu đang chạy, giao diện bỏ qua phản hồi cũ; thao tác thu hồi đã gửi luôn gắn với đúng đợt được chọn ban đầu.

### Vận hành hai đợt Chẵn và Lẻ

- Đăng nhập rồi vào **Tổng quan → Quản lý nhân sự** để chuẩn bị người tham gia và ưu tiên trước khi nhập danh mục. Màn hình này dùng chung danh sách tài khoản với bước phân công Lẻ. Thao tác ở đây không mở đợt hoặc sửa phân công cũ. Khách tham gia bằng liên kết không được truy cập mục này.
- Xem số dòng ung thư đã loại và số mục vắc xin khi nhập TON KHO MAU. Danh mục đã mở giữ các dòng và số đếm cũ. Chọn **Nhập tồn kho** nếu chỉ cần cập nhật số đối chiếu.
- Khi chia Lẻ, kiểm tra danh sách người tham gia, hai người phụ trách **Tủ lạnh và Trong nhà (Khác)** và người dự phòng. Chủ đợt có thể lấy danh sách từ phân công cũ, nhập Sheet2 một lần hoặc thêm tên thủ công. Chỉ những người được tích trên màn hình mới nhận thuốc.
- Theo [hướng dẫn kiểm hai đợt](README.md#kiểm-chẵn-và-lẻ-trên-cùng-danh-mục), chọn **Mở cả hai đợt** hoặc **Mở đợt Chẵn** trước bước tạo đợt chung và trước khi đếm. Các đợt chung đã tạo theo cách kiểm một lượt vẫn giữ cách kiểm cũ.
- Nếu bắt đầu bằng Chẵn, chỉ chủ đợt mở thêm Lẻ trên cùng mã đợt. Rà lại người tham gia và nhóm thuốc trước khi xác nhận. Các máy đang nhập Chẵn giữ nguyên màn hình và nhận thêm lựa chọn Lẻ khi đồng bộ. Nếu mạng gián đoạn lúc xác nhận, bấm **Cập nhật** để kiểm tra trước khi thử lại.
- Khi đã có cả hai đợt, mỗi người chọn đúng vị trí khi vào bằng tài khoản hoặc liên kết khách. Hai người có thể kiểm cùng thuốc ở hai vị trí khác nhau cùng lúc. Ở cùng một vị trí, hệ thống vẫn cộng phần của từng người, nên tránh để hai người cùng nhập lại một số thuốc đã đếm.
- Mọi người có quyền truy cập đợt đều thấy tên người được phân công. Bộ lọc theo người và kệ giúp tìm đúng thuốc. Quyền nhập và sửa số đếm vẫn theo quyền của đợt chung. Chỉ tên người được phân công được ghi cùng dòng kiểm lẻ. Tệp Excel được đọc trên trình duyệt.
- Người đăng nhập bằng email có danh sách riêng trong trường `pharmacount_roster_v1` của hồ sơ Supabase Auth. Trường này lưu họ tên, kể cả người chưa tích, các lựa chọn tham gia và thứ tự ưu tiên. Dữ liệu có thể đi cùng mã truy cập. Chỉ nhập tên dùng cho phân công. Giới hạn riêng là 2.600 byte và tổng với cấu hình phân nhóm trong hồ sơ là 3.800 byte. Bản sao lưu đợt không chứa danh sách riêng này.
- Đợi **Đã lưu** trước khi chuyển máy. Khi lỗi kết nối, kiểm tra thông báo và bấm **Thử lưu lại**. Khi danh sách đã thay đổi trên máy khác, dùng **Tải lại từ tài khoản**, sau đó chỉnh lại nếu cần. Ứng dụng đọc lại trước và sau khi ghi. Tránh chỉnh nhân sự trên hai máy cùng lúc vì hai lần ghi đồng thời vẫn có thể ghi đè nhau. Việc nhập số đếm trên nhiều máy vẫn hoạt động như cũ.
- Giữ đợt chung mở cho đến khi hoàn tất cả Trong nhà và Ngoài kệ. Hai lượt có lịch sử riêng. Chốt một lần sau khi rà soát cả hai lượt.
- Tính năng này dùng quyền thêm dòng của chủ đợt trên bảng `inventory_items` hiện có. Một lần mở Lẻ ghi toàn bộ dòng được phân công trong cùng một giao dịch. Không cần chạy thêm SQL cho tính năng này.

## Quy trình nhập trên điện thoại

1. Đăng nhập bằng email được mời và chọn **Mở** bên cạnh tên đợt đang kiểm. Nếu dùng liên kết khách, nhập tên để vào đợt.
2. Chọn khu/kệ hoặc tìm theo tên thuốc.
3. Chọn đúng thuốc để mở bảng đếm. Kiểm tra lô, hạn dùng và quy cách trước khi đếm.
4. Nhập số hộp, vỉ và đơn vị lẻ. Ô đếm để trống được tính là 0. Chọn ô cần điền rồi mở **Máy tính**. Bấm **=** để tính tiếp hoặc **Nhập** để điền kết quả vào ô đã chọn. Nếu chưa chọn ô nào, kết quả vào **Đơn vị lẻ**.
5. Xem **Số bạn đếm** và bấm **Xác nhận đã đếm**.
6. Khi bảng đếm tự đóng, kiểm tra thông báo đã lưu **trên máy chủ** rồi chọn thuốc tiếp theo. Nếu lưu lỗi, bảng vẫn mở để bạn kiểm tra và thử lại.
7. Nếu có bản nhập chưa lưu, đọc thông báo trước khi rời thuốc. Bản khôi phục từ tab vẫn phải được xem lại và xác nhận.

Số đếm của từng người là **kết quả hiện tại của phần người đó kiểm**. Nhập lại 25 sau lần 20 thay phần 20 bằng 25, không cộng thành 45. Phần của người khác vẫn được cộng vào tổng nhóm.

Khách nhập cùng tên đã chuẩn hóa trong cùng đợt được coi là cùng người kiểm. Hai người khác nhau nên dùng tên phân biệt. Không chia sẻ một tài khoản/tên rồi kỳ vọng hệ thống coi là hai phần cộng dồn độc lập.

## Xử lý tình huống thường gặp

| Thông báo/tình huống | Cách xử lý |
|---|---|
| Số dòng ít hơn trong TON KHO MAU | Trừ các dòng thuốc ung thư đã loại, sau đó kiểm tra tổng **Tồn cuối** cột J theo tên đầy đủ ở cột D, hàm lượng tra theo mã ở cột B và đơn vị tính ở cột E. Mỗi dòng gộp chỉ hiện một mã dược đại diện từ cột B |
| Tên hiển thị giống nhau nhưng còn nhiều dòng | So lại tên gốc ở cột D, hàm lượng tra theo mã ở cột B và đơn vị tính ở cột E. Mỗi mã chưa tra được hàm lượng được giữ riêng |
| Cục bộ · Chỉ lưu trên máy này | Dữ liệu chưa tự liên kết với máy khác. Muốn nhiều máy cùng nhập, mở cùng một đợt đám mây |
| Chờ đồng bộ | Đã giữ số trên máy. Để trang mở hoặc vào lại cùng đợt trên cùng trình duyệt và đúng người. Tự gửi lại bằng cùng mã thao tác khi có mạng |
| Cần kiểm tra | Mở danh sách chờ, chọn **Kiểm tra** và so với lịch sử, đặc biệt khi đã sửa số ở máy khác hoặc quy cách thay đổi |
| Không ghi được số chờ vào bộ nhớ | Ghi lại số, giữ màn hình nhập, kiểm tra kết nối và xác nhận lại |
| Tạo đợt chưa xác nhận được kết quả | Giữ tab mở để nhận mã đợt trả về muộn. Không tạo lại ngay: marker ngăn tạo trùng hiện chỉ tồn tại trong tab, chưa giữ qua reload |
| Quy cách/trạng thái chốt thay đổi trong lúc xuất | Cập nhật đợt rồi xuất lại; ứng dụng không xuất bản trộn các phiên bản |
| Phần số đếm đã được cập nhật trên máy khác | Xem số mới; chọn nạp số mới hoặc chủ động giữ phần đang nhập rồi xác nhận. Không bấm qua cảnh báo mà chưa kiểm tra |
| Quy cách đã thay đổi | Nạp quy cách mới và kiểm tra lại số hộp/vỉ/đơn vị. Bản nhập đang giữ quy cách cũ không được tự quy đổi ngầm |
| Có số đếm chưa lưu sau khi tải lại tab | Chọn **Khôi phục bản nhập** để xem lại, hoặc **Bỏ bản nháp**. Bản này chưa được tính là lượt kiểm |
| Tab khác đã lưu dữ liệu cục bộ | Không ghi đè tiếp. Sao lưu phần cần giữ, tải lại để nhận dữ liệu mới; dùng đợt chung nếu cần làm việc đồng thời |
| Không ghi được trên thiết bị | Kiểm tra dung lượng/quyền lưu trữ và mở bằng HTTPS trên trình duyệt cập nhật. Chưa thấy xác nhận thành công thì chưa coi là đã lưu |
| Quyền truy cập bị thu hồi | Ứng dụng đóng bản cloud đang hiển thị khi máy chủ từ chối. Liên hệ chủ đợt nếu cần cấp lại quyền |
| Đợt đã chốt | Chỉ xem và xuất. Không sửa/xóa lịch sử để mở lại đợt |

## Sao lưu và phục hồi

**Sao lưu JSON** giữ danh mục, số đếm, lịch sử cục bộ, thông tin nguồn file và báo cáo tồn kho đi kèm. **Phục hồi bản sao lưu** kiểm tra cấu trúc/số liệu trước khi thay đợt cục bộ. Phục hồi JSON không tự nhập dữ liệu vào một đợt cloud đang dùng.

Ứng dụng giữ một bản **cục bộ trước đó** khi thay đợt hoặc chuyển sang cloud; dùng **Mở lại bản cục bộ trước** để phục hồi bản đó. Đây là một bản dự phòng gần nhất trong cùng trình duyệt, không phải kho lưu nhiều tháng. Xóa dữ liệu trang web có thể xóa cả bản này.

Bản nháp chưa xác nhận nằm trong SessionStorage của thẻ. Khi đã xác nhận, ứng dụng ghi yêu cầu vào LocalStorage trước lúc gửi, dùng lại cùng mã thao tác nếu mất phản hồi. Số còn chờ trên thiết bị khác có thể chưa có trong báo cáo. Trước khi chốt, kiểm tra từng điện thoại đã gửi hết số. Không xóa dữ liệu trình duyệt khi còn dòng chờ.

Mỗi người dùng tên khách riêng. Hai tên chỉ khác chữ hoa, chữ thường hoặc khoảng trắng được tính là cùng người. Khi triển khai phiên bản mới, hoàn tất bản nhập ở thẻ cũ trước khi tải lại. Lần vào đầu tiên bằng tên khách có thể cần phiên đăng nhập ẩn danh mới.

**Lịch sử nhập → Xuất Excel lịch sử** xuất tất cả lượt được phép xem, kể cả nhập lại/điều chỉnh và các trang chưa mở. Xuất không sửa số đếm. Báo cáo cloud lấy dữ liệu được máy chủ xác nhận; báo cáo chưa chốt được ghi là báo cáo tạm.

Tệp tồn kho gốc được giữ trên trình duyệt nhập. Chủ đợt nhập tồn sẽ tự bật đối chiếu và chia sẻ số đã ghép cho các máy cùng đợt. Các lượt Chẵn và Lẻ chưa đếm được tính tạm bằng 0, không tạo lượt lưu. Người quản lý có thể tắt hiển thị cho cả nhóm. Nhập tệp mới sẽ bật lại.

## Kiểm tra hai máy bằng dữ liệu giả

Khi có kết nối Supabase thật và đã áp dụng migration mới:

- Chủ đợt trên máy A, thành viên khác trên điện thoại B cùng mở một đợt; thử thêm khách nếu sử dụng link khách.
- A nhập 20, B nhập 30 cùng một dòng: tổng 50. A nhập lại 25: tổng 55, lịch sử còn cả lượt 20.
- Hai thiết bị cùng sửa phần của cùng một tài khoản/tên: bản cũ báo xung đột, không ghi đè âm thầm.
- Một máy đổi quy cách khi máy kia còn bản nhập cũ: máy kia phải nạp lại quy cách.
- Mô phỏng mất phản hồi sau khi lưu rồi thử lại: không tạo thêm lượt; thử cả reload bản nháp.
- Thu hồi quyền thành viên/tắt link khách; kiểm tra quyền đọc/ghi thực tế.
- Chủ đợt có thể chốt ngay cả khi còn dòng chưa kiểm; gửi lại xác nhận chốt vẫn trả trạng thái đã chốt.
- Xuất Excel lịch sử và báo cáo cuối, so số lượt/giá trị với dữ liệu đã nhập. Thử workbook hơn 1.000 dòng và thao tác điện thoại có bàn phím thật.

Các ca này đang chờ thử trên Supabase thật trong đợt rà soát hiện tại. Kết quả test cục bộ, CI và triển khai phải ghi riêng trong [AUDIT.md](AUDIT.md).
