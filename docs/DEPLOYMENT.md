# Triển khai & vận hành Chat Studio

## 1. Yêu cầu

- Node.js 24+ (local) hoặc Docker Engine + Compose v2.
- Một domain HTTPS cho backend (ví dụ `chat.example.com`). Không hardcode domain trong source; đặt `PUBLIC_BASE_URL`.
- Reverse proxy/Nginx hoặc Cloudflare đứng trước để TLS. Ví dụ dưới dùng Nginx + Certbot.

## 2. Cấu hình `.env`

```bash
cp .env.example .env
```

Các biến bắt buộc:

| Biến | Ý nghĩa |
|---|---|
| `PUBLIC_BASE_URL` | URL công khai backend, không có `/` cuối. Dùng tạo mã nhúng, asset, font. |
| `ENCRYPTION_KEY` | ≥32 ký tự, khuyến nghị 64 hex từ `openssl rand -hex 32`. Khóa mã hóa API key; **không đổi tùy ý** sau khi đã lưu provider (nếu đổi phải nhập lại key). |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Owner đầu tiên; chỉ dùng khi DB chưa có user. Mật khẩu ≥8 ký tự, nên ≥12 và đổi sau khi đăng nhập. |
| `COOKIE_SECURE=true` | Bắt buộc khi chạy HTTPS production. |
| `TRUST_PROXY=true` | Khi sau reverse proxy đáng tin cậy (Nginx/Cloudflare) để giới hạn IP đọc đúng `X-Forwarded-For`. |

Tùy chọn: `ADMIN_ALLOWED_IPS` (CSV IP được phép gọi API quản trị), `LOGIN_LIMIT_*`, `CHAT_LIMIT_*`, `AI_ANSWER_CACHE_TTL_SECONDS` (mặc định 86400; 0 tắt cache câu trả lời), `AI_ANSWER_CACHE_MAX_ENTRIES` (mặc định 500 mục/bot), `AI_PROMPT_CACHE` (mặc định `true`; `false` tắt cache breakpoint Anthropic), `KNOWLEDGE_UPLOAD_MAX_BYTES` (mặc định 25 MiB = 26214400; min 1024, max 64 MiB), `KNOWLEDGE_UPLOAD_MAX_FILES` (mặc định 20; min 1, max 100), `INDEX_MAX_PAGES`, `INDEX_MAX_CHARACTERS`, `DEFAULT_RETENTION_DAYS`, `SESSION_DAYS`. `.env` cũ từng có `UPLOAD_MAX_BYTES=10485760`: giá trị đúng mặc định 10 MiB lịch sử giờ được hiểu là mặc định cũ và tự dùng 25 MiB; legacy khác 10 MiB vẫn được đọc khi chưa đặt biến mới (clamp 1 KiB–64 MiB). Nên thay `UPLOAD_MAX_BYTES=...` bằng `KNOWLEDGE_UPLOAD_MAX_BYTES=26214400` khi cập nhật `.env` production. Lead Capture có `LEAD_LIMIT_IP_10MIN=5`, `LEAD_LIMIT_VISITOR_10MIN=3`, `LEAD_LIMIT_BOT_10MIN=30`; `LEAD_EMAIL_MAX_ATTEMPTS=8`, `LEAD_EMAIL_RETRY_BASE_SECONDS=60`, `LEAD_EMAIL_RETRY_MAX_SECONDS=21600`, `LEAD_EMAIL_RETRY_INTERVAL_MS=30000`, `LEAD_EMAIL_TIMEOUT_MS=12000`. `RESEND_API_BASE_URL` mặc định `https://api.resend.com`, **chỉ đổi sang mock local trong test/UAT** (xem `.env.example`; production không bật `ALLOW_LOCAL_URLS`). Resend API key nhập trong Admin → từng chatbot → Lead Capture Form → Email Notification, được mã hóa bằng `ENCRYPTION_KEY`; nếu xoay `ENCRYPTION_KEY` phải nhập lại key provider/Resend. Cấu hình email chưa được seed từ biến môi trường để tránh vô tình gửi dữ liệu khách ra ngoài.

Không đặt `ALLOW_LOCAL_URLS=true` ở production. Cờ này chỉ dùng cho local/dev/test để crawl/endpoint provider trên localhost.

## 3. Chạy local

