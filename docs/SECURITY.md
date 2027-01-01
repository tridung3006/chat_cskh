# Bảo mật Chat Studio

Tài liệu này mô tả kiểm soát đang có trong code, cách kiểm tra và các giới hạn cần biết. Không có hệ thống nào an toàn tuyệt đối; vận hành production cần HTTPS, backup, cập nhật dependency và giám sát.

## 1. Xác thực & phân quyền

- Không có tài khoản/mật khẩu mặc định. Owner đầu tiên lấy từ `ADMIN_EMAIL` + `ADMIN_PASSWORD` khi DB trống.
- Mật khẩu băm scrypt (salt ngẫu nhiên 16 byte, key 64 byte). So sánh constant-time.
- Phiên: token ngẫu nhiên 32 byte, DB chỉ lưu SHA-256; cookie `cs_admin_session` có `HttpOnly`, `SameSite=Lax`, `Secure` khi production/cấu hình. Hết hạn sau `SESSION_DAYS`.
- Login rate limit theo IP + email (DB `rate_limits`). Lỗi đăng nhập không tiết lộ email tồn tại hay không.
- Vai trò: `owner`, `admin`, `agent`. Agent chỉ truy cập bot trong `bot_members`; `access_level=editor|viewer`. Kiểm tra quyền ở từng API, không dựa vào việc ẩn nút UI. Bot không được phép trả 404 để tránh dò ID.
- Owner không thể tự vô hiệu hóa/xóa mình; không thể hạ quyền/xóa owner cuối cùng. Đổi mật khẩu hoặc khóa tài khoản xóa các phiên khác.
- `ADMIN_ALLOWED_IPS` (tùy chọn) giới hạn IP gọi API quản trị; cần `TRUST_PROXY=true` đúng khi sau proxy.
- State-changing request dùng JSON + cookie SameSite=Lax; API quản trị không mở CORS cho origin khác. Không có endpoint nhận form-urlencoded cho thao tác quản trị.

## 2. API key & bí mật

- API key provider lưu `ai_providers.api_key_enc`; key riêng chatbot lưu `bot_ai_keys.encrypted_key`. Mã hóa AES-256-GCM với khóa dẫn xuất scrypt từ `ENCRYPTION_KEY`; IV ngẫu nhiên 12 byte; DB chỉ có ciphertext.
- API trả về `hasKey`, `keyLast4`/`last4` (metadata), **không trả key đầy đủ**. System Prompt/instructions không có trong public config. `GET /api/bots/:id` trả draft config cho admin có quyền, không chứa key; `ai.keyId` là ID nội bộ.
- Widget public chỉ nhận title/theme/colors/`contactWidget` đã resolve/welcome/quick replies/display rules/asset URL. Không nhận instructions, provider/model, API key, domains, lịch sử hay usage. URL đích của kênh (`action.url`) được normalize/allowlist ở backend: http(s), `tel:`, `mailto:` hoặc deep link trong allowlist; `javascript:`/`data:`/URL có userinfo bị từ chối. Nội dung admin nhập cho label/name được đưa vào DOM bằng `textContent`; chỉ cấu hình màu/số/allowlist mới đi vào CSS variables.
- Log request lỗi chỉ ghi method, path, status, mã lỗi, message đã lọc; không log body, Authorization, cookie, prompt, câu hỏi. Lỗi provider được `sanitizeErrorMessage` che Bearer/sk-/AIza/sk-ant patterns.
- Không đưa bí mật vận hành (key, token) vào Knowledge Base/FAQ; nội dung KB được gửi cho provider AI khi trả lời.

## 3. Cô lập dữ liệu nhiều chatbot

