/**
 * ActivityService.gs
 * Nghiệp vụ: TO_CHUC_DOI, HOAT_DONG, THAM_GIA, SAN_CHOI_TW, THAM_GIA_SAN_CHOI.
 * Hỗ trợ ghi theo lô (batch import) và kiểm tra chống trùng tiêu chí 2.2.
 */

function saveBusinessRecordCore_(user, tableName, payload, saveMode) {
  const pk = TABLE_PRIMARY_KEYS[tableName];
  const now = nowIso_();
  const schoolYear = payload.schoolYear || getConfigValue_('CURRENT_SCHOOL_YEAR', SYSTEM_CONSTANTS.DEFAULT_SCHOOL_YEAR);

  return withWriteLock_(function () {
    const existing = payload[pk] ? dbFindById_(tableName, payload[pk]) : null;
    if (existing) {
      if (existing.record.status === 'LOCKED') {
        throw new Error('Không được phép chỉnh sửa bản ghi đã khóa số liệu (LOCKED).');
      }
      // Bắt buộc kiểm tra quyền ghi trên bản ghi HIỆN TẠI trong DB trước khi hợp nhất payload (chống IDOR ghi đè chéo trường/phường)
      assertWriteTablePayload_(user, tableName, existing.record);
      if (
        payload.lienDoiId !== undefined &&
        String(payload.lienDoiId) !== String(existing.record.lienDoiId || '')
      ) {
        denyAccess_(user, tableName, existing.record[pk], 'Không được phép chuyển đổi Liên đội sở hữu bản ghi đã tạo.');
      }
    }

    const rec = Object.assign({}, existing ? existing.record : {}, payload);
    if (!rec[pk]) rec[pk] = generateId_(tableName.slice(0, 4));
    rec.schoolYear = schoolYear;
    rec.recordStatus = rec.recordStatus || 'ACTIVE';

    // Luôn suy diễn donViId có thẩm quyền từ bảng LIEN_DOI trên máy chủ (không tin client)
    if (rec.lienDoiId) {
      const ldFound = dbFindById_('LIEN_DOI', rec.lienDoiId);
      if (!ldFound) {
        throw new Error('Không tìm thấy Liên đội tham chiếu lienDoiId = ' + rec.lienDoiId);
      }
      rec.donViId = String(ldFound.record.donViId || '');
    }

    // Kiểm tra quyền ghi trên bản ghi đích cuối cùng
    assertWriteTablePayload_(user, tableName, rec);

    // Luôn ép quy tắc 2.2: không lọc trùng giữa các sân chơi khác nhau
    if (tableName === 'SAN_CHOI_TW') {
      rec.tinhTrungGiuaCacSanChoi = false;
    }

    assertValidPayload_(tableName, rec, user);
    validateForeignKeys_(tableName, rec);

    const dupErr = dbCheckDuplicate_(tableName, rec);
    if (dupErr) throw new Error(dupErr);

    const actorIdentity = user.username || user.email || user.userId;
    rec.updatedBy = actorIdentity;
    rec.updatedAt = now;
    if (!existing) {
      rec.createdBy = actorIdentity;
      rec.createdAt = now;
      rec.version = 1;
      rec.status = saveMode === 'SUBMITTED' ? 'SUBMITTED' : 'DRAFT';
    } else {
      rec.version = toNumber_(existing.record.version, 1) + 1;
      // Chỉ cho phép client lưu DRAFT hoặc SUBMITTED; cấm tự đặt APPROVED/LOCKED
      if (saveMode === 'SUBMITTED' && ['DRAFT', 'NEED_REVISION'].indexOf(existing.record.status) >= 0) {
        rec.status = 'SUBMITTED';
      } else if (saveMode === 'DRAFT' && existing.record.status !== 'APPROVED') {
        rec.status = 'DRAFT';
      }
    }
    if (rec.status === 'SUBMITTED' && !rec.submittedAt) {
      rec.submittedAt = now;
    }

    const res = dbUpsert_(tableName, rec);
    logAuditChange_(
      user,
      res.action,
      tableName,
      rec[pk],
      res.oldRecord,
      res.newRecord,
      '',
      (res.action === 'CREATE' ? 'Tạo mới ' : 'Cập nhật ') + tableName + ' (' + rec.status + ')'
    );
    return rec;
  });
}

