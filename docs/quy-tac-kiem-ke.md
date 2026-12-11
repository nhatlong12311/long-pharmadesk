# Quy tắc lập danh sách kiểm kê hằng ngày

## Lập danh sách thuốc

1. Đọc sheet `kiemke` của mẫu KK hằng ngày, lấy các dòng tên thuốc dưới tiêu đề **Tên thuốc** theo thứ tự trên phiếu. Các sheet khác không thuộc danh sách.
2. Với từng thuốc, tìm ứng viên trong danh mục theo tên dược (cột C) và hàm lượng (cột F). Lấy mã thông tư ở cột P, đối chiếu với **STT** trong file tồn. Kiểm tra hàm lượng, dạng dùng, đơn vị tính và quy cách trước khi chọn, nhất là thuốc có tên gần giống. Có thể chọn nhiều STT cho một thuốc khi chúng cùng mặt hàng kiểm và cùng đơn vị đếm.
3. Trong **Thêm/Xóa → Thêm từ mẫu KK**, chọn thuốc và các STT đã xác nhận. Với thuốc mới ngoài mẫu, chọn **Thêm** để tạo thuốc rồi vào **Tên và mã STT** để ghép mã. Tên hiển thị có thể sửa độc lập với STT.
4. Khi thay mẫu cho các lần sau, cập nhật mảng `sampleDrugs` trong `pages/stock.js` theo thứ tự của sheet mới. Mỗi dòng gồm `name`, `unit`, danh sách mã ứng viên `codes` và nhãn `labels` theo cùng thứ tự. Mã chưa thấy trong file tồn có thể ghi rõ trong nhãn. Chỉ ghép các mã người dùng xác nhận. Việc thêm mẫu không tự tạo thuốc trong sổ.

## Áp dụng khi nhập file tồn hằng ngày

- Gộp các dòng theo STT. Cộng riêng **Nhập** và **Tồn cuối** cho mỗi mã. Dòng thiếu STT được đếm và bỏ qua.
- Với mỗi thuốc, lấy các STT đã lưu có mặt trong file và cùng đơn vị tính. Cộng mỗi STT một lần. Một mã không được dùng cho hai thuốc trong cùng lần nhập.
- **Tồn máy** bằng tổng **Tồn cuối** của các STT đã chọn. **Nhập trả** bằng tổng **Nhập** của các mã đó trừ số nhận từ kho chính của thuốc trong cùng ngày. Số nhận kho chính cộng vào tồn trong nhà một lần.
- **Tồn TT** bằng tồn trong nhà cộng số đếm ngoài kệ. Khi chốt ngày, phiếu in và Excel lấy tên thuốc, Tồn TT, Tồn máy và ghi chú.
- Tên hiển thị và các STT sửa ở mục **Tên và mã STT** được lưu theo ID thuốc trong trình duyệt. Lần nhập sau trên cùng trình duyệt tự nạp các mã đã ghép. Máy khác có thể có cấu hình riêng.

## Tạo lại bảng gợi ý từ ba file Excel

Chạy lệnh dưới đây với Python có thư viện `openpyxl`. Bảng CSV giữ thứ tự mẫu, liệt kê các ứng viên có chung từ trong tên và đánh dấu mã có trong file tồn. Dùng hàm lượng, đơn vị và quy cách để duyệt các ứng viên trước khi đưa vào sổ. Với tên viết tắt hoặc sai chính tả, tra thêm trong danh mục.

```sh
python scripts/goi-y-stt.py "KK hang ngay.xlsx" "danh muc(1).xlsx" "tonkho.xlsx" > goi-y-stt.csv
```
