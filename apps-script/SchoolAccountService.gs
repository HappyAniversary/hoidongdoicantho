/**
 * SchoolAccountService.gs
 * Cấp tài khoản đăng nhập cho toàn bộ 239 Liên đội theo quy tắc:
 *   <mã địa phương>-<tên liên đội viết liền không dấu> (VD: nk-thninhkieu)
 * Mật khẩu mặc định được lưu dạng băm SHA-256 kèm salt (KHÔNG lưu dạng văn bản thường).
 */

const DEFAULT_SCHOOL_PASSWORD_ = ['Abc', '@', '1234'].join('');

function stripVietnamese_(input) {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function normalizeUsername_(username) {
  return String(username || '').trim().toLowerCase();
}

function buildLocalityPrefix_(tenDonVi) {
  const cleaned = stripVietnamese_(tenDonVi)
    .toLowerCase()
    .replace(/^(phuong|xa|thi tran|quan|huyen|thanh pho)\s+/i, '')
    .trim();
  const tokens = cleaned.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length === 0) return 'ct';
  return tokens.map(function (t) { return /^\d+$/.test(t) ? t : t.charAt(0); }).join('');
}

function buildSchoolSlug_(tenLienDoi) {
  let s = stripVietnamese_(tenLienDoi).toLowerCase().trim();
  s = s.replace(/\blien\s*doi\b/g, ' ');
  s = s.replace(/\btruong\b/g, ' ');
  s = s.replace(/\bpho\s+thong\s+dan\s+toc\s+noi\s+tru\b/g, 'ptdtnt');
  s = s.replace(/\bpho\s+thong\s+dtnt\b/g, 'ptdtnt');
  s = s.replace(/\bpt\s+dtnt\b/g, 'ptdtnt');
  s = s.replace(/\bdan\s+toc\s+noi\s+tru\b/g, 'dtnt');
  s = s.replace(/\btieu\s+hoc\b/g, 'th');
  s = s.replace(/\btrung\s+hoc\s+co\s+so\b/g, 'thcs');
  s = s.replace(/\btrung\s+hoc\s+pho\s+thong\b/g, 'thpt');
  s = s.replace(/\bthuc\s+hanh\s+su\s+pham\b/g, 'thsp');
  s = s.replace(/\bphan\s+hieu\b/g, 'ph');
  s = s.replace(/\bva\b/g, ' ');
  return s.replace(/[^a-z0-9]+/g, '');
}

function generateSchoolUsername_(tenDonVi, tenLienDoi) {
  const prefix = buildLocalityPrefix_(tenDonVi);
  const slug = buildSchoolSlug_(tenLienDoi) || 'liendoi';
  return prefix + '-' + slug;
}

function bytesToHex_(bytes) {
  return bytes.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
}

function sha256Hex_(input) {
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(input), Utilities.Charset.UTF_8);
  return bytesToHex_(raw);
}

function makePasswordSalt_(seed) {
  return sha256Hex_('ct-doi-salt:' + seed).slice(0, 16);
}

function hashPassword_(password, salt) {
  return sha256Hex_(salt + ':' + password);
}

