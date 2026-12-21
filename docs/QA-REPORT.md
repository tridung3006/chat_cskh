# Báo cáo kiểm thử & QA giao diện

Ngày chạy: 2026-12-19; cập nhật 2026-12-21 (Asia/Saigon). Môi trường: Windows, Node.js v24.15.0, npm 11.12.1; trình duyệt Microsoft Edge (Chromium) điều khiển bằng Playwright headless. API provider dùng mock OpenAI-compatible local (không dùng API key thật, không ghi chi phí thật).

## 1. Tự động hoá đã chạy

| Hạng mục | Kết quả |
|---|---|
| `npm test` (unit + API end-to-end + migration + file parser + Contact Widget + AI cache + pricing) | **58/58 pass**, ~7.8 giây |
| `npm run build` | pass — Admin JS 701.77 KB (gzip 198.56 KB), CSS 56.73 KB (gzip 12.04 KB); widget 59.4 KB |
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

- **Widget thực tế trên website (chạy lại sau cập nhật Mobile/PNG):** nút chính 64 px, nền `#16181d`, offset 32 px desktop; mở menu hiện 6 nút tròn 56 px xếp dọc đúng thứ tự cấu hình; hover “Liên hệ qua X” trên **cùng một nút** mở rộng từ 56 → 176.0 px, cạnh trái đi sang trái, **cạnh phải giữ nguyên ±1.5 px**, chiều cao 56 px không đổi, label hiện opacity ≈ 1, nền hover đúng màu cấu hình; rời chuột thu lại 56 px; không có thanh cuộn ngang.
- **AI channel:** click kênh AI đóng menu, mở cửa sổ chat thật, gửi câu hỏi nhận câu trả lời thật (mock provider/fallback), đóng chat, mở lại qua menu thì lịch sử còn nguyên; menu không mở được khi chat đang mở; ESC và click ngoài đóng menu. Mở menu sau khi cuộn trang không làm thay đổi `document.scrollHeight`/viewport, không tràn ngang.
- **Mode:** Contact Only sau khi publish (AI bị xoá cấu hình) không render `.cs-window`/DOM chat, menu chỉ còn 5 kênh ngoài, không phát request `/chat`; endpoint chat trả 403. AI Chat Only không render nút kênh nào, click launcher mở thẳng cửa sổ chat. Multi-channel hiện đủ 6 kênh.
- **Mobile 390×844 (Playwright isMobile+hasTouch):** mặc định mở menu chỉ hiện 6 nút tròn 56 px, label `display:none`, list nằm trong viewport; cấu hình legacy `show_labels`/`tap_to_reveal` vẫn render icon-only; hover giả lập không đổi width/màu; một lần chạm mở ngay external action hoặc AI Chatbot, không còn hai lần chạm. Vị trí mặc định mobile offset 16 px. Chi tiết đa viewport ở mục 6.
- **20 kênh:** render đủ 20 nút trong menu, list cuộn dọc bên trong (`scrollHeight=1354`, `clientHeight=636` ở viewport 760), `top=14`, `bottom=650` nằm trong viewport, cuộn tới kênh cuối được, menu không tạo scroll trang và không đổi `document.scrollHeight`.
- **Analytics thực tế sau QA:** `impressions` tăng theo mỗi lần mount, `menuOpens`, `channelClicks`, `aiChatOpens` và `aiConversations` tăng sau thao tác; hội thoại AI thật được đếm riêng khỏi click. Kênh cấu hình chưa click vẫn có trong bảng so sánh.
- **Admin Live Preview:** panel mặc định mở tab Contact Widget; preview dùng `mountContactWidget` (cùng `widget-core.js` với widget thật, `preview:true`). Trong preview: click launcher mở menu 6 kênh, hover mở rộng nút, click AI mở cửa sổ chat; URL admin không đổi; không có console/page error. Ở tab Branding/Chat Window preview cho mở sẵn cửa sổ chat để xem thay đổi.
- **Builder thao tác thật (chạy lại sau cập nhật icon):** đổi `Kiểu dáng kênh → Button size` 56→48 px thì 6 nút preview kế thừa cập nhật 48 px, đổi lại 56 px; “+ Thêm kênh liên hệ → Custom Channel”, nhập tên/nhãn/URL, chọn Upload PNG trong suốt (360×220) → thấy thông báo đã tối ưu 360×220 → 164×164 px; màu nền/chữ Admin đang cấu hình **không bị tự động thay đổi**, tùy chọn `monochrome` được bật vì ảnh trong suốt; bấm “Dùng bộ màu gợi ý” mới áp màu đề xuất; đổi cả nền và chữ sang `#ffffff` → cảnh báo contrast; chỉnh lại màu → contrast ≥ 4.5; “Lưu kênh” → xuất hiện ngay trong danh sách/preview (7 kênh) không rebuild; kéo thả kênh cuối lên đầu → thứ tự đổi; “Lưu nháp” → reload trang vẫn đúng thứ tự và custom channel; “Publish” → API công khai có channel asset upload, `icon.colorMode='monochrome'`, `style.iconColor='#0f766e'`, style override đúng, file PNG asset tải được 200. Sau đó QA dọn bot về lại 6 kênh.
- **Layout trình duyệt:** tab Contact Widget builder/preview không tràn ngang ở 1440 (builder 574 px, preview 548 px), 1024 (một cột 730/732 px) và 390 (builder 364 px, preview 366 px); `builder.scrollWidth <= builder.clientWidth`; 7 nhóm builder hiển thị đủ. Settings đã kiểm trước/sau khi thêm CSS mới.

