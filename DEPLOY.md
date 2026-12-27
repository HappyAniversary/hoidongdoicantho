# Hướng dẫn Triển khai & Vận hành Production (Phương án 1)
## Hệ thống Quản lý Công tác Đội TP Cần Thơ (`hoidongdoicantho`)

Tài liệu này hướng dẫn từng bước triển khai chính thức hệ thống theo **Phương án 1**:
- **Frontend**: React 19 + Vite (Static SPA) triển khai trên **Cloudflare Pages** (CDN toàn cầu, băng thông miễn phí không giới hạn).
- **Backend / Database / Auth**: **Firebase Authentication** + **Cloud Firestore** (gói **Blaze**, region **`asia-southeast1` — Singapore**, độ trễ thấp nhất về Việt Nam ~25–40ms).
- **Quy mô vận hành**: 103 Xã/Phường + 239 Liên đội (~348 tài khoản gồm Quản trị/Cán bộ TP), tối ưu chuyên sâu cho kịch bản **400+ người dùng đăng nhập đồng thời (400 CCU)** vào các đợt cao điểm nộp/duyệt báo cáo hàng tháng.

---

## 1. Dự toán chịu tải 400+ CCU & chi phí thực tế trên gói Firebase Blaze + Cloudflare Pages

Nhờ **06 lớp tối ưu chịu tải cao điểm** tích hợp trong mã nguồn:
1. **JWT Custom Claims (0-Read RBAC) + Khử gọi trùng (`Double-Fetch Deduplication`)**: Nhúng sẵn phân quyền (`ctRoles`, `ctDonViIds`, `ctLienDoiIds`) vào Firebase Auth Token giúp xác thực quyền đọc với **0 lượt đọc phụ** trong Security Rules.
2. **Gói gộp 1-Document `config/catalogSnapshot` + Cloudflare Pages Function Edge Cache (`/api/catalog`)**: Cache danh mục bền vững không hết hạn theo giờ; ngay cả khi 400 thiết bị mới tinh đăng nhập cùng lúc sau 1 tháng, Cloudflare Edge RAM phục vụ 399 người với **0 lượt đọc Firestore** (hoặc tối đa **1 lượt đọc/thiết bị** nếu không qua Edge, thay vì ~365 lượt đọc).
3. **IndexedDB Multi-Tab Persistent Cache + Delta Sync (`updatedAt > lastSync`)**: Tháng sau người dùng quay lại chỉ tải các bản ghi có thay đổi mới; `reports` và `scoringRuns` được tải trễ (lazy-load) theo đúng phạm vi đơn vị khi mở tab.
4. **Hoãn ghi (`Write Deferral`) & Auto-ID ngẫu nhiên cho `auditLogs`**: Tạo **0 lượt ghi tranh chấp** ở giây đăng nhập cao điểm và chống nghẽn shard (Bigtable hotspotting).
5. **Code-Splitting (`React.lazy` + `manualChunks`) & Tối ưu tài nguyên tĩnh**: Tách riêng `xlsx`, `docx`, `Apps Script` và 8 màn hình nghiệp vụ; nén ảnh WebP (mobile tải 0 byte ảnh banner) + Cloudflare Early Hints (`public/_headers`).
6. **Firebase Auth miễn phí** cho tới 50.000 MAU (hệ thống ~348 tài khoản → **\$0/tháng**).

Với hạn mức miễn phí hàng ngày của gói Blaze (**50.000 lượt đọc/ngày**, **20.000 lượt ghi/ngày**, **1 GiB lưu trữ**), chi phí vận hành thực tế trung bình ước tính chỉ khoảng **\$0 – \$2/tháng** (chỉ phát sinh vài xu cho dung lượng lưu trữ PITR & Scheduled Backups trên Cloud Storage).

---

## 2. Khởi tạo Firebase Project & Cloud Firestore (`asia-southeast1`)

