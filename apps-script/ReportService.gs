/**
 * ReportService.gs
 * Giai đoạn 5 — Báo cáo sơ kết và tổng kết công tác Đội theo dữ liệu thực tế:
 * - Cấp Liên đội (LIEN_DOI), cấp xã/phường (XA_PHUONG) và toàn thành phố (THANH_PHO).
 * - Tổng hợp bảng thống kê, tỷ lệ, kết quả 08 chỉ số, so sánh cấp con,
 *   ưu điểm, hạn chế, khó khăn, kiến nghị và phương hướng (THUẦN TỪ DỮ LIỆU THỰC, không bịa số/thành tích).
 * - Xuất Google Docs (DOC), Word (.docx), PDF và Excel đa trang tính (.xlsx) vào Google Drive.
 */

const REPORT_TYPE_LABELS_ = {
  DAU_NAM: 'Báo cáo đầu năm học',
  GIUA_NAM: 'Báo cáo giữa năm học',
  SO_KET_HK1: 'Báo cáo sơ kết học kỳ I',
  TONG_KET_NAM: 'Báo cáo tổng kết năm học',
  CHUYEN_DE: 'Báo cáo chuyên đề công tác Đội',
  TONG_HOP_XA_PHUONG: 'Báo cáo tổng hợp cấp xã/phường',
  TONG_HOP_THANH_PHO: 'Báo cáo tổng hợp toàn thành phố',
  BANG_DIEM_8_CHI_SO: 'Bảng điểm tổng hợp 08 chỉ số',
  THONG_KE_THI_DUA: 'Báo cáo thống kê thi đua (chưa gán ngưỡng xếp loại)'
};

function getReportTypeLabel_(code) {
  return REPORT_TYPE_LABELS_[code] || ('Báo cáo ' + code);
}

function pctOrNull_(num, den) {
  if (num === null || num === undefined || den === null || den === undefined || den <= 0) return null;
  return round2_((num / den) * 100);
}

function checkReportScopeAccess_(user, phamVi, donViId, lienDoiId, recordId) {
  if (phamVi === 'LIEN_DOI') {
    const authDvId = resolveAuthoritativeDonViId_(lienDoiId || '', donViId || '');
    if (!canAccessLienDoi_(user, lienDoiId || '', authDvId)) {
      denyAccess_(user, 'BAO_CAO', recordId || '', 'Không có quyền truy cập báo cáo của Liên đội này.');
    }
  } else if (phamVi === 'XA_PHUONG') {
    if (!canAccessDonVi_(user, donViId || '')) {
      denyAccess_(user, 'BAO_CAO', recordId || '', 'Không có quyền truy cập báo cáo của đơn vị xã/phường này.');
    }
  } else {
    assertRole_(user, CITY_WIDE_READ_ROLES_, 'BAO_CAO');
  }
}

/**
 * Xây dựng dữ liệu báo cáo cấu trúc đầy đủ từ số liệu thực tế trong Google Sheets.
 * Không tự bịa số liệu, thành tích hay ngưỡng xếp loại thi đua.
 */