### Chưa kiểm / rủi ro cần biết

- Playwright dùng Edge headless + viewport mobile/cảm ứng mô phỏng, chưa thử trên thiết bị di động thật (Safari iOS/Facebook in-app browser). Mobile luôn icon-only, một chạm; nên UAT thêm trên iOS/Android thật (đặc biệt sticky-hover/mở app ngoài).
- Chưa bấm thử xuyên sang URL Zalo/Messenger/WhatsApp/X thật trong production; QA chỉ kiểm tra href/action và popup mở sau click. Các nền tảng ngoài có thể chặn/mở app khác nhau tùy thiết bị.
- Sharp cần prebuilt binary phù hợp nền tảng; đã test trên Windows Node 24, chưa build Docker image (Docker không có trong môi trường). Cần chạy lại `npm ci`/build khi deploy VPS và thử upload logo thật trên môi trường đích.
- Ảnh rất phức tạp/màu gradient có thể cho gợi ý màu chưa tối ưu thị giác; admin luôn có thể chỉnh tay và được cảnh báo contrast. Không có dịch vụ OCR/tách nền AI: ảnh đục giữ nguyên nền theo yêu cầu, không tự xoá nền.

## 6. Bổ sung QA Mobile icon-only + PNG upload + Preview parity (2026-12-19, vòng hiện tại)

### Mobile & desktop geometry

- **Mobile 390×844, 375×667, 360×640, 320×568, 412×915** (Edge Playwright `isMobile+hasTouch`, DPR2): cả 5 viewport mở menu chỉ thấy nút con tròn 48 px (giá trị Admin test), không label (`display:none`, opacity 0), toàn bộ 6 nút cùng kích thước, cùng cạnh phải với nút chính, gap `16 px` đều theo cấu hình; menu nằm trong viewport, không scroll ngang/document width. Icon PNG hiển thị 24 px (50% nút 48 px) giữa nút theo cả hai trục; vị trí tâm px màu và góc trong suốt ra nền nút.
- **Desktop 1440×900, 1280×800, 1024×768, 768×900**: nút con 48 px; hover nút PNG mở rộng 48 → 171.5 px (label “Liên hệ qua X”, cấu hình test `fontWeight=500`, `labelPaddingX=18`, `iconColor=#facc15`, nút 48, icon 24), cạnh phải cố định ±1.2 px, chiều cao 48 không đổi; icon 24 px giữ nguyên trong vùng 48 px bên trái; label width = phần còn lại, căn giữa, `textAlign=center`, padding hai bên 18 px, opacity cuối 1, màu chữ `#f8fafc`, weight 500; hover dùng `hoverBackgroundColor=#234567`; trượt chuột ra thu gọn 48 px. Giao diện/effected desktop được giữ nguyên cấu trúc, chỉ thêm font thật và padding cân đối.
- **Mobile vẫn không phản ứng hover:** dùng `locator.hover()` trong touch context, chờ 390 ms → nút vẫn 48 px, vẫn nền `#123456`, label vẫn display none. **Một tap**: mở popup `https://x.com/qa-page` ngay (không cần chạm lần hai); một tap vào AI channel mở cửa sổ chat, menu đóng; font input chat mobile vẫn 16 px.
- **Góc trái (bottom-left):** đặt `cornerDesktop=left,cornerMobile=left` → desktop hover pill giữ **cạnh trái cố định**, mở rộng sang phải (phía trong màn hình); mobile nút con 48 px aligned `left=launcher.left` (đo được 12=12 cho cả 6 nút). Vị trí/gap/launcher width đều lấy từ config test, không hardcode trong runtime.
- **Kế thừa Admin:** scenario test đổi `channelDefaults` khác mặc định (`buttonSize=48, logoSize=24, logoPadding=6, gap=16, labelPaddingX=18, fontWeight=500, textColor=#f8fafc, backgroundColor=#123456, hoverBackgroundColor=#234567, iconColor=#facc15`) và cho kênh upload dùng `style:{}`; widget thực tế + preview đều nhận đúng toàn bộ các giá trị này. Các kênh không override vẫn nhận cùng `buttonSize/gap`; override riêng vẫn được giữ theo test unit/API và builder.

