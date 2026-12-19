# Báo cáo kiểm thử & QA giao diện

Ngày chạy: 2026-12-19 (Asia/Saigon). Môi trường: Windows, Node.js v24.15.0, npm 11.12.1; trình duyệt Microsoft Edge (Chromium) điều khiển bằng Playwright headless. API provider dùng mock OpenAI-compatible local (không dùng API key thật, không ghi chi phí thật).

## 1. Tự động hoá đã chạy

| Hạng mục | Kết quả |
|---|---|
| `npm test` (unit + API end-to-end + migration + file parser + Contact Widget) | **32/32 pass**, ~6.6 giây |
| `npm run build` | pass — Admin JS 695.58 KB (gzip 197.19 KB), CSS 58.09 KB (gzip 12.33 KB); widget 57.9 KB |
| `npx tsc -p admin/tsconfig.json --noEmit` | pass, 0 lỗi |
| `npm audit --omit=dev` | 0 critical, 0 high; còn 10 moderate (cheerio/css-select/css-what, glob/rimraf/minimatch qua `@google-cloud/firestore`/gaxios) |

Ghi chú audit: các advisory moderate của `css-what`/`css-select` liên quan selector do kẻ tấn công kiểm soát; crawler chỉ dùng tập selector tĩnh trong code, không dùng input admin làm selector. Nhóm `glob/rimraf/minimatch` nằm trong đường migration Firestore tùy chọn (không chạy trong request thường). Vẫn nên theo dõi/cập nhật dependency; `npm audit fix --force` đề xuất hạ cấp cheerio nên không áp dụng. Build Admin có cảnh báo Vite chunk >500 KB (chưa lazy-split màn hình); gzip ~166 KB và chỉ tải một lần, không chặn widget khách.

### API end-to-end (10 nhóm kiểm tra)

- Từ chối truy cập ẩn danh, sai mật khẩu, bootstrap owner và cookie HttpOnly.
- Tạo provider custom, test connection, cấu hình bảng giá; tạo **2 chatbot**, cấu hình AI/prompt/giao diện riêng, publish riêng, Widget ID khác nhau.
- Public config A bị từ chối với origin B (403, không có CORS header); không chứa instruction/secret/provider; sửa draft không đổi widget cho tới publish; publish tăng version nhưng mã nhúng giữ nguyên.
- Tạo FAQ A và FAQ B chứa marker riêng; RAG A chỉ gửi prompt có dữ liệu A, không có marker B và ngược lại; câu hỏi không có nguồn trả fallback, không gọi provider, ghi unanswered.
- Streaming SSE đủ `start/delta/done`, ghép delta đúng; lịch sử public cần conversation token, sai token 403, dùng token A trên widget B thất bại; feedback -1 chuyển `needs_support`; sự kiện bấm kênh liên hệ; export CSV có BOM, tiếng Việt, không lẫn dữ liệu B.
- Analytics tính từ DB thật (hội thoại, tin nhắn, khách, token, chi phí, lỗi, câu hỏi, kênh liên hệ); Playground draft khác prompt published, compare gửi 2 request khác system prompt, không lẫn vào Conversations; provider lỗi ghi usage error + recentErrors; giới hạn request tháng trả 429 trước khi gọi provider; provider đang dùng không xóa được.
- Phân quyền agent: editor sửa/publish A, viewer chỉ xem B (PATCH/publish/reindex bị 403), không tạo bot, không xem Team; agent không được phân công thấy 0 bot và nhận 404 khi đoán ID.
- Indexing lỗi HTTP 500: job failed, source báo lỗi, `active_kb_generation` và chunk cũ giữ nguyên; tìm kiếm vẫn ra dữ liệu cũ; retry thành công tạo generation mới.
- Rate limit theo visitor: 3 request đầu 200, request thứ 4 nhận 429 `RATE_LIMITED`.
- Restart tiến trình trên cùng `DATA_DIR`: bot, cấu hình, kiến thức generation, hội thoại, feedback, trạng thái vẫn còn; public config vẫn phục vụ.

### Migration & parser

- Test migration dựng `settings.enc` mã hóa theo thuật toán cũ + `index.json` + icon cũ; khởi động app DB trống tự động migrate; xác nhận tên bot, system prompt cũ, model, API key (không lộ ra API), website/domains, quick reply, Zalo/Messenger + trạng thái bật/tắt, avatar/icon assets, 4 nguồn (crawl/urls/text/file), 4 chunk cũ tìm kiếm được bằng cả 4 marker; restart lần hai không nhân đôi; file cũ còn nguyên.
- Test worker đọc XLSX nhiều sheet tiếng Việt và DOCX; kiểm tra chữ ký file sai bị từ chối.
- Unit test Markdown XSS/URL nguy hiểm, escape HTML, chuẩn hóa tiếng Việt có dấu/không dấu, stop-word, splitText.

