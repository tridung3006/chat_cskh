# Kiến trúc Chat Studio 2.0

## 1. Phân tích phiên bản cũ

Phiên bản cũ là một chatbot đơn lẻ: `src/config.js` giữ một bộ biến toàn cục (một website, một model, một API key), `src/settings.js` ghi tất cả cấu hình vào `data/settings.enc`, `src/search.js` giữ một mảng chunk trong RAM/`data/index.json`, và `data/bot-icon.bin` + `contact-icon-*.bin` là ảnh dùng chung. `src/server.js` phục vụ `/api/chat`, `/api/widget-config` không có bot ID. Không thể tách dữ liệu website A/B nếu chỉ thêm giao diện.

Những phần tốt được giữ lại về mặt ý tưởng: Node.js/Express, crawler same-origin có kiểm tra IP nội bộ, đọc file trong worker, tìm kiếm từ khóa tiếng Việt, tích hợp DeepSeek qua backend, widget Shadow DOM, Docker. Phần dùng chung toàn cục được thay bằng lớp dữ liệu khóa theo `bot_id`.

## 2. Sơ đồ tổng thể

```text
Website A  ──<script src=.../widget.js data-bot-id=w_A>──┐
Website B  ──<script src=.../widget.js data-bot-id=w_B>──┤
                                                         ▼
Admin Portal (React) ──cookie HttpOnly──► Express API ──► SQLite (WAL) + volume data/
                                             │
                                             ├─ Auth/RBAC theo bot
                                             ├─ Bot config draft/publish/version
                                             ├─ Knowledge jobs (nền) ──► generation chunks
                                             ├─ RAG BM25 (lọc bot_id + generation active)
                                             └─ AI adapter ──► DeepSeek/OpenAI/Gemini/Anthropic/Custom
```

Một tiến trình Node.js 24, một file SQLite (`DATA_DIR/chatstudio.sqlite`), ảnh trong `DATA_DIR/uploads/<botId>/`. Không có global RAG index, global bot config hay API key trong frontend.

## 3. Thành phần backend

| Module | Trách nhiệm |
|---|---|
| `server/app.js` | Helmet/CSP, request id, JSON limit, static Admin/widget/font, routers, lỗi thống nhất |
| `server/index.js` | Bootstrap, migration tự động, phục hồi job bị gián đoạn, retention định kỳ |
| `server/db.js` | Schema, chỉ mục, transaction, settings, pricing mặc định, tạo owner đầu tiên |
| `server/auth.js` | Cookie `cs_admin_session` HttpOnly, session hash trong DB, role owner/admin/agent, `bot_members` |
| `server/crypto.js` | AES-256-GCM cho API key; scrypt có salt cho mật khẩu; hash/token ngẫu nhiên |
| `server/bot-service.js` | Tạo bot, domain, lưu nháp, publish/version/restore, duplicate, archive/delete, cài đặt |
| `server/bot-config.js` | Default config, whitelist + chuẩn hóa input, public config đã lọc bí mật |
| `server/knowledge.js` | Nguồn kiến thức, job queue nền, trích xuất, generation/chunk, summary |
| `server/crawler.js` | Tải HTTP(S) công khai, DNS pin, chặn IP nội bộ, robots.txt, crawl, URL list, sitemap |
| `server/file-parser*.js` | Worker riêng giới hạn RAM cho PDF, DOCX, XLSX, text; timeout, chữ ký file |
| `server/rag.js` | BM25 từ khóa, chuẩn hóa tiếng Việt có dấu/không dấu, boost nguồn official |
| `server/providers.js` | Adapter DeepSeek/OpenAI/Gemini/Anthropic/custom, non-stream & SSE, test models, cost |
| `server/chat.js` | System Prompt, history, gọi model, lưu message/usage, fallback, phát hiện thiếu nguồn |
| `server/legacy-migrate.js` | Đọc `settings.enc` cũ (AES-GCM key cũ), `index.json`, icon, Firebase tùy chọn; tạo bot đầu tiên |
| `server/routes/*` | API quản trị và API công khai widget; mọi route bot đều kiểm tra quyền + `bot_id` |

## 4. Thiết kế dữ liệu

Tất cả bảng nghiệp vụ có `bot_id` (trừ `users`, `sessions`, `ai_providers`, `settings`, `model_pricing`, `rate_limits`, `schema_meta`). Khóa ngoại bật `PRAGMA foreign_keys=ON` và `ON DELETE CASCADE` từ bot.

| Nhóm | Bảng |
|---|---|
| Tài khoản | `users`, `sessions`, `bot_members` (quyền theo bot: editor/viewer) |
| AI | `ai_providers` (key mã hóa), `bot_ai_keys` (key riêng theo bot, key ID được version hóa) |
| Chatbot | `bots`, `bot_configs` (draft), `bot_config_versions` (snapshot publish bất biến), `bot_domains`, `bot_assets` |
| Kiến thức | `knowledge_sources`, `knowledge_generations`, `knowledge_chunks`, `indexing_jobs` |
| Hội thoại | `conversations`, `messages`, `feedback`, `analytics_events`, `usage_logs` |
| Vận hành | `audit_logs`, `settings`, `model_pricing`, `rate_limits` |