```bash
npm ci --no-audit --no-fund
npm run build
npm start
```

Mở `http://127.0.0.1:3000/admin/`, đăng nhập bằng `ADMIN_EMAIL`/`ADMIN_PASSWORD`.

`npm run dev` chạy API `:3000` và Vite `:5173` (proxy `/api`). Khi dùng dev, đặt `PUBLIC_BASE_URL=http://127.0.0.1:3000` nếu muốn mã nhúng trỏ về API; `COOKIE_SECURE=false`.

Build gồm:

- `npm run build:admin`: Vite → `public/admin/` (bundle JS/CSS/font).
- `npm run build:widget`: esbuild → `public/widget.js` (~41 KB) + font Inter tại `public/fonts/`.

Luôn chạy build sau khi pull/merge hoặc dùng Docker multi-stage (tự build). `public/admin/` và font widget là output sinh ra, không commit; `public/widget.js` được build lại từ `widget/src/`.

## 4. Docker Compose (khuyến nghị cho VPS)

```bash
# .env đã điền PUBLIC_BASE_URL, ENCRYPTION_KEY, ADMIN_*, APP_PORT
docker compose up -d --build
docker compose ps
docker compose logs -f chat-studio
curl -fsS http://127.0.0.1:${APP_PORT:-3000}/api/health
```

Compose map `${APP_PORT:-3000}` ra host. Production nên đặt `APP_PORT` chỉ nghe localhost hoặc firewall chặn ngoài; dùng Nginx TLS phía trước. Volume `chat-studio-data` chứa `/app/data`:

- `chatstudio.sqlite` (+ `-wal`, `-shm` khi đang chạy)
- `uploads/<botId>/...` ảnh thương hiệu
- file legacy `settings.enc`/`index.json` nếu bạn đặt vào volume để migrate

Container chạy user `node`, có healthcheck `/api/health`, log Docker xoay vòng 10 MB × 5.

### Nginx mẫu

```nginx
server {
    listen 443 ssl http2;
    server_name chat.example.com;
    # ssl_certificate ... (Certbot)

    client_max_body_size 12m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 130s;
        # SSE cho widget/Playground: tắt buffer
        proxy_buffering off;
        proxy_cache off;
        add_header X-Accel-Buffering no;
    }
}
```

Cloudflare: bật Full (strict) TLS; WebSocket không cần, SSE cần tắt cache/buffering mặc định (Cloudflare thường hỗ trợ streaming; kiểm tra). `PUBLIC_BASE_URL=https://chat.example.com`.

## 5. Backup & Restore

SQLite dạng WAL: **không copy mỗi file `.sqlite` khi app đang ghi** (có thể mất dữ liệu từ WAL). Cách an toàn:

```bash
# Dừng app để backup nhất quán (thời gian ngắn)
docker compose stop chat-studio
docker run --rm -v chat-studio-data:/data -v "$PWD/backups:/backup" alpine \
  sh -c 'mkdir -p /backup && tar czf /backup/chat-studio-$(date +%Y%m%d-%H%M%S).tar.gz -C /data .'
docker compose start chat-studio
```

Tên volume thực tế có thể có prefix tên thư mục Compose; xem `docker volume ls`. Có thể backup nóng bằng `sqlite3 /app/data/chatstudio.sqlite ".backup '/app/data/backup.sqlite'"` nếu đã cài sqlite, rồi copy file đó + thư mục uploads. Luôn kiểm tra file backup mở được (`sqlite3 ... 'PRAGMA integrity_check'`).

Restore:

```bash
docker compose stop chat-studio
docker run --rm -v chat-studio-data:/data -v "$PWD/backups:/backup" alpine \
  sh -c 'rm -rf /data/* && tar xzf /backup/chat-studio-YYYYMMDD-HHMMSS.tar.gz -C /data'
docker compose start chat-studio
curl -fsS http://127.0.0.1:3000/api/health
```

Khôi phục xong đăng nhập kiểm tra Chatbots, Knowledge Base, Conversations. Bản backup chứa API key đã mã hóa và dữ liệu khách: lưu nơi mã hóa, giới hạn truy cập, có thời hạn xoá. **Không commit `.env`, `data/` hay backup.**

## 6. Nâng cấp

```bash
git fetch origin && git switch <branch-phát-hành>
git pull --ff-only
docker compose up -d --build
docker compose logs --tail=100 chat-studio
curl -fsS https://chat.example.com/api/health
```

