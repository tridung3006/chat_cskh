# Chat Studio

Nền tảng quản lý **AI chatbot đa website**, tự lưu trữ: mỗi chatbot có cấu hình AI, System Prompt, Knowledge Base, giao diện, domain, lịch sử hội thoại và báo cáo riêng. Quản trị viên chỉ cần dán một đoạn `<script>` trước `</head>` để đưa chatbot lên website — không cần sửa source website, không cần backend riêng.

Phiên bản 2.0 thay thế kiến trúc đơn chatbot (một `settings.enc` + một RAG index dùng chung) bằng nền tảng nhiều chatbot trên **Node.js 24 + Express + SQLite (`node:sqlite`)**, Admin Portal **React + TypeScript + Vite**, widget **Shadow DOM** đóng gói bằng esbuild. Dữ liệu nằm trong volume `data/` nên còn nguyên sau restart/redeploy. Có sẵn migration không phá dữ liệu từ phiên bản cũ.

## Tính năng chính

- **Multi-bot:** Bot ID riêng, Public Widget ID riêng, domain allowlist riêng, khóa ngoại `bot_id` trên toàn bộ dữ liệu nghiệp vụ.
- **Admin Portal tiếng Việt:** Tổng quan, Chatbots (data table, onboarding 5 bước, nhân bản, bật/tắt, lưu trữ/xóa), Hội thoại (inbox 3 cột), Phân tích, Cài đặt.
- **Mỗi chatbot có 9 tab:** Tổng quan, Cấu hình AI, Knowledge Base, Giao diện, Playground, Hội thoại, Phân tích, Cài đặt mã nhúng, Thiết lập.
- **AI providers:** DeepSeek, OpenAI, Google Gemini, Anthropic và endpoint tương thích OpenAI (custom). Key tập trung hoặc key riêng theo chatbot, mã hóa AES-256-GCM. Hỗ trợ streaming SSE, timeout, temperature, max tokens, context limit, test connection.
- **Bot Instructions có cấu trúc:** vai trò, phạm vi, quy tắc trả lời, giọng điệu, ngôn ngữ, chủ đề cấm, xử lý khi thiếu thông tin, chuyển nhân viên. Lưu nháp, publish, lịch sử phiên bản, khôi phục vào bản nháp.
- **Knowledge Base độc lập:** Website Crawl, URL cụ thể, Sitemap, tệp PDF/DOCX/XLSX/TXT/CSV/Markdown, nội dung nhập tay, FAQ. Trạng thái nguồn, lỗi, retry, preview, tìm kiếm, re-index từng nguồn/toàn bộ, indexing nền.
- **RAG theo thế hệ:** mỗi lần lập chỉ mục tạo generation mới và chỉ chuyển active sau khi thành công; lỗi giữ nguyên phiên bản cũ. Tìm kiếm từ khóa BM25 tiếng Việt có dấu/không dấu, ưu tiên nguồn “chính thức”, chỉ gửi các đoạn liên quan vào LLM.
- **Appearance Split View:** cấu hình branding, màu, font, avatar/logo/launcher, kích thước, vị trí, light/dark, kênh liên hệ, display rules theo thiết bị/URL/giờ làm việc; Live Preview desktop/mobile cập nhật ngay.
- **Playground:** chat thử với bản nháp đã lưu, so sánh với bản đã publish, xem thời gian, token, chi phí ước tính, nguồn RAG, lỗi provider.
- **Conversations:** tìm kiếm/lọc theo chatbot, trạng thái, thời gian; cột thông tin thu gọn; đánh dấu cần hỗ trợ; export CSV; chuyển câu hỏi chưa được giải đáp thành FAQ.
- **Analytics thực tế:** hội thoại, tin nhắn, khách ẩn danh, thời gian phản hồi, feedback, câu chưa giải đáp, câu hỏi phổ biến, lượt bấm kênh liên hệ, token, chi phí ước tính, lỗi API. Có định nghĩa chỉ số rõ ràng; không suy diễn tỷ lệ giải quyết thành công.
- **Widget khách hàng:** launcher, cửa sổ chat, welcome, câu hỏi gợi ý, quick replies, streaming, typing indicator, Markdown an toàn, link, copy, thumbs up/down, retry, reset, kênh liên hệ, giữ hội thoại khi chuyển trang (sessionStorage), trạng thái loading/empty/error/offline, cách ly Shadow DOM, responsive.
- **Bảo mật backend:** phiên cookie HttpOnly, phân quyền owner/admin/agent theo bot (editor/viewer), rate limit theo IP/visitor/bot, giới hạn ngân sách & request hàng tháng, kiểm tra domain mọi request công khai, token truy cập hội thoại riêng, chống SSRF crawler, kiểm tra loại/kích thước tệp, audit log.

## Chạy nhanh (local)

Yêu cầu **Node.js 24+** (dùng module SQLite tích hợp `node:sqlite`).

```bash
npm ci
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
# Sửa .env: ENCRYPTION_KEY, ADMIN_EMAIL, ADMIN_PASSWORD, PUBLIC_BASE_URL
npm run build                 # build Admin Portal + widget + font
npm start                     # http://127.0.0.1:3000/admin/
```

Tạo khóa mã hóa:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Không có tài khoản/mật khẩu mặc định trong source. Tài khoản owner đầu tiên chỉ được tạo từ `ADMIN_EMAIL` + `ADMIN_PASSWORD` khi database chưa có user. Đổi mật khẩu owner sau khi đăng nhập tại **Cài đặt → Tài khoản của tôi**.

