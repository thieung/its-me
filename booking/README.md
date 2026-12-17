# Tư vấn 1-1 · Thiệu Nguyễn

Ứng dụng Node.js 24 dùng SQLite, không cần dịch vụ CSDL ngoài. Chạy trong thư mục booking, đặt Thieu-1-1.html ở thư mục cha. Nút gửi chỉ hoạt động khi mở trang qua máy chủ.

## Kiểm tra tại máy

- `npm test` chạy kiểm thử bằng node:test với CSDL tạm.
- `node test/browser.mjs` chạy Chromium nếu máy đã cài Playwright. Có thể chỉ định đường dẫn module bằng biến PLAYWRIGHT_MODULE.
- `npm start` mặc định chạy nội bộ ở http://127.0.0.1:4317/#dat-lich. Dữ liệu nằm trong data/local. Không dùng thông tin thật trong môi trường này.
- `node ops.mjs list` liệt kê yêu cầu gần nhất và các thông báo chưa gửi. `node ops.mjs owner ID` mở quyền quản lý một yêu cầu bằng cách in link riêng. Chỉ chạy trên terminal cá nhân. Không đưa đường dẫn quản trị vào log hoặc tin nhắn cho khách.
- Sau khi duyệt giờ và khách chốt, `node ops.mjs simulate ID` gửi webhook có chữ ký chỉ trong chế độ local. Mỗi lần chạy đại diện cho một giao dịch khác nhau.

## Quy trình

1. Khách gửi yêu cầu. Lưu đường dẫn riêng sau khi gửi để có thể quay lại. Nếu khách mất link, người phụ trách có thể gửi lại từ trang duyệt sau khi xác minh liên hệ.
2. Backend đưa thông báo vào hàng đợi. Bot Tiểu Lịch chuyển đến chat Telegram riêng đã ghép đôi. Mở trang riêng để xem thông tin, nhờ Tiểu Lịch kiểm tra mã booking với lịch giữ chỗ và Google Calendar. Chỉ gửi link khách cho chính khách đó.
3. Người phụ trách xác nhận mức phí sau khi kiểm tra mã giảm giá và lịch. Buổi dài 60 phút, trong 20h–22h ngày thường hoặc 13h–15h cuối tuần nếu đánh dấu mở ngày. Đề xuất giữ tối đa 24 giờ. Khách chốt thì giữ để thanh toán tối đa 30 phút. Cả hai mốc đều dừng trước giờ bắt đầu và có thể đổi bằng OFFER_MINUTES, PAY_MINUTES.
4. Khi khách chốt, backend cấp mã TL kèm 12 chữ số. Ở chế độ live, trang dùng cùng số nhận tiền cho ảnh VietQR và phần sao chép. Với kết nối OCB API, số này là tài khoản ảo (VA). Trang lấy ảnh từ vietqr.app bằng ngân hàng, số nhận tiền, số tiền và mã chuyển khoản. Không truyền thông tin liên hệ, tên khách hay vấn đề tư vấn tới dịch vụ QR.
5. Webhook xác nhận tiền vào đúng tài khoản chính (accountNumber), đúng ngân hàng, mã và số tiền. Khi đã cấu hình VA, subAccount phải khớp VA. Nếu giao dịch khớp ngân hàng, tài khoản chính và mã đơn nhưng thiếu hoặc sai VA, cần đối soát thủ công. Sự kiện bất thường có mã hợp lệ cần đối soát thủ công. Không thu lại tiền khi chưa kiểm tra. Các giao dịch không khớp mã lưu dấu trong bảng receipts để rà soát. Tiền đến sau hạn không tự khôi phục chỗ đã nhả.
6. Trạng thái paid chưa phải lịch đã xác nhận. Người phụ trách kiểm tra lại lịch, tạo sự kiện Google Calendar và điền link Meet đã xác minh ở trang duyệt. Trang khách tự cập nhật. Email hoặc Facebook do người phụ trách gửi. Không tạo lịch, hoàn tiền hoặc chuyển tiền tự động.

