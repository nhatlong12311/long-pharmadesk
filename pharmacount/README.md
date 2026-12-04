# PharmaCount – kiểm kê kho Dược (bản MVP)

## Giao diện tổng quan kiểm kê (05/12/2026)

- Vòng tròn trung tâm thể hiện tiến độ theo **dòng thuốc/lô trong danh mục**, kèm số đã kiểm và số còn lại. Không cộng gộp viên, hộp, lọ thành một tổng số lượng. Chỉ hiển thị 100% khi mọi dòng đã có số đếm.
- Nền trắng chủ đạo, xanh nhạt dùng cho vòng tiến độ và phần đối chiếu. Logo, tên màn hình và tên đợt gộp thành một khối nhỏ ở trái, bỏ dòng nhãn PHARMACOUNT / TỔNG QUAN. Bốn chỉ số nằm gọn ở đầu cột giữa; ô tìm thuốc ở hàng tiêu đề các khu. Cột NXT bắt đầu ngang khối tiêu đề trên cùng; các màn chức năng cũng bắt đầu ngay đầu cột nội dung, không dành hàng trống cho header.
- Mỗi sheet có dòng thuốc được nhập là **một nhóm**, hiển thị đủ các vòng nhóm, không phân trang bốn nhóm. Tên sheet là nhãn nổi ở mép trên của vòng, số đã kiểm/tổng hiển thị ngắn như **7/10**. Nhiều nhóm tự xuống thêm hàng; bấm vòng để mở đúng danh sách thuốc của nhóm.
- Nguồn sheet được lưu riêng trong `item.sourceSheet` và `raw['Sheet nguồn']`, không thay thế `item.shelf` là vị trí kệ. `sourceSheetIndex` và `raw['Thứ tự sheet']` giữ thứ tự sheet cả khi dữ liệu cloud trả theo mã. Nhiều kệ trong một sheet vẫn là một nhóm; hai sheet trùng tên kệ vẫn là hai nhóm. Dữ liệu cũ chưa có nguồn sheet tiếp tục dùng kệ; các sheet trống/không có dòng thuốc không tạo nhóm. Bộ lọc kiểm đếm có cả nhóm và kệ; bản sao lưu, cloud JSONB và báo cáo Excel giữ nguồn sheet.
- Nhập Excel nhận diện cột theo tiêu đề, hỗ trợ mẫu kiểm kê có hàng tiêu đề và cột Chẵn/Lẻ, cũng như mẫu có Số lô/Hạn dùng không còn Chẵn/Lẻ. Không lấy số chẵn/lẻ làm tồn máy; trường thiếu trong file được để trống, không tự suy diễn. Dòng thuốc đầu tiên và các lô khác nhau được giữ lại.
- Timeline **Cập nhật kiểm đếm** chạy ngang, gồm các thanh bo tròn giới hạn chiều rộng: **người kiểm → tên thuốc → số lượng và đơn vị ở mép phải**. Thanh xếp so le theo thứ tự lưu từ cũ đến mới; cuộn ngang hoặc dùng nút mũi tên để xem, giữ vị trí khi đang đọc lượt cũ. Tên dài rút gọn trên thanh; tooltip/nhãn truy cập có tên đầy đủ, lô, nhóm và thời gian; bấm để mở thuốc.
- Timeline dùng lịch sử lưu cục bộ hoặc RPC `pc_count_history` của đợt chung, tối đa 20 lượt; đối với cloud, lọc trong 50 lượt gần nhất. Đây là các lần lưu thành công, không phải chỉ báo người đang gõ. Số lượng trên mỗi thanh là số lượng của lần lưu đó.
- Cột NXT xếp theo `abs(thực kiểm − tồn cuối)` giảm dần, hiển thị riêng thiếu/thừa và lọc các dòng chưa đối chiếu. Bỏ hai số tổng đã có ở giữa, đưa bộ lọc và danh sách lên ngay dưới tiêu đề. Mỗi thẻ có tên thuốc, mức lệch và mã/lô bên trái; NXT và thực đếm là hai dòng nhỏ bên phải. Giữ các kiểm tra mã/lô, đơn vị và đếm đủ tất cả dòng liên quan trước khi tính chênh lệch. Xếp theo số lượng trong đơn vị của từng thuốc, không theo giá trị tiền.
- Thẻ lần lưu gần nhất dùng thời điểm lưu và người kiểm thực tế của danh mục hiện tại; lịch sử chi tiết được ưu tiên khi cùng thời điểm với bản tổng hợp. Không dùng thời điểm tải trang hoặc gán tổng của nhóm cho một người.
- Cột trái gồm ba khối gọn: tên đợt/tháng và file danh mục kiểm kê; file danh mục thuốc/quy cách; tổng số thuốc/khu, lần lưu gần nhất và nguồn Cục bộ/Đám mây. Hai nút nhập mở đúng phần nhập file đang có. Tên file chỉ được ghi nhận sau khi nhập/ghép thành công; hủy hoặc lỗi không đổi tên. Metadata filename đi cùng thuốc trong JSON backup và cloud JSONB, nên không mất khi tải lại đợt. Danh mục cũ thiếu metadata hiển thị rõ chưa lưu tên file, không đoán từ tên đợt.
- Thanh icon cố định dưới cùng chứa Tổng quan, Kiểm thuốc, NXT, Lịch sử, Xuất/Đồng bộ, Nhập danh mục và Thiết lập đợt; có tên khi rê chuột hoặc dùng bàn phím. Chế độ khách chỉ hiện các chức năng được phép. Điện thoại chuyển các vòng nhóm thành lưới hai cột, timeline cuộn ngang trong khung và NXT xuống sau timeline. Các luồng nhập Excel, kiểm thuốc, lịch sử, xuất báo cáo và đồng bộ vẫn dùng dữ liệu hiện có.
- Tệp `dashboard.js` chứa các phép tổng hợp dùng chung và được đưa vào bản phát hành qua `web/build.py`.