### PNG upload: nhiều tỷ lệ, màu gốc và CSS mask

- **Nguyên nhân nền vuông trắng:** CSS nút/icon không tạo nền trắng, border hay padding cho `img`; kiểm tra computed: `img background rgba(0,0,0,0)`, padding 0, border 0, radius 0, box-shadow none, `object-fit: contain`. Nguồn gốc là ảnh upload có nền trắng/đục, hoặc kiến thức cũ auto chọn màu nền/chữ; trước đây server còn trim mọi PNG có alpha channel kể cả alpha=255. Đã sửa: backend chỉ trim nếu ảnh thực sự có pixel trong suốt; ảnh đục (kể cả PNG RGBA alpha 255 toàn ảnh) giữ nguyên canvas gốc, không key màu trắng, không đổi màu. Nếu file đục, Admin hiện cảnh báo rõ ràng; CSS không thể/không tự xoá nền trắng trong nội dung file.
- **Bốn PNG thật upload qua API:** PNG trong suốt vuông 280×280 → 210×210 (có chi tiết trắng giữ nguyên); ngang 480×200 → 256×86; dọc 200×480 → 86×256; nhỏ 48×48 → 36×36 (không phóng to). Test cả desktop+mobile cho từng ảnh: `naturalWidth/Height` đúng file đã xử lý; ảnh 24 px nằm giữa nút 48 px, `object-fit: contain`, không kéo giãn; pixel trung tâm giữ màu gốc (đo ảnh chụp: xanh `[37,99,235]`, cam `[234,88,12]`, xanh lá `[22,163,74]`, tím `[147,51,234]`; sai khác nhỏ của screenshot trong ngưỡng), góc vùng icon là nền nút `[18,52,86]`, không có ô trắng; hover desktop vẫn mở pill với icon đúng kích thước/tỷ lệ, không nhảy; ảnh nhỏ không bị phóng trước khi hiển thị.
- **PNG đục 320×180:** backend trả `hasTransparency=false`, `sourceHasTransparency=false`, `trimmed=false`; ảnh trắng gốc còn nguyên (test raw pixel `[255,255,255,255]`). Upload từ Admin UI: cảnh báo “Ảnh upload không có nền trong suốt” với `role=status`, nói rõ hệ thống không tự xoá trắng; màu nền/chữ Admin (`#123456/#f8fafc`) **không bị đổi tự động**; tùy chọn monochrome bị disable; sau “Lưu kênh → Lưu nháp → reload → mở lại kênh”, cảnh báo và trạng thái disable vẫn còn nhờ `bot_assets.meta_json` / `assetMeta`. API test cũng chứng minh metadata theo đúng bot, bị 404 khi hỏi bằng bot khác, 401 khi ẩn danh, và được copy khi nhân bản bot.
- **PNG trong suốt có chi tiết trắng:** test unit xác nhận pixel trắng bên trong logo được giữ `[255,255,255,255]`, màu xanh gốc giữ nguyên, góc ngoài đã trim vẫn alpha 0; admin không tự key/trắng/xóa chi tiết.
- **Monochrome CSS mask:** chọn `colorMode=monochrome` cho PNG vuông trong suốt, màu icon Admin `#facc15` → runtime dùng `.cs-channel-icon-mask`, không còn `<img>` màu gốc trong vùng icon; `mask-image` trỏ đúng asset PNG, `mask-size: contain`, no-repeat; ảnh chụp tâm nút `[250,204,21]` (vàng) thay vì xanh gốc, góc vẫn nền nút; mask 24 px giữ nguyên/căn giữa khi hover pill mở rộng; hoạt động cả desktop và mobile; label vẫn full opacity/màu cấu hình. Upload PNG trong suốt giữ `colorMode=original` mặc định; test chọn mask nguyên bản và kiểm persistence sau publish.

