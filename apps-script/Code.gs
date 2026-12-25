/**
 * Code.gs
 * Điểm vào Google Apps Script Web App và toàn bộ API RPC được bảo vệ RBAC phía máy chủ.
 * Mọi API đều xác thực Google Account, kiểm tra quyền/phạm vi, khóa ghi LockService và ghi AUDIT_LOG.
 */

function doGet() {
  const tpl = HtmlService.createTemplateFromFile('Index');
  return tpl.evaluate()
    .setTitle('Hệ thống Quản lý Công tác Đội TP Cần Thơ 2026–2027')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function apiWrap_(fn) {
  try {
    return buildSuccess_(fn());
  } catch (err) {
    return buildError_(err);
  }
}

function buildLienDoiToDonViMap_() {
  const map = {};
  dbReadAll_('LIEN_DOI').forEach(function (l) {
    map[String(l.lienDoiId)] = String(l.donViId || '');
  });
  return map;
}

// =========================================================================
// 1. KHỞI ĐỘNG & HỆ THỐNG
// =========================================================================

function apiGetBootstrap() {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    touchUserLastLogin_(user);
    const health = checkSystemHealth();
    const donVis = dbReadAll_('DON_VI').filter(function (d) {
      return d.recordStatus === 'ACTIVE' && (canReadAllCity_(user) || canAccessDonVi_(user, d.donViId));
    });
    const lienDois = dbReadAll_('LIEN_DOI').filter(function (l) {
      return l.recordStatus === 'ACTIVE' && canAccessLienDoi_(user, l.lienDoiId, l.donViId);
    });
    return {
      user: user,
      nonce: issueSessionNonce_(user),
      permissions: getPermissionSummary_(user),
      schoolYear: getConfigValue_('CURRENT_SCHOOL_YEAR', SYSTEM_CONSTANTS.DEFAULT_SCHOOL_YEAR),
      donVis: donVis,
      lienDois: lienDois,
      health: health
    };
  });
}

function apiCheckSystemHealth(nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    assertRole_(user, CITY_ADMIN_ROLES_, 'SYSTEM');
    return checkSystemHealth();
  });
}

function apiRunTestSuite(nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    assertRole_(user, CITY_ADMIN_ROLES_, 'TESTS');
    return runAllTests();
  });
}

// =========================================================================
// 2. ĐỌC / GHI / LƯU TRỮ DỮ LIỆU CHUNG (18 BẢNG)
// =========================================================================

function apiListRecords(tableName, filters, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    if (!SHEET_SCHEMAS[tableName]) {
      throw new Error('Bảng dữ liệu không tồn tại: ' + tableName);
    }
    assertReadTable_(user, tableName);

    if (tableName === 'AUDIT_LOG') {
      return queryAuditLogs_(user, filters || {});
    }
    if (tableName === 'USERS') {
      return listUsers_(user, filters || {});
    }

    const f = filters || {};
    const ldToDv = buildLienDoiToDonViMap_();
    let rows = filterRecordsByScope_(user, tableName, dbReadAll_(tableName), ldToDv);

    if (f.recordStatus && f.recordStatus !== 'ALL') {
      rows = rows.filter(function (r) { return r.recordStatus === f.recordStatus; });
    } else if (f.includeInactive !== true && ['TO_CHUC_DOI', 'HOAT_DONG', 'THAM_GIA', 'THAM_GIA_SAN_CHOI', 'REN_LUYEN', 'HO_TRO', 'QUYEN_TRE_EM', 'BAO_VE_TRE_EM', 'KIEM_TRA', 'DOI_MOI', 'BAO_CAO'].indexOf(tableName) >= 0) {
      rows = rows.filter(function (r) { return r.recordStatus !== 'ARCHIVED'; });
    }
    if (f.status && f.status !== 'ALL') {
      rows = rows.filter(function (r) { return r.status === f.status; });
    }
    if (f.schoolYear && f.schoolYear !== 'ALL') {
      rows = rows.filter(function (r) { return r.schoolYear === f.schoolYear; });
    }
    if (f.donViId && f.donViId !== 'ALL') {
      rows = rows.filter(function (r) {
        const dvId = r.donViId || ldToDv[r.lienDoiId] || '';
        return dvId === f.donViId;
      });
    }
    if (f.lienDoiId && f.lienDoiId !== 'ALL') {
      rows = rows.filter(function (r) { return r.lienDoiId === f.lienDoiId; });
    }
    if (f.kyBaoCao && f.kyBaoCao !== 'ALL') {
      rows = rows.filter(function (r) { return r.kyBaoCao === f.kyBaoCao; });
    }
    if (f.sanChoiId && f.sanChoiId !== 'ALL') {
      rows = rows.filter(function (r) { return r.sanChoiId === f.sanChoiId; });
    }
    if (f.limit && Number(f.limit) > 0) {
      rows = rows.slice(0, Number(f.limit));
    }
    return rows;
  });
}