### Xuất Excel lịch sử nhập

- Nút **Xuất Excel lịch sử** nằm ngay tại màn Lịch sử nhập. File lấy toàn bộ lượt đã lưu, kể cả các trang chưa bấm **Xem lượt cũ hơn**. Mỗi lần nhập lại hoặc điều chỉnh vẫn là một dòng riêng; không gộp theo thuốc/người và không lấy tổng hiện tại thay số đã lưu.
- Cục bộ đọc đầy đủ `history[]`; cloud đọc từng trang RPC `pc_count_history` đến hết bằng cursor ID dạng chuỗi. Khách chỉ xuất các lượt mà RPC cho phép tài khoản khách hiện tại xem. Nút xuất có tiến độ và không tải file thiếu dữ liệu nếu một trang lỗi hoặc đổi đợt/tài khoản.
- Giữ nguyên thời gian, người kiểm, số nhập, quy cách tại lần lưu, tổng lúc lưu và ghi chú. Các cột JSON lưu bản ghi gốc; mã và số quá 15 chữ số được giữ dạng văn bản trong Excel. Tên/mã/lô/HSD/khu/kệ được bổ sung từ danh mục tại lúc xuất. Không suy diễn quy cách cho lượt cũ thiếu snapshot.
- Thao tác xuất chỉ đọc, không ghi số đếm, sửa lịch sử, chốt đợt hoặc đồng bộ lại kết quả. Local lưu lượt mới bằng cách nối lịch sử và chụp bản sao quy cách, giữ các lượt trước. Dữ liệu đời cũ không có lịch sử chỉ xuất kết quả còn lưu; không tạo lại lượt đã mất.

Kiểm tra: `node --test pharmacount/tests/*.test.cjs` và `python3 -m unittest discover -s pharmacount/tests -p 'test_*.py' -v`. Luồng giao diện đã được kiểm tra ở khung desktop, 768px và 390px; nhập workbook nhiều sheet thực qua giao diện, dùng dữ liệu giả để kiểm tra timeline và NXT. Chưa kiểm thử lại luồng cloud trên hai tài khoản thực cho bản giao diện này.

---

## Bản phát triển chung nhiều thiết bị (23/11/2026)

**Nhánh:** `feature/pharmacount-inventory`. Ứng dụng vẫn là MVP, **chưa được kiểm thử toàn trình với nhiều tài khoản thực**.