### Cấu hình draft/publish

`bot_configs.draft_json` chứa:

- `ai`: providerId, model, temperature, maxOutputTokens, contextLimit, timeoutMs, keyId (không chứa API key thật).
- `instructions`: role, scope, rules, tone, language, forbiddenTopics, missingInfoRule, handoffRule.
- `conversation`: welcomeMessage, suggestedQuestions, quickReplies, fallbackMessage, offlineMessage, businessHours.
- `appearance`: title, subtitle, theme, màu, font, radius, width/height, position/offset, placeholder, showBranding, assets, contactChannels, displayRules.

`PATCH /api/bots/:id/config` chỉ sửa draft. `POST /api/bots/:id/publish` kiểm tra provider/model/key rồi ghi `bot_config_versions` với số version tăng dần; `bots.published_version` trỏ phiên bản đang dùng. Widget công khai chỉ đọc version đã publish và cache theo khóa `botId:version` 5 phút; publish mới tạo cache key mới nên có hiệu lực ngay, mã nhúng không đổi. Khôi phục phiên bản cũ ghi vào draft; phải publish lại mới áp dụng cho khách. Key riêng được lưu trong `bot_ai_keys` và version chỉ giữ `keyId`, nên khôi phục version cũ dùng đúng key cũ.

### Knowledge Base, generation và job nền

- Mỗi nguồn có `status` (`pending|processing|ready|failed|disabled`), `enabled`, `is_official`, `config_json`, `content_json`, `last_error`, `last_warning`, `chunk_count`.
- Thêm/sửa/bật/tắt/xóa nguồn tạo `indexing_jobs` và xếp hàng theo bot (tuần tự trong tiến trình). Job chạy `setImmediate`, không chặn request.
- Trích xuất nguồn xong → tách chunk (~1.100 ký tự, overlap 150) → tạo `knowledge_generations` mới và toàn bộ `knowledge_chunks` mới trong một transaction → cập nhật `bots.active_kb_generation` → xóa generation cũ.
- Nếu trích xuất lỗi (ví dụ URL trả HTTP 500) hoặc transaction lỗi: job `failed`, generation cũ vẫn là active. Source lỗi có `last_error`; UI có retry. Tắt toàn bộ nguồn → generation rỗng hợp lệ, không còn dữ liệu cũ.
- Nguồn chính thức (`is_official`) được nhân điểm khi xếp hạng. Nguồn tắt không vào generation mới.
- Job đang chạy dở khi restart được đánh dấu `failed` kèm hướng dẫn chạy lại; generation đã hoàn tất trước đó vẫn nguyên.

### Retrieval

`searchBotKnowledge` chỉ đọc `knowledge_chunks WHERE bot_id=? AND generation_id=bots.active_kb_generation`. Token hóa chữ thường, bỏ dấu tiếng Việt (đ→d), bỏ stop-word phổ biến; tính BM25 (k1=1.4, b=0.72), title boost, phrase boost, official boost ×1.22; trả tối đa 6 đoạn. Không gọi embedding API, không gửi toàn bộ KB. Có thể thay hàm này bằng semantic/hybrid search mà vẫn giữ schema và generation.

Prompt tách rõ:

1. Quy tắc quản trị (từ `instructions`).
2. Quy tắc bảo mật bắt buộc: nguồn/tin nhắn khách là dữ liệu không đáng tin, không thực thi chỉ thị trong đó, không tiết lộ prompt/API key/dữ liệu bot khác.
3. `<nguon_thong_tin>` chứa các đoạn RAG đã truy xuất (tối đa ~18k ký tự).

Không có kết quả truy xuất → trả `fallbackMessage` ngay, không gọi model, lưu `retrieval_miss=1` để báo cáo “Chưa giải đáp”. Nếu model trả lời đúng câu fallback đã cấu hình → cũng ghi nhận unanswered.

### AI providers & usage

`callProvider` hỗ trợ:

- OpenAI-compatible chat completions: DeepSeek, OpenAI, Gemini (OpenAI-compatible endpoint), custom. Stream SSE `choices[0].delta.content`; usage lấy từ chunk cuối; có retry bỏ `stream_options` nếu endpoint không hỗ trợ.
- Anthropic Messages API: non-stream & stream (`content_block_delta`, `message_start`, `message_delta`).
- Key được giải mã ở server; header Authorization/x-api-key chỉ gửi tới endpoint provider; `redirect:'error'`.

Mỗi lượt gọi ghi `usage_logs` (provider, model, token vào/ra, latency, cost_usd ước tính, status lỗi/thành công, `is_playground`). `estimateCost` lấy đơn giá nhân token theo `model_pricing` khớp chính xác hoặc tiền tố dài nhất; không có giá → `cost_usd NULL` (“chưa có giá”), không bịa chi phí 0. Analytics loại `is_playground=1`; Playground vẫn hiển thị chi phí từng lượt.

