<p align="center">
  <a href="https://thieunv.space/"><img src="./favicon.svg" width="76" height="76" alt="Logo Thiệu Nguyễn"></a>
</p>

<h1 align="center">thieunv.space</h1>

<p align="center">
  Website cá nhân của Thiệu Nguyễn về cách dùng AI trong phát triển phần mềm.
</p>

<p align="center">
  <a href="https://thieunv.space/#tong-quan">Khám phá 7 mốc agentic coding</a> ·
  <a href="https://thieunv.space/#doc-thu">Đọc thử</a> ·
  <a href="https://thieunv.space/#buoi-1-1">Tư vấn 1-1</a>
</p>

[![Trang chủ thieunv.space với timeline từ Chat Assistant đến Agent Orchestration và ví dụ về Context Engineering](docs/images/thieunv-space.png)](https://thieunv.space/)

## Từ chat đến điều phối AI

Agent sửa lỗi tìm kiếm nhưng lại viết thêm một hàm mà dự án đã có sẵn. Làm sao để lần sau bạn đỡ phải chỉ lại từng chỗ?

Trên [timeline](https://thieunv.space/#tong-quan), chọn **Context Engineering** để thử một cách giao việc khác. Mỗi mốc có một tình huống, một việc bạn có thể thử ngay và các thuật ngữ liên quan. Tab **Đọc thử** đưa bài phù hợp với mốc bạn chọn lên đầu.

Nếu muốn cùng mình xử lý một việc đang làm dở, bạn có thể [chọn tình huống gần nhất](https://thieunv.space/#danh-cho) và đưa nó vào yêu cầu tư vấn. Bạn chỉ thanh toán sau khi hai bên thống nhất giờ.

## Chạy trên máy

Dùng Node.js 24.15 trở lên. Máy chủ dùng SQLite tích hợp trong Node.js. Bạn có thể chạy ngay sau khi clone repo.

```sh
git clone https://github.com/thieung/its-me.git
cd its-me/booking
npm start
```

Mở [trang chủ](http://127.0.0.1:4317/) hoặc [form đặt lịch](http://127.0.0.1:4317/#dat-lich). Chế độ mặc định lưu dữ liệu trong `booking/data/local/` và không thu tiền thật.

Nếu chỉ muốn xem giao diện, mở trực tiếp [index.html](index.html) trên máy. Để gửi yêu cầu, hãy chạy máy chủ.

## Kiểm thử

Trong thư mục `booking/`, chạy `npm test` để kiểm tra API, giữ chỗ, đối soát SePay và thông báo. Các bài kiểm thử dùng cơ sở dữ liệu tạm.

Nếu đã có Playwright và Chromium, chạy `npm run test:e2e` để thử luồng từ chọn bài đọc đến nhận link Google Meet. Xem [cách thiết lập kiểm thử trình duyệt](booking/README.md#kiểm-thử-trình-duyệt).

## Kiểm tra bí mật trước khi commit

Sau khi clone, cài [Gitleaks](https://github.com/gitleaks/gitleaks) và bật hook một lần từ thư mục gốc. Trên macOS với Homebrew, chạy các lệnh sau.

```sh
brew install gitleaks
git config --local core.hooksPath .githooks
```

Nếu repo đã dùng hook riêng, tích hợp [pre-commit](.githooks/pre-commit) vào hook hiện có trước khi đổi `core.hooksPath`. Hook kiểm tra phần đã stage và dừng commit nếu phát hiện bí mật hoặc không chạy được Gitleaks.

[GitHub Actions](.github/workflows/gitleaks.yml) quét lịch sử Git khi push, mở hoặc cập nhật pull request. [Cấu hình Gitleaks](.gitleaks.toml) giữ các quy tắc mặc định và kiểm tra thêm token Telegram, khóa tích hợp và link đặt lịch riêng. Để chạy cùng phép kiểm tra trên máy, dùng lệnh sau.

```sh
gitleaks git --config .gitleaks.toml --log-opts="--all --full-history" --redact=100 --no-banner
```

## Mã nguồn

| Phần | Tệp |
| --- | --- |
| Trang cá nhân, timeline và form đặt lịch | [index.html](index.html) |
| API, lịch giữ chỗ và đối soát thanh toán | [server.mjs](booking/server.mjs) · [store.mjs](booking/store.mjs) |
| Duyệt giờ hẹn và xác nhận Google Meet | [owner.html](booking/owner.html) |
| Thông báo Telegram và lịch chỉ đọc của Tiểu Lịch | [notify.mjs](booking/notify.mjs) · [agenda.mjs](booking/agenda.mjs) |
| Vận hành và kiểm thử | [ops.mjs](booking/ops.mjs) · [test/](booking/test/) |
| Cấu hình triển khai và trợ lý Dewee | [deploy/](booking/deploy/) · [Tiểu Lịch](docs/dewee-tieu-lich.md) |

Đọc [hướng dẫn vận hành](booking/README.md) trước khi bật thanh toán thật. Repo chỉ chứa cấu hình mẫu. Giữ khóa, token, đường dẫn riêng và dữ liệu khách ngoài Git.