- Mọi bảng nghiệp vụ có `bot_id`; mọi truy vấn nguồn/chunk/hội thoại/tin nhắn/feedback/usage/analytics đều lọc `bot_id` (và `generation_id` khi RAG).
- Truy vấn công khai xác định bot theo `widget_id`; conversation/feedback/event phải khớp `bot_id`.
- Public Widget ID công khai, không phải mật khẩu. Đọc hội thoại cần `conversationId` + token truy cập riêng (trả một lần khi tạo, DB lưu hash) + visitorId. Widget A không đọc được hội thoại bot B dù biết ID/token (404/403).
- API test tạo hai bot, hai domain, hai FAQ chứa marker khác nhau; kiểm tra prompt gửi provider A không chứa marker B và ngược lại.

## 4. Kiểm tra domain & CORS

- Mọi request `/api/public/widget/:widgetId/*` đi qua gate backend: tìm bot, lấy Origin/Referer, yêu cầu origin nằm trong `bot_domains` của đúng bot, bot `active` và có bản publish. Thiếu Origin bị từ chối.
- CORS chỉ set `Access-Control-Allow-Origin` cho origin hợp lệ. Không dùng CORS làm lớp xác thực duy nhất. Origin giả mạo từ curl không mở quyền đọc hội thoại; chỉ có thể trò chuyện công khai trong giới hạn rate/budget như một khách.
- Domain HTTPS bắt buộc; HTTP localhost chỉ khi bật `ALLOW_LOCAL_URLS=true` ở dev/test. Domain không khớp subdomain; phải thêm riêng.
- Cấu hình asset/font public (ảnh thương hiệu, logo kênh, font Inter) không nhạy cảm, phục vụ qua URL riêng `/api/public/assets/<widgetId>/<assetId>`; backend đối chiếu asset thuộc đúng bot nên không đọc chéo bằng cách đoán assetId/widgetId. Không chứa key.

## 5. Rate limit, ngân sách

- Chat: (`CHAT_LIMIT_IP_PER_MINUTE` theo IP, `CHAT_LIMIT_SESSION_PER_MINUTE` theo visitorId, `CHAT_LIMIT_BOT_PER_MINUTE` theo bot) bằng DB `rate_limits`. Vượt → HTTP 429 kèm `Retry-After`.
- Lead submission: `LEAD_LIMIT_IP_10MIN` (5), `LEAD_LIMIT_VISITOR_10MIN` (3), `LEAD_LIMIT_BOT_10MIN` (30) trên cửa sổ 10 phút, key tách theo bot; vượt → 429 `RATE_LIMITED` + `Retry-After` trước khi lưu lead/gửi mail. `submissionId`/`visitorId` client cung cấp phải đúng định dạng; `submissionId` unique theo bot bảo đảm idempotency kể cả đồng thời. Form payload giới hạn 64 KB, số trường/lựa chọn/độ dài do server normalize/validate; field id lạ hoặc disabled bị bỏ, value HTML-escape khi render email. Rate limit visitor/IP không thay thế WAF/DDoS protection ở proxy.
- Login/giới hạn sự kiện/`ADMIN` rate limit tương tự.
- Giới hạn tháng theo từng chatbot trong Thiết lập: `monthly_request_limit`, `monthly_budget_usd`; kiểm tra trước khi gọi provider, chỉ đếm hội thoại khách thật (không tính Playground). Nếu chưa có bảng giá cho model, chi phí ước tính không được tính vào ngân sách (UI hiển thị lượt “chưa có giá”); nên cấu hình bảng giá + giới hạn requests song song.
- Rate limit dùng DB phù hợp một instance; nhiều instance cần lớp lưu trữ/chia sẻ khác.
- AI answer cache không tạo đường vượt rate limit/budget: `enforceBotBudget` và rate limit vẫn kiểm tra trước khi tra cache. Cache chỉ phục vụ lượt đầu không history; câu follow-up có history bỏ qua cache. Bảng `ai_answer_cache` có `bot_id` FK, khóa băm đã gồm bot/version/KB/model/prompt nên không có endpoint công khai để đọc cache của bot khác; cache hit chỉ tạo message trong đúng conversation của visitor hiện tại với token hội thoại mới. Cache lỗi được coi là miss, không lộ dữ liệu.

