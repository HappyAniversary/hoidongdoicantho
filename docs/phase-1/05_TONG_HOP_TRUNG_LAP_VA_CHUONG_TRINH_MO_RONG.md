# GIAI ĐOẠN 1 — THIẾT KẾ CHỐNG TRÙNG TỔNG HỢP 3 CẤP & MỞ RỘNG ĐA NĂM HỌC

## 1. Cơ chế chống trùng khi tổng hợp Liên đội → Xã/Phường → Thành phố

Mục tiêu cốt lõi: **Dữ liệu nhập một lần tại Liên đội, tổng hợp tự động lên xã/phường và toàn thành phố mà tuyệt đối không bị cộng trùng.**

### 1.1. Quy tắc 5 lớp chống trùng

1. **Lớp khóa chính bất biến:**
   - Sử dụng `donViId` (`DV-...`), `lienDoiId` (`LD-...`) thay vì tên đơn vị hành chính hay tên trường.
   - Đổi tên trường/sáp nhập xã không làm tạo bản ghi mồ côi hoặc đếm gấp đôi.
2. **Lớp khóa nghiệp vụ duy nhất (Composite Unique Key):**
   - `TO_CHUC_DOI`, `THAM_GIA`, `REN_LUYEN`, `HO_TRO`, `QUYEN_TRE_EM`, `BAO_VE_TRE_EM`: duy nhất theo `(lienDoiId + schoolYear + kyBaoCao)`.
   - `HOAT_DONG`: duy nhất theo `(lienDoiId + LOWER(tenHoatDong) + ngayBatDau)`.
   - `KIEM_TRA`: duy nhất theo `(lienDoiId + ngayKiemTra + loaiKiemTra)`.
   - `DOI_MOI`: duy nhất theo `(lienDoiId + schoolYear + LOWER(tenMoHinh))`.
   - `SAN_CHOI_TW`: duy nhất theo `(maSanChoi + schoolYear)`.
   - `BAO_CAO`: duy nhất theo `(loaiBaoCao + schoolYear + phamVi + donViId + lienDoiId)`.
3. **Lớp tổng hợp động (Zero Rollup Redundancy):**
   - **KHÔNG** lưu dòng tổng xã/phường hay dòng tổng TP lẫn vào bảng dữ liệu gốc của Liên đội.
   - Báo cáo xã/phường = `AGGREGATE(WHERE donViId = X AND recordStatus = 'ACTIVE' AND status IN allowedStatuses)`.
   - Báo cáo TP = `AGGREGATE(WHERE donViId IN activeWards AND recordStatus = 'ACTIVE' AND status IN allowedStatuses)`.
   - **Luôn tính `Σ(tử số) ÷ Σ(mẫu số)`**, tuyệt đối không lấy `AVG(điểm các Liên đội)`.
4. **Lớp chống trùng chuyên biệt cho tiêu chí 2.2 (`THAM_GIA_SAN_CHOI`):**
   - Khóa lọc trùng: `dedupKey = sanChoiId + "::" + UPPER(TRIM(maHocSinhAnDanh))`.
   - 01 học sinh nộp 3 bài dự thi, qua 4 vòng thi, dự 5 buổi trong cùng `SC-01` → **chỉ tính 01 lượt**.
   - Cùng học sinh đó tham gia thêm `SC-02` → **được tính thêm 01 lượt (tổng 02 lượt)** vì không lọc trùng chéo giữa các sân chơi khác nhau.
   - Học sinh chuyển từ `LD-001` sang `LD-003` trong năm học vẫn giữ cùng `maHocSinhAnDanh` → trong cùng `SC-01` **chỉ tính 01 lượt toàn TP**.
5. **Lớp xử lý sáp nhập đơn vị hành chính & trường học:**
   - Đơn vị cũ trước sáp nhập được đặt `recordStatus = 'MERGED'`, `soLienDoiKeHoach = 0`.
   - Đơn vị mới nhận dữ liệu kế thừa có `sapNhapTuId = <donViId_cũ>` và `ngayHieuLuc`.
   - Mọi truy vấn chấm điểm và báo cáo bắt buộc lọc đồng thời `DON_VI.recordStatus = 'ACTIVE'` và `LIEN_DOI.recordStatus = 'ACTIVE'`.

---

## 2. Khả năng mở rộng cho các năm học tiếp theo (2027–2028, 2028–2029...)

- Mọi bảng nghiệp vụ, báo cáo và lịch sử chấm điểm đều có cột `schoolYear` (`YYYY-YYYY`).
- Đổi năm học mới chỉ cần cập nhật `CONFIG.CURRENT_SCHOOL_YEAR`, sao chép cấu hình `CRITERIA_WEIGHTS_JSON` phiên bản mới (giữ nguyên `formulaVersion` cũ cho các bản `CHAM_DIEM` đã khóa của năm học trước).
- Không cần tạo Spreadsheet mới hàng năm khi dữ liệu dưới ~50.000 dòng/sheet; khi vượt ngưỡng, tạo bản lưu trữ năm học cũ vào thư mục Drive Archive và chạy `setupSystem()` trên Spreadsheet năm học mới.

---

## 3. Danh mục nghiệm thu Giai đoạn 1

- [x] Kiến trúc 4 lớp Google Apps Script V8 + Google Sheets + Google Drive.
- [x] Sơ đồ quan hệ dữ liệu (ERD) đầy đủ 18 bảng.
- [x] Cấu trúc chi tiết từng cột cho 18 sheet khớp 100% `Config.gs`.
- [x] Danh sách 15 API backend kèm hợp đồng đầu vào/đầu ra và kiểm soát khóa.
- [x] Ma trận phân quyền RBAC 5 vai trò × 18 bảng + thao tác đặc biệt.
- [x] Kiểm toán công thức 08 chỉ số (`1.1–8.3`) và đồng bộ sửa 3 sai lệch kỹ thuật.
- [x] Đánh dấu minh bạch danh sách nội dung chờ Hội đồng Đội TP Cần Thơ xác nhận trước khi chốt chính thức ở Giai đoạn 2–4.