### Contact Widget API & unit (bổ sung 2026-12-19)

- **Schema & tương thích ngược:** mặc định nút chính tròn 64 px / icon điện thoại / nền `#16181d`; AI Channel mặc định; normalize không giới hạn kênh (24 kênh trong unit test gồm AI + 3 kênh legacy + 20 kênh tùy biến); channel ID duy nhất; `channel.style` chỉ lưu override; đổi widget default 48 px thì kênh kế thừa đổi theo còn kênh override 64 px giữ nguyên; icon size/padding kế thừa; URL upload được resolve theo assetId. Test legacy chuyển 3 `appearance.contactChannels` cũ (Zalo bật, Messenger tắt có iconUrl, Hotline) thành channel giữ id/label/trạng thái/icon; nút AI dùng icon/launcher asset cũ; PATCH chỉ gửi field cũ vẫn chuyển thành `contactWidget` và giữ AI channel.
- **Action an toàn:** điện thoại → `tel:`, email → `mailto:`, Messenger/Zalo/WhatsApp theo username/số → URL chuẩn; `external_url`, `custom_url`, `deep_link` allowlist; từ chối `javascript:`, `data:`; action `ai_chat` luôn URL rỗng.
- **Publish mode:** Contact Only có kênh ngoài hợp lệ publish **200 khi chưa có provider/model/key**, Playground 409 `CONTACT_ONLY_MODE`, public `/chat` 403 `CONTACT_ONLY_MODE`; Contact Only chỉ có AI channel bị lỗi cần ít nhất một kênh; Multi-channel có AI channel bật nhưng chưa provider → 400 `AI_NOT_CONFIGURED`; tắt AI channel → publish 200; bật AI channel + provider → publish 200, event `ai_chat_open` được nhận và AI channel xuất hiện trong analytics so sánh; AI Chat Only luôn cần AI. Multi-channel chỉ có kênh ngoài gọi chat → 403 `AI_DISABLED`.
- **Upload ảnh thật:** tạo PNG trong suốt 360×240 có ellipse xanh giữa → upload `/assets/process` trả 201, PNG tối đa 256 px, trim còn đúng vùng nội dung, giữ tỷ lệ, gợi ý nền/chữ có contrast ≥ 4.5, file công khai phục vụ đúng content-type; SVG chứa `<script>`, `foreignObject`, event handler, URL fill ngoài → sanitize rồi rasterize PNG, file tải về không chứa script/URL độc; MIME sai/chữ ký sai bị 400 `INVALID_IMAGE`; asset của bot A với widget B trả 404; `bot_assets` + file chỉ theo bot.
- **Custom channel & persistence:** channel tùy chỉnh gắn asset upload trả `icon.url` đúng; icon mode `full_image` lưu; style kế thừa đúng; publish lưu version mới; nhân bản bot copy file + remap assetId (asset cũ không đọc được qua widget bản sao và ngược lại).
- **Analytics:** gửi event ẩn danh thực tế qua public API: 2 impression, 1 menu open, 3 click (X: 2 click gồm 1 desktop + 1 mobile; Zalo: 1 desktop) → `impressions=2`, `menuOpens=1`, `channelClicks=3`, `aiChatOpens=0`, `aiConversations=0` (không suy từ click), `channelClickRate=300%` (cho phép >100 vì 1 lần mở có thể click nhiều kênh), X rate 200% / share 66.7%, Zalo 100% / 33.3%, kênh cấu hình chưa click 0% vẫn xuất hiện; device desktop 2/mobile 1; daily + hourly cộng đúng 3; top page URL đúng; event lạ bị từ chối; event cũ `contact_click` vẫn tương thích.
- **Dữ liệu/khôi phục:** 20 channel được lưu/publish không bị cắt; thứ tự mảng sau khi đảo được giữ; kênh nhiều hơn được đọc lại từ DB; test restart hiện có vẫn pass sau thay đổi schema.

## 2. QA giao diện thủ công có Playwright (Edge thật)

### Phạm vi & kết quả

