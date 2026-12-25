/**
 * UnitService.gs
 * Quản lý danh mục đơn vị hành chính (DON_VI) và Liên đội (LIEN_DOI),
 * hỗ trợ truy vết sáp nhập đơn vị mà không làm trùng mẫu số tổng hợp.
 */

function getActiveUnitSets_() {
  const donVis = dbReadAll_('DON_VI').filter(function (d) {
    return d.recordStatus === 'ACTIVE' && d.loaiDonVi !== 'THANH_PHO';
  });
  const dvSet = {};
  donVis.forEach(function (d) { dvSet[d.donViId] = d; });

  const lienDois = dbReadAll_('LIEN_DOI').filter(function (l) {
    return l.recordStatus === 'ACTIVE' && Boolean(dvSet[l.donViId]);
  });
  const ldToDv = {};
  lienDois.forEach(function (l) { ldToDv[l.lienDoiId] = l.donViId; });

  return {
    donVis: donVis,
    activeDonVis: donVis,
    dvMap: dvSet,
    lienDois: lienDois,
    activeLienDois: lienDois,
    ldToDonViMap: ldToDv
  };
}

function getUnitHierarchy_(user) {
  const allDv = dbReadAll_('DON_VI').filter(function (d) {
    return d.recordStatus === 'ACTIVE' && (canReadAllCity_(user) || canAccessDonVi_(user, d.donViId));
  });
  const allLd = dbReadAll_('LIEN_DOI').filter(function (l) {
    return l.recordStatus === 'ACTIVE' && canAccessLienDoi_(user, l.lienDoiId, l.donViId);
  });
  const ldByDv = groupBy_(allLd, function (l) { return l.donViId; });

  return allDv.map(function (dv) {
    const children = ldByDv[dv.donViId] || [];
    return {
      donViId: dv.donViId,
      maDonVi: dv.maDonVi,
      tenDonVi: dv.tenDonVi,
      loaiDonVi: dv.loaiDonVi,
      soLienDoiKeHoach: toNumber_(dv.soLienDoiKeHoach, 0),
      soLienDoiHoatDong: children.length,
      tongSoThieuNhi: sumBy_(children, function (c) { return c.tongSoThieuNhi; }),
      lienDois: children
    };
  });
}

function saveDonVi_(user, payload) {
  assertRole_(user, ['SUPER_ADMIN', 'CITY_ADMIN'], 'DON_VI');
  const rec = {
    donViId: payload.donViId || generateId_('DV'),
    maDonVi: normalizeText_(payload.maDonVi),
    tenDonVi: normalizeText_(payload.tenDonVi),
    loaiDonVi: normalizeText_(payload.loaiDonVi || 'PHUONG'),
    parentId: normalizeText_(payload.parentId || 'DV-TPCT'),
    diaChi: normalizeText_(payload.diaChi || ''),
    nguoiPhuTrach: normalizeText_(payload.nguoiPhuTrach || ''),
    emailLienHe: normalizeEmail_(payload.emailLienHe || ''),
    soLienDoiKeHoach: toNumber_(payload.soLienDoiKeHoach, 0),
    sapNhapTuId: normalizeText_(payload.sapNhapTuId || ''),
    ngayHieuLuc: normalizeText_(payload.ngayHieuLuc || nowIso_().slice(0, 10)),
    recordStatus: payload.recordStatus || 'ACTIVE',
    ghiChu: normalizeText_(payload.ghiChu || '')
  };
  assertValidPayload_('DON_VI', rec, user);

  return withWriteLock_(function () {
    const dupErr = dbCheckDuplicate_('DON_VI', rec);
    if (dupErr) throw new Error(dupErr);
    const res = dbUpsert_('DON_VI', rec);
    logAuditChange_(user, res.action, 'DON_VI', rec.donViId, res.oldRecord, res.newRecord);
    return rec;
  });
}

