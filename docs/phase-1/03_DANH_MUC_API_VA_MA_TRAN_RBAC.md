# GIAI ĐOẠN 1 — DANH MỤC API BACKEND & MA TRẬN PHÂN QUYỀN (RBAC)

## 1. Quy ước chung của API Backend (`Code.gs`)

- **Xác thực bắt buộc:** Mọi hàm `api*` đều gọi `getCurrentUser_()` ở backend dựa trên `Session.getActiveUser().getEmail()` đối chiếu bảng `USERS`. Không tin bất kỳ `email`, `userId` hay `role` nào do trình duyệt gửi lên.
- **Chuẩn phản hồi JSON:**
  ```json
  { "ok": true, "data": { } }
  { "ok": false, "error": "Thông báo lỗi tiếng Việt rõ ràng" }
  ```
- **Ghi an toàn:** Mọi API thay đổi dữ liệu đều bọc trong `withWriteLock_()` (`LockService.getScriptLock()`, chờ tối đa 15 giây) và tự động ghi `AUDIT_LOG`.
- **Chặn dữ liệu giả mạo:** API `apiSaveRecord()` không cho phép client tự set `status = APPROVED / LOCKED`, không cho phép sửa bản ghi đang `LOCKED`, tự sinh `createdBy/updatedBy/version` ở server.

---

## 2. Danh sách đầy đủ API Backend

| STT | Tên hàm (`Code.gs`) | Tham số đầu vào | Vai trò được phép | LockService | Ghi AUDIT_LOG | Chức năng & Ràng buộc |
| :---: | --- | --- | --- | :---: | :---: | --- |
| 1 | `apiGetBootstrap()` | *(không)* | Tất cả vai trò active | Không | `ACCESS_DENIED` nếu chưa cấp quyền | Trả user, `roles`, `donViIds`, `lienDoiIds`, năm học, `donVis`/`lienDois` trong phạm vi, `checkSystemHealth()`. |
| 2 | `apiListRecords(tableName, filters)` | `tableName`, `{status, schoolYear, kyBaoCao}` | Theo ma trận RBAC mục 3 | Không | `ACCESS_DENIED` nếu sai quyền | Đọc batch 1 lần, tự động lọc theo `donViIds`/`lienDoiIds` ở backend. |
| 3 | `apiSaveRecord(tableName, payload, saveMode)` | `tableName`, `payload`, `'DRAFT'\|'SUBMITTED'` | Theo ma trận RBAC + scope | **Có** | `CREATE` / `UPDATE` / `ACCESS_DENIED` | Kiểm tra trường bắt buộc, chống trùng (`dbCheckDuplicate_`), chặn sửa `LOCKED`, tăng `version`. |
| 4 | `apiTransitionWorkflow(tableName, recordId, targetStatus, note)` | `tableName`, `recordId`, `targetStatus`, `note` | `SCHOOL_ADMIN` (gửi), `DISTRICT_ADMIN` (duyệt phạm vi), `CITY_ADMIN`/`SUPER_ADMIN` | **Có** | `SUBMIT` / `REQUEST_REVISION` / `APPROVE` / `LOCK` | Thực thi máy trạng thái 06 bước; bắt buộc `note >= 5` ký tự khi `NEED_REVISION`. |
| 5 | `apiUnlockRecord(tableName, recordId, reason)` | `tableName`, `recordId`, `reason` | `SUPER_ADMIN`, `CITY_ADMIN` | **Có** | `UNLOCK` | Chỉ mở khóa bản ghi `LOCKED` về `APPROVED`, bắt buộc `reason >= 10` ký tự. |
| 6 | `apiRunScoring(options, persistSnapshot)` | `{phamVi, donViId, lienDoiId, kyDanhGia, mode}`, `boolean` | Xem thử: mọi cấp theo scope; Lưu khóa `OFFICIAL_LOCKED`: `SUPER_ADMIN`, `CITY_ADMIN` | Khi `persistSnapshot=true` | `SCORE_DRY_RUN` / `SCORE_LOCK` | Gọi `ScoringEngine.gs` tính 08 chỉ số (1.1–8.3), lưu snapshot vào `CHAM_DIEM`. |
| 7 | `apiConfirmCriterionNA(code, confirmed, reason)` | `code` (`1.1`–`8.3`), `boolean`, `reason` | `SUPER_ADMIN`, `CITY_ADMIN` | **Có** | `CONFIG_UPDATE` | Lưu xác nhận "Không có đối tượng áp dụng" (N/A) vào `CONFIG.NA_CONFIRMATIONS_JSON`. |
| 8 | `apiGenerateReport(params)` | `{loaiBaoCao, phamVi, donViId, lienDoiId, tieuDe, phanBThuyetMinh, nguonDuThao}` | Theo scope | **Có** | `CREATE` | Tạo báo cáo gồm Phần A tự động + Phần B thuyết minh, đánh dấu `coThieuDuLieu`. |
| 9 | `apiExportReport(baoCaoId, format)` | `baoCaoId`, `'XLSX'\|'PDF'\|'DOC'` | Theo scope sở hữu báo cáo | Không | `EXPORT` | Xuất Google Docs / PDF / Excel vào thư mục Drive `EXPORT_FOLDER_ID`. |
| 10 | `apiManageUser(payload)` *(đề xuất GĐ 2)* | `{userId?, email, fullName, roles, donViIds, lienDoiIds, active}` | `SUPER_ADMIN`, `CITY_ADMIN` | **Có** | `CREATE` / `UPDATE` | Thêm/cập nhật tài khoản đa vai trò; không cho `CITY_ADMIN` tự nâng lên `SUPER_ADMIN`. |
| 11 | `apiCreateBackup(label)` | `label` | `SUPER_ADMIN`, `CITY_ADMIN` | Không | `BACKUP` | Sao chép toàn bộ Spreadsheet sang `BACKUP_FOLDER_ID`. |
| 12 | `apiListBackups()` | *(không)* | `SUPER_ADMIN`, `CITY_ADMIN` | Không | Không | Liệt kê các bản sao lưu kèm dung lượng & thời điểm. |
| 13 | `apiRestoreBackup(backupFileId, confirmText)` | `backupFileId`, `'PHUC_HOI_DU_LIEU'` | **Chỉ `SUPER_ADMIN`** | **Có** | `RESTORE` | Tự sao lưu `PreRestore` trước khi phục hồi toàn bộ 18 sheet. |
| 14 | `apiGetAuditLogs(filters)` *(qua `apiListRecords('AUDIT_LOG')`)* | `{action, tableName, userEmail}` | `SUPER_ADMIN`, `CITY_ADMIN`, `AUDITOR` | Không | Không | Chỉ đọc, tuyệt đối không có API sửa/xóa `AUDIT_LOG`. |
| 15 | `apiRunTestSuite()` | *(không)* | `SUPER_ADMIN`, `CITY_ADMIN` | Không | `RUN_TESTS` | Chạy bộ 13 bài kiểm thử tự động trong `TestSuite.gs`. |

