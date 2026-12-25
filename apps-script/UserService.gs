/**
 * UserService.gs
 * Quản lý người dùng và phân quyền đa vai trò / đa phạm vi đơn vị.
 */

function listUsers_(user, filters) {
  assertRole_(user, ['SUPER_ADMIN', 'CITY_ADMIN'], 'USERS');
  const f = filters || {};
  return dbReadAll_('USERS')
    .filter(function (u) {
      if (f.activeOnly && !toBoolean_(u.active)) return false;
      if (f.search) {
        const q = normalizeKey_(f.search);
        if (
          normalizeKey_(u.email).indexOf(q) < 0 &&
          normalizeKey_(u.fullName).indexOf(q) < 0 &&
          normalizeKey_(u.username || '').indexOf(q) < 0
        ) return false;
      }
      return true;
    })
    .map(function (u) {
      return {
        userId: u.userId,
        username: u.username || '',
        email: u.email,
        mustChangePassword: toBoolean_(u.mustChangePassword),
        fullName: u.fullName,
        position: u.position,
        phone: u.phone,
        roles: parseJsonArray_(u.roles),
        donViIds: parseJsonArray_(u.donViIds),
        lienDoiIds: parseJsonArray_(u.lienDoiIds),
        active: toBoolean_(u.active),
        lastLoginAt: u.lastLoginAt || '',
        createdAt: u.createdAt || '',
        updatedAt: u.updatedAt || ''
      };
    });
}

function saveUser_(actor, payload) {
  assertRole_(actor, CITY_ADMIN_ROLES_, 'USERS');
  const rawTargetRoles = uniqueStrings_(parseJsonArray_(payload.roles));
  const candidateId = String(payload.userId || '').trim();

  return withWriteLock_(function () {
    const existing = candidateId ? dbFindById_('USERS', candidateId) : null;
    const existingRoles = existing ? parseJsonArray_(existing.record.roles) : [];
    const existingEmail = existing ? normalizeEmail_(existing.record.email) : '';
    const existingIsOwner = existingEmail === OWNER_SUPER_ADMIN_EMAIL_;

    if (existingIsOwner) {
      if (!isOwnerAdmin_(actor)) {
        denyAccess_(actor, 'USERS', candidateId, 'Chỉ tài khoản chủ sở hữu (' + OWNER_SUPER_ADMIN_EMAIL_ + ') mới được chỉnh sửa tài khoản này.');
      }
    } else if (existing && isAdminRoles_(existingRoles) && !isOwnerAdmin_(actor)) {
      denyAccess_(actor, 'USERS', candidateId, 'Chỉ tài khoản chủ sở hữu (' + OWNER_SUPER_ADMIN_EMAIL_ + ') mới được chỉnh sửa tài khoản quản trị viên.');
    }

    const targetRoles = existingIsOwner ? uniqueStrings_(rawTargetRoles.concat(['SUPER_ADMIN'])) : rawTargetRoles;
    assertCanManageUsers_(actor, targetRoles);

    const cleanUsername = existingIsOwner ? '' : normalizeUsername_(payload.username !== undefined ? payload.username : (existing ? existing.record.username : ''));
    const normalized = {
      userId: candidateId || generateId_('USR'),
      email: existingIsOwner ? OWNER_SUPER_ADMIN_EMAIL_ : normalizeEmail_(payload.email),
      fullName: normalizeText_(payload.fullName),
      position: normalizeText_(payload.position || (isAdminRoles_(targetRoles) ? 'Quản trị viên' : 'Cán bộ')),
      phone: normalizeText_(payload.phone || ''),
      roles: JSON.stringify(targetRoles),
      donViIds: JSON.stringify(uniqueStrings_(parseJsonArray_(payload.donViIds))),
      lienDoiIds: JSON.stringify(uniqueStrings_(parseJsonArray_(payload.lienDoiIds))),
      active: existingIsOwner ? true : (payload.active === undefined ? (existing ? toBoolean_(existing.record.active) : true) : toBoolean_(payload.active)),
      username: cleanUsername,
      passwordSalt: existing ? (existing.record.passwordSalt || '') : '',
      passwordHash: existing ? (existing.record.passwordHash || '') : '',
      mustChangePassword: existing ? toBoolean_(existing.record.mustChangePassword) : false
    };

    if (cleanUsername && !normalized.passwordHash) {
      const salt = makePasswordSalt_(normalized.userId + ':' + cleanUsername);
      normalized.passwordSalt = salt;
      normalized.passwordHash = hashPassword_(DEFAULT_SCHOOL_PASSWORD_, salt);
      normalized.mustChangePassword = true;
    }

    assertValidPayload_('USERS', normalized, actor);

    const dupErr = dbCheckDuplicate_('USERS', normalized);
    if (dupErr) throw new Error(dupErr);

    const now = nowIso_();
    normalized.lastLoginAt = existing ? (existing.record.lastLoginAt || '') : '';
    normalized.createdAt = existing ? existing.record.createdAt : now;
    normalized.updatedAt = now;

    const res = dbUpsert_('USERS', normalized);
    logAuditChange_(actor, res.action, 'USERS', normalized.userId, res.oldRecord, res.newRecord);
    return {
      userId: normalized.userId,
      username: normalized.username,
      email: normalized.email,
      mustChangePassword: normalized.mustChangePassword,
      fullName: normalized.fullName,
      position: normalized.position,
      phone: normalized.phone,
      roles: targetRoles,
      donViIds: parseJsonArray_(normalized.donViIds),
      lienDoiIds: parseJsonArray_(normalized.lienDoiIds),
      active: normalized.active,
      lastLoginAt: normalized.lastLoginAt,
      createdAt: normalized.createdAt,
      updatedAt: normalized.updatedAt
    };
  });
}

