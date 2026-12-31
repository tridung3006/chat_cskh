# Migration từ phiên bản đơn chatbot

Mục tiêu: chuyển **không mất dữ liệu** từ bản cũ (`ADMIN_TOKEN`, `data/settings.enc`, `data/index.json`, icon) sang chatbot đầu tiên. Migration **không xóa/sửa file cũ**, chỉ đọc và ghi vào DB mới. Luôn backup cả thư mục `data` cũ trước.

## Dữ liệu được chuyển

| Bản cũ | Bản mới |
|---|---|
| `botTitle`, `botColor`, `welcomeMessage` | Bot name/appearance.title, primaryColor, conversation.welcomeMessage |
| `botInstructions` | `instructions.rules` (nối sau hướng dẫn mặc định, giữ nguyên văn bản cũ) |
| `model`, `deepseekKey` | Provider “DeepSeek (di chuyển)”, model, API key mã hóa bằng khóa mới |
| `websiteUrl`, `origins` | Bot website + `bot_domains` |
| `commands` | `conversation.quickReplies` (URL HTTPS) |
| `zaloUrl`, `messengerUrl`, `contactVisibility` | `appearance.contactChannels` cũ **và** `contactWidget.channels` (kênh Zalo/Messenger + bật/tắt); widget nhận mode `multi_channel` với nút chính dạng điện thoại |
| `customText` | Nguồn “Nội dung nhập tay (di chuyển)” |
| `extraUrls` | Nguồn “URL cụ thể (N)” |
| `knowledgeFiles` | Nguồn tệp (nội dung văn bản đã trích xuất, `content_json`) |
| `crawlEnabled` + `websiteUrl` | Nguồn Website Crawl (chưa tự crawl lại ngay) |
| `index.json` chunks | Generation `legacy_import` + `knowledge_chunks` (chỉ mục tìm kiếm dùng được ngay) |
| `iconVersion` + `data/bot-icon.bin` | Asset avatar của bot |
| `contactIcons.*` + `data/contact-icon-*.bin` | Asset iconUrl tùy chỉnh cho kênh Zalo/Messenger; `contactIcons.launcher` được giữ làm ảnh nút liên hệ chính (`contactWidget.launcher.iconAssetId`) |
| (tùy chọn) Firestore `ragBots/<FIREBASE_BOT_ID>/chunks`, `knowledgeFiles` | Dùng khi local không có index/file; bật `FIREBASE_ENABLED=true` và cung cấp credentials |

## Điều kiện & chuẩn bị

1. Dừng phiên bản cũ hoặc chắc chắn không còn ghi mới trong lúc migrate.
2. Sao lưu `data/` cũ (gồm `settings.enc`, `index.json`, `bot-icon.bin`, `contact-icon-*.bin`). Nếu RAG chỉ có trên Firebase, chuẩn bị `FIREBASE_ENABLED=true`, `FIREBASE_PROJECT_ID`, `FIREBASE_BOT_ID`, service account.
3. Tạo `.env` mới từ `.env.example`:
   - `ENCRYPTION_KEY` mới (≥32 ký tự, nên 64 hex).
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
   - `DATA_DIR` trỏ thư mục chứa dữ liệu cũ (ví dụ `./data` hoặc volume).
   - Nếu bản cũ mã hóa `settings.enc` bằng `ADMIN_TOKEN` (không có `SETTINGS_ENCRYPTION_KEY` riêng), đặt `LEGACY_ADMIN_TOKEN` bằng đúng `ADMIN_TOKEN` cũ. Nếu bản cũ dùng `SETTINGS_ENCRYPTION_KEY` và bạn đặt `ENCRYPTION_KEY` mới giống hệt khóa cũ, migration tự giải mã bằng khóa đó; nếu khác, cần `LEGACY_ADMIN_TOKEN` cũ hoặc tạm đặt `ENCRYPTION_KEY` cũ rồi rotate sau (nhập lại key provider).
   - `AUTO_MIGRATE_LEGACY=true` (mặc định) hoặc chạy thủ công.
4. Database mới phải **chưa có chatbot nào**. Nếu đã có bot, auto migration bỏ qua; `npm run migrate:legacy` cũng không ghi đè.
5. Cài dependency/build như README. Với Docker, copy dữ liệu cũ vào volume trước khi start (hoặc mount `./legacy-data:/app/data` lần đầu) và đặt biến môi trường tương ứng.

## Chạy