---

## 3. Ma trận quyền truy cập (RBAC Matrix)

**Ký hiệu:**
- `ALL` = Toàn thành phố · `SC` = Trong phạm vi `donViIds` (xã/phường) · `LD` = Trong phạm vi `lienDoiIds` (Liên đội)
- `R` = Xem · `C` = Tạo · `U` = Sửa (khi chưa `LOCKED`) · `SUB` = Gửi duyệt · `REV` = Kiểm tra/Yêu cầu bổ sung · `APP` = Xác nhận · `LCK` = Khóa/Mở khóa · `CMT` = Nhận xét kiểm tra · `—` = Từ chối ở backend

### 3.1. Ma trận theo 18 bảng dữ liệu

| Bảng dữ liệu | `SUPER_ADMIN` | `CITY_ADMIN` | `DISTRICT_ADMIN` | `SCHOOL_ADMIN` | `AUDITOR` |
| --- | --- | --- | --- | --- | --- |
| `CONFIG` | R/C/U (ALL) | R/U (ALL, trừ cấu hình hệ thống lõi) | R | R | R |
| `USERS` | R/C/U (ALL) | R/C/U (không cấp `SUPER_ADMIN`) | — *(chỉ tự xem hồ sơ mình)* | — *(chỉ tự xem hồ sơ mình)* | — |
| `DON_VI` | R/C/U (ALL) | R/C/U (ALL) | R (SC) | R (LD) | R (ALL) |
| `LIEN_DOI` | R/C/U (ALL) | R/C/U (ALL) | R (SC) | R (LD) | R (ALL) |
| `SAN_CHOI_TW` | R/C/U (ALL) | R/C/U (ALL) | R (ALL) | R (ALL) | R (ALL) |
| `TO_CHUC_DOI` | ALL + LCK | ALL + LCK | R/C/U/REV/APP (SC) | R/C/U/SUB (LD) | R + CMT (ALL) |
| `HOAT_DONG` | ALL + LCK | ALL + LCK | R/C/U/REV/APP (SC) | R/C/U/SUB (LD) | R + CMT (ALL) |
| `THAM_GIA` | ALL + LCK | ALL + LCK | R/C/U/REV/APP (SC) | R/C/U/SUB (LD) | R + CMT (ALL) |
| `THAM_GIA_SAN_CHOI` | ALL + LCK | ALL + LCK | R/C/U/REV/APP (SC) | R/C/U/SUB (LD) | R + CMT (ALL) |
| `REN_LUYEN` | ALL + LCK | ALL + LCK | R/C/U/REV/APP (SC) | R/C/U/SUB (LD) | R + CMT (ALL) |
| `HO_TRO` | ALL + LCK | ALL + LCK | R/C/U/REV/APP (SC) | R/C/U/SUB (LD) | R + CMT (ALL) |
| `QUYEN_TRE_EM` | ALL + LCK | ALL + LCK | R/C/U/REV/APP (SC) | R/C/U/SUB (LD) | R + CMT (ALL) |
| `BAO_VE_TRE_EM` | ALL + LCK | ALL + LCK | R/C/U/REV/APP (SC) | R/C/U/SUB (LD) | R + CMT (ALL) |
| `KIEM_TRA` | ALL + LCK | ALL + LCK | R/C/U/REV (SC) | R + phản hồi khắc phục (LD) | R/C + CMT (ALL) |
| `DOI_MOI` | ALL + LCK | ALL + LCK | R/C/U/REV/APP (SC) | R/C/U/SUB (LD) | R + CMT (ALL) |
| `BAO_CAO` | ALL + LCK | ALL + LCK | R/C/U/SUB/REV (SC) | R/C/U/SUB (LD) | R + CMT (ALL) |
| `CHAM_DIEM` | R/C (ALL + Lock) | R/C (ALL + Lock) | R (SC, tính thử) | R (LD, tính thử) | R (ALL) |
| `AUDIT_LOG` | R (ALL) | R (ALL) | — | — | R (ALL) |