- **1440×1000:** mở đủ 14 màn hình (5 trang top-level + 9 tab chatbot) — không có page error, không có console error ngoài 401 `/api/auth/me` dự kiến trước đăng nhập; không tràn ngang.
- **1024×768:** đủ 14 màn hình — không tràn ngang.
- **390×844:** đủ 14 màn hình — sau khi sửa grid mobile, `scrollWidth = 390`, không phần tử nào vượt viewport; trước đó phát hiện và sửa tràn 416 px ở Overview, và tràn header Playground; đã kiểm tra lại pass. Sidebar mobile mở/đóng được.
- **Modal/keyboard:** onboarding wizard gõ từng ký tự (`pressSequentially`) giữ focus trong ô nhập; Escape đóng modal và trả focus; đã sửa lỗi focus bị cướp khi re-render (dùng ref cho `onClose`, chỉ chạy effect theo `open`). Có focus trap Tab trong modal/drawer.
- **Wizard onboarding 5 bước:** tạo bot thứ hai thật, tự điền model mặc định từ provider, chọn “Tạo & publish”, chuyển tới Installation; bot active, version 1, model đúng.
- **AI Configuration:** sửa `Vai trò`, Lưu nháp → toast; Publish → version tăng; API bot detail có marker mới.
- **Playground:** gửi câu hỏi với mock → câu trả lời streaming hiển thị; inspector có thời gian, token, model, provider, nguồn RAG, điểm; câu hỏi dùng bản nháp đã lưu; nút “Cuộc trò chuyện mới” reset.
- **Knowledge Base:** thêm nguồn FAQ qua drawer, xác nhận toast, polling tới trạng thái “Sẵn sàng” + 1 đoạn; tìm kiếm trong KB ra kết quả đúng; preview nội dung đã trích xuất; tắt nguồn → disabled, bật lại → re-index ready.
- **Appearance:** đổi màu primary qua ô HEX → computed background của Live Preview đổi ngay sang `rgb(15,118,110)`; Lưu nháp + Publish; public config trả `#0f766e`.
- **Conversations:** tạo hội thoại fallback thật; mở từ URL `?conversation=`; nút “Tạo FAQ từ câu hỏi này” mở modal, lưu FAQ thành công; đổi trạng thái sang Đã đóng thành công; xuất CSV tải file `chat-studio-hoi-thoai-2026-12-19.csv`.
- **Installation:** kiểm tra kết nối backend hiển thị đúng các check; thêm domain `http://127.0.0.1:4199`, xóa domain có confirm; sao chép mã nhúng vào clipboard đúng nội dung; test provider “Mock” trả toast kết nối thành công + danh sách model.
- **Widget khách hàng (nhúng thật trên trang HTTP riêng `127.0.0.1:4100`):** trang gốc có CSS `button { background:red!important; width:200px!important; height:100px!important } *{box-shadow:none!important}` nhưng launcher vẫn 56px, nền primary đúng → cách ly Shadow DOM; click launcher; gửi câu hỏi; streaming thành công; nút “Phản hồi hữu ích” ghi nhận; chuyển sang `/page-2` (cùng tab) cửa sổ vẫn mở và còn 2 dòng hội thoại; nhúng script lần hai không tạo host thứ hai; origin `127.0.0.1:4101` không được phép không render host, website gốc vẫn bình thường; viewport 390 px cửa sổ nằm trong màn hình (x≈16, width≈362), font input 16px.
- **Trang gốc không hỏng khi backend lỗi:** kiểm tra qua config fetch lỗi domain → widget không render, không có exception trên website; thông điệp lỗi provider hiển thị trong widget kèm Retry; trạng thái offline khi `navigator.onLine=false` (mã kiểm tra offline listener; chưa có test mạng thật ngắt kết nối).
- **Dữ liệu giữ sau restart:** đã xác nhận trong API test; sau khi xóa `.env`/DB test, bản build vẫn được tạo lại sạch.

### Ảnh hưởng & điều chỉnh đã thực hiện trong QA

1. `/admin/` bị redirect lặp do Express không phân biệt `/admin` và `/admin/`; đã gộp route, chỉ redirect khi thiếu dấu `/`.
2. CSS reset `.cs-root button` có specificity cao hơn class widget → launcher/send bị mất nền; đã chuyển sang `:where(button)` và kiểm tra lại màu.
3. Khôi phục trạng thái mở widget khi chuyển trang không hoạt động do `openChat('restore')` return sớm; đã kiểm tra lại (restored 2 rows).
4. Focus modal bị cướp khi re-render; đã sửa và test gõ từng ký tự.
5. Grid mobile Overview/Knowledge/Playground/Wizard tràn ngang; đã chuyển sang `minmax(0,1fr)`/class wizard, kiểm tra lại 390px không tràn.

## 3. Chưa kiểm thử / giới hạn còn lại