function buildStructuredReportData_(user, params) {
  const opts = params || {};
  const reportType = REPORT_TYPE_LABELS_[opts.loaiBaoCao] ? opts.loaiBaoCao : 'SO_KET_HK1';
  const phamVi = opts.phamVi || 'THANH_PHO';
  const donViId = opts.donViId || '';
  const lienDoiId = opts.lienDoiId || '';

  checkReportScopeAccess_(user, phamVi, donViId, lienDoiId, '');

  const mode = reportType === 'TONG_KET_NAM' ? 'OFFICIAL_LOCKED' : 'DRY_RUN';
  const allowedStatuses = mode === 'OFFICIAL_LOCKED'
    ? { APPROVED: true, LOCKED: true }
    : { SUBMITTED: true, UNDER_REVIEW: true, APPROVED: true, LOCKED: true };

  const score = runScoringEngine_({
    phamVi: phamVi,
    donViId: donViId,
    lienDoiId: lienDoiId,
    kyDanhGia: reportType,
    mode: mode
  }, user.email, false);

  const unitSets = getActiveUnitSets_();
  const activeWards = unitSets.donVis.filter(function (d) {
    if (d.loaiDonVi === 'THANH_PHO') return false;
    if (phamVi === 'XA_PHUONG' && donViId) return d.donViId === donViId;
    return true;
  });
  const wardSet = {};
  activeWards.forEach(function (d) { wardSet[d.donViId] = true; });

  const activeLDs = unitSets.lienDois.filter(function (l) {
    if (phamVi === 'LIEN_DOI' && lienDoiId) return l.lienDoiId === lienDoiId;
    if (phamVi === 'XA_PHUONG' && donViId) return l.donViId === donViId;
    return Boolean(wardSet[l.donViId]);
  });
  const ldSet = {};
  let totalChildren = 0;
  activeLDs.forEach(function (l) {
    ldSet[l.lienDoiId] = true;
    totalChildren += toNumber_(l.tongSoThieuNhi, 0);
  });

  const totalPlannedLD = phamVi === 'LIEN_DOI'
    ? activeLDs.length
    : sumBy_(activeWards, function (d) { return d.soLienDoiKeHoach; });

  const readScoped = function (tbl, stFilter) {
    const map = stFilter || allowedStatuses;
    return dbReadAll_(tbl).filter(function (r) {
      return r.recordStatus === 'ACTIVE' && ldSet[r.lienDoiId] && map[r.status];
    });
  };

  const tcRows = readScoped('TO_CHUC_DOI');
  const tgRows = readScoped('THAM_GIA');
  const hdRows = readScoped('HOAT_DONG');
  const rlRows = readScoped('REN_LUYEN');
  const htRows = readScoped('HO_TRO');
  const qteRows = readScoped('QUYEN_TRE_EM');
  const bvteRows = readScoped('BAO_VE_TRE_EM');
  const ktRows = readScoped('KIEM_TRA');
  const dmRows = readScoped('DOI_MOI');

  // Chống cộng trùng nhiều kỳ cho TO_CHUC_DOI (lấy kỳ mới nhất theo từng Liên đội)
  const periodRank = { DAU_NAM: 1, GIUA_NAM: 2, HK1: 3, HK2: 4, CA_NAM: 5 };
  const latestTCByLD = {};
  tcRows.forEach(function (r) {
    const prev = latestTCByLD[r.lienDoiId];
    const rank = periodRank[r.kyBaoCao] || 0;
    const prevRank = prev ? (periodRank[prev.kyBaoCao] || 0) : -1;
    if (!prev || rank > prevRank) latestTCByLD[r.lienDoiId] = r;
  });
  const latestTC = Object.keys(latestTCByLD).map(function (k) { return latestTCByLD[k]; });

  const totalDoiVien = latestTC.length > 0 ? sumBy_(latestTC, function (r) { return r.soDoiVien; }) : null;
  const totalNhiDong = latestTC.length > 0 ? sumBy_(latestTC, function (r) { return r.soNhiDong; }) : null;
  const totalChiDoi = latestTC.length > 0 ? sumBy_(latestTC, function (r) { return r.soChiDoi; }) : null;
  const totalChiDoiManh = latestTC.length > 0 ? sumBy_(latestTC, function (r) { return r.soChiDoiManh; }) : null;

  // Chống cộng trùng 2.1 (max theo Liên đội)
  const maxTGByLD = {};
  tgRows.forEach(function (r) {
    const v = toNumber_(r.soThieuNhiThamGiaDinhKy, 0);
    if (maxTGByLD[r.lienDoiId] === undefined || v > maxTGByLD[r.lienDoiId]) maxTGByLD[r.lienDoiId] = v;
  });
  const tgKeys = Object.keys(maxTGByLD);
  const totalThamGiaDK = tgKeys.length > 0 ? tgKeys.reduce(function (s, k) { return s + maxTGByLD[k]; }, 0) : null;

  // Sân chơi TW 2.2
  const pgSet = {};
  dbReadAll_('SAN_CHOI_TW').forEach(function (p) { if (p.recordStatus === 'ACTIVE') pgSet[p.sanChoiId] = true; });
  const sc22 = countCriterion22_(dbReadAll_('THAM_GIA_SAN_CHOI'), pgSet, ldSet, allowedStatuses);

  const rldvDK = rlRows.length > 0 ? sumBy_(rlRows, function (r) { return r.tongDoiVienDangKyRLDV; }) : null;
  const rldvHT = rlRows.length > 0 ? sumBy_(rlRows, function (r) { return r.soDoiVienHoanThanhRLDV; }) : null;
  const cnbhLD = rlRows.length > 0 ? sumBy_(rlRows, function (r) { return r.soChauNgoanBacHoCapLD; }) : null;

  const canHoTro = htRows.length > 0 ? sumBy_(htRows, function (r) { return r.tongThieuNhiKhoKhanCanHoTro; }) : null;
  const duocHoTro = htRows.length > 0 ? sumBy_(htRows, function (r) { return r.soThieuNhiDuocHoTro; }) : null;
  const tongKinhPhi = htRows.length > 0 ? sumBy_(htRows, function (r) { return r.tongGiaTriHoTroVND; }) : null;
  const congTrinhMN = htRows.length > 0 ? sumBy_(htRows, function (r) { return r.soCongTrinhMangNon; }) : null;

  const tongDienDan = qteRows.length > 0 ? sumBy_(qteRows, function (r) { return r.soDienDanTreEm; }) : null;
  const kienNghiTN = qteRows.length > 0 ? sumBy_(qteRows, function (r) { return r.soKienNghiTiepNhan; }) : null;
  const kienNghiGQ = qteRows.length > 0 ? sumBy_(qteRows, function (r) { return r.soKienNghiDaGiaiQuyet; }) : null;

  const tongChuyenDeBV = bvteRows.length > 0
    ? sumBy_(bvteRows, function (r) {
        return toNumber_(r.soChuyenDePhongChongXamHai, 0) + toNumber_(r.soChuyenDeAnToanMang, 0) + toNumber_(r.soChuyenDePhongChongDuoiNuoc, 0);
      })
    : null;

  const hasValidUrl = function (u) { return Boolean(String(u || '').trim()) && isSafeHttpUrl_(u); };
  const validEvidenceHD = hdRows.filter(function (r) { return toBoolean_(r.coMinhChung) && hasValidUrl(r.linkMinhChung); }).length;
  const daKhacPhuc = ktRows.filter(function (r) { return toBoolean_(r.daKhacPhuc); }).length;
  const unremediatedCount = ktRows.length - daKhacPhuc;
  const dmSo = dmRows.filter(function (r) { return r.linhVuc === 'CHUYEN_DOI_SO'; }).length;
  const dmNhanRong = dmRows.filter(function (r) { return toBoolean_(r.khaNangNhanRong); }).length;

  const tcLdSet = {};
  tcRows.forEach(function (r) { tcLdSet[r.lienDoiId] = true; });
  const missingLDNames = activeLDs.filter(function (l) { return !tcLdSet[l.lienDoiId]; }).map(function (l) { return l.tenLienDoi; });

  let pendingRevisionCount = 0;
  ['TO_CHUC_DOI', 'REN_LUYEN', 'HO_TRO', 'QUYEN_TRE_EM', 'BAO_VE_TRE_EM'].forEach(function (tbl) {
    dbReadAll_(tbl).forEach(function (r) {
      if (r.recordStatus === 'ACTIVE' && ldSet[r.lienDoiId] && r.status === 'NEED_REVISION') pendingRevisionCount++;
    });
  });

  const metrics = [
    { code: 'TC-01', label: 'Liên đội đang hoạt động / Kế hoạch', value: activeLDs.length, denominator: totalPlannedLD, ratioPercent: pctOrNull_(activeLDs.length, totalPlannedLD), unit: 'Liên đội', statusNote: 'Đã loại đơn vị MERGED' },
    { code: 'TC-02', label: 'Tổng số thiếu nhi trong phạm vi', value: totalChildren, denominator: null, ratioPercent: null, unit: 'em', statusNote: 'Từ bảng LIEN_DOI' },
    { code: 'TC-03', label: 'Tổng số đội viên và nhi đồng (kỳ mới nhất)', value: totalDoiVien !== null ? (totalDoiVien + totalNhiDong) : null, denominator: totalChildren, ratioPercent: totalDoiVien !== null ? pctOrNull_(totalDoiVien + totalNhiDong, totalChildren) : null, unit: 'em', statusNote: latestTC.length > 0 ? (totalDoiVien + ' đội viên, ' + totalNhiDong + ' nhi đồng') : 'Chưa cập nhật' },
    { code: 'TC-04', label: 'Chi đội đạt danh hiệu Chi đội mạnh', value: totalChiDoiManh, denominator: totalChiDoi, ratioPercent: pctOrNull_(totalChiDoiManh, totalChiDoi), unit: 'Chi đội', statusNote: latestTC.length > 0 ? 'Kỳ mới nhất' : 'Chưa cập nhật' },
    { code: 'TG-01', label: 'Thiếu nhi tham gia định kỳ (2.1)', value: totalThamGiaDK, denominator: totalChildren, ratioPercent: pctOrNull_(totalThamGiaDK, totalChildren), unit: 'em', statusNote: tgKeys.length > 0 ? 'Đã khử trùng nhiều kỳ' : 'Chưa cập nhật' },
    { code: 'TG-02', label: 'Lượt sân chơi TW lọc trùng (2.2)', value: sc22.rawCount > 0 ? sc22.dedupedCount : null, denominator: totalChildren, ratioPercent: sc22.rawCount > 0 ? pctOrNull_(sc22.dedupedCount, totalChildren) : null, unit: 'lượt', statusNote: sc22.rawCount > 0 ? ('Loại ' + sc22.duplicatesRemoved + ' lượt lặp cùng sân chơi') : 'Chưa cập nhật' },
    { code: 'RL-01', label: 'Đội viên hoàn thành RLĐV', value: rldvHT, denominator: rldvDK, ratioPercent: pctOrNull_(rldvHT, rldvDK), unit: 'đội viên', statusNote: rlRows.length > 0 ? (cnbhLD + ' CNBH cấp Liên đội') : 'Chưa cập nhật' },
    { code: 'HT-01', label: 'Thiếu nhi khó khăn được hỗ trợ', value: duocHoTro, denominator: canHoTro, ratioPercent: pctOrNull_(duocHoTro, canHoTro), unit: 'em', statusNote: htRows.length > 0 ? ('Kinh phí: ' + tongKinhPhi.toLocaleString('vi-VN') + 'đ · ' + congTrinhMN + ' CT Măng non') : 'Chưa cập nhật' },
    { code: 'QT-01', label: 'Kiến nghị trẻ em đã giải quyết', value: kienNghiGQ, denominator: kienNghiTN, ratioPercent: pctOrNull_(kienNghiGQ, kienNghiTN), unit: 'kiến nghị', statusNote: qteRows.length > 0 ? (tongDienDan + ' diễn đàn trẻ em') : 'Chưa cập nhật' },
    { code: 'BV-01', label: 'Chuyên đề bảo vệ trẻ em', value: tongChuyenDeBV, denominator: null, ratioPercent: null, unit: 'chuyên đề', statusNote: bvteRows.length > 0 ? (bvteRows.length + ' báo cáo hợp lệ') : 'Chưa cập nhật' },
    { code: 'HD-01', label: 'Hoạt động có minh chứng URL hợp lệ (6.2)', value: hdRows.length > 0 ? validEvidenceHD : null, denominator: hdRows.length > 0 ? hdRows.length : null, ratioPercent: hdRows.length > 0 ? pctOrNull_(validEvidenceHD, hdRows.length) : null, unit: 'hoạt động', statusNote: hdRows.length > 0 ? 'Bắt buộc http(s)://' : 'Chưa cập nhật' },
    { code: 'KT-01', label: 'Biên bản kiểm tra đã khắc phục (6.3)', value: ktRows.length > 0 ? daKhacPhuc : null, denominator: ktRows.length > 0 ? ktRows.length : null, ratioPercent: ktRows.length > 0 ? pctOrNull_(daKhacPhuc, ktRows.length) : null, unit: 'lượt', statusNote: ktRows.length > 0 ? ('Chưa khắc phục: ' + unremediatedCount) : 'Chưa cập nhật' },
    { code: 'DM-01', label: 'Mô hình đổi mới, sáng tạo', value: dmRows.length > 0 ? dmRows.length : null, denominator: null, ratioPercent: null, unit: 'mô hình', statusNote: dmRows.length > 0 ? ('Chuyển đổi số: ' + dmSo + ' · Nhân rộng: ' + dmNhanRong) : 'Chưa cập nhật' }
  ];

  // Bảng so sánh cấp con (TP -> xã/phường, xã/phường -> Liên đội)
  const childComparison = [];
  if (phamVi === 'THANH_PHO') {
    activeWards.forEach(function (dv) {
      const s = runScoringEngine_({ phamVi: 'XA_PHUONG', donViId: dv.donViId, mode: mode, kyDanhGia: reportType }, user.email, false);
      const dvChildren = sumBy_(unitSets.lienDois.filter(function (l) { return l.donViId === dv.donViId; }), function (l) { return l.tongSoThieuNhi; });
      childComparison.push({
        unitId: dv.donViId,
        unitCode: dv.maDonVi,
        unitName: dv.tenDonVi,
        childrenCount: dvChildren,
        achievedPoints: s.totalAchievedPoints,
        applicableMaxPoints: s.totalApplicableMaxPoints,
        finalScore100: s.finalScore100,
        noDataCount: s.noDataCriteriaCount,
        zeroExecutionCount: s.zeroExecutionCount || 0,
        dataNote: s.noDataCriteriaCount > 0 ? ('Thiếu/chờ N/A: ' + s.noDataCriteriaCount) : 'Đủ dữ liệu'
      });
    });
  } else if (phamVi === 'XA_PHUONG') {
    activeLDs.forEach(function (ld) {
      const s = runScoringEngine_({ phamVi: 'LIEN_DOI', lienDoiId: ld.lienDoiId, mode: mode, kyDanhGia: reportType }, user.email, false);
      childComparison.push({
        unitId: ld.lienDoiId,
        unitCode: ld.maLienDoi,
        unitName: ld.tenLienDoi,
        childrenCount: toNumber_(ld.tongSoThieuNhi, 0),
        achievedPoints: s.totalAchievedPoints,
        applicableMaxPoints: s.totalApplicableMaxPoints,
        finalScore100: s.finalScore100,
        noDataCount: s.noDataCriteriaCount,
        zeroExecutionCount: s.zeroExecutionCount || 0,
        dataNote: s.noDataCriteriaCount > 0 ? ('Thiếu/chờ N/A: ' + s.noDataCriteriaCount) : 'Đủ dữ liệu'
      });
    });
  }
  childComparison.sort(function (a, b) { return b.finalScore100 - a.finalScore100; });

  // Thu thập tiêu chí thực tế cho Ưu điểm / Hạn chế / Khó khăn
  const allCriteria = [];
  (score.indicators || []).forEach(function (ind) {
    (ind.criteria || []).forEach(function (c) { allCriteria.push(c); });
  });
  const strong = allCriteria.filter(function (c) { return c.dataStatus === 'HAS_DATA' && c.ratioPercent !== null && c.ratioPercent >= 80; })
    .sort(function (a, b) { return (b.ratioPercent || 0) - (a.ratioPercent || 0); }).slice(0, 6);
  const weak = allCriteria.filter(function (c) { return c.dataStatus === 'ZERO_EXECUTION' || (c.dataStatus === 'HAS_DATA' && c.ratioPercent !== null && c.ratioPercent < 60); }).slice(0, 6);
  const noData = allCriteria.filter(function (c) { return c.dataStatus === 'NO_DATA'; });
  const pendingNA = allCriteria.filter(function (c) { return c.dataStatus === 'NA_PENDING_CONFIRMATION'; });

  const selectedWard = phamVi === 'XA_PHUONG' ? activeWards[0] : null;
  const selectedLD = phamVi === 'LIEN_DOI' ? activeLDs[0] : null;
  const scopeLabel = phamVi === 'THANH_PHO'
    ? 'Toàn Thành phố Cần Thơ'
    : (phamVi === 'XA_PHUONG' ? (selectedWard ? selectedWard.tenDonVi : 'Xã/Phường') : (selectedLD ? selectedLD.tenLienDoi : 'Liên đội'));
  const orgHeader = phamVi === 'THANH_PHO'
    ? 'HỘI ĐỒNG ĐỘI THÀNH PHỐ CẦN THƠ'
    : (phamVi === 'XA_PHUONG' ? ('HỘI ĐỒNG ĐỘI ' + scopeLabel.toUpperCase()) : scopeLabel.toUpperCase());
  const signerTitle = phamVi === 'THANH_PHO'
    ? 'TM. HỘI ĐỒNG ĐỘI THÀNH PHỐ CẦN THƠ'
    : (phamVi === 'XA_PHUONG' ? 'TM. HỘI ĐỒNG ĐỘI XÃ / PHƯỜNG' : 'TM. BAN CHỈ HUY LIÊN ĐỘI');

  const strengths = strong.length > 0
    ? strong.map(function (c) { return 'Tiêu chí ' + c.code + ': đạt ' + c.numerator + '/' + c.denominator + ' (' + c.ratioPercent + '%), ghi nhận ' + c.actualScore + '/' + c.maxPoints + ' điểm.'; })
    : ['Chưa có tiêu chí nào đạt từ 80% trở lên trong phạm vi dữ liệu đã ghi nhận (không suy diễn thêm thành tích).'];
  if (tongKinhPhi !== null && tongKinhPhi > 0) {
    strengths.push('Hỗ trợ thiếu nhi khó khăn: ' + duocHoTro + ' em với tổng nguồn lực ' + tongKinhPhi.toLocaleString('vi-VN') + ' đồng.');
  }

  const limitations = weak.map(function (c) {
    return c.dataStatus === 'ZERO_EXECUTION'
      ? ('Tiêu chí ' + c.code + ': có dữ liệu báo cáo nhưng kết quả bằng 0 (' + c.numerator + '/' + c.denominator + '), chưa phát sinh điểm.')
      : ('Tiêu chí ' + c.code + ': tỷ lệ thực hiện còn thấp (' + c.ratioPercent + '%, đạt ' + c.actualScore + '/' + c.maxPoints + ' điểm).');
  });
  if (unremediatedCount > 0) limitations.push('Còn ' + unremediatedCount + ' biên bản kiểm tra chưa hoàn tất khắc phục hạn chế (tiêu chí 6.3).');
  if (pendingRevisionCount > 0) limitations.push('Hiện có ' + pendingRevisionCount + ' bản ghi đang bị yêu cầu bổ sung (NEED_REVISION).');
  if (limitations.length === 0) limitations.push('Chưa ghi nhận tiêu chí nào có tỷ lệ dưới 60% hoặc kết quả thực hiện bằng 0.');

  const difficulties = [];
  if (noData.length > 0) difficulties.push('Còn ' + noData.length + ' tiêu chí chưa có dữ liệu (' + noData.map(function (c) { return c.code; }).join(', ') + '); không tự động miễn điểm.');
  if (pendingNA.length > 0) difficulties.push('Còn ' + pendingNA.length + ' tiêu chí mẫu số bằng 0 chờ Hội đồng Đội TP xác nhận N/A (' + pendingNA.map(function (c) { return c.code; }).join(', ') + ').');
  if (missingLDNames.length > 0) difficulties.push('Còn ' + missingLDNames.length + ' Liên đội chưa hoàn tất cập nhật hồ sơ tổ chức Đội.');
  difficulties.push('Một số trọng số chi tiết, ngưỡng xếp loại thi đua và nội dung tiêu chí 2.3 (PC-07) đang chờ văn bản gốc từ Hội đồng Đội TP.');

  const recommendations = phamVi === 'LIEN_DOI'
    ? ['Đề nghị Hội đồng Đội xã/phường và Ban Giám hiệu hỗ trợ kiểm duyệt kịp thời số liệu đã gửi.', 'Đề nghị Hội đồng Đội TP sớm ban hành hướng dẫn chính thức tiêu chí 2.3 (PC-07) và quy trình xác nhận N/A.']
    : (phamVi === 'XA_PHUONG'
      ? ['Đề nghị Ban Giám hiệu chỉ đạo GV TPT rà soát minh chứng http(s):// và cập nhật các bản ghi còn thiếu.', 'Đề nghị Hội đồng Đội TP xác nhận danh mục sân chơi TW (2.2), tiêu chí 2.3 (PC-07) và thời hạn báo cáo.']
      : ['Đề nghị Hội đồng Đội TW thống nhất danh mục sân chơi chính thức phục vụ đối chiếu tiêu chí 2.2.', 'Đề nghị các xã/phường đôn đốc Liên đội hoàn thiện dữ liệu, xử lý dứt điểm bản ghi NEED_REVISION trước kỳ khóa số liệu.']);

  const directions = reportType === 'TONG_KET_NAM'
    ? ['Hoàn thiện khóa số liệu lưu trữ năm học ' + score.schoolYear + '.', 'Nhân rộng các mô hình đổi mới, chuyển đổi số hiệu quả.', 'Khắc phục dứt điểm các hạn chế sau kiểm tra và chuẩn bị bàn giao năm học mới.']
    : ['Bổ sung đầy đủ dữ liệu cho các tiêu chí chưa nhập và minh chứng hợp lệ.', 'Đẩy mạnh hoạt động định kỳ, sân chơi TW và công tác chăm lo, bảo vệ trẻ em.', 'Hỗ trợ trực tiếp các đơn vị có tỷ lệ thấp hoặc chưa khắc phục biên bản kiểm tra.', 'Rà soát hồ sơ đề nghị xác nhận N/A (nếu có) đúng nguyên tắc Mục II.5.'];

  const label = getReportTypeLabel_(reportType);
  return {
    reportType: reportType,
    reportTypeLabel: label,
    title: label.toUpperCase() + ' — ' + scopeLabel.toUpperCase(),
    schoolYear: score.schoolYear,
    phamVi: phamVi,
    scopeLabel: scopeLabel,
    donViId: donViId,
    lienDoiId: lienDoiId,
    organizationHeader: orgHeader,
    signerTitle: signerTitle,
    mode: mode,
    modeLabel: mode === 'OFFICIAL_LOCKED' ? 'Chính thức (chỉ APPROVED/LOCKED)' : 'Sơ kết / Tạm tính (gồm đã nộp)',
    generatedAt: nowIso_(),
    generatedBy: user.email,
    score: score,
    metrics: metrics,
    childComparison: childComparison,
    missingLienDoiNames: missingLDNames,
    pendingRevisionCount: pendingRevisionCount,
    unremediatedInspectionCount: unremediatedCount,
    coThieuDuLieu: missingLDNames.length > 0 || score.noDataCriteriaCount > 0,
    sections: {
      opening: 'Thực hiện chương trình công tác Đội và phong trào thiếu nhi năm học ' + score.schoolYear + ', ' + scopeLabel + ' báo cáo ' + label.toLowerCase() + ' trên cơ sở số liệu thực tế từ hệ thống (không bịa đặt số liệu, không tự gán ngưỡng xếp loại thi đua).',
      strengths: strengths,
      limitations: limitations,
      difficulties: difficulties,
      recommendations: recommendations,
      directions: directions
    }
  };
}

