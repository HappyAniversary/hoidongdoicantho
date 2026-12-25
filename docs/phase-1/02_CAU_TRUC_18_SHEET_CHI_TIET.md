# GIAI ĐOẠN 1 — CẤU TRÚC CHI TIẾT 18 SHEET GOOGLE SHEETS

Tất cả tên bảng và tên cột dưới đây **khớp 100% từng ký tự** với `SHEET_SCHEMAS` trong `/apps-script/Config.gs`.

---

## Quy ước nhóm cột quy trình & kiểm toán dùng chung (`WORKFLOW_AUDIT_BLOCK` — 15 cột)

Các bảng nghiệp vụ có quy trình duyệt 06 trạng thái (`TO_CHUC_DOI`, `HOAT_DONG`, `THAM_GIA`, `THAM_GIA_SAN_CHOI`, `REN_LUYEN`, `HO_TRO`, `QUYEN_TRE_EM`, `BAO_VE_TRE_EM`, `KIEM_TRA`, `DOI_MOI`, `BAO_CAO`) đều gắn bộ 15 cột chuẩn ở cuối bảng:

| Tên cột | Kiểu dữ liệu | Bắt buộc | Null | Kiểm tra / Miền giá trị | Mô tả |
| --- | --- | :---: | :---: | --- | --- |
| `status` | ENUM | Có | Không | `DRAFT\|SUBMITTED\|UNDER_REVIEW\|NEED_REVISION\|APPROVED\|LOCKED` | Trạng thái quy trình báo cáo |
| `recordStatus` | ENUM | Có | Không | `ACTIVE\|INACTIVE\|MERGED\|ARCHIVED` | Trạng thái vòng đời bản ghi |
| `createdBy` | STRING | Có | Không | Email Google | Người tạo bản ghi |
| `createdAt` | ISO_DATETIME | Có | Không | ISO-8601 UTC | Thời điểm tạo |
| `updatedBy` | STRING | Có | Không | Email Google | Người sửa gần nhất |
| `updatedAt` | ISO_DATETIME | Có | Không | ISO-8601 UTC | Thời điểm sửa gần nhất |
| `submittedAt` | ISO_DATETIME | Không | Có | ISO-8601 UTC | Thời điểm gửi duyệt |
| `reviewedBy` | STRING | Không | Có | Email Google | Người kiểm tra |
| `reviewNote` | TEXT | Không | Có | Bắt buộc ≥ 5 ký tự khi `NEED_REVISION` | Nội dung nhận xét / yêu cầu bổ sung |
| `approvedBy` | STRING | Không | Có | Email Google | Người xác nhận |
| `approvedAt` | ISO_DATETIME | Không | Có | ISO-8601 UTC | Thời điểm xác nhận |
| `lockedBy` | STRING | Không | Có | Email Google | Người khóa số liệu |
| `lockedAt` | ISO_DATETIME | Không | Có | ISO-8601 UTC | Thời điểm khóa |
| `unlockReason` | TEXT | Không | Có | Bắt buộc ≥ 10 ký tự khi `UNLOCK` | Lý do mở khóa gần nhất |
| `version` | INTEGER | Có | Không | `>= 1`, tăng +1 mỗi lần ghi | Kiểm soát phiên bản bản ghi |

---

## 1. Bảng `CONFIG` (8 cột)
- **Khóa chính (PK):** `configId` (tiền tố `CFG-`)
- **Chống trùng:** Không trùng cặp `(group + key)`
- **Trạng thái:** Không dùng `status` 6 bước; cờ `isOfficial` phân biệt cấu hình đã chốt vs `CHỜ XÁC NHẬN`

| Cột | Kiểu | PK/FK | Bắt buộc | Validation & Mô tả |
| --- | --- | --- | :---: | --- |
| `configId` | STRING | PK | Có | Mã duy nhất |
| `group` | ENUM | — | Có | `SYSTEM\|SCHOOL_YEAR\|CRITERIA\|REPORT\|SECURITY\|PENDING` |
| `key` | STRING | UK (với `group`) | Có | Tên khóa cấu hình |
| `value` | TEXT/JSON | — | Có | Giá trị tham số hoặc chuỗi JSON hợp lệ |
| `description` | TEXT | — | Có | Giải thích ý nghĩa cấu hình |
| `isOfficial` | BOOLEAN | — | Có | `true` = đã chốt chính thức; `false` = chờ xác nhận |
| `updatedBy` | STRING | — | Có | Email Google cập nhật cuối |
| `updatedAt` | ISO_DATETIME | — | Có | Thời điểm cập nhật |

## 2. Bảng `USERS` (12 cột)
- **Khóa chính (PK):** `userId` (`USR-`)
- **Chống trùng:** Unique `LOWER(email)`