function saveLienDoi_(user, payload) {
  assertRole_(user, ['SUPER_ADMIN', 'CITY_ADMIN'], 'LIEN_DOI');
  const now = nowIso_();
  const existing = payload.lienDoiId ? dbFindById_('LIEN_DOI', payload.lienDoiId) : null;
  const rec = {
    lienDoiId: payload.lienDoiId || generateId_('LD'),
    maLienDoi: normalizeText_(payload.maLienDoi),
    donViId: normalizeText_(payload.donViId),
    tenLienDoi: normalizeText_(payload.tenLienDoi),
    tenTruong: normalizeText_(payload.tenTruong),
    capHoc: normalizeText_(payload.capHoc),
    hieuTruong: normalizeText_(payload.hieuTruong || ''),
    giaoVienTPT: normalizeText_(payload.giaoVienTPT || ''),
    emailTPT: normalizeEmail_(payload.emailTPT || ''),
    tongSoHocSinh: toNumber_(payload.tongSoHocSinh, 0),
    tongSoThieuNhi: toNumber_(payload.tongSoThieuNhi, 0),
    tongSoDoiVien: toNumber_(payload.tongSoDoiVien, 0),
    tongSoSaoNhiDong: toNumber_(payload.tongSoSaoNhiDong, 0),
    soChiDoi: toNumber_(payload.soChiDoi, 0),
    soLopNhiDong: toNumber_(payload.soLopNhiDong, 0),
    coChiBoDang: toBoolean_(payload.coChiBoDang),
    datChuanLienDoi: toBoolean_(payload.datChuanLienDoi),
    sapNhapTuLienDoiId: normalizeText_(payload.sapNhapTuLienDoiId || ''),
    recordStatus: payload.recordStatus || 'ACTIVE',
    createdAt: existing ? existing.record.createdAt : now,
    updatedAt: now
  };
  assertValidPayload_('LIEN_DOI', rec, user);
  validateForeignKeys_('LIEN_DOI', rec);

  return withWriteLock_(function () {
    const dupErr = dbCheckDuplicate_('LIEN_DOI', rec);
    if (dupErr) throw new Error(dupErr);
    const res = dbUpsert_('LIEN_DOI', rec);
    logAuditChange_(user, res.action, 'LIEN_DOI', rec.lienDoiId, res.oldRecord, res.newRecord);
    return rec;
  });
}

/**
 * Sáp nhập đơn vị hành chính cũ -> đơn vị mới:
 * - Chuyển đơn vị cũ sang MERGED (soLienDoiKeHoach = 0) để không bao giờ cộng trùng mẫu số.
 * - Chuyển toàn bộ Liên đội đang ACTIVE thuộc đơn vị cũ sang donViId mới theo lô.
 */
function mergeDonVi_(user, sourceDonViId, targetDonViId, reason) {
  assertRole_(user, ['SUPER_ADMIN', 'CITY_ADMIN'], 'DON_VI');
  if (sourceDonViId === targetDonViId) throw new Error('Đơn vị nguồn và đơn vị đích phải khác nhau.');
  if (!reason || normalizeText_(reason).length < 10) {
    throw new Error('Cần nhập lý do/căn cứ sáp nhập tối thiểu 10 ký tự.');
  }
  return withWriteLock_(function () {
    const src = dbFindById_('DON_VI', sourceDonViId);
    const dst = dbFindById_('DON_VI', targetDonViId);
    if (!src || !dst) throw new Error('Không tìm thấy đơn vị nguồn hoặc đích.');
    if (src.record.recordStatus !== 'ACTIVE') throw new Error('Đơn vị nguồn không ở trạng thái ACTIVE (có thể đã sáp nhập trước đó).');
    if (dst.record.recordStatus !== 'ACTIVE') throw new Error('Đơn vị đích không ở trạng thái ACTIVE.');
    if (src.record.loaiDonVi === 'THANH_PHO') throw new Error('Không thể sáp nhập đơn vị cấp thành phố (DV-TPCT).');

    const srcRec = clonePlain_(src.record);
    srcRec.recordStatus = 'MERGED';
    srcRec.soLienDoiKeHoach = 0;
    srcRec.ghiChu = (srcRec.ghiChu ? srcRec.ghiChu + ' | ' : '') + 'Đã sáp nhập vào ' + targetDonViId;
    dbUpsert_('DON_VI', srcRec);

    const dstRec = clonePlain_(dst.record);
    dstRec.sapNhapTuId = sourceDonViId;
    dstRec.soLienDoiKeHoach = toNumber_(dst.record.soLienDoiKeHoach, 0) + toNumber_(src.record.soLienDoiKeHoach, 0);
    dbUpsert_('DON_VI', dstRec);

    const affected = dbReadAll_('LIEN_DOI', true).filter(function (l) {
      return l.donViId === sourceDonViId && l.recordStatus === 'ACTIVE';
    });
    const now = nowIso_();
    const moved = affected.map(function (l) {
      const copy = clonePlain_(l);
      copy.donViId = targetDonViId;
      copy.updatedAt = now;
      return copy;
    });
    if (moved.length > 0) {
      dbBatchUpsert_('LIEN_DOI', moved);
    }

    logAuditChange_(
      user, 'MERGE_UNIT', 'DON_VI', sourceDonViId, src.record, srcRec, reason,
      'Sáp nhập ' + sourceDonViId + ' -> ' + targetDonViId + ' (chuyển ' + moved.length + ' Liên đội)'
    );
    return { sourceDonViId: sourceDonViId, targetDonViId: targetDonViId, movedLienDoiCount: moved.length };
  });
}

