# BÁO CÁO KIỂM TOÁN CÔNG THỨC TÍNH ĐIỂM 1.1–8.3 & NGUYÊN TẮC MỤC II.5
**Dự án:** Hệ thống Quản lý Công tác Đội Thành phố Cần Thơ — Năm học 2026–2027  
**Giai đoạn:** Giai đoạn 4 — Kiểm toán nghiệp vụ, kiểm thử đơn vị & màn hình giải thích phép tính  
**Phiên bản bộ máy:** `2026.2-AUDIT-II5`

---

## 1. Tóm tắt kết quả kiểm toán

- Đã rà soát toàn bộ **08 chỉ số chính thức (tổng 100 điểm)**: `20 + 10 + 15 + 15 + 10 + 15 + 10 + 5 = 100`.
- Đã kiểm toán chi tiết **22 tiêu chí thành phần hiện có** (`1.1–1.3`, `2.1–2.2`, `3.1–3.3`, `4.1–4.3`, `5.1–5.3`, `6.1–6.3`, `7.1–7.2`, `8.1–8.3`) trên cả hai bộ máy tính điểm:
  - Frontend preview: `src/services/scoringEngine.ts`
  - Google Apps Script V8 backend: `apps-script/ScoringEngine.gs`
- **Không tự động miễn điểm vì thiếu dữ liệu** và **không tự chuyển điểm loại trừ N/A sang tiêu chí khác** (Mục II.5).
- **Không tự suy diễn** tên gọi, công thức hoặc mức điểm cho **tiêu chí `2.3`** khi chưa có văn bản gốc PDF/Word (đã đưa vào danh sách chờ xác nhận mã `PC-07`).

---

## 2. Bảy (07) lỗi nghiệp vụ đã phát hiện và khắc phục trong Giai đoạn 4

| # | Lỗi phát hiện | Ảnh hưởng trước khi sửa | Cách khắc phục đã triển khai |
| --- | --- | --- | --- |
| 1 | Gộp trạng thái `ZERO_EXECUTION` vào `HAS_DATA` | Không tách bạch được đơn vị "có nhập nhưng không thực hiện (0 điểm)" với đơn vị "có kết quả thực hiện". | Bổ sung trạng thái riêng `ZERO_EXECUTION` (tách khỏi `NO_DATA`, `NA_PENDING_CONFIRMATION`, `NA_CONFIRMED`, `HAS_DATA`) trên cả TS và Apps Script. |
| 2 | Lệch logic `5.1` và `5.3` giữa `ScoringEngine.gs` và `scoringEngine.ts` | Backend `.gs` bỏ sót `|| soDienDanTreEm > 0` ở `5.1` và bỏ sót `&& totalTopics > 0` ở `5.3`. | Đồng bộ 100% logic giữa `ScoringEngine.gs` và `scoringEngine.ts`. |
| 3 | Đếm dòng thay vì đếm `lienDoiId` duy nhất ở `1.3`, `4.2`, `5.1`, `5.3`, `8.1` | Một Liên đội nộp nhiều kỳ (HK1, HK2, Cả năm) bị tính trùng nhiều lần trong tử số. | Dùng `Set` / `uniqueIdCount_()` (có loại trừ `lienDoiId` rỗng). |
| 4 | Tiêu chí `2.1` cộng dồn `soThieuNhiThamGiaDinhKy` nhiều kỳ của cùng Liên đội | Dễ thổi phồng tỷ lệ vượt 100% khi Liên đội có cả báo cáo HK1 và Cả năm. | Khử trùng theo `lienDoiId`, lấy giá trị `max(soThieuNhiThamGiaDinhKy)`. |
| 5 | Tiêu chí `6.2` chấp nhận `coMinhChung = true` khi link minh chứng trống/sai (`isSafeHttpUrl_` trả `true` cho chuỗi rỗng) | Hoạt động không có đường dẫn minh chứng hợp lệ vẫn được tính điểm. | Bắt buộc `coMinhChung && link không rỗng && isSafeHttpUrl(linkMinhChung)` trên cả TS và `.gs`. |
| 6 | Tiêu chí `1.2` cộng dồn `soDoiVien + soNhiDong` qua nhiều kỳ (`HK1` + `HK2`) | Số lượng đội viên/nhi đồng bị nhân đôi khi Liên đội nộp nhiều kỳ. | Lấy kỳ báo cáo mới nhất (`CA_NAM > HK2 > HK1 > GIUA_NAM > DAU_NAM`) cho mỗi `lienDoiId`. |
| 7 | Tiêu chí `4.3` cộng dồn `soThieuNhiDuocChamSocSucKhoe` qua nhiều kỳ | Thổi phồng tỷ lệ thiếu nhi được chăm sóc sức khỏe khi nộp cả HK1 và HK2. | Khử trùng theo `lienDoiId`, lấy giá trị `max(soThieuNhiDuocChamSocSucKhoe)`. |

