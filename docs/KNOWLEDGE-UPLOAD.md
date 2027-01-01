# Tải nhiều tệp vào Knowledge Base

## Nhu cầu

Admin cần thêm các tài liệu nội bộ lớn hơn giới hạn 10 MiB cũ (ví dụ bộ tài liệu U Lesa: PDF 13.369.352 bytes + hai DOCX 42.296/34.499 bytes) và muốn chọn nhiều tệp trong cùng một lần thay vì click upload từng tệp.

## Phương án đã chọn

Giữ endpoint raw một tệp hiện có `POST /api/bots/:botId/knowledge/upload` và để Admin orchestrate **chọn nhiều tệp, upload tuần tự từng tệp, mỗi tệp tạo một nguồn độc lập**.

- Mỗi request vẫn chỉ mang một tệp: không tăng đột biến RAM server bằng cách giữ toàn bộ batch, không cần thêm dependency multipart, giữ nguyên validate chữ ký/parser worker/timeout/audit của đường upload hiện có.
- Nếu một tệp lỗi, các tệp đã thành công vẫn còn nguyên; danh sách lỗi được giữ lại để thử lại. Batch không phải một transaction vì mỗi tệp vốn là một nguồn kiến thức độc lập.
- Phương án một request multipart nhiều tệp hoặc JSON base64 bị loại vì dễ tăng RAM (mọi file nằm cùng bộ nhớ + bản sao base64), phức tạp retry/lỗi từng phần và cần thêm parser.

## Thay đổi cụ thể

- **Giới hạn:** `KNOWLEDGE_UPLOAD_MAX_BYTES` mặc định **25 MiB (26.214.400 bytes)**, cấu hình được 1 KiB–64 MiB. Vì `.env` cũ thường có `UPLOAD_MAX_BYTES=10485760` (mặc định lịch sử), giá trị legacy đúng bằng 10 MiB được coi là mặc định cũ và tự dùng mặc định mới 25 MiB; legacy khác 10 MiB vẫn được tôn trọng (tối đa 64 MiB). Biến mới được ưu tiên khi cả hai cùng tồn tại. `UPLOAD_MAX_BYTES` đã bị bỏ khỏi `.env.example` (ghi chú deprecated).
- **Số tệp/lượt chọn:** `KNOWLEDGE_UPLOAD_MAX_FILES`, mặc định **20**, tối đa 100; `GET /api/bots/:botId/knowledge` trả `limits.uploadMaxBytes` và `limits.uploadMaxFiles` để UI hiển thị/kiểm tra đúng cấu hình thực tế. Đây là giới hạn UI cho một lượt chọn; server vẫn validate từng tệp độc lập, không có batch transaction.
- **Admin UI:** file input có `multiple`; chọn tệp lần nữa sẽ nối thêm vào danh sách (chống trùng theo tên+kích thước+lastModified); hiển thị “Đã chọn x/y tệp”, tổng dung lượng, tên/từng dung lượng, nút bỏ từng tệp. Trước khi upload, client so từng tệp với limit lấy từ server, chặn vượt số lượng/dung lượng và báo rõ. Khi upload hiện tiến độ `1/3, 2/3, 3/3`, lưu từng tệp rồi lập chỉ mục trong nền; thành công đóng drawer và reload danh sách nguồn. Thất bại một phần giữ lại đúng các tệp lỗi kèm thông báo.
- **Giới hạn tài nguyên parser:** không tăng worker memory/timeout. PDF 13,37 MB trong bộ test giải nén còn ~32.035 ký tự và parse trong ~2,6 giây (worker 96 MB/20 s hiện tại), hai DOCX còn ~24.749/~21.474 ký tự, ~0,7/0,6 giây. Tài liệu lớn hơn vẫn có thể bị parser từ chối an toàn (422) nếu vượt tài nguyên/không đọc được; giới hạn upload cao hơn không đồng nghĩa mọi PDF bất kỳ đều parse được.
- **Thông báo vượt giới hạn:** middleware raw trả 413 `FILE_TOO_LARGE` cho `/knowledge/upload`, nêu rõ giới hạn hiện tại thay cho thông báo chung “Dữ liệu hoặc tệp tải lên vượt quá giới hạn cho phép.”
- **An toàn:** vẫn yêu cầu quyền editor của bot; chỉ nhận phần mở rộng cho phép; kiểm tra signature; đọc trong worker riêng; chỉ lưu text đã trích xuất, không lưu tệp gốc; nội dung vẫn là dữ liệu untrusted cho RAG. Kiểm tra dung lượng phía client chỉ là UX, server vẫn kiểm tra thật. Gửi từng request tuần tự nên không có batch nào chiếm nhiều bộ nhớ đồng thời.

## Kiểm thử

- `tests/knowledge-upload-limits.test.js` (2 test server thật): env cũ `UPLOAD_MAX_BYTES=10485760` vẫn nhận tệp text **13 MiB** (202, `limits.uploadMaxBytes=26.214.400`), nguồn/limit hiển thị đúng; `KNOWLEDGE_UPLOAD_MAX_BYTES=1024` override env cũ, tệp 2 KiB bị 413 `FILE_TOO_LARGE` có thông báo “tối đa”, không tạo source; tệp nhỏ 202 và tạo đúng nguồn.
- Browser QA Edge headless trên UAT local (bot `Lead QA Bot`), dùng đúng 3 tệp người dùng cung cấp (đã copy vào scratch, tên hiển thị giữ nguyên): input có `multiple`; hint `25 MB mỗi tệp`, `tối đa 20 tệp`; chọn 3 → remove DOCX A → chọn lại → đủ 3; upload cho `[202,202,202]`; list tạo thêm 3 nguồn ready với chunk lần lượt 33/28/25, đúng tên/kích thước; tìm kiếm “Sổ tay tư vấn khách lưu trú” trả kết quả từ nguồn PDF mới; file 25 MiB+1 bị UI chặn trước khi gửi và drawer ở lại báo lỗi. 0 page/console error. Lưu ý: đây là upload vào **bot QA local**, không phải bot production của người dùng; các tệp gốc không nằm trong repo/commit.
- `npm test`, `tsc`, `npm run build` chạy lại trước khi phát hành (kết quả ghi trong [QA-REPORT.md](QA-REPORT.md)).

## Giới hạn / việc còn lại

- Batch không atomic: nếu tệp thứ 2 lỗi, tệp 1 đã tạo nguồn; Admin thấy danh sách tệp lỗi còn lại để thử lại. Không có upload resume/chunking; giới hạn 25 MiB/64 MiB là toàn bộ body.
- Tệp trùng tên/kích thước trong DB hiện không chặn ở backend (upload tay có thể tạo bản trùng) — UI chỉ chống trùng trong danh sách chờ của cùng lượt chọn. Có thể xóa nguồn thừa trong Admin.
- Chưa có test bằng tệp >25 MiB thật qua server (test env nhỏ cho boundary 413; UI test dùng buffer 25 MiB+1 bị chặn trước khi gửi). Chưa test PDF có mật khẩu/scanned ảnh hoặc PDF sát trần 25 MiB; parser có thể trả lỗi 422 an toàn.
- Chưa upload ba tệp vào **production** từ phiên làm việc này vì không có đường truy cập/đăng nhập production được cấp; sau khi deploy, Admin có thể mở lại drawer, chọn đủ 3 tệp và bấm “Thêm và lập chỉ mục”. Kích thước/parse đã được kiểm chứng bằng đúng 3 tệp trên local UAT.