### Kiến trúc
- **Frontend:** ứng dụng tĩnh HTML/JavaScript trong `pharmacount/index.html`, có thể triển khai trên GitHub Pages sau khi duyệt Pull Request.
- **Backend:** dự án Supabase *PharmaCount* (PostgreSQL + Supabase Auth + Row Level Security + Realtime).
- **Dữ liệu gốc:** **Danh mục kiểm kê** dùng ô **Tệp danh mục** (`excel`); **Danh mục thuốc** dùng ô **Danh mục thuốc (.xlsx)** (`packExcel`). Hai nút bên trái mở đúng ô tương ứng và hiển thị tên file đã nhập riêng. Danh mục thuốc được ghép thông tin/quy cách bằng Web Worker (`pack-worker.js`), xác minh mã thuốc và không tự chọn một hệ số nếu có nhiều quy cách.
- **Một đợt chung:** trưởng nhóm tạo đợt cloud; thành viên đã mời đăng nhập và mở qua UUID đợt. Danh mục thuốc được lưu trên máy chủ; mỗi lần đếm lưu sự kiện mới và người kiểm.
- **Chống xung đột:** dùng Supabase RPC `pc_submit_count` với phiên bản trước đó và operation ID; nếu một thiết bị khác vừa cập nhật số đếm của cùng người, tải lại số mới nhất trước khi xác nhận tiếp.
- **Đồng bộ:** Supabase Realtime nhận sự kiện mới; định kỳ đọc tổng của từng dòng thuốc và số gần nhất của người đang kiểm bằng `pc_inventory_count_snapshot` (không dùng cursor ID toàn cục, tránh bỏ sót giao dịch hoàn tất muộn), nhằm giảm nguy cơ mất cập nhật khi websocket gián đoạn.
- **Phân biệt tồn:** mẫu tháng 10 thiếu tồn máy độc lập nên được ghi `stock=null`, **không được kết luận chênh lệch** cho các dòng này.

### Cách thiết lập và vận hành thử
1. Trong Supabase, dùng dự án *PharmaCount* đã có. Nếu tạo dự án mới, áp dụng các bản SQL theo thứ tự trong [hướng dẫn vận hành](OPERATIONS.md). Không đưa `service_role` hoặc Supabase secret key vào website. Chỉ dùng publishable/anon key và bật email OTP.
2. Cấu hình Supabase Auth → URL Configuration, Site URL / Redirect URLs theo URL trang web triển khai thực tế (ví dụ trang GitHub Pages sau khi PR được merge). Đăng nhập thử bằng email của người tạo đợt và một nhân viên khác.
3. Trưởng nhóm: chọn **Tệp danh mục** để nhập danh mục kiểm kê (tất cả sheet), chọn **Danh mục thuốc (.xlsx)** để ghép thông tin/quy cách, xử lý các trường hợp hệ số chưa rõ, sau đó vào **Xuất / Đồng bộ** để kết nối Supabase và **Tạo đợt trên đám mây**.
4. Trưởng nhóm dùng email mời từng người. Mỗi nhân viên mở cùng URL web, đăng nhập OTP bằng email được mời, dán mã UUID đợt, chọn **Mở đợt được phân quyền**. Có thể nhập trên máy tính, điện thoại, máy tính bảng.
5. Nhập **số hộp** và **số lẻ**, bấm xác nhận. Chỉ xem là đã lưu khi máy chủ trả thành công. Khi nhiều người kiểm cùng một dòng thuốc, tổng cộng số gần nhất của từng người. Người tham gia qua link nhập lại cùng tên để cập nhật phần của mình. Hệ thống nhận diện tên sau khi chuẩn hóa Unicode, bỏ khoảng trắng thừa và chuyển về chữ thường. Kiểm tra cột người kiểm và thời gian trong Excel xuất.
6. Thử bằng **dữ liệu giả** với ít nhất 2 tài khoản và 2 thiết bị trước khi dùng dữ liệu kho thật. Không xóa hoặc đổi quy cách của mặt hàng đã được kiểm. Sao lưu Excel thường xuyên.