function toggleUserActive_(actor, targetUserId, nextActive) {
  assertRole_(actor, CITY_ADMIN_ROLES_, 'USERS');
  if (String(actor.userId) === String(targetUserId) && !toBoolean_(nextActive)) {
    throw new Error('Không thể tự tạm khóa chính tài khoản đang đăng nhập.');
  }
  return withWriteLock_(function () {
    const found = dbFindById_('USERS', targetUserId);
    if (!found) throw new Error('Không tìm thấy tài khoản ' + targetUserId);
    const targetEmail = normalizeEmail_(found.record.email);
    const targetRoles = parseJsonArray_(found.record.roles);
    if (targetEmail === OWNER_SUPER_ADMIN_EMAIL_ && !toBoolean_(nextActive)) {
      throw new Error('Không thể tạm khóa tài khoản chủ sở hữu (' + OWNER_SUPER_ADMIN_EMAIL_ + ').');
    }
    if (isAdminRoles_(targetRoles) && !isOwnerAdmin_(actor)) {
      denyAccess_(actor, 'USERS', targetUserId, 'Chỉ tài khoản chủ sở hữu (' + OWNER_SUPER_ADMIN_EMAIL_ + ') mới được khóa/mở tài khoản quản trị viên.');
    }
    const oldCopy = clonePlain_(found.record);
    found.record.active = toBoolean_(nextActive);
    found.record.updatedAt = nowIso_();
    dbUpsert_('USERS', found.record);
    const label = found.record.email || found.record.fullName || targetUserId;
    logAuditChange_(
      actor, 'UPDATE', 'USERS', targetUserId, oldCopy, found.record,
      '', (found.record.active ? 'Kích hoạt' : 'Tạm khóa') + ' tài khoản ' + label
    );
    return found.record;
  });
}

function deleteUser_(actor, targetUserId) {
  assertRole_(actor, CITY_ADMIN_ROLES_, 'USERS');
  return withWriteLock_(function () {
    const found = dbFindById_('USERS', targetUserId);
    if (!found) throw new Error('Không tìm thấy tài khoản ' + targetUserId);
    const targetEmail = normalizeEmail_(found.record.email);
    const targetRoles = parseJsonArray_(found.record.roles);
    if (targetEmail === OWNER_SUPER_ADMIN_EMAIL_) {
      throw new Error('Không thể xóa tài khoản chủ sở hữu (' + OWNER_SUPER_ADMIN_EMAIL_ + ').');
    }
    if (String(actor.userId) === String(found.record.userId)) {
      throw new Error('Không thể tự xóa chính tài khoản đang đăng nhập.');
    }
    if (isAdminRoles_(targetRoles) && !isOwnerAdmin_(actor)) {
      denyAccess_(actor, 'USERS', targetUserId, 'Chỉ tài khoản chủ sở hữu (' + OWNER_SUPER_ADMIN_EMAIL_ + ') mới được xóa tài khoản quản trị viên.');
    }
    const oldCopy = clonePlain_(found.record);
    const sheet = getSheetOrThrow_('USERS');
    sheet.deleteRow(found.rowIndex);
    clearRequestCache_('USERS');
    const label = oldCopy.email || oldCopy.fullName || targetUserId;
    logAuditChange_(
      actor, 'DELETE', 'USERS', targetUserId, oldCopy, null,
      '', 'Xóa tài khoản ' + label
    );
    return { deleted: true, userId: targetUserId, label: label };
  });
}
