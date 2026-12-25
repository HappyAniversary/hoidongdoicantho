# HỆ THỐNG QUẢN LÝ CÔNG TÁC ĐỘI THÀNH PHỐ CẦN THƠ
**Năm học 2026–2027 · Google Apps Script V8 + Google Sheets (18 bảng) + Google Drive + HTML Service**

> Tài liệu triển khai chính thức sau **Giai đoạn 6 & 7** (kiểm thử độc lập, mô phỏng 3 cấp, khắc phục lỗi và hoàn thiện vận hành).

---

## 1. Cấu trúc mã nguồn

| Tệp | Chức năng |
| --- | --- |
| `appsscript.json` | Manifest runtime V8, múi giờ `Asia/Ho_Chi_Minh`, phạm vi OAuth tối thiểu |
| `Config.gs` | Schema 18 bảng, cấu hình tiêu chí `1.1–8.3` (`FORMULA_VERSION = 2026.2-AUDIT-II5`), `setupSystem()`, `checkSystemHealth()` |
| `Utils.gs` | Tiện ích thuần: ngày giờ ISO/VN, sinh ID, ép kiểu an toàn, làm tròn, chuẩn hóa khóa, `sanitizeSheetCell_()`, `computeDiffSummary_()` |
| `Database.gs` | Đọc/ghi theo lô có cache theo request, `LockService`, `dbBatchUpsert_()`, `dbSoftArchive_()`, chống trùng khóa chính/nghiệp vụ |
| `AuditService.gs` | Nhật ký chỉ ghi thêm (`AUDIT_LOG`), ghi biến động trước/sau, truy vấn & thống kê |
| `Permissions.gs` | Kiểm tra RBAC phía máy chủ, `resolveAuthoritativeDonViId_()`, chặn `AUDITOR` sửa dữ liệu, chặn leo thang quyền `SUPER_ADMIN` |
| `Validation.gs` | Kiểm tra đầu vào cho 18 bảng, khóa ngoại (bỏ qua tự tham chiếu khóa chính của `DON_VI`/`LIEN_DOI`), tỷ lệ logic, link minh chứng `http(s)://`, cảnh báo nghi vấn CCCD 12 số |
| `Auth.gs` | Xác thực Google Account phía máy chủ, cập nhật `lastLoginAt` tiết kiệm quota, cấp & kiểm tra session nonce |
| `UserService.gs` | Quản trị tài khoản (`listUsers_`, `saveUser_`, `toggleUserActive_`) |
| `UnitService.gs` | Quản lý cây đơn vị, sáp nhập đơn vị (`mergeDonVi_`) giữ nguyên lịch sử, chặn sáp nhập lại đơn vị `MERGED` hoặc đơn vị gốc `THANH_PHO` |
| `ActivityService.gs` | Lưu nghiệp vụ có kiểm tra sở hữu cũ/mới trong khóa ghi, nhập lô sân chơi TW (tối đa 500 dòng/lô), tổng hợp lọc trùng tiêu chí `2.2` |
| `StudentSupportService.gs` | Phản hồi khắc phục sau kiểm tra (`6.3`) và thống kê gộp chăm sóc, quyền & bảo vệ trẻ em (không lộ thông tin cá nhân trẻ em) |
| `WorkflowService.gs` | Quy trình 06 trạng thái `DRAFT → SUBMITTED → UNDER_REVIEW → NEED_REVISION → APPROVED → LOCKED`, chuyển lô & mở khóa bắt buộc lý do ≥ 10 ký tự |
| `ScoringEngine.gs` | Bộ máy tính điểm 08 chỉ số (`1.1–8.3`, tổng 100 điểm), khử trùng nhiều kỳ (`1.2`, `2.1`, `4.3`, `6.1`), lọc trùng cùng sân chơi (`2.2`), Mục II.5 & 05 trạng thái dữ liệu, giải thích từng bước |
| `ReportService.gs` | Tổng hợp báo cáo `LIEN_DOI` / `XA_PHUONG` / `THANH_PHO` (sơ kết, tổng kết, chuyên đề), kiểm tra phạm vi cho cả AI dự thảo, xuất Google Docs/DOCX/PDF/XLSX (dọn tệp Doc tạm sau khi xuất PDF) |
| `BackupService.gs` | Sao lưu Spreadsheet lên Google Drive và phục hồi kiểm tra bảng bắt buộc trước khi ghi đè (`SUPER_ADMIN` + xác nhận chuỗi) |
| `Code.gs` | `doGet()`, `include()`, toàn bộ API RPC kiểm tra quyền & nonce phía máy chủ |
| `TestSuite.gs` | Bộ **33 kịch bản kiểm thử tự động** trên dữ liệu giả lập (không làm bẩn dữ liệu thật) |
| `Index.html`, `Styles.html`, `Scripts.html` | Giao diện HTML Service responsive (navy/xanh dương/trắng), lọc XSS thuộc tính, hộp thoại xác nhận tùy chỉnh |

