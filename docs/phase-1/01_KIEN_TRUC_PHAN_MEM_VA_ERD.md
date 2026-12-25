# GIAI ĐOẠN 1 — KIẾN TRÚC PHẦN MỀM & SƠ ĐỒ QUAN HỆ DỮ LIỆU (ERD)

**Dự án:** HỆ THỐNG QUẢN LÝ CÔNG TÁC ĐỘI THÀNH PHỐ CẦN THƠ  
**Năm học áp dụng:** 2026–2027 (hỗ trợ mở rộng đa năm học)  
**Nền tảng triển khai chính thức:** Google Apps Script V8 · Google Sheets · Google Drive · HTML Service · Google Account  
**Phiên bản tài liệu:** `1.0-PHASE1`  

> **Nguyên tắc minh bạch nghiệp vụ:** Tài liệu chỉ chốt các quy tắc đã có trong yêu cầu chính thức. Những chi tiết chưa có trong bản gốc "Bộ chỉ số đánh giá công tác Đội và phong trào thiếu nhi năm học 2026–2027" (trọng số từng tiêu chí con, ngưỡng % đạt điểm tối đa, ngưỡng xếp loại thi đua, danh mục sân chơi TW chính thức) đều được đánh dấu **`CHỜ XÁC NHẬN`**.

---

## 1. Kiến trúc tổng thể hệ thống (Layered Architecture)

Hệ thống được thiết kế theo mô hình **4 lớp tách biệt**, chạy hoàn toàn trên hạ tầng Google Workspace (không phụ thuộc Node.js server, Firebase hay Supabase):

```mermaid
flowchart TB
    subgraph Client["Lớp 1: Giao diện người dùng (HTML Service - Client)"]
        UI1["Index.html / Styles.html"]
        UI2["Scripts.html (SPA View Router & Form Validation)"]
        UI3["Bridge: google.script.run (JSON RPC)"]
    end

    subgraph Gateway["Lớp 2: Cổng API & Bảo mật (Backend - Code.gs & Auth.gs)"]
        API["Code.gs: doGet() & api*() Endpoints"]
        AUTH["Auth.gs: Google Identity + RBAC Multi-Role/Scope"]
        AUDIT["AUDIT_LOG (Append-only Logger)"]
    end

    subgraph Domain["Lớp 3: Xử lý nghiệp vụ (Backend Services)"]
        WF["WorkflowService.gs (6 trạng thái & Unlock có lý do)"]
        SCORE["ScoringEngine.gs (08 chỉ số / 1.1–8.3 / 2.2 dedup)"]
        RPT["ReportService.gs (9 loại báo cáo Phần A + B)"]
        BKP["BackupService.gs (Snapshot & Restore Drive)"]
    end

    subgraph Data["Lớp 4: Lưu trữ & Đồng bộ (Database.gs & Config.gs)"]
        LOCK["LockService.getScriptLock() (Chống ghi đồng thời)"]
        REPO["Database.gs (Batch Array getValues / setValues)"]
        SHEETS[("Google Spreadsheet Trung tâm (18 Sheets)")]
        DRIVE[("Google Drive (Minh chứng, Exports, Backups)")]
    end

    UI1 --> UI2 --> UI3 --> API
    API --> AUTH
    AUTH -->|ACCESS_DENIED| AUDIT
    AUTH -->|Authorized| WF & SCORE & RPT & BKP
    WF & SCORE & RPT & BKP --> LOCK --> REPO --> SHEETS
    WF & SCORE & RPT & BKP --> AUDIT
    RPT & BKP --> DRIVE
```

### 1.1. Tách biệt Frontend – Backend
- **Frontend (`Index.html`, `Styles.html`, `Scripts.html`):** Chỉ chịu trách nhiệm hiển thị, kiểm tra dữ liệu sơ bộ phía trình duyệt (UX) và gửi yêu cầu qua `google.script.run`. **Không chứa API key, không tự quyết định quyền truy cập, không tự gửi điểm đã tính làm dữ liệu chính thức.**
- **Backend (`Code.gs`, `Auth.gs`, `Config.gs`, `Database.gs`, `ScoringEngine.gs`, `WorkflowService.gs`, `ReportService.gs`, `BackupService.gs`):** Nguồn sự thật duy nhất (Single Source of Truth) về xác thực, phân quyền phạm vi đơn vị, kiểm tra toàn vẹn dữ liệu, chống trùng, tính điểm và ghi nhật ký.

### 1.2. Chiến lược hiệu năng trên Google Sheets
- **Đọc/ghi theo mảng (Batch Array):** Mỗi lần truy vấn sheet chỉ gọi `getRange(...).getValues()` **01 lần duy nhất**; ghi hàng loạt dùng `setValues()` thay vì lặp `appendRow()`/`getValue()`.
- **Kiểm soát ghi đồng thời:** Mọi thao tác tạo/sửa/duyệt/khóa/mở khóa/xác nhận N/A/khôi phục đều chạy trong `withWriteLock_()` sử dụng `LockService.getScriptLock()` với thời gian chờ tối đa `15.000 ms`.
- **Idempotent Setup:** `setupSystem()` chỉ tạo sheet/header/config mặc định khi chưa tồn tại, tuyệt đối **không xóa dữ liệu hiện có** khi chạy lại.

