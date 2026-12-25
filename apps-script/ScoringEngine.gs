/**
 * ScoringEngine.gs
 * Bộ máy tính điểm độc lập cho 08 chỉ số (1.1 – 8.3, tổng 100 điểm).
 * Tuân thủ tuyệt đối nguyên tắc nguồn & Mục II.5:
 * 1. Tỷ lệ tính trên tổng đối tượng toàn phạm vi, KHÔNG lấy trung bình điểm các Liên đội.
 * 2. Tiêu chí 2.1: chống cộng trùng nhiều kỳ cùng Liên đội (lấy max mỗi Liên đội).
 * 3. Tiêu chí 2.2: lọc trùng 1 trẻ = 1 lượt trong CÙNG sân chơi, KHÔNG lọc trùng giữa các sân chơi khác nhau.
 * 4. Phân biệt rõ: NO_DATA (chưa nhập) ≠ ZERO_EXECUTION (không thực hiện, 0đ) ≠ NA_PENDING_CONFIRMATION (mẫu 0, chờ TP) ≠ NA_CONFIRMED (TP đã xác nhận loại trừ).
 * 5. KHÔNG tự động miễn điểm vì thiếu dữ liệu.
 * 6. N/A phải do Hội đồng Đội TP xác nhận; điểm tối đa bị loại trừ KHÔNG tự chuyển sang tiêu chí khác (Mục II.5).
 * 7. Điểm cuối cùng = (Tổng điểm đạt / Tổng điểm tối đa phần áp dụng) * 100, làm tròn 1 chữ số thập phân.
 * 8. Đính kèm explanation trace từng bước cho cán bộ thành phố kiểm tra mọi phép tính.
 */

function countCriterion22_(records, validPlaygroundSet, validLienDoiSet, allowedStatuses) {
  const uniqueKeys = {};
  const byPlayground = {};
  let rawCount = 0;
  let dedupedCount = 0;

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (r.recordStatus !== 'ACTIVE') continue;
    if (!allowedStatuses[r.status]) continue;
    if (!validPlaygroundSet[r.sanChoiId]) continue;
    if (!validLienDoiSet[r.lienDoiId]) continue;
    rawCount++;
    // Khóa lọc trùng: sanChoiId + maHocSinhAnDanh chuẩn hóa (chống trùng khi chuyển trường trong cùng sân chơi)
    const key = String(r.sanChoiId) + '::' + normalizeKey_(r.maHocSinhAnDanh);
    if (!uniqueKeys[key]) {
      uniqueKeys[key] = true;
      dedupedCount++;
      byPlayground[r.sanChoiId] = (byPlayground[r.sanChoiId] || 0) + 1;
    }
  }
  return {
    rawCount: rawCount,
    dedupedCount: dedupedCount,
    duplicatesRemoved: rawCount - dedupedCount,
    byPlayground: byPlayground
  };
}