- **Chưa gọi API key thật** của DeepSeek, OpenAI, Google Gemini, Anthropic. Adapter đã viết theo API công khai và test bằng mock OpenAI-compatible cho luồng stream/non-stream/lỗi; cần UAT từng provider thật (đặc biệt Gemini OpenAI-compat, Anthropic stream) trước production.
- **Docker image chưa build trong môi trường này** vì `docker` không được cài; Dockerfile/Compose đã viết theo multi-stage và healthcheck. Cần chạy `docker compose up -d --build` trên VPS test trước khi dùng production.
- **Chưa stress test tải đồng thời/large KB**: SQLite một instance, job queue trong bộ nhớ; chưa benchmark hàng chục nghìn chunk hoặc nhiều khách đồng thời.
- **Chưa pentest độc lập.** SSRF crawler có test URL nội bộ cơ bản; chưa thử DNS rebinding nâng cao, malformed PDF/XLSX chuyên sâu, hoặc prompt injection đối kháng tinh vi. Không có hệ thống nào chống injection tuyệt đối.
- **Chưa test giới hạn ngân sách theo USD** bằng số dương (test dùng giới hạn request tháng và bảng giá có đơn giá để xác nhận cost > 0); cơ chế kiểm tra cùng hàm, nhưng nên UAT thêm.
- **Chưa test Firebase live migration**; test migration dùng dữ liệu local `settings.enc` + `index.json`. Nhánh Firestore tùy chọn cần UAT nếu bản cũ chỉ lưu RAG trên Firebase.
- UI chưa có i18n switch hoàn chỉnh (chuỗi tiếng Việt hiện nằm trong component; `defaultLocale` đã có trong settings nhưng giao diện chưa dịch sang tiếng Anh). Đây là chuẩn bị kiến trúc, không phải tính năng đã hoàn thiện.
- Một số dependency còn advisory mức moderate (xem bảng trên); không có critical/high sau khi thay ExcelJS bằng read-excel-file và bỏ zod.

## 4. Cách chạy lại kiểm thử

```bash
npm test
npm run build
```

Kiểm thử trình duyệt nằm ngoài `npm test` vì phụ thuộc Edge/Chromium cài trên máy; các ca đã chạy ở trên dùng `playwright-core` + Edge, backend test riêng với `DATA_DIR` tạm, mock provider local và các HTTP host giả lập.

## 5. Bổ sung QA giao diện & Contact Widget (2026-12-19, vòng cập nhật)

### Settings secondary navigation

- Kiểm tra DOM/geometry bằng Playwright ở **1440×920**: sidebar rộng 264 px, 5 mục Settings là khối cao ~59 px (không còn 188 px/34 px cắt chữ), xếp chồng không giao nhau; title và description nằm gọn trong từng mục, không tràn/text overflow. Ảnh chụp QA lưu cục bộ ngoài repo.
- **1024×820** và **390×844**: layout một cột; nav chuyển thành thanh ngang cuộn ngang trong khung, title không giao nhau, description ẩn ở breakpoint hẹp để giữ hàng gọn; `document.scrollWidth` lần lượt 1024 và 390, không tràn document. Nội dung Settings vẫn hiển thị đầy đủ.
- `Appearance` vẫn dùng `.subnav` cho 4 tab chính; đã thêm `.appearance-tabs` cho phép wrap và chiều cao tự động, giữ số đếm; builder dùng `.builder-nav` riêng với 7 nhóm, wrap thành 2 hàng ở 1024/390 (đo chiều cao thực tế).

### Live Preview & Contact Builder (Edge headless thật, HTTP host giả lập có domain allowlist riêng)