### Các giới hạn phải xử lý trước vận hành chính thức
- Chưa có chế độ làm việc hoàn toàn ngoại tuyến: khi mất mạng, **không** coi số đếm đã được lưu lên Supabase.
- Quyền mời người dựa trên email đăng nhập; cần xác nhận cấu hình OTP, RLS, quyền dữ liệu và xem xét danh sách thành viên.
- Chưa có khóa giữ thuốc trong lúc một người đang đếm, nhưng có **kiểm tra xung đột tại thời điểm lưu**.
- Màn hình và luồng dữ liệu chưa được kiểm thử end-to-end trên thiết bị thật với Excel thực; cần test CSV/Excel đa sheet, số lô, nhiều quy cách, hơn 1.000 mặt hàng, thu hồi quyền, xem sửa lịch sử và đánh giá chi phí.
- Supabase Security Advisor có thể cảnh báo các hàm `SECURITY DEFINER` dùng để kiểm quyền. Các hàm này cần được rà soát độc lập trước khi đưa vào môi trường bệnh viện.
- Không đưa dữ liệu bệnh nhân, thông tin nhạy cảm, thông tin đăng nhập hoặc khóa bí mật vào GitHub và bản demo. Dữ liệu kho phải được đơn vị cho phép xử lý trên nền tảng bên ngoài.

---


