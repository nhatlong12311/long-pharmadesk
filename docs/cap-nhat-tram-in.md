# Phát hành bản cập nhật trạm in chung

Trạm Windows phục vụ cả Sổ mượn thuốc và Sổ TT. Giữ nguyên khóa chạy một phiên, cách lưu cấu hình, tệp lệnh chờ, giao thức xác nhận và đường dẫn trình khởi động. Bản cập nhật thay tiến trình xử lý phiếu. Trình khởi động từ bộ cài đầu tiên vẫn xác minh chữ ký và chọn bản chạy sau mỗi lần đăng nhập.

## Kiểm kê từ V1.10

- V1.10 ghi **KIỂM KÊ THUỐC UNG THƯ** hoặc **KIỂM KÊ HÀNG NGÀY** trên từng trang và dùng tiêu đề kèm ngày cho tên tài liệu trong hàng đợi Windows. Cả hai dùng cùng trạm với Sổ mượn thuốc.
- Với lệnh cũ thiếu nhãn sổ, trạm đối chiếu mã phiên bản của đúng lệnh đã nhận qua `printStatus`. Khi in thử hoặc thiếu mã khớp, trạm so sánh toàn bộ tên thuốc, kể cả tên trùng, với hai danh sách cùng ngày qua `stockDay`. Các truy vấn đọc này chỉ gửi ngày và tùy chọn lấy phiên bản. Kết quả không phân biệt được hai sổ sẽ chuyển sang cần kiểm tra.
- Khi mạng hoặc máy in tạm thời gián đoạn, trạm chờ rồi thử lại. Nếu Windows báo lỗi máy in, trạm chờ trước khi nhận phiếu kiểm kê mới. Lệnh đã chuyển cho Windows chỉ được xác nhận lại. Hãy kiểm tra hàng đợi và giấy trước khi in thêm.
- Trạng thái tạm dừng vẫn được giữ khi nâng cấp. Nếu V1.9 đã tạm dừng do mất kết nối máy in, chọn **Tiếp tục nhận phiếu** một lần. Khi mã ghép đã bị thu hồi, cần ghép lại.

## Chuẩn bị

1. Giữ khóa ký RSA riêng trong kho bí mật của đơn vị, có bản sao lưu riêng và giới hạn quyền đọc. Chỉ đưa khóa công khai vào mã nguồn. Mất khóa riêng sẽ cần cài lại thủ công để đổi khóa tin cậy. Không dùng khóa kết nối máy in để ký.
2. Tăng phiên bản ba thành phần trong `scripts/station/Updates.cs` và thuộc tính AssemblyVersion tương ứng trong `scripts/tt-station-print.patch` (thành phần thứ tư bằng 0). Cập nhật tên phiên bản ở bộ cài, giao diện, hướng dẫn và kiểm thử. Duyệt mã nguồn mới, chuẩn hóa CRLF và cập nhật SHA-256 của ba tệp trong `scripts/build-pages.py`. Giữ tương thích với .NET Framework và C# 5.
3. Dùng máy phát hành tin cậy có Python 3, Git, OpenSSL và trình biên dịch C# cho .NET Framework. Đặt biến `STATION_KEY` trỏ tới tệp khóa riêng nằm ngoài cây mã nguồn. Chạy từ thư mục gốc của nhánh Sổ TT.

```sh
python3 scripts/station/release.py --sign "$STATION_KEY" --compiler mcs
python3 scripts/build-pages.py dist/kiem-ke-tt
```

Lệnh đầu tạo tệp thực thi và `stable.json` trong `scripts/station/release`. Chữ ký RSA SHA-256 của trạm xác thực kênh, phiên bản và SHA-256 của tệp thực thi. Windows có thể yêu cầu phê duyệt riêng theo chính sách của đơn vị. Lệnh thứ hai xác minh chữ ký, mã băm nguồn trong ZIP và tệp thực thi trước khi xuất bản. GitHub Pages chỉ cần khóa công khai.

## Kiểm tra trước khi đưa lên máy kho

- Giải nén ZIP mới vào thư mục thử nghiệm. Biên dịch `TramInNgam.cs` cùng từng tệp kiểm thử với các thư viện như trong `Mo_tram_in_ngam.cmd`. Chọn điểm vào bằng `/main:StockStationDelta`, `/main:StockOncology`, `/main:StockReconnect`, `/main:StockUpdateIdle` hoặc `/main:StockUpdate` tương ứng. Dùng phiên Windows thử nghiệm hoặc Mono với màn hình ảo cho WinForms.
- Chạy `StockUpdate` với đối số là đường dẫn thư mục `dist/kiem-ke-tt/print-station`. Lặp lại với bản sao tạm của mã nguồn có hằng `StationUpdates.Current` thấp hơn bản phát hành để kiểm tra chuyển phiên bản và quay lui. Không đóng gói bản sao thử nghiệm.
- Thử lại luồng phiếu mượn có QR và kiểm kê A4, gồm các trường hợp đang in và chờ xác nhận. Thử trên máy Windows kiểm thử với đúng chính sách của kho trước khi triển khai diện rộng.
- Chỉ đưa mã, khóa công khai, bản kê và tệp thực thi công khai đã kiểm tra lên nhánh Sổ TT. Cập nhật mã commit của Sổ TT trong `web/build.py` trên `main`. Sau khi Pages triển khai, đối chiếu lại `stable.json`, tệp thực thi và ZIP từ `kiem-ke-tt/print-station/`.

Nếu tệp không hợp lệ, không mở được hoặc tiến trình mới thoát với mã lỗi trong phút đầu, trình khởi động có thể quay lại bản trước. Phát hành bản sửa với số phiên bản cao hơn. Không thay nội dung một bản đã phát hành. Khi xử lý sự cố, kiểm tra `station-launch.log` và `station.log` trong thư mục dữ liệu trạm. Giữ nguyên cấu hình và các tệp lệnh in.