function generateReport_(user, params) {
  const opts = params || {};
  const structured = buildStructuredReportData_(user, opts);
  const now = nowIso_();
  const autoNarrative = [
    structured.sections.opening,
    '',
    'III. ƯU ĐIỂM',
    structured.sections.strengths.map(function (s) { return '- ' + s; }).join('\n'),
    '',
    'IV. HẠN CHẾ, TỒN TẠI',
    structured.sections.limitations.map(function (s) { return '- ' + s; }).join('\n'),
    '',
    'V. KHÓ KHĂN, VƯỚNG MẮC',
    structured.sections.difficulties.map(function (s) { return '- ' + s; }).join('\n'),
    '',
    'VI. KIẾN NGHỊ, ĐỀ XUẤT',
    structured.sections.recommendations.map(function (s) { return '- ' + s; }).join('\n'),
    '',
    'VII. PHƯƠNG HƯỚNG, NHIỆM VỤ TRỌNG TÂM',
    structured.sections.directions.map(function (s) { return '- ' + s; }).join('\n')
  ].join('\n');

  const userBody = normalizeText_(opts.phanBThuyetMinh);
  const reportRecord = {
    baoCaoId: generateId_('BC'),
    loaiBaoCao: structured.reportType,
    tieuDe: normalizeText_(opts.tieuDe) || (structured.reportTypeLabel + ' — ' + structured.scopeLabel + ' (' + structured.schoolYear + ')'),
    schoolYear: structured.schoolYear,
    donViId: structured.donViId || '',
    lienDoiId: structured.lienDoiId || '',
    phamVi: structured.phamVi,
    phanASoLieuJson: JSON.stringify(structured),
    phanBThuyetMinh: userBody || autoNarrative,
    nguonDuThao: opts.nguonDuThao === 'AI_DRAFT' ? 'AI_DRAFT' : 'USER',
    coThieuDuLieu: structured.coThieuDuLieu,
    ghiChuThieuDuLieu: structured.coThieuDuLieu
      ? ('Còn ' + structured.score.noDataCriteriaCount + ' tiêu chí chưa đủ dữ liệu / chờ xác nhận N/A.')
      : 'Đầy đủ dữ liệu đầu vào tại thời điểm tổng hợp.',
    status: 'DRAFT',
    recordStatus: 'ACTIVE',
    createdBy: user.email,
    createdAt: now,
    updatedBy: user.email,
    updatedAt: now,
    submittedAt: '',
    reviewedBy: '',
    reviewNote: '',
    approvedBy: '',
    approvedAt: '',
    lockedBy: '',
    lockedAt: '',
    unlockReason: '',
    version: 1
  };

  withWriteLock_(function () {
    dbBatchInsert_('BAO_CAO', [reportRecord]);
  });
  logAuditChange_(user, 'CREATE', 'BAO_CAO', reportRecord.baoCaoId, null, reportRecord, '', 'Tạo báo cáo ' + structured.reportType + ' (' + structured.phamVi + ')');
  return reportRecord;
}

