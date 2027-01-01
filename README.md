# Chat Studio

Nền tảng quản lý **AI chatbot đa website và Contact Widget đa kênh**, tự lưu trữ: mỗi chatbot có cấu hình AI, System Prompt, Knowledge Base, giao diện, domain, lịch sử hội thoại và báo cáo riêng. Quản trị viên chỉ cần dán một đoạn `<script>` trước `</head>` để đưa widget lên website — không cần sửa source website, không cần backend riêng.

Phiên bản 2.0 thay thế kiến trúc đơn chatbot (một `settings.enc` + một RAG index dùng chung) bằng nền tảng nhiều chatbot trên **Node.js 24 + Express + SQLite (`node:sqlite`)**, Admin Portal **React + TypeScript + Vite**, widget **Shadow DOM** đóng gói bằng esbuild. Dữ liệu nằm trong volume `data/` nên còn nguyên sau restart/redeploy. Có sẵn migration không phá dữ liệu từ phiên bản cũ.

## Tính năng chính

- **Multi-bot:** Bot ID riêng, Public Widget ID riêng, domain allowlist riêng, khóa ngoại `bot_id` trên toàn bộ dữ liệu nghiệp vụ.
- **Admin Portal tiếng Việt:** Tổng quan, Chatbots (data table, onboarding 5 bước, nhân bản, bật/tắt, lưu trữ/xóa), Hội thoại (inbox 3 cột), Phân tích, Cài đặt.
- **Mỗi chatbot có 9 tab:** Tổng quan, Cấu hình AI, Knowledge Base, Giao diện, Playground, Hội thoại, Phân tích, Cài đặt mã nhúng, Thiết lập.
- **AI providers:** DeepSeek, OpenAI, Google Gemini, Anthropic và endpoint tương thích OpenAI (custom). Key tập trung hoặc key riêng theo chatbot, mã hóa AES-256-GCM. Hỗ trợ streaming SSE, timeout, temperature, max tokens, context limit, test connection.
- **Bot Instructions có cấu trúc:** vai trò, phạm vi, quy tắc trả lời, giọng điệu, ngôn ngữ, chủ đề cấm, xử lý khi thiếu thông tin, chuyển nhân viên. Lưu nháp, publish, lịch sử phiên bản, khôi phục vào bản nháp.
- **Knowledge Base độc lập:** Website Crawl, URL cụ thể, Sitemap, tệp PDF/DOCX/XLSX/TXT/CSV/Markdown, nội dung nhập tay, FAQ. **Tải tệp hàng loạt:** chọn nhiều tệp trong một lượt (mặc định tối đa 20 tệp), upload tuần tự từng tệp thành nguồn riêng, giới hạn mặc định **25 MiB mỗi tệp** (cấu hình `KNOWLEDGE_UPLOAD_MAX_BYTES` tới 64 MiB; `.env` cũ có `UPLOAD_MAX_BYTES=10485760` không còn chặn nhầm tệp 13 MB), hiển thị tiến độ, bỏ từng tệp trước khi gửi và giữ lại tệp lỗi để thử lại. Trạng thái nguồn, lỗi, retry, preview, tìm kiếm, re-index từng nguồn/toàn bộ, indexing nền.
- **RAG theo thế hệ:** mỗi lần lập chỉ mục tạo generation mới và chỉ chuyển active sau khi thành công; lỗi giữ nguyên phiên bản cũ. Tìm kiếm từ khóa BM25 tiếng Việt có dấu/không dấu, ưu tiên nguồn “chính thức”, chỉ gửi các đoạn liên quan vào LLM.
- **Ẩn nguồn tham khảo:** vào **Cấu hình AI → Conversation Settings → Nguồn tham khảo trong câu trả lời**, tắt công tắc rồi Lưu nháp + Publish để widget khách hàng không hiện khối “Nguồn tham khảo” (API công khai cũng không trả metadata nguồn cho phiên mới); quản trị viên vẫn thấy nguồn đã truy xuất trong lịch sử Hội thoại/Playground. Khi đang hiển thị, mỗi tài liệu chỉ xuất hiện một lần dù truy xuất nhiều đoạn/chunk, không lặp tên file.
- **Appearance Split View:** cấu hình branding, màu, font, avatar/logo, kích thước cửa sổ chat, light/dark, display rules theo thiết bị/URL/giờ làm việc; **Live Preview tương tác dùng đúng runtime của widget thật** (cùng `widget-core.js`) trên desktop/mobile.
- **Contact Widget Builder:** thay thế danh sách kênh cũ bằng trình quản lý động: ba chế độ **Multi-channel Contact / AI Chat Only / Contact Only**, nút chính (icon/ảnh upload, màu, kích thước, bo góc, viền, bóng, hiệu ứng hover/click/mở, đổi icon khi mở, z-index), vô hạn kênh liên hệ, kéo-thả sắp xếp, ẩn theo desktop/mobile, bật/tắt, nhân bản, template Zalo/Messenger/WhatsApp/Facebook/Instagram/Telegram/TikTok/X/Hotline/Email/AI/Custom, cấu hình action độc lập với icon, **3 mức kế thừa default → widget → channel override**, upload logo có xử lý tự động. Kênh tùy chỉnh hoàn toàn (tên bất kỳ + logo + URL/action) hiển thị ngay, không cần code hay rebuild.
- **Logo thông minh:** upload PNG/JPG/JPEG/WebP/SVG tối đa 2 MB; SVG được sanitize nghiêm ngặt rồi rasterize thành PNG; chỉ cắt khoảng trống **trong suốt thật** (PNG có alpha channel nhưng đục hoàn toàn không bị trim), giữ ảnh nền đục/màu trắng gốc nguyên vẹn, chuẩn hóa tối đa 256 px, giữ tỷ lệ/nền trong suốt, không phóng to ảnh nhỏ; phân tích màu chủ đạo, đề xuất nền/chữ tương phản; **cảnh báo trong Admin nếu ảnh upload không có nền trong suốt** (lưu metadata để còn cảnh báo sau reload). Mặc định icon upload giữ màu gốc; có tùy chọn **CSS mask đơn sắc** dùng màu icon trong Admin cho ảnh upload có nền trong suốt, vô hiệu hóa khi ảnh đục. Ba chế độ logo: icon trên nền màu, full image, transparent. Hệ thống không tự đổi/xóa màu trắng hoặc nền ảnh thay admin; màu gợi ý chỉ áp dụng khi admin bấm “Dùng bộ màu gợi ý”.
- **Playground:** chat thử với bản nháp đã lưu, so sánh với bản đã publish, xem thời gian, token, chi phí ước tính, nguồn RAG, lỗi provider.
- **Conversations:** tìm kiếm/lọc theo chatbot, trạng thái, thời gian; cột thông tin thu gọn; đánh dấu cần hỗ trợ; export CSV; chuyển câu hỏi chưa được giải đáp thành FAQ.
- **Analytics thực tế:** hội thoại, tin nhắn, khách ẩn danh, thời gian phản hồi, feedback, câu chưa giải đáp, câu hỏi phổ biến, token, chi phí ước tính, lỗi API; **Contact Widget Analytics** riêng cho lượt hiển thị widget, lượt mở danh sách, click từng kênh và tỷ lệ click, lượt mở AI Chatbot, hội thoại AI thực tế, so sánh kênh, tỷ lệ click theo desktop/mobile, phân bổ theo ngày/giờ (UTC), top URL trang và phần trăm tỷ trọng. Nêu rõ click kênh không phải xác nhận tin nhắn đã gửi thành công qua nền tảng ngoài. Có định nghĩa chỉ số rõ ràng; không suy diễn tỷ lệ giải quyết thành công.
- **AI answer cache & prompt cache:** câu trả lời thành công cho **lượt hỏi đầu tiên** (conversation chưa có history) được lưu per-bot 24 giờ mặc định (`ai_answer_cache`); khóa SHA-256 gồm published version, KB generation, provider/model/tham số sinh và toàn bộ prompt thực tế (RAG + instructions), nên không dùng chéo bot và tự vô hiệu khi publish, đổi model, đổi instruction hoặc KB có generation mới. Câu hỏi trùng khớp sau chuẩn hóa NFC/case/khoảng trắng trả lại câu trả lời đã cache, **không gọi provider, không ghi usage_logs**, vẫn tạo conversation/token và lưu message riêng với `cache_hit=1`, token/cost 0; SSE nhận một delta rồi done. Follow-up có history, Playground, câu fallback/không nguồn, lỗi provider đều **không dùng/không ghi cache câu trả lời**. Cache giới hạn 500 mục/bot (LRU + xóa hết hạn mỗi giờ); `AI_ANSWER_CACHE_TTL_SECONDS=0` tắt; lỗi cache bị coi như miss không làm hỏng chat. **Prompt cache:** phần hướng dẫn ổn định được tách khỏi RAG context thay đổi; OpenAI/DeepSeek dùng auto prefix caching, Anthropic gửi `cache_control: ephemeral` trên system block ổn định; token cache provider báo về (`prompt_tokens_details.cached_tokens`, `prompt_cache_hit_tokens`, `cache_read_input_tokens`, cache creation) được ghi nhận vào usage/message. **Admin → mỗi chatbot → tab “Cache AI”** hiển thị bật/tắt toàn hệ thống, TTL, từng câu trả lời đang cache kèm câu hỏi/answer preview/model/provider báo, số lần trúng, saved token/cost ước tính, hạn dùng; hội thoại có nhãn “Trúng cache AI” và token đọc từ prompt cache. **Chi phí ước tính** dùng đủ ô trong Cài đặt → Bảng giá AI: input cache miss, input cache hit, output, và giá thấp điểm DeepSeek; token provider báo + ngày giờ UTC quyết định đơn giá. Mặc định mới là DeepSeek Flash V4.1-Flash-1214; `deepseek-chat`/`deepseek-reasoner` là alias cũ đã ngừng 24/07/2026, UI cảnh báo và nên đổi sang `deepseek-flash` rồi publish. Khi provider loại DeepSeek dùng `deepseek-flash`, backend gửi `thinking: { type: "disabled" }` để giữ hành vi non-thinking như alias cũ; model khác/custom không tự gửi cờ này.
- **Lead Capture Form & Customer Leads:** mỗi chatbot có tab **Lead Capture Form** (cấu hình bật/tắt, button/title/description/submit/success; Form Builder 9 loại trường text/phone/email/textarea/dropdown/radio/checkbox/date/number, thêm/sửa/xóa/bật-tắt/kéo thả hoặc mũi tên, placeholder/hướng dẫn/bắt buộc/lựa chọn; xem trước Desktop/Mobile); tab **Đồng ý dữ liệu cá nhân** (bên kiểm soát, URL chính sách, liên hệ bảo vệ dữ liệu, thời hạn lưu trữ, tiêu đề/nội dung/nhãn checkbox, tạo nội dung mẫu từ cấu hình, phê duyệt bắt buộc, lịch sử phiên bản bất biến); tab **Email Notification** (Resend API key mã hóa/che, Sender Name/Email, nhiều Recipient, CC/BCC, subject, HTML template placeholder động, lưu và gửi thử). Tab **Customer Leads** (lọc/tìm kiếm, chi tiết snapshot field + đồng ý, trạng thái New/Contacted/In Progress/Completed, ghi chú nội bộ, email Pending/Sent/Failed, gửi lại, CSV, xóa theo quyền). Widget hiện button trong footer chat (không tự mở), form inline không chuyển trang, giữ field khi đóng/mở trong phiên, checkbox đồng ý **mặc định không tick** + nút gửi disabled cho đến khi đồng ý, validate từng field, loading/chống gửi trùng, thông báo thành công. Backend kiểm tra consent, lưu lead + snapshot trước/sau email lỗi, gửi Resend tới nhiều người nhận, retry backoff + Idempotency-Key, rate limit IP/visitor/bot. Chi tiết và lưu ý pháp lý: [Lead Capture](docs/LEAD-CAPTURE.md).
- **Widget khách hàng:** widget liên hệ nổi với nút chính cấu hình được (mặc định tròn 64 px, icon điện thoại, nền tối, offset 32 px desktop / 16 px mobile); **Multi-channel Contact** mở danh sách kênh dọc từ dưới lên, kênh là nút tròn theo `channelDefaults.buttonSize` (mặc định 56 px), icon mặc định 30 px ≈ 54% đường kính (ảnh 24 px với nút 48 px tùy cấu hình), `object-fit: contain`, không thêm nền/viền/padding CSS lên thẻ `img`, màu/icon/kích thước/khoảng cách kế thừa cấu hình Admin. **Desktop:** hover cùng nút mở rộng tại chỗ thành viên thuốc (gắn cạnh cố định theo trái/phải, không nhảy vị trí, không thanh cuộn ngang), icon cố định trong vùng bên trái bằng chiều cao nút, label căn giữa phần còn lại với padding cân đối, màu chữ 100% opacity và đọc rõ; thời lượng/easing/màu hover cấu hình được. **Mobile (≤767 px hoặc Live Preview Mobile):** luôn hiển thị các nút con dạng icon tròn như trạng thái thu gọn desktop, không mở label/hover giả lập, chạm **một lần** là thực hiện hành động (AI/URL/gọi/email…), các nút cùng kích thước, thẳng cột với nút chính, khoảng cách đều theo Admin. Cấu hình `mobile.labelMode=show_labels/tap_to_reveal` từ bản cũ được chuẩn hóa/ignore về `icon_only`. **AI Chat Only** mở thẳng chatbot; **Contact Only** không tạo DOM cửa sổ chat, không gọi LLM/API key/Knowledge Base. ESC/click ngoài/tự thu gọn đóng menu; lịch sử chat giữ nguyên khi đóng/mở lại. Cửa sổ chat vẫn có welcome, câu hỏi gợi ý, quick replies, streaming SSE, typing indicator, Markdown an toàn, nguồn, copy, thumbs up/down, retry, reset, offline/error; Shadow DOM cách ly CSS, không làm shift layout trang, nhiều kênh bị giới hạn theo viewport. Font Inter self-host được đăng ký ở document head để widget thật và Live Preview dùng cùng font/metric.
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
2. Cấu hình AI, Knowledge Base, System Prompt, giao diện; **Publish**. Có thể chọn **Contact Only** trong Contact Widget → Chế độ nếu chỉ muốn dùng các kênh liên hệ: khi đó không cần AI Provider, API key hay Knowledge Base.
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
  image-processor.js      xử lý logo: kiểm tra ảnh, sanitize SVG, trim, resize, phân tích màu/tương phản
  contact-widget-migration.js  migration một lần cấu hình cũ → contactWidget (giữ mode AI Chat Only)
  bot-service.js          vòng đời bot, draft/publish/version, domain, asset
  knowledge.js, rag.js    nguồn, job nền, thế hệ chỉ mục, BM25 tiếng Việt
  crawler.js              crawler an toàn (chặn SSRF, robots.txt, sitemap)
  providers.js, chat.js   adapter AI, streaming, prompt, usage/cost, lịch sử
  file-parser*.js         đọc PDF/DOCX/XLSX/TXT/CSV/MD trong worker giới hạn RAM
  legacy-migrate.js       migration từ bản đơn chatbot
  routes/                  auth, bots, knowledge, playground, conversations,
                           analytics, providers, settings, public (widget)
