/**
 * Auth.gs
 * Xác thực danh tính tài khoản Google phía máy chủ.
 * Mọi kiểm tra quyền RBAC nằm ở Permissions.gs; nhật ký nằm ở AuditService.gs.
 */

function getActiveGoogleEmail_() {
  return normalizeEmail_(Session.getActiveUser().getEmail() || '');
}

function getCurrentUser_() {
  const email = getActiveGoogleEmail_();
  if (!email) {
    throw new Error(
      'Không xác định được tài khoản Google đăng nhập. Vui lòng đăng nhập Google và truy cập lại ứng dụng.'
    );
  }
  const users = dbReadAll_('USERS');
  for (let i = 0; i < users.length; i++) {
    const u = users[i];
    if (normalizeEmail_(u.email) === email) {
      if (!toBoolean_(u.active)) {
        logAudit_({
          userId: u.userId,
          userEmail: email,
          userRole: parseJsonArray_(u.roles).join(','),
          action: 'ACCESS_DENIED',
          tableName: 'USERS',
          recordId: u.userId,
          summary: 'Tài khoản bị tạm khóa cố gắng truy cập hệ thống.'
        });
        throw new Error('Tài khoản ' + email + ' đang bị tạm khóa. Vui lòng liên hệ Hội đồng Đội TP Cần Thơ.');
      }
      return {
        userId: String(u.userId),
        email: email,
        fullName: String(u.fullName || ''),
        position: String(u.position || ''),
        phone: String(u.phone || ''),
        roles: parseJsonArray_(u.roles),
        donViIds: parseJsonArray_(u.donViIds),
        lienDoiIds: parseJsonArray_(u.lienDoiIds),
        active: true,
        lastLoginAt: u.lastLoginAt || ''
      };
    }
  }

  logAudit_({
    userId: 'UNKNOWN',
    userEmail: email,
    userRole: 'NONE',
    action: 'ACCESS_DENIED',
    tableName: 'USERS',
    recordId: email,
    summary: 'Tài khoản Google chưa được cấp quyền truy cập hệ thống.'
  });
  throw new Error('Tài khoản ' + email + ' chưa được phân quyền trong hệ thống.');
}

function touchUserLastLogin_(user) {
  try {
    const found = dbFindById_('USERS', user.userId);
    if (!found) return;
    const now = nowIso_();
    // Chỉ cập nhật khi cách lần đăng nhập trước > 15 phút để hạn chế ghi Sheets
    const prevMs = found.record.lastLoginAt ? new Date(found.record.lastLoginAt).getTime() : 0;
    if (Date.now() - prevMs < 15 * 60 * 1000) return;
    found.record.lastLoginAt = now;
    found.record.updatedAt = now;
    withWriteLock_(function () {
      dbUpsert_('USERS', found.record);
    });
  } catch (e) {
    console.warn('Không cập nhật được lastLoginAt: ' + formatErrorMessage_(e));
  }
}

/**
 * Xác thực token chống giả mạo phiên đơn giản theo CacheService cho từng người dùng.
 */
function issueSessionNonce_(user) {
  const nonce = Utilities.getUuid();
  CacheService.getScriptCache().put('NONCE_' + user.userId, nonce, 21600);
  return nonce;
}

function verifySessionNonce_(user, nonce) {
  if (!nonce) return true; // Cho phép các lời gọi RPC nội bộ google.script.run khi chưa khởi tạo nonce
  const expected = CacheService.getScriptCache().get('NONCE_' + user.userId);
  if (!expected) return true;
  if (String(nonce) !== String(expected)) {
    denyAccess_(user, 'AUTH', user.userId, 'Phiên làm việc không hợp lệ (nonce mismatch).');
  }
  return true;
}
