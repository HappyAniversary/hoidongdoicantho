# GIAI ĐOẠN 1 — KIỂM TRA CÔNG THỨC 08 CHỈ SỐ (1.1 – 8.3)

Tài liệu này thực hiện **kiểm toán toàn diện** cấu trúc điểm, tử số, mẫu số, điều kiện biên và độ khớp giữa yêu cầu nghiệp vụ với mã nguồn `Config.gs` / `ScoringEngine.gs` / `src/services/scoringEngine.ts`.

---

## 1. Kiểm tra tổng điểm 08 chỉ số chính thức

| Mã chỉ số | Tên chỉ số (nguyên văn theo đề bài) | Điểm tối đa chính thức | Tổng điểm tạm phân bổ các tiêu chí con | Trạng thái khớp |
| :---: | --- | :---: | :---: | :---: |
| 1 | Mức độ bao phủ tổ chức Đội | **20** | 7 + 7 + 6 = 20 | Khớp tổng 20 *(chi tiết chờ bản gốc)* |
| 2 | Mức độ tham gia của thiếu nhi | **10** | 5 + 5 = 10 | Khớp tổng 10 *(chi tiết chờ bản gốc)* |
| 3 | Kết quả giáo dục, rèn luyện của đội viên, thiếu nhi | **15** | 6 + 5 + 4 = 15 | Khớp tổng 15 *(chi tiết chờ bản gốc)* |
| 4 | Chăm sóc, hỗ trợ thiếu nhi | **15** | 7 + 4 + 4 = 15 | Khớp tổng 15 *(chi tiết chờ bản gốc)* |
| 5 | Thực hiện quyền tham gia và bảo vệ trẻ em | **10** | 4 + 3 + 3 = 10 | Khớp tổng 10 *(chi tiết chờ bản gốc)* |
| 6 | Chất lượng hoạt động của cơ sở Đội | **15** | 5 + 5 + 5 = 15 | Khớp tổng 15 *(chi tiết chờ bản gốc)* |
| 7 | Chất lượng thông tin, dữ liệu công tác Đội | **10** | 5 + 5 = 10 | Khớp tổng 10 *(chi tiết chờ bản gốc)* |
| 8 | Đổi mới và hiệu quả nổi bật | **5** | 2 + 1.5 + 1.5 = 5 | Khớp tổng 5 *(chi tiết chờ bản gốc)* |
| **TỔNG** | **08 chỉ số — 22 tiêu chí (1.1 đến 8.3)** | **100** | **100.0** | **ĐẠT** |

---

## 2. Kiểm tra nguyên tắc chấm điểm bắt buộc

| STT | Nguyên tắc bắt buộc | Cách cài đặt trong `ScoringEngine` | Kết quả kiểm tra |
| :---: | --- | --- | :---: |
| 1 | Tính tỷ lệ trên **tổng số đối tượng toàn phạm vi**, không trung bình cộng điểm Liên đội | Cộng `Σ(tử số)` toàn phạm vi ÷ `Σ(mẫu số)` toàn phạm vi | ĐẠT |
| 2 | Tiêu chí **2.2**: Tổng lượt sân chơi TW ÷ Tổng thiếu nhi thuộc các Liên đội; lọc trùng **1 trẻ = 1 lượt trong CÙNG sân chơi**; **KHÔNG lọc trùng giữa các sân chơi khác nhau** | `key = sanChoiId + '::' + UPPER(TRIM(maHocSinhAnDanh))` (không đưa `vongThi`, `baiDuThiId`, `soBuoiThamGia` hay `lienDoiId` vào khóa) | ĐẠT |
| 3 | Không có dữ liệu ≠ không thực hiện | Khi `!hasRecords` → trả `dataStatus = 'NO_DATA'`, `numerator = null`, `denominator = null`, ghi chú *"Chưa cập nhật (không đồng nghĩa với không thực hiện)"* | ĐẠT |
| 4 | Mẫu số = 0 không gây lỗi chia 0 (`NaN`/`Infinity`) | Khi `denominator <= 0` → `NA_PENDING_CONFIRMATION`, điểm = `0`, chờ TP xác nhận N/A | ĐẠT |
| 5 | N/A phải được Hội đồng Đội TP xác nhận; điểm loại trừ **không tự chuyển** sang tiêu chí khác | `applicableMaxPoints` chỉ cộng các tiêu chí `!= NA_CONFIRMED`; tiêu chí khác giữ nguyên `maxPoints` | ĐẠT |
| 6 | Điểm cuối cùng = `(Σ đạt ÷ Σ tối đa áp dụng) × 100`, làm tròn **01 chữ số thập phân** | `round1_(clamp_((totalAchieved / totalApplicableMax) * 100, 0, 100))` | ĐẠT |
| 7 | Không được vượt điểm tối đa | Mỗi tiêu chí và mỗi chỉ số đều áp `clamp_(raw, 0, maxPoints)` | ĐẠT |
| 8 | **Không tự đặt ngưỡng xếp loại thi đua** | Không gán nhãn Xuất sắc / Tốt / Khá; trong `CONFIG` giữ giá trị `CHỜ_XÁC_NHẬN` | ĐẠT |
| 9 | Lưu lịch sử tính điểm và cho phép tính thử trước khi khóa | Chế độ `DRY_RUN` vs `OFFICIAL_LOCKED`, mỗi lần lưu ghi thêm dòng vào `CHAM_DIEM` | ĐẠT |