- **Widget thực tế trên website:** nút chính 64 px, nền `#16181d`, offset 32 px desktop; mở menu hiện 6 nút tròn 56 px xếp dọc đúng thứ tự cấu hình; hover “Liên hệ qua X” trên **cùng một nút** mở rộng từ 56 → 154.8 px, cạnh trái đi sang trái, **cạnh phải giữ nguyên ±1.5 px**, chiều cao 56 px không đổi, label hiện opacity ≈ 1, nền hover đúng màu template; rời chuột thu lại 56 px. không có thanh cuộn ngang.
- **AI channel:** click kênh AI đóng menu, mở cửa sổ chat thật, gửi câu hỏi nhận câu trả lời thật (mock provider/fallback), đóng chat, mở lại qua menu thì lịch sử còn nguyên; menu không mở được khi chat đang mở; ESC và click ngoài đóng menu. Mở menu sau khi cuộn trang không làm thay đổi `document.scrollHeight`/viewport, không tràn ngang.
- **Mode:** Contact Only sau khi publish (AI bị xoá cấu hình) không render `.cs-window`/DOM chat, menu chỉ còn 5 kênh ngoài, không phát request `/chat`; endpoint chat trả 403. AI Chat Only không render nút kênh nào, click launcher mở thẳng cửa sổ chat. Multi-channel hiện đủ 6 kênh.
- **Mobile 390×844 (Playwright isMobile+hasTouch):** mặc định mở menu hiện đồng thời icon + tên (nút cao 56 px, rộng ~125+ px), list nằm trong viewport; `icon_only` giữ nút tròn 56 px, label ẩn; `tap_to_reveal` lần chạm đầu tiên mở rộng 56 → 155 px và không mở link, lần chạm thứ hai mở popup; href đúng `https://x.com/qa-page`. Vị trí mặc định mobile offset 16 px.
- **20 kênh:** render đủ 20 nút trong menu, list cuộn dọc bên trong (`scrollHeight=1354`, `clientHeight=636` ở viewport 760), `top=14`, `bottom=650` nằm trong viewport, cuộn tới kênh cuối được, menu không tạo scroll trang và không đổi `document.scrollHeight`.
- **Analytics thực tế sau QA:** `impressions` tăng theo mỗi lần mount, `menuOpens`, `channelClicks`, `aiChatOpens` và `aiConversations` tăng sau thao tác; hội thoại AI thật được đếm riêng khỏi click. Kênh cấu hình chưa click vẫn có trong bảng so sánh.
- **Admin Live Preview:** panel mặc định mở tab Contact Widget; preview dùng `mountContactWidget` (cùng `widget-core.js` với widget thật, `preview:true`). Trong preview: click launcher mở menu 6 kênh, hover mở rộng nút, click AI mở cửa sổ chat; URL admin không đổi; không có console/page error. Ở tab Branding/Chat Window preview cho mở sẵn cửa sổ chat để xem thay đổi.
- **Builder thao tác thật:** đổi `Kiểu dáng kênh → Button size` 56→48 px thì 6 nút preview kế thừa cập nhật 48 px, đổi lại 56 px; “+ Thêm kênh liên hệ → Custom Channel”, nhập tên/nhãn/URL, chọn Upload PNG trong suốt (360×220) → thấy thông báo đã tối ưu 360×220 → 164×164 px, nền/chữ gợi ý được điền tự động; đổi cả nền và chữ sang `#ffffff` → cảnh báo contrast; chỉnh lại màu → contrast ≥ 4.5; “Lưu kênh” → xuất hiện ngay trong danh sách/preview (7 kênh) không rebuild; kéo thả kênh cuối lên đầu → thứ tự đổi; “Lưu nháp” → reload trang vẫn đúng thứ tự và custom channel; “Publish” → API công khai có channel asset upload, style override đúng, file PNG asset tải được 200. Sau đó QA dọn bot về lại 6 kênh.
- **Layout trình duyệt:** tab Contact Widget builder/preview không tràn ngang ở 1440 (builder 574 px, preview 548 px), 1024 (một cột 730/732 px) và 390 (builder 364 px, preview 366 px); `builder.scrollWidth <= builder.clientWidth`; 7 nhóm builder hiển thị đủ. Settings đã kiểm trước/sau khi thêm CSS mới.

### Chưa kiểm / rủi ro cần biết

- Playwright dùng Edge headless + viewport mobile/cảm ứng mô phỏng, chưa thử trên thiết bị di động thật (Safari iOS/Facebook in-app browser). Hover chỉ áp dụng cho thiết bị có con trỏ; hành vi `tap_to_reveal` đã được test bằng touch context nhưng nên UAT thêm trên iOS/Android thật.
- Chưa bấm thử xuyên sang URL Zalo/Messenger/WhatsApp/X thật trong production; QA chỉ kiểm tra href/action và popup mở sau click. Các nền tảng ngoài có thể chặn/mở app khác nhau tùy thiết bị.
- Sharp cần prebuilt binary phù hợp nền tảng; đã test trên Windows Node 24, chưa build Docker image (Docker không có trong môi trường). Cần chạy lại `npm ci`/build khi deploy VPS và thử upload logo thật trên môi trường đích.
- Ảnh rất phức tạp/màu gradient có thể cho gợi ý màu chưa tối ưu thị giác; admin luôn có thể chỉnh tay và được cảnh báo contrast. Không có dịch vụ OCR/tách nền AI: ảnh đục giữ nguyên nền theo yêu cầu, không tự xoá nền.