function batchImportPlaygroundEntries_(user, entries, saveMode) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('Danh sách lượt tham gia sân chơi trống.');
  }
  if (entries.length > 500) {
    throw new Error('Mỗi lần nhập theo lô tối đa 500 dòng để đảm bảo thời gian thực thi.');
  }
  const now = nowIso_();
  const mode = saveMode === 'SUBMITTED' ? 'SUBMITTED' : 'DRAFT';
  const schoolYear = getConfigValue_('CURRENT_SCHOOL_YEAR', SYSTEM_CONSTANTS.DEFAULT_SCHOOL_YEAR);

  return withWriteLock_(function () {
    const ldMap = {};
    dbReadAll_('LIEN_DOI', true).forEach(function (l) {
      ldMap[String(l.lienDoiId)] = l;
    });
    const pgSet = {};
    dbReadAll_('SAN_CHOI_TW', true).forEach(function (p) {
      if (p.recordStatus === 'ACTIVE') pgSet[String(p.sanChoiId)] = true;
    });
    const existingById = {};
    dbReadAll_('THAM_GIA_SAN_CHOI', true).forEach(function (r) {
      existingById[String(r.thamGiaSCId)] = r;
    });

    // Kiểm tra quyền, khóa ngoại, trạng thái LOCKED và validate TOÀN BỘ trước khi ghi (atomic batch)
    const prepared = entries.map(function (item, idx) {
      const ldId = normalizeText_(item.lienDoiId);
      const ld = ldMap[ldId];
      if (!ld) {
        throw new Error('Lỗi tại dòng ' + (idx + 1) + ': Không tìm thấy Liên đội ' + ldId + '.');
      }
      const authDvId = String(ld.donViId || '');

      const providedId = item.thamGiaSCId ? normalizeText_(item.thamGiaSCId) : '';
      const existing = providedId ? existingById[providedId] : null;
      if (existing) {
        if (existing.status === 'LOCKED') {
          throw new Error('Lỗi tại dòng ' + (idx + 1) + ': Bản ghi ' + providedId + ' đã khóa số liệu (LOCKED).');
        }
        assertWriteLienDoi_(user, String(existing.lienDoiId || ''), resolveAuthoritativeDonViId_(existing.lienDoiId, existing.donViId), 'THAM_GIA_SAN_CHOI');
      }

      assertWriteLienDoi_(user, ldId, authDvId, 'THAM_GIA_SAN_CHOI');
      const scId = normalizeText_(item.sanChoiId);
      if (!pgSet[scId]) {
        throw new Error('Lỗi tại dòng ' + (idx + 1) + ': Sân chơi Trung ương không tồn tại hoặc không còn hiệu lực (' + scId + ').');
      }

      const rec = {
        thamGiaSCId: providedId || generateId_('TSC'),
        sanChoiId: scId,
        lienDoiId: ldId,
        donViId: authDvId,
        schoolYear: item.schoolYear || schoolYear,
        maHocSinhAnDanh: normalizeText_(item.maHocSinhAnDanh).toUpperCase(),
        vongThi: normalizeText_(item.vongThi),
        baiDuThiId: normalizeText_(item.baiDuThiId || ''),
        soBuoiThamGia: toNumber_(item.soBuoiThamGia, 1),
        ngayThamGia: normalizeText_(item.ngayThamGia),
        datGiaiCap: normalizeText_(item.datGiaiCap || 'KHONG'),
        laHocSinhChuyenTruong: toBoolean_(item.laHocSinhChuyenTruong),
        tuLienDoiId: normalizeText_(item.tuLienDoiId || ''),
        status: existing && existing.status === 'APPROVED' ? 'APPROVED' : mode,
        recordStatus: 'ACTIVE',
        createdBy: existing ? existing.createdBy : user.email,
        createdAt: existing ? existing.createdAt : now,
        updatedBy: user.email,
        updatedAt: now,
        submittedAt: mode === 'SUBMITTED' ? now : (existing ? existing.submittedAt : ''),
        reviewedBy: existing ? existing.reviewedBy : '',
        reviewNote: existing ? existing.reviewNote : '',
        approvedBy: existing ? existing.approvedBy : '',
        approvedAt: existing ? existing.approvedAt : '',
        lockedBy: '',
        lockedAt: '',
        unlockReason: existing ? existing.unlockReason : '',
        version: existing ? toNumber_(existing.version, 1) + 1 : 1
      };
      const check = validateRecordPayload_('THAM_GIA_SAN_CHOI', rec);
      if (!check.valid) {
        throw new Error('Lỗi tại dòng ' + (idx + 1) + ': ' + check.errors.join(' '));
      }
      return rec;
    });

    const result = dbBatchUpsert_('THAM_GIA_SAN_CHOI', prepared);
    logAudit_({
      userId: user.userId,
      userEmail: user.email,
      userRole: user.roles.join(','),
      action: 'CREATE',
      tableName: 'THAM_GIA_SAN_CHOI',
      recordId: 'BATCH-' + prepared.length,
      summary: 'Nhập theo lô ' + prepared.length + ' lượt sân chơi TW (' + mode + ', tạo mới ' + result.created + ', cập nhật ' + result.updated + ')'
    });
    return result;
  });
}

function getPlaygroundDeduplicationSummary_(user, filters) {
  const unitSets = getActiveUnitSets_();
  const f = filters || {};
  const allowedStatuses = f.approvedOnly
    ? { APPROVED: true, LOCKED: true }
    : { DRAFT: true, SUBMITTED: true, UNDER_REVIEW: true, APPROVED: true, LOCKED: true };

  const pgSet = {};
  dbReadAll_('SAN_CHOI_TW').forEach(function (p) {
    if (p.recordStatus === 'ACTIVE') pgSet[p.sanChoiId] = true;
  });

  const scopedRows = filterRecordsByScope_(
    user,
    'THAM_GIA_SAN_CHOI',
    dbReadAll_('THAM_GIA_SAN_CHOI'),
    unitSets.ldToDonViMap
  );
  const ldSet = {};
  unitSets.lienDois.forEach(function (l) { ldSet[l.lienDoiId] = true; });
  return countCriterion22_(scopedRows, pgSet, ldSet, allowedStatuses);
}