### Live Preview parity

- Cùng runtime `mountContactWidget` dùng `preview:true`; trước khi sửa, preview desktop pill rộng 171.531 px còn widget thật chỉ 166.766 px cùng config (label lệch font). Kiểm tra network/computed cho thấy @font-face trong Shadow DOM không được Chromium nạp cho widget thật (không có request `/fonts`, `document.fonts` rỗng) nên widget fallback Segoe UI trong khi preview dùng Inter. Đã đăng ký `CSInter` self-host ở document head cho cả widget thật và Preview (id `chat-studio-font-faces`); kiểm tra lại: request `/fonts/inter-latin.woff2` + `inter-vietnamese.woff2` trả 200, FontFace `CSInter` loaded; **preview hover rộng 171.5 px = widget thật 171.5 px**, preview mobile nút 48 px, mask 24 px, màu vàng/góc nền giống thật, label ẩn. Không thay đổi CSS logic desktop.

### Automated test bổ sung/điều chỉnh

- `tests/contact-widget.test.js`: default logo 30/56≈53.6% (50–55%), label padding/màu icon/weight; legacy mobile `show_labels`/`tap_to_reveal` bị normalize về `icon_only`; `colorMode` hợp lệ/không hợp lệ; fallback màu icon cho publish cũ; override kênh.
- `tests/image-processor.test.js`: thêm opaque PNG RGBA alpha 255 (không trim), transparent white-square artwork (báo đục), bốn tỷ lệ PNG (không upscale, giữ tỷ lệ, giữ alpha), white details preserved.
- `tests/contact-widget-api.test.js`: thêm upload opaque PNG, `assetMeta` persistence/guard bot/auth, `colorMode=monochrome`, `style.iconColor`, `labelPaddingX`, copy metadata khi duplicate; tăng tổng suite từ 32 lên 36.
- **Playwright bổ sung (không nằm trong npm test):** `contact-icon-mobile-qa` pass **12 dòng PASS** (screenshot sample pixel, 5 mobile viewport, 4 desktop viewport, 4 PNG tỷ lệ, mask, preview parity, Admin opaque warning + reload, left corner); các suite cũ chạy lại pass **15 widget + 8 builder + 6 responsive**.

### Chưa kiểm / rủi ro còn lại (vòng hiện tại)

- Chưa thử thiết bị di động thật/Safari iOS; chạm một lần và hover bị bỏ qua mới được kiểm bằng Chromium mobile context. Chưa bấm thử xuyên sang ứng dụng Zalo/Messenger/WhatsApp thật.
- Ảnh PNG đục cố ý vẫn giữ nền gốc (không có tách nền/xoá trắng tự động); người dùng phải thay PNG trong suốt để đạt hiệu ứng khối thống nhất. Cảnh báo hiển thị trong Admin; widget không thể tự biến ảnh đục thành trong suốt.
- CSS mask dùng alpha của ảnh và màu icon cấu hình; với PNG có nền bán trong suốt/chi tiết xám nhạt, độ mờ mask có thể làm icon trông không đều — cần UAT thêm ảnh thực tế. Chưa test Safari/Firefox cho `mask-image`; cần UAT đa trình duyệt trước production nếu dùng tính năng này.
- Font CSInter được đăng ký ở document head (id riêng) để widget thật dùng Inter self-host đúng preview; site nhúng có CSP chặn inline style/font có thể cần cấu hình cho phép. Các site không chặn sẽ tải thêm 2 file font (~58 KB) một lần từ backend; không ảnh hưởng logic/layout ngoài widget. Chưa test CSP nghiêm ngặt trên site thật.