---

## 2. Hướng dẫn triển khai từng bước lên Google Workspace / Gmail

### Bước 1: Tạo Google Spreadsheet trung tâm
1. Mở **Google Drive** bằng tài khoản quản trị chính của Hội đồng Đội TP Cần Thơ (khuyến nghị dùng tài khoản đơn vị hoặc Google Workspace riêng cho hệ thống).
2. Tạo một tệp **Google Sheets** mới, đặt tên:
   `CSDL_CongTacDoi_CanTho_2026_2027`
3. Sao chép **Spreadsheet ID** từ thanh địa chỉ trình duyệt:
   `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`
4. Tạo sẵn 02 thư mục con trên Google Drive (tùy chọn; nếu bỏ trống, `setupSystem()` sẽ tự tạo):
   - `SaoLuu_CongTacDoi_2026_2027` (chứa bản sao lưu định kỳ)
   - `BaoCaoXuat_CongTacDoi_2026_2027` (chứa tệp PDF/DOCX/Docs/XLSX đã xuất)

### Bước 2: Tạo dự án Apps Script & nạp đầy đủ tệp
1. Trong Google Sheets vừa tạo, chọn **Tiện ích mở rộng → Apps Script**.
2. Đổi tên dự án thành: `CongTacDoi_CanTho_2026_2027`.
3. Mở biểu tượng bánh răng (**Cài đặt dự án**) → tích chọn **Hiển thị tệp kê khai "appsscript.json" trong trình chỉnh sửa**.
4. Dán nội dung tệp `appsscript.json` từ thư mục `/apps-script/`.
5. Tạo đủ **17 tệp mã nguồn (`.gs`)** đúng tên:
   `Config`, `Utils`, `Database`, `AuditService`, `Permissions`, `Validation`, `Auth`, `UserService`, `UnitService`, `ActivityService`, `StudentSupportService`, `WorkflowService`, `ScoringEngine`, `ReportService`, `BackupService`, `Code`, `TestSuite`
   *(Xóa tệp mặc định `Mã.gs` / `Code.gs` trống sau khi dán `Code.gs` chuẩn.)*
6. Tạo đủ **03 tệp HTML (`.html`)** đúng tên:
   `Index`, `Styles`, `Scripts`
7. Nhấn **Lưu dự án (Ctrl+S)** và đảm bảo không có báo lỗi cú pháp.

### Bước 3: Cấu hình Script Properties
1. Mở **Cài đặt dự án → Thuộc tính tập lệnh (Script Properties) → Thêm thuộc tính tập lệnh**.
2. Khai báo các khóa sau:
   - `SPREADSHEET_ID`: *(bắt buộc)* Dán `<SPREADSHEET_ID>` đã lấy ở Bước 1.
   - `BACKUP_FOLDER_ID`: *(tùy chọn)* ID thư mục sao lưu; nếu để trống `setupSystem()` sẽ tự tạo và tự lưu vào khóa này.
   - `EXPORT_FOLDER_ID`: *(tùy chọn)* ID thư mục xuất báo cáo; nếu để trống `setupSystem()` sẽ tự tạo và tự lưu vào khóa này.
   - `GEMINI_API_KEY`: *(tùy chọn)* Chỉ nhập nếu Hội đồng Đội TP bật tính năng dự thảo thuyết minh Phần B bằng AI. **Tuyệt đối không dán khóa API vào mã nguồn `.gs` hay giao diện HTML.**

### Bước 4: Khởi tạo cơ sở dữ liệu & cấp quyền Google OAuth
1. Quay lại trình chỉnh sửa mã → mở `Config.gs` → chọn hàm **`setupSystem`** trên thanh công cụ → nhấn **Chạy (Run)**.
2. Khi Google hiển thị hộp thoại **Yêu cầu cấp quyền (Authorization required)**:
   - Chọn **Xem lại quyền (Review permissions)** → chọn đúng tài khoản quản trị.
   - Nếu gặp màn hình cảnh báo ứng dụng chưa xác minh: chọn **Nâng cao (Advanced)** → **Đi tới CongTacDoi_CanTho_2026_2027 (không an toàn)**.
   - Kiểm tra danh sách quyền Google (Sheets, Drive, Docs, email người dùng, kết nối ngoài nếu dùng AI) → nhấn **Cho phép (Allow)**.