function calcRatioCriterion_(cfg, numerator, denominator, hasRecords, naConfirm, note, meta) {
  const m = meta || {};
  const sourceTables = m.sourceTables || [];
  const validRecordsCount = toNumber_(m.validRecordsCount, 0);
  const dedupNote = m.dedupNote || '';
  const unitReportedNoTarget = Boolean(m.unitReportedNoTarget);
  const thr = cfg.threshold > 0 ? cfg.threshold : 100;

  // 1. NA_CONFIRMED — TP đã xác nhận theo Mục II.5
  if (naConfirm && naConfirm.confirmed) {
    const reason = naConfirm.reason || 'Hội đồng Đội TP xác nhận không có đối tượng áp dụng.';
    return {
      code: cfg.code,
      indicatorCode: cfg.ind,
      maxPoints: cfg.max,
      numerator: 0,
      denominator: 0,
      ratioPercent: null,
      thresholdForMaxPoints: thr,
      rawScore: 0,
      actualScore: 0,
      dataStatus: 'NA_CONFIRMED',
      confirmationStatus: 'CONFIRMED',
      exclusionReason: reason,
      isPendingSpec: Boolean(cfg.pending),
      note: 'Phần điểm tối đa bị loại trừ theo Mục II.5, KHÔNG tự chuyển sang tiêu chí khác.',
      explanation: {
        sourceTables: sourceTables,
        validRecordsCount: validRecordsCount,
        dedupNote: dedupNote,
        unitReportedNoTarget: unitReportedNoTarget,
        ii5RuleStatus: 'EXCLUDED_NA_CONFIRMED_NO_TRANSFER',
        ii5RuleMessage: 'Áp dụng Mục II.5: loại trừ ' + cfg.max + ' điểm tối đa khỏi tổng điểm áp dụng; KHÔNG tự chuyển sang tiêu chí khác.',
        steps: [
          'Bước 1: Đọc nguồn ' + sourceTables.join(', ') + ' (' + validRecordsCount + ' bản ghi hợp lệ).',
          'Bước 2: Hội đồng Đội TP đã xác nhận N/A (lý do: ' + reason + ').',
          'Bước 3: Áp dụng Mục II.5 -> loại trừ ' + cfg.max + ' điểm tối đa khỏi mẫu quy đổi.',
          'Bước 4: Điểm loại trừ KHÔNG tự chuyển sang tiêu chí khác.'
        ]
      }
    };
  }

  // 2. NO_DATA — Dữ liệu chưa nhập (KHÔNG tự động miễn điểm)
  if (!hasRecords || numerator === null || denominator === null) {
    return {
      code: cfg.code,
      indicatorCode: cfg.ind,
      maxPoints: cfg.max,
      numerator: null,
      denominator: null,
      ratioPercent: null,
      thresholdForMaxPoints: thr,
      rawScore: 0,
      actualScore: 0,
      dataStatus: 'NO_DATA',
      confirmationStatus: 'PENDING_CONFIRMATION',
      isPendingSpec: Boolean(cfg.pending),
      note: note || 'Dữ liệu chưa nhập (không đồng nghĩa với không thực hiện; không tự động miễn điểm).',
      explanation: {
        sourceTables: sourceTables,
        validRecordsCount: validRecordsCount,
        dedupNote: dedupNote,
        unitReportedNoTarget: unitReportedNoTarget,
        ii5RuleStatus: 'INCLUDED_NO_DATA_NO_AUTO_EXEMPT',
        ii5RuleMessage: 'Chưa có dữ liệu nhập. KHÔNG tự động miễn điểm: vẫn giữ ' + cfg.max + ' điểm trong mẫu quy đổi.',
        steps: [
          'Bước 1: Đọc nguồn ' + sourceTables.join(', ') + ' -> 0 bản ghi hợp lệ.',
          'Bước 2: Phân loại = NO_DATA (Dữ liệu chưa nhập ≠ Không thực hiện).',
          'Bước 3: Áp dụng Mục II.5 -> KHÔNG tự động miễn điểm; giữ ' + cfg.max + ' điểm trong mẫu quy đổi (điểm tạm = 0).'
        ]
      }
    };
  }

  // 3. NA_PENDING_CONFIRMATION — Mẫu số = 0 nhưng TP chưa xác nhận (KHÔNG tự động miễn điểm)
  if (denominator <= 0) {
    return {
      code: cfg.code,
      indicatorCode: cfg.ind,
      maxPoints: cfg.max,
      numerator: numerator,
      denominator: 0,
      ratioPercent: null,
      thresholdForMaxPoints: thr,
      rawScore: 0,
      actualScore: 0,
      dataStatus: 'NA_PENDING_CONFIRMATION',
      confirmationStatus: 'PENDING_CONFIRMATION',
      isPendingSpec: Boolean(cfg.pending),
      note: unitReportedNoTarget
        ? 'Đơn vị khai báo không có đối tượng (mẫu số = 0). Chờ Hội đồng Đội TP xác nhận N/A (chưa tự miễn điểm).'
        : 'Mẫu số = 0. Chờ Hội đồng Đội TP xác nhận N/A (chưa tự miễn điểm).',
      explanation: {
        sourceTables: sourceTables,
        validRecordsCount: validRecordsCount,
        dedupNote: dedupNote,
        unitReportedNoTarget: unitReportedNoTarget,
        ii5RuleStatus: 'INCLUDED_NA_PENDING_NO_AUTO_EXEMPT',
        ii5RuleMessage: 'Mẫu số = 0 nhưng chưa có xác nhận N/A của TP. KHÔNG tự động miễn điểm: giữ ' + cfg.max + ' điểm trong mẫu quy đổi.',
        steps: [
          'Bước 1: Đọc nguồn ' + sourceTables.join(', ') + ' (' + validRecordsCount + ' bản ghi hợp lệ).',
          'Bước 2: Tử số = ' + numerator + ', mẫu số = 0' + (unitReportedNoTarget ? ' (đơn vị có đánh dấu không có đối tượng).' : '.'),
          'Bước 3: Không chia cho 0; gắn trạng thái NA_PENDING_CONFIRMATION.',
          'Bước 4: Chưa được TP xác nhận nên vẫn giữ ' + cfg.max + ' điểm trong mẫu quy đổi (điểm tạm = 0).'
        ]
      }
    };
  }

  // 4. Tính tỷ lệ & phân biệt ZERO_EXECUTION vs HAS_DATA
  const ratio = round2_((numerator / denominator) * 100);
  const raw = (ratio / thr) * cfg.max;
  const actual = round2_(clamp_(raw, 0, cfg.max));
  const isZero = numerator === 0;
  const capped = raw > cfg.max;

  return {
    code: cfg.code,
    indicatorCode: cfg.ind,
    maxPoints: cfg.max,
    numerator: numerator,
    denominator: denominator,
    ratioPercent: ratio,
    thresholdForMaxPoints: thr,
    rawScore: round2_(raw),
    actualScore: actual,
    dataStatus: isZero ? 'ZERO_EXECUTION' : 'HAS_DATA',
    confirmationStatus: cfg.pending ? 'PENDING_CONFIRMATION' : 'CONFIRMED',
    isPendingSpec: Boolean(cfg.pending),
    note: isZero
      ? 'Đã nhập dữ liệu nhưng kết quả thực hiện = 0 (Không thực hiện; không miễn điểm).'
      : capped
      ? ('Đã chặn trần tại mức tối đa ' + cfg.max + ' điểm (điểm thô: ' + round2_(raw) + ').')
      : (note || ''),
    explanation: {
      sourceTables: sourceTables,
      validRecordsCount: validRecordsCount,
      dedupNote: dedupNote,
      unitReportedNoTarget: unitReportedNoTarget,
      ii5RuleStatus: isZero ? 'INCLUDED_ZERO_EXECUTION' : 'INCLUDED_NORMAL',
      ii5RuleMessage: isZero
        ? 'Đã có dữ liệu báo cáo nhưng kết quả = 0 (Không thực hiện). Giữ ' + cfg.max + ' điểm trong mẫu quy đổi.'
        : 'Tính bình thường trong mẫu quy đổi (' + cfg.max + ' điểm tối đa).',
      steps: [
        'Bước 1: Đọc nguồn ' + sourceTables.join(', ') + ' (' + validRecordsCount + ' bản ghi hợp lệ)' + (dedupNote ? ' · ' + dedupNote : '') + '.',
        'Bước 2: Tỷ lệ toàn phạm vi = (' + numerator + ' ÷ ' + denominator + ') × 100 = ' + ratio + '%.',
        'Bước 3: Điểm thô = (' + ratio + '% ÷ ngưỡng ' + thr + '%) × ' + cfg.max + ' = ' + round2_(raw) + '.',
        capped
          ? 'Bước 4: Chặn trần về tối đa = ' + actual + ' điểm (điểm thô vượt ' + cfg.max + ').'
          : 'Bước 4: Giới hạn [0, ' + cfg.max + '] -> Điểm đạt = ' + actual + ' điểm.',
        isZero
          ? 'Bước 5: Phân loại = ZERO_EXECUTION (Không thực hiện ≠ NO_DATA chưa nhập ≠ NA_CONFIRMED).'
          : 'Bước 5: Phân loại = HAS_DATA (giữ nguyên ' + cfg.max + ' điểm trong mẫu quy đổi).'
      ]
    }
  };
}