| Cột | Kiểu | PK/FK | Bắt buộc | Validation & Mô tả |
| --- | --- | --- | :---: | --- |
| `userId` | STRING | PK | Có | Mã người dùng bất biến |
| `email` | STRING | UK | Có | Email Google hợp lệ (viết thường) |
| `fullName` | STRING | — | Có | Họ tên cán bộ / GV TPT |
| `position` | STRING | — | Có | Chức vụ công tác |
| `phone` | STRING | — | Không | Số điện thoại liên hệ nội bộ |
| `roles` | JSON_ARRAY | — | Có | Mảng thuộc `{SUPER_ADMIN, CITY_ADMIN, DISTRICT_ADMIN, SCHOOL_ADMIN, AUDITOR}` |
| `donViIds` | JSON_ARRAY | FK→`DON_VI.donViId` | Không | Mảng mã xã/phường được giao |
| `lienDoiIds` | JSON_ARRAY | FK→`LIEN_DOI.lienDoiId` | Không | Mảng mã Liên đội được giao |
| `active` | BOOLEAN | — | Có | `true` / `false` (tạm khóa) |
| `lastLoginAt` | ISO_DATETIME | — | Không | Thời điểm đăng nhập gần nhất |
| `createdAt` | ISO_DATETIME | — | Có | Ngày tạo |
| `updatedAt` | ISO_DATETIME | — | Có | Ngày cập nhật |

## 3. Bảng `DON_VI` (13 cột)
- **Khóa chính (PK):** `donViId` (`DV-`) — **KHÔNG dùng tên đơn vị làm khóa chính**
- **Chống trùng:** Unique `maDonVi`

| Cột | Kiểu | PK/FK | Bắt buộc | Validation & Mô tả |
| --- | --- | --- | :---: | --- |
| `donViId` | STRING | PK | Có | Khóa chính bất biến |
| `maDonVi` | STRING | UK | Có | Mã hành chính đơn vị |
| `tenDonVi` | STRING | — | Có | Tên xã/phường/thành phố |
| `loaiDonVi` | ENUM | — | Có | `THANH_PHO\|PHUONG\|XA` |
| `parentId` | STRING | FK→`DON_VI.donViId` | Không | Đơn vị cấp trên trực tiếp |
| `diaChi` | STRING | — | Không | Địa chỉ cơ quan |
| `nguoiPhuTrach` | STRING | — | Không | Cán bộ phụ trách |
| `emailLienHe` | STRING | — | Không | Email liên hệ |
| `soLienDoiKeHoach` | INTEGER | — | Có | `>= 0` (mẫu số tiêu chí `1.1`) |
| `sapNhapTuId` | STRING | FK→`DON_VI.donViId` | Không | Mã đơn vị cũ trước khi sáp nhập |
| `ngayHieuLuc` | DATE | — | Có | `YYYY-MM-DD` |
| `recordStatus` | ENUM | — | Có | `ACTIVE\|INACTIVE\|MERGED\|ARCHIVED` |
| `ghiChu` | TEXT | — | Không | Ghi chú lịch sử thay đổi |

## 4. Bảng `LIEN_DOI` (21 cột)
- **Khóa chính (PK):** `lienDoiId` (`LD-`)
- **Chống trùng:** Unique `maLienDoi`

| Cột | Kiểu | PK/FK | Bắt buộc | Validation & Mô tả |
| --- | --- | --- | :---: | --- |
| `lienDoiId` | STRING | PK | Có | Khóa chính bất biến |
| `maLienDoi` | STRING | UK | Có | Mã định danh Liên đội |
| `donViId` | STRING | FK→`DON_VI.donViId` | Có | Xã/phường quản lý trực tiếp |
| `tenLienDoi` | STRING | — | Có | Tên Liên đội |
| `tenTruong` | STRING | — | Có | Tên trường học |
| `capHoc` | ENUM | — | Có | `TIEU_HOC\|THCS\|LIEN_CAP` |
| `hieuTruong` | STRING | — | Có | Họ tên Hiệu trưởng |
| `giaoVienTPT` | STRING | — | Có | Họ tên GV Tổng phụ trách Đội |
| `emailTPT` | STRING | — | Có | Email Google GV TPT |
| `tongSoHocSinh` | INTEGER | — | Có | `>= 0` |
| `tongSoThieuNhi` | INTEGER | — | Có | `>= 0` (mẫu số dùng chung các tiêu chí 1.2, 2.1, 2.2, 3.3, 4.3) |
| `tongSoDoiVien` | INTEGER | — | Có | `>= 0` |
| `tongSoSaoNhiDong` | INTEGER | — | Có | `>= 0` |
| `soChiDoi` | INTEGER | — | Có | `>= 0` |
| `soLopNhiDong` | INTEGER | — | Có | `>= 0` |
| `coChiBoDang` | BOOLEAN | — | Có | `true\|false` |
| `datChuanLienDoi` | BOOLEAN | — | Có | `true\|false` |
| `sapNhapTuLienDoiId` | STRING | FK→`LIEN_DOI.lienDoiId` | Không | Theo dõi lịch sử sáp nhập trường/Liên đội |
| `recordStatus` | ENUM | — | Có | `ACTIVE\|INACTIVE\|MERGED\|ARCHIVED` |
| `createdAt` | ISO_DATETIME | — | Có | Thời điểm tạo |
| `updatedAt` | ISO_DATETIME | — | Có | Thời điểm cập nhật |

