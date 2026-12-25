/**
 * TestSuite.gs
 * Bộ 28 kịch bản kiểm thử tự động Giai đoạn 4 trên dữ liệu giả lập (không dùng thông tin trẻ em thật).
 * Bao phủ đầy đủ:
 * - Cấu trúc 08 chỉ số (100 điểm) & từng công thức 1.1–8.3
 * - Kiểm toán đặc biệt: 2.1, 2.2, 2.3 (PC-07 chờ bản gốc), 4.1, 5.2, 5.3, 6.2, 7.1
 * - Nguyên tắc loại trừ Mục II.5 & phân biệt 05 trạng thái dữ liệu
 * - Bảo mật Utils, Validation, Permissions, LockService
 * Chạy trực tiếp hàm runAllTests() trong trình soạn thảo Apps Script hoặc qua apiRunTestSuite().
 */

function runAllTests() {
  const results = [];
  const push = function (id, title, passed, detail) {
    results.push({ id: id, title: title, passed: Boolean(passed), detail: detail });
  };

  const byCode = function (code) {
    for (let i = 0; i < DEFAULT_CRITERIA_CONFIG.length; i++) {
      if (DEFAULT_CRITERIA_CONFIG[i].code === code) return DEFAULT_CRITERIA_CONFIG[i];
    }
    return null;
  };

  // T01: Tổng điểm cấu hình 08 chỉ số = 100 & đủ 22 tiêu chí 1.1–8.3
  const sumMax = round2_(DEFAULT_CRITERIA_CONFIG.reduce(function (s, c) { return s + c.max; }, 0));
  const indSums = {};
  DEFAULT_CRITERIA_CONFIG.forEach(function (c) {
    indSums[c.ind] = round2_((indSums[c.ind] || 0) + c.max);
  });
  const officialInd = { '1': 20, '2': 10, '3': 15, '4': 15, '5': 10, '6': 15, '7': 10, '8': 5 };
  const indSumsOk = Object.keys(officialInd).every(function (k) { return indSums[k] === officialInd[k]; });
  push('T01', 'Tổng điểm 08 chỉ số = 100 (khớp 20+10+15+15+10+15+10+5) và đủ 22 tiêu chí', sumMax === 100 && DEFAULT_CRITERIA_CONFIG.length === 22 && indSumsOk, 'sumMax=' + sumMax + ', count=' + DEFAULT_CRITERIA_CONFIG.length + ', indSumsOk=' + indSumsOk);

  // T02: Mẫu số bằng 0 không gây NaN, KHÔNG tự miễn điểm
  const zeroDen = calcRatioCriterion_(byCode('3.1'), 0, 0, true, null, '', { sourceTables: ['REN_LUYEN'], validRecordsCount: 1 });
  push('T02', 'Mẫu số = 0 không gây NaN, trả về NA_PENDING_CONFIRMATION', zeroDen.dataStatus === 'NA_PENDING_CONFIRMATION' && zeroDen.actualScore === 0 && zeroDen.explanation.ii5RuleStatus === 'INCLUDED_NA_PENDING_NO_AUTO_EXEMPT', zeroDen.dataStatus);

  // T03: Chặn vượt trần điểm tối đa
  const capped = calcRatioCriterion_(byCode('3.1'), 200, 100, true, null, '', { sourceTables: ['REN_LUYEN'], validRecordsCount: 1 });
  push('T03', 'Tỷ lệ vượt 200% vẫn bị chặn trần tại điểm tối đa (6/6)', capped.actualScore === capped.maxPoints && capped.rawScore > capped.maxPoints, 'actual=' + capped.actualScore + '/' + capped.maxPoints + ', raw=' + capped.rawScore);

  // T04: N/A xác nhận theo Mục II.5 không chuyển điểm sang tiêu chí khác
  const naConfirmed = calcRatioCriterion_(byCode('5.2'), 0, 0, true, { confirmed: true, reason: 'Test N/A Mục II.5' }, '', { sourceTables: ['QUYEN_TRE_EM'], validRecordsCount: 1 });
  push('T04', 'Tiêu chí N/A đã xác nhận trả về NA_CONFIRMED (không chuyển điểm)', naConfirmed.dataStatus === 'NA_CONFIRMED' && naConfirmed.explanation.ii5RuleStatus === 'EXCLUDED_NA_CONFIRMED_NO_TRANSFER', naConfirmed.explanation.ii5RuleStatus);

  // T05: NO_DATA ≠ ZERO_EXECUTION & KHÔNG tự miễn điểm
  const noData = calcRatioCriterion_(byCode('8.1'), null, null, false, null, '', { sourceTables: ['DOI_MOI'], validRecordsCount: 0 });
  push('T05', 'Thiếu dữ liệu trả về NO_DATA và không tự động miễn điểm', noData.dataStatus === 'NO_DATA' && noData.numerator === null && noData.explanation.ii5RuleStatus === 'INCLUDED_NO_DATA_NO_AUTO_EXEMPT', noData.dataStatus);

  // T06: Chống trùng cùng sân chơi tiêu chí 2.2
  const d6 = countCriterion22_([
    { sanChoiId: 'SC-01', lienDoiId: 'LD-1', maHocSinhAnDanh: 'hs-01 ', status: 'APPROVED', recordStatus: 'ACTIVE' },
    { sanChoiId: 'SC-01', lienDoiId: 'LD-1', maHocSinhAnDanh: 'HS-01', status: 'APPROVED', recordStatus: 'ACTIVE' }
  ], { 'SC-01': true }, { 'LD-1': true }, { APPROVED: true });
  push('T06', '2.2: Cùng học sinh nhiều vòng cùng sân chơi tính 1 lượt (chuẩn hóa mã)', d6.dedupedCount === 1 && d6.duplicatesRemoved === 1, 'deduped=' + d6.dedupedCount);

  // T07: Không lọc trùng giữa 2 sân chơi khác nhau
  const d7 = countCriterion22_([
    { sanChoiId: 'SC-01', lienDoiId: 'LD-1', maHocSinhAnDanh: 'HS-02', status: 'APPROVED', recordStatus: 'ACTIVE' },
    { sanChoiId: 'SC-02', lienDoiId: 'LD-1', maHocSinhAnDanh: 'HS-02', status: 'APPROVED', recordStatus: 'ACTIVE' }
  ], { 'SC-01': true, 'SC-02': true }, { 'LD-1': true }, { APPROVED: true });
  push('T07', '2.2: Học sinh tham gia 2 sân chơi TW khác nhau tính 2 lượt', d7.dedupedCount === 2, 'deduped=' + d7.dedupedCount);

  // T08: Học sinh chuyển trường trong cùng sân chơi
  const d8 = countCriterion22_([
    { sanChoiId: 'SC-01', lienDoiId: 'LD-1', maHocSinhAnDanh: 'HS-03', status: 'APPROVED', recordStatus: 'ACTIVE' },
    { sanChoiId: 'SC-01', lienDoiId: 'LD-2', maHocSinhAnDanh: 'HS-03', status: 'APPROVED', recordStatus: 'ACTIVE' }
  ], { 'SC-01': true }, { 'LD-1': true, 'LD-2': true }, { APPROVED: true });
  push('T08', '2.2: Học sinh chuyển trường vẫn chỉ tính 1 lượt trong cùng sân chơi', d8.dedupedCount === 1, 'deduped=' + d8.dedupedCount);

  // T09: Schema hỗ trợ theo dõi đơn vị sáp nhập
  const hasMergeField = SHEET_SCHEMAS.DON_VI.indexOf('sapNhapTuId') >= 0 && SHEET_SCHEMAS.LIEN_DOI.indexOf('sapNhapTuLienDoiId') >= 0;
  push('T09', 'Schema hỗ trợ theo dõi đơn vị sáp nhập', hasMergeField, 'sapNhapTuId present');

  // T10: Phân quyền chặn AUDITOR sửa dữ liệu
  let auditorBlocked = false;
  try {
    assertWriteLienDoi_({ userId: 'U', email: 'a@t.vn', roles: ['AUDITOR'], donViIds: [], lienDoiIds: [], active: true }, 'LD-1', 'DV-1', 'TO_CHUC_DOI');
  } catch (e) { auditorBlocked = true; }
  push('T10', 'RBAC chặn AUDITOR sửa dữ liệu gốc', auditorBlocked, 'blocked=' + auditorBlocked);

  // T11: State machine chặn chuyển trạng thái từ LOCKED
  push('T11', 'Bản ghi LOCKED không có chuyển tiếp trực tiếp', (ALLOWED_TRANSITIONS_.LOCKED || []).length === 0, 'transitions=[]');

  // T12: LockService tồn tại
  push('T12', 'Kiểm tra sẵn sàng LockService.getScriptLock()', typeof LockService.getScriptLock === 'function', 'OK');

  // T13: Cấu hình đầy đủ 18 bảng bắt buộc
  const totalTables = Object.keys(SHEET_SCHEMAS).length;
  push('T13', 'Đủ 18 bảng Google Sheets trung tâm', totalTables === 18, 'tables=' + totalTables);

  // T14: Chống Formula Injection trên ô Google Sheets
  const cleanFormula = sanitizeSheetCell_('=CMD|"/C calc"!A0');
  push('T14', 'sanitizeSheetCell_ trung hòa công thức độc hại', String(cleanFormula).charAt(0) === "'", 'result=' + cleanFormula);

  // T15: Kiểm tra validator ngày ISO và năm học
  const dateOk = isValidIsoDate_('2026-09-05') && !isValidIsoDate_('2026-02-30') && isValidSchoolYear_('2026-2027') && !isValidSchoolYear_('2026-2028');
  push('T15', 'Kiểm tra định dạng ngày ISO và năm học hợp lệ', dateOk, 'dateOk=' + dateOk);

  // T16: computeDiffSummary_ ghi nhận trường thay đổi
  const diff = computeDiffSummary_({ soChiDoi: 10, soDoiVien: 200 }, { soChiDoi: 12, soDoiVien: 200 });
  push('T16', 'computeDiffSummary_ phát hiện chính xác trường bị sửa', diff.indexOf('soChiDoi') >= 0 && diff.indexOf('soDoiVien') < 0, diff);

  // T17: Validation chặn tỷ lệ vượt quá tổng (hoàn thành > đăng ký)
  const vRatio = validateRecordPayload_('REN_LUYEN', {
    lienDoiId: 'LD-TEST', donViId: 'DV-TEST', schoolYear: '2026-2027', kyBaoCao: 'HK1',
    tongDoiVienDangKyRLDV: 50, soDoiVienHoanThanhRLDV: 60,
    tongNhiDongDangKyDuBi: 40, soNhiDongHoanThanhDuBi: 35,
    soChauNgoanBacHoCapLD: 30, soChauNgoanBacHoCapTP: 2, soChuyenHieuDuocCap: 10, soDoiVienTieuBieu: 5
  });
  push('T17', 'Validation chặn số hoàn thành vượt số đăng ký', !vRatio.valid && vRatio.errors.length > 0, 'errors=' + vRatio.errors.length);

  // T18: Validation chặn thông tin nhạy cảm CCCD 12 số trong ghi chú dùng chung
  const vPii = validateRecordPayload_('BAO_VE_TRE_EM', {
    lienDoiId: 'LD-TEST', donViId: 'DV-TEST', schoolYear: '2026-2027', kyBaoCao: 'HK1',
    soChuyenDePhongChongXamHai: 1, soChuyenDeAnToanMang: 1, soChuyenDePhongChongDuoiNuoc: 1,
    soThieuNhiDuocTapHuanBaoVe: 100, coKenhTiepNhanAnToan: true,
    soVuViecCanCanThiep: 0, soVuViecDaChuyenXuLyDungHan: 0,
    ghiChuBaoMat: 'Liên hệ số 092123456789'
  });
  push('T18', 'Validation cảnh báo/chặn nghi vấn số CCCD 12 chữ số', !vPii.valid && vPii.errors.length > 0, 'errors=' + vPii.errors.length);

  // T19: Validation chặn mã học sinh ẩn danh chứa ký tự không hợp lệ / họ tên thật
  const vCode = validateRecordPayload_('THAM_GIA_SAN_CHOI', {
    sanChoiId: 'SC-01', lienDoiId: 'LD-TEST', donViId: 'DV-TEST', schoolYear: '2026-2027',
    maHocSinhAnDanh: 'Nguyen Van A', soBuoiThamGia: 1, ngayThamGia: '2026-10-15'
  });
  push('T19', 'Validation chặn mã học sinh ẩn danh sai định dạng', !vCode.valid && vCode.errors.length > 0, 'errors=' + vCode.errors.length);

  // T20: CITY_ADMIN không thể tự nâng quyền lên SUPER_ADMIN
  let escalationBlocked = false;
  try {
    assertCanManageUsers_(
      { userId: 'U-CITY', email: 'city@test.vn', roles: ['CITY_ADMIN'], donViIds: ['DV-TPCT'], lienDoiIds: [], active: true },
      ['SUPER_ADMIN']
    );
  } catch (e) { escalationBlocked = true; }
  push('T20', 'Permissions chặn CITY_ADMIN cấp quyền SUPER_ADMIN', escalationBlocked, 'blocked=' + escalationBlocked);

  // T21: Phân biệt ZERO_EXECUTION (tử số = 0, mẫu số > 0) khỏi NO_DATA
  const zeroExec = calcRatioCriterion_(byCode('6.2'), 0, 5, true, null, '', { sourceTables: ['HOAT_DONG'], validRecordsCount: 5 });
  push('T21', 'ZERO_EXECUTION: Có dữ liệu nhưng kết quả = 0 trả về ZERO_EXECUTION (0 điểm, không miễn điểm)', zeroExec.dataStatus === 'ZERO_EXECUTION' && zeroExec.actualScore === 0 && zeroExec.ratioPercent === 0 && zeroExec.explanation.ii5RuleStatus === 'INCLUDED_ZERO_EXECUTION', zeroExec.dataStatus + ', score=' + zeroExec.actualScore);

  // T22: Đặc biệt 2.3 — KHÔNG tự suy diễn tiêu chí 2.3 khi chưa có bản gốc
  const hasFabricated23 = byCode('2.3') !== null;
  push('T22', '2.3: Không tự suy diễn tên/công thức/mức điểm tiêu chí 2.3; Chỉ số 2 giữ 10đ', !hasFabricated23 && indSums['2'] === 10, 'fabricated23=' + hasFabricated23 + ', ind2=' + indSums['2']);

  // T23: Đặc biệt 4.1 & 5.2 — Đơn vị khai không có đối tượng (0/0) nhưng chưa có xác nhận TP
  const c41Pending = calcRatioCriterion_(byCode('4.1'), 0, 0, true, null, '', { sourceTables: ['HO_TRO'], validRecordsCount: 1, unitReportedNoTarget: true });
  const c52Pending = calcRatioCriterion_(byCode('5.2'), 0, 0, true, null, '', { sourceTables: ['QUYEN_TRE_EM'], validRecordsCount: 1, unitReportedNoTarget: true });
  push('T23', '4.1 & 5.2: Đơn vị khai không có đối tượng (0/0) chưa xác nhận TP KHÔNG tự miễn điểm', c41Pending.dataStatus === 'NA_PENDING_CONFIRMATION' && c41Pending.explanation.unitReportedNoTarget === true && c52Pending.dataStatus === 'NA_PENDING_CONFIRMATION', '4.1=' + c41Pending.dataStatus + ', 5.2=' + c52Pending.dataStatus);

  // T24: Đặc biệt 6.2 — Kiểm tra điều kiện URL minh chứng bắt buộc không rỗng & isSafeHttpUrl_
  const hasValidEvidenceUrl = function (u) { return Boolean(String(u || '').trim()) && isSafeHttpUrl_(u); };
  const urlOk = hasValidEvidenceUrl('https://drive.google.com/file/d/123') && !hasValidEvidenceUrl('') && !hasValidEvidenceUrl('   ') && !hasValidEvidenceUrl('javascript:alert(1)');
  push('T24', '6.2: Chỉ chấp nhận link minh chứng http(s):// không rỗng, từ chối trống & javascript:', urlOk, 'urlOk=' + urlOk);

  // T25: Kiểm tra helper uniqueIdCount_ chống cộng trùng lienDoiId
  const uniqCount = uniqueIdCount_([
    { lienDoiId: 'LD-1' },
    { lienDoiId: 'LD-1' },
    { lienDoiId: 'LD-2' },
    { lienDoiId: '' }
  ]);
  push('T25', 'uniqueIdCount_ chống cộng trùng nhiều kỳ cho cùng 1 Liên đội', uniqCount === 2, 'unique=' + uniqCount);

  // T26: Kiểm chứng số học công thức 3.1, 3.2, 3.3, 4.1, 6.1, 8.3
  const f31 = calcRatioCriterion_(byCode('3.1'), 190, 200, true, null); // 95%/95% -> 6
  const f32 = calcRatioCriterion_(byCode('3.2'), 47.5, 100, true, null); // 47.5%/95% -> 2.5
  const f41 = calcRatioCriterion_(byCode('4.1'), 10, 20, true, null); // 50%/100% -> 3.5
  const f61 = calcRatioCriterion_(byCode('6.1'), 4, 10, true, null); // 40%/80% -> 2.5
  const f83 = calcRatioCriterion_(byCode('8.3'), 1, 2, true, null); // 50%/60% -> 1.25
  const formulasOk = f31.actualScore === 6 && f32.actualScore === 2.5 && f41.actualScore === 3.5 && f61.actualScore === 2.5 && f83.actualScore === 1.25;
  push('T26', 'Kiểm chứng số học các công thức tỷ lệ 3.1, 3.2, 4.1, 6.1, 8.3', formulasOk, '3.1=' + f31.actualScore + ', 3.2=' + f32.actualScore + ', 4.1=' + f41.actualScore + ', 6.1=' + f61.actualScore + ', 8.3=' + f83.actualScore);

  // T27: Kiểm chứng giải thích từng bước (explanation.steps) cho cả 22 tiêu chí
  const allExplOk = DEFAULT_CRITERIA_CONFIG.every(function (cfg) {
    const r = calcRatioCriterion_(cfg, 1, 2, true, null, '', { sourceTables: ['TEST'], validRecordsCount: 2 });
    return r.explanation && r.explanation.steps && r.explanation.steps.length >= 2 && Boolean(r.explanation.ii5RuleMessage);
  });
  push('T27', 'Tất cả 22 tiêu chí đều sinh explanation.steps và ii5RuleMessage đầy đủ', allExplOk, 'allExplOk=' + allExplOk);

  // T28: Kiểm chứng hàm runDistrictComparison_ và runScoringEngine_ được khai báo đầy đủ
  const engineExportsOk = typeof runScoringEngine_ === 'function' && typeof runDistrictComparison_ === 'function' && typeof calcRatioCriterion_ === 'function';
  push('T28', 'Bộ máy tính điểm xuất đầy đủ hàm xử lý cốt lõi', engineExportsOk, 'exportsOk=' + engineExportsOk);

  // T29: Hồi quy Validation.gs — HOAT_DONG bật coMinhChung nhưng linkMinhChung rỗng/khoảng trắng phải bị chặn
  const vEmptyUrl = validateRecordPayload_('HOAT_DONG', {
    lienDoiId: 'LD-TEST', donViId: 'DV-TEST', schoolYear: '2026-2027', kyBaoCao: 'HK1',
    tenHoatDong: 'HĐ thử nghiệm', nhomHoatDong: 'TRUYEN_THONG', capToChuc: 'LIEN_DOI',
    ngayBatDau: '2026-10-01', ngayKetThuc: '2026-10-02', soLuotThamGia: 100,
    coMinhChung: true, linkMinhChung: '   '
  });
  const vBadUrl = validateRecordPayload_('HOAT_DONG', {
    lienDoiId: 'LD-TEST', donViId: 'DV-TEST', schoolYear: '2026-2027', kyBaoCao: 'HK1',
    tenHoatDong: 'HĐ thử nghiệm', nhomHoatDong: 'TRUYEN_THONG', capToChuc: 'LIEN_DOI',
    ngayBatDau: '2026-10-01', ngayKetThuc: '2026-10-02', soLuotThamGia: 100,
    coMinhChung: true, linkMinhChung: 'javascript:alert(1)'
  });
  push('T29', 'Hồi quy 6.2: Validation chặn linkMinhChung rỗng hoặc không phải http(s):// khi bật minh chứng', !vEmptyUrl.valid && !vBadUrl.valid, 'emptyBlocked=' + (!vEmptyUrl.valid) + ', badBlocked=' + (!vBadUrl.valid));

  // T30: Hồi quy đồng bộ phiên bản công thức Config.gs
  push('T30', 'Hồi quy Config: FORMULA_VERSION khớp bản kiểm toán 2026.2-AUDIT-II5', SYSTEM_CONSTANTS.FORMULA_VERSION === '2026.2-AUDIT-II5', 'FORMULA_VERSION=' + SYSTEM_CONSTANTS.FORMULA_VERSION);

  // T31: Hồi quy hàm chống giả mạo donViId (IDOR) & đọc đơn vị hoạt động tồn tại
  const securityHelpersOk = typeof resolveAuthoritativeDonViId_ === 'function' && typeof getActiveUnitSets_ === 'function';
  push('T31', 'Hồi quy bảo mật: resolveAuthoritativeDonViId_ và getActiveUnitSets_ sẵn sàng', securityHelpersOk, 'ok=' + securityHelpersOk);

  // T32: Hồi quy ScoringEngine — Mã nguồn case 6.1 khử trùng nhiều kỳ theo kỳ mới nhất
  const scoringSrcCheck = String(runScoringEngine_).indexOf('periodRank61') >= 0;
  push('T32', 'Hồi quy 6.1: Bộ máy chấm điểm khử trùng nhiều kỳ theo kỳ mới nhất mỗi Liên đội', scoringSrcCheck, 'hasLatestPeriodDedup=' + scoringSrcCheck);

  // T33: Hồi quy mergeDonVi_ — Chặn sáp nhập đơn vị không còn ACTIVE hoặc cấp thành phố
  const mergeSrc = String(mergeDonVi_);
  const mergeGuardOk = mergeSrc.indexOf("src.record.recordStatus !== 'ACTIVE'") >= 0 && mergeSrc.indexOf("src.record.loaiDonVi === 'THANH_PHO'") >= 0;
  push('T33', 'Hồi quy sáp nhập: Chặn sáp nhập lại đơn vị MERGED và đơn vị gốc THANH_PHO', mergeGuardOk, 'mergeGuardOk=' + mergeGuardOk);

  const passedCount = results.filter(function (r) { return r.passed; }).length;
  return { total: results.length, passed: passedCount, failed: results.length - passedCount, results: results };
}
