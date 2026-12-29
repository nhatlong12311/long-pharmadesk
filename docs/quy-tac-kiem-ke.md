# Quy tắc lập danh sách kiểm kê hằng ngày

## Lập danh sách thuốc

1. Đọc sheet `kiemke` của mẫu KK hằng ngày, lấy các dòng tên thuốc dưới tiêu đề **Tên thuốc** theo thứ tự trên phiếu. Các sheet khác không thuộc danh sách.
2. Với từng thuốc, tìm ứng viên trong danh mục theo tên dược (cột C) và hàm lượng (cột F). Lấy mã thông tư ở cột P, đối chiếu với **STT** trong file tồn. Kiểm tra hàm lượng, dạng dùng, đơn vị tính và quy cách trước khi chọn, nhất là thuốc có tên gần giống. Có thể chọn nhiều STT cho một thuốc khi chúng cùng mặt hàng kiểm và cùng đơn vị đếm.
3. Trong **Thêm/Xóa → Thêm từ mẫu KK**, chọn thuốc và các STT đã xác nhận. Với thuốc mới ngoài mẫu, chọn **Thêm** để tạo thuốc rồi vào **Tên và mã STT** để ghép mã. Tên hiển thị có thể sửa độc lập với STT.
4. Khi thay mẫu cho các lần sau, cập nhật mảng `sampleDrugs` trong `pages/stock.js` theo thứ tự của sheet mới. Mỗi dòng gồm `name`, `unit`, danh sách mã ứng viên `codes` và nhãn `labels` theo cùng thứ tự. Mã chưa thấy trong file tồn có thể ghi rõ trong nhãn. Chỉ ghép các mã người dùng xác nhận. Việc thêm mẫu không tự tạo thuốc trong sổ.

## Kiểm trên điện thoại

- Chạm vào thẻ thuốc để nhập số. Nút **⋯** mở các mục **Nhập kho**, **Ghi chú** và **Sửa tên và mã STT**. Sau khi chốt ngày, nút này chỉ mở ghi chú để xem.
- Bấm **Máy tính** để cộng, trừ, nhân hoặc chia. Bấm **Lưu** để thay số ở ô **Ngoài kệ** hoặc **Tồn thực tế** với thuốc chỉ kiểm tổng. Các ô trong nhà được giữ nguyên. Bấm **Ghi** để lưu lượt kiểm vào sổ.
- Khi sổ xác nhận số vừa ghi, phiếu tự đóng và thông báo hiện trong 2,5 giây. Nếu chưa nhận được phản hồi, giữ nguyên số và bấm **Ghi** lại khi có mạng. Muốn đổi số, đóng phiếu rồi kiểm tra số đã lưu trước khi nhập lại, nhất là khi nhận hàng từ kho chính.
- Máy tính nhận kết quả từ 0 đến 999.999.999, tối đa 3 chữ số thập phân. Có thể bấm **=** để tính tiếp từ kết quả. Đóng máy tính bằng **×** để giữ số cũ.
- Khi đã có cả tồn máy và số kiểm, thẻ hiện số lượng khớp hoặc số thừa, thiếu. **Kho chính** chỉ hiện khi đã nhận số lượng lớn hơn 0 trong ngày.

## Chỉnh tên và ghép mã