---

## 3. Bảng kiểm tra chi tiết từng mã tiêu chí `1.1 – 8.3`

> **Lưu ý quan trọng:** Vì bản gốc PDF/Word của *"Bộ chỉ số đánh giá công tác Đội và phong trào thiếu nhi năm học 2026–2027"* chưa được đính kèm trong hội thoại, mọi phân bổ **điểm tối đa từng tiêu chí con** và **ngưỡng % đạt điểm tối đa** dưới đây đều gắn cờ `PENDING_CONFIRMATION` (chờ xác nhận) trong bảng `CONFIG`.

| Mã | Chỉ số | Tử số (cộng gộp toàn phạm vi) | Mẫu số (cộng gộp toàn phạm vi) | Bảng nguồn | Tạm điểm / Ngưỡng % | Ghi chú kiểm toán |
| :---: | :---: | --- | --- | --- | :---: | --- |
| `1.1` | CS 1 | Số `LIEN_DOI` đang `ACTIVE` | Tổng `DON_VI.soLienDoiKeHoach` (xã/phường `ACTIVE`) | `DON_VI`, `LIEN_DOI` | 7đ / 100% *(chờ XN)* | Đúng khi loại trừ `DV-TPCT` và đơn vị `MERGED` |
| `1.2` | CS 1 | `Σ(soDoiVien + soNhiDong)` | `Σ(LIEN_DOI.tongSoThieuNhi)` | `TO_CHUC_DOI`, `LIEN_DOI` | 7đ / 100% *(chờ XN)* | Cần xác nhận mẫu số theo độ tuổi hay toàn trường |
| `1.3` | CS 1 | Số `TO_CHUC_DOI` có `gvtptDatChuanTrinhDo = true` | Tổng `TO_CHUC_DOI` hợp lệ | `TO_CHUC_DOI` | 6đ / 100% *(chờ XN)* | Chờ xác nhận trọng số điểm |
| `2.1` | CS 2 | `Σ(soThieuNhiThamGiaDinhKy)` | `Σ(LIEN_DOI.tongSoThieuNhi)` | `THAM_GIA`, `LIEN_DOI` | 5đ / 90% *(chờ XN)* | Chờ xác nhận ngưỡng % |
| `2.2` | CS 2 | Số khóa duy nhất `(sanChoiId + maHocSinhAnDanh)` | `Σ(LIEN_DOI.tongSoThieuNhi)` | `THAM_GIA_SAN_CHOI`, `SAN_CHOI_TW`, `LIEN_DOI` | 5đ / 100% *(chờ XN)* | **Quy tắc lọc trùng ĐÃ CHỐT**; chờ xác nhận danh mục sân chơi TW & ngưỡng % |
| `3.1` | CS 3 | `Σ(soDoiVienHoanThanhRLDV)` | `Σ(tongDoiVienDangKyRLDV)` | `REN_LUYEN` | 6đ / 95% *(chờ XN)* | Chặn `hoanThanh <= dangKy` khi nhập |
| `3.2` | CS 3 | `Σ(soNhiDongHoanThanhDuBi)` | `Σ(tongNhiDongDangKyDuBi)` | `REN_LUYEN` | 5đ / 95% *(chờ XN)* | Với trường THCS thuần, mẫu số = 0 → kiểm tra đúng |
| `3.3` | CS 3 | `Σ(soChauNgoanBacHoCapLD)` | `Σ(LIEN_DOI.tongSoThieuNhi)` | `REN_LUYEN`, `LIEN_DOI` | 4đ / 60% *(chờ XN)* | Chờ xác nhận dùng CNBH hay số chuyên hiệu |
| `4.1` | CS 4 | `Σ(soThieuNhiDuocHoTro)` | `Σ(tongThieuNhiKhoKhanCanHoTro)` | `HO_TRO` | 7đ / 100% *(chờ XN)* | Nếu mẫu số = 0, chờ TP xác nhận N/A |
| `4.2` | CS 4 | Số LĐ có `soCongTrinhMangNon > 0 \|\| soMoHinhGiupBanDenTruong > 0` | Tổng `LIEN_DOI` `ACTIVE` | `HO_TRO`, `LIEN_DOI` | 4đ / 100% *(chờ XN)* | Chờ xác nhận định mức tối thiểu |
| `4.3` | CS 4 | `Σ(soThieuNhiDuocChamSocSucKhoe)` | `Σ(LIEN_DOI.tongSoThieuNhi)` | `HO_TRO`, `LIEN_DOI` | 4đ / 80% *(chờ XN)* | Chờ xác nhận văn bản gốc |
| `5.1` | CS 5 | Số LĐ có `coHoiDongTreEmHoacCLBQuyenTE \|\| soDienDanTreEm > 0` | Tổng `LIEN_DOI` `ACTIVE` | `QUYEN_TRE_EM`, `LIEN_DOI` | 4đ / 100% *(chờ XN)* | Chờ xác nhận trọng số 5.1/5.2/5.3 |
| `5.2` | CS 5 | `Σ(soKienNghiDaGiaiQuyet)` | `Σ(soKienNghiTiepNhan)` | `QUYEN_TRE_EM` | 3đ / 100% *(chờ XN)* | Nếu không phát sinh kiến nghị (0/0) → chờ xác nhận N/A |
| `5.3` | CS 5 | Số LĐ có kênh an toàn & ≥ 1 chuyên đề phòng ngừa | Tổng `LIEN_DOI` `ACTIVE` | `BAO_VE_TRE_EM`, `LIEN_DOI` | 3đ / 100% *(chờ XN)* | Chỉ dùng số lượng tổng hợp, không PII |
| `6.1` | CS 6 | `Σ(soChiDoiManh)` | `Σ(soChiDoi)` | `TO_CHUC_DOI` | 5đ / 80% *(chờ XN)* | Chờ xác nhận ngưỡng % |
| `6.2` | CS 6 | Số `HOAT_DONG` có `coMinhChung = true` | Tổng `HOAT_DONG` hợp lệ | `HOAT_DONG` | 5đ / 100% *(chờ XN)* | Yêu cầu link minh chứng Drive |
| `6.3` | CS 6 | Số `KIEM_TRA` có `daKhacPhuc = true` | Tổng `KIEM_TRA` hợp lệ | `KIEM_TRA` | 5đ / 100% *(chờ XN)* | Chờ xác nhận tỷ trọng điểm |
| `7.1` | CS 7 | Số `LIEN_DOI` có hồ sơ đã gửi/duyệt/khóa | Tổng `LIEN_DOI` `ACTIVE` | 6 bảng nghiệp vụ định kỳ | 5đ / 100% *(chờ XN)* | **Đã phát hiện sai lệch trong `ScoringEngine.gs` (đang đồng bộ)** |
| `7.2` | CS 7 | Số bản ghi gửi duyệt không bị `NEED_REVISION` | Tổng bản ghi gửi duyệt | 5–6 bảng nghiệp vụ | 5đ / 100% *(chờ XN)* | **Đã phát hiện sai lệch trong `ScoringEngine.gs` (đang đồng bộ)** |
| `8.1` | CS 8 | Số `LIEN_DOI` có mô hình `DOI_MOI` đã duyệt | Tổng `LIEN_DOI` `ACTIVE` | `DOI_MOI`, `LIEN_DOI` | 2đ / 50% *(chờ XN)* | Chờ xác nhận cấp công nhận yêu cầu |
| `8.2` | CS 8 | Số `DOI_MOI` có `linhVuc = 'CHUYEN_DOI_SO'` | Tổng `DOI_MOI` hợp lệ | `DOI_MOI` | 1.5đ / 40% *(chờ XN)* | Chờ xác nhận trọng số |
| `8.3` | CS 8 | Số `DOI_MOI` có `khaNangNhanRong = true` | Tổng `DOI_MOI` hợp lệ | `DOI_MOI` | 1.5đ / 60% *(chờ XN)* | Chờ xác nhận trọng số |

