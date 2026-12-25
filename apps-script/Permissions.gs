/**
 * Permissions.gs
 * Hệ thống kiểm soát phân quyền RBAC đa vai trò, đa phạm vi đơn vị ở phía máy chủ.
 * Mọi API đọc và ghi bắt buộc gọi kiểm tra qua tệp này; ẩn nút ở giao diện KHÔNG phải bảo mật.
 */

const OWNER_SUPER_ADMIN_EMAIL_ = 'phu.tanan59@gmail.com';
const CITY_WIDE_READ_ROLES_ = ['SUPER_ADMIN', 'CITY_ADMIN', 'AUDITOR'];
const CITY_ADMIN_ROLES_ = ['SUPER_ADMIN', 'CITY_ADMIN'];
const CATALOG_WRITE_TABLES_ = ['DON_VI', 'LIEN_DOI', 'SAN_CHOI_TW', 'CONFIG'];
const SCHOOL_SCOPED_TABLES_ = [
  'TO_CHUC_DOI', 'HOAT_DONG', 'THAM_GIA', 'THAM_GIA_SAN_CHOI',
  'REN_LUYEN', 'HO_TRO', 'QUYEN_TRE_EM', 'BAO_VE_TRE_EM', 'DOI_MOI'
];

function hasRole_(user, allowedRoles) {
  if (!user || !user.active || !Array.isArray(user.roles)) return false;
  return user.roles.some(function (r) {
    return allowedRoles.indexOf(r) >= 0;
  });
}

function isOwnerAdmin_(user) {
  return Boolean(user && user.active && normalizeEmail_(user.email) === OWNER_SUPER_ADMIN_EMAIL_);
}

function isAdminRoles_(roles) {
  if (!Array.isArray(roles)) return false;
  return roles.some(function (r) {
    return CITY_ADMIN_ROLES_.indexOf(r) >= 0;
  });
}

function canManageAdmins_(user) {
  return isOwnerAdmin_(user);
}

function canDeleteUser_(actor, targetRoles, targetEmail, targetUserId) {
  if (!hasRole_(actor, CITY_ADMIN_ROLES_)) return false;
  if (normalizeEmail_(targetEmail) === OWNER_SUPER_ADMIN_EMAIL_) return false;
  if (String(actor.userId) === String(targetUserId)) return false;
  if (isAdminRoles_(targetRoles) && !isOwnerAdmin_(actor)) return false;
  return true;
}

function isAuditorOnly_(user) {
  return Boolean(user && user.roles && user.roles.length === 1 && user.roles[0] === 'AUDITOR');
}

function canReadAllCity_(user) {
  return hasRole_(user, CITY_WIDE_READ_ROLES_);
}

function canAccessDonVi_(user, donViId) {
  if (!user || !user.active) return false;
  if (canReadAllCity_(user)) return true;
  if (hasRole_(user, ['DISTRICT_ADMIN']) && user.donViIds.indexOf(String(donViId)) >= 0) {
    return true;
  }
  return false;
}

function canAccessLienDoi_(user, lienDoiId, donViId) {
  if (!user || !user.active) return false;
  if (canReadAllCity_(user)) return true;
  if (hasRole_(user, ['DISTRICT_ADMIN']) && user.donViIds.indexOf(String(donViId)) >= 0) {
    return true;
  }
  if (hasRole_(user, ['SCHOOL_ADMIN']) && user.lienDoiIds.indexOf(String(lienDoiId)) >= 0) {
    return true;
  }
  return false;
}

function isSchoolOnlyUser_(user) {
  return Boolean(
    user &&
    user.active &&
    hasRole_(user, ['SCHOOL_ADMIN']) &&
    !hasRole_(user, ['SUPER_ADMIN', 'CITY_ADMIN', 'DISTRICT_ADMIN', 'AUDITOR']) &&
    Array.isArray(user.lienDoiIds) &&
    user.lienDoiIds.length > 0
  );
}

/**
 * Chỉ khi tài khoản Liên đội (SCHOOL_ADMIN) đang đăng nhập mới có quyền điền/sửa
 * số liệu của chính Liên đội mình — và CHỈ Liên đội mình.
 */
