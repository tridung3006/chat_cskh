# Báo cáo kiểm thử & QA giao diện

Ngày chạy: 2026-12-19 (Asia/Saigon). Môi trường: Windows, Node.js v24.15.0, npm 11.12.1; trình duyệt Microsoft Edge (Chromium) điều khiển bằng Playwright headless. API provider dùng mock OpenAI-compatible local (không dùng API key thật, không ghi chi phí thật).

## 1. Tự động hoá đã chạy

| Hạng mục | Kết quả |
|---|---|
| `npm test` (unit + API end-to-end + migration + file parser) | **19/19 pass**, ~5.9 giây |
| `npm run build` | pass — Admin JS 580.88 KB (gzip 166.25 KB), CSS 47.20 KB (gzip 10.32 KB); widget 41.2 KB |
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