---

## 3. Kiểm toán ma trận 05 trạng thái dữ liệu & Nguyên tắc Mục II.5

| Trạng thái | Điều kiện | Điểm đạt | Giữ trong mẫu quy đổi? | Giải thích Mục II.5 |
| --- | --- | --- | --- | --- |
| `HAS_DATA` | Có bản ghi hợp lệ, `mẫu số > 0`, `tử số > 0` | `(tỷ lệ / ngưỡng) × max`, chặn trần `[0, max]` | **Có** (`+maxPoints`) | Tính bình thường trong phạm vi. |
| `ZERO_EXECUTION` | Có bản ghi hợp lệ, `mẫu số > 0`, `tử số = 0` | `0` | **Có** (`+maxPoints`) | Đã báo cáo nhưng không thực hiện; **không miễn điểm**. |
| `NO_DATA` | Không có bản ghi hợp lệ trong phạm vi/chế độ | `0` (tạm tính) | **Có** (`+maxPoints`) | Chưa nhập dữ liệu ≠ không thực hiện; **không tự động miễn điểm**. |
| `NA_PENDING_CONFIRMATION` | `mẫu số = 0` (kể cả đơn vị khai không có đối tượng) nhưng TP chưa xác nhận | `0` (tạm tính) | **Có** (`+maxPoints`) | Chưa có xác nhận N/A của TP; **không tự động miễn điểm**. |
| `NA_CONFIRMED` | Hội đồng Đội TP đã xác nhận N/A kèm lý do | `0` (loại trừ) | **Không** (`+0`) | Loại khỏi `totalApplicableMaxPoints`; **KHÔNG chuyển điểm sang tiêu chí khác**. |

Công thức quy đổi cuối cùng:
```
totalApplicableMaxPoints = 100 - excludedMaxPoints (chỉ tính NA_CONFIRMED)
finalScore100 = round1((totalAchievedPoints / totalApplicableMaxPoints) * 100)
```

---

## 4. Kiểm toán đặc biệt các tiêu chí trọng tâm

### 4.1. Tiêu chí `2.1` — Thiếu nhi tham gia hoạt động Đội định kỳ (tạm 5/10đ)
- Nguồn: `THAM_GIA`, `LIEN_DOI`.
- Chống trùng: gom theo `lienDoiId`, lấy `max(soThieuNhiThamGiaDinhKy)` để không cộng trùng HK1 + HK2 + Cả năm.
- Mẫu số: tổng `tongSoThieuNhi` của các Liên đội `ACTIVE` trong phạm vi.

### 4.2. Tiêu chí `2.2` — Lượt tham gia sân chơi Trung ương (tạm 5/10đ)
- Nguồn: `THAM_GIA_SAN_CHOI`, `SAN_CHOI_TW`, `LIEN_DOI`.
- Khóa lọc trùng: `sanChoiId + "::" + UPPER(TRIM(maHocSinhAnDanh))`.
- Đảm bảo: 1 trẻ = 1 lượt trong **cùng** sân chơi (kể cả chuyển trường/nhiều vòng/chữ hoa thường); **không lọc trùng giữa các sân chơi khác nhau**.

### 4.3. Tiêu chí `2.3` — **CHỜ XÁC MINH VĂN BẢN GỐC (`PC-07`)**
- Trong bộ cấu hình hiện tại không có văn bản gốc PDF/Word đi kèm để xác định sự tồn tại, tên gọi, công thức, mẫu số hay mức điểm riêng cho tiêu chí `2.3`.
- Hệ thống **KHÔNG tự bịa hoặc suy diễn** tiêu chí `2.3`; Chỉ số 2 giữ nguyên tổng **10 điểm chính thức** (`2.1` + `2.2`).
- Đã gắn cảnh báo `PC-07` trong `PENDING_CONFIRMATION_ITEMS` và hiển thị trực tiếp trên màn hình tính điểm (cả React và Apps Script).

