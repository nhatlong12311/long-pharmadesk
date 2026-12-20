# Phát hành PharmaCalc trên portfolio

Khi có thay đổi trên `main` của [PharmaCalc](https://github.com/nhatlong12311/PharmaCalc), [GitHub Actions](https://github.com/nhatlong12311/PharmaCalc/actions/workflows/portfolio.yml) tự tạo bản web từ mã nguồn, chạy bộ kiểm thử và kiểm tra cả hai phiên bản bằng Chrome. Chỉ công việc phát hành cuối cùng có quyền ghi vào repo PharmaCalc. Nó đẩy các tệp web và `release.json` vào nhánh `portfolio-release` trong một lần cập nhật. Dữ liệu chuyên luận và các tệp kích hoạt không được đưa vào nhánh này.

Vercel phục vụ các đường dẫn cũ qua `api/calc.py`. Mỗi tiến trình kiểm tra bản phát hành khi có yêu cầu, cách nhau ít nhất 60 giây. Bộ nhớ đệm của GitHub và Vercel có thể khiến bản mới xuất hiện muộn vài phút. `/pharmacalc/version` cho biết mã commit và số byte của bản đầy đủ. Mã commit cũng có trong thẻ `meta` tên `pharmacalc-revision` của tệp tải về.

Các tệp được lấy từ đúng commit được chỉ định và đối chiếu SHA-256. Thư viện được ghép từ bản dự phòng trên Vercel, có kiểm tra danh mục và từng nhóm chuyên luận. Khi cập nhật thất bại, máy chủ giữ bản đã kiểm tra trong bộ nhớ hoặc dùng bản dự phòng đi kèm lần triển khai Vercel gần nhất. Mọi thay đổi của bộ dữ liệu thuốc cần được kiểm tra lại trước khi đổi các mã đối chiếu trong `pharmacalc.py`.

Để xem lỗi, mở lần chạy mới nhất trong Actions. Sau khi khắc phục, có thể chạy lại trên `main`. Để quay về mã cũ, dùng một commit hoàn tác trên `main`. Khi thay đổi giao diện tích hợp, nên cập nhật bộ chuyển đổi trong repo portfolio trước và giữ khả năng đọc bản đang phát hành.

Các lệnh dưới đây kiểm thử từ thư mục gốc của repo portfolio.

```sh
python -m unittest discover -s tests -p test_pharmacalc_release.py
python3.12 web/build.py dist-vercel --server
python3.12 portfolio-demos/build.py dist-vercel --live
```

Khi chạy kiểm thử với máy chủ tĩnh, bỏ `--live` để tạo HTML trực tiếp. Trên Vercel, tùy chọn này đưa các tệp dự phòng vào `pharmacalc/snapshot/` để chúng không che các tuyến tự cập nhật.