1. Truy cập [Firebase Console](https://console.firebase.google.com/) → **Add project** (ví dụ: `hoidongdoi-cantho-prod`).
2. Nâng cấp gói thanh toán ở góc trái dưới từ **Spark** lên **Blaze (Pay as you go)** và gắn tài khoản Google Cloud Billing.
3. Tạo cơ sở dữ liệu **Cloud Firestore**:
   - Vào **Build → Firestore Database → Create database**.
   - Chọn chế độ **Standard edition**.
   - Chọn Location: **`asia-southeast1` (Singapore)** *(lưu ý: region không thể đổi sau khi tạo)*.
   - Chọn **Start in production mode** (sẽ deploy `firestore.rules` ở Bước 4).
4. Bật **Firebase Authentication**:
   - Vào **Build → Authentication → Get started → Sign-in method**.
   - Bật **Email/Password** (dùng cho ~345 tài khoản Quản trị TP, 103 Xã/Phường, 239 Liên đội).
   - Bật **Google** (dùng cho tài khoản Chủ sở hữu hệ thống, nhập email hỗ trợ dự án).
5. Đăng ký Web App:
   - Vào **Project Settings (biểu tượng bánh răng) → General → Your apps → Web (`</>`)**.
   - Đặt tên `hoidongdoicantho-web` và sao chép bộ thông số `firebaseConfig` (`projectId`, `appId`, `apiKey`, `authDomain`, `storageBucket`, `messagingSenderId`).

---

## 3. Chuẩn hóa Cấu hình & Đồng bộ Email Chủ sở hữu

### 3.1. Cấu hình kết nối Firebase
Bạn có thể chọn **1 trong 2 cách** (ưu tiên Cách A khi deploy Cloudflare Pages):
- **Cách A — Biến môi trường (Khuyên dùng trên Cloudflare Pages)**: Khai báo các biến `VITE_FIREBASE_*` theo mẫu `.env.example` (xem bảng chi tiết tại Mục 8.2). Nếu dùng database mặc định của dự án Firebase mới, đặt `VITE_FIREBASE_FIRESTORE_DATABASE_ID=(default)`.
- **Cách B — Cập nhật trực tiếp `firebase-applet-config.json`**: Dán thông số Web App mới vào `firebase-applet-config.json` (đặt `"firestoreDatabaseId": "(default)"` nếu dùng database mặc định).

### 3.2. Đồng bộ Email Chủ sở hữu (Owner Super Admin)
Mặc định hệ thống đang đồng bộ email Chủ sở hữu là `phu.tanan59@gmail.com`.
- **Nếu giữ nguyên `phu.tanan59@gmail.com`**: Không cần sửa bất kỳ tệp nào.
- **Nếu đổi sang email Google Chủ sở hữu mới** (ví dụ `admin.hddcantho@gmail.com`), **BẮT BUỘC** cập nhật đồng bộ tại **cả 3 nơi** trước khi deploy:
  1. Biến môi trường `VITE_OWNER_SUPER_ADMIN_EMAIL="admin.hddcantho@gmail.com"` (hoặc hằng số mặc định trong `src/services/authService.ts`).
  2. Hàm `isOwnerEmail()` trong `firestore.rules` (dòng 38–39) — kiểm tra đối chiếu với `security_spec.md` (Mục 1.3 & Mục 2.2) và chạy `npx eslint firestore.rules` để đảm bảo không vi phạm bất biến bảo mật.
  3. Cập nhật tài liệu `security_spec.md` cho khớp với email Chủ sở hữu mới.

---

## 4. Deploy Firestore Security Rules & Composite Indexes

Hệ thống đã có sẵn `firebase.json`, `firestore.rules` và `firestore.indexes.json` (khai báo đầy đủ **19 Composite Indexes** cho truy vấn đa năm học, Delta Sync theo `updatedAt` và cô lập phạm vi Báo cáo `reports`: `donViId + schoolYear`, `lienDoiId + schoolYear`, `schoolYear + updatedAt`, ...).

> **Lưu ý nếu dùng Named Firestore Database** (không phải `(default)`): Thêm trường `"database": "<TEN_DATABASE>"` vào trong khối `"firestore"` của `firebase.json` trước khi chạy lệnh deploy.

Chạy các lệnh sau từ thư mục gốc dự án (`hoidongdoicantho`):

```bash
# 1. Đăng nhập Firebase CLI (hoặc dùng biến môi trường FIREBASE_TOKEN trên CI)
npx -y firebase-tools@latest login

# 2. Liên kết với Firebase Project Production
npx -y firebase-tools@latest use <YOUR_FIREBASE_PROJECT_ID>

# 3. Deploy đồng thời Security Rules và Composite Indexes
npx -y firebase-tools@latest deploy --only firestore:rules,firestore:indexes --project <YOUR_FIREBASE_PROJECT_ID>
```

Sau khi chạy, kiểm tra tại **Firebase Console → Firestore Database → Indexes** để chắc chắn toàn bộ 14 Composite Indexes chuyển sang trạng thái **Enabled** (thường mất 1–3 phút).

---

## 5. Khởi tạo Hàng loạt ~345 Tài khoản bằng Firebase Admin SDK

Client SDK của Firebase Auth giới hạn tối đa ~100 tài khoản tạo mới/giờ/IP. Để cấp phát một lần toàn bộ **~348 tài khoản** (Quản trị & Cán bộ TP + 103 Xã/Phường + 239 Liên đội) kèm danh mục chuẩn chỉ trong ~15–20 giây:

1. Tải tệp khóa quản trị:
   - Vào **Firebase Console → Project Settings → Service accounts → Generate new private key**.
   - Lưu tệp về máy cục bộ với tên `serviceAccountKey.json` (**TUYỆT ĐỐI KHÔNG** commit tệp này lên Git).
2. Kiểm tra trước danh sách tài khoản ở chế độ Dry-Run (không ghi lên Cloud):
   ```bash
   npm run provision:accounts -- --dry-run --export-csv ./danh_sach_tai_khoan_ban_giao.csv
   ```
3. Chạy khởi tạo chính thức toàn bộ tài khoản + đồng bộ danh mục 103 Xã/Phường & 239 Liên đội lên Firestore:
   ```bash
   GOOGLE_APPLICATION_CREDENTIALS=./serviceAccountKey.json \
   VITE_FIREBASE_PROJECT_ID=<YOUR_FIREBASE_PROJECT_ID> \
   VITE_FIREBASE_FIRESTORE_DATABASE_ID="(default)" \
   npm run provision:accounts -- --sync-catalog --password "<MAT_KHAU_KHOI_TAO_TOI_THIEU_8_KY_TU>"
   ```
   - Script mặc định **bảo toàn mật khẩu** của những tài khoản đã tồn tại (người dùng đã tự đổi mật khẩu sẽ không bị ảnh hưởng). Chỉ khi truyền thêm `--reset-passwords` thì script mới đặt lại mật khẩu toàn bộ.
   - Sau khi chạy xong, xóa tệp `serviceAccountKey.json` khỏi thư mục làm việc hoặc cất vào kho lưu trữ bảo mật.

---

## 6. Bật Point-in-Time Recovery (PITR 7 ngày) & Scheduled Backups

Cài đặt [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) và thực hiện cho database `(default)` (hoặc thay `(default)` bằng Database ID của bạn):

```bash
# 1. Đăng nhập và chọn Project
gcloud auth login
gcloud config set project <YOUR_FIREBASE_PROJECT_ID>

# 2. Bật Point-in-Time Recovery (PITR) — cho phép khôi phục dữ liệu về bất kỳ giây nào trong 7 ngày gần nhất
gcloud firestore databases update --database="(default)" --enable-pitr

# 3. Tạo lịch Scheduled Backup tự động hàng ngày (giữ lại 14 ngày) và hàng tuần (giữ lại 12 tuần ~ 84 ngày)
# Backup hàng ngày:
gcloud firestore backups schedules create \
  --database="(default)" \
  --recurrence=daily \
  --retention=14d

# Backup hàng tuần (Chủ nhật):
gcloud firestore backups schedules create \
  --database="(default)" \
  --recurrence=weekly \
  --retention=12w \
  --day-of-week=SUN
```

Kiểm tra trạng thái tại **Google Cloud Console → Firestore → Backups / Disaster Recovery** để xác nhận **Point-in-time recovery: Enabled (7 days)** và 2 lịch Backup đang hoạt động.

---

## 7. Thiết lập Cảnh báo Ngân sách (Budget Alert) trên Firebase Blaze

1. Mở [Google Cloud Billing → Budgets & alerts](https://console.cloud.google.com/billing/budgets).
2. Nhấn **Create Budget**:
   - **Name**: `Canh-bao-chi-phi-HoiDongDoiCanTho`
   - **Projects**: Chọn `<YOUR_FIREBASE_PROJECT_ID>`.
   - **Amount**: Đặt ngưỡng tháng (ví dụ **\$10 USD/tháng** hoặc tương đương VNĐ).
   - **Actions / Threshold rules**: Đặt cảnh báo ở mức **50%**, **90%**, **100%** (Actual) và **100%** (Forecasted).
   - Đánh dấu gửi email trực tiếp tới quản trị viên / Chủ sở hữu hệ thống.

---

## 8. Triển khai Frontend lên Cloudflare Pages

Dự án đã cấu hình sẵn tệp `public/_redirects` (`/* /index.html 200`) để Cloudflare Pages hỗ trợ điều hướng SPA không lỗi 404 khi tải lại trang.

### 8.1. Kết nối kho mã nguồn Git với Cloudflare Pages
1. Đẩy mã nguồn lên GitHub hoặc GitLab (đảm bảo không chứa `serviceAccountKey.json` hoặc `.env`).
2. Đăng nhập [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages → Create → Pages → Connect to Git**.
3. Chọn repository dự án và thiết lập thông số Build:
   - **Framework preset**: `Vite`
   - **Root directory**: `hoidongdoicantho` *(hoặc để trống `/` nếu repo chỉ chứa thư mục này)*
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`

### 8.2. Khai báo Biến môi trường trên Cloudflare Pages
Tại mục **Environment variables (Production & Preview)**, khai báo:

| Biến môi trường | Giá trị cấu hình |
| :--- | :--- |
| `NODE_VERSION` | `22` |
| `VITE_APP_ENV` | `production` |
| `VITE_CURRENT_SCHOOL_YEAR` | `2026-2027` |
| `VITE_OWNER_SUPER_ADMIN_EMAIL` | `phu.tanan59@gmail.com` *(hoặc email Owner đã đồng bộ ở Bước 3.2)* |
| `VITE_FIREBASE_PROJECT_ID` | `<projectId từ Firebase>` |
| `VITE_FIREBASE_APP_ID` | `<appId từ Firebase>` |
| `VITE_FIREBASE_API_KEY` | `<apiKey từ Firebase>` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `<projectId>.firebaseapp.com` |
| `VITE_FIREBASE_FIRESTORE_DATABASE_ID` | `(default)` *(hoặc Database ID thực tế)* |
| `VITE_FIREBASE_STORAGE_BUCKET` | `<projectId>.firebasestorage.app` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `<messagingSenderId từ Firebase>` |

Nhấn **Save and Deploy**.

*(Tùy chọn triển khai trực tiếp từ máy trạm bằng Wrangler CLI)*:
```bash
npm run build
npx wrangler pages deploy dist --project-name=hoidongdoicantho
```

### 8.3. Gắn Tên miền riêng (Custom Domain) & Cấp phép OAuth trên Firebase
1. Trên Cloudflare Pages → dự án `hoidongdoicantho` → tab **Custom domains → Set up a custom domain** (ví dụ: `congtacdoi.cantho.gov.vn` hoặc `hoidongdoicantho.vn`). Cloudflare sẽ tự động cấu hình DNS và cấp chứng chỉ SSL miễn phí.
2. **BẮT BUỘC trên Firebase Console**:
   - Vào **Firebase Console → Authentication → Settings → Authorized domains → Add domain**.
   - Thêm cả tên miền mặc định `<project>.pages.dev` **và** tên miền riêng (Custom Domain) vào danh sách. Nếu thiếu bước này, nút **"Đăng nhập bằng Google"** của Chủ sở hữu sẽ bị Firebase chặn lỗi `auth/unauthorized-domain`.

---

## 9. Quy trình Vận hành Đa Năm học & Phục hồi Sự cố

### 9.1. Chuyển giao sang cặp Năm học mới (VD: từ `2026-2027` sang `2027-2028`)
1. Cuối năm học cũ (`2026-2027`), Quản trị viên cấp Thành phố khóa kết quả chấm điểm chính thức (**Khóa kết quả**) và tải xuống 01 bản sao lưu JSON lưu trữ từ mục **Sao lưu & phục hồi**.
2. Đầu năm học mới (tháng 8–9), đăng nhập tài khoản Quản trị TP / Chủ sở hữu → bấm nút **"+ Năm học mới"** trên thanh tiêu đề trên cùng → nhập cặp năm học mới **`2027-2028`** → bấm **Kích hoạt Năm học hiện hành** (hoặc cập nhật `VITE_CURRENT_SCHOOL_YEAR="2027-2028"`).
3. Hệ thống tự động:
   - Mở nhập liệu/phê duyệt cho năm học mới `2027-2028` với bảng miễn trừ N/A độc lập (`config/confirmedNA_2027-2028`).
   - Chuyển toàn bộ các năm học cũ (`2026-2027`, `2025-2026`, ...) sang **Chế độ tra cứu lịch sử (Chỉ đọc — Read-only)** để cán bộ các cấp tra cứu và xuất báo cáo bất kỳ lúc nào mà không làm xáo trộn số liệu.

### 9.2. Phục hồi Dữ liệu khi có Sự cố
- **Từ tệp JSON trên giao diện Web**: Đăng nhập Google bằng tài khoản Chủ sở hữu (`SUPER_ADMIN`) → mở **Sao lưu & phục hồi** → chọn tệp `.json` → kiểm tra bảng tóm tắt số lượng bản ghi → tích chọn **"Đồng bộ dữ liệu phục hồi lên Cloud Firestore"** → gõ `PHUC HOI` để xác nhận.
- **Từ PITR (khôi phục về thời điểm trước sự cố trong vòng 7 ngày)**:
  ```bash
  gcloud firestore databases restore \
    --source-database="(default)" \
    --destination-database="restored-db-$(date +%Y%m%d)" \
    --snapshot-time="2026-12-25T07:00:00Z"
  ```