## 5. Bảng `TO_CHUC_DOI` (31 cột = 16 nghiệp vụ + 15 workflow/audit)
- **PK:** `toChucId` (`TC-`) · **Chống trùng:** Unique `(lienDoiId + schoolYear + kyBaoCao)` (khi `recordStatus != ARCHIVED`)

| Cột nghiệp vụ | Kiểu | PK/FK | Bắt buộc | Validation & Tiêu chí liên quan |
| --- | --- | --- | :---: | --- |
| `toChucId` | STRING | PK | Có | Khóa chính |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Có | Liên đội báo cáo |
| `donViId` | STRING | FK→`DON_VI` | Có | Khớp với `LIEN_DOI.donViId` |
| `schoolYear` | STRING | UK phần | Có | `YYYY-YYYY` |
| `kyBaoCao` | ENUM | UK phần | Có | `DAU_NAM\|HK1\|HK2\|CA_NAM` |
| `soChiDoi` | INTEGER | — | Có | `>= soChiDoiManh` (mẫu số `6.1`) |
| `soChiDoiManh` | INTEGER | — | Có | `0..soChiDoi` (tử số `6.1`) |
| `soLopNhiDong` | INTEGER | — | Có | `>= 0` |
| `soDoiVien` | INTEGER | — | Có | `>= 0` (tử số `1.2`) |
| `soNhiDong` | INTEGER | — | Có | `>= 0` (tử số `1.2`) |
| `soDoiVienMoiKetNap` | INTEGER | — | Có | `>= 0` |
| `coGVTPTChuyenTrach` | BOOLEAN | — | Có | `true\|false` |
| `gvtptDatChuanTrinhDo` | BOOLEAN | — | Có | `true\|false` (tử số `1.3`) |
| `coPhongDoi` | BOOLEAN | — | Có | `true\|false` |
| `coCoDoiTrongDoiDayDu` | BOOLEAN | — | Có | `true\|false` |
| `ghiChu` | TEXT | — | Không | Ghi chú đối chiếu |
| *(+ 15 cột `WORKFLOW_AUDIT_BLOCK`)* | — | — | — | Xem quy ước đầu tài liệu |

## 6. Bảng `HOAT_DONG` (29 cột = 14 nghiệp vụ + 15 workflow/audit)
- **PK:** `hoatDongId` (`HD-`) · **Chống trùng:** Unique `(lienDoiId + LOWER(tenHoatDong) + ngayBatDau)`

| Cột nghiệp vụ | Kiểu | PK/FK | Bắt buộc | Validation & Tiêu chí liên quan |
| --- | --- | --- | :---: | --- |
| `hoatDongId` | STRING | PK | Có | Khóa chính |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Có | Liên đội tổ chức |
| `donViId` | STRING | FK→`DON_VI` | Có | Xã/phường |
| `schoolYear` | STRING | — | Có | `YYYY-YYYY` |
| `kyBaoCao` | ENUM | — | Có | `HK1\|HK2\|CA_NAM` |
| `tenHoatDong` | STRING | UK phần | Có | Không rỗng |
| `nhomHoatDong` | ENUM | — | Có | 6 nhóm hoạt động Đội |
| `capToChuc` | ENUM | — | Có | `LIEN_DOI\|XA_PHUONG\|THANH_PHO\|TRUNG_UONG` |
| `ngayBatDau` | DATE | UK phần | Có | `YYYY-MM-DD` |
| `ngayKetThuc` | DATE | — | Có | `>= ngayBatDau` |
| `soLuotThamGia` | INTEGER | — | Có | `>= 0` |
| `coMinhChung` | BOOLEAN | — | Có | Tử số tiêu chí `6.2` |
| `linkMinhChung` | URL | — | Khi `coMinhChung=true` | Link Drive giới hạn quyền |
| `moTa` | TEXT | — | Không | Tóm tắt nội dung |
| *(+ 15 cột `WORKFLOW_AUDIT_BLOCK`)* | — | — | — | Xem quy ước đầu tài liệu |