## 7. Bổ sung AI answer cache & prompt cache (2026-12-21)

### Thay đổi đã triển khai

- Bảng `ai_answer_cache` per-bot; cột `messages.cache_hit/cached_input_tokens`, `usage_logs.cached_input_tokens/cache_creation_input_tokens`; migration `ALTER TABLE` idempotent cho DB đang chạy.
- Cache chỉ áp dụng lượt đầu không history; khóa SHA-256 gồm bot/config version/KB generation/provider/model/tham số sinh + prompt thực tế; chuẩn hóa câu hỏi NFC/case/whitespace giữ dấu. TTL mặc định 86400 giây, LRU 500 mục/bot, hourly purge; env `AI_ANSWER_CACHE_TTL_SECONDS`, `AI_ANSWER_CACHE_MAX_ENTRIES`, `AI_PROMPT_CACHE`.
- Prompt cache: tách stable instructions + dynamic RAG; OpenAI/DeepSeek automatic prefix; Anthropic `cache_control: ephemeral` trên stable system block; chuẩn hóa cached token usage OpenAI/DeepSeek/Anthropic; token cache ghi vào usage/messages/response.
- Vòng 7 thay backend/cache; response JSON/SSE thêm field `cacheHit`, cached tokens; luồng rate limit/budget giữ nguyên. Vòng 8 bổ sung UI Admin; xem mục 8.

### Kết quả tự động

- Vòng 7: `npm test` **51/51 pass**, ~7.8 giây (trước vòng này 36 ca; thêm 15 test/unit/subtest liên quan cache). Hiện tại mục 8 nâng lên 58/58.
- `npm run build`: pass; `npx tsc -p admin/tsconfig.json --noEmit`: pass.
- **`tests/prompt-cache.test.js`:** chuẩn hóa `prompt_tokens_details.cached_tokens`, `prompt_cache_hit_tokens`, `cached_tokens`, clamp cached ≤ input; Anthropic cộng `input_tokens + cache_creation_input_tokens + cache_read_input_tokens` để tổng input dùng cho ngân sách; `anthropicPromptCacheSystem` chỉ gắn `cache_control:{type:'ephemeral'}` cho block stable, RAG dynamic không có cache_control.
- **`tests/answer-cache-unit.test.js`:** ghép `stable+dynamic` đúng bằng prompt system cũ; key khác nhau khi đổi bot, configVersion, KB generation, provider/baseUrl, model, temperature, maxOutputTokens, câu hỏi hoặc instruction/prompt; chuẩn hóa case/whitespace giữ dấu (bản ≠ bạn); env parse đúng. Gọi `callProvider` Anthropic với fetch mock: body `system` là 2 block, block stable có `cache_control ephemeral`, block RAG không; khi không truyền promptParts vẫn là **system string y hệt cũ**, không có cache_control; usage Anthropic trả tổng input 462 / cached read 400 / cache write 50.
- **`tests/ai-cache-api.test.js` (mock provider có báo token cached 80):**
  - Lượt đầu trả provider, `cacheHit:false`, `cachedInputTokens:80`, lưu 1 message/usage log và cache row (`hit_count=0`) đúng nội dung.
  - Lượt thứ hai ở conversation mới cùng câu hỏi: `cacheHit:true`, answer giống hệt, `providerCalls` không tăng (vẫn 1), không gọi provider, input/output token=0, cost=0, cached tokens=0; conversation/token mới độc lập; message lưu `cacheHit:true`, tokens/cost 0; analytics `providerCalls=1,inputTokens=123`; cache `hit_count` tăng; biến thể chữ hoa/thường + khoảng trắng thừa vẫn hit.
  - Follow-up cùng conversation với history: **miss** (`cacheHit:false`), provider gọi tăng lên 2, model nhận system + history + câu hỏi mới.
  - SSE: lượt chưa cache trả delta thực + done `cacheHit:false`, `usage.cachedInputTokens=80`; lượt cache hit trả start/delta (toàn bộ answer)/done `cacheHit:true`, token/cost=0, không gọi provider; lịch sử công khai cần token vẫn chứa assistant message.
  - Playground cùng câu hỏi luôn gọi provider (`cacheHit:false`, kết quả khác cache), không làm bẩn cache; public hỏi lại vẫn hit câu trả lời cũ.
  - Sửa draft không publish: widget/cache vẫn hit bản cũ; publish v2: miss, provider gọi +1, prompt chứa thay đổi; lượt mới v2 lại cache và hit. Thêm FAQ → active KB generation đổi → miss, prompt chứa marker mới, trả lời mới rồi cache lại.
  - Model trả fallback / provider lỗi 503: không lưu cache; lần sau provider được gọi và thành công. Cache row không chứa visitor ID.
  - Bounds/kill switch: `MAX_ENTRIES=2` → sau 3 câu hỏi unique chỉ còn 2, câu cũ nhất bị evict; hit câu còn lại không gọi provider, không phình row; đặt `expires_at` quá khứ → không phục vụ, miss và nạp lại; `TTL=0` → hai câu hỏi giống nhau đều gọi provider, bảng cache rỗng.