- Backup trước khi nâng cấp schema.
- Schema tự tạo bảng còn thiếu bằng `CREATE TABLE IF NOT EXISTS`; chưa có công cụ migration schema phức tạp. Với thay đổi cột trong tương lai, viết migration vào `server/db.js`/script riêng trước khi deploy.
- Job indexing đang chạy dở sẽ chuyển `failed` khi restart; chạy lại trong tab Knowledge Base. Generation đã active không bị mất.

## 7. Log, health, xử lý sự cố

- `GET /api/health`: `{ok, database, widgetBuilt, adminBuilt, version}`; dùng cho monitoring.
- Log JSON ra stdout/stderr: request lỗi, migration, index queue. Không log API key, mật khẩu, System Prompt hay nội dung hội thoại; body request không được log.
- `docker compose logs chat-studio --tail=200`; tăng chi tiết request bằng `LOG_REQUESTS=true` (không log body).
- Widget không hiện: kiểm tra (1) tab Installation domain đúng origin và đã publish + chatbot active, (2) `PUBLIC_BASE_URL` HTTPS đúng, (3) mở DevTools Network xem `/widget.js` 200, `/api/public/widget/<id>/config` 200, (4) CSP của website cho phép script/connect tới domain chat, (5) bảng Installation “Kết nối gần nhất”.
- Chat trả “chưa thể trả lời”: tab Analytics → Lỗi API gần đây, hoặc Playground → chi tiết kỹ thuật; kiểm tra provider key/model/test connection. Lỗi 429 có thể do rate limit hoặc giới hạn tháng/ngân sách trong Thiết lập chatbot.
- Upload lỗi: kiểm tra đuôi file (PDF/DOCX/XLSX/TXT/CSV/MD), kích thước từng tệp ≤ `KNOWLEDGE_UPLOAD_MAX_BYTES` (mặc định 25 MiB), số tệp/lượt chọn ≤ `KNOWLEDGE_UPLOAD_MAX_FILES` (mặc định 20), file không mã hóa/hỏng. Khi Admin chọn nhiều tệp, UI gửi tuần tự từng request raw và mỗi tệp tạo một nguồn độc lập; lỗi một tệp không xóa các tệp đã thành công. Tệp được đọc trong worker giới hạn RAM, timeout 20 giây; parser vẫn có thể từ chối tệp quá phức tạp dù dưới trần upload.
- Index lỗi: job failed giữ nguyên KB cũ; xem lỗi trên dòng nguồn hoặc banner, sửa URL/nguồn rồi Retry/Re-index.
- Quên mật khẩu owner: không có email reset. Nếu còn shell server, tạo user mới bằng script SQL/scrypt hoặc dựng lại owner; đơn giản nhất là backup DB, xóa user owner cũ trong bản sao có kiểm soát rồi đặt `ADMIN_*` và khởi động lại khi DB chưa có user nào (không khuyến nghị xóa user khi còn dữ liệu; hãy dùng tài khoản owner khác trong Team nếu còn).

## 8. Phát hành an toàn

`.github/workflows/ci.yml` có hai job: **Build & test** trên `ubuntu-latest` (Node 24, `npm ci` → `npm run build` → `npm test` cho mọi push/PR) và **Deploy** chỉ chạy trên `push` nhánh `main` sau khi test xanh, trên self-hosted runner `[self-hosted, linux, ARM64, chat-cskh]` với `concurrency: production`. Job deploy `rsync` `server/ shared/ public/ node_modules/` vào `$HOME/chat_cskh/`, copy `package*.json`, `pm2 restart chat-cskh`, rồi gọi healthcheck nội bộ `http://127.0.0.1:18425/api/health` (đợi/retry, yêu cầu `"ok":true`). Vì vậy phải để CI xanh rồi mới merge PR vào `main`; production không dùng chung `.env`/database với local/dev. Quy trình phát hành: commit + PR → `gh pr checks <số> --watch` → merge → theo dõi run `main` đến khi cả Build & test và Deploy đều thành công. Backup/restore trước các thay đổi schema vẫn theo mục 5; deploy dừng nếu healthcheck thất bại (kiểm tra `pm2 logs chat-cskh` và run log, không coi deploy job xanh là đã thay thế backup).