function uniqueIdCount_(rows, fn) {
  const seen = {};
  for (let i = 0; i < rows.length; i++) {
    const id = rows[i] && rows[i].lienDoiId ? String(rows[i].lienDoiId).trim() : '';
    if (id && (!fn || fn(rows[i]))) {
      seen[id] = true;
    }
  }
  return Object.keys(seen).length;
}

function runScoringEngine_(options, userEmail, persistSnapshot) {
  const opts = options || {};
  const mode = opts.mode === 'OFFICIAL_LOCKED' ? 'OFFICIAL_LOCKED' : 'DRY_RUN';
  const phamVi = opts.phamVi || 'THANH_PHO';
  const allowedStatuses = mode === 'OFFICIAL_LOCKED'
    ? { APPROVED: true, LOCKED: true }
    : { SUBMITTED: true, UNDER_REVIEW: true, APPROVED: true, LOCKED: true };

  const criteriaCfgs = safeJsonParse_(
    getConfigValue_('CRITERIA_WEIGHTS_JSON', JSON.stringify(DEFAULT_CRITERIA_CONFIG)),
    DEFAULT_CRITERIA_CONFIG
  );
  const naMap = safeJsonParse_(
    getConfigValue_('NA_CONFIRMATIONS_JSON', '{}'),
    {}
  );

  // Tái sử dụng bộ lọc đơn vị đang hoạt động (loại bỏ đơn vị MERGED / INACTIVE)
  const unitSets = getActiveUnitSets_();
  const donVis = unitSets.donVis.filter(function (d) {
    if (d.loaiDonVi === 'THANH_PHO') return false;
    if (phamVi === 'XA_PHUONG' && opts.donViId) return d.donViId === opts.donViId;
    return true;
  });
  const activeDvSet = {};
  donVis.forEach(function (d) { activeDvSet[d.donViId] = true; });

  const activeLD = unitSets.lienDois.filter(function (l) {
    if (phamVi === 'LIEN_DOI' && opts.lienDoiId) return l.lienDoiId === opts.lienDoiId;
    if (phamVi === 'XA_PHUONG' && opts.donViId) return l.donViId === opts.donViId;
    return Boolean(activeDvSet[l.donViId]);
  });

  const ldSet = {};
  let totalChildren = 0;
  activeLD.forEach(function (l) {
    ldSet[l.lienDoiId] = true;
    totalChildren += toNumber_(l.tongSoThieuNhi, 0);
  });

  const totalPlannedLD = phamVi === 'LIEN_DOI'
    ? activeLD.length
    : sumBy_(donVis, function (d) { return d.soLienDoiKeHoach; });

  const readScoped = function (name, statusFilter) {
    const map = statusFilter || allowedStatuses;
    return dbReadAll_(name).filter(function (r) {
      return r.recordStatus === 'ACTIVE' && ldSet[r.lienDoiId] && map[r.status];
    });
  };

  const tc = readScoped('TO_CHUC_DOI');
  const hd = readScoped('HOAT_DONG');
  const tg = readScoped('THAM_GIA');
  const rl = readScoped('REN_LUYEN');
  const ht = readScoped('HO_TRO');
  const qte = readScoped('QUYEN_TRE_EM');
  const bvte = readScoped('BAO_VE_TRE_EM');
  const kt = readScoped('KIEM_TRA');
  const dm = readScoped('DOI_MOI');

  const pgSet = {};
  dbReadAll_('SAN_CHOI_TW').forEach(function (p) {
    if (p.recordStatus === 'ACTIVE') pgSet[p.sanChoiId] = true;
  });
  const sc22 = countCriterion22_(dbReadAll_('THAM_GIA_SAN_CHOI'), pgSet, ldSet, allowedStatuses);

  const results = criteriaCfgs.map(function (cfg) {
    const na = naMap[cfg.code];
    switch (cfg.code) {
      case '1.1':
        return calcRatioCriterion_(cfg, activeLD.length, totalPlannedLD, activeLD.length > 0 || donVis.length > 0, na, '', {
          sourceTables: ['DON_VI', 'LIEN_DOI'], validRecordsCount: activeLD.length,
          dedupNote: 'Đã loại đơn vị MERGED/INACTIVE và DV-TPCT.'
        });
      case '1.2': {
        const periodRank = { DAU_NAM: 1, GIUA_NAM: 2, HK1: 3, HK2: 4, CA_NAM: 5 };
        const bestByLD = {};
        tc.forEach(function (r) {
          const rank = periodRank[r.kyBaoCao] || 0;
          const val = toNumber_(r.soDoiVien, 0) + toNumber_(r.soNhiDong, 0);
          const prev = bestByLD[r.lienDoiId];
          if (!prev || rank > prev.rank || (rank === prev.rank && val > prev.val)) {
            bestByLD[r.lienDoiId] = { rank: rank, val: val };
          }
        });
        const keys = Object.keys(bestByLD);
        const total = keys.reduce(function (s, k) { return s + bestByLD[k].val; }, 0);
        const dupRows = Math.max(0, tc.length - keys.length);
        return calcRatioCriterion_(cfg, total, totalChildren, tc.length > 0, na, '', {
          sourceTables: ['TO_CHUC_DOI', 'LIEN_DOI'], validRecordsCount: tc.length,
          dedupNote: dupRows > 0 ? ('Loại cộng trùng ' + dupRows + ' bản ghi nhiều kỳ (lấy kỳ mới nhất mỗi Liên đội).') : 'Mỗi Liên đội 1 bản ghi.'
        });
      }
      case '1.3': {
        const rep = uniqueIdCount_(tc);
        const qual = uniqueIdCount_(tc, function (r) { return toBoolean_(r.gvtptDatChuanTrinhDo); });
        return calcRatioCriterion_(cfg, qual, rep, rep > 0, na, '', {
          sourceTables: ['TO_CHUC_DOI'], validRecordsCount: tc.length,
          dedupNote: 'Đếm theo Liên đội duy nhất: ' + qual + '/' + rep + '.'
        });
      }
      case '2.1': {
        const maxByLD = {};
        tg.forEach(function (r) {
          const v = toNumber_(r.soThieuNhiThamGiaDinhKy, 0);
          if (maxByLD[r.lienDoiId] === undefined || v > maxByLD[r.lienDoiId]) {
            maxByLD[r.lienDoiId] = v;
          }
        });
        const ldKeys = Object.keys(maxByLD);
        const total = ldKeys.reduce(function (s, k) { return s + maxByLD[k]; }, 0);
        const dupRows = Math.max(0, tg.length - ldKeys.length);
        return calcRatioCriterion_(cfg, total, totalChildren, tg.length > 0, na, '', {
          sourceTables: ['THAM_GIA', 'LIEN_DOI'], validRecordsCount: tg.length,
          dedupNote: dupRows > 0 ? ('Loại cộng trùng ' + dupRows + ' bản ghi nhiều kỳ (lấy giá trị cao nhất mỗi Liên đội).') : 'Mỗi Liên đội 1 bản ghi.'
        });
      }
      case '2.2':
        return calcRatioCriterion_(cfg, sc22.dedupedCount, totalChildren, sc22.rawCount > 0, na, 'Lọc trùng trong cùng sân chơi: loại ' + sc22.duplicatesRemoved + ' lượt lặp.', {
          sourceTables: ['THAM_GIA_SAN_CHOI', 'SAN_CHOI_TW', 'LIEN_DOI'], validRecordsCount: sc22.rawCount,
          dedupNote: 'Khóa sanChoiId + maHocSinhAnDanh: ' + sc22.rawCount + ' -> ' + sc22.dedupedCount + ' lượt (giữ nguyên khác sân chơi).'
        });
      case '3.1':
        return calcRatioCriterion_(cfg, sumBy_(rl, function (r) { return r.soDoiVienHoanThanhRLDV; }), sumBy_(rl, function (r) { return r.tongDoiVienDangKyRLDV; }), rl.length > 0, na, '', {
          sourceTables: ['REN_LUYEN'], validRecordsCount: rl.length
        });
      case '3.2':
        return calcRatioCriterion_(cfg, sumBy_(rl, function (r) { return r.soNhiDongHoanThanhDuBi; }), sumBy_(rl, function (r) { return r.tongNhiDongDangKyDuBi; }), rl.length > 0, na, '', {
          sourceTables: ['REN_LUYEN'], validRecordsCount: rl.length
        });
      case '3.3':
        return calcRatioCriterion_(cfg, sumBy_(rl, function (r) { return r.soChauNgoanBacHoCapLD; }), totalChildren, rl.length > 0, na, '', {
          sourceTables: ['REN_LUYEN', 'LIEN_DOI'], validRecordsCount: rl.length
        });
      case '4.1': {
        const den = sumBy_(ht, function (r) { return r.tongThieuNhiKhoKhanCanHoTro; });
        const noTarget = ht.length > 0 && den === 0 && ht.every(function (r) { return toBoolean_(r.daXacNhanKhongCoDoiTuong); });
        return calcRatioCriterion_(cfg, sumBy_(ht, function (r) { return r.soThieuNhiDuocHoTro; }), den, ht.length > 0, na, '', {
          sourceTables: ['HO_TRO'], validRecordsCount: ht.length, unitReportedNoTarget: noTarget
        });
      }
      case '4.2': {
        const qual = uniqueIdCount_(ht, function (r) { return toNumber_(r.soCongTrinhMangNon, 0) > 0 || toNumber_(r.soMoHinhGiupBanDenTruong, 0) > 0; });
        return calcRatioCriterion_(cfg, qual, activeLD.length, ht.length > 0, na, '', {
          sourceTables: ['HO_TRO', 'LIEN_DOI'], validRecordsCount: ht.length,
          dedupNote: 'Đếm theo Liên đội duy nhất: ' + qual + '/' + activeLD.length + '.'
        });
      }
      case '4.3': {
        const maxByLD = {};
        ht.forEach(function (r) {
          const v = toNumber_(r.soThieuNhiDuocChamSocSucKhoe, 0);
          if (maxByLD[r.lienDoiId] === undefined || v > maxByLD[r.lienDoiId]) {
            maxByLD[r.lienDoiId] = v;
          }
        });
        const keys = Object.keys(maxByLD);
        const total = keys.reduce(function (s, k) { return s + maxByLD[k]; }, 0);
        const dupRows = Math.max(0, ht.length - keys.length);
        return calcRatioCriterion_(cfg, total, totalChildren, ht.length > 0, na, '', {
          sourceTables: ['HO_TRO', 'LIEN_DOI'], validRecordsCount: ht.length,
          dedupNote: dupRows > 0 ? ('Loại cộng trùng ' + dupRows + ' bản ghi nhiều kỳ (lấy giá trị cao nhất mỗi Liên đội).') : 'Mỗi Liên đội 1 bản ghi.'
        });
      }
      case '5.1': {
        const qual = uniqueIdCount_(qte, function (r) { return toBoolean_(r.coHoiDongTreEmHoacCLBQuyenTE) || toNumber_(r.soDienDanTreEm, 0) > 0; });
        return calcRatioCriterion_(cfg, qual, activeLD.length, qte.length > 0, na, '', {
          sourceTables: ['QUYEN_TRE_EM', 'LIEN_DOI'], validRecordsCount: qte.length,
          dedupNote: 'Đếm theo Liên đội duy nhất có HĐTE/CLB hoặc diễn đàn.'
        });
      }
      case '5.2': {
        const den = sumBy_(qte, function (r) { return r.soKienNghiTiepNhan; });
        return calcRatioCriterion_(cfg, sumBy_(qte, function (r) { return r.soKienNghiDaGiaiQuyet; }), den, qte.length > 0, na, '', {
          sourceTables: ['QUYEN_TRE_EM'], validRecordsCount: qte.length,
          unitReportedNoTarget: qte.length > 0 && den === 0
        });
      }
      case '5.3': {
        const qual = uniqueIdCount_(bvte, function (r) {
          const totalTopics = toNumber_(r.soChuyenDePhongChongXamHai, 0) + toNumber_(r.soChuyenDeAnToanMang, 0) + toNumber_(r.soChuyenDePhongChongDuoiNuoc, 0);
          return toBoolean_(r.coKenhTiepNhanAnToan) && totalTopics > 0;
        });
        return calcRatioCriterion_(cfg, qual, activeLD.length, bvte.length > 0, na, '', {
          sourceTables: ['BAO_VE_TRE_EM', 'LIEN_DOI'], validRecordsCount: bvte.length,
          dedupNote: 'Chỉ đếm Liên đội duy nhất có kênh an toàn và ≥ 1 chuyên đề phòng ngừa.'
        });
      }
      case '6.1': {
        const periodRank61 = { DAU_NAM: 1, GIUA_NAM: 2, HK1: 3, HK2: 4, CA_NAM: 5 };
        const latestTC61 = {};
        tc.forEach(function (r) {
          const rank = periodRank61[r.kyBaoCao] || 0;
          const prev = latestTC61[r.lienDoiId];
          if (!prev || rank > prev.rank || (rank === prev.rank && toNumber_(r.soChiDoi, 0) > toNumber_(prev.rec.soChiDoi, 0))) {
            latestTC61[r.lienDoiId] = { rank: rank, rec: r };
          }
        });
        const dedupedKeys = Object.keys(latestTC61);
        const dedupedTC = dedupedKeys.map(function (k) { return latestTC61[k].rec; });
        const dupRows61 = Math.max(0, tc.length - dedupedTC.length);
        return calcRatioCriterion_(
          cfg,
          sumBy_(dedupedTC, function (r) { return r.soChiDoiManh; }),
          sumBy_(dedupedTC, function (r) { return r.soChiDoi; }),
          dedupedTC.length > 0,
          na,
          '',
          {
            sourceTables: ['TO_CHUC_DOI'],
            validRecordsCount: tc.length,
            dedupNote: dupRows61 > 0
              ? ('Loại cộng trùng ' + dupRows61 + ' bản ghi nhiều kỳ (chỉ tính kỳ mới nhất mỗi Liên đội).')
              : 'Mỗi Liên đội 1 bản ghi.'
          }
        );
      }
      case '6.2': {
        const hasValidUrl = function (u) { return Boolean(String(u || '').trim()) && isSafeHttpUrl_(u); };
        const validHd = hd.filter(function (r) { return toBoolean_(r.coMinhChung) && hasValidUrl(r.linkMinhChung); });
        const invalidFlagged = hd.filter(function (r) { return toBoolean_(r.coMinhChung) && !hasValidUrl(r.linkMinhChung); }).length;
        return calcRatioCriterion_(cfg, validHd.length, hd.length, hd.length > 0, na, '', {
          sourceTables: ['HOAT_DONG'], validRecordsCount: hd.length,
          dedupNote: invalidFlagged > 0 ? ('Loại ' + invalidFlagged + ' hoạt động thiếu/sai link minh chứng https://.') : 'Tất cả minh chứng có link hợp lệ.'
        });
      }
      case '6.3':
        return calcRatioCriterion_(cfg, kt.filter(function (r) { return toBoolean_(r.daKhacPhuc); }).length, kt.length, kt.length > 0, na, '', {
          sourceTables: ['KIEM_TRA'], validRecordsCount: kt.length
        });
      case '7.1': {
        const submittedLDs = {};
        const submitSet = { SUBMITTED: true, UNDER_REVIEW: true, APPROVED: true, LOCKED: true };
        const tables71 = ['TO_CHUC_DOI', 'THAM_GIA', 'REN_LUYEN', 'HO_TRO', 'QUYEN_TRE_EM', 'BAO_VE_TRE_EM'];
        let scanned = 0;
        tables71.forEach(function (tbl) {
          readScoped(tbl, submitSet).forEach(function (r) {
            scanned++;
            submittedLDs[r.lienDoiId] = true;
          });
        });
        const count = Object.keys(submittedLDs).length;
        return calcRatioCriterion_(cfg, count, activeLD.length, activeLD.length > 0, na, '', {
          sourceTables: tables71.concat(['LIEN_DOI']), validRecordsCount: scanned,
          dedupNote: 'Quét 06 bảng định kỳ: ' + count + ' Liên đội đã gửi, ' + Math.max(0, activeLD.length - count) + ' chưa gửi.'
        });
      }
      case '7.2': {
        const reviewSet = { SUBMITTED: true, UNDER_REVIEW: true, NEED_REVISION: true, APPROVED: true, LOCKED: true };
        const tables72 = ['TO_CHUC_DOI', 'REN_LUYEN', 'HO_TRO', 'QUYEN_TRE_EM', 'BAO_VE_TRE_EM'];
        const allReviewed = [];
        tables72.forEach(function (tbl) {
          readScoped(tbl, reviewSet).forEach(function (r) {
            allReviewed.push(r);
          });
        });
        const clean = allReviewed.filter(function (r) {
          return r.status !== 'NEED_REVISION' && normalizeText_(r.reviewNote).toLowerCase().indexOf('bổ sung') < 0;
        });
        return calcRatioCriterion_(cfg, clean.length, allReviewed.length, allReviewed.length > 0, na, '', {
          sourceTables: tables72, validRecordsCount: allReviewed.length,
          dedupNote: (allReviewed.length - clean.length) + ' bản ghi bị yêu cầu bổ sung (NEED_REVISION).'
        });
      }
      case '8.1': {
        const count = uniqueIdCount_(dm);
        return calcRatioCriterion_(cfg, count, activeLD.length, dm.length > 0, na, '', {
          sourceTables: ['DOI_MOI', 'LIEN_DOI'], validRecordsCount: dm.length,
          dedupNote: 'Đếm theo Liên đội duy nhất: ' + count + '/' + activeLD.length + '.'
        });
      }
      case '8.2':
        return calcRatioCriterion_(cfg, dm.filter(function (r) { return r.linhVuc === 'CHUYEN_DOI_SO'; }).length, dm.length, dm.length > 0, na, '', {
          sourceTables: ['DOI_MOI'], validRecordsCount: dm.length
        });
      case '8.3':
        return calcRatioCriterion_(cfg, dm.filter(function (r) { return toBoolean_(r.khaNangNhanRong); }).length, dm.length, dm.length > 0, na, '', {
          sourceTables: ['DOI_MOI'], validRecordsCount: dm.length
        });
      default:
        return calcRatioCriterion_(cfg, null, null, false, na, '', { sourceTables: [], validRecordsCount: 0 });
    }
  });

  const indMap = {};
  results.forEach(function (c) {
    if (!indMap[c.indicatorCode]) {
      const def = criteriaCfgs.filter(function (x) { return x.ind === c.indicatorCode; })[0];
      indMap[c.indicatorCode] = {
        indicatorCode: c.indicatorCode,
        indicatorName: def.indName,
        maxPoints: def.indMax,
        applicableMaxPoints: 0,
        achievedPoints: 0,
        criteria: []
      };
    }
    indMap[c.indicatorCode].criteria.push(c);
    if (c.dataStatus !== 'NA_CONFIRMED') {
      indMap[c.indicatorCode].applicableMaxPoints = round2_(indMap[c.indicatorCode].applicableMaxPoints + c.maxPoints);
      indMap[c.indicatorCode].achievedPoints = round2_(indMap[c.indicatorCode].achievedPoints + c.actualScore);
    }
  });

  const indicators = Object.keys(indMap).sort().map(function (k) {
    const item = indMap[k];
    item.achievedPoints = round2_(clamp_(item.achievedPoints, 0, item.applicableMaxPoints));
    return item;
  });

  const totalApplicableMax = round2_(sumBy_(indicators, function (i) { return i.applicableMaxPoints; }));
  const excludedMaxPoints = round2_(100 - totalApplicableMax);
  const totalAchieved = round2_(sumBy_(indicators, function (i) { return i.achievedPoints; }));
  const finalScore100 = totalApplicableMax > 0
    ? round1_(clamp_((totalAchieved / totalApplicableMax) * 100, 0, 100))
    : 0;

  const snapshot = {
    chamDiemId: generateId_('CD'),
    schoolYear: getConfigValue_('CURRENT_SCHOOL_YEAR', SYSTEM_CONSTANTS.DEFAULT_SCHOOL_YEAR),
    kyDanhGia: opts.kyDanhGia || 'SO_KET_HK1',
    phamVi: phamVi,
    donViId: opts.donViId || '',
    lienDoiId: opts.lienDoiId || '',
    mode: mode,
    totalAchievedPoints: totalAchieved,
    totalApplicableMaxPoints: totalApplicableMax,
    totalDefinedMaxPoints: 100,
    excludedMaxPoints: excludedMaxPoints,
    finalScore100: finalScore100,
    indicators: indicators,
    excludedCriteriaCount: results.filter(function (c) { return c.dataStatus === 'NA_CONFIRMED'; }).length,
    zeroExecutionCount: results.filter(function (c) { return c.dataStatus === 'ZERO_EXECUTION'; }).length,
    noDataCriteriaCount: results.filter(function (c) { return c.dataStatus === 'NO_DATA' || c.dataStatus === 'NA_PENDING_CONFIRMATION'; }).length,
    pendingConfirmationCount: results.filter(function (c) { return c.isPendingSpec; }).length,
    ii5Summary: 'Mục II.5: 100 - ' + excludedMaxPoints + ' (N/A xác nhận) = ' + totalApplicableMax + ' điểm áp dụng | Quy đổi = (' + totalAchieved + ' ÷ ' + totalApplicableMax + ') × 100 = ' + finalScore100.toFixed(1) + '.',
    formulaVersion: '2026.2-AUDIT-II5',
    calculatedBy: userEmail || '',
    calculatedAt: nowIso_(),
    note: opts.note || ''
  };

  if (persistSnapshot) {
    withWriteLock_(function () {
      dbBatchInsert_('CHAM_DIEM', [{
        chamDiemId: snapshot.chamDiemId,
        schoolYear: snapshot.schoolYear,
        kyDanhGia: snapshot.kyDanhGia,
        phamVi: snapshot.phamVi,
        donViId: snapshot.donViId,
        lienDoiId: snapshot.lienDoiId,
        mode: snapshot.mode,
        totalAchievedPoints: snapshot.totalAchievedPoints,
        totalApplicableMaxPoints: snapshot.totalApplicableMaxPoints,
        totalDefinedMaxPoints: 100,
        finalScore100: snapshot.finalScore100,
        indicatorsJson: JSON.stringify(snapshot.indicators),
        excludedCriteriaCount: snapshot.excludedCriteriaCount,
        noDataCriteriaCount: snapshot.noDataCriteriaCount,
        pendingConfirmationCount: snapshot.pendingConfirmationCount,
        formulaVersion: snapshot.formulaVersion,
        calculatedBy: snapshot.calculatedBy,
        calculatedAt: snapshot.calculatedAt,
        note: snapshot.note
      }]);
    });
  }
  return snapshot;
}