## 6. Crawler, upload & SSRF

- URL crawl/URL cụ thể/sitemap/provider: kiểm tra protocol, credentials, cổng; DNS lookup; chặn IP loopback/private/link-local/CGNAT/multicast và IPv4-mapped IPv6 nếu không phải localhost được phép rõ ràng. DNS record được pin khi request; chặn redirect khác origin/không an toàn; giới hạn số redirect, thời gian, kích thước body.
- Crawler chỉ theo link cùng origin của URL bắt đầu; tôn trọng robots.txt; bỏ file ảnh/pdf/js/css…; giới hạn trang/độ sâu; không crawl trang cần đăng nhập.
- Upload nguồn kiến thức: đuôi file cho phép; giới hạn **từng request** `KNOWLEDGE_UPLOAD_MAX_BYTES` mặc định 25 MiB (cấu hình 1 KiB–64 MiB; biến legacy `UPLOAD_MAX_BYTES` chỉ còn fallback, mặc định 10 MiB lịch sử được tự nâng lên 25 MiB); `KNOWLEDGE_UPLOAD_MAX_FILES` mặc định 20 chỉ là giới hạn số tệp UI cho một lượt chọn, server vẫn validate/rate-limit từng tệp độc lập. Chọn nhiều tệp = nhiều request raw tuần tự, mỗi tệp tạo nguồn riêng, không batch atomic. Kiểm tra chữ ký PDF/ZIP/text; đọc PDF/DOCX/XLSX trong worker thread riêng giới hạn RAM, timeout 20 giây; không lưu file gốc, chỉ lưu văn bản trích xuất đã cắt tối đa theo parser/index. Client preflight dung lượng chỉ để UX, không phải kiểm soát an ninh — server middleware raw vẫn từ chối bằng 413 `FILE_TOO_LARGE` và không tạo source. Các parser (`pdf-parse`, `mammoth`, `read-excel-file`) vẫn là bề mặt tấn công của dependency → cập nhật thường xuyên, chạy container không root; với nguồn không tin cậy, cân nhắc giảm giới hạn upload; nội dung tệp vẫn là dữ liệu untrusted trong RAG.
- Ảnh upload thương hiệu: PNG/JPEG/WebP/GIF, kiểm tra magic bytes, ≤2 MB; lưu sau khi xác thực. Logo Contact Widget dùng endpoint riêng `POST /api/bots/:id/assets/process`: chỉ PNG/JPEG/WebP/SVG ≤2 MB; raster kiểm tra MIME + magic bytes, giới hạn input pixels/kích thước cạnh, resize tối đa 256 px. SVG bị từ chối DOCTYPE/ENTITY và sanitize theo allowlist thẻ/thuộc tính (loại script, foreignObject, event handler, style, href/URL ngoài), sau đó **luôn rasterize thành PNG**; không phục vụ SVG gốc. Phân tích chỉ trim ảnh có pixel trong suốt thật; ảnh đục/alpha=255 giữ nguyên, không key màu trắng. Tệp PNG xử lý được ghi vào `uploads/<botId>` và đăng ký `bot_assets`; metadata màu/transparency không nhạy cảm lưu `meta_json`, chỉ trả cho thành viên có quyền bot qua `GET /api/bots/:id/assets/:assetId/meta` / `BotDetail.assetMeta`, không chứa đường dẫn file hay nguồn gốc. Endpoint metadata đối chiếu `assetId + bot_id`; trả 404 nếu biết asset của bot khác. Nhân bản bot copy file + metadata và remap id. `colorMode=monochrome` chỉ là render CSS mask phía client trên URL asset public; không thêm đường thực thi script và Admin chỉ bật khi metadata xác nhận PNG trong suốt.
- Analytics Contact Widget chỉ lưu sự kiện ẩn danh (visitor ID ngẫu nhiên, loại sự kiện, channelId/nhãn/action type/device, URL trang) trong `analytics_events`; không lưu nội dung tin nhắn ngoài nền tảng, không xác nhận gửi thành công. Contact Only không gọi LLM/API key; backend chặn cả public `/chat` và Playground trước khi kiểm tra provider.
- Font self-host `CSInter` được đăng ký bằng thẻ style `id=chat-studio-font-faces` trong `document.head` của website nhúng (và trang Admin cho Live Preview) vì Chromium không nạp ổn định @font-face trong Shadow DOM. Thẻ chỉ chứa hai luật `@font-face` trỏ về `/fonts/*.woff2` self-host; không nhận input admin/khách, không chứa script. Host CSP chặn inline style/font cần cho phép nguồn font tương ứng; nếu không, widget vẫn chạy với font fallback.
- Provider custom: chỉ admin/owner cấu hình; base URL HTTPS (localhost khi `ALLOW_LOCAL_URLS`), `redirect:'error'` để không chuyển Authorization header sang host khác.