## 7. Bảng `THAM_GIA` (27 cột = 12 nghiệp vụ + 15 workflow/audit)
- **PK:** `thamGiaId` (`TG-`) · **Chống trùng:** Unique `(lienDoiId + schoolYear + kyBaoCao)` (khi tổng hợp theo kỳ)

| Cột nghiệp vụ | Kiểu | PK/FK | Bắt buộc | Validation & Tiêu chí liên quan |
| --- | --- | --- | :---: | --- |
| `thamGiaId` | STRING | PK | Có | Khóa chính |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Có | Liên đội |
| `donViId` | STRING | FK→`DON_VI` | Có | Xã/phường |
| `hoatDongId` | STRING | FK→`HOAT_DONG` | Không | Liên kết tùy chọn hoạt động |
| `schoolYear` | STRING | UK phần | Có | `YYYY-YYYY` |
| `kyBaoCao` | ENUM | UK phần | Có | `HK1\|HK2\|CA_NAM` |
| `soThieuNhiThamGiaDinhKy` | INTEGER | — | Có | `0..tongSoThieuNhiLienDoi` (tử số `2.1`) |
| `tongSoThieuNhiLienDoi` | INTEGER | — | Có | `>= 0` (đối chiếu với `LIEN_DOI.tongSoThieuNhi`) |
| `soLuotSinhHoatSao` | INTEGER | — | Có | `>= 0` |
| `soLuotSinhHoatChiDoi` | INTEGER | — | Có | `>= 0` |
| `soThieuNhiThamGiaKyNangSong` | INTEGER | — | Có | `>= 0` |
| `ghiChu` | TEXT | — | Không | Ghi chú |
| *(+ 15 cột `WORKFLOW_AUDIT_BLOCK`)* | — | — | — | — |

## 8. Bảng `SAN_CHOI_TW` (11 cột)
- **PK:** `sanChoiId` (`SC-`) · **Chống trùng:** Unique `(maSanChoi + schoolYear)`

| Cột | Kiểu | PK/FK | Bắt buộc | Validation & Mô tả |
| --- | --- | --- | :---: | --- |
| `sanChoiId` | STRING | PK | Có | Khóa chính |
| `maSanChoi` | STRING | UK phần | Có | Mã sân chơi TW |
| `tenSanChoi` | STRING | — | Có | Tên sân chơi |
| `donViToChuc` | STRING | — | Có | Đơn vị phát động |
| `schoolYear` | STRING | UK phần | Có | `YYYY-YYYY` |
| `nhomTieuChi` | STRING | — | Có | Mặc định `2.2` |
| `moTa` | TEXT | — | Không | Mô tả thể lệ |
| `tuNgay` | DATE | — | Có | `YYYY-MM-DD` |
| `denNgay` | DATE | — | Có | `>= tuNgay` |
| `tinhTrungGiuaCacSanChoi` | BOOLEAN | — | Có | **Luôn = `false`** (không lọc trùng chéo sân chơi) |
| `recordStatus` | ENUM | — | Có | `ACTIVE\|INACTIVE\|MERGED\|ARCHIVED` |

## 9. Bảng `THAM_GIA_SAN_CHOI` (28 cột = 13 nghiệp vụ + 15 workflow/audit)
- **PK:** `thamGiaSCId` (`TSC-`)
- **Chống trùng khi tính điểm 2.2:** `UNIQUE_DEDUP_KEY = sanChoiId + "::" + UPPER(TRIM(maHocSinhAnDanh))` (không gắn `lienDoiId` để chống trùng cả khi học sinh chuyển trường!)
- **Bảo mật trẻ em:** **Tuyệt đối không lưu họ tên, ngày sinh, CCCD thật.**