---

## 4. Kết quả rà soát & phát hiện sai lệch kỹ thuật đã khắc phục ngay trong Giai đoạn 1

| # | Phát hiện | Mức độ | Khắc phục đã thực hiện |
| :---: | --- | :---: | --- |
| F-01 | `apps-script/ScoringEngine.gs` ở tiêu chí `7.1` và `7.2` chỉ kiểm tra bảng `TO_CHUC_DOI`, khác với bản chuẩn ở `src/services/scoringEngine.ts` (kiểm tra tổng hợp 6 bảng định kỳ). | Cao | Đồng bộ `ScoringEngine.gs` kiểm tra đầy đủ 6 bảng định kỳ (`TO_CHUC_DOI`, `THAM_GIA`, `REN_LUYEN`, `HO_TRO`, `QUYEN_TRE_EM`, `BAO_VE_TRE_EM`). |
| F-02 | `apps-script/ScoringEngine.gs` khi lọc `activeLD` chưa kiểm tra `donViId` có thuộc `DON_VI` đang `ACTIVE` hay không (có thể sót Liên đội thuộc đơn vị đã `MERGED`/`INACTIVE`). | Cao | Bổ sung `activeDvSet` lọc chặt cả ở `ScoringEngine.gs` và `src/services/scoringEngine.ts`. |
| F-03 | `apps-script/Database.gs` hàm `dbCheckDuplicate_()` chưa kiểm tra trùng cho `HOAT_DONG`, `SAN_CHOI_TW`, `KIEM_TRA` và `BAO_CAO`. | Trung bình | Bổ sung đủ quy tắc chống trùng cho toàn bộ 4 bảng trên. |

---

## 5. Danh sách nội dung CHỜ Hội đồng Đội TP Cần Thơ xác nhận chính thức

1. Cung cấp bản gốc (PDF/Word) **Bộ chỉ số 2026–2027** để cập nhật nguyên văn tên gọi, công thức, mức điểm tối đa và ngưỡng đạt điểm tối đa cho từng mã `1.1–8.3` (cũng xác nhận tổng số mã con chính thức của từng chỉ số nếu có thay đổi).
2. Xác nhận có áp dụng **ngưỡng xếp loại thi đua** hay không; nếu có, cung cấp mốc điểm chính thức.
3. Ban hành **danh mục sân chơi Trung ương** năm học 2026–2027 áp dụng cho tiêu chí `2.2` và quy tắc mã hóa định danh ẩn danh học sinh (`maHocSinhAnDanh`).
4. Xác nhận thời hạn nộp báo cáo từng kỳ (Đầu năm / Giữa năm / HK I / Tổng kết) để tính điểm đúng hạn ở tiêu chí `7.1`.
5. Xác nhận quy trình và thẩm quyền minh chứng khi một tiêu chí được đánh dấu **N/A** (mẫu số = 0).