- Vào **Thêm/Xóa → Quản lý danh mục** để tìm và sửa nhiều thuốc cùng lúc.
- Bấm **Sửa** cạnh mã STT trên thẻ thuốc hoặc vào **Tên và mã STT** rồi chọn thuốc. Sửa tên và tìm theo mã hoặc tên dược. Có thể nạp file danh mục để tìm trong cột C và F theo mã cột P. Bấm vào kết quả để thêm mã, hoặc gõ mã mới rồi chọn **Thêm mã**. Dấu × chỉ gỡ mã khỏi thuốc đang sửa.
- Có thể chuyển qua nhiều thuốc trước khi bấm **Ghi**. Số trên nút Ghi là số thuốc đã sửa. Muốn chuyển một mã sang thuốc khác, gỡ mã bên thuốc cũ và thêm vào thuốc mới trong cùng lượt. Đóng mà chưa ghi sẽ bỏ các sửa đổi.
- Bấm **Ghi** để lưu tên và mã dùng chung cho cả khoa. Khi thay đổi nhóm mã STT, sổ ngừng đối chiếu tồn máy cũ của thuốc ở các ngày còn được sửa. Số đếm, nhập kho chính và phiếu đã chốt vẫn giữ nguyên. Đổi tên hoặc sắp xếp lại cùng các mã không làm mất kết quả.
- Nếu thấy **Chờ ghép mã STT**, kiểm tra tên thuốc trong file kho rồi ghép đúng mã. Khi thấy **Cần nhập lại file tồn**, nhập file của ngày đang xem để đối chiếu và chốt. Tồn máy chưa rõ được hiển thị bằng dấu **—**.
- **Cefopefast 2g** và **Cefoperazone 2000** là hai mặt hàng riêng. Mẫu không gán sẵn mã cho Cefopefast. Nếu file dùng chung một mã cho cả hai tên, cần kiểm tra lại trước khi ghi.
- Nếu máy đang lưu tên và mã cũ, chọn **Xem lại tên và mã cũ trên máy** để đưa vào bản nháp. Soát các thuốc có dấu • rồi bấm **Ghi** nếu cần dùng chung.
- Mọi người đã vào sổ có thể chọn **Nhập kho** trên thẻ thuốc để ghi số vừa nhận hoặc dùng **Nhập từ kho chính** để nhập từ file cho ngày đang mở. Trên điện thoại và máy tính đều có thể xem Tồn máy và số thừa hoặc thiếu theo đơn vị của thuốc. Chỉ tính lệch khi đã có cả số thực đếm và tồn máy.

## Áp dụng khi nhập file tồn hằng ngày

- Gộp các dòng theo STT. Cộng riêng **Nhập** và **Tồn cuối** cho mỗi mã. Dòng thiếu STT được đếm và bỏ qua.
- Với mỗi thuốc, lấy các STT đã lưu có mặt trong file và cùng đơn vị tính. Cộng mỗi STT một lần. Một mã không được dùng cho hai thuốc. Mã ngoài file vẫn được giữ cho lần sau. Nếu mã trong file khác đơn vị tính, kiểm tra lại trước khi ghi.
- Trong phần xem trước, chọn **Thêm mã** để tìm mã cùng đơn vị. Ghép lần đầu tại đây cần file danh mục có mã tương ứng. Có thể nạp danh mục sau file tồn mà vẫn giữ các lựa chọn. Thuốc vắng trong file STT giữ nguyên số đã lưu. Nếu chủ động gỡ mã cuối cùng khi xem trước file tồn rồi bấm **Ghi**, sổ vẫn lưu thao tác gỡ mã.
- **Nhập từ kho chính → Nhập từ file** dùng STT và Nhập, không cần Tồn cuối. Nhập lại file kho chính sẽ thay tổng nhận trong ngày của từng thuốc khớp. Nếu nhập tay, chỉ ghi số vừa nhận thêm.
- **Tồn máy** bằng tổng **Tồn cuối** của các STT đã chọn. Chỉ số nhận qua **Nhập từ kho chính** được tính vào kho. Số nhập trả không tham gia phép tính. Với thuốc kiểm riêng ngoài kệ và trong nhà, số nhận kho chính cộng vào tồn trong nhà một lần.
- **Tồn thực tế** chỉ nhập một số cho Fentanyl Kalceks 0.1mg/2ml, Fentanyl 2ml Braun, Morphin 10mg/ml A, Morphin 30mg viên, Opiphine 10mg/ml, Pethidine 100mg/2ml, Diazepam 10mg/2ml VN, Diazepam 5mg, Ephedrine 30mg/ml, Ephedrine 3mg/ml 10ml, Etomidate-Lipuro 2mg/ml, Seduxen 5mg, Zodalan 5mg/1ml và FLEXBUMIN. Ghi lại sẽ thay số đã kiểm trong ngày. Nhận kho và sửa file nhập không làm thay đổi số thực đếm. Dữ liệu đã ghi theo hai vị trí trước đây vẫn hiển thị tổng cũ.
- Với các thuốc khác, **Tồn TT** bằng tồn trong nhà cộng số đếm ngoài kệ. Phiếu in và Excel lấy tên thuốc, Tồn TT, Tồn máy và ghi chú. Phiếu in có thêm cột **Chênh lệch** bằng Tồn TT trừ Tồn máy. Số dương là thừa, số âm là thiếu, 0 là khớp. Nếu chưa kiểm hoặc thiếu số tồn, cột này hiện dấu “—”.
- Khi sửa điều chỉnh trong nhà, số mới thay cho điều chỉnh trước đó của cùng ngày. Ví dụ tồn gốc 500, nhập −50 được 450, sửa thành −65 được 435.