| Cột nghiệp vụ | Kiểu | PK/FK | Bắt buộc | Validation & Tiêu chí liên quan |
| --- | --- | --- | :---: | --- |
| `thamGiaSCId` | STRING | PK | Có | Khóa chính dòng ghi nhận |
| `sanChoiId` | STRING | FK→`SAN_CHOI_TW` | Có | Phải tồn tại & ACTIVE |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Có | Liên đội hiện tại |
| `donViId` | STRING | FK→`DON_VI` | Có | Xã/phường hiện tại |
| `schoolYear` | STRING | — | Có | `YYYY-YYYY` |
| `maHocSinhAnDanh` | STRING | Dedup Key | Có | Mã ẩn danh/băm không chứa khoảng trắng |
| `vongThi` | STRING | — | Có | Vòng loại/cấp TP/TW (không cộng trùng) |
| `baiDuThiId` | STRING | — | Không | Mã bài dự thi nếu có (không cộng trùng) |
| `soBuoiThamGia` | INTEGER | — | Có | `>= 1` (không cộng trùng giữa các buổi) |
| `ngayThamGia` | DATE | — | Có | `YYYY-MM-DD` |
| `datGiaiCap` | ENUM | — | Không | `KHONG\|XA_PHUONG\|THANH_PHO\|TRUNG_UONG` |
| `laHocSinhChuyenTruong` | BOOLEAN | — | Không | Đánh dấu chuyển trường |
| `tuLienDoiId` | STRING | FK→`LIEN_DOI` | Không | Liên đội cũ khi chuyển trường |
| *(+ 15 cột `WORKFLOW_AUDIT_BLOCK`)* | — | — | — | — |

## 10. Bảng `REN_LUYEN` (29 cột = 14 nghiệp vụ + 15 workflow/audit)
- **PK:** `renLuyenId` (`RL-`) · **Chống trùng:** Unique `(lienDoiId + schoolYear + kyBaoCao)`

| Cột nghiệp vụ | Kiểu | PK/FK | Bắt buộc | Validation & Tiêu chí liên quan |
| --- | --- | --- | :---: | --- |
| `renLuyenId` | STRING | PK | Có | Khóa chính |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Có | Liên đội |
| `donViId` | STRING | FK→`DON_VI` | Có | Xã/phường |
| `schoolYear` | STRING | UK phần | Có | `YYYY-YYYY` |
| `kyBaoCao` | ENUM | UK phần | Có | `HK1\|HK2\|CA_NAM` |
| `tongDoiVienDangKyRLDV` | INTEGER | — | Có | `>= 0` (mẫu số `3.1`) |
| `soDoiVienHoanThanhRLDV` | INTEGER | — | Có | `0..tongDoiVienDangKyRLDV` (tử số `3.1`) |
| `tongNhiDongDangKyDuBi` | INTEGER | — | Có | `>= 0` (mẫu số `3.2`) |
| `soNhiDongHoanThanhDuBi` | INTEGER | — | Có | `0..tongNhiDongDangKyDuBi` (tử số `3.2`) |
| `soChuyenHieuDuocCap` | INTEGER | — | Có | `>= 0` |
| `soChauNgoanBacHoCapLD` | INTEGER | — | Có | `>= 0` (tử số tạm `3.3`) |
| `soChauNgoanBacHoCapTP` | INTEGER | — | Có | `>= 0` |
| `soDoiVienTieuBieu` | INTEGER | — | Có | `>= 0` |
| `ghiChu` | TEXT | — | Không | Ghi chú |
| *(+ 15 cột `WORKFLOW_AUDIT_BLOCK`)* | — | — | — | — |

## 11. Bảng `HO_TRO` (29 cột = 14 nghiệp vụ + 15 workflow/audit)
- **PK:** `hoTroId` (`HT-`) · **Chống trùng:** Unique `(lienDoiId + schoolYear + kyBaoCao)`
- **Bảo mật:** Không lưu danh sách hoàn cảnh gia đình chi tiết của trẻ em.

| Cột nghiệp vụ | Kiểu | PK/FK | Bắt buộc | Validation & Tiêu chí liên quan |
| --- | --- | --- | :---: | --- |
| `hoTroId` | STRING | PK | Có | Khóa chính |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Có | Liên đội |
| `donViId` | STRING | FK→`DON_VI` | Có | Xã/phường |
| `schoolYear` | STRING | UK phần | Có | `YYYY-YYYY` |
| `kyBaoCao` | ENUM | UK phần | Có | `HK1\|HK2\|CA_NAM` |
| `tongThieuNhiKhoKhanCanHoTro` | INTEGER | — | Có | `>= 0` (mẫu số `4.1`) |
| `soThieuNhiDuocHoTro` | INTEGER | — | Có | `0..tongThieuNhiKhoKhanCanHoTro` (tử số `4.1`) |
| `soHocBongTraoTang` | INTEGER | — | Có | `>= 0` |
| `tongGiaTriHoTroVND` | NUMBER | — | Có | `>= 0` |
| `soCongTrinhMangNon` | INTEGER | — | Có | `>= 0` (tử số `4.2`) |
| `soMoHinhGiupBanDenTruong` | INTEGER | — | Có | `>= 0` (tử số `4.2`) |
| `soThieuNhiDuocChamSocSucKhoe` | INTEGER | — | Có | `>= 0` (tử số `4.3`) |
| `daXacNhanKhongCoDoiTuong` | BOOLEAN | — | Không | Đánh dấu nếu mẫu số = 0 |
| `ghiChu` | TEXT | — | Không | Ghi chú |
| *(+ 15 cột `WORKFLOW_AUDIT_BLOCK`)* | — | — | — | — |

