/**
 * StudentSupportService.gs
 * Nghiệp vụ: REN_LUYEN, HO_TRO, QUYEN_TRE_EM, BAO_VE_TRE_EM, KIEM_TRA, DOI_MOI.
 * Hỗ trợ phản hồi khắc phục từ Liên đội đối với biên bản KIEM_TRA mà không sửa nội dung đoàn kiểm tra.
 */

function respondInspectionRemediation_(user, kiemTraId, daKhacPhuc, ngayHoanThanh, note) {
  return withWriteLock_(function () {
    const found = dbFindById_('KIEM_TRA', kiemTraId);
    if (!found) throw new Error('Không tìm thấy biên bản kiểm tra ' + kiemTraId);
    const rec = found.record;
    if (rec.status === 'LOCKED') {
      throw new Error('Biên bản kiểm tra đã khóa số liệu (LOCKED).');
    }
    assertWriteLienDoi_(user, rec.lienDoiId, rec.donViId, 'KIEM_TRA');
    if (ngayHoanThanh && !isValidIsoDate_(ngayHoanThanh)) {
      throw new Error('Ngày hoàn thành khắc phục phải theo định dạng YYYY-MM-DD.');
    }

    const oldCopy = clonePlain_(rec);
    rec.daKhacPhuc = toBoolean_(daKhacPhuc);
    rec.ngayHoanThanhKhacPhuc = rec.daKhacPhuc ? (ngayHoanThanh || nowIso_().slice(0, 10)) : '';
    if (note) {
      rec.reviewNote = normalizeText_(note);
    }
    rec.updatedBy = user.email;
    rec.updatedAt = nowIso_();
    rec.version = toNumber_(rec.version, 1) + 1;

    dbUpsert_('KIEM_TRA', rec);
    logAuditChange_(
      user, 'UPDATE', 'KIEM_TRA', kiemTraId, oldCopy, rec, note || '',
      'Cập nhật tiến độ khắc phục sau kiểm tra: ' + (rec.daKhacPhuc ? 'Đã khắc phục' : 'Chưa hoàn thành')
    );
    return rec;
  });
}

function getAggregatedStudentSupportStats_(user, phamVi, donViId, lienDoiId) {
  const unitSets = getActiveUnitSets_();
  const activeLDs = unitSets.lienDois.filter(function (l) {
    if (!canAccessLienDoi_(user, l.lienDoiId, l.donViId)) return false;
    if (phamVi === 'LIEN_DOI' && lienDoiId) return l.lienDoiId === lienDoiId;
    if (phamVi === 'XA_PHUONG' && donViId) return l.donViId === donViId;
    return true;
  });
  const ldSet = {};
  activeLDs.forEach(function (l) { ldSet[l.lienDoiId] = true; });

  const approvedSet = { APPROVED: true, LOCKED: true };
  const rl = dbReadAll_('REN_LUYEN').filter(function (r) { return r.recordStatus === 'ACTIVE' && ldSet[r.lienDoiId] && approvedSet[r.status]; });
  const ht = dbReadAll_('HO_TRO').filter(function (r) { return r.recordStatus === 'ACTIVE' && ldSet[r.lienDoiId] && approvedSet[r.status]; });
  const qte = dbReadAll_('QUYEN_TRE_EM').filter(function (r) { return r.recordStatus === 'ACTIVE' && ldSet[r.lienDoiId] && approvedSet[r.status]; });
  const bvte = dbReadAll_('BAO_VE_TRE_EM').filter(function (r) { return r.recordStatus === 'ACTIVE' && ldSet[r.lienDoiId] && approvedSet[r.status]; });

  return {
    tongDoiVienDangKyRLDV: sumBy_(rl, function (r) { return r.tongDoiVienDangKyRLDV; }),
    soDoiVienHoanThanhRLDV: sumBy_(rl, function (r) { return r.soDoiVienHoanThanhRLDV; }),
    tongNhiDongDangKyDuBi: sumBy_(rl, function (r) { return r.tongNhiDongDangKyDuBi; }),
    soNhiDongHoanThanhDuBi: sumBy_(rl, function (r) { return r.soNhiDongHoanThanhDuBi; }),
    tongThieuNhiKhoKhanCanHoTro: sumBy_(ht, function (r) { return r.tongThieuNhiKhoKhanCanHoTro; }),
    soThieuNhiDuocHoTro: sumBy_(ht, function (r) { return r.soThieuNhiDuocHoTro; }),
    tongGiaTriHoTroVND: sumBy_(ht, function (r) { return r.tongGiaTriHoTroVND; }),
    soKienNghiTiepNhan: sumBy_(qte, function (r) { return r.soKienNghiTiepNhan; }),
    soKienNghiDaGiaiQuyet: sumBy_(qte, function (r) { return r.soKienNghiDaGiaiQuyet; }),
    soVuViecCanCanThiep: sumBy_(bvte, function (r) { return r.soVuViecCanCanThiep; }),
    soVuViecDaChuyenXuLyDungHan: sumBy_(bvte, function (r) { return r.soVuViecDaChuyenXuLyDungHan; })
  };
}