function apiGetRecordById(tableName, recordId, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    if (!SHEET_SCHEMAS[tableName]) {
      throw new Error('Bảng dữ liệu không tồn tại: ' + tableName);
    }
    assertReadTable_(user, tableName);
    const found = dbFindById_(tableName, recordId);
    if (!found) {
      throw new Error('Không tìm thấy bản ghi ' + recordId + ' trong bảng ' + tableName + '.');
    }
    const ldToDv = buildLienDoiToDonViMap_();
    const scoped = filterRecordsByScope_(user, tableName, [found.record], ldToDv);
    if (scoped.length === 0) {
      denyAccess_(user, tableName, recordId, 'Bản ghi nằm ngoài phạm vi quản lý được phân quyền.');
    }
    return scoped[0];
  });
}

function apiSaveRecord(tableName, payload, saveMode, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    if (!SHEET_SCHEMAS[tableName]) {
      throw new Error('Bảng dữ liệu không hợp lệ: ' + tableName);
    }
    if (tableName === 'AUDIT_LOG' || tableName === 'CHAM_DIEM') {
      throw new Error('Bảng ' + tableName + ' chỉ cho phép ghi thông qua nghiệp vụ hệ thống.');
    }
    if (tableName === 'USERS') {
      return saveUser_(user, payload || {});
    }
    if (tableName === 'DON_VI') {
      return saveDonVi_(user, payload || {});
    }
    if (tableName === 'LIEN_DOI') {
      return saveLienDoi_(user, payload || {});
    }
    if (tableName === 'CONFIG') {
      assertRole_(user, CITY_ADMIN_ROLES_, 'CONFIG');
      assertValidPayload_('CONFIG', payload || {}, user);
      const key = normalizeText_(payload.key);
      if (!key) throw new Error('Thiếu khóa cấu hình (key).');
      return withWriteLock_(function () {
        const res = setConfigValue_(
          key,
          payload.value,
          user.email,
          payload.group || 'SYSTEM',
          payload.description || '',
          payload.isOfficial
        );
        logAuditChange_(user, 'CONFIG_UPDATE', 'CONFIG', key, null, res, payload.description || '', 'Cập nhật cấu hình ' + key);
        return res;
      });
    }
    return saveBusinessRecordCore_(user, tableName, payload || {}, saveMode);
  });
}

function apiArchiveRecord(tableName, recordId, reason, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    if (!SHEET_SCHEMAS[tableName] || ['AUDIT_LOG', 'CHAM_DIEM', 'CONFIG', 'USERS'].indexOf(tableName) >= 0) {
      throw new Error('Không hỗ trợ lưu trữ mềm đối với bảng ' + tableName + '.');
    }
    return withWriteLock_(function () {
      const found = dbFindById_(tableName, recordId);
      if (!found) {
        throw new Error('Không tìm thấy bản ghi ' + recordId + ' trong bảng ' + tableName + '.');
      }
      const rec = found.record;
      assertWriteTablePayload_(user, tableName, rec);
      if (rec.status === 'LOCKED') {
        throw new Error('Không được lưu trữ bản ghi đã khóa số liệu (LOCKED).');
      }
      const oldSnap = clonePlain_(rec);
      const archived = dbSoftArchive_(tableName, recordId, user.email);
      logAuditChange_(
        user,
        'ARCHIVE',
        tableName,
        recordId,
        oldSnap,
        archived.newRecord,
        normalizeText_(reason),
        'Lưu trữ mềm bản ghi (không xóa vật lý)'
      );
      return archived.newRecord;
    });
  });
}

// =========================================================================
// 3. QUẢN TRỊ ĐƠN VỊ, LIÊN ĐỘI & NGƯỜI DÙNG
// =========================================================================

function apiGetUnitHierarchy(nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return getUnitHierarchy_(user);
  });
}

function apiSaveDonVi(payload, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return saveDonVi_(user, payload || {});
  });
}

function apiSaveLienDoi(payload, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return saveLienDoi_(user, payload || {});
  });
}

function apiMergeDonVi(sourceDonViId, targetDonViId, reason, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return mergeDonVi_(user, sourceDonViId, targetDonViId, reason);
  });
}