/**
 * Dự thảo thuyết minh Phần B bằng Gemini API (chỉ đọc GEMINI_API_KEY từ Script Properties phía server).
 */
function draftReportNarrativeWithAi_(user, baoCaoId) {
  if (isAuditorOnly_(user)) {
    denyAccess_(user, 'BAO_CAO', baoCaoId, 'Cán bộ kiểm tra chỉ có quyền xem, không chỉnh sửa dự thảo báo cáo.');
  }
  const apiKey = PropertiesService.getScriptProperties().getProperty(SYSTEM_CONSTANTS.PROPS_KEYS.GEMINI_API_KEY);
  if (!apiKey) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trong Script Properties nên chưa thể tạo dự thảo tự động.');
  }
  const found = dbFindById_('BAO_CAO', baoCaoId);
  if (!found) throw new Error('Không tìm thấy báo cáo ' + baoCaoId + '.');
  const bc = found.record;
  if (bc.status === 'LOCKED') throw new Error('Báo cáo đã khóa số liệu (LOCKED), không thể cập nhật dự thảo.');
  checkReportScopeAccess_(user, bc.phamVi, bc.donViId || '', bc.lienDoiId || '', baoCaoId);
  if (bc.phamVi === 'THANH_PHO' && !hasRole_(user, CITY_ADMIN_ROLES_)) {
    denyAccess_(user, 'BAO_CAO', baoCaoId, 'Chỉ quản trị thành phố được cập nhật dự thảo báo cáo cấp thành phố.');
  }

  const parsed = safeJsonParse_(bc.phanASoLieuJson, {});
  const score = parsed.score || parsed;
  const summaryLines = (score.indicators || []).map(function (ind) {
    const missing = (ind.criteria || []).filter(function (c) {
      return c.dataStatus === 'NO_DATA' || c.dataStatus === 'NA_PENDING_CONFIRMATION';
    }).length;
    return '- Chỉ số ' + ind.indicatorCode + ' (' + ind.indicatorName + '): '
      + ind.achievedPoints + '/' + ind.applicableMaxPoints + ' điểm'
      + (missing > 0 ? (' [còn ' + missing + ' tiêu chí Chưa cập nhật]') : '');
  }).join('\n');

  const prompt = [
    'Bạn là chuyên viên tổng hợp công tác Đội TNTP Hồ Chí Minh TP Cần Thơ.',
    'Hãy biên tập lại Phần B (thuyết minh hành chính) cho: ' + bc.tieuDe + '.',
    'Số liệu thực tế (KHÔNG bịa số, KHÔNG tự đặt xếp loại thi đua):',
    'Điểm quy đổi thang 100: ' + (score.finalScore100 !== undefined ? score.finalScore100 : 'Chưa cập nhật'),
    summaryLines,
    'Trình bày đủ các mục: Ưu điểm, Hạn chế, Khó khăn, Kiến nghị, Phương hướng. Tối đa 300 từ.'
  ].join('\n');

  const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(apiKey);
  const response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 800 }
    })
  });

  if (response.getResponseCode() !== 200) {
    throw new Error('Dịch vụ AI trả về mã lỗi ' + response.getResponseCode() + '. Vui lòng thử lại sau hoặc nhập tay Phần B.');
  }

  const body = safeJsonParse_(response.getContentText(), {});
  const text = (((body.candidates || [])[0] || {}).content || {}).parts
    ? body.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join('').trim()
    : '';
  if (!text) throw new Error('Không nhận được nội dung dự thảo hợp lệ từ dịch vụ AI.');

  return withWriteLock_(function () {
    const fresh = dbFindById_('BAO_CAO', baoCaoId);
    const oldSnap = clonePlain_(fresh.record);
    fresh.record.phanBThuyetMinh = text;
    fresh.record.nguonDuThao = 'AI_DRAFT';
    fresh.record.updatedBy = user.email;
    fresh.record.updatedAt = nowIso_();
    fresh.record.version = toNumber_(fresh.record.version, 1) + 1;
    dbUpsert_('BAO_CAO', fresh.record);
    logAuditChange_(user, 'UPDATE', 'BAO_CAO', baoCaoId, oldSnap, fresh.record, 'Dự thảo AI cần cán bộ rà soát trước khi trình duyệt', 'Sinh dự thảo Phần B bằng AI');
    return fresh.record;
  });
}