### Tự động

Khởi động app (`npm start` hoặc `docker compose up -d`). `server/index.js` gọi `runLegacyMigrationIfNeeded()` sau khi DB khởi tạo. Log có `legacy_migration` với botId/số nguồn; nếu lỗi xem `legacy_migration_failed`.

### Thủ công / kiểm tra trước khi chạy server

```bash
npm run migrate:legacy
```

Lệnh in JSON kết quả. Không tìm thấy `settings.enc` → mã 1 kèm hướng dẫn. Nếu DB đã có bot, kết quả `already_has_bots` và không thay đổi gì.

## Sau migration — kiểm tra

1. Đăng nhập admin mới → **Chatbots** phải có 1 chatbot tên cũ (thường `BOO Assistant`), trạng thái `Đang hoạt động` nếu có DeepSeek key; nếu thiếu key sẽ là bản nháp.
2. Tab **Cấu hình AI**: provider “DeepSeek (di chuyển)”, model cũ, key đã lưu (hiển thị 4 ký tự cuối); **Bot Instructions** có `HƯỚNG DẪN RIÊNG TỪ PHIÊN BẢN CŨ`.
3. **Knowledge Base**: có các nguồn tương ứng + generation `legacy_import`; tìm kiếm thử một cụm từ trong tài liệu cũ/URL cũ phải ra kết quả.
4. **Giao diện**: màu, lời chào, Zalo/Messenger, avatar/icon cũ (nếu có) được giữ.
5. **Cài đặt mã nhúng**: domain cũ nằm trong Allowed Domains; mã nhúng mới dùng `data-bot-id` mới. **Phải thay mã nhúng cũ trên website** vì phiên bản mới dùng Widget ID thay vì gọi `/api/widget-config` toàn cục. Sau đó cập nhật đúng domain trong Allowed Domains nếu website dùng domain khác.
6. Kiểm thử chat trên website thật; kiểm tra hội thoại vào đúng chatbot. Nếu muốn crawl lại website cũ với nội dung mới: bật nguồn Crawl và Re-index toàn bộ (job mới thay generation `legacy_import`).
7. Nếu trước đây RAG cũ chỉ nằm trên Firebase: kiểm tra log `legacy_firebase_skipped`; cấu hình lại credentials rồi chạy migration trên DB mới (không chạy lại trên DB đã có bot). Luôn giữ file cũ đến khi xác nhận.

## Rollback

Migration không sửa file cũ và không đụng môi trường production cũ. Nếu cần quay lại: dừng app mới, trỏ lại phiên bản cũ + `data/` backup. Không chạy migration lần hai khi DB đã có bot; muốn làm lại từ đầu hãy dùng database mới (volume mới) và file cũ.

## Giới hạn đã biết