Ứng dụng web độc lập ở \`pharmacount/index.html\`, **không sửa** các module PharmaDesk hiện có. Mở bằng trình duyệt trên điện thoại hoặc máy tính bảng.

## Tính năng đã lập trình
- Nhập Excel .xlsx/.xls/.csv, đọc sheet đầu tiên, tự nhận diện tên/mã/tồn/đơn vị/lô/HSD/kệ và hệ số đơn vị/hộp theo tên cột thông dụng.
- Tìm thuốc theo tên, mã, lô, kệ, lọc theo trạng thái. Danh sách kiểm được sắp theo thứ tự nhập file; cần cải tiến thành thứ tự kệ chuẩn.
- Nhập chẵn (hộp) và lẻ, tự tính thực kiểm, ẩn tồn máy trước khi bấm xác nhận, hiển thị chênh lệch và danh sách kiểm lại.
- Lưu cục bộ trên trình duyệt, xuất Excel 3 sheet, sao lưu/phục hồi JSON.
- Tùy chọn Supabase: đăng nhập email, tạo đợt, mời thành viên theo email, ghi lịch sử số đếm, tải lại kết quả nhiều thiết bị.

## Cách chạy
1. Trên GitHub chọn nhánh \`feature/pharmacount-inventory\` và mở file \`pharmacount/index.html\`. Để xem chạy được trên web, mở \`https://nhatlong12311.github.io/long-pharmadesk/pharmacount/\` **sau khi PR được merge vào main**, hoặc deploy riêng thư mục \`pharmacount\` lên host HTTPS. Link GitHub Pages chưa được xác nhận hoạt động.
2. Chọn **Dữ liệu mẫu** để thử; sau đó nhập Excel thật (không có dữ liệu bệnh nhân).
3. Mở **Xuất / Đồng bộ** và xuất file Excel.
4. Để nhiều người cùng làm, tạo Supabase project riêng (nên **private**), chạy \`supabase.sql\` trong SQL editor, bật Email OTP/magic link và cấu hình Site URL / Redirect URLs theo domain web triển khai. Điền Supabase URL + publishable key trên trang (KHÔNG dùng service_role key).
5. Chủ đợt đăng nhập, nhập Excel, chọn **Tạo đợt trên đám mây**, mời email. Thành viên đăng nhập bằng email đã được mời, dán UUID đợt và chọn **Mở đợt được phân quyền**. Làm mới qua thao tác **Mở đợt** để thấy kết quả người khác (chưa có realtime).

## Giới hạn quan trọng cần Codex hoàn thiện trước khi vận hành thực
- **MVP, chưa kiểm thử end-to-end với Supabase thực và chưa phù hợp dùng như hệ thống kiểm kê chính thức.**
- Excel có tiêu đề khác bộ nhận diện cần bước map cột tương tác. Nếu thiếu hệ số quy đổi, phần mềm chỉ mặc định đơn vị lẻ = 1; **không suy diễn quy cách hộp từ mô tả**.
- Nếu một thuốc có nhiều kiểu đóng gói, cần cấu hình thùng/hộp/vỉ riêng từng thuốc và kiểm tra khác biệt giữa các lô, quy cách.
- Cần bổ sung khóa phiên bản/điều phối khi nhiều người cùng đếm một mặt hàng, xác nhận kiểm lần 2 độc lập, chốt đợt có chữ ký/phê duyệt, kiểm soát xuất nhập phát sinh trong kỳ.
- Khi mạng lỗi, nhập trên cloud sẽ không tự lưu máy thay thế: hệ thống báo lỗi để nhập lại; cần hàng đợi offline và retry bảo đảm.
- Dữ liệu cloud chỉ làm mới khi bấm Mở đợt, không tự realtime.
- Cần kiểm thử RLS, phân quyền, kiểm tra thời gian/tên người ghi nhận, không dùng key bí mật trên client, thêm rate limit/monitoring.
- Thư viện SheetJS và Supabase được tải từ CDN; muốn hỗ trợ offline toàn phần cần bundle và cache.
- LocalStorage chỉ phù hợp bản thử nghiệm, không đủ cho lưu trữ kiểm kê quan trọng.
- Thuốc gây nghiện, hướng thần và thuốc kiểm soát đặc biệt cần quy trình xác nhận riêng phù hợp quy định và SOP bệnh viện.
- Tuyệt đối không đưa thông tin bệnh nhân hay dữ liệu nhạy cảm lên GitHub public.

## Việc cần Codex làm tiếp
1. Chạy browser tests, unit tests cho các hàm quy đổi/tìm kiếm và import/export với Excel mẫu.
2. Thay \`localStorage\` bằng IndexedDB; thêm offline queue, realtime sync + xử lý xung đột.
3. Thêm bước map cột Excel và màn hình xem trước 20 dòng, cảnh báo cột trống, số tồn bất thường, mã trùng khác lô/quy cách.
4. Thêm cấu hình hệ số quy đổi từ danh mục chuẩn và từng loại đóng gói.
5. Hoàn thiện tính năng kiểm nhiều người, đóng băng tồn tại mốc thời gian, xác nhận 2 vòng, báo cáo Excel lô/HSD/kệ.
6. Audit bảo mật trước khi sử dụng trong bệnh viện.

Phần mềm quản lý kho gốc vẫn là nguồn số liệu chính. PharmaCount chỉ là công cụ ghi nhận, đối chiếu và lập báo cáo; không tự sửa tồn trong phần mềm bệnh viện.


### Cập nhật quyền thành viên và đồng bộ (23/11/2026)
- Trong Supabase, với dự án tạo mới, áp dụng SQL theo thứ tự: `supabase.sql`, `supabase-count-rpc.sql`, `supabase-latest-counts.sql`, `supabase-team-permissions.sql`. Dự án Supabase PharmaCount hiện có đã được áp dụng các bản bổ sung.
- Trưởng nhóm mời nhân viên theo email, dùng nút **Sao chép liên kết cho thành viên** để chia sẻ URL có `?join=<UUID>`. Liên kết không tự cấp quyền; chỉ email đã được mời và đăng nhập mới được xem/sửa.
- Trong **Xuất / Đồng bộ**, chọn **Xem thành viên đã được mời** để xem danh sách. **Chỉ chủ đợt** mới thấy nút **Thu hồi quyền** và được RLS cho phép xóa quyền mời.
- `pc_inventory_count_snapshot` đọc tổng từng dòng thuốc và phần số đếm của người đang kiểm, phân trang 500. Không sử dụng cursor ID toàn cục vì giao dịch có thể hoàn tất lệch thứ tự.
- Nếu mất đăng nhập, ứng dụng phải báo lỗi khi lưu cloud, không được báo nhầm là đã đồng bộ.


### Chốt đợt kiểm kê (mới)
- Chỉ tài khoản **chủ đợt** nhìn thấy nút **Chốt và khóa đợt kiểm kê**. Phải kiểm đủ mọi dòng thuốc trong danh mục để chốt; nếu còn thiếu, PostgreSQL sẽ từ chối.
- Sau khi chốt, đợt vẫn xem được và có thể xuất Excel nhưng **không thể sửa hoặc thêm số đếm**, kể cả khi gửi dữ liệu trực tiếp tới Supabase.
- Khi thiết lập một Supabase mới, áp dụng thêm `supabase-finalization.sql` rồi `supabase-finalization-item-guard.sql` sau các migration trước đó. Hai bản migration đã được áp dụng vào dự án PharmaCount hiện có.
- Chưa thử luồng chốt với 2 tài khoản thực, nên chỉ sử dụng dữ liệu giả để kiểm tra trước khi chạy công việc bệnh viện.