function verifyPassword_(password, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const candidate = hashPassword_(password, salt);
  if (candidate.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) {
    diff |= candidate.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

function provisionAllSchoolAccounts_(actor, defaultPassword) {
  assertRole_(actor, CITY_ADMIN_ROLES_, 'USERS');
  const pwd = String(defaultPassword || DEFAULT_SCHOOL_PASSWORD_);
  if (pwd.length < 8) {
    throw new Error('Mật khẩu mặc định phải có tối thiểu 8 ký tự.');
  }

  return withWriteLock_(function () {
    const donVis = dbReadAll_('DON_VI', true);
    const lienDois = dbReadAll_('LIEN_DOI', true).filter(function (l) {
      return l.recordStatus === 'ACTIVE';
    });
    const existingUsers = dbReadAll_('USERS', true);

    const dvMap = {};
    donVis.forEach(function (dv) { dvMap[String(dv.donViId)] = dv; });

    const usedUsernames = {};
    const existingLienDoiIds = {};
    const existingUserIds = {};

    existingUsers.forEach(function (u) {
      existingUserIds[String(u.userId)] = true;
      const un = normalizeUsername_(u.username);
      if (un) usedUsernames[un] = true;
      const roles = parseJsonArray_(u.roles);
      if (un && roles.indexOf('SCHOOL_ADMIN') >= 0 && roles.indexOf('SUPER_ADMIN') < 0 && roles.indexOf('CITY_ADMIN') < 0) {
        parseJsonArray_(u.lienDoiIds).forEach(function (id) {
          existingLienDoiIds[String(id)] = true;
        });
      }
    });

    const now = nowIso_();
    const toInsert = [];

    lienDois.forEach(function (ld) {
      const ldId = String(ld.lienDoiId);
      if (existingLienDoiIds[ldId]) return;

      const dv = dvMap[String(ld.donViId)] || {};
      const baseUsername = generateSchoolUsername_(dv.tenDonVi || '', ld.tenLienDoi || '');
      let candidate = baseUsername;
      let suffix = 2;
      while (usedUsernames[candidate]) {
        candidate = baseUsername + suffix;
        suffix++;
      }
      usedUsernames[candidate] = true;

      const userId = 'USR-LD-' + ldId.replace(/^LD-/, '');
      if (existingUserIds[userId]) return;
      existingUserIds[userId] = true;

      const salt = makePasswordSalt_(userId + ':' + candidate);
      toInsert.push({
        userId: userId,
        email: normalizeEmail_(ld.emailTPT || ''),
        fullName: normalizeText_(ld.tenLienDoi),
        position: 'GV Tổng phụ trách (' + normalizeText_(dv.tenDonVi || 'Cơ sở') + ')',
        phone: '',
        roles: JSON.stringify(['SCHOOL_ADMIN']),
        donViIds: JSON.stringify(ld.donViId ? [String(ld.donViId)] : []),
        lienDoiIds: JSON.stringify([ldId]),
        active: true,
        lastLoginAt: '',
        createdAt: now,
        updatedAt: now,
        username: candidate,
        passwordSalt: salt,
        passwordHash: hashPassword_(pwd, salt),
        mustChangePassword: true
      });
    });

    if (toInsert.length > 0) {
      dbBatchInsert_('USERS', toInsert);
      logAuditChange_(
        actor, 'CREATE', 'USERS', 'BULK_SCHOOL_ACCOUNTS', null,
        { createdCount: toInsert.length }, '',
        'Cấp tự động ' + toInsert.length + ' tài khoản Liên đội (băm SHA-256).'
      );
    }

    return {
      createdCount: toInsert.length,
      totalActiveLienDoi: lienDois.length,
      sample: toInsert.slice(0, 5).map(function (u) {
        return { username: u.username, fullName: u.fullName };
      })
    };
  });
}

function authenticateByUsername_(username, password) {
  const uname = normalizeUsername_(username);
  if (!uname || !password) {
    throw new Error('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
  }
  const users = dbReadAll_('USERS', true);
  for (let i = 0; i < users.length; i++) {
    const u = users[i];
    if (normalizeUsername_(u.username) !== uname) continue;
    if (!toBoolean_(u.active)) {
      logAudit_({
        userId: u.userId,
        userEmail: u.email || uname,
        userRole: parseJsonArray_(u.roles).join(','),
        action: 'ACCESS_DENIED',
        tableName: 'USERS',
        recordId: u.userId,
        summary: 'Tài khoản Liên đội bị khóa cố gắng đăng nhập.'
      });
      throw new Error('Tài khoản đang bị tạm khóa. Vui lòng liên hệ Hội đồng Đội TP Cần Thơ.');
    }
    if (!verifyPassword_(String(password), String(u.passwordSalt || ''), String(u.passwordHash || ''))) {
      logAudit_({
        userId: u.userId,
        userEmail: u.email || uname,
        userRole: parseJsonArray_(u.roles).join(','),
        action: 'ACCESS_DENIED',
        tableName: 'USERS',
        recordId: u.userId,
        summary: 'Sai mật khẩu khi đăng nhập bằng tên đăng nhập ' + uname
      });
      throw new Error('Tên đăng nhập hoặc mật khẩu không chính xác.');
    }
    const token = Utilities.getUuid();
    CacheService.getScriptCache().put('USR_TOK_' + token, String(u.userId), 21600);
    return {
      sessionToken: token,
      user: {
        userId: String(u.userId),
        username: uname,
        email: String(u.email || ''),
        fullName: String(u.fullName || ''),
        position: String(u.position || ''),
        roles: parseJsonArray_(u.roles),
        donViIds: parseJsonArray_(u.donViIds),
        lienDoiIds: parseJsonArray_(u.lienDoiIds),
        mustChangePassword: toBoolean_(u.mustChangePassword),
        active: true
      }
    };
  }
  throw new Error('Tên đăng nhập hoặc mật khẩu không chính xác.');
}

function changeOwnPassword_(user, currentPassword, newPassword) {
  if (!user || !user.userId) throw new Error('Không xác định được tài khoản.');
  const nextPwd = String(newPassword || '');
  if (nextPwd.length < 8) {
    throw new Error('Mật khẩu mới phải có tối thiểu 8 ký tự.');
  }
  if (nextPwd === String(currentPassword || '')) {
    throw new Error('Mật khẩu mới phải khác mật khẩu hiện tại.');
  }
  return withWriteLock_(function () {
    const found = dbFindById_('USERS', user.userId);
    if (!found) throw new Error('Không tìm thấy tài khoản.');
    if (!verifyPassword_(String(currentPassword || ''), String(found.record.passwordSalt || ''), String(found.record.passwordHash || ''))) {
      throw new Error('Mật khẩu hiện tại không chính xác.');
    }
    const salt = makePasswordSalt_(user.userId + ':' + Date.now());
    found.record.passwordSalt = salt;
    found.record.passwordHash = hashPassword_(nextPwd, salt);
    found.record.mustChangePassword = false;
    found.record.updatedAt = nowIso_();
    dbUpsert_('USERS', found.record);
    logAuditChange_(
      user, 'UPDATE', 'USERS', user.userId, null,
      { username: found.record.username, mustChangePassword: false }, '',
      'Tự đổi mật khẩu tài khoản ' + (found.record.username || found.record.fullName)
    );
    return { updated: true };
  });
}

function resetSchoolPassword_(actor, targetUserId, newPassword) {
  assertRole_(actor, CITY_ADMIN_ROLES_, 'USERS');
  const nextPwd = String(newPassword || '');
  if (nextPwd.length < 8) {
    throw new Error('Mật khẩu mới phải có tối thiểu 8 ký tự.');
  }
  return withWriteLock_(function () {
    const found = dbFindById_('USERS', targetUserId);
    if (!found) throw new Error('Không tìm thấy tài khoản.');
    const targetEmail = normalizeEmail_(found.record.email);
    const targetRoles = parseJsonArray_(found.record.roles);
    if (targetEmail === OWNER_SUPER_ADMIN_EMAIL_) {
      throw new Error('Không đặt lại mật khẩu trực tiếp cho tài khoản chủ sở hữu Google OAuth.');
    }
    if (isAdminRoles_(targetRoles) && !isOwnerAdmin_(actor)) {
      denyAccess_(actor, 'USERS', targetUserId, 'Chỉ tài khoản chủ sở hữu (' + OWNER_SUPER_ADMIN_EMAIL_ + ') mới được đặt lại mật khẩu quản trị viên.');
    }
    const salt = makePasswordSalt_(targetUserId + ':' + Date.now());
    found.record.passwordSalt = salt;
    found.record.passwordHash = hashPassword_(nextPwd, salt);
    found.record.mustChangePassword = true;
    found.record.updatedAt = nowIso_();
    dbUpsert_('USERS', found.record);
    logAuditChange_(
      actor, 'UPDATE', 'USERS', targetUserId, null,
      { username: found.record.username, mustChangePassword: true }, '',
      'Đặt lại mật khẩu cho tài khoản ' + (found.record.username || found.record.fullName)
    );
    return { updated: true };
  });
}

const OFFICIAL_CITY_ADMIN_ACCOUNTS_ = [
  {
    userId: 'USR-ADM-TVT',
    username: 'tvt',
    fullName: 'Trần Việt Tuấn',
    position: 'Chủ tịch Hội đồng Đội thành phố Cần Thơ'
  },
  {
    userId: 'USR-ADM-DTND',
    username: 'dothingocduy',
    fullName: 'Đỗ Thị Ngọc Duy',
    position: 'Trưởng bộ phận Thanh thiếu nhi trường học'
  },
  {
    userId: 'USR-ADM-NTTL',
    username: 'truclinhtpct',
    fullName: 'Nguyễn Thị Trúc Linh',
    position: 'Chuyên viên'
  },
  {
    userId: 'USR-ADM-HDTD',
    username: 'thaiduongtpct',
    fullName: 'Huỳnh Đoàn Thái Dương',
    position: 'Chuyên viên'
  },
  {
    userId: 'USR-ADM-BTHTDCT',
    username: 'bantruonghoctdct',
    fullName: 'Ban trường học',
    position: 'Ban trường học'
  }
];

function buildMissingCityAdminRows_(existingUsers, nowIso) {
  const existingIds = {};
  const existingUsernames = {};
  (existingUsers || []).forEach(function (u) {
    if (u.userId) existingIds[String(u.userId)] = true;
    const un = normalizeUsername_(u.username);
    if (un) existingUsernames[un] = true;
  });
  const rows = [];
  OFFICIAL_CITY_ADMIN_ACCOUNTS_.forEach(function (def) {
    const uname = normalizeUsername_(def.username);
    if (existingIds[def.userId] || existingUsernames[uname]) return;
    existingIds[def.userId] = true;
    existingUsernames[uname] = true;
    const salt = makePasswordSalt_(def.userId + ':' + uname);
    rows.push({
      userId: def.userId,
      email: '',
      fullName: def.fullName,
      position: def.position,
      phone: '',
      roles: JSON.stringify(['SUPER_ADMIN', 'CITY_ADMIN']),
      donViIds: JSON.stringify(['DV-TPCT']),
      lienDoiIds: JSON.stringify([]),
      active: true,
      lastLoginAt: '',
      createdAt: nowIso,
      updatedAt: nowIso,
      username: uname,
      passwordSalt: salt,
      passwordHash: hashPassword_(DEFAULT_SCHOOL_PASSWORD_, salt),
      mustChangePassword: true
    });
  });
  return rows;
}