## In thử trước khi chốt ngày

- Sau khi ghép trạm, chọn ngày cần xem và bấm **In thử** cạnh **Chốt ngày**. Xác nhận gửi một bản A4 đến máy in kho. Bạn vẫn có thể nhập và sửa số kiểm kê.
- Phiếu mang dòng **IN THỬ — CHƯA CHỐT NGÀY**, lấy số liệu đã lưu tại thời điểm gửi. Ô chưa có số hiện **—**. Số đếm của hôm trước không được dùng thay số hôm nay.
- Khi trạm chưa nhận lệnh, có thể chọn **Hủy in thử**. Lệnh đang chờ tự hết hạn sau 2 phút và bị hủy nếu chốt ngày, đổi trạm hoặc ngắt kết nối. Lệnh đã nhận có thể vẫn ra giấy.
- Kiểm tra bản giấy ở kho trước khi thử thêm. Khi chốt ngày, sổ vẫn tạo phiếu chính thức riêng với số liệu tại thời điểm chốt.

## Cần kiểm lại

Bấm **Cần kiểm lại** để xem thuốc có mức chênh lệch thay đổi so với ngày liền trước. Ví dụ, hôm qua thừa 2 và hôm nay khớp thì cần kiểm lại. Nếu cả hai ngày đều thiếu 1, thuốc vẫn ở **Chênh lệch** nhưng không nằm trong **Cần kiểm lại**.

Chỉ so sánh cùng thuốc, cùng đơn vị và đủ số liệu của cả hai ngày. Dùng bộ lọc **Chưa kiểm** để xem thuốc chưa nhập số đếm. Tùy chọn **Hiện thêm** cho phép xem kèm thuốc có tồn máy chưa kiểm mà không cộng vào số trên thẻ xanh dương.

Biểu đồ và đối chiếu chỉ dùng dữ liệu tạm của ngày đang xem và sáu ngày liền trước. Đổi ngày sẽ bỏ dữ liệu tạm ngoài khoảng này. Sổ đã lưu và số Trong nhà chuyển từ lần ghi trước vẫn được giữ nguyên.

## Tự in khi chốt ngày