Phát triển giao diện:

```bash
npm run dev                   # API :3000 + Vite :5173 (proxy /api)
# mở http://127.0.0.1:5173/admin/
```

## Chạy bằng Docker

```bash
cp .env.example .env
# Điền PUBLIC_BASE_URL (https://chat.example.com), ENCRYPTION_KEY, ADMIN_*, APP_PORT...
docker compose up -d --build
docker compose logs -f chat-studio
curl http://127.0.0.1:3000/api/health
```

Volume `chat-studio-data` giữ database SQLite, ảnh thương hiệu và cấu hình đã mã hóa. Xem hướng dẫn VPS, reverse proxy, HTTPS, backup/restore và nâng cấp tại [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Nhúng chatbot vào website

1. Tạo chatbot trong **Chatbots → Tạo chatbot** (có thể bỏ qua bước, hoàn tất sau).
2. Cấu hình AI, Knowledge Base, System Prompt, giao diện; **Publish**.
3. Trong tab **Cài đặt mã nhúng**, thêm domain website vào Allowed Domains rồi sao chép mã:

```html
<script
  src="https://chat.example.com/widget.js"
  data-bot-id="w_xxxxxxxxxxxxxxxxxxxx"
  defer>
</script>
```

4. Dán trước `</head>` của website (hoặc mục custom header scripts của WordPress/Shopify/Haravan/Magento). Không cần đổi mã khi cập nhật cấu hình; chỉ cần **Publish**. Widget không nhận API key hay System Prompt; backend kiểm tra origin với từng chatbot.

Allowed Domains chỉ chấp nhận HTTPS (trừ localhost khi bật `ALLOW_LOCAL_URLS=true` cho phát triển). Subdomain khác origin phải thêm riêng.

## Cấu trúc mã nguồn

```text
server/
  index.js, app.js        khởi động, middleware bảo mật, định tuyến
  config.js, db.js        cấu hình env; schema SQLite & bootstrap owner
  auth.js, crypto.js      phiên, phân quyền theo bot, mã hóa/băm
  bot-config.js           schema & chuẩn hóa cấu hình, public config
  bot-service.js          vòng đời bot, draft/publish/version, domain, asset
  knowledge.js, rag.js    nguồn, job nền, thế hệ chỉ mục, BM25 tiếng Việt
  crawler.js              crawler an toàn (chặn SSRF, robots.txt, sitemap)
  providers.js, chat.js   adapter AI, streaming, prompt, usage/cost, lịch sử
  file-parser*.js         đọc PDF/DOCX/XLSX/TXT/CSV/MD trong worker giới hạn RAM
  legacy-migrate.js       migration từ bản đơn chatbot
  routes/                  auth, bots, knowledge, playground, conversations,
                           analytics, providers, settings, public (widget)
admin/                    React + TypeScript + Vite Admin Portal
widget/src/               widget khách hàng (Shadow DOM) + CSS
shared/                   renderer Markdown an toàn dùng chung admin/widget
scripts/                  build-widget, migrate-legacy, mock provider cho dev
tests/                    unit + API end-to-end + migration (node:test)
docs/                     kiến trúc, triển khai, bảo mật, migration, QA
```

## Kiểm thử

```bash
npm test                      # unit + API nhiều chatbot + migration (cần Node 24)
npm run build                 # kiểm tra build Admin + widget
```

Bộ API test dùng một OpenAI-compatible mock server (stream + non-stream), tạo **hai chatbot thật trong database tạm**, kiểm tra cô lập RAG/domain, streaming SSE, feedback, phân quyền agent, lỗi provider, rate limit, ngân sách, lỗi indexing giữ thế hệ cũ và khởi động lại vẫn giữ dữ liệu. Test migration tạo dữ liệu `settings.enc` + `index.json` phiên bản cũ và kiểm tra prompt, API key, file, URL, giao diện, icon được giữ lại.

## Tài liệu

- [Kiến trúc & thiết kế dữ liệu](docs/ARCHITECTURE.md)
- [Triển khai, backup/restore, vận hành](docs/DEPLOYMENT.md)
- [Bảo mật & giới hạn đã biết](docs/SECURITY.md)
- [Migration từ phiên bản cũ](docs/MIGRATION.md)
- [Báo cáo kiểm thử & QA giao diện](docs/QA-REPORT.md)

## Cấu hình & giới hạn cần biết

- Database là **một file SQLite** trên volume bền vững; phù hợp một instance backend. Không chạy nhiều replica cùng ghi một volume. Khi cần scale ngang, chuyển lớp lưu trữ sang PostgreSQL (các truy vấn đã cô lập theo `bot_id`).
- RAG dùng **BM25 từ khóa tiếng Việt có dấu/không dấu + ưu tiên nguồn chính thức**, không cần vector DB/embedding API. Có thể thay `searchBotKnowledge` bằng semantic/hybrid search sau này mà không đổi schema nguồn.
- Chống prompt injection bằng cách tách System Prompt khỏi dữ liệu RAG, đánh dấu dữ liệu nguồn là không đáng tin và không gửi toàn bộ KB; không có hệ thống nào đảm bảo chống injection tuyệt đối. Không đưa bí mật vận hành vào Knowledge Base.
- Bộ test dùng mock provider. Cần UAT với API key thật của từng provider trước khi vận hành production; chi phí trong báo cáo là ước tính theo bảng giá bạn cấu hình.
- Không có đăng ký tự phục vụ, quên mật khẩu qua email hay billing. Owner tạo tài khoản trong **Cài đặt → Đội ngũ & phân quyền**.