function canWriteLienDoi_(user, lienDoiId, donViId) {
  if (!isSchoolOnlyUser_(user)) return false;
  return Boolean(lienDoiId) && user.lienDoiIds.indexOf(String(lienDoiId)) >= 0;
}

function denyAccess_(user, tableName, recordId, message) {
  logAudit_({
    userId: user ? user.userId : 'UNKNOWN',
    userEmail: user ? user.email : 'unknown',
    userRole: user && user.roles ? user.roles.join(',') : 'NONE',
    action: 'ACCESS_DENIED',
    tableName: tableName || 'SYSTEM',
    recordId: recordId || '-',
    summary: message
  });
  throw new Error(message);
}

function assertRole_(user, allowedRoles, contextTable) {
  if (!hasRole_(user, allowedRoles)) {
    denyAccess_(
      user,
      contextTable,
      '-',
      'Không đủ thẩm quyền. Yêu cầu một trong các vai trò: ' + allowedRoles.join(', ')
    );
  }
}

function assertReadTable_(user, tableName) {
  if (!SHEET_SCHEMAS[tableName]) {
    throw new Error('Bảng dữ liệu không hợp lệ: ' + tableName);
  }
  if (tableName === 'AUDIT_LOG') {
    assertRole_(user, CITY_WIDE_READ_ROLES_, 'AUDIT_LOG');
  }
  if (tableName === 'USERS') {
    assertRole_(user, CITY_ADMIN_ROLES_, 'USERS');
  }
}

function assertWriteLienDoi_(user, lienDoiId, donViId, tableName) {
  if (isAuditorOnly_(user)) {
    denyAccess_(
      user,
      tableName,
      lienDoiId,
      'Cán bộ kiểm tra (AUDITOR) chỉ được xem, đối chiếu, nhận xét — không được sửa dữ liệu gốc.'
    );
  }
  if (!canWriteLienDoi_(user, lienDoiId, donViId)) {
    denyAccess_(
      user,
      tableName,
      lienDoiId,
      'Từ chối truy cập: Chỉ tài khoản Liên đội đang đăng nhập mới có quyền điền hoặc chỉnh sửa số liệu của chính Liên đội mình.'
    );
  }
}

function resolveAuthoritativeDonViId_(lienDoiId, fallbackDonViId) {
  if (!lienDoiId) return String(fallbackDonViId || '');
  const ld = dbFindById_('LIEN_DOI', lienDoiId);
  if (ld && ld.record && ld.record.donViId) {
    return String(ld.record.donViId);
  }
  return String(fallbackDonViId || '');
}

function assertWriteTablePayload_(user, tableName, payload) {
  if (!SHEET_SCHEMAS[tableName]) {
    throw new Error('Bảng không hợp lệ: ' + tableName);
  }
  if (tableName === 'AUDIT_LOG') {
    denyAccess_(user, 'AUDIT_LOG', '-', 'AUDIT_LOG là bảng chỉ ghi nối thêm nội bộ.');
  }
  if (tableName === 'USERS') {
    assertRole_(user, CITY_ADMIN_ROLES_, 'USERS');
    return;
  }
  if (CATALOG_WRITE_TABLES_.indexOf(tableName) >= 0) {
    assertRole_(user, CITY_ADMIN_ROLES_, tableName);
    return;
  }
  const authDvId = resolveAuthoritativeDonViId_(payload.lienDoiId, payload.donViId);
  if (tableName === 'KIEM_TRA') {
    // AUDITOR, CITY_ADMIN, SUPER_ADMIN hoặc DISTRICT_ADMIN trong phạm vi mới được tạo/cập nhật biên bản kiểm tra
    if (hasRole_(user, CITY_ADMIN_ROLES_) || hasRole_(user, ['AUDITOR'])) return;
    if (hasRole_(user, ['DISTRICT_ADMIN']) && user.donViIds.indexOf(authDvId) >= 0) return;
    // Liên đội chỉ được cập nhật trường phản hồi khắc phục ở API riêng
    denyAccess_(user, 'KIEM_TRA', payload.lienDoiId || '-', 'Không có quyền ghi biên bản kiểm tra.');
  }
  if (tableName === 'CHAM_DIEM') {
    assertRole_(user, CITY_ADMIN_ROLES_, 'CHAM_DIEM');
    return;
  }
  if (SCHOOL_SCOPED_TABLES_.indexOf(tableName) >= 0) {
    assertWriteLienDoi_(user, String(payload.lienDoiId || ''), authDvId, tableName);
    return;
  }
  if (tableName === 'BAO_CAO') {
    if (hasRole_(user, CITY_ADMIN_ROLES_)) return;
    if (payload.phamVi === 'THANH_PHO') {
      denyAccess_(user, 'BAO_CAO', '-', 'Chỉ Hội đồng Đội thành phố được lập báo cáo cấp thành phố.');
    }
    if (payload.phamVi === 'XA_PHUONG' && !canAccessDonVi_(user, payload.donViId)) {
      denyAccess_(user, 'BAO_CAO', payload.donViId, 'Vượt phạm vi lập báo cáo cấp xã/phường.');
    }
    if (payload.phamVi === 'LIEN_DOI') {
      assertWriteLienDoi_(user, String(payload.lienDoiId || ''), authDvId, 'BAO_CAO');
    }
  }
}