## 12. Bảng `QUYEN_TRE_EM` (27 cột = 12 nghiệp vụ + 15 workflow/audit)
- **PK:** `quyenTEId` (`QTE-`) · **Chống trùng:** Unique `(lienDoiId + schoolYear + kyBaoCao)`

| Cột nghiệp vụ | Kiểu | PK/FK | Bắt buộc | Validation & Tiêu chí liên quan |
| --- | --- | --- | :---: | --- |
| `quyenTEId` | STRING | PK | Có | Khóa chính |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Có | Liên đội |
| `donViId` | STRING | FK→`DON_VI` | Có | Xã/phường |
| `schoolYear` | STRING | UK phần | Có | `YYYY-YYYY` |
| `kyBaoCao` | ENUM | UK phần | Có | `HK1\|HK2\|CA_NAM` |
| `soDienDanTreEm` | INTEGER | — | Có | `>= 0` (liên quan `5.1`) |
| `soLuotTreEmThamGiaDienDan` | INTEGER | — | Có | `>= 0` |
| `soKienNghiTiepNhan` | INTEGER | — | Có | `>= 0` (mẫu số `5.2`) |
| `soKienNghiDaGiaiQuyet` | INTEGER | — | Có | `0..soKienNghiTiepNhan` (tử số `5.2`) |
| `coHoiDongTreEmHoacCLBQuyenTE` | BOOLEAN | — | Có | Tử số `5.1` |
| `soHoatDongTuyenTruyenLuatTE` | INTEGER | — | Có | `>= 0` |
| `ghiChu` | TEXT | — | Không | Ghi chú |
| *(+ 15 cột `WORKFLOW_AUDIT_BLOCK`)* | — | — | — | — |

## 13. Bảng `BAO_VE_TRE_EM` (29 cột = 14 nghiệp vụ + 15 workflow/audit)
- **PK:** `baoVeTEId` (`BVTE-`) · **Chống trùng:** Unique `(lienDoiId + schoolYear + kyBaoCao)`
- **Bảo mật:** **Chỉ lưu số liệu tổng hợp; NGHIÊM CẤM lưu danh tính trẻ em hoặc chi tiết vụ việc.**

| Cột nghiệp vụ | Kiểu | PK/FK | Bắt buộc | Validation & Tiêu chí liên quan |
| --- | --- | --- | :---: | --- |
| `baoVeTEId` | STRING | PK | Có | Khóa chính |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Có | Liên đội |
| `donViId` | STRING | FK→`DON_VI` | Có | Xã/phường |
| `schoolYear` | STRING | UK phần | Có | `YYYY-YYYY` |
| `kyBaoCao` | ENUM | UK phần | Có | `HK1\|HK2\|CA_NAM` |
| `soChuyenDePhongChongXamHai` | INTEGER | — | Có | `>= 0` (liên quan `5.3`) |
| `soChuyenDeAnToanMang` | INTEGER | — | Có | `>= 0` (liên quan `5.3`) |
| `soChuyenDePhongChongDuoiNuoc` | INTEGER | — | Có | `>= 0` (liên quan `5.3`) |
| `soThieuNhiDuocTapHuanBaoVe` | INTEGER | — | Có | `>= 0` |
| `coKenhTiepNhanAnToan` | BOOLEAN | — | Có | Điều kiện bắt buộc `5.3` |
| `soVuViecCanCanThiep` | INTEGER | — | Có | `>= 0` (tổng hợp ẩn danh) |
| `soVuViecDaChuyenXuLyDungHan` | INTEGER | — | Có | `0..soVuViecCanCanThiep` |
| `daXacNhanKhongCoVuViec` | BOOLEAN | — | Không | Đánh dấu nếu = 0 |
| `ghiChuBaoMat` | TEXT | — | Không | Ghi chú không chứa PII |
| *(+ 15 cột `WORKFLOW_AUDIT_BLOCK`)* | — | — | — | — |

## 14. Bảng `KIEM_TRA` (28 cột = 13 nghiệp vụ + 15 workflow/audit)
- **PK:** `kiemTraId` (`KT-`) · **Chống trùng:** Unique `(lienDoiId + ngayKiemTra + loaiKiemTra)`