/**
 * Xuất báo cáo sang Google Docs (DOC), Word (DOCX), PDF hoặc Excel (.xlsx) đa trang tính trên Google Drive.
 */
function exportReportToDrive_(user, baoCaoId, format) {
  assertReadTable_(user, 'BAO_CAO');
  const found = dbFindById_('BAO_CAO', baoCaoId);
  if (!found) throw new Error('Không tìm thấy báo cáo ' + baoCaoId + '.');
  const bc = found.record;
  checkReportScopeAccess_(user, bc.phamVi, bc.donViId || '', bc.lienDoiId || '', baoCaoId);

  const fmt = String(format || 'PDF').toUpperCase();
  const parsed = safeJsonParse_(bc.phanASoLieuJson, {});
  const isStructured = Boolean(parsed && parsed.score && parsed.sections);
  const structured = isStructured
    ? parsed
    : {
        reportType: bc.loaiBaoCao,
        title: bc.tieuDe,
        schoolYear: bc.schoolYear,
        phamVi: bc.phamVi,
        scopeLabel: bc.phamVi,
        organizationHeader: 'HỘI ĐỒNG ĐỘI THÀNH PHỐ CẦN THƠ',
        signerTitle: 'TM. HỘI ĐỒNG ĐỘI THÀNH PHỐ CẦN THƠ',
        modeLabel: bc.status,
        score: parsed,
        metrics: [],
        childComparison: [],
        sections: { opening: '', strengths: [], limitations: [], difficulties: [], recommendations: [], directions: [] }
      };
  const score = structured.score || {};

  const folderId = PropertiesService.getScriptProperties().getProperty(SYSTEM_CONSTANTS.PROPS_KEYS.EXPORT_FOLDER_ID);
  const folder = folderId ? DriveApp.getFolderById(folderId) : DriveApp.getRootFolder();

  if (fmt === 'DOC' || fmt === 'DOCX' || fmt === 'PDF') {
    const doc = DocumentApp.create(bc.tieuDe);
    const body = doc.getBody();
    body.appendParagraph(structured.organizationHeader).setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph(bc.tieuDe).setHeading(DocumentApp.ParagraphHeading.HEADING1);
    body.appendParagraph('Loại báo cáo: ' + getReportTypeLabel_(bc.loaiBaoCao) + ' | Năm học: ' + bc.schoolYear + ' | Trạng thái: ' + bc.status);
    body.appendParagraph('Chế độ tổng hợp: ' + (structured.modeLabel || bc.status));
    if (structured.sections && structured.sections.opening) {
      body.appendParagraph(structured.sections.opening);
    }

    if (structured.metrics && structured.metrics.length > 0) {
      body.appendParagraph('I. BẢNG THỐNG KÊ SỐ LIỆU THỰC TẾ').setHeading(DocumentApp.ParagraphHeading.HEADING2);
      const mRows = [['Mã', 'Chỉ tiêu thống kê', 'Kết quả / Mẫu số', 'Tỷ lệ (%)', 'Ghi chú']];
      structured.metrics.forEach(function (m) {
        const valText = m.value !== null && m.value !== undefined
          ? (m.denominator !== null && m.denominator !== undefined ? (m.value + ' / ' + m.denominator) : String(m.value))
          : 'Chưa cập nhật';
        mRows.push([m.code, m.label, valText, m.ratioPercent !== null && m.ratioPercent !== undefined ? (m.ratioPercent + '%') : '—', m.statusNote || '']);
      });
      body.appendTable(mRows);
    }

    body.appendParagraph('II. KẾT QUẢ THỰC HIỆN 08 CHỈ SỐ ĐÁNH GIÁ (1.1 – 8.3)').setHeading(DocumentApp.ParagraphHeading.HEADING2);
    body.appendParagraph('Điểm quy đổi thang 100: ' + (score.finalScore100 !== undefined ? score.finalScore100 : 'Chưa cập nhật') + ' | ' + (score.ii5Summary || ''));
    const rows = [['Chỉ số', 'Tên chỉ số', 'Điểm đạt', 'Áp dụng', 'Tình trạng dữ liệu']];
    (score.indicators || []).forEach(function (ind) {
      const hasMissing = (ind.criteria || []).some(function (c) {
        return c.dataStatus === 'NO_DATA' || c.dataStatus === 'NA_PENDING_CONFIRMATION';
      });
      rows.push([String(ind.indicatorCode), String(ind.indicatorName), String(ind.achievedPoints), String(ind.applicableMaxPoints), hasMissing ? 'Chưa đủ căn cứ' : 'Đủ dữ liệu']);
    });
    body.appendTable(rows);
    body.appendParagraph('Lưu ý: Không tự động miễn điểm vì thiếu dữ liệu; tiêu chí 2.3 (PC-07) đang chờ văn bản gốc từ Hội đồng Đội TP.');

    if (structured.childComparison && structured.childComparison.length > 0) {
      body.appendParagraph('TỔNG HỢP THEO ĐƠN VỊ TRỰC THUỘC').setHeading(DocumentApp.ParagraphHeading.HEADING3);
      const cmpRows = [['STT', 'Đơn vị', 'Thiếu nhi', 'Điểm đạt', 'Thang 100', 'Ghi chú']];
      structured.childComparison.forEach(function (r, idx) {
        cmpRows.push([String(idx + 1), r.unitName, String(r.childrenCount), r.achievedPoints + '/' + r.applicableMaxPoints, String(r.finalScore100), r.dataNote]);
      });
      body.appendTable(cmpRows);
    }

    if (structured.sections && structured.sections.strengths && structured.sections.strengths.length > 0) {
      const addList = function (heading, arr) {
        body.appendParagraph(heading).setHeading(DocumentApp.ParagraphHeading.HEADING2);
        (arr || []).forEach(function (line) { body.appendListItem(line); });
      };
      addList('III. ƯU ĐIỂM', structured.sections.strengths);
      addList('IV. HẠN CHẾ, TỒN TẠI', structured.sections.limitations);
      addList('V. KHÓ KHĂN, VƯỚNG MẮC', structured.sections.difficulties);
      addList('VI. KIẾN NGHỊ, ĐỀ XUẤT', structured.sections.recommendations);
      addList('VII. PHƯƠNG HƯỚNG, NHIỆM VỤ TRỌNG TÂM', structured.sections.directions);
    } else {
      body.appendParagraph('B. NỘI DUNG THUYẾT MINH').setHeading(DocumentApp.ParagraphHeading.HEADING2);
      body.appendParagraph(bc.phanBThuyetMinh || 'Chưa cập nhật nội dung thuyết minh.');
    }

    if (bc.nguonDuThao === 'AI_DRAFT') {
      body.appendParagraph('Lưu ý: Nội dung có sử dụng dự thảo tự động, cần cán bộ rà soát trước khi phê duyệt.');
    }
    body.appendParagraph('\n' + structured.signerTitle + '\n(Ký tên, đóng dấu)');
    doc.saveAndClose();

    const docFile = DriveApp.getFileById(doc.getId());
    docFile.moveTo(folder);

    if (fmt === 'PDF') {
      const pdfBlob = docFile.getAs('application/pdf').setName(bc.tieuDe + '.pdf');
      const pdfFile = folder.createFile(pdfBlob);
      docFile.setTrashed(true);
      logAudit_({ userId: user.userId, userEmail: user.email, userRole: user.roles.join(','), action: 'EXPORT', tableName: 'BAO_CAO', recordId: baoCaoId, summary: 'Xuất PDF báo cáo ' + bc.tieuDe });
      return { fileId: pdfFile.getId(), name: pdfFile.getName(), url: pdfFile.getUrl(), format: 'PDF' };
    }
    if (fmt === 'DOCX') {
      const docxUrl = 'https://docs.google.com/document/d/' + doc.getId() + '/export?format=docx';
      logAudit_({ userId: user.userId, userEmail: user.email, userRole: user.roles.join(','), action: 'EXPORT', tableName: 'BAO_CAO', recordId: baoCaoId, summary: 'Xuất Word (.docx) báo cáo ' + bc.tieuDe });
      return { fileId: doc.getId(), name: bc.tieuDe + '.docx', url: docxUrl, format: 'DOCX' };
    }
    logAudit_({ userId: user.userId, userEmail: user.email, userRole: user.roles.join(','), action: 'EXPORT', tableName: 'BAO_CAO', recordId: baoCaoId, summary: 'Xuất Google Docs báo cáo ' + bc.tieuDe });
    return { fileId: docFile.getId(), name: docFile.getName(), url: docFile.getUrl(), format: 'DOC' };
  }

  // Xuất Excel (.xlsx) đa trang tính
  const tempSS = SpreadsheetApp.create(bc.tieuDe);
  const sh1 = tempSS.getActiveSheet();
  sh1.setName('08ChiSo');
  const exportRows = [['Mã chỉ số', 'Tên chỉ số', 'Điểm đạt', 'Điểm tối đa áp dụng', 'Tình trạng dữ liệu']];
  (score.indicators || []).forEach(function (ind) {
    const hasMissing = (ind.criteria || []).some(function (c) {
      return c.dataStatus === 'NO_DATA' || c.dataStatus === 'NA_PENDING_CONFIRMATION';
    });
    exportRows.push([sanitizeSheetCell_(ind.indicatorCode), sanitizeSheetCell_(ind.indicatorName), toNumber_(ind.achievedPoints, 0), toNumber_(ind.applicableMaxPoints, 0), hasMissing ? 'Chưa đủ căn cứ' : 'Đủ dữ liệu']);
  });
  exportRows.push(['TỔNG', 'Điểm quy đổi thang 100 (làm tròn 1 số lẻ)', toNumber_(score.finalScore100, 0), toNumber_(score.totalApplicableMaxPoints, 0), bc.coThieuDuLieu ? 'Chưa đủ căn cứ' : 'Đủ dữ liệu']);
  sh1.getRange(1, 1, exportRows.length, exportRows[0].length).setValues(exportRows);
  sh1.getRange(1, 1, 1, exportRows[0].length).setBackground('#123B64').setFontColor('#FFFFFF').setFontWeight('bold');

  if (structured.metrics && structured.metrics.length > 0) {
    const sh2 = tempSS.insertSheet('ThongKe');
    const mRows = [['Mã', 'Chỉ tiêu thống kê', 'Kết quả', 'Mẫu số', 'Tỷ lệ (%)', 'Đơn vị', 'Ghi chú']];
    structured.metrics.forEach(function (m) {
      mRows.push([sanitizeSheetCell_(m.code), sanitizeSheetCell_(m.label), m.value === null ? 'Chưa cập nhật' : m.value, m.denominator === null ? '' : m.denominator, m.ratioPercent === null ? '' : m.ratioPercent, sanitizeSheetCell_(m.unit), sanitizeSheetCell_(m.statusNote)]);
    });
    sh2.getRange(1, 1, mRows.length, mRows[0].length).setValues(mRows);
    sh2.getRange(1, 1, 1, mRows[0].length).setBackground('#123B64').setFontColor('#FFFFFF').setFontWeight('bold');
  }

  if (structured.childComparison && structured.childComparison.length > 0) {
    const sh3 = tempSS.insertSheet('SoSanhDonVi');
    const cRows = [['STT', 'Mã đơn vị', 'Tên đơn vị', 'Thiếu nhi', 'Điểm đạt', 'Áp dụng', 'Thang 100', 'Thiếu/Chờ N/A', 'Ghi chú']];
    structured.childComparison.forEach(function (r, idx) {
      cRows.push([idx + 1, sanitizeSheetCell_(r.unitCode), sanitizeSheetCell_(r.unitName), r.childrenCount, r.achievedPoints, r.applicableMaxPoints, r.finalScore100, r.noDataCount, sanitizeSheetCell_(r.dataNote)]);
    });
    sh3.getRange(1, 1, cRows.length, cRows[0].length).setValues(cRows);
    sh3.getRange(1, 1, 1, cRows[0].length).setBackground('#123B64').setFontColor('#FFFFFF').setFontWeight('bold');
  }

  SpreadsheetApp.flush();
  const xlsxUrl = 'https://docs.google.com/spreadsheets/d/' + tempSS.getId() + '/export?format=xlsx';
  DriveApp.getFileById(tempSS.getId()).moveTo(folder);
  logAudit_({ userId: user.userId, userEmail: user.email, userRole: user.roles.join(','), action: 'EXPORT', tableName: 'BAO_CAO', recordId: baoCaoId, summary: 'Xuất Excel (.xlsx) báo cáo ' + bc.tieuDe });
  return { fileId: tempSS.getId(), name: bc.tieuDe + '.xlsx', url: xlsxUrl, format: 'XLSX' };
}