- **Hồi quy:** toàn bộ 36 test cũ (API multi-bot, RAG, streaming, quyền, rate limit, budget, migrations, parser, widget, image) pass cùng cache bật mặc định; test hội thoại/usage cũ không bị thay đổi định nghĩa. Playwright regression: **15 widget + 8 builder + 6 responsive** pass; UAT `Trợ lý Thời trang` + `Trợ lý Nghỉ dưỡng` mở widget bình thường, không page error.
- **UAT thật trên DB local đang dùng (không sửa cấu hình bot):** bot Thời trang, câu hỏi FAQ “Chính sách đổi trả như thế nào?”:
  - Trước: `providerCalls=4`. Ask mới conversation #1 (`v_cache_uat_first_20261221`): `cacheHit=false`, có 2 nguồn, providerCalls → 5.
  - Ask conversation #2 visitor khác: `cacheHit=true`, answer giống, token/cost=0, providerCalls **vẫn 5**, message `cacheHit=true`, cost 0; analytics token không đổi.
  - Gửi lại cùng câu trong conversation #2 (follow-up): `cacheHit=false`, providerCalls → 6. Chat history/FAQ/RAG/UAT data cũ còn nguyên.
  - **Widget UI thật trên website UAT `127.0.0.1:4100` (Edge Playwright):** mở launcher → gửi cùng câu hỏi trong context trình duyệt mới (first turn, nhận cache hit qua SSE 200 `text/event-stream`) → chỉ 1 assistant row, nội dung “Phản hồi thử nghiệm từ mock AI…”, có nút copy/thumbs, không error bubble/page error. Cùng lúc regression `contact-widget-browser-qa` pass 15, `contact-builder-qa` pass 8, `contact-responsive-qa` pass 6.

### Chưa kiểm / giới hạn còn lại (cache AI)

- **Chưa có API key thật** OpenAI/DeepSeek/Gemini/Anthropic trong môi trường test. Adapter đã được kiểm bằng mock response usage shape và fetch mock Anthropic; cần UAT với key thật để xác nhận nhà cung cấp thực sự trả cached token/ghi cache (prompt cache Anthropic cần prefix đạt ngưỡng tối thiểu của model; DeepSeek/OpenAI auto cache phụ thuộc chính sách nhà cung cấp).
- Answer cache chỉ cho câu hỏi first-turn **cùng nội dung sau chuẩn hóa cơ bản**; câu diễn đạt khác nghĩa/khác lịch sử vẫn gọi model (cố ý để tránh trả lời sai ngữ cảnh). Không có semantic cache/vector gom câu gần nghĩa; không coalesce request đồng thời (hai request giống nhau đến cùng lúc lúc cache rỗng có thể cùng gọi provider; lượt sau mới hit).
- Vòng 7: `estimateCost` còn tính input theo giá thường; chưa hiển thị token cache/UI. **Đã khắc phục ở mục 8.**
- Giới hạn LRU xóa row cũ dựa trên timestamp; test dùng `sleep(12ms)` để tách created_at nên không kiểm tra tie cùng mili-giây. TTL xóa khi retention hourly hoặc lần ghi kế tiếp; hết hạn thì read trả miss ngay cả trước khi bị xóa.
- Cache dùng SQLite single-instance như phần còn lại của app; không support nhiều replica dùng chung cache. Cache không chứa visitor/history, nhưng câu trả lời generic có thể chứa nội dung RAG công khai của bot; vòng 8 lưu thêm câu hỏi first-turn (admin-only) để hiển thị trong tab Cache AI; backup vẫn phải bảo vệ như DB chính.