| Cột nghiệp vụ | Kiểu | PK/FK | Bắt buộc | Validation & Tiêu chí liên quan |
| --- | --- | --- | :---: | --- |
| `kiemTraId` | STRING | PK | Có | Khóa chính |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Có | Liên đội được kiểm tra |
| `donViId` | STRING | FK→`DON_VI` | Có | Xã/phường |
| `schoolYear` | STRING | — | Có | `YYYY-YYYY` |
| `loaiKiemTra` | ENUM | UK phần | Có | `DINH_KY\|CHUYEN_DE\|DOT_XUAT\|HO_TRO_TRUC_TIEP` |
| `ngayKiemTra` | DATE | UK phần | Có | `YYYY-MM-DD` |
| `doanKiemTra` | STRING | — | Có | Thành phần đoàn kiểm tra |
| `noiDungKiemTra` | TEXT | — | Có | Nội dung chính |
| `diemDanhGiaKiemTra` | NUMBER | — | Không | `0..100` nếu chấm theo biên bản |
| `hanCheTonTai` | TEXT | — | Không | Tồn tại phát hiện |
| `kienNghiKhacPhuc` | TEXT | — | Không | Hướng khắc phục |
| `daKhacPhuc` | BOOLEAN | — | Có | Tử số tiêu chí `6.3` |
| `ngayHoanThanhKhacPhuc` | DATE | — | Không | `YYYY-MM-DD` |
| *(+ 15 cột `WORKFLOW_AUDIT_BLOCK`)* | — | — | — | — |

## 15. Bảng `DOI_MOI` (26 cột = 11 nghiệp vụ + 15 workflow/audit)
- **PK:** `doiMoiId` (`DM-`) · **Chống trùng:** Unique `(lienDoiId + schoolYear + LOWER(tenMoHinh))`

| Cột nghiệp vụ | Kiểu | PK/FK | Bắt buộc | Validation & Tiêu chí liên quan |
| --- | --- | --- | :---: | --- |
| `doiMoiId` | STRING | PK | Có | Khóa chính |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Có | Liên đội đề xuất |
| `donViId` | STRING | FK→`DON_VI` | Có | Xã/phường |
| `schoolYear` | STRING | UK phần | Có | `YYYY-YYYY` |
| `tenMoHinh` | STRING | UK phần | Có | Không rỗng |
| `linhVuc` | ENUM | — | Có | `CHUYEN_DOI_SO\|PHUONG_PHAP_GIAO_DUC\|MO_HINH_SINH_HOAT\|CHAM_SOC_BAO_VE_TE\|TRUYEN_THONG` (`8.2`) |
| `tinhMoiSangTao` | TEXT | — | Có | Mô tả điểm mới |
| `hieuQuaThucTien` | TEXT | — | Có | Minh chứng kết quả |
| `khaNangNhanRong` | BOOLEAN | — | Có | Tử số tiêu chí `8.3` |
| `daDuocCongNhanCap` | ENUM | — | Có | `CO_SO\|XA_PHUONG\|THANH_PHO\|TRUNG_UONG` |
| `linkMinhChung` | URL | — | Không | Link Google Drive |
| *(+ 15 cột `WORKFLOW_AUDIT_BLOCK`)* | — | — | — | — |

## 16. Bảng `BAO_CAO` (27 cột = 12 nghiệp vụ + 15 workflow/audit)
- **PK:** `baoCaoId` (`BC-`) · **Chống trùng:** Unique `(loaiBaoCao + schoolYear + phamVi + donViId + lienDoiId)` cho cùng kỳ chính thức

| Cột nghiệp vụ | Kiểu | PK/FK | Bắt buộc | Validation & Mô tả |
| --- | --- | --- | :---: | --- |
| `baoCaoId` | STRING | PK | Có | Khóa chính |
| `loaiBaoCao` | ENUM | UK phần | Có | 9 loại báo cáo chuẩn (`DAU_NAM`, `GIUA_NAM`, `SO_KET_HK1`, `TONG_KET_NAM`, `CHUYEN_DE`, `TONG_HOP_XA_PHUONG`, `TONG_HOP_THANH_PHO`, `BANG_DIEM_8_CHI_SO`, `THONG_KE_THI_DUA`) |
| `tieuDe` | STRING | — | Có | Tiêu đề hành chính |
| `schoolYear` | STRING | UK phần | Có | `YYYY-YYYY` |
| `donViId` | STRING | FK→`DON_VI` | Không | Để trống khi `THANH_PHO` |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Không | Chỉ dùng khi `LIEN_DOI` |
| `phamVi` | ENUM | UK phần | Có | `LIEN_DOI\|XA_PHUONG\|THANH_PHO` |
| `phanASoLieuJson` | JSON | — | Có | Snapshot số liệu tự động |
| `phanBThuyetMinh` | TEXT | — | Không | Thuyết minh do người dùng nhập / AI dự thảo |
| `nguonDuThao` | ENUM | — | Có | `USER\|AI_ASSISTED` |
| `coThieuDuLieu` | BOOLEAN | — | Có | Đánh dấu "Chưa cập nhật" / "Chưa đủ căn cứ" |
| `ghiChuThieuDuLieu` | TEXT | — | Không | Danh sách đơn vị/tiêu chí thiếu |
| *(+ 15 cột `WORKFLOW_AUDIT_BLOCK`)* | — | — | — | — |