const TARGET_WARD_COUNT_ = 103;
const TARGET_SCHOOL_COUNT_ = 239;
const SELF_DECLARED_TAG_ = '[TU_KHAI_BAO_CHO_DUYET]';

function normalizeUnitKey_(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function makeUnitSlug_(prefix, name) {
  const clean = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .toUpperCase()
    .slice(0, 10);
  return prefix + '-' + (clean || String(Date.now()).slice(-6));
}

function getDirectoryStats_(user) {
  const allDv = dbReadAll_('DON_VI').filter(function (d) {
    return d.loaiDonVi !== 'THANH_PHO' && d.recordStatus !== 'ARCHIVED';
  });
  const allLd = dbReadAll_('LIEN_DOI').filter(function (l) {
    return l.recordStatus !== 'ARCHIVED';
  });

  const scopedDv = allDv.filter(function (d) {
    return canReadAllCity_(user) || canAccessDonVi_(user, d.donViId);
  });
  const scopedLd = allLd.filter(function (l) {
    return canReadAllCity_(user) || canAccessLienDoi_(user, l.lienDoiId, l.donViId);
  });

  const activeWards = scopedDv.filter(function (d) { return d.recordStatus === 'ACTIVE'; });
  const pendingWards = scopedDv.filter(function (d) {
    return d.recordStatus === 'INACTIVE' && String(d.ghiChu || '').indexOf(SELF_DECLARED_TAG_) >= 0;
  });
  const activeSchools = scopedLd.filter(function (l) { return l.recordStatus === 'ACTIVE'; });
  const pendingSchools = scopedLd.filter(function (l) {
    return l.recordStatus === 'INACTIVE' && !normalizeText_(l.sapNhapTuLienDoiId);
  });

  const levelCounts = { TIEU_HOC: 0, THCS: 0, LIEN_CAP: 0 };
  const byDv = {};
  scopedLd.forEach(function (l) {
    if (!byDv[l.donViId]) {
      byDv[l.donViId] = { activeTotal: 0, th: 0, thcs: 0, lc: 0, tongSoThieuNhi: 0, pendingCount: 0 };
    }
    if (l.recordStatus === 'ACTIVE') {
      byDv[l.donViId].activeTotal += 1;
      byDv[l.donViId].tongSoThieuNhi += toNumber_(l.tongSoThieuNhi, 0);
      if (l.capHoc === 'THCS') {
        byDv[l.donViId].thcs += 1;
        levelCounts.THCS += 1;
      } else if (l.capHoc === 'LIEN_CAP') {
        byDv[l.donViId].lc += 1;
        levelCounts.LIEN_CAP += 1;
      } else {
        byDv[l.donViId].th += 1;
        levelCounts.TIEU_HOC += 1;
      }
    } else if (l.recordStatus === 'INACTIVE' && !normalizeText_(l.sapNhapTuLienDoiId)) {
      byDv[l.donViId].pendingCount += 1;
    }
  });

  const wardStats = scopedDv.map(function (dv) {
    const s = byDv[dv.donViId] || { activeTotal: 0, th: 0, thcs: 0, lc: 0, tongSoThieuNhi: 0, pendingCount: 0 };
    return {
      donViId: dv.donViId,
      maDonVi: dv.maDonVi,
      tenDonVi: dv.tenDonVi,
      loaiDonVi: dv.loaiDonVi,
      recordStatus: dv.recordStatus,
      soLienDoiKeHoach: toNumber_(dv.soLienDoiKeHoach, 0),
      activeTotal: s.activeTotal,
      th: s.th,
      thcs: s.thcs,
      lc: s.lc,
      tongSoThieuNhi: s.tongSoThieuNhi,
      pendingCount: s.pendingCount
    };
  });

  return {
    targetWards: TARGET_WARD_COUNT_,
    targetSchools: TARGET_SCHOOL_COUNT_,
    activeWardsCount: activeWards.length,
    activeSchoolsCount: activeSchools.length,
    levelCounts: levelCounts,
    pendingWardsCount: pendingWards.length,
    pendingSchoolsCount: pendingSchools.length,
    pendingWards: pendingWards,
    pendingSchools: pendingSchools,
    wardStats: wardStats
  };
}

function selfRegisterUnit_(user, kind, payload) {
  if (!user || !user.active) throw new Error('Tài khoản chưa được kích hoạt.');
  if (isAuditorOnly_(user)) {
    denyAccess_(user, kind === 'DON_VI' ? 'DON_VI' : 'LIEN_DOI', 'NEW', 'Cán bộ kiểm tra (AUDITOR) chỉ có quyền xem, không tạo đơn vị.');
  }
  const p = payload || {};
  const isCity = hasRole_(user, CITY_ADMIN_ROLES_);
  const status = isCity ? 'ACTIVE' : 'INACTIVE';

  if (kind === 'DON_VI') {
    const tenDonVi = normalizeText_(p.tenDonVi);
    const maDonVi = normalizeText_(p.maDonVi) || makeUnitSlug_('XP', tenDonVi);
    const baseNote = normalizeText_(String(p.ghiChu || '').replace(SELF_DECLARED_TAG_, ''));
    const rec = {
      donViId: generateId_('DV'),
      maDonVi: maDonVi,
      tenDonVi: tenDonVi,
      loaiDonVi: normalizeText_(p.loaiDonVi || 'PHUONG'),
      parentId: 'DV-TPCT',
      diaChi: normalizeText_(p.diaChi || ''),
      nguoiPhuTrach: normalizeText_(p.nguoiPhuTrach || ''),
      emailLienHe: normalizeEmail_(p.emailLienHe || ''),
      soLienDoiKeHoach: Math.max(0, Math.floor(toNumber_(p.soLienDoiKeHoach, 0))),
      sapNhapTuId: '',
      ngayHieuLuc: normalizeText_(p.ngayHieuLuc || nowIso_().slice(0, 10)),
      recordStatus: status,
      ghiChu: isCity ? baseNote : (SELF_DECLARED_TAG_ + ' ' + (baseNote || 'Tự khai báo bởi đơn vị cơ sở')).trim()
    };
    assertValidPayload_('DON_VI', rec, user);

    return withWriteLock_(function () {
      const codeKey = normalizeUnitKey_(rec.maDonVi);
      const nameKey = normalizeUnitKey_(rec.tenDonVi);
      const existing = dbReadAll_('DON_VI').some(function (d) {
        return d.recordStatus !== 'ARCHIVED' && (normalizeUnitKey_(d.maDonVi) === codeKey || normalizeUnitKey_(d.tenDonVi) === nameKey);
      });
      if (existing) throw new Error('Mã hoặc tên xã/phường đã tồn tại trong danh mục.');
      const res = dbUpsert_('DON_VI', rec);
      logAuditChange_(user, isCity ? 'CREATE' : 'SELF_REGISTER', 'DON_VI', rec.donViId, null, res.newRecord, '', (isCity ? 'Thêm mới ' : 'Tự khai báo chờ duyệt ') + rec.tenDonVi);
      return rec;
    });
  }

  if (kind === 'LIEN_DOI') {
    const tenLienDoi = normalizeText_(p.tenLienDoi);
    const maLienDoi = normalizeText_(p.maLienDoi) || makeUnitSlug_('LD', tenLienDoi);
    const now = nowIso_();
    const rec = {
      lienDoiId: generateId_('LD'),
      maLienDoi: maLienDoi,
      donViId: normalizeText_(p.donViId),
      tenLienDoi: tenLienDoi,
      tenTruong: normalizeText_(p.tenTruong || tenLienDoi),
      capHoc: normalizeText_(p.capHoc || 'TIEU_HOC'),
      hieuTruong: normalizeText_(p.hieuTruong || ''),
      giaoVienTPT: normalizeText_(p.giaoVienTPT || ''),
      emailTPT: normalizeEmail_(p.emailTPT || ''),
      tongSoHocSinh: Math.max(0, Math.floor(toNumber_(p.tongSoHocSinh, toNumber_(p.tongSoThieuNhi, 0)))),
      tongSoThieuNhi: Math.max(0, Math.floor(toNumber_(p.tongSoThieuNhi, 0))),
      tongSoDoiVien: Math.max(0, Math.floor(toNumber_(p.tongSoDoiVien, 0))),
      tongSoSaoNhiDong: Math.max(0, Math.floor(toNumber_(p.tongSoSaoNhiDong, 0))),
      soChiDoi: Math.max(0, Math.floor(toNumber_(p.soChiDoi, 0))),
      soLopNhiDong: Math.max(0, Math.floor(toNumber_(p.soLopNhiDong, 0))),
      coChiBoDang: toBoolean_(p.coChiBoDang),
      datChuanLienDoi: toBoolean_(p.datChuanLienDoi),
      sapNhapTuLienDoiId: '',
      recordStatus: status,
      createdAt: now,
      updatedAt: now
    };
    assertValidPayload_('LIEN_DOI', rec, user);
    validateForeignKeys_('LIEN_DOI', rec);

    return withWriteLock_(function () {
      const codeKey = normalizeUnitKey_(rec.maLienDoi);
      const nameKey = normalizeUnitKey_(rec.tenLienDoi);
      const existing = dbReadAll_('LIEN_DOI').some(function (l) {
        return l.recordStatus !== 'ARCHIVED' && (normalizeUnitKey_(l.maLienDoi) === codeKey || (l.donViId === rec.donViId && normalizeUnitKey_(l.tenLienDoi) === nameKey));
      });
      if (existing) throw new Error('Mã hoặc tên Liên đội đã tồn tại trong xã/phường này.');
      const res = dbUpsert_('LIEN_DOI', rec);
      logAuditChange_(user, isCity ? 'CREATE' : 'SELF_REGISTER', 'LIEN_DOI', rec.lienDoiId, null, res.newRecord, '', (isCity ? 'Thêm mới ' : 'Tự khai báo chờ duyệt ') + rec.tenLienDoi);
      return rec;
    });
  }

  throw new Error('Loại đơn vị tự khai không hợp lệ (chỉ nhận DON_VI hoặc LIEN_DOI).');
}

function approvePendingUnit_(user, kind, id) {
  const tableName = kind === 'DON_VI' ? 'DON_VI' : 'LIEN_DOI';
  assertRole_(user, CITY_ADMIN_ROLES_, tableName);
  return withWriteLock_(function () {
    const found = dbFindById_(tableName, id);
    if (!found) throw new Error('Không tìm thấy đơn vị phát sinh ' + id + '.');
    const updated = clonePlain_(found.record);
    updated.recordStatus = 'ACTIVE';
    if (kind === 'DON_VI') {
      updated.ghiChu = normalizeText_(String(updated.ghiChu || '').replace(SELF_DECLARED_TAG_, ''));
      dbUpsert_('DON_VI', updated);
    } else {
      updated.updatedAt = nowIso_();
      dbUpsert_('LIEN_DOI', updated);
      const ward = dbFindById_('DON_VI', updated.donViId);
      if (ward) {
        const activeInWard = dbReadAll_('LIEN_DOI', true).filter(function (l) {
          return l.donViId === updated.donViId && l.recordStatus === 'ACTIVE';
        }).length;
        if (activeInWard > toNumber_(ward.record.soLienDoiKeHoach, 0)) {
          const wCopy = clonePlain_(ward.record);
          wCopy.soLienDoiKeHoach = activeInWard;
          dbUpsert_('DON_VI', wCopy);
        }
      }
    }
    logAuditChange_(user, 'APPROVE', tableName, id, found.record, updated, '', 'Duyệt kích hoạt đơn vị phát sinh ' + (updated.tenDonVi || updated.tenLienDoi));
    return updated;
  });
}

function batchImportDirectory_(user, rows, replaceExisting) {
  assertRole_(user, CITY_ADMIN_ROLES_, 'LIEN_DOI');
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('Không có dòng dữ liệu hợp lệ để nạp danh mục.');
  }
  if (rows.length > 500) {
    throw new Error('Mỗi lần nhập lô tối đa 500 dòng Liên đội.');
  }

  return withWriteLock_(function () {
    const now = nowIso_();
    const today = now.slice(0, 10);
    const replace = Boolean(replaceExisting);

    const existingWards = dbReadAll_('DON_VI', true);
    const existingSchools = dbReadAll_('LIEN_DOI', true);

    const archiveWards = [];
    const archiveSchools = [];
    if (replace) {
      existingWards.forEach(function (d) {
        if (d.loaiDonVi !== 'THANH_PHO' && d.recordStatus !== 'ARCHIVED') {
          const copy = clonePlain_(d);
          copy.recordStatus = 'ARCHIVED';
          copy.soLienDoiKeHoach = 0;
          archiveWards.push(copy);
        }
      });
      existingSchools.forEach(function (l) {
        if (l.recordStatus !== 'ARCHIVED') {
          const copy = clonePlain_(l);
          copy.recordStatus = 'ARCHIVED';
          copy.updatedAt = now;
          archiveSchools.push(copy);
        }
      });
    }

    const wardByKey = {};
    if (!replace) {
      existingWards.forEach(function (d) {
        if (d.loaiDonVi !== 'THANH_PHO' && d.recordStatus !== 'ARCHIVED') {
          wardByKey['code:' + normalizeUnitKey_(d.maDonVi)] = d;
          wardByKey['name:' + normalizeUnitKey_(d.tenDonVi)] = d;
        }
      });
    }

    const schoolByKey = {};
    if (!replace) {
      existingSchools.forEach(function (l) {
        if (l.recordStatus !== 'ARCHIVED') {
          schoolByKey['code:' + normalizeUnitKey_(l.maLienDoi)] = l;
          schoolByKey['name:' + l.donViId + ':' + normalizeUnitKey_(l.tenLienDoi)] = l;
        }
      });
    }

    const wardsToUpsertMap = {};
    const schoolsToUpsert = [];
    const touchedWardIds = {};
    let addedWards = 0;
    let addedSchools = 0;
    let updatedSchools = 0;

    rows.forEach(function (r, idx) {
      const wName = normalizeText_(r && r.tenDonVi);
      const sName = normalizeText_(r && r.tenLienDoi);
      if (!wName || !sName) return;

      const rawWCode = normalizeText_(r.maDonVi);
      const wNameKey = normalizeUnitKey_(wName);
      let ward = wardByKey['name:' + wNameKey] || (rawWCode ? wardByKey['code:' + normalizeUnitKey_(rawWCode)] : null);

      if (!ward) {
        let wCode = rawWCode || makeUnitSlug_('XP', wName);
        if (!rawWCode && wardByKey['code:' + normalizeUnitKey_(wCode)]) {
          let suffix = 2;
          while (wardByKey['code:' + normalizeUnitKey_(wCode + suffix)]) suffix += 1;
          wCode = wCode + suffix;
        }
        ward = {
          donViId: generateId_('DV') + '-' + (idx + 1),
          maDonVi: wCode,
          tenDonVi: wName,
          loaiDonVi: String(r.loaiDonVi || '').toUpperCase() === 'XA' ? 'XA' : 'PHUONG',
          parentId: 'DV-TPCT',
          diaChi: '',
          nguoiPhuTrach: '',
          emailLienHe: '',
          soLienDoiKeHoach: 0,
          sapNhapTuId: '',
          ngayHieuLuc: today,
          recordStatus: 'ACTIVE',
          ghiChu: ''
        };
        wardByKey['name:' + wNameKey] = ward;
        wardByKey['code:' + normalizeUnitKey_(wCode)] = ward;
        wardsToUpsertMap[ward.donViId] = ward;
        addedWards += 1;
      }
      touchedWardIds[ward.donViId] = ward;

      const rawSCode = normalizeText_(r.maLienDoi);
      const sNameKey = 'name:' + ward.donViId + ':' + normalizeUnitKey_(sName);
      const foundSchool = (rawSCode ? schoolByKey['code:' + normalizeUnitKey_(rawSCode)] : null) || schoolByKey[sNameKey];
      const capHoc = ENUMS_.CAP_HOC.indexOf(String(r.capHoc || '')) >= 0 ? String(r.capHoc) : 'TIEU_HOC';
      const tnCount = Math.max(0, Math.floor(toNumber_(r.tongSoThieuNhi, 0)));

      if (foundSchool) {
        const copy = clonePlain_(foundSchool);
        copy.donViId = ward.donViId;
        copy.tenLienDoi = sName;
        copy.tenTruong = normalizeText_(r.tenTruong || sName);
        copy.capHoc = capHoc;
        if (r.giaoVienTPT) copy.giaoVienTPT = normalizeText_(r.giaoVienTPT);
        if (r.emailTPT && isValidEmail_(r.emailTPT)) copy.emailTPT = normalizeEmail_(r.emailTPT);
        if (tnCount > 0) {
          copy.tongSoThieuNhi = tnCount;
          copy.tongSoHocSinh = Math.max(toNumber_(copy.tongSoHocSinh, 0), tnCount);
        }
        copy.recordStatus = 'ACTIVE';
        copy.updatedAt = now;
        schoolsToUpsert.push(copy);
        schoolByKey['code:' + normalizeUnitKey_(copy.maLienDoi)] = copy;
        schoolByKey[sNameKey] = copy;
        updatedSchools += 1;
      } else {
        let sCode = rawSCode || makeUnitSlug_('LD', sName);
        if (!rawSCode && schoolByKey['code:' + normalizeUnitKey_(sCode)]) {
          let suffix = 2;
          while (schoolByKey['code:' + normalizeUnitKey_(sCode + suffix)]) suffix += 1;
          sCode = sCode + suffix;
        }
        const rec = {
          lienDoiId: generateId_('LD') + '-' + (idx + 1),
          maLienDoi: sCode,
          donViId: ward.donViId,
          tenLienDoi: sName,
          tenTruong: normalizeText_(r.tenTruong || sName),
          capHoc: capHoc,
          hieuTruong: '',
          giaoVienTPT: normalizeText_(r.giaoVienTPT || ''),
          emailTPT: r.emailTPT && isValidEmail_(r.emailTPT) ? normalizeEmail_(r.emailTPT) : '',
          tongSoHocSinh: tnCount,
          tongSoThieuNhi: tnCount,
          tongSoDoiVien: 0,
          tongSoSaoNhiDong: 0,
          soChiDoi: 0,
          soLopNhiDong: 0,
          coChiBoDang: false,
          datChuanLienDoi: false,
          sapNhapTuLienDoiId: '',
          recordStatus: 'ACTIVE',
          createdAt: now,
          updatedAt: now
        };
        schoolsToUpsert.push(rec);
        schoolByKey['code:' + normalizeUnitKey_(sCode)] = rec;
        schoolByKey[sNameKey] = rec;
        addedSchools += 1;
      }
    });

    if (archiveWards.length > 0) dbBatchUpsert_('DON_VI', archiveWards);
    if (archiveSchools.length > 0) dbBatchUpsert_('LIEN_DOI', archiveSchools);

    const wardsList = Object.keys(wardsToUpsertMap).map(function (k) { return wardsToUpsertMap[k]; });
    if (wardsList.length > 0) dbBatchUpsert_('DON_VI', wardsList);
    if (schoolsToUpsert.length > 0) dbBatchUpsert_('LIEN_DOI', schoolsToUpsert);

    // Recalculate soLienDoiKeHoach for touched wards from ACTIVE schools
    const latestSchools = dbReadAll_('LIEN_DOI', true);
    const activeByWard = {};
    latestSchools.forEach(function (l) {
      if (l.recordStatus === 'ACTIVE') {
        activeByWard[l.donViId] = (activeByWard[l.donViId] || 0) + 1;
      }
    });
    const wardsPlanUpdates = [];
    Object.keys(touchedWardIds).forEach(function (dvId) {
      const w = clonePlain_(touchedWardIds[dvId]);
      w.soLienDoiKeHoach = activeByWard[dvId] || 0;
      wardsPlanUpdates.push(w);
    });
    if (wardsPlanUpdates.length > 0) dbBatchUpsert_('DON_VI', wardsPlanUpdates);

    const summary = 'Nhập lô danh mục (' + (replace ? 'thay thế' : 'bổ sung') + '): +' + addedWards + ' xã/phường, +' + addedSchools + ' Liên đội mới, ' + updatedSchools + ' cập nhật.';
    logAuditChange_(user, 'IMPORT', 'LIEN_DOI', 'BATCH-DIR', null, { addedWards: addedWards, addedSchools: addedSchools, updatedSchools: updatedSchools, replaceExisting: replace }, '', summary);
    return {
      addedWards: addedWards,
      addedSchools: addedSchools,
      updatedSchools: updatedSchools,
      summary: summary
    };
  });
}