### 4.4. Tiêu chí `4.1` — Hỗ trợ thiếu nhi khó khăn (tạm 7/15đ)
- Nguồn: `HO_TRO`.
- Khi `tongThieuNhiKhoKhanCanHoTro = 0` (kể cả khi đơn vị tích `daXacNhanKhongCoDoiTuong = true`), hệ thống gắn `NA_PENDING_CONFIRMATION` và ghi rõ `unitReportedNoTarget = true`. **Không tự động miễn điểm** khi Hội đồng Đội TP chưa duyệt N/A.

### 4.5. Tiêu chí `5.2` — Giải quyết kiến nghị trẻ em (tạm 3/10đ)
- Nguồn: `QUYEN_TRE_EM`.
- Khi `soKienNghiTiepNhan = 0` → `NA_PENDING_CONFIRMATION` (chưa tự miễn điểm). Chỉ khi TP xác nhận N/A mới chuyển `NA_CONFIRMED` và loại 3 điểm khỏi mẫu quy đổi.

### 4.6. Tiêu chí `5.3` — Phòng ngừa xâm hại, tai nạn, an toàn mạng (tạm 3/10đ)
- Nguồn: `BAO_VE_TRE_EM`.
- Điều kiện đạt cho mỗi Liên đội: `coKenhTiepNhanAnToan === true` **VÀ** `(xamHai + anToanMang + duoiNuoc) > 0`.
- Đếm theo `lienDoiId` duy nhất. Nếu chỉ có kênh an toàn mà 0 chuyên đề → `0/n` (`ZERO_EXECUTION`).

### 4.7. Tiêu chí `6.2` — Hoạt động cơ sở có minh chứng (tạm 5/15đ)
- Nguồn: `HOAT_DONG`.
- Bắt buộc `coMinhChung === true` **VÀ** `linkMinhChung` đúng định dạng `http://` hoặc `https://`. Từ chối link trống, khoảng trắng và URL nguy hiểm (`javascript:`).

### 4.8. Tiêu chí `7.1` — Mức độ nộp báo cáo đầy đủ (tạm 5/10đ)
- Nguồn: quét đủ **06 bảng định kỳ** (`TO_CHUC_DOI`, `THAM_GIA`, `REN_LUYEN`, `HO_TRO`, `QUYEN_TRE_EM`, `BAO_VE_TRE_EM`) đối chiếu với danh sách Liên đội `ACTIVE`.
- Ghi nhận rõ số Liên đội đã nộp và còn thiếu trong `explanation.steps`.

---

## 5. Rà soát đầy đủ danh mục tiêu chí `1.1–8.3`