function apiGetDirectoryStats(nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return getDirectoryStats_(user);
  });
}

function apiSelfRegisterUnit(kind, payload, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return selfRegisterUnit_(user, kind, payload || {});
  });
}

function apiApprovePendingUnit(kind, id, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return approvePendingUnit_(user, kind, id);
  });
}

function apiBatchImportDirectory(rows, replaceExisting, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return batchImportDirectory_(user, rows || [], Boolean(replaceExisting));
  });
}

function apiSeedOfficialDirectory(replaceExisting, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    assertRole_(user, CITY_ADMIN_ROLES_, 'LIEN_DOI');
    return batchImportDirectory_(user, getOfficialDirectoryRows_(), Boolean(replaceExisting));
  });
}

function apiListUsers(filters, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return listUsers_(user, filters || {});
  });
}

function apiSaveUser(payload, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return saveUser_(user, payload || {});
  });
}

function apiToggleUserActive(targetUserId, nextActive, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return toggleUserActive_(user, targetUserId, nextActive);
  });
}

function apiDeleteUser(targetUserId, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return deleteUser_(user, targetUserId);
  });
}

function apiProvisionSchoolAccounts(nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return provisionAllSchoolAccounts_(user);
  });
}

function apiLoginWithUsername(username, password) {
  return apiWrap_(function () {
    return authenticateByUsername_(username, password);
  });
}

function apiChangeOwnPassword(currentPassword, newPassword, sessionToken, nonce) {
  return apiWrap_(function () {
    let user = null;
    if (sessionToken) {
      const cachedUserId = CacheService.getScriptCache().get('USR_TOK_' + String(sessionToken));
      if (!cachedUserId) throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
      const found = dbFindById_('USERS', cachedUserId);
      if (!found || !toBoolean_(found.record.active)) throw new Error('Tài khoản không hợp lệ hoặc đã khóa.');
      user = {
        userId: String(found.record.userId),
        email: String(found.record.email || ''),
        fullName: String(found.record.fullName || ''),
        roles: parseJsonArray_(found.record.roles)
      };
    } else {
      user = getCurrentUser_();
      verifySessionNonce_(user, nonce);
    }
    return changeOwnPassword_(user, currentPassword, newPassword);
  });
}

function apiResetSchoolPassword(targetUserId, newPassword, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return resetSchoolPassword_(user, targetUserId, newPassword);
  });
}

// =========================================================================
// 4. NGHIỆP VỤ SÂN CHƠI TW (TIÊU CHÍ 2.2), HỖ TRỢ TRẺ EM & KIỂM TRA
// =========================================================================

function apiBatchImportPlaygroundEntries(entries, saveMode, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return batchImportPlaygroundEntries_(user, entries || [], saveMode);
  });
}

function apiGetPlaygroundDedupSummary(filters, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return getPlaygroundDeduplicationSummary_(user, filters || {});
  });
}

function apiRespondInspectionRemediation(kiemTraId, daKhacPhuc, ngayHoanThanh, note, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return respondInspectionRemediation_(user, kiemTraId, daKhacPhuc, ngayHoanThanh, note);
  });
}

function apiGetStudentSupportStats(phamVi, donViId, lienDoiId, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return getAggregatedStudentSupportStats_(user, phamVi, donViId, lienDoiId);
  });
}

// =========================================================================
// 5. QUY TRÌNH 06 TRẠNG THÁI (WORKFLOW) & KHÓA SỐ LIỆU
// =========================================================================

function apiTransitionWorkflow(tableName, recordId, targetStatus, note, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return transitionRecordStatus_(user, tableName, recordId, targetStatus, note);
  });
}

function apiBatchTransitionWorkflow(tableName, recordIds, targetStatus, note, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return batchTransitionWorkflow_(user, tableName, recordIds || [], targetStatus, note);
  });
}

function apiUnlockRecord(tableName, recordId, reason, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return unlockLockedRecord_(user, tableName, recordId, reason);
  });
}

// =========================================================================
// 6. BỘ MÁY CHẤM ĐIỂM 08 CHỈ SỐ & SO SÁNH ĐƠN VỊ
// =========================================================================

