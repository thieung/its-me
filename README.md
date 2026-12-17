# thieunv.space

Website cá nhân của Thiệu Nguyễn. Giao diện V2-A gồm timeline 7 mốc về agentic coding, bài đọc theo từng mốc và luồng đặt lịch tư vấn 1-1.

## Chạy tại máy

Dùng Node.js từ 24.15. Backend dùng SQLite tích hợp sẵn trong Node.js. Không cần cài thư viện để chạy máy chủ hay kiểm thử bằng `node:test`.

```sh
cd booking
npm test
npm start
```

Mở [trang chủ local](http://127.0.0.1:4317/) hoặc [form đặt lịch](http://127.0.0.1:4317/#dat-lich). Chế độ mặc định lưu dữ liệu ở `booking/data/local/` và không thu tiền. Mở trực tiếp `Thieu-1-1.html` chỉ để xem giao diện ngoại tuyến.

## Mã nguồn

| Đường dẫn | Nội dung |
| --- | --- |
| `Thieu-1-1.html` | Giao diện, CSS, JavaScript, font, ảnh và logo nhúng |
| `booking/server.mjs`, `booking/store.mjs` | API đặt lịch, giữ chỗ, VietQR, đối soát webhook SePay |
| `booking/owner.html` | Duyệt yêu cầu, đề xuất giờ và xác nhận Google Meet |
| `booking/agenda.mjs`, `booking/notify.mjs` | Lịch chỉ đọc cho Tiểu Lịch và thông báo Telegram |
| `booking/ops.mjs`, `booking/test/` | Vận hành và kiểm thử |
| `booking/deploy/` | Cấu hình mẫu và công cụ triển khai |
| [Tiểu Lịch](docs/Dewee-Tieu-Lich.md) | Mẫu hướng dẫn cho trợ lý Dewee |

## Trước khi triển khai

Đọc [hướng dẫn booking](booking/README.md) trước khi bật chế độ live. Thay tên miền, cấu hình Nginx, đường dẫn trên máy chủ và SSH alias `booking-vps` theo môi trường. Bản mẫu dùng cổng HTTPS 443. Nếu máy chủ có nhiều địa chỉ IP, chọn địa chỉ lắng nghe phù hợp.

- Với OCB API, điền VA đang hoạt động vào `SEPAY_VA` trong bản triển khai riêng của `live.conf`. Giữ số tài khoản chính trong cấu hình SePay được mã hóa để đối chiếu webhook.
- Đặt tên bot thật thay cho `REPLACE_WITH_BOT_USERNAME` trong bản cài đặt riêng của `telegram-credential.py`. Thay email lịch và tên bot mẫu trong tài liệu Tiểu Lịch trước khi sử dụng.
- Nếu dùng kênh webhook nội bộ của Dewee, cung cấp `DEWEE_AGENT_ID`, `DEWEE_CHANNEL_ID` và `DEWEE_TENANT_ID` cho `issue-notifications.py`. Luồng Telegram trực tiếp không cần chạy script này.

Giữ khóa HMAC, token, thông tin tài khoản, liên kết riêng và dữ liệu khách ngoài Git. Tạo bản sao cấu hình ở ngoài thư mục mã nguồn trước khi điền thông tin thật.
