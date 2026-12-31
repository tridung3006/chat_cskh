# Lead Capture Form — thiết kế, sử dụng và lưu ý pháp lý

> Tài liệu kỹ thuật nội bộ, cập nhật 31/12/2026. Nội dung pháp lý dưới đây là bản tóm tắt phục vụ thiết kế sản phẩm, **không phải ý kiến tư vấn pháp lý độc lập**. Doanh nghiệp phải tự rà soát hoặc hỏi luật sư trước khi dùng mẫu đồng ý với khách hàng thật.

## 1. Căn cứ pháp lý đã đối chiếu

- [Luật số 91/2025/QH15 — Luật Bảo vệ dữ liệu cá nhân](https://congbao.chinhphu.vn/van-ban/luat-so-91-2025-qh15-45578.htm), Công báo số 971+972 ngày 24/7/2025, ban hành 26/06/2025, **hiệu lực 01/01/2026**. PDF gốc: [57730-1-2025971-97291-2025-qh15.pdf](https://congbaocdn.chinhphu.vn/CongBaoCP/VanBan/2025/6/45578/57730-1-2025971-97291-2025-qh15.pdf?download=1).
- Các điều đã dùng để thiết kế mẫu đồng ý: Điều 2 (định nghĩa bên kiểm soát, bên xử lý, bên thứ ba), Điều 3 (nguyên tắc phạm vi/mục đích cụ thể, chính xác và thời hạn lưu trữ phù hợp), Điều 4 (quyền chủ thể dữ liệu), **Điều 9** (điều kiện và hình thức sự đồng ý), Điều 10 (rút lại đồng ý/hạn chế xử lý), Điều 11 (thu thập sau khi có đồng ý), Điều 13 (chỉnh sửa), Điều 14 (xóa/hủy), Điều 17 (chuyển giao dữ liệu), Điều 20 (chuyển dữ liệu xuyên biên giới), Điều 21–22 (đánh giá tác động và cập nhật hồ sơ), Điều 37 (trách nhiệm các bên).
- Ghi chú: đây là văn bản luật đã tải từ Công báo Chính phủ và đối chiếu trực tiếp. Các nghị định hướng dẫn chi tiết có thể thay đổi trình tự/biểu mẫu thực hiện; doanh nghiệp cần kiểm tra lại trước khi áp dụng. Không đưa ra kết luận về loại hình doanh nghiệp được miễn/giảm nghĩa vụ.

### Những gì Luật 91/2025 yêu cầu và sản phẩm hỗ trợ gì

| Yêu cầu pháp lý (tóm tắt) | Thiết kế trong Chat Studio |
|---|---|
| Điều 9: đồng ý tự nguyện, biết rõ loại dữ liệu + mục đích + bên kiểm soát + quyền/nghĩa vụ; phương thức rõ ràng, có thể in/sao chép điện tử; đồng ý theo từng mục đích; im lặng/không phản hồi không phải đồng ý; không bắt buộc đồng ý mục đích khác | Checkbox riêng ở cuối form, **mặc định không tick**, nhãn/tiêu đề/nội dung do Admin sửa; nội dung nêu rõ bên kiểm soát, các trường đang bật, mục đích tư vấn, đối tượng xử lý, thời hạn, quyền, liên hệ và URL chính sách. Nút gửi bị disabled nếu chưa tick; server trả `CONSENT_REQUIRED` nếu thiếu. HTML có thể in/sao chép. Không gộp đồng ý marketing. |
| Điều 11 + Điều 9: thu thập sau khi có đồng ý, đồng ý có thể kiểm chứng | API public kiểm tra `consentAccepted === true` trước khi tạo bản ghi. Không lưu field vào DB trước khi đồng ý. Lead lưu `consent_accepted_at`, `consent_version`, `consent_text`, `consent_checkbox_label`, `consent_title`, `controller_name`, `retention_days`; mỗi lần publish tạo bản ghi bất biến `lead_consent_versions` để đối soát. |
| Điều 3 + Điều 4 + 10 + 13 + 14: chính xác, biết về xử lý, rút lại, xem/chỉnh sửa/xóa/hạn chế/phản đối, thời hạn lưu trữ phù hợp | Admin cấu hình thông tin doanh nghiệp, URL chính sách, liên hệ bảo vệ dữ liệu, số ngày lưu trữ. Lead có `expires_at`; xóa thủ công khi có yêu cầu và tự dọn khi hết hạn qua retention. Mục Customer Leads có trạng thái/ghi chú nội bộ, không gửi ghi chú đó vào email/LLM/log. Sản phẩm **không tự thực hiện** yêu cầu chủ thể dữ liệu nếu không có người vận hành; hãy xóa/chỉnh sửa trong Admin theo quy trình của doanh nghiệp. |
| Điều 17/20: bên xử lý/bên thứ ba, chuyển dữ liệu xuyên biên giới | Email gửi qua Resend — một nhà cung cấp bên thứ ba (có thể ngoài Việt Nam). Nội dung đồng ý mặc định nêu Resend là đối tượng xử lý email. **Doanh nghiệp phải tự xác định** nghĩa vụ hợp đồng xử lý dữ liệu, đánh giá tác động chuyển dữ liệu xuyên biên giới (Điều 20–22) và thông tin chuyển giao trước khi dùng Resend thật. Phần mềm không nộp hồ sơ thay doanh nghiệp. |
| Điều 21–22: hồ sơ đánh giá tác động xử lý dữ liệu cá nhân | Không được tự động hóa. Đây là nghĩa vụ riêng của doanh nghiệp, cần rà soát với tư vấn pháp lý. |

## 2. Nội dung đồng ý mặc định

`shared/lead-capture.js` (`buildDefaultConsentContent`) tạo nội dung từ **cấu hình thực tế**, không điền sẵn tên doanh nghiệp, email, URL hay người liên hệ. Các chỗ chưa có thông tin hiển thị dạng `[…]`; publish bị chặn nếu còn các chỗ trống mẫu, chưa tick phê duyệt hoặc thiếu thông tin bắt buộc.

Mẫu gồm 8 mục: bên kiểm soát; dữ liệu được thu thập (chỉ các trường đang bật); mục đích thu thập (chỉ tư vấn/phản hồi yêu cầu); đối tượng tiếp nhận/xử lý (nhân viên được phân quyền, email nhận thông báo, Resend); thời gian lưu trữ; quyền chủ thể dữ liệu; phương thức yêu cầu chỉnh sửa/xóa/rút lại đồng ý; chính sách bảo mật. Câu cuối khẳng định đồng ý này không bao gồm quảng cáo/tiếp thị và không sử dụng dữ liệu cho mục đích khác.

Admin có button **“Tạo nội dung mẫu từ cấu hình”** (điền các thông tin trên + danh sách email nhận thông báo), sau đó **bắt buộc tự đọc, sửa nếu cần và tick “Tôi đã rà soát và phê duyệt nội dung đồng ý này”**. Sửa trường, thông tin doanh nghiệp, hoặc văn bản đồng ý tự hủy phê duyệt để tránh publish nội dung đã thay đổi mà chưa rà soát.

Gợi ý khi doanh nghiệp rà soát: (1) xác định đúng vai trò bên kiểm soát/bên xử lý; (2) chỉ đưa vào form field thực sự cần cho tư vấn; không đặt trường nhạy cảm nếu không có căn cứ và biện pháp bảo vệ tăng cường; (3) không dùng checkbox này cho newsletter/marketing; (4) kiểm tra Resend xử lý dữ liệu ở quốc gia nào; (5) thời hạn lưu trữ phải khớp chính sách bảo mật và thực tế vận hành; (6) quy trình tiếp nhận yêu cầu quyền chủ thể dữ liệu và thời hạn phản hồi.

## 3. Mô hình dữ liệu & phiên bản

- `bot_configs.draft_json` / `bot_config_versions.config_json`: cấu hình `leadCapture` theo version publish sẵn có. Gồm bật/tắt, copy form, danh sách trường (type, label, placeholder, helpText, required, enabled, options), thông tin bảo vệ dữ liệu, nội dung đồng ý và cờ phê duyệt. Không chứa API key Resend.
- `lead_consent_versions`: **bất biến theo mỗi version cấu hình được publish khi Lead Capture đang bật**. Lưu nội dung, nhãn checkbox, bên kiểm soát, chính sách, liên hệ, thời hạn và snapshot trường. Lead cũ tham chiếu version đã chấp thuận; xóa lead không xóa version generic.
- `leads`: `lead_code`, `bot_id`, `submission_id` (idempotency; unique theo bot), `fields_json` snapshot gồm id/type/label/value/displayValue, `status` (New/Contacted/In Progress/Completed), `note` nội bộ, `email_status` (Pending/Sent/Failed), attempts/timestamps/last_error/Resend ID, toàn bộ snapshot đồng ý + `consent_version_id`, `consent_accepted_at`, `retention_days`, `expires_at`.
- `lead_email_settings`: cấu hình riêng per-bot. API key Resend mã hóa AES-256-GCM bằng `ENCRYPTION_KEY`, chỉ lưu ciphertext/last4; GET chỉ trả `hasApiKey`/`apiKeyLast4`, tuyệt đối không trả ciphertext/key. Sender Name/Email, recipient/cc/bcc dạng mảng email đã chuẩn hóa, subject/template, kết quả gửi thử.
- Form Builder không yêu cầu id trường dễ đoán; id do server/client chuẩn hóa thành `[A-Za-z0-9_-]+`, unique, tối đa 30 trường; options lưu id + label để đổi nhãn không làm mất lựa chọn lịch sử (value trong snapshot là id nhưng `displayValue` đã chụp nhãn).

## 4. Luồng khách hàng

1. Widget chỉ nhận `leadCapture` đã publish; trường bị tắt không được gửi ra public config. Khi bật, footer chat có một button nhãn cấu hình (mặc định “Để lại thông tin tư vấn”). Không tự mở form.
2. Click button mở form inline trong `.cs-window` (không điều hướng). Đóng form trả về composer chat; **giá trị các trường được giữ trong phiên** (`sessionStorage`), còn checkbox đồng ý luôn reset về chưa tick khi mở lại để bắt khách chủ động đồng ý. Có thể tiếp tục trò chuyện bình thường.
3. Kiểm tra client dùng chung `validateLeadValues` với server: required, email, phone, date, number, option hợp lệ, nhóm checkbox; lỗi hiện ngay dưới field có `aria-invalid`/`role=alert`. Nút gửi disabled đến khi tick đồng ý; khi gửi có spinner, `aria-busy`, disable controls để chặn click đôi.
4. POST `{ submissionId, visitorId, consentAccepted, consentVersion, data }`. Backend (domain gate) kiểm tra feature bật, phiên bản đồng ý, consent, rate limit IP/visitor/bot; validate dữ liệu, từ chối field không bật/rác; lưu lead rồi thử gửi email ngay. Response thành công chỉ trả mã lead + thông báo cấu hình, **không trả lại dữ liệu cá nhân**. Gửi trùng `submissionId` trả `duplicate:true`, không tạo lead/mail mới.
5. Submit thành công hiển thị thông báo cấu hình + nút “Tiếp tục trò chuyện”; mở lại là form trắng. Nếu email lỗi, khách vẫn nhận xác nhận; Admin thấy email `failed`, tự động retry và có nút gửi lại.

## 5. Email Resend, retry, idempotency

- Endpoint cố định `POST https://api.resend.com/emails` (có thể đổi base qua env `RESEND_API_BASE_URL` cho test; production để mặc định). `Authorization: Bearer <key>`; body `from`, `to[]`, `subject`, `html`, tuỳ chọn `cc[]`, `bcc[]`. Key đọc từ DB và decrypt ngay trước request; không ghi log.
- Recipient Email hỗ trợ nhiều địa chỉ (tối đa 20 mỗi nhóm To/CC/BCC); server chuẩn hóa lowercase, loại trùng, validate. Nhiều người nhận nằm trong một request tới Resend. Nếu Resend chỉ nhận một phần địa chỉ, nhà cung cấp sẽ báo lỗi; trạng thái lead phản ánh lần thử.
- Subject/template Admin cấu hình. Template **bắt buộc** các placeholder `{{leadCode}}`, `{{submittedAt}}`, `{{fieldsTable}}`, `{{consentStatus}}`, `{{consentVersion}}`, `{{adminUrl}}`; có thêm `{{consentAcceptedAt}}`, `{{controllerName}}`, `{{privacyEmail}}`. `{{fieldsTable}}` được sinh từ **snapshot field của lead**, không hard-code danh sách field; giá trị khách được HTML-escape; thứ tự field giữ như form lúc gửi; nhãn/option lịch sử không bị thay đổi khi cấu hình form đổi. Template chứa `<script>` bị từ chối khi lưu.
- Email thông báo có tiêu đề khách mới, thời gian gửi, toàn bộ field đã điền, mã yêu cầu, trạng thái + thời điểm + phiên bản đồng ý, nút xem chi tiết Admin.
- **Retry:** mỗi lead là một hàng duy nhất; không tạo lead mới khi gửi lại. `attemptLeadEmail` claim bằng UPDATE có điều kiện (lease) tránh worker/request xử lý song song; lỗi lưu `email_last_error`, `email_attempts`, `email_next_attempt_at` backoff (mặc định 60s ×2, tối đa 6h, 8 lần). Worker chạy khi server start và mỗi 30s (`LEAD_EMAIL_RETRY_INTERVAL_MS`). Admin có button “Gửi lại email” cho lead `failed` (manual retry không giới hạn bởi attempts tự động).
- **Idempotency-Key** gửi kèm Resend có dạng `lead-email/<leadId>/<hash nội dung>` để request gửi lặp cùng nội dung không tạo email thứ hai khi timeout/response mất. Nếu Admin đổi nội dung email, hash đổi nên lần gửi mới là email mới có chủ ý; nếu lần đầu timeout nhưng payload giữ nguyên, retry dùng cùng key.
- Lỗi cấu hình/chưa có API key: lead vẫn được lưu, email `failed`, Admin thấy hướng xử lý. Gửi thử (`[TEST]`) không tạo lead, dùng snapshot mẫu và cập nhật `last_test_status/time/message`.

## 6. Quyền & vận hành

- Đọc danh sách/chi tiết/CSV: mọi thành viên được cấp quyền xem bot đó (owner/admin hoặc agent có `bot_members`, kể cả viewer). API kiểm tra `authorizeBot`; truy vấn `/api/leads` chỉ trả lead thuộc các bot được cấp.
- Sửa trạng thái/ghi chú, gửi lại email: editor (owner/admin/agent editor). Xóa lead: chỉ owner/admin (`manage`). Sửa API key/cấu hình Resend và gửi thử: chỉ owner/admin. Có thể siết thêm thành quyền riêng trong tương lai; hiện tái dùng RBAC bot hiện hữu.
- Delete: xóa hàng lead (PII, note, consent snapshot khỏi lead); ghi audit `lead.delete` không chứa nội dung/PII. `lead_consent_versions` generic còn lại cho lịch sử chính sách; không thể xem PII khách đã xóa qua API. Hết `expires_at` → `purgeExpiredLeads` xóa; được gọi trong retention 6h và startup; `POST /api/leads/purge-expired` cho owner/admin dọn ngay (body `{botId}` tùy chọn).
- Khi xóa bot, FK CASCADE xóa lead, email settings, consent versions. `ON DELETE SET NULL` cho lead.consent_version_id nếu version bị xóa nhưng snapshot trên lead vẫn giữ (bình thường lead cũng bị xóa theo bot).
- Rate limit mặc định: 5 gửi/10 phút/IP/bot, 3/10 phút/visitorId/bot, 30/10 phút/bot; bị vượt trả 429 `RATE_LIMITED` + `Retry-After`, không lưu lead/gửi email. `visitorId` client-controlled nên giới hạn thực sự trước kẻ tấn công phân tán vẫn là IP/bot + reverse proxy/WAF; rate limit ứng dụng không phải chống DDoS mạng. Env: `LEAD_LIMIT_IP_10MIN`, `LEAD_LIMIT_VISITOR_10MIN`, `LEAD_LIMIT_BOT_10MIN`.
- Dữ liệu khách chỉ nằm trong SQLite/Backups; không tự đưa field/nội dung vào LLM, prompt AI, email test log hay application log. Audit log chỉ lưu action, id, trạng thái boolean/count, không lưu note/value; server errors generic. `sanitizeErrorMessage` che API key `re_`/Bearer. Tuy nhiên Resend là bên xử lý email ngoài và có thể ngoài Việt Nam — cần đánh giá riêng.
- Shared hosting? No, app local single instance; SQLite. `lead_email_settings` encrypted requires stable `ENCRYPTION_KEY`; đổi key phải nhập lại key Resend/AI.

## 7. Giới hạn cần biết

- Không thay thế tư vấn pháp lý, không tự lập hồ sơ đánh giá tác động Điều 21/22 hay thủ tục chuyển dữ liệu xuyên biên giới. Mẫu mặc định chưa tự điền ngày lễ/ngày nghỉ, thời hạn cụ thể theo từng loại dữ liệu, địa chỉ pháp nhân nếu Admin chưa nhập.
- Email Resend thật cần domain gửi đã xác minh; test chỉ thực hiện được khi cấu hình đủ. Trong CI dùng mock Resend local qua env, không gửi mail thật. Từ chối xác minh quyền người nhận nằm ở Resend/domain DNS; hệ thống không kiểm tra hộp thư đến hay bounce. Chưa có webhook delivery/bounce; trạng thái Sent = Resend chấp nhận gửi, không phải khách đã nhận.
- Retry worker đơn tiến trình; nếu chạy nhiều replica SQLite hiện không hỗ trợ. Nhiều process cùng worker vẫn có claim UPDATE để tránh gửi đồng thời nhưng toàn bộ app thiết kế một instance.
- Retention xóa theo `expires_at` cá nhân của lead (chốt theo phiên bản đồng ý lúc gửi). Đổi thời hạn trong cấu hình mới chỉ áp dụng cho lead mới trừ khi Admin chủ động xử lý dữ liệu cũ; đó là lựa chọn có chủ ý để không thay đổi cam kết đã công bố với khách cũ.
- Không có cổng tự phục vụ cho khách tự gửi yêu cầu xóa; Admin xử lý theo liên hệ bảo vệ dữ liệu. Không có mã hóa mức cột cho từng field lead (SQLite/backups phải được bảo vệ, mã hóa ổ đĩa/backup); API key Resend thì có mã hóa AES-GCM. Không có ghi log nội dung, nhưng backup DB vẫn chứa PII.