### 1.3. Bảo mật & Quyền riêng tư trẻ em
- Spreadsheet trung tâm **không chia sẻ công khai**; Web App triển khai chế độ `executeAs: USER_DEPLOYING`, `access: ANYONE_WITH_GOOGLE_ACCOUNT`.
- Mọi API đều xác thực qua `Session.getActiveUser().getEmail()` đối chiếu bảng `USERS` (không tin email hay role gửi lên từ trình duyệt).
- **Không lưu thông tin định danh cá nhân (PII) nhạy cảm của trẻ em** (họ tên thật, ngày sinh, địa chỉ nhà, CCCD, chi tiết hoàn cảnh/vụ việc) trong các bảng dùng chung. Bảng `THAM_GIA_SAN_CHOI` chỉ dùng mã ẩn danh `maHocSinhAnDanh`; bảng `BAO_VE_TRE_EM` chỉ lưu số lượng tổng hợp.

---

## 2. Sơ đồ quan hệ dữ liệu (ERD — 18 bảng trung tâm)

```mermaid
erDiagram
    CONFIG {
        string configId PK
        string group
        string key
        string value
        boolean isOfficial
    }
    USERS {
        string userId PK
        string email UK
        string roles "JSON Array"
        string donViIds "JSON Array -> DON_VI"
        string lienDoiIds "JSON Array -> LIEN_DOI"
        boolean active
    }
    DON_VI {
        string donViId PK
        string maDonVi UK
        string loaiDonVi "THANH_PHO|PHUONG|XA"
        string parentId FK "Self -> DON_VI"
        string sapNhapTuId FK "Self -> DON_VI"
        integer soLienDoiKeHoach
        string recordStatus
    }
    LIEN_DOI {
        string lienDoiId PK
        string maLienDoi UK
        string donViId FK
        string sapNhapTuLienDoiId FK "Self -> LIEN_DOI"
        integer tongSoThieuNhi
        string recordStatus
    }
    TO_CHUC_DOI {
        string toChucId PK
        string lienDoiId FK
        string donViId FK
        string schoolYear
        string kyBaoCao
        string status
    }
    HOAT_DONG {
        string hoatDongId PK
        string lienDoiId FK
        string donViId FK
        string schoolYear
        boolean coMinhChung
        string status
    }
    THAM_GIA {
        string thamGiaId PK
        string lienDoiId FK
        string donViId FK
        string hoatDongId FK "Nullable"
        string schoolYear
        string kyBaoCao
        string status
    }
    SAN_CHOI_TW {
        string sanChoiId PK
        string maSanChoi UK
        string schoolYear
        boolean tinhTrungGiuaCacSanChoi "Always false"
    }
    THAM_GIA_SAN_CHOI {
        string thamGiaSCId PK
        string sanChoiId FK
        string lienDoiId FK
        string donViId FK
        string maHocSinhAnDanh "Dedup key with sanChoiId"
        boolean laHocSinhChuyenTruong
        string tuLienDoiId FK "Nullable"
        string status
    }
    REN_LUYEN {
        string renLuyenId PK
        string lienDoiId FK
        string donViId FK
        string schoolYear
        string kyBaoCao
        string status
    }
    HO_TRO {
        string hoTroId PK
        string lienDoiId FK
        string donViId FK
        string schoolYear
        string kyBaoCao
        boolean daXacNhanKhongCoDoiTuong
        string status
    }
    QUYEN_TRE_EM {
        string quyenTEId PK
        string lienDoiId FK
        string donViId FK
        string schoolYear
        string kyBaoCao
        string status
    }
    BAO_VE_TRE_EM {
        string baoVeTEId PK
        string lienDoiId FK
        string donViId FK
        string schoolYear
        string kyBaoCao
        boolean daXacNhanKhongCoVuViec
        string status
    }
    KIEM_TRA {
        string kiemTraId PK
        string lienDoiId FK
        string donViId FK
        string loaiKiemTra
        boolean daKhacPhuc
        string status
    }
    DOI_MOI {
        string doiMoiId PK
        string lienDoiId FK
        string donViId FK
        string linhVuc
        boolean khaNangNhanRong
        string status
    }
    BAO_CAO {
        string baoCaoId PK
        string loaiBaoCao
        string phamVi
        string donViId FK "Nullable"
        string lienDoiId FK "Nullable"
        string phanASoLieuJson
        string status
    }
    CHAM_DIEM {
        string chamDiemId PK
        string phamVi
        string donViId FK "Nullable"
        string lienDoiId FK "Nullable"
        string mode "DRY_RUN|OFFICIAL_LOCKED"
        number finalScore100
    }
    AUDIT_LOG {
        string logId PK
        string timestamp
        string userEmail
        string action
        string tableName
        string recordId
    }

    DON_VI ||--o{ DON_VI : "parentId / sapNhapTuId"
    DON_VI ||--o{ LIEN_DOI : "donViId (1-N)"
    LIEN_DOI ||--o{ LIEN_DOI : "sapNhapTuLienDoiId"
    LIEN_DOI ||--o{ TO_CHUC_DOI : "lienDoiId (1-N)"
    LIEN_DOI ||--o{ HOAT_DONG : "lienDoiId (1-N)"
    LIEN_DOI ||--o{ THAM_GIA : "lienDoiId (1-N)"
    HOAT_DONG o|--o{ THAM_GIA : "hoatDongId (0..1-N)"
    SAN_CHOI_TW ||--o{ THAM_GIA_SAN_CHOI : "sanChoiId (1-N)"
    LIEN_DOI ||--o{ THAM_GIA_SAN_CHOI : "lienDoiId (1-N)"
    LIEN_DOI ||--o{ REN_LUYEN : "lienDoiId (1-N)"
    LIEN_DOI ||--o{ HO_TRO : "lienDoiId (1-N)"
    LIEN_DOI ||--o{ QUYEN_TRE_EM : "lienDoiId (1-N)"
    LIEN_DOI ||--o{ BAO_VE_TRE_EM : "lienDoiId (1-N)"
    LIEN_DOI ||--o{ KIEM_TRA : "lienDoiId (1-N)"
    LIEN_DOI ||--o{ DOI_MOI : "lienDoiId (1-N)"
    USERS }o..o{ DON_VI : "donViIds (JSON)"
    USERS }o..o{ LIEN_DOI : "lienDoiIds (JSON)"
    CONFIG ||..o{ CHAM_DIEM : "CRITERIA_WEIGHTS & NA_CONFIRMATIONS"
```