/**
 * So sánh tổng hợp điểm giữa các Hội đồng Đội xã/phường đang hoạt động.
 * Lưu ý: KHÔNG tự gán xếp loại thi đua (Xuất sắc/Tốt/Khá...) khi chưa có ngưỡng chính thức.
 */
function runDistrictComparison_(user, mode, kyDanhGia) {
  assertRole_(user, CITY_WIDE_READ_ROLES_, 'CHAM_DIEM');
  const unitSets = getActiveUnitSets_();
  const wards = unitSets.donVis.filter(function (d) {
    return d.loaiDonVi !== 'THANH_PHO';
  });

  const rows = wards.map(function (dv) {
    const sc = runScoringEngine_({
      phamVi: 'XA_PHUONG',
      donViId: dv.donViId,
      mode: mode || 'DRY_RUN',
      kyDanhGia: kyDanhGia || 'SO_KET_HK1'
    }, user.email, false);

    const ldCount = unitSets.lienDois.filter(function (l) {
      return l.donViId === dv.donViId;
    }).length;

    return {
      donViId: dv.donViId,
      maDonVi: dv.maDonVi,
      tenDonVi: dv.tenDonVi,
      soLienDoiKeHoach: toNumber_(dv.soLienDoiKeHoach, 0),
      soLienDoiHoatDong: ldCount,
      totalAchievedPoints: sc.totalAchievedPoints,
      totalApplicableMaxPoints: sc.totalApplicableMaxPoints,
      finalScore100: sc.finalScore100,
      noDataCriteriaCount: sc.noDataCriteriaCount,
      zeroExecutionCount: sc.zeroExecutionCount,
      excludedCriteriaCount: sc.excludedCriteriaCount,
      xepLoaiStatus: 'CHUA_AP_DUNG_NGUONG_CHINH_THUC'
    };
  });

  rows.sort(function (a, b) {
    return b.finalScore100 - a.finalScore100;
  });

  return {
    mode: mode === 'OFFICIAL_LOCKED' ? 'OFFICIAL_LOCKED' : 'DRY_RUN',
    kyDanhGia: kyDanhGia || 'SO_KET_HK1',
    schoolYear: getConfigValue_('CURRENT_SCHOOL_YEAR', SYSTEM_CONSTANTS.DEFAULT_SCHOOL_YEAR),
    totalWards: rows.length,
    calculatedAt: nowIso_(),
    note: 'Chỉ hiển thị điểm quy đổi thang 100 để tham chiếu; chưa gán xếp loại khi chưa có ngưỡng chính thức từ Hội đồng Đội TP.',
    rows: rows
  };
}