function assertCanReviewOrApprove_(user, donViId, tableName, recordId) {
  if (hasRole_(user, CITY_ADMIN_ROLES_)) return;
  if (hasRole_(user, ['DISTRICT_ADMIN']) && donViId && user.donViIds.indexOf(String(donViId)) >= 0) {
    return;
  }
  denyAccess_(user, tableName, recordId, 'Không có thẩm quyền kiểm tra hoặc xác nhận hồ sơ này.');
}

function assertCanLockOrUnlock_(user, tableName, recordId) {
  assertRole_(user, CITY_ADMIN_ROLES_, tableName);
}

function assertCanConfirmNA_(user) {
  assertRole_(user, CITY_ADMIN_ROLES_, 'CONFIG');
}

function assertCanRestoreBackup_(user) {
  assertRole_(user, ['SUPER_ADMIN'], 'RESTORE');
}

function assertCanManageUsers_(user, targetRoles) {
  assertRole_(user, CITY_ADMIN_ROLES_, 'USERS');
  // Chỉ tài khoản chủ sở hữu (phu.tanan59@gmail.com) mới được cấp hoặc quản lý vai trò quản trị viên
  if (isAdminRoles_(targetRoles) && !isOwnerAdmin_(user)) {
    denyAccess_(user, 'USERS', '-', 'Chỉ tài khoản chủ sở hữu (' + OWNER_SUPER_ADMIN_EMAIL_ + ') mới được thêm hoặc cập nhật vai trò quản trị viên (SUPER_ADMIN, CITY_ADMIN).');
  }
}

function filterRecordsByScope_(user, tableName, rows, ldToDonViMap) {
  if (canReadAllCity_(user)) return rows;
  if (tableName === 'SAN_CHOI_TW' || tableName === 'CONFIG') return rows;
  return rows.filter(function (r) {
    const ldId = String(r.lienDoiId || '');
    const dvId = String(r.donViId || (ldId && ldToDonViMap ? ldToDonViMap[ldId] : '') || '');
    if (tableName === 'DON_VI') return canAccessDonVi_(user, r.donViId);
    if (ldId) return canAccessLienDoi_(user, ldId, dvId);
    if (dvId) return canAccessDonVi_(user, dvId);
    return false;
  });
}

function getPermissionSummary_(user) {
  return {
    canReadAllCity: canReadAllCity_(user),
    isCityAdmin: hasRole_(user, CITY_ADMIN_ROLES_),
    isSuperAdmin: hasRole_(user, ['SUPER_ADMIN']),
    isOwnerAdmin: isOwnerAdmin_(user),
    canManageAdmins: canManageAdmins_(user),
    isSchoolAccount: isSchoolOnlyUser_(user),
    canWriteSchoolData: isSchoolOnlyUser_(user),
    isAuditorOnly: isAuditorOnly_(user),
    canLockOrUnlock: hasRole_(user, CITY_ADMIN_ROLES_),
    canConfirmNA: hasRole_(user, CITY_ADMIN_ROLES_),
    canManageUsers: hasRole_(user, CITY_ADMIN_ROLES_),
    canBackup: hasRole_(user, CITY_ADMIN_ROLES_),
    canRestore: hasRole_(user, ['SUPER_ADMIN'])
  };
}