## 8. Minh bạch cache AI + sửa giá ước tính DeepSeek (2026-12-21, vòng hiện tại)

### Thay đổi

- **Admin → chatbot → tab Cache AI** (`/admin/bots/:id/cache`, `BotCache.tsx`) gọi `GET /api/bots/:id/ai-cache` (yêu cầu đăng nhập + quyền xem bot, trả 401 nếu thiếu cookie). Hiển thị bật/tắt cache trả lời toàn hệ thống, TTL/max entries, bật/tắt prompt cache; summary active/total/expired, hits, saved input/output tokens + saved cost ước tính; prompt cache lũy kế (token đọc/cache ghi mới, số lượt gọi có cached input); bảng từng câu trả lời cache (câu hỏi, answer preview, model cấu hình, model provider báo, số lần trúng, saved estimate, hạn/lần trúng gần nhất). Có giải thích rõ vì sao hỏi lại cùng câu trong cùng hội thoại (hoặc Playground/fallback/đổi cấu hình/TTL) vẫn có chi phí.
- **Conversation UI:** assistant message có hit hiển thị badge “Trúng cache AI”; sidebar “Sử dụng AI” thêm token đọc từ prompt cache, lượt trúng cache câu trả lời, dòng “Model gửi / provider báo”; thêm field `answerCacheHits/cachedInputTokens/cacheCreationInputTokens` vào `ConversationDetail.usage`. Backend chỉ thêm các field này (additive).
- **Provider-reported model:** provider adapter capture top-level `model` từ response (non-stream, stream chunk; Anthropic message.model) → `reportedModel`, lưu `messages.reported_model` / `usage_logs.reported_model` / `ai_answer_cache.reported_model`, trả trong result/SSE usage; UI hội thoại hiển thị tên này cạnh tên model cấu hình. Cột không tham gia tính tiền.
- **Bảng giá & ước tính đúng cache/peak:** `model_pricing` thêm 4 cột (cached input, offpeak input/cached/output); `server/pricing.js` pure; `estimateCost(model, input, output, {cachedInputTokens, at})`; `runModelTurn` truyền cached input provider báo + started time. DeepSeek Flash V4.1 default: peak miss $0.30 / cache hit $0.006 / output $1.20; off-peak $0.15 / $0.003 / $0.60. Pro: peak $1.32 / $0.044 / $3.96; off-peak $0.66 / $0.022 / $1.98. Off-peak theo UTC T2–T6, 01:00–04:00 & 06:00–10:00; chưa trừ ngày lễ Trung Quốc. Model alias legacy `deepseek-v4-flash`/`...vision-exp` → Flash; `deepseek-chat`/`deepseek-reasoner` có row mặc định giá Flash tham khảo nhưng UI cảnh báo đã ngừng 24/07/2026. `providerDefaults.deepseek.model = deepseek-flash`, placeholder UI cập nhật; `AIConfig` hiện notice + link bảng giá khi bot còn alias cũ; không tự đổi config bot. Settings hiển thị 6 ô đơn giá, cho phép null/blank, validate 0..100000.
- **Migration một lần:** `settings.pricing_defaults_version=2`; thêm row Flash/Pro; chỉ sửa `deepseek-chat`/`deepseek-reasoner` khi đúng default cũ & cột mới null; backfill `usage_logs.cost_usd`, `messages.cost_usd`, `ai_answer_cache.cost_usd` nếu chi phí cũ khớp công thức cũ, dùng cached_input + created_at. Không ghi đè row công thức custom. Thêm cột `reported_model`, `question`, `cache question/reported_model` idempotent. Backfill mẫu: 8.633 input + 76 output, không cached, 12:26 UTC (off-peak): **$0.00134055** thay vì $0.002415 cũ.

### Kiểm thử đã chạy (vòng 8)