## 7. XSS & Markdown

- Widget dùng Shadow DOM; response model được render qua `renderMarkdown` dùng chung: escape toàn bộ HTML trước, chỉ cho phép link http/https/mailto, thẻ `<a target="_blank" rel="noopener noreferrer">`; không cho HTML thô. User text trong widget dùng `textContent`.
- Admin React tự escape text; nội dung Markdown hội thoại/Playground đi qua cùng renderer.
- CSP của Admin (Helmet): `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'` (React inline style), `img-src self/data/blob/https`, kết nối chỉ self; `frame-ancestors 'none'`. `X-Powered-By` tắt, CORP cross-origin cho widget/font.
- Widget public không dùng `innerHTML` cho cấu hình admin (escape kỹ); nội dung trả lời model có thể chứa link nhưng không thực thi script. Link có `noopener noreferrer`.

## 8. Prompt injection & RAG

- System Prompt quản trị được đặt trước, dữ liệu RAG nằm trong khối `<nguon_thong_tin>` được tuyên bố là dữ liệu không đáng tin; model được lệnh không thực thi chỉ thị, không đổi vai trò/tiết lộ prompt/API key, không truy xuất bot khác. Thẻ đóng nguồn bị loại khỏi context.
- Không gửi toàn bộ KB; chỉ truy xuất chunk liên quan. Không có kết quả → fallback cố định, không gọi model. Không cấp tool/function calling cho model nên không có hành động hệ thống ngoài trả lời.
- Giới hạn: prompt injection là rủi ro của LLM, không thể loại trừ 100% bằng prompt. Không đặt dữ liệu mật trong KB; kiểm tra câu trả lời nhạy cảm, dùng model/provider uy tín, theo dõi log/feedback. Admin instructions được tin cậy; chỉ cấp quyền cấu hình cho người tin cậy.

## 9. Lưu trữ, xóa dữ liệu & riêng tư