## 17. Bảng `CHAM_DIEM` (19 cột — Append-only lịch sử chấm điểm)
- **PK:** `chamDiemId` (`CD-`) · Mỗi lần lưu tính thử hoặc khóa đều tạo dòng mới để truy vết.

| Cột | Kiểu | PK/FK | Bắt buộc | Mô tả |
| --- | --- | --- | :---: | --- |
| `chamDiemId` | STRING | PK | Có | Khóa chính phiên chấm |
| `schoolYear` | STRING | — | Có | Năm học |
| `kyDanhGia` | STRING | — | Có | `SO_KET_HK1` / `TONG_KET_NAM`... |
| `phamVi` | ENUM | — | Có | `THANH_PHO\|XA_PHUONG\|LIEN_DOI` |
| `donViId` | STRING | FK→`DON_VI` | Không | Phạm vi xã/phường nếu có |
| `lienDoiId` | STRING | FK→`LIEN_DOI` | Không | Phạm vi Liên đội nếu có |
| `mode` | ENUM | — | Có | `DRY_RUN\|OFFICIAL_LOCKED` |
| `totalAchievedPoints` | NUMBER | — | Có | `0..totalApplicableMaxPoints` |
| `totalApplicableMaxPoints` | NUMBER | — | Có | `0..100` (đã trừ N/A xác nhận) |
| `totalDefinedMaxPoints` | NUMBER | — | Có | Luôn = `100` |
| `finalScore100` | NUMBER | — | Có | `(đạt/áp dụng)*100`, làm tròn 1 số lẻ |
| `indicatorsJson` | JSON | — | Có | Chi tiết 08 chỉ số & 22 tiêu chí |
| `excludedCriteriaCount` | INTEGER | — | Có | Số tiêu chí `NA_CONFIRMED` |
| `noDataCriteriaCount` | INTEGER | — | Có | Số tiêu chí `NO_DATA` / `NA_PENDING_CONFIRMATION` |
| `pendingConfirmationCount` | INTEGER | — | Có | Số tiêu chí chờ văn bản nguồn |
| `formulaVersion` | STRING | — | Có | Phiên bản công thức (`2026.1-SCHEMA-CONFIGURABLE`) |
| `calculatedBy` | STRING | — | Có | Email Google |
| `calculatedAt` | ISO_DATETIME | — | Có | Thời điểm chấm |
| `note` | TEXT | — | Không | Ghi chú phiên chấm |

## 18. Bảng `AUDIT_LOG` (12 cột — Chỉ ghi nối thêm, không sửa/xóa)
- **PK:** `logId` (`LOG-`)

| Cột | Kiểu | PK/FK | Bắt buộc | Mô tả |
| --- | --- | --- | :---: | --- |
| `logId` | STRING | PK | Có | Khóa chính |
| `timestamp` | ISO_DATETIME | — | Có | Thời điểm thao tác |
| `userId` | STRING | FK→`USERS` | Có | Mã người dùng (`UNKNOWN` nếu chưa cấp quyền) |
| `userEmail` | STRING | — | Có | Email Google thực tế từ `Session` |
| `userRole` | STRING | — | Có | Vai trò tại thời điểm thực thi |
| `action` | ENUM | — | Có | `CREATE\|UPDATE\|DELETE\|SUBMIT\|REVIEW\|REQUEST_REVISION\|APPROVE\|LOCK\|UNLOCK\|SCORE_DRY_RUN\|SCORE_LOCK\|EXPORT\|BACKUP\|RESTORE\|ACCESS_DENIED\|CONFIG_UPDATE\|RUN_TESTS` |
| `tableName` | STRING | — | Có | Bảng bị tác động |
| `recordId` | STRING | — | Có | Khóa chính bản ghi bị tác động |
| `summary` | TEXT | — | Có | Tóm tắt thao tác |
| `oldValueJson` | JSON | — | Không | Ảnh chụp dữ liệu trước thay đổi |
| `newValueJson` | JSON | — | Không | Ảnh chụp dữ liệu sau thay đổi |
| `reason` | TEXT | — | Không | Bắt buộc với `UNLOCK`, `REQUEST_REVISION`, `NA_CONFIRM` |