- `npm test`: **58/58 pass** (~7.8s), gồm toàn bộ 51 test cũ vẫn pass; `npx tsc -p admin/tsconfig.json --noEmit`: pass; `npm run build`: pass (Admin JS 701.77 KB gzip 198.56 KB, CSS 56.73 KB gzip 12.04 KB, widget 59.4 KB). Lần build đầu bị Windows `Access is denied` với temp esbuild ngoài workspace; đặt TEMP/TMP vào `.tmp` rồi build lại thành công (không phải lỗi code/CI).
- **`tests/pricing.test.js` (4):** schedule UTC peak [01,04),[06,10) T2–T6, cuối tuần offpeak; Flash peak=0.3318, offpeak=0.1659 cho 1M input (300k cached)/100k output; screenshot 8.633/76@12:26 =0.00134055; cached 5.000 =0.00060555; clamp cached ≤ input; Pro 1.3332/0.6666; model không có giá offpeak/cache giữ giá thường; prefix dài thắng; alias legacy.
- **`tests/pricing-migration.test.js`:** DB mô phỏng default cũ → đổi đúng row default, thêm Flash/Pro, custom `deepseek-reasoner` giữ nguyên 1.23/4.56; log cũ `deepseek-chat` sửa một lần thành 0.00134055, log giá custom không bị sửa; chạy initialize lần 2 idempotent (không giảm giá lần nữa).
- **`tests/answer-cache-unit.test.js` (+2):** `estimateCost('deepseek-flash'...)` đọc DB áp cache hit/miss + peak/offpeak (0.00134055; ±). `callProvider` với provider type `deepseek` + model `deepseek-flash` gửi `thinking:{type:'disabled'}` (giữ hành vi non-thinking của `deepseek-chat` cũ); `deepseek-v4-pro` và provider type `custom` không bị gửi cờ lạ.
- **`tests/ai-cache-api.test.js`:** mock response có `model:'mock-reported-model-v1'` → result/message/cache API/SSE đều báo; `mock-cache-model` có cache-hit rate 0.1 → 123 input (80 cached) +45 output = $0.000141 thay vì full $0.000213; admin `GET /api/bots/:id/ai-cache` trả enabled/TTL/max/prompt flag, đúng 1 entry, question Q1, hitCount 1/2, saved tokens/cost, prompt cachedInputTokens 80→160 theo provider call, 401 khi không cookie; pricing GET có default DeepSeek Flash đúng 6 số; defaults deepseek model=`deepseek-flash`.
- **Admin browser QA (Edge headless, UAT local 127.0.0.1:3100):** mở `/admin/bots/{Thời trang}/cache`: heading Cache AI, badge tab active, “Đang bật”, bảng câu hỏi “Làm sao để chọn size áo?”; mở Cài đặt→Bảng giá: thấy cảnh báo V4.1-Flash-1214 + 6 ô đơn giá, values Flash = [0.3,0.006,1.2,0.15,0.003,0.6]; mở conversation có hit: thấy “Trúng cache AI”, “Token đọc từ prompt cache”, “Lượt trúng cache câu trả lời”, “Model gửi / provider báo”, 0 page/console errors. Screenshot lưu `.tmp/shots/cache-ai-page.png`, pricing-ai-page.png, conversation-cache-visible.png.
- **UAT local sau restart (migrate DB cũ thật):** Settings API thấy rows deepseek-chat/deepseek-reasoner cũ được đổi sang giá mới + thêm deepseek-flash/deepseek-v4-pro; cache entry cũ còn, question rỗng được bù khi hit câu mới; smoke lại câu “Làm sao để chọn size áo?”: providerCalls 6→7 lần đầu, 7 lần hai cacheHit true, 8 follow-up. (Các số trước vòng này ở mục 7.)
- **Giới hạn còn lại:** chưa có API key DeepSeek thật nên chưa xác nhận provider trả `reportedModel` gì (có thể là alias) hay cách DeepSeek tính thời điểm peak chính xác phía server; phải đối chiếu hóa đơn/dashboard. Lịch ngày lễ Trung Quốc chưa mô hình hóa. Screenshot cũ trước deploy có thể vẫn hiện cost cũ nếu row không khớp default cũ/custom; migration chỉ backfill khi chi phí cũ khớp default cũ. Không tự đổi model `deepseek-chat` của bot; người dùng cần sửa thành `deepseek-flash` trong Cấu hình AI rồi publish. Cache answer vẫn chỉ hit first-turn của hội thoại mới; cùng câu trong cùng conversation cố ý không hit. UI saved token/cost chỉ là ước tính (hit_count × token/cost gốc trước đây), chưa cộng dồn tiền thật hay prompt cache discount hoàn lại.