function apiRunScoring(options, persistSnapshot, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    const opts = options || {};
    if (opts.phamVi === 'LIEN_DOI') {
      const authDvId = resolveAuthoritativeDonViId_(opts.lienDoiId || '', opts.donViId || '');
      if (!canAccessLienDoi_(user, opts.lienDoiId || '', authDvId)) {
        denyAccess_(user, 'CHAM_DIEM', opts.lienDoiId || '', 'Không có quyền chạy tính điểm cho Liên đội này.');
      }
      opts.donViId = authDvId;
    }
    if (opts.phamVi === 'XA_PHUONG' && !canAccessDonVi_(user, opts.donViId || '')) {
      denyAccess_(user, 'CHAM_DIEM', opts.donViId || '', 'Không có quyền chạy tính điểm cho đơn vị này.');
    }
    if ((!opts.phamVi || opts.phamVi === 'THANH_PHO') && !canReadAllCity_(user)) {
      denyAccess_(user, 'CHAM_DIEM', 'THANH_PHO', 'Không có quyền xem điểm tổng hợp toàn thành phố.');
    }
    if (persistSnapshot && opts.mode === 'OFFICIAL_LOCKED') {
      assertRole_(user, CITY_ADMIN_ROLES_, 'CHAM_DIEM');
    } else if (persistSnapshot && isAuditorOnly_(user)) {
      denyAccess_(user, 'CHAM_DIEM', '', 'Cán bộ kiểm tra chỉ có quyền chạy mô phỏng, không lưu bản chụp điểm.');
    }
    return runScoringEngine_(opts, user.email, Boolean(persistSnapshot));
  });
}

function apiGetDistrictComparison(mode, kyDanhGia, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return runDistrictComparison_(user, mode, kyDanhGia);
  });
}

function apiConfirmCriterionNA(code, confirmed, reason, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    assertCanConfirmNA_(user);
    const cleanCode = normalizeText_(code);
    const validCode = DEFAULT_CRITERIA_CONFIG.some(function (c) { return c.code === cleanCode; });
    if (!validCode) {
      throw new Error('Mã tiêu chí không hợp lệ: ' + cleanCode);
    }
    const cleanReason = normalizeText_(reason);
    if (confirmed && cleanReason.length < 5) {
      throw new Error('Khi xác nhận N/A bắt buộc nhập lý do rõ ràng (tối thiểu 5 ký tự).');
    }
    return withWriteLock_(function () {
      const map = safeJsonParse_(getConfigValue_('NA_CONFIRMATIONS_JSON', '{}'), {});
      const oldMap = clonePlain_(map);
      map[cleanCode] = {
        confirmed: Boolean(confirmed),
        reason: cleanReason,
        confirmedBy: user.email,
        confirmedAt: nowIso_()
      };
      setConfigValue_(
        'NA_CONFIRMATIONS_JSON',
        JSON.stringify(map),
        user.email,
        'CRITERIA',
        'Danh sách tiêu chí được TP xác nhận N/A kèm lý do',
        true
      );
      logAuditChange_(
        user,
        'CONFIG_UPDATE',
        'CONFIG',
        'NA_' + cleanCode,
        oldMap[cleanCode] || null,
        map[cleanCode],
        cleanReason,
        (confirmed ? 'Xác nhận N/A tiêu chí ' : 'Bỏ N/A tiêu chí ') + cleanCode
      );
      return map;
    });
  });
}

// =========================================================================
// 7. BÁO CÁO, DỰ THẢO AI (TÙY CHỌN) & XUẤT DRIVE
// =========================================================================

function apiBuildReportPreview(params, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return buildStructuredReportData_(user, params || {});
  });
}

function apiGenerateReport(params, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    if (isAuditorOnly_(user)) {
      denyAccess_(user, 'BAO_CAO', '', 'Cán bộ kiểm tra chỉ có quyền xem và xuất báo cáo.');
    }
    return generateReport_(user, params || {});
  });
}

function apiDraftReportNarrativeAI(baoCaoId, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return draftReportNarrativeWithAi_(user, baoCaoId);
  });
}

function apiExportReport(baoCaoId, format, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return exportReportToDrive_(user, baoCaoId, format || 'PDF');
  });
}

// =========================================================================
// 8. NHẬT KÝ KIỂM TOÁN & SAO LƯU / PHỤC HỒI
// =========================================================================

function apiGetAuditLogs(filters, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return queryAuditLogs_(user, filters || {});
  });
}

function apiGetAuditStats(nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return getAuditSummaryStats_(user);
  });
}

function apiCreateBackup(label, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return createBackupSnapshot_(user, label);
  });
}

function apiListBackups(nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return listBackups_(user);
  });
}

function apiRestoreBackup(backupFileId, confirmText, nonce) {
  return apiWrap_(function () {
    const user = getCurrentUser_();
    verifySessionNonce_(user, nonce);
    return restoreFromBackup_(user, backupFileId, confirmText);
  });
}