| Mã | Chỉ số | Điểm tạm cấu hình | Ngưỡng tối đa | Ghi chú kiểm toán |
| --- | --- | ---: | ---: | --- |
| 1.1 | CS 1 (20đ) | 7 | 100% | Loại trừ đơn vị `MERGED` khỏi mẫu số. |
| 1.2 | CS 1 (20đ) | 7 | 100% | Tổng đội viên + nhi đồng (kỳ mới nhất) ÷ tổng thiếu nhi. |
| 1.3 | CS 1 (20đ) | 6 | 100% | Chống trùng `lienDoiId`. |
| 2.1 | CS 2 (10đ) | 5 | 90% | Lấy `max` theo từng `lienDoiId`. |
| 2.2 | CS 2 (10đ) | 5 | 100% | Lọc trùng `sanChoiId + maHocSinhAnDanh`. |
| 2.3 | CS 2 (10đ) | — | — | **PC-07: Chờ bản gốc từ Hội đồng Đội TP.** |
| 3.1 | CS 3 (15đ) | 6 | 95% | Chặn vượt trần tại 6đ, chống chia 0. |
| 3.2 | CS 3 (15đ) | 5 | 95% | Chặn vượt trần tại 5đ, chống chia 0. |
| 3.3 | CS 3 (15đ) | 4 | 60% | CNBH cấp Liên đội ÷ tổng thiếu nhi. |
| 4.1 | CS 4 (15đ) | 7 | 100% | Cờ `unitReportedNoTarget` không tự miễn điểm. |
| 4.2 | CS 4 (15đ) | 4 | 100% | Chống trùng `lienDoiId`. |
| 4.3 | CS 4 (15đ) | 4 | 80% | Chăm sóc sức khỏe ÷ tổng thiếu nhi. |
| 5.1 | CS 5 (10đ) | 4 | 100% | `coHoiDongTreEmHoacCLBQuyenTE \|\| soDienDanTreEm > 0`, chống trùng `lienDoiId`. |
| 5.2 | CS 5 (10đ) | 3 | 100% | 0/0 chờ TP xác nhận N/A (không tự miễn). |
| 5.3 | CS 5 (10đ) | 3 | 100% | `coKenhTiepNhanAnToan && tổng chuyên đề > 0`, chống trùng `lienDoiId`. |
| 6.1 | CS 6 (15đ) | 5 | 80% | Chi đội mạnh ÷ tổng Chi đội. |
| 6.2 | CS 6 (15đ) | 5 | 100% | Minh chứng bắt buộc URL `http(s)://`. |
| 6.3 | CS 6 (15đ) | 5 | 100% | Biên bản kiểm tra đã khắc phục ÷ tổng biên bản. |
| 7.1 | CS 7 (10đ) | 5 | 100% | Quét đủ 06 bảng báo cáo định kỳ. |
| 7.2 | CS 7 (10đ) | 5 | 100% | Tỷ lệ bản ghi `APPROVED/LOCKED` trên tổng bản ghi đã gửi (trừ `DRAFT`). |
| 8.1 | CS 8 (5đ) | 2 | 50% | Chống trùng `lienDoiId`. |
| 8.2 | CS 8 (5đ) | 1.5 | 40% | Mô hình chuyển đổi số ÷ tổng mô hình. |
| 8.3 | CS 8 (5đ) | 1.5 | 60% | Mô hình có khả năng nhân rộng ÷ tổng mô hình. |

---

## 6. Màn hình giải thích cách hình thành điểm

Đã bổ sung trên cả bản xem trước React (`ScoringView.tsx`) và bản Google Apps Script HTML Service (`Scripts.html`):
- Thanh tổng hợp **Mục II.5**: `100 − điểm N/A xác nhận = điểm tối đa áp dụng | Quy đổi = (điểm đạt ÷ điểm áp dụng) × 100`.
- Hiển thị rõ đủ **05 trạng thái dữ liệu** (`Có dữ liệu`, `Không thực hiện (0đ)`, `Chưa nhập dữ liệu`, `Mẫu số 0 — Chờ xác nhận TP`, `Loại trừ N/A (Mục II.5)`).
- Cảnh báo minh bạch **PC-07 (tiêu chí 2.3)** chờ bản gốc.
- Nút **Giải thích** trên từng dòng tiêu chí mở hộp thoại chi tiết: bảng nguồn, số bản ghi hợp lệ, ghi chú chống trùng, trạng thái đơn vị khai không có đối tượng, thông điệp quy tắc Mục II.5 và **các bước phép tính đánh số**.

---

## 7. Kiểm thử tự động

- **TypeScript (`src/services/testSuite.ts`)**: `28` bài kiểm thử (`T01–T28`) bao phủ toàn bộ công thức `1.1–8.3`, kiểm toán đặc biệt `2.1, 2.2, 2.3, 4.1, 5.2, 5.3, 6.2, 7.1`, Mục II.5, phân biệt 05 trạng thái, RBAC, `LOCKED`, `LockService`, `DRY_RUN` vs `OFFICIAL_LOCKED` và `explanation.steps`.
- **Google Apps Script (`apps-script/TestSuite.gs`)**: `28` bài kiểm thử (`T01–T28`) bao phủ toàn bộ cấu hình 08 chỉ số, Mục II.5, `2.2` chống trùng, `2.3` không suy diễn, `4.1`/`5.2` chưa tự miễn điểm, `6.2` kiểm tra URL an toàn, `uniqueIdCount_`, số học công thức, `explanation.steps`, `Validation`, `Permissions` và `Utils`.