- Không chuyển lịch sử hội thoại cũ vì bản cũ không lưu hội thoại (chỉ RAM tab).
- Prompt cũ được giữ trong `rules` cùng hướng dẫn mặc định mới; nếu muốn System Prompt y hệt bản cũ, có thể chỉnh lại trong tab AI Configuration.
- Icon `contactIcons.launcher` (nút liên hệ điện thoại cũ) được copy thành asset và gán cho `contactWidget.launcher.iconAssetId`; lần migrate mới dùng `mode=multi_channel` nên nút mở danh sách Zalo/Messenger/AI. Với chatbot đã tồn tại từ bản 2.0 trước cập nhật này, migration không đổi hành vi: thêm `contactWidget` mode `ai_chat`, giữ nguyên launcher/icon cũ trong `appearance.assets`; admin có thể chuyển sang Multi-channel/Contact Only trong tab Contact Widget và publish lại.
- Migration Contact Widget chạy tự động một lần khi khởi động (`settings.contact_widget_migration_version=1`) trên cả draft và version đã publish; không xóa `appearance.contactChannels` cũ hay file gốc. Nếu cần quay lại bản cũ, khôi phục backup `data/` như mục Rollback.
- Cập nhật Mobile/PNG: bot cũ chưa có `channelDefaults.iconColor`/`labelPaddingX` được bù khi đọc (`withContactWidget`) và khi lưu mới; iconColor lấy theo màu chữ cũ để icon thư viện không đổi màu; `logoSize` đang lưu (kể cả 26 px cũ) được giữ nguyên, mặc định 30 px chỉ áp cho config mới/đặt lại. `mobile.labelMode=show_labels/tap_to_reveal` cũ vẫn được đọc nhưng khi render luôn là `icon_only` (một chạm hành động, không label). Cột `bot_assets.meta_json` được thêm idempotent khi khởi động với DB cũ; asset cũ chưa có metadata sẽ được phân tích lại lần đầu khi Admin mở kênh, không sửa file ảnh. Các icon upload cũ không tự đổi sang màu gốc hay mask; mặc định runtime coi `colorMode=original`.
- Cache AI (2026-12-21): khởi động bản mới tự tạo bảng `ai_answer_cache` và thêm cột `messages.cache_hit/cached_input_tokens/reported_model`, `usage_logs.cached_input_tokens/cache_creation_input_tokens/reported_model`, `ai_answer_cache.question/reported_model` bằng `CREATE TABLE IF NOT EXISTS` + `ALTER TABLE` idempotent; không sửa cấu hình bot/draft/published. Cache trả lời bật mặc định (TTL 86400 giây, tối đa 500 mục/bot); DB cũ bắt đầu với cache rỗng và tự nạp dần. `AI_ANSWER_CACHE_TTL_SECONDS=0` tắt hẳn nếu cần quay lại hành vi không cache mà không rollback schema. Prompt cache chỉ khác payload Anthropic khi `AI_PROMPT_CACHE` bật; các provider khác giữ nguyên payload cũ.
- Giá & chi phí DeepSeek (2026-12-21): thêm cột `model_pricing.cached_input_per_million/offpeak_input_per_million/offpeak_cached_input_per_million/offpeak_output_per_million` idempotent. Lần khởi động đầu (`settings.pricing_defaults_version` <2) thêm row `deepseek-flash`/`deepseek-v4-pro`, **chỉ cập nhật** row `deepseek-chat`/`deepseek-reasoner` khi input/output vẫn đúng default cũ (0.27/1.10 và 0.55/2.19) và các cột mới null; row admin đã sửa giá được giữ nguyên. Với hai row vừa migrate, **backfill một lần** `usage_logs.cost_usd`, `messages.cost_usd`, `ai_answer_cache.cost_usd` nếu chi phí cũ khớp công thức default cũ (sai số ≤1e-9), dùng `cached_input_tokens` + `created_at` cho peak/offpeak. Không sửa lịch sử của model khác/giá custom. Bảng giá mới mặc định: `deepseek-flash` (V4.1-Flash-1214) input miss $0.30/cache hit $0.006/output $1.20 (peak), $0.15/$0.003/$0.60 (offpeak); `deepseek-v4-pro` $1.32/$0.044/$3.96 (peak), $0.66/$0.022/$1.98 (offpeak). `deepseek-chat` và `deepseek-reasoner` là alias cũ đã ngừng 24/07/2026 — UI cảnh báo nhưng không tự đổi model của bot; hãy sửa trong Cấu hình AI thành `deepseek-flash` rồi publish. Lịch giờ cao điểm là 01–04h & 06–10h UTC, T2–T6, chưa trừ ngày lễ Trung Quốc. Không rollback schema: đặt lại giá trong Settings nếu muốn giá khác.
- Firebase chỉ đọc khi local không có chunk/file; không đồng bộ hai chiều. Sau migration, nguồn dữ liệu chính thức là SQLite.
- **Lead Capture (2026-12-31):** bảng mới `lead_consent_versions`, `leads`, `lead_email_settings` được tạo bằng `CREATE TABLE IF NOT EXISTS` khi áp schema, không thay đổi dữ liệu cũ và không cần ALTER bảng hiện hữu. Config bot cũ được bù `leadCapture` mặc định **tắt** khi đọc/ghi (`normalizeBotConfig`, `withContactWidget`); public config cũ vẫn không hiện button form. Bật tính năng yêu cầu vào Admin → Lead Capture Form, nhập liên hệ/chính sách, tạo + phê duyệt nội dung đồng ý rồi publish; chỉ publish đầu tiên khi bật mới tạo phiên bản đồng ý. Không backfill hoặc chuyển dữ liệu lead từ hệ thống khác. Email settings bắt đầu rỗng; nhập API key Resend riêng cho từng bot. Rollback code làm config `leadCapture` bị bỏ qua (widget cũ không có form) nhưng **không tự xóa** dữ liệu lead/consent/email settings trong DB; nếu cần xóa PII hãy backup và xóa thủ công theo quy trình trước khi hạ cấp schema.
