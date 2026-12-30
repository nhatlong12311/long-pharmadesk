# PharmaCount — kiểm kê kho Dược

[PharmaCount](https://nhatlong12311.github.io/long-pharmadesk/pharmacount/) ghi nhận số đếm, đối chiếu và xuất báo cáo. Ứng dụng không tự sửa tồn của phần mềm kho gốc.

Tài liệu hiện hành: [Vận hành và kết nối nhiều máy](OPERATIONS.md), [Kết quả rà soát ngày 05/12/2026](AUDIT.md), [Bàn giao kỹ thuật](CODEX_HANDOFF.md).

## Đăng nhập và chọn đợt đang kiểm

1. Bấm **Đăng nhập** ở đầu trang. Nhập email và bấm **Gửi liên kết đăng nhập**.
2. Mở liên kết trong email. **Chọn đợt đang kiểm** liệt kê các đợt chung chưa chốt bạn đã tạo hoặc được mời. Bấm **Mở** cạnh tên đợt để vào danh sách thuốc. Nếu dùng liên kết mời riêng, ứng dụng ưu tiên đợt trong liên kết.
3. Muốn đổi đợt, bấm **Chọn đợt**. Trên màn hình kiểm thuốc của điện thoại, nút này có biểu tượng người bên cạnh **Quản lý đợt**. Mở **Quản lý đợt** để xem cả các đợt đã chốt.
4. Nếu dùng máy chung, bấm **Đăng xuất** cạnh địa chỉ email trước khi rời máy.

Một email có thể tạo nhiều đợt chung. Đặt tên riêng cho từng đợt để dễ chọn. Dữ liệu chỉ lưu cục bộ trên thiết bị sẽ không xuất hiện trong danh sách theo email.

## Nhập TON KHO MAU

- **Đợt mới** — Mở **Tổng quan → Danh mục & thiết lập đợt → Tệp danh mục**, chọn `TON KHO MAU.xlsx` rồi bấm **Nhập danh mục**. Kiểm tra bản xem trước và xác nhận. PharmaCount tạo danh sách gộp theo mã hoặc tên thuốc, có kiểm tra hàm lượng, thể tích và đơn vị tính, đồng thời dùng tệp này để đối chiếu.
- **Đợt đang kiểm** — Mở **Đối chiếu**, chọn báo cáo mới của cùng kho rồi bấm **Nhập tồn kho**. Thao tác này giữ nguyên danh mục và số đếm đã lưu. Tránh dùng **Nhập danh mục** trong đợt đang kiểm vì thao tác đó thay danh sách và xóa kết quả cũ trên thiết bị.

Khi nhập danh mục hoặc nhập tồn, PharmaCount đọc tiêu đề các nhóm ở cột A và tra loại dược theo mã ở cột B từ cột N của `phannhom.xlsx`, Sheet2. Trong nhóm điều trị ung thư và điều hòa miễn dịch, ứng dụng loại các mục **Hóa chất**, **Thuốc điều trị đích**, **Thuốc điều trị nội tiết** và **Thuốc khác** trước khi cộng tồn. Tiểu nhóm **Thuốc điều hòa miễn dịch** vẫn được kiểm. Bản xem trước cho biết số dòng đã loại.

**Vắc xin** có nhóm riêng theo mã, tiêu đề nhóm hoặc tên bắt đầu bằng “Vắc xin”, “Vaccin” hay “Vaccine”. Khi có vắc xin, Excel có thêm trang **Vắc xin** để xem riêng các dòng đã có trong **Tổng hợp**. Mỗi thuốc chỉ tính một lần.

Hai màn hình dùng chung quy tắc. Với TON KHO MAU, ứng dụng đọc mã dược ở cột B, tên thuốc ở cột D, đơn vị tính ở cột E và cộng tồn cuối ở cột J, kể cả các dòng tồn 0. Mã Q ở cột C không quyết định việc gộp.

- **Cùng mã** được cộng khi thông tin thuốc tương thích, kể cả khi dòng dược dư thiếu nước sản xuất hoặc khác khoảng trắng và dấu phân cách. Mã giống nhau nhưng khác thuốc, hàm lượng, thể tích hoặc đơn vị tính vẫn tách.
- **Khác mã** được cộng nếu tên thuốc, hàm lượng, đơn vị và thể tích phù hợp. Ứng dụng tra quy cách từng đơn vị trong danh mục. Ví dụ, túi Dianeal 2 lít và 5 lít tách riêng. Nồng độ 100 mg/ml chưa đủ xác định thể tích ống Sugam-BFS. Các mã thiếu dữ liệu cần thiết được giữ riêng.
- Có thể dùng bảng tồn đơn giản gồm **Mã dược, Tên thuốc, ĐVT, Tồn cuối** và các cột tùy chọn **Hàm lượng, Thể tích (ml), Quy cách**. Tệp có cột lô, hạn dùng, kệ hoặc phân nhóm tiếp tục dùng luồng nhập riêng theo từng vị trí.
- Trong **Đối chiếu**, xem các mã thành viên dưới tên thuốc. Khi nhập lại, chỉ cộng các dòng trong tệp mới. Nếu danh mục cũ từng gộp các thể tích nay tách riêng, kiểm tra lại các dòng báo cần kiểm riêng. Không phân bổ số kiểm cũ theo tỷ lệ.

Mỗi dòng sau khi gộp hiển thị một mã dược đại diện từ cột B. Ứng dụng chọn mã đầu tiên thuộc nhóm 1–5 theo bảng phân nhóm. Nếu tất cả đều thuộc **Khác**, ứng dụng lấy mã đầu tiên trong báo cáo. Tên hiển thị, hàm lượng và quy cách vẫn được tra theo mã dược và đơn vị tính. Khi không tra được tên, ứng dụng dùng tên ở cột D.

Danh mục kiểm tổng và trang **Tổng hợp** khi xuất Excel được xếp A–Z theo tên hiển thị trên toàn kho. Các thuốc cùng tên được xếp theo hàm lượng, sau đó theo mã dược. Khi lọc một nhóm, ứng dụng giữ thứ tự này.

## Tra chênh lệch hôm trước

1. Chủ đợt mở đúng đợt đang kiểm, vào **Đối chiếu → Chênh lệch hôm trước**, chọn tệp Excel hoặc CSV cùng kho và bấm **Nhập báo cáo hôm trước**. Ứng dụng nhận các cột **Mã dược**, **Tên thuốc, Vật tư, Hoá chất** và **Lệch**. Cũng có thể dùng **Tên thuốc** và **Chênh lệch**. Nếu thiếu cột chênh lệch, cần có **Thực kiểm** và **Tồn máy** hoặc **Tồn cuối**.
2. Gõ tên thuốc có dấu hoặc không dấu, hoặc nhập mã dược để tra trực tiếp trong tệp. Có thể tra trước khi nhập danh mục. Với báo cáo PharmaCount, ứng dụng đọc riêng trang **Tổng hợp** để tránh đếm lặp các trang chi tiết.
3. Danh sách trong **Kiểm** hiển thị chênh lệch hôm nay và số lệch **Hôm trước** màu xám trên cùng một hàng. Số dương có dấu +, số âm có dấu −, số 0 là khớp. Nếu chưa ghép được thuốc hoặc báo cáo cũ để trống số lệch, phần hôm trước sẽ không hiện. Mở thuốc để xem hai cột **Hôm trước** và **Hôm nay**. Mỗi ngày hiện **Thiếu**, **Thừa** hoặc **Khớp** kèm số lượng. Ví dụ, hôm trước thiếu 3 và hôm nay thừa 2 thì mức thay đổi là +5. Nếu không xác định được thuốc trong báo cáo cũ, cột hôm trước hiện **Chưa ghép** và cột hôm nay vẫn cập nhật. Chưa nhập số nào thì hiện **Chưa kiểm**. Nếu chưa có tồn để đối chiếu, ứng dụng báo **Chưa có tồn máy**.
4. Khi ẩn tồn máy, cột **Hôm nay** dùng số đã lưu của cả nhóm. Bật **Hiện tồn máy và chênh lệch dự tính** để xem cả số tồn và kết quả dự tính khi đang gõ. Nhãn **Tạm tính** cho biết còn vị trí chưa kiểm.

Ứng dụng ưu tiên mã dược. Khi không tìm thấy mã, chỉ ghép theo tên đầy đủ nếu xác định được một thuốc phù hợp. Các dòng khó phân biệt theo hàm lượng, đơn vị hoặc lô vẫn tra được trong tệp. Nếu cùng mã và cùng tên có nhiều lô phân biệt, một dòng kiểm tổng sẽ hiện tổng số lệch của các lô khi có đủ số liệu. Khi kiểm theo lô, từng lô được đối chiếu riêng. Ô trống là chưa có số liệu. Số 0 là đã khớp.

Trong đợt chung, chủ đợt chỉ cần nhập một lần cho mỗi đợt, kể cả đợt đang kiểm. Thành viên và khách mở cùng link sẽ thấy số lệch ngay trong **Kiểm**, kể cả khi ẩn tồn máy. Điện thoại đang mở sẽ tự đồng bộ hoặc có thể bấm **Cập nhật**. Sau khi nâng cấp, hãy lưu số đang gõ rồi tải lại trang một lần. Chỉ chủ đợt được **Thay báo cáo hôm trước** và **Gỡ báo cáo** khi đợt còn mở. Các thao tác này giữ nguyên tồn máy, số đếm và lịch sử.

Ứng dụng chia sẻ tên tệp, tên trang tính, mã, tên thuốc, hàm lượng, đơn vị, lô và số lệch của các dòng đã đọc, kể cả dòng chưa ghép. Tệp gốc ở lại thiết bị. Nếu nhập trước khi tạo đợt chung, báo cáo được chia sẻ khi chủ đợt xác nhận tạo đợt. Đợt cục bộ lưu riêng trên trình duyệt. Bản sao lưu JSON giữ dữ liệu tham chiếu. Excel xuất ra có thêm cột chênh lệch hôm trước và mức thay đổi theo số tồn của từng trang báo cáo.

## Quản lý nhân sự trước khi mở đợt

Đăng nhập bằng email, vào **Tổng quan → Quản lý nhân sự** ngay cạnh **Quản lý danh mục**. Bạn có thể chuẩn bị trước khi nhập danh mục thuốc hoặc trong khi một đợt khác đang diễn ra.

1. Mở **Thêm, xóa hoặc nhập từ Excel** để thêm từng người, xóa tên hoặc nhập danh sách lần đầu. Nếu tài khoản đã có danh sách, ứng dụng tự tải lại.
2. Tích người tham gia. Nếu ai nghỉ, bỏ tích để giữ tên cho lần sau. Trong **Ưu tiên Tủ lạnh và Trong nhà (Khác)**, chọn hai người phụ trách và một người dự phòng nếu cần. Khi bỏ tích một người phụ trách, người dự phòng được chọn thay.
3. Chọn **Đóng**. Các lựa chọn tự lưu vào tài khoản và được dùng khi **Mở cả hai đợt** hoặc **Mở đợt Lẻ**. Kiểm tra thông báo **Đã lưu** trước khi đổi máy. Phân công và số đếm của các đợt đã mở giữ nguyên.

Nếu chưa đăng nhập, bạn có thể chuẩn bị tạm trong cùng thẻ trình duyệt. Danh sách tạm được xóa khi tải lại trang, đóng thẻ hoặc đăng nhập.

## Kiểm Chẵn và Lẻ trên cùng danh mục

1. Nhập danh mục một lần. Trong **Tổng quan → Kiểm kê theo vị trí**, chọn **Mở cả hai đợt** để hai nhóm bắt đầu cùng lúc. Nếu muốn phân công Lẻ sau, chọn **Mở đợt Chẵn** trước. Chủ đợt có thể **Mở đợt Lẻ** ngay trong đợt đang kiểm, kể cả khi Chẵn chưa xong.
2. Đăng nhập bằng email để dùng lại **Người kiểm** trên mọi máy. Tích những người tham gia đợt Lẻ. Bỏ tích để cho một người nghỉ đợt này và giữ tên cho lần sau. Chỉ những người đang được tích mới nhận thuốc.
   - Nếu đã có đợt Lẻ cũ, chủ đợt có thể mở **Tổng quan → Xem phân công → Lưu người kiểm từ đợt này**. Ứng dụng lấy những người từng nhận thuốc. Kiểm tra lại thứ tự ưu tiên và bổ sung người dự phòng nếu cần.
   - Nếu chưa có danh sách, mở **Chỉnh danh sách nhân sự** để thêm từng tên hoặc nhập Excel một lần. Trang **Sheet2** cần hai cột **Họ và tên** và **Tham gia kiểm**. Các dòng có **x** hoặc **X** được tích sẵn. Khi đăng nhập, tên ở các dòng còn lại vẫn có thể chọn sau.
   - Đợi thông báo **Đã lưu** trước khi đổi máy. Lần sau, mở **Mở cả hai đợt** hoặc **Mở đợt Lẻ** bằng cùng tài khoản. Ứng dụng tự tải danh sách, dấu tích và ưu tiên gần nhất. Có thể thêm hoặc xóa tên ở **Chỉnh danh sách nhân sự**. Các đợt đã mở giữ nguyên phân công và số đếm.
3. Chọn nhóm cần kiểm lẻ. Mặc định, **Kệ 1** gồm các nhóm Kháng sinh, **Kệ 2** gồm Tiêu hóa, **Kệ 3** gồm Tim mạch. **Dịch**, **Tủ lạnh**, **Khác** và **Vắc xin** được chọn nếu có thuốc. Có thể chọn thêm nhóm tự tạo hoặc bỏ từng nhóm. Thuốc ngoài các nhóm đã chọn chỉ tính số **Trong nhà** ở Chẵn.
4. **Chia nối tiếp** xếp tên A–Z trong từng nhóm từ 1.1 đến 3.3 rồi tới Dịch. Mỗi người nhận một đoạn liên tiếp, chênh nhau tối đa một dòng. Nếu một người cần 30 thuốc và 1.1 còn 25 thuốc, người đó nhận thêm 5 thuốc đầu của 1.2. Bấm vào từng tên để xem trước. Phân công được cố định khi bạn xác nhận.
   - **Tủ lạnh** và **Trong nhà (Khác)** được gộp để chia riêng cho hai người. Hai người này chỉ nhận phần đó trong đợt Lẻ. Các dòng này vẫn nhập vào **Ngoài kệ** khi đang ở Lẻ.
   - Chọn **Người thứ nhất**, **Người thứ hai** và **Dự phòng** trong khung **Tủ lạnh và Trong nhà (Khác)**. Nếu nhập Excel, có thể dùng cột **Ưu tiên nhóm riêng** trong Sheet2 để đặt thứ tự ban đầu là 1, 2, 3… Khi một người vắng, bỏ tích tên đó để người dự phòng thay vào. Tích lại để khôi phục ưu tiên.
5. **Nếu dùng nhiều máy, tạo một đợt chung trước khi đếm** và mời cả đội vào cùng mã. Đợt chung mới nhận danh mục và phân công đã thiết lập. Số đếm cục bộ có trước đó không chuyển sang đợt chung.
6. Khi cả hai đợt đã mở, mỗi người chọn **Chẵn · Trong nhà** hoặc **Lẻ · Ngoài kệ** khi vào kiểm. Hai nút trên danh sách thuốc cho phép đổi qua lại. Từng đợt giữ từ khóa và bộ lọc riêng trong tab hiện tại. Ở Lẻ, lọc tiếp theo tên người và kệ. **Tổng quan** có các nút **Chọn đợt kiểm**, **Xem phân công** và **Tải phân công Excel**.

Trong đợt chung, nhiều người có thể cùng nhập một thuốc ở mỗi vị trí. Mỗi người dùng tài khoản riêng hoặc tên khách khác nhau và chỉ nhập phần mình kiểm. Nếu A nhập 20 viên và B nhập 50 viên, tổng vị trí là 70. Khi A sửa thành 25, tổng là 75. Lọc theo người được phân công chỉ giúp tìm thuốc.

Trong **Đối chiếu**, nhập tệp tồn kho cùng kho để so tổng hai vị trí với **Tồn cuối ở cột J**. Chẳng hạn, 8 viên trong nhà và 2 viên ngoài kệ cho tổng 10 viên. Nếu cột J là 10 thì chênh lệch bằng 0. Chọn một thuốc có hai vị trí để mở đúng lượt cần kiểm lại. Khi chủ đợt nhập file, các máy cùng đợt tự nhận số tồn đã ghép. Tệp gốc ở lại trình duyệt đã nhập.

Trong báo cáo Excel, **Tổng hợp** giữ một dòng cho mỗi thuốc trong danh mục. **Thực kiểm** cộng những số đã nhập ở **Trong nhà** và **Ngoài kệ**. Kiểm tra cột **Trạng thái** để biết dòng nào còn thiếu. Ứng dụng tính **Chênh lệch** ngay từ vị trí đầu tiên có số đếm, kể cả trước khi mở đợt Lẻ. Nhãn **Tạm tính** cho biết còn vị trí chưa kiểm hoặc chưa phân công Lẻ. Nhập **0** nếu đã kiểm và không có thuốc. Để trống nếu chưa kiểm.

## Quản lý danh mục và phân nhóm

Mở **Tổng quan → Quản lý danh mục** trên điện thoại hoặc máy tính. Trước khi tạo đợt chung, chủ đợt có thể chỉnh danh mục cục bộ rồi chia sẻ danh sách đã phân nhóm với cả đội.

- **Thuốc** cho phép tìm theo tên hoặc mã, lọc theo nhóm và chuyển giữa **Đợt này**, **Tất cả mã** và **Đã chỉnh nhóm**. Chọn **Đổi nhóm** để áp dụng cho các lô và kệ cùng mã. Chọn **Khôi phục nhóm mặc định theo mã** để bỏ phân nhóm đã đặt cho mã đó.
- Chọn **Thêm thuốc** để nhập một mã mới hoặc chọn **Thêm vào đợt** từ danh mục chung. Nếu chưa biết tồn máy, để trống. Chỉ xóa được dòng chưa kiểm. Việc thêm hoặc xóa dòng chỉ áp dụng cho đợt hiện tại và giữ nguyên báo cáo tồn kho gốc.
- Trong **Nhóm**, chọn **Thêm nhóm**, **Đổi tên**, **Xem thuốc** hoặc **Xóa**. Xóa một nhóm chuyển các thuốc của nhóm đó sang **Khác** và giữ nguyên kết quả. **Khác** luôn được giữ làm nhóm mặc định.
- **Đăng nhập bằng email** để tự lưu nhóm và phân nhóm theo mã dược vào tài khoản. Trên máy khác, đăng nhập cùng email và mở **Quản lý danh mục**. Khi hiện **Đã đồng bộ**, bạn có thể nhập TON KHO MAU như thường lệ. Không cần chuyển tệp JSON để dùng phân nhóm. Nếu tệp danh mục có sẵn cột **Phân nhóm**, ứng dụng ưu tiên giá trị ghi rõ trên từng dòng.
- Nếu đã chỉnh nhóm trước khi đăng nhập, trên máy cũ chọn **Lưu nhóm vào tài khoản** một lần khi tài khoản chưa có phân nhóm. Kiểm tra đúng email trước khi xác nhận. Nếu không đăng nhập, thay đổi chỉ lưu trên trình duyệt hiện tại.
- Nếu mất mạng sau khi đã tải phân nhóm, thay đổi được giữ trên máy và gửi lại khi kết nối trở lại. Khi hai bản khác nhau, đọc thông báo và chọn **Dùng bản tài khoản** hoặc **Giữ bản trên máy**. Đợi hiện **Đã đồng bộ** trước khi chuyển sang máy khác.
- Với đợt chung đã tạo, danh mục chỉ cho xem. Mọi người dùng các nhóm của đợt đó. Chỉnh sửa cục bộ không thay đổi dữ liệu chung đã lưu.

## Dùng danh mục thuốc chung

Với tệp danh mục kiểm kê thông thường, mỗi dòng giữ thông tin sheet nguồn và kệ. PharmaCount tự tra thông tin theo mã dược và đối chiếu đơn vị tính. Số lô, hạn dùng, vị trí và tồn kho vẫn lấy từ từng dòng kiểm kê.

Dữ liệu công khai trong `catalog-data.js` chỉ gồm mã dược (B), tên dược (C), tên hoạt chất (E), hàm lượng (F), đơn vị tính (I), quy cách đóng gói (K) và hãng sản xuất (L). Không đưa workbook gốc vào kho mã. Giữ nguyên dấu câu, số 0 đầu và khoảng trắng bên trong mã khi cập nhật danh mục.

- Khi nhập đợt mới, ưu tiên quy cách đã có trong tệp kiểm kê hoặc đã nhớ trên máy. Ứng dụng chỉ tự quy đổi khi xác định được hệ số theo đúng đơn vị. Mở dòng thuốc để xem mô tả quy cách và hệ số đang tính.
- Nếu một hộp có các vỉ khác cỡ, chỉ dùng tổng số viên trong hộp khi xác minh được tổng. Đếm vỉ rời theo số viên thực tế.
- Đợt đang dùng giữ nguyên số đếm và hệ số đã lưu. Sau khi nhập danh mục kiểm kê, có thể chọn thêm danh mục riêng rồi bấm **Ghép thông tin thuốc và quy cách**.

Nhập kiểm kê hỗ trợ workbook .xlsx nhiều sheet, cả mẫu có Chẵn/Lẻ và mẫu có Số lô/Hạn dùng bỏ Chẵn/Lẻ. Giữ từng dòng nguồn và từng lô; sheet trống không tạo khu. Cột Chẵn/Lẻ không được dùng làm tồn máy. Trường không có trong file để trống; tồn máy chưa biết là `null`, không phải 0.

## Tổng quan và kiểm thuốc trên điện thoại

- Vòng giữa thể hiện tiến độ của toàn đợt. Chọn một nhóm ở **Tổng quan** hoặc dùng **Tất cả nhóm** trong **Kiểm** để xem các dòng thuộc nhóm đó. Bên cạnh bộ lọc nhóm, chọn trạng thái để tìm nhanh các dòng chưa kiểm hoặc chênh lệch.
- Khi nhập danh mục, PharmaCount tìm cột **Phân nhóm** theo tiêu đề, không phụ thuộc vị trí cột. Từng dòng dùng nhóm ghi trong file, kể cả **Khác**. Màn hình xem trước cho biết số dòng đã có nhóm. Kệ và lô vẫn được lưu riêng cho từng dòng.
- Khi ô nhóm trống hoặc tệp thiếu cột **Phân nhóm**, PharmaCount dùng bảng mặc định lấy từ `phannhom.xlsx`, Sheet2, cột B và O. Các nhóm gồm **Kháng sinh 1.1, 1.2, 1.3**, **Tiêu hóa 2.1, 2.2, 2.3**, **Tim mạch 3.1, 3.2, 3.3**, **4. Dịch**, **5. Tủ lạnh** và **Khác**. Mã trùng lấy dòng đầu, giữ khoảng trắng bên trong mã. Các lô và kệ của một mã vẫn được kiểm riêng. Nhóm cá nhân đã chỉnh được ưu tiên so với bảng mặc định.
- Cột trái chứa tên đợt, hai nguồn danh mục, số thuốc/nhóm, lần lưu gần nhất và nguồn Cục bộ/Đám mây. Cột phải xếp các thuốc có chênh lệch tồn kho lớn nhất lên đầu.
- Timeline ngang thể hiện các lượt **đã lưu thành công**: người kiểm → tên thuốc → số lượng/đơn vị. Tối đa 20 lượt hiển thị; cloud lọc trong 50 lượt gần nhất.
- Tìm theo tên thuốc tại **Tổng quan**, **Kiểm thuốc** và **Đối chiếu tồn kho**. Có thể gõ liền hoặc cách chữ, có dấu hoặc không dấu. Ví dụ, gõ `nuoccat` để tìm “Nước cất”. Có thể kết hợp tìm theo tên với nhóm và trạng thái.
- Dòng trên hiện tên thuốc và đơn vị tính. Dòng dưới hiện hàm lượng, hãng sản xuất, số lô và hạn dùng nếu có. Hàm lượng đã có trong tên được giữ nguyên và không lặp lại bên dưới.
- Chọn thuốc trong danh sách để mở bảng đếm trên điện thoại hoặc máy tính. Sau khi lưu thành công, bảng tự đóng và danh sách giữ nguyên từ khóa, bộ lọc và vị trí cuộn. Nếu đang lọc **Chưa kiểm**, dòng vừa lưu sẽ biến mất khỏi danh sách.
- Ô đếm để trống được tính là **0**. Chỉ khi bấm **Xác nhận đã đếm** thì dòng thuốc mới được ghi nhận là đã kiểm.
- Nếu bàn phím điện thoại thiếu dấu trừ, chọn ô cần nhập rồi mở **Máy tính**. Ví dụ, bấm **−** rồi **3** và **Nhập** để điền −3.
- Bấm **Máy tính** ở bên phải ô **Tổng thực kiểm** (hoặc **Số bạn đếm** khi kiểm chung). Kết quả hiện ngay khi nhập. Bấm **=** để tính tiếp từ toàn bộ kết quả. Ví dụ, `9 × 6 + 4 × 5 × 6` cho 174, bấm tiếp `= × 2` được 348.
- Chạm ô **Hộp**, **Vỉ** hoặc **Đơn vị lẻ** trước khi mở máy tính. Bấm **Nhập** để thay số trong ô đã chọn và giữ nguyên các ô khác. Mỗi lần mở bảng đếm, nếu chưa chọn ô nào thì kết quả vào **Đơn vị lẻ**. Chỉ kết quả nguyên mới điền được. Đóng máy tính bằng dấu × nếu muốn giữ số cũ.
- Kiểm tra **Số bạn đếm** trước khi xác nhận. **Tổng đã ghi của cả nhóm** là số đã được máy chủ xác nhận của mọi người. Bản nhập chưa lưu chưa được tính vào tổng.
- Chờ bảng nhập đóng và xem thông báo **Đã lưu trên máy chủ**, **Chờ đồng bộ** hoặc **Đã lưu trên thiết bị**. Nếu trình duyệt không thể giữ số trên máy, ghi lại số và giữ màn hình cho đến khi gửi được.

## Dữ liệu được lưu ở đâu?

| Loại dữ liệu | Nơi lưu | Khả năng chia sẻ |
|---|---|---|
| Đợt cục bộ đã xác nhận | LocalStorage của trình duyệt hiện tại | Không tự truyền sang điện thoại hoặc máy khác |
| Bản nhập chưa xác nhận | SessionStorage của thẻ đang mở | Chỉ khôi phục để kiểm tra và nhập tiếp |
| Đã xác nhận và đang chờ máy chủ | LocalStorage của trình duyệt đã gửi, theo người, đợt, dòng thuốc và mã thao tác | Tự gửi lại khi mở đúng đợt trên trình duyệt đó |
| Đợt chung đã xác nhận | PostgreSQL/Supabase qua RPC có kiểm quyền | Các thiết bị được cấp quyền mở cùng mã đợt sẽ nhận cùng dữ liệu |
| Báo cáo tồn kho đã nhập | Trình duyệt đã nhập và bản sao lưu JSON | Tệp gốc không tự đồng bộ sang các máy khác |

### Lưu cục bộ

`storage.js` chuẩn bị một bản dữ liệu mới, dùng Web Locks để tuần tự hóa ghi giữa các tab và chỉ đổi trạng thái đang dùng sau khi ghi thành công. Nếu tab khác đã lưu một phiên bản khác, ứng dụng báo xung đột; không âm thầm ghi đè số của tab đó. Cần mở qua HTTPS trên trình duyệt hỗ trợ Web Locks.

Trước khi thay một đợt cục bộ có dữ liệu hoặc mở đợt chung, ứng dụng giữ **một bản cục bộ trước đó** để có thể mở lại. Bản này không thay thế việc **Sao lưu JSON**. Xóa dữ liệu trang web vẫn có thể làm mất dữ liệu cục bộ và bản phục hồi.

Trước khi phục hồi bản sao lưu JSON, ứng dụng kiểm tra danh mục, ID, quy cách, số đếm, lịch sử và báo cáo tồn kho. Nhập/ghép danh mục và chỉnh quy cách cũng phải hoàn tất ghi cục bộ trước khi hiển thị trạng thái thành công.

### Bản nháp và mất kết nối

Bản nháp có thể được đề nghị khôi phục sau khi tải lại tab. Người kiểm phải xem lại và bấm xác nhận; khôi phục bản nháp không tạo một lượt kiểm. Nếu phiên bản số đếm hoặc quy cách đã đổi trên máy khác, ứng dụng yêu cầu xử lý xung đột trước khi lưu.

Trong đợt đám mây, chỉ số đã bấm **Xác nhận đã đếm** mới tự gửi lại. Khi thấy **Chờ đồng bộ**, bạn có thể kiểm thuốc khác, kể cả chuyển giữa Chẵn và Lẻ. Khi mạng trở lại, giữ trang mở hoặc vào lại đúng đợt bằng cùng tài khoản hay tên khách, cùng địa chỉ trang và cùng trình duyệt. Mỗi lượt gửi lại dùng mã thao tác ban đầu. Không nhập lại số đó bằng tên khác.

Mở **Chờ đồng bộ** để xem từng thuốc. Khi thấy **Cần kiểm tra**, bấm **Kiểm tra** và so với số hiện tại của mình trước khi quyết định. Nếu quy cách đổi, kiểm lại theo đơn vị mới. Máy chủ có thể đã nhận số dù điện thoại chưa nhận phản hồi. Chỉ số đã được máy chủ ghi nhận mới tính vào tổng trên máy chủ.

Trước khi chốt, yêu cầu mọi người kiểm tra máy của mình đã hết dòng chờ. Máy chủ không thể biết máy nào đang mất mạng và còn giữ số chưa gửi. Xóa dữ liệu trang, đóng phiên ẩn danh hoặc dùng trình duyệt khác có thể làm mất quyền truy cập các dòng này.

## Cách nhiều máy cùng làm việc

Các máy phải mở **cùng một đợt đám mây**. Cùng nhập một file Excel ở chế độ Cục bộ trên hai máy tạo hai bộ dữ liệu độc lập.

- Chủ đợt nhập danh mục → tạo đợt chung → cấp quyền email hoặc tạo link khách.
- Thành viên đăng nhập đúng email được mời và chọn đợt trong danh sách hoặc mở liên kết mời. Liên kết thành viên chứa mã đợt không tự cấp quyền.
- Mỗi người có một phần số đếm. Ví dụ người A nhập 20, người B nhập 30 thì tổng là 50. A nhập lại 25 thì tổng thành 55; lượt 20 vẫn còn trong lịch sử.
- Hai thiết bị cùng sửa phần số đếm của **cùng một người** phải kiểm phiên bản. Bản nhập dựa trên số cũ bị báo xung đột. Người kiểm chủ động nạp số mới hoặc xác nhận giữ phần đang nhập sau khi đã xem lại.
- Với khách nhập tên, tên được chuẩn hóa trong cùng đợt. Hai người khác nhau cần dùng tên phân biệt; cùng tên được xem là cùng phần đóng góp.
- Bản nhập giữ nguyên quy cách lúc mở. Nếu hệ số hoặc đơn vị đã đổi trên máy khác, máy chủ từ chối bản nhập cũ để tránh diễn giải lại số hộp/vỉ theo quy cách mới.
- Mỗi thao tác có operation ID. Gửi lại thao tác đã được máy chủ nhận không tạo thêm một lượt, kể cả sau khi quy cách đổi hoặc đợt được chốt.
- Realtime báo có thay đổi; polling đọc `pc_inventory_count_snapshot` là phương án dự phòng. Snapshot gồm tổng từng dòng và phần của người đang kiểm, phân trang 750 dòng. Điện thoại khách tự cập nhật sau mỗi 5 đến 6,5 giây khi trang đang mở và có mạng. Trong khi lướt, danh sách chờ đến lúc dừng rồi mới hiện thay đổi và giữ vị trí thuốc đang xem nếu dòng đó vẫn còn trong bộ lọc. Không dùng một cursor ID toàn cục để bỏ qua các giao dịch hoàn tất muộn.
- Chỉ chủ đợt được chốt từ Tổng quan, kể cả khi còn dòng chưa kiểm. Sau chốt, máy chủ khóa việc thêm/sửa số đếm; người được cấp quyền vẫn xem/xuất được.

## Lịch sử, Excel và đối chiếu tồn kho

**Lịch sử nhập → Xuất Excel lịch sử** xuất toàn bộ lượt được phép xem, kể cả các trang chưa mở và mọi lần nhập lại. Khách chỉ xuất phạm vi lịch sử mà tài khoản khách hiện tại được phép đọc.

Mỗi lượt giữ thời gian, người kiểm, số nhập, quy cách lúc lưu, tổng lúc lưu và ghi chú. Lịch sử nối thêm lượt mới. Khi đổi quy cách, các trường phục vụ tính tổng hiện tại có thể được cập nhật, nhưng bản ghi gốc dùng cho lịch sử vẫn giữ số/quy cách cũ. Các lượt đời cũ thiếu snapshot được ghi rõ; không tái tạo các lượt đã mất.

Thao tác xuất lịch sử chỉ đọc. Nếu tải một trang lỗi hoặc đổi đợt/tài khoản giữa chừng, không xuất file thiếu. Excel giữ mã/lô có số 0 đầu và các số quá giới hạn chính xác của Excel ở dạng văn bản.

Báo cáo tổng hợp chụp danh mục và kiểm lại phiên bản quy cách/trạng thái chốt trước và sau khi tải số đếm. Nếu có thay đổi giữa chừng, báo cáo bị hủy để cập nhật và xuất lại; tổng dùng số đã được máy chủ xác nhận.

Khi nhập danh mục có tồn hoặc nhập báo cáo tồn kho vào đợt đang mở, **Kiểm** tự bật đối chiếu. Trên điện thoại, chạm vào ô **Tìm thuốc** hoặc vuốt danh sách lên để đưa ô tìm kiếm lên đầu màn hình. Danh sách chỉ hiện chênh lệch bên dưới thông tin nhận diện thuốc, kèm số lệch hôm trước nếu có. Mở thuốc để xem tồn máy và chi tiết số đếm. Khi chủ đợt tạo đợt chung hoặc nhập báo cáo mới, cả nhóm, kể cả khách, nhận số tồn đã ghép. Chủ đợt có thể tắt hiển thị. Nhập báo cáo mới sẽ bật lại. Chỉ chủ đợt có thể thay số đối chiếu chung.

Trong màn hình nhập số, **Chẵn** và **Lẻ** hiện tổng cùng phần đã lưu mới nhất của từng người ở mỗi vị trí. **Tổng đã lưu** nằm bên phải hai dòng này. Ví dụ Long 400 và Trinh 200 cho Chẵn 600, Huy 13 và Bích 25 cho Lẻ 38. Tổng đã lưu là 638. Khách thấy tên tham gia, tài khoản email được ghi bằng nhãn thay cho địa chỉ. Mỗi người chỉ sửa phần của mình. Chưa đếm được tạm tính bằng 0 để đối chiếu. Tồn 50 sẽ hiện thiếu 50, tiến độ vẫn là **Chưa kiểm**. Nhập 0 và xác nhận nếu đã đếm thực tế bằng 0.

Khi nhập số, chênh lệch dự tính bằng tổng mới trừ tồn máy. Tổng mới dùng số đang nhập thay cho phần đã lưu trước đó của chính bạn. Bấm **Xác nhận đã đếm** để lưu. Nếu một số tồn cuối ứng với nhiều dòng, kết quả tạm tính bằng tổng đã kiểm trừ số tồn cuối và tự cập nhật khi có thêm số đếm.

Khi đối chiếu báo cáo mới, PharmaCount dùng tên đầy đủ trong tệp nguồn, hàm lượng đã tra và các mã dược của từng dòng đã gộp để tìm các lô, kệ tương ứng trong danh mục. Ứng dụng chỉ tính chênh lệch khi xác định được các dòng khớp, đúng đơn vị và có số tồn. Dòng chưa đếm giữ trống số thực kiểm trong Excel.

Từ **Tổng quan** hoặc **Đối chiếu tồn kho**, chạm vào dòng cần kiểm lại. Nếu chỉ có một dòng trong danh mục khớp mã và lô, ứng dụng mở ngay bảng đếm. Nếu có nhiều lô hoặc kệ, chọn đúng vị trí trước khi nhập. Dòng không khớp mã/lô không mở bảng đếm. Lưu thành công sẽ tự đưa bạn về màn hình đã mở dòng đó, giữ nguyên từ khóa và bộ lọc. Nếu còn số chưa lưu, ứng dụng giữ bạn ở màn hình kiểm thuốc.

## Cài kiểm thử và xuất bản

Chạy các lệnh sau từ thư mục gốc với Node.js 22 trở lên. Đặt `CHROMIUM_PATH` theo vị trí Chrome hoặc Chromium trên máy.

    npm ci --prefix pharmacount
    node --test pharmacount/tests/*.test.cjs
    CHROMIUM_PATH=/usr/bin/chromium node --test pharmacount/tests/mobile.browser.cjs
    python3 -m unittest discover -s pharmacount/tests -p 'test_*.py' -v

Dependency kiểm thử PostgreSQL cục bộ là **@electric-sql/pglite 0.6.1**, khóa trong `pharmacount/package-lock.json`. Nó không được đưa vào website. Test SQL thực thi migration/RPC trên PostgreSQL/WASM, với Auth claims và quyền mặc định của Supabase được mô phỏng.

Kiểm thử trình duyệt dùng Playwright và hai phiên Chromium độc lập để mô phỏng hai khách cùng đợt. Kịch bản kiểm tra cập nhật định kỳ, mất mạng, kết nối lại và gửi lại khi mất phản hồi. Một kịch bản riêng kiểm tra chọn lô/kệ và bộ lọc đối chiếu tồn kho. SDK Supabase gọi máy chủ cục bộ mô phỏng Auth và PostgREST. Các hàm SQL chạy trên PGlite. Phạm vi này chưa bao gồm điện thoại thật, Supabase trực tuyến hay kết nối Realtime.

`web/build.py` chỉ phát hành các tệp giao diện và mã chạy trong trình duyệt được liệt kê ở `copy_pharmacount`, gồm `previous.js` để tra báo cáo hôm trước. SQL, dữ liệu kiểm thử, node_modules và tài liệu không được đưa vào bản web. Ứng dụng còn dùng SheetJS/Supabase SDK từ CDN nên chưa có chế độ khởi động ngoại tuyến hoàn toàn.

## Điều kiện cập nhật bản cloud này

Cài `supabase-count-stock.sql` để chủ đợt có thể bật và tắt đối chiếu khi kiểm chung. Áp dụng thêm `supabase-previous-report.sql` để chia sẻ báo cáo hôm trước.

**Phải áp dụng `supabase-count-consistency.sql` sau `supabase-count-receipt.sql` trước khi dùng frontend mới để lưu đợt chung.** Thứ tự đầy đủ và cách kiểm hai máy nằm trong [OPERATIONS.md](OPERATIONS.md). Sau cập nhật, các tab cũ cần tải lại vì lưu mới phải gửi snapshot quy cách.

Xem kết quả theo từng commit trong [GitHub Actions](https://github.com/nhatlong12311/long-pharmadesk/actions/workflows/pharmacount-check.yml). [AUDIT.md](AUDIT.md) ghi lại phạm vi đợt rà soát ngày 05/12/2026.