admin/                    React + TypeScript + Vite Admin Portal
widget/src/               widget-core.js dùng chung cho widget thật & Live Preview; entry + CSS
shared/                   contact-widget.js (schema, template, normalize/resolve) và Markdown an toàn
scripts/                  build-widget, migrate-legacy, mock provider cho dev
tests/                    unit + API end-to-end + migration (node:test)
docs/                     kiến trúc, triển khai, bảo mật, migration, QA
```

## Kiểm thử

```bash
npm test                      # unit + API nhiều chatbot + migration (cần Node 24)
npm run build                 # kiểm tra build Admin + widget
```

Bộ test hiện có **77 ca** (chạy `node --test`): API test dùng một OpenAI-compatible mock server (stream + non-stream), tạo chatbot thật trong database tạm, kiểm tra cô lập RAG/domain, streaming SSE, feedback, phân quyền agent, lỗi provider, rate limit, ngân sách, lỗi indexing giữ thế hệ cũ và khởi động lại vẫn giữ dữ liệu. Test cache AI kiểm tra hit/miss không gọi provider, zero token/cost và không ghi usage_logs nhưng vẫn lưu message/token hội thoại; SSE hit; follow-up có history và Playground bypass; cô lập bot; đổi nháp không invalidate, publish version và KB generation invalidate; fallback/lỗi provider không bị cache; TTL hết hạn, giới hạn LRU per-bot và kill switch TTL=0; chuẩn hóa usage cached token OpenAI/DeepSeek/Anthropic và block prompt cache Anthropic; API `/api/bots/:id/ai-cache` + câu hỏi/number hits; provider-reported model; model `deepseek-flash` gửi `thinking:disabled` qua provider type DeepSeek. Test bảng giá kiểm tra UTC peak/offpeak, cache hit/miss, giá V4.1 Flash/Pro, migration một lần và backfill chi phí cũ. Test Lead Capture: cấu hình shared/default/normalizer/validate 9 loại trường, consent mẫu; API với mock Resend local kiểm tra bật/tắt, publish tạo phiên bản đồng ý, thiếu đồng ý không lưu/không gửi, validate lỗi, gửi thành công nhiều người nhận, click trùng cả tuần tự/đồng thời, email lỗi vẫn lưu + tự retry/manual retry không nhân bản, API key không trả về, key sai, RBAC viewer/editor/không access, CSV, đổi form giữ snapshot cũ, purge hết hạn, rate limit 3 lớp. Test migration tạo dữ liệu `settings.enc` + `index.json` phiên bản cũ và kiểm tra prompt, API key, file, URL, giao diện, icon được giữ lại.

## Tài liệu

- [Kiến trúc & thiết kế dữ liệu](docs/ARCHITECTURE.md)
- [Triển khai, backup/restore, vận hành](docs/DEPLOYMENT.md)
- [Bảo mật & giới hạn đã biết](docs/SECURITY.md)
- [Migration từ phiên bản cũ](docs/MIGRATION.md)
- [Báo cáo kiểm thử & QA giao diện](docs/QA-REPORT.md)
- [Lead Capture: thiết kế, email, đồng ý dữ liệu cá nhân & lưu ý pháp lý](docs/LEAD-CAPTURE.md)
- [Knowledge Base: tải nhiều tệp, giới hạn dung lượng & kiểm thử](docs/KNOWLEDGE-UPLOAD.md)

## Cấu hình & giới hạn cần biết

- Database là **một file SQLite** trên volume bền vững; phù hợp một instance backend. Không chạy nhiều replica cùng ghi một volume. Khi cần scale ngang, chuyển lớp lưu trữ sang PostgreSQL (các truy vấn đã cô lập theo `bot_id`).
- RAG dùng **BM25 từ khóa tiếng Việt có dấu/không dấu + ưu tiên nguồn chính thức**, không cần vector DB/embedding API. Có thể thay `searchBotKnowledge` bằng semantic/hybrid search sau này mà không đổi schema nguồn.
- Chống prompt injection bằng cách tách System Prompt khỏi dữ liệu RAG, đánh dấu dữ liệu nguồn là không đáng tin và không gửi toàn bộ KB; không có hệ thống nào đảm bảo chống injection tuyệt đối. Không đưa bí mật vận hành vào Knowledge Base.
- Bộ test dùng mock provider. Cần UAT với API key thật của từng provider trước khi vận hành production; chi phí trong báo cáo là ước tính theo bảng giá bạn cấu hình.
- Không có đăng ký tự phục vụ, quên mật khẩu qua email hay billing. Owner tạo tài khoản trong **Cài đặt → Đội ngũ & phân quyền**.
- **Contact Only** không gọi LLM, không cần AI Provider/API key/Knowledge Base; endpoint public chat và Playground của bot này trả lỗi rõ ràng. Multi-channel chỉ bắt buộc cấu hình AI khi có kênh AI Chatbot đang bật; nếu chỉ dùng kênh ngoài thì không cần provider.
- **Logo upload** dùng Sharp (cài tự động qua `npm ci`, có prebuilt native binary cho nền tảng phổ biến). SVG chỉ được phục vụ dưới dạng PNG đã rasterize sau khi sanitize; ảnh đục không bị trim/cắt nền, chỉ ảnh có pixel trong suốt thật mới được cắt phần trống; nền trắng/chi tiết trắng trong ảnh được giữ nguyên. Ảnh đục được cảnh báo trong Admin và không cho chọn CSS mask đơn sắc; metadata ảnh lưu trong `bot_assets.meta_json` để cảnh báo còn sau reload. Mobile luôn icon-only và một chạm là hành động; `labelMode` cũ được bỏ qua khi render. Analytics dùng múi giờ UTC cho phân bổ ngày/giờ.
- **Cache:** bật mặc định; bảng `ai_answer_cache` giữ tối đa `AI_ANSWER_CACHE_MAX_ENTRIES` (mặc định 500) mục/bot, TTL `AI_ANSWER_CACHE_TTL_SECONDS` (mặc định 86400 giây, đặt 0 để tắt hoàn toàn). `AI_PROMPT_CACHE=false` tắt cache breakpoint chủ động Anthropic. Cache chỉ dùng cho **lượt đầu tiên không history**; câu trả lời cho follow-up vẫn gọi model. Token cache provider được ghi nhận (`cached_input_tokens`, `cache_creation_input_tokens`) và **được dùng để ước tính giá cache hit** theo bảng giá; các cột giá giờ thấp điểm hiện áp dụng cho DeepSeek (01–04h, 06–10h UTC, T2–T6, chưa trừ ngày lễ Trung Quốc). Bảng giá lưu thay đổi chỉ áp dụng cho lượt gọi mới; lần nâng cấp này có backfill một lần với hàng gọi DeepSeek còn dùng đúng giá mặc định cũ. Prompt cache của OpenAI/DeepSeek/Gemini phụ thuộc ngưỡng và chính sách nhà cung cấp; Anthropic được gửi breakpoint rõ ràng nhưng chỉ cache hiệu quả khi prefix ổn định đủ ngưỡng tối thiểu của model. Model `deepseek-flash` qua provider type DeepSeek gửi thêm `thinking: disabled` để tương thích hành vi non-thinking cũ; cần UAT với API key thật để xác nhận model/usage trước khi dựa hoàn toàn vào số liệu cache provider.
- **Lead Capture:** bật/tắt và publish từng bot; chỉ hoạt động khi chatbot có AI Chat channel đang bật. Dữ liệu khách là PII: bảo vệ encryption key/backup, DB; không đưa vào LLM/log; email Resend là bên xử lý thêm và cần rà soát nghĩa vụ chuyển dữ liệu xuyên biên giới/hồ sơ đánh giá tác động (xem [LEAD-CAPTURE.md](docs/LEAD-CAPTURE.md)). Mẫu đồng ý mặc định là văn bản tham khảo AI soạn từ thông tin Admin nhập, bắt buộc Admin rà soát + tick phê duyệt rồi publish; đổi form/info/thông báo thì phải duyệt lại. `LEAD_LIMIT_IP_10MIN` (5), `LEAD_LIMIT_VISITOR_10MIN` (3), `LEAD_LIMIT_BOT_10MIN` (30), `LEAD_EMAIL_MAX_ATTEMPTS` (8), `LEAD_EMAIL_RETRY_BASE_SECONDS` (60), `LEAD_EMAIL_RETRY_MAX_SECONDS` (21600), `LEAD_EMAIL_RETRY_INTERVAL_MS` (30000), `LEAD_EMAIL_TIMEOUT_MS` (12000), `RESEND_API_BASE_URL` (mặc định https://api.resend.com; chỉ đổi cho kiểm thử nội bộ). Resend API key mã hóa bằng `ENCRYPTION_KEY`, không trả khỏi server. Chưa có webhook bounce/delivery nên Sent chỉ có nghĩa Resend đã nhận yêu cầu. Không tự lập hồ sơ pháp lý thay doanh nghiệp; cần pháp lý/DPO rà soát trước khi dùng production.