---

## 3. Phân nhóm chức năng của 18 bảng

| Nhóm | Bảng | Vai trò |
| --- | --- | --- |
| Hệ thống & Bảo mật (3) | `CONFIG`, `USERS`, `AUDIT_LOG` | Tham số năm học/tiêu chí/N/A, tài khoản & phạm vi RBAC, nhật ký chỉ ghi nối thêm |
| Danh mục gốc (3) | `DON_VI`, `LIEN_DOI`, `SAN_CHOI_TW` | Định danh bất biến toàn TP, lịch sử sáp nhập, danh mục sân chơi TW |
| Nghiệp vụ nhập từ Liên đội (9) | `TO_CHUC_DOI`, `HOAT_DONG`, `THAM_GIA`, `THAM_GIA_SAN_CHOI`, `REN_LUYEN`, `HO_TRO`, `QUYEN_TRE_EM`, `BAO_VE_TRE_EM`, `DOI_MOI` | Dữ liệu nhập **một lần tại cơ sở**, tái sử dụng cho nhiều tiêu chí và báo cáo |
| Kiểm tra & Hỗ trợ (1) | `KIEM_TRA` | Biên bản kiểm tra/hỗ trợ và theo dõi khắc phục hạn chế |
| Tổng hợp & Đầu ra (2) | `BAO_CAO`, `CHAM_DIEM` | Snapshot báo cáo 9 loại (Phần A + B) và lịch sử tính điểm/khóa điểm 08 chỉ số |

---

## 4. Nguyên tắc luồng dữ liệu 1 lần → đa báo cáo (Liên đội → Xã/Phường → Thành phố)

1. **Dữ liệu gốc chỉ tồn tại ở cấp Liên đội** (ngoại trừ `KIEM_TRA` do cấp trên ghi và `DON_VI`/`SAN_CHOI_TW`/`CONFIG` do cấp TP quản trị).
2. **Không tạo bảng nhập tay riêng cho cấp xã/phường hoặc cấp thành phố:** Mọi số liệu cấp xã/phường và toàn TP đều là **phép chiếu/cộng gộp trực tiếp** từ các bản ghi cấp Liên đội đang `recordStatus = ACTIVE` và có `donViId` thuộc `DON_VI` đang `ACTIVE`.
3. **Không dùng trung bình cộng điểm Liên đội:** Với tiêu chí tỷ lệ, cấp xã/phường và thành phố luôn cộng `Σ(tử số)` rồi chia `Σ(mẫu số)` trên toàn phạm vi.
4. **Một lần nhập — nhiều lần sử dụng:** Ví dụ `TO_CHUC_DOI` dùng chung cho tiêu chí `1.2`, `1.3`, `6.1`, `7.1`, `7.2`, Báo cáo đầu năm, Báo cáo sơ kết HK I, Báo cáo tổng kết và Bảng thống kê xã/phường.
5. **Khóa chính bất biến:** Đổi tên trường/xã/phường hoặc sáp nhập **không đổi `donViId` / `lienDoiId` cũ** mà tạo quan hệ kế thừa `sapNhapTuId` / `sapNhapTuLienDoiId` và chuyển đơn vị cũ sang `MERGED` để không bao giờ bị cộng trùng mẫu số.