> **Quy tắc đa vai trò (Multi-Role):** Một tài khoản có thể giữ đồng thời nhiều vai trò (ví dụ `DISTRICT_ADMIN` của 2 xã/phường + `AUDITOR`). Backend áp dụng phép **hợp quyền (union)** nhưng **chỉ trong đúng phạm vi** tương ứng của từng vai trò; riêng `AUDITOR` đơn lẻ tuyệt đối không bao giờ được phép sửa dữ liệu gốc.

### 3.2. Ma trận quyền đối với thao tác đặc biệt

| Thao tác đặc biệt | `SUPER_ADMIN` | `CITY_ADMIN` | `DISTRICT_ADMIN` | `SCHOOL_ADMIN` | `AUDITOR` |
| --- | :---: | :---: | :---: | :---: | :---: |
| Xác nhận tiêu chí N/A | Có | Có | Không | Không | Không |
| Khóa số liệu (`LOCKED`) | Có | Có | Không | Không | Không |
| Mở khóa số liệu (bắt buộc lý do ≥ 10 ký tự) | Có | Có | Không | Không | Không |
| Khóa kết quả chấm điểm (`OFFICIAL_LOCKED`) | Có | Có | Không | Không | Không |
| Xuất báo cáo Excel / PDF / Google Docs | ALL | ALL | SC | LD | ALL (chỉ đọc) |
| Sao lưu dữ liệu lên Drive | Có | Có | Không | Không | Không |
| Phục hồi dữ liệu từ Backup | **Có** | Không | Không | Không | Không |
| Chạy `runAllTests()` | Có | Có | Không | Không | Không |
| Xóa cứng dữ liệu gốc / Sửa `AUDIT_LOG` | **Không** | **Không** | **Không** | **Không** | **Không** |