## VPS và kết nối

- Cài mã trong /opt/thieu-booking, dịch vụ thieu-booking.service dùng tài khoản động và chỉ lắng nghe 127.0.0.1:4317. Socket thieu-booking.socket là kênh chỉ đọc, chỉ cấp cho workspace Tiểu Lịch. Kiểm tra đường dẫn volume và GID nếu chuyển VPS.
- agenda.mjs trong /app/workspace/tieu-lich/booking của container Dewee cung cấp mcp_booking__agenda cho tieu-lich. Kết quả chỉ gồm mã yêu cầu, ngày, giờ, trạng thái, hạn và môi trường. Khi danh sách vượt 100 bản ghi, cờ truncated nhắc kiểm tra thêm. Không đưa link duyệt hoặc dữ liệu cá nhân vào prompt.
- Trên VPS này, Dewee trả HTTP 404 cho /v1/webhooks/message. Dùng deploy/telegram-install với AgentKit và deploy/telegram-credential.py để xác minh bot, sau đó systemd-creds mã hóa thông tin kết nối trên máy chủ. Đặt drop-in 10-telegram.conf trước 20-live.conf. Bot chỉ gọi sendMessage, Dewee tiếp tục nhận tin nhắn. Giữ nội dung chat riêng vì link duyệt cho phép sửa lịch. Sau khi đổi tài khoản ghép đôi cần xác minh lại người nhận.
- deploy/live.conf là cấu hình mẫu để bật sau khi có HTTPS, đúng tài khoản và khóa SePay. Biến SEPAY_BANK phải đúng tên gateway SePay dùng, SEPAY_ACCOUNT giữ số 0 đầu, SEPAY_BENEFICIARY là tên chủ tài khoản. Không dùng chung khóa giữa test và live. deploy/install-payment.py nhận bốn trường qua stdin đã được phê duyệt, bao gồm SEPAY_WEBHOOK_SECRET. Không nhập secret trong đối số lệnh hoặc lưu ở mã nguồn.
- OCB API yêu cầu SEPAY_VA trong deploy/live.conf. Xác minh VA đang hoạt động trong SePay và thuộc đúng tài khoản chính. Giữ SEPAY_ACCOUNT là tài khoản chính, kể cả khi đổi VA, để giữ nguyên liên kết CSDL. Khi chạy công cụ quản trị ở chế độ live, truyền cùng SEPAY_VA như dịch vụ. Nếu cần đổi VA, chờ hết các khoản đang chờ thanh toán và đối chiếu các khoản chuyển theo QR cũ trước khi đổi.
- Đặt webhook POST https://thieunv.space/api/sepay/webhook, chọn giao dịch tiền vào của tài khoản đã đối chiếu, JSON, HMAC-SHA256. Đặt tiền tố TL nếu lọc theo mã. Không sửa webhook ứng dụng khác. Kiểm tra khả năng giữ nguyên nội dung qua ngân hàng thực tế.
- Dùng proxy HTTPS không cache API và chuyển chính xác IP khách. Nếu Cloudflare bật proxy, cấu hình Nginx chỉ tin IP do các dải Cloudflare hợp lệ chuyển tới. Dùng TLS Full (strict). Sao lưu SQLite nhất quán bằng Online Backup API và giữ bản sao ở nơi hạn chế truy cập. CSDL bao gồm khóa ký đường dẫn và thông tin khách.
- Khi sự cố, tạm ngừng nhận booking mới, kiểm tra hàng đợi và đối soát các khoản đang chờ trước khi đổi cấu hình. Không xóa CSDL hoặc thay mã đơn để xử lý webhook trùng.

Tài liệu [SePay webhook](https://developer.sepay.vn/vi/sepay-webhooks/tich-hop-webhook), [xác thực HMAC](https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc) và [QR chuyển khoản](https://developer.sepay.vn/vi/sepay-webhooks/tao-qr-va-form-thanh-toan).