3. Hàm `setupSystem()` an toàn khi chạy lại nhiều lần: **không xóa dữ liệu đã có**, tự tạo đủ **18 sheet**, cấu hình mặc định và cấp quyền `SUPER_ADMIN` đầu tiên cho tài khoản vừa chạy.
4. Tiếp tục chọn chạy hàm **`checkSystemHealth()`** → mở Nhật ký thực thi xác nhận `healthy: true` và đủ `18/18` bảng.
5. Chọn chạy hàm **`runAllTests()`** (trong `TestSuite.gs`) → xác nhận **`33/33` kịch bản đạt**.

### Bước 5: Triển khai Web App
1. Ở góc trên phải trình soạn thảo Apps Script, chọn **Triển khai (Deploy) → Tùy chọn triển khai mới (New deployment)**.
2. Nhấn biểu tượng bánh răng cạnh *Chọn loại* → chọn **Ứng dụng web (Web app)**.
3. Thiết lập đúng các thông số bảo mật bắt buộc:
   - **Mô tả:** `Phiên bản vận hành chính thức 2026–2027`
   - **Thực thi dưới dạng (Execute as):** **`Tôi (Me)`** *(tài khoản quản trị nắm quyền Spreadsheet gốc; người dùng cuối không cần và không được cấp quyền sửa trực tiếp Google Sheet)*
   - **Ai có quyền truy cập (Who has access):** **`Bất kỳ ai có tài khoản Google (Anyone with Google account)`** *(hoặc chỉ trong tổ chức Google Workspace của đơn vị nếu toàn bộ trường cùng tên miền)*
4. Nhấn **Triển khai (Deploy)** và sao chép URL Web App (`/exec`) gửi cho các đơn vị.
5. Mỗi khi cập nhật mã nguồn về sau, chọn **Triển khai → Quản lý tùy chọn triển khai → Chỉnh sửa → Phiên bản mới** để giữ nguyên đường dẫn `/exec`.

### Bước 6: Kiểm tra vận hành & sao lưu định kỳ
1. Đăng nhập Web App bằng tài khoản `SUPER_ADMIN` → vào **Quản trị & hệ thống → Sao lưu & kiểm thử**.
2. Nhấn **Kiểm tra sức khỏe 18 bảng** và **Chạy bộ kiểm thử tự động**.
3. Nhấn **Sao lưu Google Spreadsheet** để tạo bản sao lưu đầu tiên (mốc trước khi mở nhập liệu).
4. (Khuyến nghị) Tạo trình kích hoạt thời gian (**Triggers → Add Trigger**) chạy `apiCreateBackup` hoặc một hàm bao `scheduledBackup_()` hằng tuần (chủ nhật 22:00).

---

## 3. Kết quả rà soát & kiểm thử mô phỏng (Giai đoạn 6 & 7)

Các kiểm tra đã chạy trực tiếp trên **17 tệp `.gs` thật** và bộ kiểm thử TypeScript của giao diện xem trước:
- **Cú pháp & cấu trúc:** `Scripts.html` hợp lệ; `17` tệp `.gs`; `0` hàm toàn cục trùng tên.
- **Bộ kiểm thử tự động:** Apps Script **`33/33` đạt**; TypeScript **`31/31` đạt**.
- **Mô phỏng 3 cấp đầu–cuối:**
  - **Cấp Liên đội (`LD-A1`):** Khử trùng nhiều kỳ (`HK1`+`HK2`) cho `1.2`, `2.1`, `4.3`, `6.1`; lọc trùng cùng sân chơi / giữ nguyên khác sân chơi cho `2.2`; chặn link minh chứng trống/sai giao thức cho `6.2`; chặn ghi đè trái phép giữa các Liên đội; phân biệt `NA_PENDING_CONFIRMATION` (không tự miễn điểm).
  - **Cấp xã/phường (`DV-A`):** Tổng hợp gộp toàn phạm vi (`1.1`, `1.2`, `6.1`, `2.2` kể cả học sinh chuyển trường trong cùng sân chơi); chặn truy cập/xuất báo cáo xã/phường khác; duyệt hồ sơ và lập bảng so sánh cấp con.
  - **Toàn thành phố:** Sáp nhập `DV-C → DV-B` chuyển Liên đội không cộng trùng mẫu số `1.1`, chặn sáp nhập lại đơn vị `MERGED` và đơn vị gốc `DV-TPCT`; xác nhận N/A tiêu chí `4.1` theo Mục II.5 (`100 - 7 = 93` điểm áp dụng, không chuyển điểm); khóa `LOCKED` & mở khóa bắt buộc lý do ≥ 10 ký tự; chặn `AUDITOR` ghi dữ liệu; chặn `CITY_ADMIN` cấp quyền `SUPER_ADMIN`; chặn phục hồi tệp sao lưu sai cấu trúc trước khi xóa bảng đích.
