# Đặt lịch tư vấn 1-1

Máy chủ đọc [index.html](../index.html) và các biểu tượng từ thư mục gốc của repo. Giữ nguyên cấu trúc này khi triển khai. Các lệnh bên dưới chạy trong thư mục `booking/` với Node.js 24.15 trở lên.

## Thử đặt lịch trên máy

1. Chạy `npm start` rồi mở [form đặt lịch](http://127.0.0.1:4317/#dat-lich). Dùng dữ liệu giả để gửi một yêu cầu và lưu link khách.
2. Mở một terminal khác trong cùng thư mục. Chạy `node ops.mjs list` để lấy mã yêu cầu. Dùng mã này thay cho `ID` trong các lệnh tiếp theo.
3. Chạy `node ops.mjs owner ID` trên terminal riêng. Mở link quản trị để duyệt phí và đề xuất giờ. Ai có link này đều có thể xử lý yêu cầu. Chỉ chia sẻ link khách với người đặt lịch.
4. Quay lại trang khách và chốt giờ. Nếu cần lấy lại link khách, chạy `node ops.mjs customer ID`.
5. Khi trạng thái là `pending`, chạy `node ops.mjs simulate ID` một lần. Lệnh gửi webhook có chữ ký đến máy chủ local. Mỗi lần chạy tạo một giao dịch mô phỏng riêng.
6. Kiểm tra trạng thái `paid` trên trang quản trị. Sau khi người duyệt xác minh sự kiện và nhập link Google Meet, trạng thái chuyển thành `confirmed`.

Dữ liệu local nằm trong `data/local/`. Lệnh mô phỏng chỉ hoạt động ở chế độ `local`.

## Kiểm thử trình duyệt

Chạy `npm test` để kiểm tra backend bằng `node:test`. Bài kiểm thử trình duyệt dùng Playwright và Chromium. Nếu chưa có hai công cụ này, cài chúng trong thư mục `booking/`.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
npm run test:e2e
```

Nếu đã cài Playwright ngoài repo, đặt `PLAYWRIGHT_MODULE` thành đường dẫn tuyệt đối đến module trước khi chạy `npm run test:e2e`. [Bài kiểm thử](test/booking.e2e.mjs) tự khởi động máy chủ riêng và dùng cơ sở dữ liệu tạm.

## Xử lý yêu cầu thật

| Trạng thái | Việc cần làm |
| --- | --- |
| `waiting` | Mở thông báo riêng từ Tiểu Lịch. Kiểm tra lịch bận, chỗ đang giữ và mã ưu đãi trước khi đề xuất giờ. |
| `proposed` | Gửi link khách qua kênh liên hệ đã xác minh. Khách có thể chốt giờ hoặc đề xuất giờ khác. |
| `pending` | Khách đã chốt giờ. Chờ SePay báo có theo mã `TL` kèm 12 chữ số. |
| `review` | Kiểm tra biên nhận và giao dịch ngân hàng trước khi xử lý tiếp. Tránh yêu cầu khách chuyển lần nữa. |
| `paid` | Đã nhận đủ phí. Kiểm tra lại giờ hẹn, tạo sự kiện Google Calendar và nhập link Google Meet đã xác minh. |
| `confirmed` | Trang khách hiển thị link Meet. Người phụ trách liên hệ khách qua email hoặc Facebook. |
| `expired` | Hệ thống đã nhả chỗ. Nếu khách đã chuyển tiền, đối soát trước khi đề xuất giờ mới. |
| `declined` | Yêu cầu đã bị từ chối. Khách không cần thanh toán. |

Mỗi buổi kéo dài 60 phút theo giờ Việt Nam. Ngày thường nhận lịch từ 20h đến 22h. Khung 13h đến 15h cuối tuần chỉ mở khi người duyệt chọn ngày đó.

Mặc định, đề xuất có hiệu lực 24 giờ (`OFFER_MINUTES=1440`). Khi khách chốt, hệ thống giữ chỗ tối đa 30 phút để thanh toán (`PAY_MINUTES=30`). Cả hai thời hạn đều kết thúc muộn nhất vào giờ bắt đầu buổi hẹn.

## Triển khai trên VPS

Giữ bản cấu hình riêng ngoài Git. Thay tên miền, đường dẫn, tài khoản nhận tiền và thông tin trợ lý mẫu trước khi bật chế độ `live`. Không đưa bí mật vào tham số dòng lệnh.

### Máy chủ và HTTPS

- Đặt mã nguồn tại `/opt/thieu-booking`. [Dịch vụ systemd](deploy/thieu-booking.service) chạy trong thư mục `booking/` bằng tài khoản động và lắng nghe tại `127.0.0.1:4317`.
- Chỉnh [cấu hình Nginx](deploy/thieunv.space.conf) theo tên miền, địa chỉ lắng nghe và chứng chỉ TLS của máy chủ. Nếu máy có nhiều IP, kiểm tra địa chỉ lắng nghe trước khi bật cổng 443.
- Tắt cache cho API. Nếu dùng Cloudflare, chỉ tin header IP khách từ các dải IP Cloudflare hợp lệ và dùng TLS Full (strict).
- Đổi SSH alias `booking-vps` trong các script gửi cấu hình theo môi trường. Khi nâng cấp từ phiên bản trước, chép cả `index.html` và các script mới trước khi khởi động lại dịch vụ.

### Tiểu Lịch và Telegram

1. Chỉnh email lịch và tên bot trong [mẫu hướng dẫn Dewee](../docs/dewee-tieu-lich.md). Kiểm tra workspace, tên container, volume và GID trong [cấu hình socket](deploy/thieu-booking.socket).
2. Đặt [agenda.mjs](agenda.mjs) tại `/app/workspace/tieu-lich/booking/` trong container Dewee. Chỉ cấp socket cho workspace Tiểu Lịch. Công cụ `mcp_booking__agenda` trả về mã, ngày, giờ, trạng thái, hạn và môi trường. Nếu `truncated` là `true`, danh sách đã vượt 100 mục.
3. Với Telegram trực tiếp, thay `REPLACE_WITH_BOT_USERNAME` trong bản riêng của [install_telegram.py](deploy/install_telegram.py) trên VPS. Dùng AgentKit truyền token qua stdin cho [send_telegram_token.py](deploy/send_telegram_token.py) trên máy quản trị. Script trên VPS kiểm tra bot và chat đã ghép đôi trước khi mã hóa bằng `systemd-creds`.
4. Cài [10-telegram.conf](deploy/10-telegram.conf) trong `/etc/systemd/system/thieu-booking.service.d/`. Backend gửi thông báo qua `sendMessage`, còn Dewee nhận tin nhắn. Khi thay đổi ghép đôi, xác minh lại người nhận.

Nếu dùng webhook nội bộ thay cho Telegram trực tiếp, kiểm tra Dewee có hỗ trợ `/v1/webhooks/message`. [provision_dewee_notifications.py](deploy/provision_dewee_notifications.py) cần `DEWEE_AGENT_ID`, `DEWEE_CHANNEL_ID` và `DEWEE_TENANT_ID`. Luồng Telegram trực tiếp bỏ qua script này.

### VietQR và SePay

1. Trên máy quản trị, truyền cấu hình qua stdin cho [send_sepay_config.py](deploy/send_sepay_config.py). Trên VPS, [install_sepay.py](deploy/install_sepay.py) mã hóa bốn trường `SEPAY_BANK`, `SEPAY_ACCOUNT`, `SEPAY_BENEFICIARY` và `SEPAY_WEBHOOK_SECRET`. Dùng khóa riêng cho từng môi trường.
2. Đặt `SEPAY_BANK` đúng tên gateway SePay. Giữ `SEPAY_ACCOUNT` là số tài khoản chính, bao gồm các số 0 ở đầu. Với OCB API, điền tài khoản ảo đang hoạt động vào `SEPAY_VA` trong bản riêng của [20-live.conf](deploy/20-live.conf). Kiểm tra VA thuộc đúng tài khoản chính.
3. Cấu hình webhook nhận tiền vào tại `POST https://thieunv.space/api/sepay/webhook`. Chọn JSON và HMAC-SHA256. Nếu lọc theo mã, dùng tiền tố `TL`. Giữ nguyên các webhook của ứng dụng khác.
4. Sau khi có HTTPS và xác minh tài khoản, cài `20-live.conf` sau `10-telegram.conf` trong cùng thư mục drop-in. Kiểm tra `/healthz` trả về chế độ mong đợi. Khi chạy công cụ quản trị live, dùng cùng cấu hình với dịch vụ, kể cả `SEPAY_VA`.

Với OCB API, QR và nút sao chép dùng VA. Backend đối chiếu `accountNumber` với tài khoản chính và `subAccount` với VA. Khi đúng ngân hàng, tài khoản chính và mã đơn nhưng thiếu hoặc sai VA, hệ thống chuyển giao dịch sang đối soát thủ công. Ảnh QR từ vietqr.app chỉ cần ngân hàng, số nhận tiền, số tiền và mã chuyển khoản.

Trước khi đổi VA, chờ xử lý xong các khoản đang chờ thanh toán và đối chiếu các khoản theo QR cũ. Giữ nguyên tài khoản chính vì cơ sở dữ liệu gắn với tài khoản này.

Xem tài liệu SePay về [webhook](https://developer.sepay.vn/vi/sepay-webhooks/tich-hop-webhook), [xác thực HMAC](https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc) và [QR chuyển khoản](https://developer.sepay.vn/vi/sepay-webhooks/tao-qr-va-form-thanh-toan).

## Khi cần đối soát

Tạm ngừng nhận yêu cầu mới nếu gặp sự cố. Kiểm tra hàng đợi và bảng `receipts` trước khi đổi cấu hình. Tiền đến sau hạn không tự khôi phục chỗ đã nhả. Hệ thống không tự tạo sự kiện, hoàn tiền hay chuyển tiền.

Dùng SQLite Online Backup API để sao lưu nhất quán. Giới hạn quyền đọc bản sao vì cơ sở dữ liệu chứa thông tin khách và khóa ký đường dẫn. Giữ nguyên dữ liệu và mã đơn khi xử lý webhook trùng.