1. Trên máy kho, chọn **Tải trạm in Windows V1.9** ở trang vào Sổ TT hoặc trong **Máy in kho**. Chờ hết lệnh rồi thoát trạm cũ. Giải nén vào thư mục mới và mở `Mo_tram_in_ngam.cmd` bằng tài khoản Windows đang dùng để in phiếu mượn. Kiểm tra máy in đã chọn và bật lại khởi động cùng Windows.
2. Khi nâng cấp trên cùng máy và tài khoản Windows, trạm dùng lại kết nối cũ. Nếu chưa ghép trạm, trong Sổ TT chọn **Máy in kho → Tạo mã kết nối**. Trên máy kho, nhấp chuột phải vào biểu tượng trạm cạnh đồng hồ, chọn **Kết nối kiểm kê TT** rồi dán mã. Mã dùng một lần trong 10 phút. Người có phiên đăng nhập Sổ TT có thể đổi hoặc ngắt trạm dùng chung, nên chỉ giao mã cho người phụ trách máy kho.
3. Sau khi ghép, **Chốt ngày → Chốt và in** khóa số liệu và xếp một phiếu A4 dọc vào hàng đợi. Chốt lại cùng ngày, tải lại trang hay mở sổ ở máy khác không tạo thêm lệnh. Ngày đã chốt trước khi ghép vẫn in tay được.
4. Khi trạm tắt hoặc mất mạng, lệnh sẽ chờ. Nếu cần in ngay trên máy mình, chọn **In tại đây** và xác nhận hủy lệnh chờ ở kho. Nếu trạm đã nhận lệnh, đợi báo kết quả. Khi trạm báo đã gửi, hãy kiểm tra giấy và hàng đợi Windows trước khi chọn **Gửi in lại cho trạm**. Với ngày đã chốt, trạm từ V1.8 tính chênh lệch từ số tồn trên phiếu đã lưu. Không cần chốt lại.
5. **Ngắt kết nối** sẽ hủy các lệnh chưa nhận. Phiếu đang xử lý có thể vẫn ra giấy. Khi đổi trạm, các lệnh đang chờ sẽ chuyển sang trạm mới sau khi nhập mã thành công. Phiếu đã được trạm cũ nhận cần đối chiếu trước khi in lại.

## Cập nhật trạm in dùng chung

V1.8 trở về trước cần nâng cấp thủ công một lần. Trên cùng tài khoản Windows, giữ lại thư mục cài V1.9 và chọn lại **Bật khởi động cùng Windows** nếu đang dùng tính năng này. Khi đăng nhập lần sau, Windows sẽ mở đúng trạm mới.

Từ V1.9, trạm kiểm tra bản phát hành có chữ ký sau khi mở khoảng một phút, sau đó mỗi 6 giờ. Nhấp chuột phải vào biểu tượng cạnh đồng hồ để xem phiên bản, chọn **Kiểm tra cập nhật** hoặc bật, tắt **Tự cập nhật khi trạm rảnh**. Khi tải lỗi, trạm tiếp tục dùng bản đang chạy và thử lại sau 30 phút.

Trạm chờ cả phiếu mượn và phiếu kiểm kê xử lý xong, kể cả lệnh đang chờ xác nhận. Nếu có cảnh báo, hãy đối chiếu giấy và xử lý cảnh báo trước. Đóng cửa sổ cấu hình để trạm tự chuyển phiên bản. Trạng thái tạm dừng, máy in và kết nối hai sổ được dùng lại.

Xem [quy trình phát hành cho người bảo trì](cap-nhat-tram-in.md).

## Tạo lại bảng gợi ý từ ba file Excel

Chạy lệnh dưới đây với Python có thư viện `openpyxl`. Bảng CSV giữ thứ tự mẫu, ưu tiên các ứng viên có nhiều từ trùng trong tên dược và đánh dấu mã có trong file tồn. Bỏ qua các từ chỉ hàm lượng hoặc dạng dùng khi tìm theo tên. Một số tên dài có thêm một hoặc hai chữ cái ở cuối cũng được đưa vào để kiểm tra thủ công. Dùng hàm lượng, đơn vị và quy cách để duyệt các ứng viên trước khi đưa vào sổ. Với tên viết tắt hoặc sai chính tả, tra thêm trong danh mục.

```sh
python scripts/goi-y-stt.py "KK hang ngay.xlsx" "danh muc(1).xlsx" "tonkho.xlsx" > goi-y-stt.csv
```