- **Xuất báo cáo:** Đã kiểm chứng tạo báo cáo 3 cấp × 2 kỳ (`6/6`), tạo tệp `.xlsx` (`15.945 bytes`) và `.docx` (`9.484 bytes`) đúng chuẩn định dạng OOXML.

---

## 4. Danh sách việc QUẢN TRỊ VIÊN phải thực hiện trước khi đưa vào sử dụng thật

| STT | Hạng mục bắt buộc | Trạng thái | Ghi chú thực hiện |
| --- | --- | --- | --- |
| 1 | Đối chiếu văn bản gốc **Bộ chỉ số 2026–2027** cho toàn bộ tiêu chí `1.1–8.3` và các mục chờ xác nhận **`PC-01` đến `PC-07`** | ☐ Chờ thực hiện | Đặc biệt xác minh tiêu chí **`2.3` (`PC-07`)** — hệ thống không tự bịa tên, công thức hay trọng số. |
| 2 | Chốt **ngưỡng xếp loại thi đua** (nếu Hội đồng Đội TP ban hành) | ☐ Chờ thực hiện | Hệ thống hiện chỉ xuất điểm quy đổi thang 100, không tự gán xếp loại. |
| 3 | Ban hành **danh mục sân chơi Trung ương chính thức (`SAN_CHOI_TW`)** năm học 2026–2027 | ☐ Chờ thực hiện | Nhập trước khi mở đợt báo cáo tiêu chí `2.2`. |
| 4 | Cập nhật **mã xã/phường (`DON_VI`) và Liên đội (`LIEN_DOI`)** chính thức sau sắp xếp hành chính | ☐ Chờ thực hiện | Sử dụng chức năng *Sáp nhập đơn vị* khi hợp nhất để không cộng trùng mẫu số `1.1`. |
| 5 | Xác lập **quy định thời hạn nộp báo cáo** từng kỳ (nếu áp dụng trừ điểm trễ hạn) | ☐ Chờ thực hiện | Cập nhật cấu hình trong bảng `CONFIG`. |
| 6 | **Nạp danh sách người dùng thật (`USERS`)**: `CITY_ADMIN`, `DISTRICT_ADMIN`, `SCHOOL_ADMIN`, `AUDITOR` | ☐ Chờ thực hiện | Kiểm tra kỹ email Google, vai trò và `donViIds` / `lienDoiIds`; khóa ngay tài khoản thôi nhiệm vụ. |
| 7 | **Khóa quyền truy cập Google Spreadsheet gốc & thư mục sao lưu** | ☐ Chờ thực hiện | Chỉ `SUPER_ADMIN` và tài khoản triển khai được mở trực tiếp; **tuyệt đối không bật chia sẻ công khai**. |
| 8 | **Thiết lập lịch sao lưu định kỳ** trên Google Drive + quy trình thử phục hồi | ☐ Chờ thực hiện | Khuyến nghị sao lưu hằng tuần và trước mỗi kỳ khóa số liệu (`HK1`, `CA_NAM`). |
| 9 | **Chạy thí điểm (pilot)** trên 1–2 Liên đội thuộc 1 xã/phường trong 1 tuần | ☐ Chờ thực hiện | Kiểm chứng thực tế tốc độ nhập liệu, duyệt hồ sơ, xuất PDF/DOCX/XLSX trên tài khoản thật trước khi triển khai diện rộng. |
| 10 | **Quán triệt nguyên tắc bảo vệ dữ liệu trẻ em** cho 100% GV TPT và cán bộ các cấp | ☐ Chờ thực hiện | **Cấm nhập** họ tên thật, số CCCD/định danh, số điện thoại cá nhân hoặc tình tiết nhạy cảm của học sinh vào các bảng dùng chung; tiêu chí `2.2` chỉ dùng mã ẩn danh (`HS-...`). |
| 11 | *(Tùy chọn)* Cấu hình `GEMINI_API_KEY` trong Script Properties nếu dùng tính năng dự thảo AI | ☐ Tùy chọn | Nếu dùng AI, cán bộ bắt buộc rà soát lại Phần B trước khi trình duyệt/ký ban hành. |
| 12 | *(Lưu ý thư viện xem trước)* Bản xem trước React dùng gói `xlsx` (`0.18.5`) chỉ để **xuất** tệp `.xlsx` phía trình duyệt (không đọc tệp người dùng tải lên) | ☑ Đã ghi nhận | Khi mở rộng tính năng nhập tệp Excel từ máy người dùng trong bản web riêng, cần chuyển sang thư viện ExcelJS hoặc bản SheetJS chính thức mới nhất. |