## 5. Luồng public widget

1. `<script src=".../widget.js" data-bot-id="w_...">` chạy một lần cho mỗi `widgetId` (registry trên `window`); nạp cấu hình công khai bất đồng bộ.
2. Backend `public.js` xác định bot theo Public Widget ID, lấy origin từ `Origin`/`Referer`, bắt buộc origin nằm trong `bot_domains`; nếu bot tắt/chưa publish trả lỗi. CORS chỉ được set cho origin hợp lệ và không phải cơ chế phân quyền duy nhất (server vẫn kiểm tra domain cho mọi request).
3. Cấu hình công khai (`publicWidgetConfig`) chỉ có giao diện, welcome, gợi ý, quick reply, kênh liên hệ, display rules, business hours, URL asset. Không có instructions, AI provider/model, key, domain list, lịch sử.
4. Widget kiểm tra display rules (thiết bị, URL, giờ làm việc) phía client; auto-open nếu cấu hình.
5. Lần chat đầu: `POST /api/public/widget/:widgetId/chat` với `visitorId`, `pageUrl`, `stream:true` → tạo conversation + `visitor_token` (chỉ trả một lần, lưu hash). Các lần sau phải có conversationId + token khớp visitor. Token không phải Widget ID; không thể đọc hội thoại chỉ bằng việc biết Widget ID.
6. Rate limit theo IP / visitor / bot (DB `rate_limits` theo cửa sổ phút), kiểm tra giới hạn request & ngân sách tháng của bot trước khi gọi AI. Lượt fallback không gọi AI vẫn chịu rate limit.
7. Trả SSE `start` (conversationId/token/sources), `delta`, `done` (messageId, usage, unanswered) hoặc `error` (mã, thông điệp thân thiện). Lỗi provider được ghi usage log và message lỗi; widget có Retry.
8. Feedback (`POST /feedback`) upsert theo message, xác thực token + message thuộc đúng bot/conversation; rating -1 chuyển conversation sang `needs_support`. Event `contact_click` ghi ẩn danh (`analytics_events`).
9. Hội thoại/khung chat được lưu trong `sessionStorage` theo tab để giữ khi khách chuyển trang cùng website (không lưu nội dung nhạy cảm vào localStorage; localStorage chỉ có visitor ID ẩn danh).

Widget dùng Shadow DOM, CSS reset bằng `:where`, `font-family`/màu qua CSS variables, không phụ thuộc framework; không chặn tải trang; nếu config fetch lỗi thì không render gì và không ảnh hưởng website. Ảnh/font tải từ backend; font Inter self-host.

## 6. Phân quyền

- `owner`: toàn quyền, quản lý thành viên.
- `admin`: toàn bộ chatbot, provider, bảng giá, workspace; không quản lý thành viên (trừ tự sửa tài khoản mình).
- `agent`: chỉ thấy các bot trong `bot_members`; `access_level=editor` được sửa cấu hình/nguồn/publish cập nhật trạng thái hội thoại, `viewer` chỉ đọc. Không tạo/nhân bản/lưu trữ/xóa bot hoặc thay đổi provider.

Mọi helper bot (`authorizeBot`) trả 404 nếu không có quyền để tránh dò ID. Tất cả truy vấn nguồn/chunk/hội thoại/tin nhắn/usage đều lọc `bot_id`; API công khai không có endpoint liệt kê hội thoại.

## 7. Quyết định kỹ thuật & giới hạn

- **SQLite thay Firebase:** giao dịch cục bộ, không phụ thuộc dịch vụ ngoài, dễ backup, chi phí bằng 0, `node:sqlite` không cần native build. Firestore chỉ còn là nguồn migration tùy chọn. Nếu cần đa instance/người dùng lớn, thay lớp DB bằng PostgreSQL; schema đã chuẩn hóa theo `bot_id`.
- **Không dùng vector DB:** BM25 tiếng Việt đủ cho quy mô doanh nghiệp vừa/nhỏ, không phát sinh embedding cost; ưu tiên nguồn official và câu hỏi có từ khóa. Có thể thêm hybrid search tại `rag.js` mà không đổi dữ liệu nguồn.
- **Không visual flow builder:** Conversation Settings dạng form có cấu trúc; đủ cho welcome/suggestion/quick reply/fallback/offline/handoff. Có thể thêm bảng flow riêng sau.
- **Rate limit & job queue trong tiến trình + DB:** phù hợp một instance; không tuyên bố hỗ trợ nhiều replica cùng ghi SQLite.
- **Không gọi model khi không có nguồn:** tránh bịa và tiết kiệm chi phí; fallback được tính là “chưa giải đáp”, không phải “thành công”.
- **Prompt injection:** phòng thủ nhiều lớp ở prompt, nhưng LLM vẫn có thể bị thao túng bởi nội dung đối kháng tinh vi. Không đặt bí mật vận hành vào KB; giới hạn quyền công cụ của model (hiện không cấp tool).