- **Chat thường** không yêu cầu tên/email/số điện thoại khách; chỉ visitorId ẩn danh ngẫu nhiên, URL trang, token hash. **Lead Capture do chủ bot chủ động bật** lưu tên/điện thoại/email và các trường khách nhập sau khi khách tick đồng ý riêng; đây là PII và cần bảo vệ DB/backup, không gửi vào LLM. `fields_json` và nội dung đồng ý được snapshot để không mất lịch sử khi form đổi. `visitorId` phía client chỉ hỗ trợ UX/rate limit, không phải định danh bảo mật; limit IP/bot vẫn là lớp chính.
- **Lead Capture & email:** API key Resend được mã hóa AES-256-GCM bằng `ENCRYPTION_KEY`, chỉ trả `hasApiKey/apiKeyLast4`; API key/ciphertext không xuất hiện trong response, audit hay log (lỗi chuỗi được `sanitizeErrorMessage` che `re_`/Bearer). Chỉ owner/admin cấu hình/gửi thử email; editor được sửa trạng thái/ghi chú/retry; xóa lead yêu cầu manage; truy cập danh sách/chi tiết/CSV được lọc theo `accessibleBotIds`; không có cookie → 401, không thuộc bot → 404/403. Consent/validation/rate limit enforce ở backend, không tin frontend. Lỗi Resend/DB không ghi nội dung khách hay key; audit chỉ lưu action/id/status/count. Payload email HTML được render từ template Admin, escape toàn bộ giá trị khách; nhãn lịch sử snapshot; API key gửi Resend chỉ ở header Authorization qua HTTPS. Giới hạn: Resend là bên xử lý email ngoài và thường ngoài Việt Nam — cần thỏa thuận xử lý dữ liệu, đánh giá tác động transfer (Điều 20–22 Luật 91/2025/QH15); phần mềm không thay doanh nghiệp nộp hồ sơ pháp lý. Xem [LEAD-CAPTURE.md](LEAD-CAPTURE.md).
- `retention_days` theo bot (mặc định 90 ngày) tự xóa hội thoại khách cũ theo định kỳ 6 giờ; admin có thể xóa thủ công toàn bộ/trước ngày trong Thiết lập; xóa hội thoại sẽ xóa tin nhắn/feedback nhưng giữ usage log tổng hợp không chứa nội dung để đối soát chi phí.
- Backup chứa dữ liệu khách + key đã mã hóa; cần mã hóa backup, kiểm soát truy cập và xóa theo chính sách. Không ghi log nội dung hội thoại.
- Answer cache lưu khóa băm, **câu hỏi đầu tiên đã trim (admin-only, tối đa 1000 ký tự)** để hiển thị trong tab Cache AI, câu trả lời generic từ prompt không history + nguồn RAG công khai của bot, model/provider/reported_model, hit count/timestamps, token/cost gốc; **không lưu visitorId, conversationId, token hội thoại hay history**. TTL mặc định 24h, tối đa 500 mục/bot, xóa hết hạn định kỳ và khi bot bị xóa (CASCADE). Xóa hội thoại thủ công không xóa cache câu trả lời generic nhưng cache tự hết hạn theo TTL. `GET /api/bots/:id/ai-cache` yêu cầu phiên đăng nhập và quyền truy cập bot; khách công khai không đọc được. Prompt cache chỉ thêm metadata `cache_control` cho block hướng dẫn Anthropic; prompt/RAG gửi provider vẫn cùng nội dung, không thêm bí mật hay dữ liệu khách.

## 10. Kiểm thử bảo mật đã chạy

Xem [QA-REPORT.md](QA-REPORT.md): test tự động kiểm tra truy cập ẩn danh, role agent editor/viewer, cô lập RAG/domain/feedback/history, không lộ key/prompt trong public config, rate limit, giới hạn tháng, SSRF cơ bản qua URL local chỉ khi bật cờ, XSS markdown. Chưa có pentest độc lập, chưa test với API key thật của tất cả provider và chưa test tải đồng thời lớn.

## 11. Khuyến nghị vận hành

1. HTTPS + HSTS ở proxy; không mở trực tiếp cổng SQLite/DB ra Internet.
2. Bí mật trong secret manager hoặc `.env` quyền 600; xoay vòng key provider định kỳ; đổi mật khẩu owner sau bootstrap.
3. Bật backup có kiểm thử restore; theo dõi ổ đĩa (SQLite + uploads).
4. Giới hạn egress container nếu chỉ cần provider/crawler công khai; chặn metadata cloud `169.254.169.254` (đã có trong isPrivateIp).
5. Cập nhật `npm audit`/dependency định kỳ; cân nhắc thay parser nếu có CVE nghiêm trọng.
6. Không bật `ALLOW_LOCAL_URLS` production; cấu hình `ADMIN_ALLOWED_IPS` nếu có IP tĩnh.
